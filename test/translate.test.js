'use strict';
// Packs are tested against a local server with small stand-in files; the engine itself needs the
// real models, so it is tested only where they are installed (PISLAND_TEST_PACKS=<folder>).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const catalog = require('../src/main/translate-models.json');
const { Translator, PACKS, MAX_CHARS, filesOf } = require('../src/main/translate');
const { detectLanguage } = require('../src/main/translate-detect');

const SAMPLES = {
  vi: ['Xin chào, bạn đi đâu đó?', 'Tôi muốn mua một chiếc iPhone mới', 'được'.normalize('NFD'), 'xin chao ban'],
  en: ['Hi, how are you?', 'The meeting has been moved to Friday', 'Dynamic Island', '12345', 'déjà vu is a feeling you have'],
  ja: ['こんにちは、元気ですか？', '東京は日本の首都です'],
  ko: ['안녕하세요, 잘 지내세요?'],
  zh: ['你好，你今天怎么样？', '这个多少钱'],
  'zh-hant': ['這個多少錢？', '請問車站在哪裡'],
  fr: ['Bonjour, comment allez-vous ?', 'Je ne sais pas où il est'],
  de: ['Guten Tag, wie geht es dir heute?', 'Ich möchte das nicht'],
  es: ['Hola, ¿cómo estás hoy?', 'No sé qué hacer con esto'],
  it: ['Ciao, come stai oggi?', 'Non so cosa fare con questo'],
  pt: ['Olá, como você está hoje?', 'Não sei o que fazer com isso'],
  ru: ['Привет, как дела?'],
  uk: ['Привіт, як твої справи?'],
  th: ['สวัสดีครับ สบายดีไหม'],
  id: ['Selamat pagi, apa kabar kamu?', 'Saya tidak bisa pergi'],
  ar: ['مرحبا، كيف حالك؟'],
  hi: ['नमस्ते, आप कैसे हैं?'],
  nl: ['Hallo, hoe gaat het met je vandaag?'],
  pl: ['Dzień dobry, jak się masz?'],
  tr: ['Merhaba, bugün nasılsın?'],
};

test('detects the language of short texts', () => {
  const wrong = Object.entries(SAMPLES).flatMap(([lang, texts]) => texts.map((t) => [lang, detectLanguage(t), t])).filter(([a, b]) => a !== b);
  assert.deepEqual(wrong, []);
  assert.deepEqual(Object.keys(SAMPLES).filter((l) => l !== 'en').sort(), [...PACKS].sort());
});

test('downloads, verifies, cancels and removes packs', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pisland-tr-'));
  let mode = 'ok';
  const content = (p) => zlib.gzipSync(Buffer.from(`file ${p}`));
  // the stand-in files are described in the catalogue for the length of this test
  const entries = ['vi-en', 'en-vi'].flatMap((pair) => filesOf(pair).map(([, f]) => f));
  const saved = entries.map((f) => ({ ...f }));
  entries.forEach((f) => { const b = content(f.path); f.size = b.length; f.md5 = createHash('md5').update(b).digest('base64'); });
  const srv = http.createServer((req, res) => {
    if (mode === '404') { res.writeHead(404); res.end(); return; }
    const b = content(mode === 'wrong' ? 'something else' : req.url.slice(1));
    if (mode === 'hang') { res.writeHead(200); res.write(b.subarray(0, 5)); return; }
    res.end(b);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { entries.forEach((f, i) => Object.assign(f, saved[i])); srv.closeAllConnections(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const tr = new Translator(dir, `http://127.0.0.1:${srv.address().port}`);

  assert.deepEqual(await tr.translate({ text: 'hello', source: 'en', target: 'vi' }), { need: ['vi'], source: 'en' });
  assert.deepEqual((await tr.translate({ text: 'xin chào bạn được', source: 'auto', target: 'ja' })).need, ['vi', 'ja']);

  mode = '404';
  await assert.rejects(tr.install(['vi']), /Không tải được/);
  mode = 'wrong';
  await assert.rejects(tr.install(['vi']), /bị lỗi/);
  mode = 'hang';
  const pending = tr.install(['vi']);
  await assert.rejects(tr.install(['ja']), /Đang tải/);
  setTimeout(() => tr.cancel(), 100);
  assert.equal(await pending, false);
  assert.ok(!tr.has('vi'));
  assert.deepEqual(fs.readdirSync(dir), []); // nothing half-finished is left behind

  mode = 'ok';
  let last;
  tr.on('progress', (p) => { last = p; });
  assert.equal(await tr.install(['vi', 'vi', 'en', '../x']), true);
  assert.equal(last.done, last.total);
  assert.deepEqual(tr.state().packs, ['vi']);
  assert.equal(fs.readFileSync(path.join(dir, 'vi-en', 'model.bin'), 'utf8'), `file ${catalog.pairs['vi-en'].model.path}`);
  await tr.remove('vi');
  assert.deepEqual(tr.state().packs, []);
});

test('refuses bad input', async () => {
  const tr = new Translator(path.join(os.tmpdir(), 'pisland-none'));
  await assert.rejects(tr.translate({ text: ' ', source: 'en', target: 'vi' }), /Chưa có văn bản/);
  await assert.rejects(tr.translate({ text: 'a'.repeat(MAX_CHARS + 1), source: 'en', target: 'vi' }), /tối đa/);
  await assert.rejects(tr.translate({ text: 'a', source: 'en', target: 'constructor' }), /chưa được hỗ trợ/);
  assert.deepEqual(await tr.translate({ text: 'xin chào bạn được', source: 'auto', target: 'vi' }), { text: 'xin chào bạn được', source: 'vi' });
});

test('translates offline with the real models', { skip: !process.env.PISLAND_TEST_PACKS }, async () => {
  const tr = new Translator(process.env.PISLAND_TEST_PACKS);
  const go = async (text, source, target) => (await tr.translate({ text, source, target })).text;
  assert.match(await go('Good morning, my friend.', 'auto', 'vi'), /buổi sáng|Chào/i);
  assert.match(await go('Xin chào, bạn đi đâu đó?', 'auto', 'en'), /where|going/i);
  const lines = (await go('First line.\n\n  - Second line.', 'en', 'vi')).split('\n');
  assert.equal(lines.length, 3); // line breaks and indents survive
  assert.ok(lines[2].startsWith('  '));
  if (tr.has('ja')) assert.match(await go('Tôi muốn uống nước.', 'vi', 'ja'), /水/);
  tr.stop();
});
