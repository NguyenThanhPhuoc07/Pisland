'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LocalAi, AiError, fitMessages } = require('../src/main/ai');
const { CloudAi, Keys, PROVIDERS } = require('../src/main/ai-cloud');
const { markdown } = require('../src/shared/markdown');

/** A stand-in for Ollama: `chat(body, res)` answers questions, `show` is what it says about a model. */
async function fakeOllama(t, chat, models = [], show = {}) {
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    if (req.url === '/api/tags') res.end(JSON.stringify({ models }));
    else if (req.url === '/api/show') res.end(JSON.stringify(show));
    else chat(JSON.parse(body), res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}
const line = (o) => `${JSON.stringify(o)}\n`;

test('lists only chat models that run on this computer', async (t) => {
  const host = await fakeOllama(t, null, [
    { name: 'qwen:9b', capabilities: ['completion', 'vision', 'thinking'] },
    { name: 'gemma:2b', capabilities: ['completion'] },
    { name: 'nomic-embed', capabilities: ['embedding'] },
    { name: 'gpt-oss:120b-cloud', capabilities: ['completion'], remote_host: 'https://ollama.com' },
    { name: 'other:cloud', capabilities: ['completion'] },
  ]);
  assert.deepEqual(await new LocalAi(host).state(), { status: 'ok', models: [{ name: 'qwen:9b', thinking: true, vision: true }, { name: 'gemma:2b', thinking: false, vision: false }] });
  assert.equal((await new LocalAi('http://127.0.0.1:1', 'C:/none.exe').state()).status, 'missing');
  assert.equal((await new LocalAi('http://127.0.0.1:1', process.execPath).state()).status, 'off');
});

test('streams an answer, also when letters are split between packets', async (t) => {
  let asked;
  const host = await fakeOllama(t, async (body, res) => {
    asked = body;
    res.write(line({ message: { thinking: 'hmm' } }));
    await new Promise((r) => setTimeout(r, 80));
    const bytes = Buffer.from(line({ message: { content: 'Xin chào' } }));
    const at = bytes.indexOf(Buffer.from('à')) + 1; // in the middle of "à"
    res.write(bytes.subarray(0, at));
    await new Promise((r) => setTimeout(r, 30));
    res.write(bytes.subarray(at));
    res.end(line({ message: { content: ' bạn' }, done: true, done_reason: 'length' }).trimEnd());
  });
  const got = [];
  const r = await new LocalAi(host).ask({ model: 'm', think: true, messages: [{ role: 'user', content: 'Chào' }] }, (d) => got.push(d));
  assert.deepEqual(got[0], { text: '', thinking: true });
  assert.equal(got.map((d) => d.text).join(''), 'Xin chào bạn');
  assert.deepEqual(r, { cut: true });
  assert.equal(asked.think, true);
  assert.deepEqual(asked.messages.map((m) => m.role), ['system', 'user']);
});

test('can be stopped, and explains what went wrong', async (t) => {
  const host = await fakeOllama(t, (body, res) => {
    if (body.model === 'slow') { res.write(line({ message: { content: 'một ' } })); return; }
    if (body.model === 'big') { res.statusCode = 500; res.end(JSON.stringify({ error: 'model requires more system memory' })); return; }
    if (body.model === 'gone') { res.statusCode = 404; res.end(JSON.stringify({ error: 'model not found' })); return; }
    res.write(line({ message: { content: 'nửa ' } }));
    res.end(line({ error: 'boom' }));
  });
  const ai = new LocalAi(host);
  const messages = [{ role: 'user', content: 'x' }];
  let text = '';
  const r = await ai.ask({ model: 'slow', messages }, (d) => { text += d.text; ai.stop(); });
  assert.deepEqual([r, text], [{ stopped: true }, 'một ']);
  await assert.rejects(ai.ask({ model: 'big', messages }, () => {}), (e) => e instanceof AiError && /bộ nhớ/.test(e.message));
  await assert.rejects(ai.ask({ model: 'gone', messages }, () => {}), /Không tìm thấy model/);
  text = '';
  await assert.rejects(ai.ask({ model: 'breaks', messages }, (d) => { text += d.text; }), AiError);
  assert.equal(text, 'nửa ');
  await assert.rejects(new LocalAi('http://127.0.0.1:1').ask({ model: 'm', messages }, () => {}), /Mất kết nối/);
  await assert.rejects(ai.ask({ model: 'm', messages: [] }, () => {}), AiError);
});

/** Stand-ins for the three services: `answer` is the list of events each sends back. */
async function fakeCloud(t, answer, lists) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    seen.push({ url: req.url, headers: req.headers, body: body && JSON.parse(body) });
    if (req.method === 'GET') { const [code, data] = lists; res.statusCode = code; res.end(JSON.stringify(data)); return; }
    const [code, data] = answer;
    res.statusCode = code;
    if (code !== 200) { res.end(JSON.stringify(data)); return; }
    for (const d of data) res.write(`event: x\r\ndata: ${JSON.stringify(d)}\r\n\r\n`);
    res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const at = `http://127.0.0.1:${server.address().port}`;
  const crypt = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from([...s].reverse().join('')), decryptString: (b) => [...b.toString()].reverse().join('') };
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pisland-keys-')), 'ai-keys.json');
  t.after(() => fs.rmSync(path.dirname(file), { recursive: true, force: true }));
  return { seen, file, keys: new Keys(file, crypt), cloud(keys) { return new CloudAi(keys, fetch, { gemini: at, openai: at, claude: at }); } };
}
const chat = [{ role: 'user', content: 'Con gì?', images: ['AAAA'] }, { role: 'assistant', content: 'Mèo' }, { role: 'user', content: 'Màu gì?' }];

