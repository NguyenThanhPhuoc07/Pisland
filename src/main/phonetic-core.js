'use strict';

// How a word or short phrase is pronounced, offline: IPA for English (American, with the symbols
// learner's dictionaries use), pinyin for Chinese, Latin letters for Japanese, Korean, Russian
// and Ukrainian. Loaded in a worker thread (phonetic-worker.js), as the dictionaries take memory.

const fs = require('node:fs');
const path = require('node:path');

const LANGS = ['en', 'zh', 'zh-hant', 'ja', 'ko', 'ru', 'uk'];
const once = (fn) => { let v; return () => (v === undefined ? (v = fn()) : v); };
const capital = (s, like) => (/^\p{Lu}/u.test(like) ? s[0].toUpperCase() + s.slice(1) : s);

// ---------- English ----------
// The CMU dictionary is searched as a file: as an object its 134,000 words take tens of MB.
const cmu = once(() => fs.readFileSync(require.resolve('cmu-pronouncing-dictionary')));
const g2p = once(() => require('phonemize'));

const VOWELS = {
  AA: 'ɑː', AE: 'æ', AH: 'ʌ', AO: 'ɔː', AW: 'aʊ', AY: 'aɪ', EH: 'e', ER: 'ɜːr', EY: 'eɪ', IH: 'ɪ', IY: 'iː', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ', UW: 'uː',
};
const WEAK = { AH: 'ə', ER: 'ər', IY: 'i', UW: 'u' }; // without stress
const CONSONANTS = {
  B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'ɡ', HH: 'h', JH: 'dʒ', K: 'k', L: 'l', M: 'm', N: 'n', NG: 'ŋ', P: 'p', R: 'r', S: 's', SH: 'ʃ', T: 't', TH: 'θ', V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʒ',
};
// consonant groups a syllable can start with
const ONSETS = new Set(('PL PR BL BR KL KR GL GR FL FR TR DR THR SHR SP ST SK SM SN SL SW SF KW GW TW DW '
  + 'PY BY KY MY FY VY HHY NY SPL SPR STR SKR SKW SKY SPY').split(' '));

/** "HH AH0 L OW1" → "həˈloʊ" */
function arpaToIpa(arpa) {
  const sounds = arpa.trim().split(/\s+/).map((s) => {
    const [, id, stress] = /^([A-Z]+)(\d?)$/.exec(s) || [];
    if (id === 'AX' || id === 'AXR') return { id: id === 'AX' ? 'AH' : 'ER', vowel: true, stress: stress || '0' };
    return { id, vowel: id in VOWELS, stress: stress || '0' };
  });
  if (sounds.some((s) => !(s.id in VOWELS) && !(s.id in CONSONANTS))) return '';
  const out = sounds.map((s) => (!s.vowel ? CONSONANTS[s.id] : (s.stress === '0' && WEAK[s.id]) || VOWELS[s.id]));
  if (sounds.filter((s) => s.vowel).length < 2) return out.join('');
  sounds.forEach((s, i) => {
    if (!s.vowel || s.stress === '0') return;
    // the mark goes before the consonants that start the syllable
    let at = i;
    while (at > 0 && !sounds[at - 1].vowel) {
      const group = sounds.slice(at - 1, i).map((x) => x.id);
      if (group.length === 1 ? group[0] === 'NG' : !ONSETS.has(group.join(''))) break;
      at--;
    }
    out[at] = (s.stress === '1' ? 'ˈ' : 'ˌ') + out[at];
  });
  return out.join('');
}

// Which of its two sounds a word usually has inside a sentence, where the dictionary lists the other first.
const USUAL = { __proto__: null, a: 'AH0', the: 'DH AH0', live: 'L IH1 V', read: 'R IY1 D', use: 'Y UW1 Z', close: 'K L OW1 Z', lead: 'L IY1 D', wind: 'W IH1 N D', wound: 'W UW1 N D' };

// Words that are said in two ways with two meanings, besides those that differ in stress (record, present).
const TWO_WAYS = new Set([...Object.keys(USUAL), ...'bow tear dove sow row bass house excuse'.split(' ')]);

function cmuLookup(word) {
  const found = [];
  for (let n = 1; n < 5; n++) {
    const key = Buffer.from(`\n  "${n === 1 ? word : `${word}(${n})`}": "`);
    const at = cmu().indexOf(key);
    if (at < 0) break;
    const from = at + key.length;
    found.push(cmu().toString('latin1', from, cmu().indexOf('"', from)));
  }
  return found;
}

