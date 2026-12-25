'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { phonetic, arpaToIpa, romaji } = require('../src/main/phonetic-core');
const { Phonetics } = require('../src/main/phonetic');

const all = async (lang, pairs) => { for (const [text, said] of Object.entries(pairs)) assert.equal(await phonetic(text, lang), said, text); };

test('English in IPA', async () => {
  assert.equal(arpaToIpa('HH AH0 L OW1'), 'həˈloʊ');
  assert.equal(arpaToIpa('what'), '');
  await all('en', {
    Hello: '/həˈloʊ/', computer: '/kəmˈpjuːtər/', extra: '/ˈekstrə/', English: '/ˈɪŋɡlɪʃ/', book: '/bʊk/',
    read: '/riːd, red/', present: '/ˈprezənt, priˈzent/', // said in two ways
    'I live in Hanoi.': '/aɪ lɪv ɪn ˈhænɔɪ/', 'the teacher’s book': '/ðə ˈtiːtʃərz bʊk/',
    USB: '/ˈjuːˈesˈbiː/', Pisland: '/ˈpɪsələnd/', // not in the dictionary: a guess by rules
    123: '', '…': '', 'constructor': '/kənˈstrʌktər/',
  });
});

test('Chinese in pinyin, by the reading of the whole word', async () => {
  await all('zh', { '银行行长': 'yín háng háng zhǎng', '你好，世界！': 'nǐ hǎo, shì jiè!', hello: '' });
  await all('zh-hant', { '銀行': 'yín háng', '頭髮': 'tóu fa' });
});

test('Japanese, Korean, Russian and Ukrainian in Latin letters', async () => {
  assert.equal(romaji('ガッコー'), 'gakkō');
  assert.equal(romaji('ホンヤ'), "hon'ya");
  assert.equal(romaji('チェック'), 'chekku');
  await all('ja', { '私は日本語を勉強します。': 'watashi wa nihongo o benkyō shimasu.', '行った': 'itta', '今日はいい天気ですね': 'kyō wa ii tenki desu ne', 'コーヒー': 'kōhī' });
  await all('ko', { '감사합니다': 'gamsahamnida' });
  await all('ru', { 'Привет, есть время?': 'Privet, yest vremya?' });
  await all('uk', { 'Дякую': 'Dyakuyu' });
  await all('fr', { bonjour: '' });
});

test('runs in a worker and copes with bad input', async (t) => {
  const p = new Phonetics();
  t.after(() => p.stop());
  assert.deepEqual(await Promise.all([p.get('hello', 'en'), p.get('你好', 'zh'), p.get('x'.repeat(100), 'en'), p.get(null, 'en'), p.get('hi', 'xx')]), ['/həˈloʊ/', 'nǐ hǎo', '', '', '']);
  const waiting = p.get('hello', 'en');
  p.stop();
  assert.equal(await waiting, '');
  assert.equal(await p.get('hello', 'en'), '/həˈloʊ/'); // starts again
});