test('talks to each cloud service in its own format', async (t) => {
  const cases = {
    gemini: [[{ candidates: [{ content: { parts: [{ text: 'hmm', thought: true }] } }] }, { candidates: [{ content: { parts: [{ text: 'Màu ' }] } }] }, { candidates: [{ content: { parts: [{ text: 'đen' }] }, finishReason: 'MAX_TOKENS' }] }],
      ({ url, headers, body }) => {
        assert.equal(url, '/v1beta/models/m-1:streamGenerateContent?alt=sse');
        assert.equal(headers['x-goog-api-key'], 'key-1');
        assert.deepEqual(body.contents.map((c) => c.role), ['user', 'model', 'user']);
        assert.deepEqual(body.contents[0].parts, [{ inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } }, { text: 'Con gì?' }]);
        assert.match(body.systemInstruction.parts[0].text, /Pisland/);
      }],
    openai: [[{ type: 'response.created' }, { type: 'response.output_text.delta', delta: 'Màu ' }, { type: 'response.output_text.delta', delta: 'đen' }, { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }],
      ({ url, headers, body }) => {
        assert.equal(url, '/v1/responses');
        assert.equal(headers.authorization, 'Bearer key-1');
        assert.equal(body.store, false);
        assert.deepEqual(body.input[0].content, [{ type: 'input_image', image_url: 'data:image/jpeg;base64,AAAA' }, { type: 'input_text', text: 'Con gì?' }]);
        assert.deepEqual(body.input[1], { role: 'assistant', content: 'Mèo' });
      }],
    claude: [[{ type: 'message_start' }, { type: 'content_block_start', content_block: { type: 'thinking' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Màu ' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'đen' } }, { type: 'message_delta', delta: { stop_reason: 'max_tokens' } }],
      ({ url, headers, body }) => {
        assert.equal(url, '/v1/messages');
        assert.equal(headers['x-api-key'], 'key-1');
        assert.ok(headers['anthropic-version']);
        assert.equal(body.max_tokens, 9000);
        assert.deepEqual(body.messages[0].content[0], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } });
      }],
  };
  for (const [provider, [events, check]] of Object.entries(cases)) {
    const f = await fakeCloud(t, [200, events]);
    f.keys.set(provider, 'key-1');
    let text = '';
    const r = await f.cloud(f.keys).ask({ provider, model: 'm-1', max: 9000, messages: chat }, (d) => { text += d.text; });
    assert.deepEqual([provider, text, r], [provider, 'Màu đen', { cut: true }]);
    check(f.seen[0]);
  }
});