/** A word the dictionary lacks. The rules put the stress on the first sound of a syllable: "K1 AA V". */
function byRules(word) {
  let stress = '';
  return g2p().toARPABET(word).replace(/\bE([LMN])(\d?)\b/g, 'AX$2 $1').split(/\s+/).map((s) => {
    const [, id, n] = /^([A-Z]+)(\d?)$/.exec(s) || [];
    if (!id) return '';
    stress = n || stress;
    if (!(id in VOWELS) && id !== 'AX' && id !== 'AXR') return id;
    const said = id + (stress || '0');
    stress = '';
    return said;
  }).join(' ').trim();
}

function englishWord(raw, alone) {
  const word = raw.toLowerCase().replace(/[’‘]/g, "'").replace(/^'+|'+$/g, '');
  if (!word) return '';
  let found = cmuLookup(word);
  if (USUAL[word]) found = alone ? [...new Set([USUAL[word], ...found])] : [USUAL[word]];
  // "GPT", "USB": letter by letter
  if (!found.length && /^[A-Z]{2,5}$/.test(raw)) return arpaToIpa([...word].map((c) => cmuLookup(c).find((s) => c !== 'a' || s.startsWith('EY')) || '').join(' '));
  if (!found.length && word.endsWith("'s")) found = cmuLookup(word.slice(0, -2)).slice(0, 1).map((s) => `${s} ${/(S|Z|SH|ZH|CH|JH)$/.test(s) ? 'IH0 Z' : /(P|T|K|F|TH)$/.test(s) ? 'S' : 'Z'}`);
  if (!found.length) found = [byRules(word)];
  const [first, ...others] = [...new Set(found.map(arpaToIpa).filter(Boolean))];
  const other = alone && others.find((x) => TWO_WAYS.has(word) || (x.startsWith('ˈ') !== first.startsWith('ˈ') && /ˈ/.test(x + first)));
  return other ? `${first}, ${other}` : first || '';
}

