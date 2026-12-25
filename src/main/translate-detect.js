'use strict';

// Guesses which of the supported languages a text is in, offline: by its script, or for Latin
// letters by the most common words and the letters typical of each language.

const SCRIPTS = [
  ['ja', /[\p{sc=Hiragana}\p{sc=Katakana}]/gu],
  ['ko', /\p{sc=Hangul}/gu],
  ['zh', /\p{sc=Han}/gu],
  ['th', /\p{sc=Thai}/gu],
  ['ar', /\p{sc=Arabic}/gu],
  ['hi', /\p{sc=Devanagari}/gu],
  ['ru', /\p{sc=Cyrillic}/gu],
];

// Characters that differ between Traditional and Simplified Chinese, in common words.
const HANT = /[這個們來說對時會過還沒為麼學開關東車長門問間見現點話語請謝買賣電腦國體書寫讀聽覺愛樂飛機場灣臺灣歡迎後從發經濟應該給讓認識誰歲幾號]/g;
const HANS = /[这个们来说对时会过还没为么学开关东车长门问间见现点话语请谢买卖电脑国体书写读听觉爱乐飞机场湾台欢迎后从发经济应该给让认识谁岁几号]/g;

// à, é, ô… are shared with French and others; these are Vietnamese only
const VI = /[ăđơưảạấầẩẫậắằẳẵặẻẽẹếềểễệỉĩịỏọốồổỗộớờởỡợủũụứừửữựỳỷỹỵ]/g;

const WORDS = {
  en: 'the and is are you to of in it that for was with on this have be at i my your we not can what how hello hi please thanks will do from they he she but me just like good know',
  vi: 'xin chao ban toi khong cua va la mot nhung duoc nguoi cho voi nay chung cam on anh em di dau gi the nao',
  fr: 'le la les des un une et est je tu il nous vous pas que qui dans pour sur avec ce cette bonjour merci mon ma mes sont au du ne suis oui très où à',
  de: 'der die das und ist ich du er wir ihr nicht ein eine einen mit auf für zu den dem von sie es was wie hallo danke bitte auch aber im am sind haben heute',
  es: 'el la los las un una y es yo tú no que de en por para con hola gracias mi su se está son pero muy como qué cómo del al me te lo hoy buenos días',
  it: 'il lo la gli le un una e è io tu non che di in per con ciao grazie mio sono ma molto come cosa del della al mi ti si oggi questo buongiorno anche dove',
  pt: 'o a os as um uma e é eu você não que de em por para com olá obrigado obrigada meu minha seu está são mas muito como do da no na se hoje isso bom dia',
  id: 'yang dan di ini itu saya kamu anda tidak untuk dengan dari ke ada adalah apa kami kita akan bisa sudah selamat terima kasih pagi juga mau pergi',
  nl: 'de het een en is ik je jij we niet van in op met voor dat die zijn hallo dank bedankt maar ook naar wat hoe heb vandaag deze mijn u hij zij goed',
  pl: 'i w na nie to jest się z do że jak co ja ty my on ona dzień dobry dziękuję proszę tak ale czy mam dla od po za mnie dziś bardzo gdzie',
  tr: 've bir bu ne için ile ben sen biz o çok değil var yok merhaba teşekkür teşekkürler ederim nasıl nasılsın evet hayır ama gibi daha bugün günaydın lütfen mi mı',
};
const SETS = Object.fromEntries(Object.entries(WORDS).map(([l, w]) => [l, new Set(w.split(' '))]));
const LETTERS = {
  fr: /[êèçùœîû]/g, de: /[ßäöü]/g, es: /[ñ¿¡]/g, pt: /[ãõ]/g, it: /[ìò]/g,
  pl: /[łąęśźżćń]/g, tr: /[ığş]/g,
};

const count = (text, re) => (text.match(re) || []).length;

/** The language id of `text`; English when nothing else fits. */
function detectLanguage(text) {
  const t = String(text).slice(0, 2000).normalize('NFC').toLowerCase();
  const latin = count(t, /\p{sc=Latin}/gu);
  const found = Object.fromEntries(SCRIPTS.map(([l, re]) => [l, count(t, re)]));
  const other = Object.values(found).reduce((a, b) => a + b, 0);
  // Asian scripts say more per character, so a few of them outweigh an English name or two
  if (other * 2 > latin) {
    if (found.ja && found.ja * 10 >= found.zh) return 'ja';
    const [best] = Object.entries(found).sort((a, b) => b[1] - a[1])[0];
    if (best === 'zh') return count(t, HANT) > count(t, HANS) ? 'zh-hant' : 'zh';
    if (best === 'ru') return /[іїєґ]/.test(t) ? 'uk' : 'ru';
    return best;
  }
  if (count(t, VI) * 12 >= latin && latin) return 'vi';
  const words = t.match(/\p{L}+/gu) || [];
  let best = 'en';
  let top = 0;
  for (const lang of Object.keys(SETS)) {
    const score = words.reduce((s, w) => s + (SETS[lang].has(w) ? 1 : 0), 0) + (LETTERS[lang] ? count(t, LETTERS[lang]) * 0.8 : 0);
    if (score > top) { top = score; best = lang; }
  }
  return best;
}

module.exports = { detectLanguage };