test('keeps a key only if the service accepts it, and unreadable on disk', async (t) => {
  const good = await fakeCloud(t, null, [200, { data: [{ id: 'gpt-5', created: 1 }, { id: 'gpt-6.1-terra', created: 2 }, { id: 'gpt-7', created: 3 }, { id: 'gpt-7-2026-12-01', created: 4 }, { id: 'gpt-7-audio', created: 5 }, { id: 'whisper-1', created: 6 }] }]);
  const r = await good.cloud(good.keys).setKey('openai', '  key-1\n');
  assert.deepEqual(r.models.map((m) => m.id), ['gpt-7', 'gpt-6.1-terra', 'gpt-5']);
  assert.equal(r.first.id, 'gpt-6.1-terra');
  assert.ok(!fs.readFileSync(good.file, 'utf8').includes('key-1'));
  const again = new Keys(good.file, good.keys.crypt);
  assert.equal(again.get('openai'), 'key-1');
  again.remove('openai');
  assert.equal(new Keys(good.file, good.keys.crypt).has('openai'), false);

  const bad = await fakeCloud(t, null, [400, { error: { code: 400, message: 'API key not valid.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }]);
  await assert.rejects(bad.cloud(bad.keys).setKey('gemini', 'nope'), /API key của Gemini không đúng/);
  assert.equal(bad.keys.has('gemini'), false);
  await assert.rejects(bad.cloud(bad.keys).setKey('gemini', 'có dấu'), /không hợp lệ/);
  await assert.rejects(bad.cloud(bad.keys).setKey('constructor', 'x'), AiError);
  await assert.rejects(new CloudAi(good.keys, fetch, { claude: 'http://127.0.0.1:9' }).setKey('claude', 'x'), /kiểm tra Internet/);
});

test('picks the chat models out of the lists', () => {
  assert.deepEqual(PROVIDERS.gemini.models({ models: [{ name: 'models/gemini-flash-latest', displayName: 'Flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-3-tts', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-embedding', supportedGenerationMethods: ['embedContent'] }, { name: 'models/gemma-4', supportedGenerationMethods: ['generateContent'] }] }), [{ id: 'gemini-flash-latest', name: 'Flash', vision: true }]);
  assert.deepEqual(PROVIDERS.claude.models({ data: [{ id: 'a', display_name: 'A', created_at: '2026-01-01T00:00:00Z', max_tokens: 5, capabilities: { image_input: { supported: false } } }, { id: 'b', created_at: '2026-02-01T00:00:00Z' }] }), [{ id: 'b', name: 'b', vision: true, max: undefined }, { id: 'a', name: 'A', vision: false, max: 5 }]);
});

test('explains what went wrong at a cloud service', async (t) => {
  const ask = async (provider, answer) => {
    const f = await fakeCloud(t, answer);
    f.keys.set(provider, 'k');
    return f.cloud(f.keys).ask({ provider, model: 'm', messages: [{ role: 'user', content: 'x' }] }, () => {});
  };
  await assert.rejects(ask('openai', [429, { error: { type: 'insufficient_quota', message: 'You exceeded your current quota, please check your plan and billing details.' } }]), /hết tiền/);
  await assert.rejects(ask('gemini', [429, { error: { status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota, please check your plan and billing details.' } }]), /hết lượt/);
  await assert.rejects(ask('claude', [400, { error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } }]), /hết tiền/);
  await assert.rejects(ask('claude', [529, { error: { type: 'overloaded_error' } }]), /quá tải/);
  await assert.rejects(ask('claude', [200, [{ type: 'message_delta', delta: { stop_reason: 'refusal' } }]]), /từ chối/);
  await assert.rejects(ask('gemini', [200, [{ promptFeedback: { blockReason: 'SAFETY' } }]]), /từ chối/);
  await assert.rejects(ask('openai', [200, [{ type: 'error', message: 'boom' }]]), AiError);
  await assert.rejects(ask('openai', [200, [{ type: 'response.output_text.delta', delta: 'nửa' }]]), /Mất kết nối/); // cut off
  const f = await fakeCloud(t, [200, []]);
  await assert.rejects(f.cloud(f.keys).ask({ provider: 'gemini', model: 'm', messages: [{ role: 'user', content: 'x' }] }, () => {}), /Chưa có API key/);
});

test('sends the newest part of a long conversation, starting with a question', () => {
  const long = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i).padEnd(1000, '.') }));
  long.push({ role: 'user', content: 'last' });
  const kept = fitMessages(long, 3500);
  assert.equal(kept[0].role, 'user');
  assert.equal(kept.at(-1).content, 'last');
  assert.ok(kept.length >= 8 && kept.length <= 11);
  assert.deepEqual(fitMessages([{ role: 'system', content: 'x' }, { role: 'user', content: ' ' }, null]), []);
});

test('sends pictures along, as long as they fit', async (t) => {
  let asked;
  const host = await fakeOllama(t, (body, res) => {
    asked = body;
    if (body.model === 'blind') { res.statusCode = 500; res.end(JSON.stringify({ error: 'this model does not support images' })); return; }
    res.end(line({ message: { content: 'Con mèo' }, done: true }));
  });
  const q = (content, n) => ({ role: 'user', content, images: Array(n).fill('AAAA') });
  await new LocalAi(host).ask({ model: 'm', messages: [q('Con gì đây?', 2)] }, () => {});
  assert.deepEqual(asked.messages[1], { role: 'user', content: 'Con gì đây?', images: ['AAAA', 'AAAA'] });
  await assert.rejects(new LocalAi(host).ask({ model: 'blind', messages: [q('x', 1)] }, () => {}), /không đọc được ảnh/);

  const a = { role: 'assistant', content: 'ok' };
  assert.equal(fitMessages([q('1', 1), a, q('2', 1)]).length, 3); // a follow-up still sees the picture
  assert.equal(fitMessages([q('1', 3)], 100)[0].images.length, 3); // the new question always goes whole
  assert.ok(!('images' in fitMessages([{ role: 'user', content: 'x', images: [null, 5] }])[0]));
});

test('keeps the last exchange, whatever its size', () => {
  const user = (content, n) => ({ role: 'user', content, ...(n ? { images: Array(n).fill('AAAA') } : {}) });
  const bot = (n) => ({ role: 'assistant', content: `đầu ${'chữ '.repeat(n / 4)} cuối` });
  // three pictures, or a very long answer, used to wipe out everything said before
  assert.equal(fitMessages([user('1', 3), bot(100), user('2')])[0].images.length, 3);
  assert.deepEqual(fitMessages([user('1'), bot(16000), user('2')]).map((m) => m.content.length > 15000), [false, true, false]);

  const tight = fitMessages([user('cũ'), bot(400), user('Mã là 42', 3), bot(60000), user('2')], 4000).slice(-3);
  assert.deepEqual(tight.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.match(tight[0].content, /Mã là 42/); // the pictures go before the words do
  assert.ok(!tight[0].images);
  assert.match(tight[1].content, /^đầu .*cuối$/s);
  assert.ok(tight[1].content.length < 12000);
});

test('gives the model room, and leaves a model its own instructions', async (t) => {
  const asked = [];
  const run = async (show) => {
    const host = await fakeOllama(t, (body, res) => { asked.push(body); res.end(line({ message: { content: 'ok' }, done: true })); }, [], show);
    const ai = new LocalAi(host);
    await ai.warm('m');
    await ai.ask({ model: 'm', messages: [{ role: 'user', content: 'x' }] }, () => {});
    return asked.splice(0);
  };
  const [warm, plain] = await run({ parameters: 'top_k 20', model_info: { 'qwen35.context_length': 262144 } });
  assert.equal(plain.options.num_ctx, 16384);
  assert.deepEqual(warm.options, plain.options); // otherwise the first question loads the model again
  assert.equal(plain.messages[0].role, 'system');
  assert.equal((await run({ model_info: { 'gemma.context_length': 8192 } }))[1].options.num_ctx, 8192);
  const [, own] = await run({ system: 'Trợ giảng. Tài liệu: …', parameters: 'num_ctx                        49152\ntop_k 20' });
  assert.ok(!own.options);
  assert.deepEqual(own.messages.map((m) => m.role), ['user']); // a system message would replace its own
});

test('formats Markdown without letting HTML through', () => {
  assert.equal(markdown('**Đậm** và `a < b` *nghiêng* 2 * 3 * 4'), '<p><b>Đậm</b> và <code>a &lt; b</code> <i>nghiêng</i> 2 * 3 * 4</p>');
  assert.equal(markdown('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  assert.equal(markdown('```js\nlet a = "<b>";\n**x**'), '<pre>let a = &quot;&lt;b&gt;&quot;;\n**x**</pre>'); // still being written
  assert.match(markdown('1. một\n   - hai'), /<span>1\.<\/span><div>một<\/div>.*margin-left:14px.*•/s);
  assert.match(markdown('| a | b |\n|---|---|\n| 1 | **2** |\nsau'), /<th>a<\/th>.*<td><b>2<\/b><\/td><\/tr><\/table><\/div><p>sau<\/p>/s);
  assert.equal(markdown('[x](javascript:alert(1))'), '<p>[x](javascript:alert(1))</p>');
  assert.ok(!/onmouseover="/.test(markdown('[x](https://a.b/"onmouseover="y)')));
  assert.equal(markdown('## Tiêu đề\n---'), '<h4>Tiêu đề</h4><hr>');
});
