'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { LocalAi, AiError, fitMessages } = require('../src/main/ai');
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