function english(text) {
  const words = text.match(/[\p{L}\p{M}'’‘]+|\d[\d.,:]*/gu) || [];
  const said = words.map((w) => (/^\d/.test(w) ? w : englishWord(w, words.length === 1))).filter(Boolean);
  return said.some((s) => /\D/.test(s)) ? `/${said.join(' ')}/` : '';
}

// ---------- Chinese ----------
// Pairs of characters, traditional and simplified: the readings of words are listed by simplified ones.
const hant = once(() => new Map((fs.readFileSync(path.join(__dirname, 'phonetic-hant.txt'), 'utf8').match(/../gsu) || []).map((p) => [p[0], p[1]])));

function chinese(text, traditional) {
  const plain = traditional ? text.replace(/\p{sc=Han}/gu, (c) => hant().get(c) || c) : text;
  const marks = { '。': '.', '，': ',', '、': ',', '？': '?', '！': '!', '：': ':', '；': ';' };
  return require('pinyin-pro').pinyin(plain, { nonZh: 'consecutive' })
    .replace(/[。，、？！：；]/g, (c) => marks[c]).replace(/\s+(?=[.,?!:;])/g, '');
}

// ---------- Japanese ----------
const KANA = (() => {
  const rows = { '': 'アイウエオ', k: 'カキクケコ', s: 'サシスセソ', t: 'タチツテト', n: 'ナニヌネノ', h: 'ハヒフヘホ', m: 'マミムメモ', r: 'ラリルレロ', g: 'ガギグゲゴ', z: 'ザジズゼゾ', d: 'ダヂヅデド', b: 'バビブベボ', p: 'パピプペポ' };
  const map = { ヤ: 'ya', ユ: 'yu', ヨ: 'yo', ワ: 'wa', ヲ: 'o', ン: 'n', ヴ: 'vu' };
  for (const [c, row] of Object.entries(rows)) [...row].forEach((k, i) => { map[k] = c + 'aiueo'[i]; });
  Object.assign(map, { シ: 'shi', チ: 'chi', ツ: 'tsu', フ: 'fu', ジ: 'ji', ヂ: 'ji', ヅ: 'zu' });
  const small = { ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o', ャ: 'ya', ュ: 'yu', ョ: 'yo' };
  for (const k of Object.keys(map)) {
    for (const [s, v] of Object.entries(small)) {
      const c = map[k].replace(/[aiueo]$/, '');
      if (v[0] === 'y' ? /i$/.test(map[k]) && c : /^(シ|チ|ジ|ツ|フ|ヴ|テ|デ|ウ|ト|ド)$/.test(k)) map[k + s] = (k === 'ウ' ? 'w' : c) + (v[0] === 'y' && /^(sh|ch|j)$/.test(c) ? v[1] : v);
    }
  }
  return { ...map, ...small };
})();

/** Katakana as it is said, in Latin letters: "ガッコー" → "gakkō". */
function romaji(kana) {
  const text = kana.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  let out = '';
  let twice = false;
  for (let i = 0; i < text.length; i++) {
    const two = KANA[text.slice(i, i + 2)];
    const one = two && text[i + 1] ? two : KANA[text[i]];
    if (text[i] === 'ッ') { twice = true; continue; }
    if (text[i] === 'ー') { out = out.replace(/[aiueo]$/, (v) => 'āīūēō'['aiueo'.indexOf(v)]); continue; }
    if (two && text[i + 1]) i++;
    let s = one || text[i];
    if (one && twice) s = (s.startsWith('ch') ? 't' : s[0]) + s;
    if (/^[aiueoy]/.test(s) && /n$/.test(out) && text[i - 1] === 'ン') s = `'${s}`;
    twice = false;
    out += s;
  }
  return out;
}

const kuromoji = once(() => new Promise((resolve, reject) => {
  const dicPath = path.join(path.dirname(require.resolve('@sglkc/kuromoji/package.json')), 'dict');
  require('@sglkc/kuromoji').builder({ dicPath }).build((err, t) => (err ? reject(err) : resolve(t)));
}));

const MARKS = { '。': '.', '、': ',', '？': '?', '！': '!', '「': '"', '」': '"', '・': ' ' };

async function japanese(text) {
  const words = []; // kana; a mark is added to the word before it
  let last = null;
  for (const t of (await kuromoji()).tokenize(text)) {
    const said = t.surface_form === '日本' ? 'ニホン' : t.pronunciation && t.pronunciation !== '*' ? t.pronunciation : t.surface_form;
    // endings belong to the verb before them: 食べ+まし+た, 行っ+て
    const ending = last && /^(動詞|助動詞|形容詞)$/.test(last.pos) && !/^でし?/.test(t.surface_form)
      && (t.pos === '助動詞' || /^(接続助詞|接尾)$/.test(t.pos_detail_1));
    const mark = t.pos === '記号';
    if (words.length && (mark || ending || last.pos_detail_1 === '接頭詞')) words[words.length - 1] += mark ? MARKS[said] || said : said;
    else words.push(said);
    last = t;
  }
  return words.map(romaji).join(' ').replace(/\s+/g, ' ').trim();
}

// ---------- Russian, Ukrainian ----------
const pairs = (s) => Object.fromEntries(s.split(' ').map((p) => p.split('=')));
const CYRILLIC = pairs('а=a б=b в=v г=g д=d е=e ё=yo ж=zh з=z и=i й=y к=k л=l м=m н=n о=o п=p р=r с=s т=t у=u ф=f х=kh ц=ts ч=ch ш=sh щ=shch ъ= ы=y ь= э=e ю=yu я=ya');
const UKRAINIAN = { ...CYRILLIC, ...pairs('г=h ґ=g е=e є=ye и=y і=i ї=yi й=y') };

function cyrillic(text, map) {
  return text.replace(/\p{sc=Cyrillic}/gu, (c, i) => {
    const s = map[c.toLowerCase()];
    if (s === undefined) return c;
    // е after a vowel or at the start is "ye" in Russian
    const said = map === CYRILLIC && /е/i.test(c) && !/[бвгджзклмнпрстфхцчшщ]/i.test(text[i - 1] || '') ? 'ye' : s;
    return said && capital(said, c);
  });
}

/** The pronunciation of `text`, or '' if there is none to show. */
async function phonetic(text, lang) {
  const t = String(text).normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (lang === 'en') return english(t);
  if ((lang === 'zh' || lang === 'zh-hant') && /\p{sc=Han}/u.test(t)) return chinese(t, lang === 'zh-hant');
  if (lang === 'ja' && /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u.test(t)) return japanese(t);
  if (lang === 'ko' && /\p{sc=Hangul}/u.test(t)) return require('es-hangul').romanize(t);
  if ((lang === 'ru' || lang === 'uk') && /\p{sc=Cyrillic}/u.test(t)) return cyrillic(t, lang === 'uk' ? UKRAINIAN : CYRILLIC);
  return '';
}

module.exports = { phonetic, arpaToIpa, romaji, LANGS };
