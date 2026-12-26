'use strict';

// What happens to a text around the engine to make the result read naturally. The models were
// trained on clean, written sentences: "i have no idea" becomes "Tôi không có ý tưởng", while
// "I have no idea." becomes "Tôi không biết". So a line is tidied up before it is translated, and
// anything added is taken away again afterwards.

const { phrase } = require('./translate-phrases');
const { lookUp, fromCarriers, CARRIERS, ONE_WORD } = require('./translate-words');

const CHAT = {
  u: 'you', ur: 'your', r: 'are', pls: 'please', plz: 'please', thx: 'thanks', ty: 'thank you', idk: "I don't know",
  btw: 'by the way', tmr: 'tomorrow', tmrw: 'tomorrow', msg: 'message', gonna: 'going to', wanna: 'want to', gotta: 'have to',
  im: "I'm", ive: "I've", dont: "don't", doesnt: "doesn't", didnt: "didn't", cant: "can't", couldnt: "couldn't", wont: "won't",
  wouldnt: "wouldn't", isnt: "isn't", arent: "aren't", wasnt: "wasn't", havent: "haven't", hasnt: "hasn't", youre: "you're",
  theyre: "they're", whats: "what's", thats: "that's", asap: 'as soon as possible',
};
const EN_QUESTION = /^(how|what|who|whose|where|when|why|which|can|could|do|does|did|is|are|am|was|were|will|would|shall|should|have you|has|may i|any)\b/i;
const VI_QUESTION = /(^|\s)(không|chưa|hả|à|gì|nào|đâu|ai|sao|thế nào|bao nhiêu|mấy giờ|bao giờ|khi nào|phải không|được không)$/i;
// between sentences, but not after "Mr." or an initial
const SENTENCE_GAP = /(?<=[.!?…])(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|No|TP|[A-Z])\.)\s+|(?<=[。！？])(?=.)/u;
const CHUNK = 240; // long paragraphs go in pieces of whole sentences, so typing at the end is quick
const UNSPACED = ['ja', 'zh', 'zh-hant', 'th'];
const SPACED = /^[\p{sc=Latin}\p{sc=Cyrillic}]/u;

// Capital letters throughout ("SELECT DISTINCT") read as noise to the engine: it copies them, makes words
// up or stops halfway. Such text is translated in small letters and the answer is put in capitals again.
const ACRONYMS = new Set('AI API APEC ASCII ASEAN ATM CEO CIA CPU DIY DNA ERD EU FAQ FBI FIFA GPA GPU GUI IDE IELTS IMF IO IOS IOT IP ISO LAN NASA NATO OK OOP OPEC OS RAM ROM SAAS SEO TOEFL TOEIC UEFA UFO UI UK UN UNESCO UNICEF URL USA USB USD UUID UX VAT VIP WAN WTO'.split(' '));
const ACRONYM_ALONE = /^(?:US|IT|PE)$/; // inside a sentence these are words: "DO IT NOW"
const isAcronym = (s) => ACRONYMS.has(s) || ACRONYM_ALONE.test(s);

function inSmall(text, from) {
  if (/\p{Ll}/u.test(text) || !/\p{Lu}.*\p{Lu}/u.test(text)) return '';
  const alone = !/\s/.test(text);
  const small = text.replace(/[\p{L}\p{M}\p{N}]+/gu, (w) => {
    const bare = w.normalize('NFD').replace(/\p{M}/gu, '');
    const keep = ACRONYMS.has(w) || /\d/.test(w) || /^[IVX]{2,}$/.test(w) || (alone && ACRONYM_ALONE.test(w))
      || (/^[A-ZĐ]{2,}$/.test(bare) && !/[AEIOUY]/.test(bare)); // no vowel: "SQL", "TPHCM"
    return keep ? w : w.toLocaleLowerCase(from);
  });
  return /\p{Ll}/u.test(small) ? small : '';
}

/** Tidies one line for the engine. Returns { text, added } where `added` is the punctuation put on. */
function tidy(line, from) {
  let t = line.replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
  if (from === 'en') {
    t = t.replace(/\b[a-z]+\b(?!['-])/g, (w, at) => (Object.hasOwn(CHAT, w) && t[at - 1] !== "'" && t[at - 1] !== '-' ? CHAT[w] : w))
      .replace(/\bi\b(?!\.)/g, 'I');
  }
  // "iPhone" keeps its own capitals
  if (SPACED.test(t) && !/^\p{Ll}+\p{Lu}/u.test(t)) t = t[0].toUpperCase() + t.slice(1);
  let added = '';
  if (!/[\p{P}\p{S}]$/u.test(t)) {
    if (from === 'ja' || from === 'zh' || from === 'zh-hant') added = '。';
    else if (SPACED.test(t)) added = (from === 'en' && EN_QUESTION.test(t)) || (from === 'vi' && VI_QUESTION.test(t)) ? '?' : '.';
  }
  return { text: t + added, added };
}

// The English "you" comes out as anh, cô or cậu at random. "Bạn" is right for anyone, so use it
// unless the sentence is about someone else or is affectionate, where the choice carries meaning.
const ABOUT_OTHERS = /\b(he|him|his|she|her|hers|they|brother|sister|sir|madam|miss|mr|mrs|ms|uncle|aunt|teacher|husband|wife|boyfriend|girlfriend|honey|darling|baby|love|english|england|britain|british|uk)\b/i;
function neutralYou(source, out) {
  if (!/\b(you|your|yours|yourself)\b/i.test(source) || ABOUT_OTHERS.test(source) || /(^|\P{L})em(?!\p{L})/iu.test(out)) return out;
  return out.replace(/(?<!\p{L})(anh|cô|cậu|ông|ngài)(?!\p{L})(?!\s+(ấy|ta|trai|gái|chị|giáo|dâu|bé|bà|họ|chủ|hùng|Quốc|ngữ|văn))/giu, (w) => (w[0] === w[0].toUpperCase() ? 'Bạn' : 'bạn'));
}

const PLACES = /^(?:Việt Nam|Hàn Quốc|Triều Tiên|Nhật Bản|Trung Quốc|Hoa Kỳ|Thái Lan|Đài Loan|Hồng Kông|Ấn Độ|Hà Nội|Hà Lan|Thuỵ Sĩ|Thụy Sĩ|Thuỵ Điển|Thụy Điển|Tây Ban Nha|Bồ Đào Nha|Ba Lan|Châu (?:Á|Âu|Phi|Mỹ))$/i;

function finish(source, sent, added, out, from, to) {
  let t = out.trim();
  if (added) t = t.replace(/[.?!。？！]$/, '');
  if (to === 'vi') t = neutralYou(sent, t);
  // a single lower-case word is looked up like in a dictionary: answer in lower case too. A Vietnamese
  // word is often two or three syllables ("máy tính"), and comes back as "The computer".
  const word = from === 'vi' ? /^\p{Ll}[\p{L}]*(?: [\p{L}]+){0,2}$/u.test(source) : /^\p{Ll}\S*$/u.test(source);
  if (added && word && to !== 'de') {
    if (to === 'en') t = t.replace(/^(?:the|a|an|it's|it is)\s+(?=\S)/i, '');
    // "make" is not an order: "làm đi"
    if (to === 'vi' && from === 'en') t = t.replace(/(?<!(?:^|\s)(?:rời|mất|ra|bỏ|giảm|quên|chết|trở))\s+(?:đi|ơi|rồi)$/i, '');
    if (!/^I\b/.test(t)) t = t[0] ? t[0].toLowerCase() + t.slice(1) : t;
    // "khác Biệt": one word, so no capitals inside it, unless it is a country
    if (to === 'vi') t = PLACES.test(t) ? t[0].toUpperCase() + t.slice(1) : t.replace(/(?<=\s)\p{Lu}(?=\p{Ll})/gu, (c) => c.toLowerCase());
  }
  // "to run" is the verb, not a purpose: "Để chạy"
  if (to === 'vi' && from === 'en' && /^to\s+\p{Ll}+$/iu.test(source)) t = t.replace(/^để\s+/i, '');
  return t;
}

/**
 * Single English words the engine gave back as they were: the list knows some by the word they are a form
 * of, and the engine may know the others inside a sentence. A capital means a name: "Smith" stays.
 */
async function rescue(jobs, engine) {
  const same = jobs.filter((j) => ONE_WORD.test(j.source) && j.known.toLowerCase() === j.source.toLowerCase());
  for (const j of same) j.known = lookUp(j.source, true) || j.known;
  const left = same.filter((j) => j.known === j.source && /^\p{Ll}{3,}$/u.test(j.source));
  if (!left.length) return;
  const out = await engine(left.flatMap((j) => CARRIERS.map((c) => c.put(j.source))));
  left.forEach((j, i) => { j.known = fromCarriers(j.source, out.slice(i * CARRIERS.length, (i + 1) * CARRIERS.length)) || j.known; });
}

const sentence = (s, caps) => (caps ? s.replace(/\p{L}/u, (c) => c.toUpperCase()) : s);

/**
 * Translates `text` line by line. `engine(texts)` translates a list of cleaned-up strings; known
 * phrases don't reach it. Indents, bullets, numbering and empty lines are kept as they are.
 */
async function translateStyled(text, from, to, engine) {
  const jobs = [];
  const gapIn = UNSPACED.includes(from) ? '' : ' ';
  const lines = text.split('\n').map((line) => {
    const [, lead, body] = line.match(/^(\s*(?:(?:[-*•–—]|\d{1,2}[.)])\s+)?)(.*?)\s*$/s);
    if (!/[\p{L}\p{N}]/u.test(body)) return [line];
    // look for known phrases sentence by sentence; the rest goes to the engine together
    const parts = [];
    for (let s of body.split(SENTENCE_GAP)) {
      const small = inSmall(s, from);
      const caps = !!small;
      s = small || s;
      const known = phrase(s, from, to) || (from === 'en' && to === 'vi' && (lookUp(s) || (isAcronym(s) && s)));
      const last = parts[parts.length - 1];
      if (known) parts.push({ known, caps });
      else if (last && last.source && last.caps === caps && last.source.length < CHUNK) last.source += gapIn + sentence(s, caps);
      else parts.push({ source: s, caps });
    }
    parts.forEach((p) => { if (p.source) { Object.assign(p, tidy(p.source, from)); jobs.push(p); } });
    return [lead, parts];
  });
  if (jobs.length) {
    const out = await engine(jobs.map((j) => j.text));
    // a letter cut in half, where the engine gave up in the middle of a word
    jobs.forEach((j, i) => { j.known = finish(j.source, j.text, j.added, out[i].replace(/\uFFFD+/g, ''), from, to); });
    if (from === 'en' && to === 'vi') await rescue(jobs, engine);
  }
  const gap = UNSPACED.includes(to) ? '' : ' ';
  return lines.map(([lead, parts]) => (parts ? lead + parts.map((p) => (p.caps ? p.known.toLocaleUpperCase(to) : p.known)).join(gap) : lead)).join('\n');
}

module.exports = { translateStyled, tidy, neutralYou };
