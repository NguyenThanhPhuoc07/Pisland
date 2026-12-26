'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { phrase } = require('../src/main/translate-phrases');
const { translateStyled, tidy, neutralYou } = require('../src/main/translate-style');

test('knows everyday phrases in any spelling', () => {
  assert.equal(phrase('best regard', 'en', 'vi'), 'Trân trọng');
  assert.equal(phrase('Best Regards,', 'en', 'vi'), 'Trân trọng,');
  assert.equal(phrase('You’re  welcome!', 'en', 'vi'), 'Không có gì!');
  assert.equal(phrase('how are you', 'en', 'vi'), 'Bạn có khoẻ không?');
  assert.equal(phrase('how are you?!', 'en', 'vi'), 'Bạn có khoẻ không?!');
  assert.equal(phrase('break a leg', 'en', 'vi'), 'Chúc may mắn');
  assert.equal(phrase('chúc may mắn', 'vi', 'en'), 'Good luck');
  assert.equal(phrase('không có gì', 'vi', 'en'), "You're welcome");
  assert.equal(phrase('cam on ban', 'vi', 'en'), 'Thank you'); // no accents
  assert.equal(phrase('best regards', 'en', 'ja'), '');
  assert.equal(phrase('the report is ready', 'en', 'vi'), '');
  assert.equal(phrase('sao nhãng', 'vi', 'en'), 'distracted'); // the engine says "Star of the label"
  assert.equal(phrase('xao nhang', 'vi', 'en'), 'distracted');
  assert.equal(phrase('slow', 'en', 'vi'), ''); // "~": only Vietnamese "lề mề" is looked up
  assert.equal(phrase('lề mề', 'vi', 'en'), 'slow');
});

test('answers a short word like a dictionary', async () => {
  const engine = async (texts) => texts.map((t) => ({ 'Máy tính.': 'The computer.', 'Tôi.': 'I.', 'Hôm nay trời đẹp.': 'The weather is nice today.', 'Dog.': 'Chó.' })[t] || t);
  assert.equal(await translateStyled('máy tính', 'vi', 'en', engine), 'computer');
  assert.equal(await translateStyled('tôi', 'vi', 'en', engine), 'I');
  assert.equal(await translateStyled('hôm nay trời đẹp', 'vi', 'en', engine), 'The weather is nice today');
  assert.equal(await translateStyled('dog', 'en', 'vi', engine), 'chó');
});

test('translates single words the engine gives back unchanged', async () => {
  const asked = [];
  const know = { 'To zorp.': 'Để véo von.', 'This is a zorp.': 'Đây là một sự véo von.', 'The zorp.': 'Zorp.', 'Make.': 'Làm đi.', 'Leave.': 'Rời đi.' };
  const engine = async (texts) => { asked.push(...texts); return texts.map((t) => know[t] || t); };
  const go = (t, from = 'en', to = 'vi') => translateStyled(t, from, to, engine);
  assert.equal(await go('pinch'), 'véo, kẹp');
  assert.equal(await go('Pinch.'), 'Véo, kẹp.');
  assert.deepEqual(asked, []);
  assert.equal(await go('pinched'), 'véo, kẹp'); // a form of it
  assert.equal(await go('banned'), 'cấm, lệnh cấm');
  assert.equal(await go('zorp'), 'véo von'); // by what it means inside sentences
  assert.equal(await go('blargh'), 'blargh');
  for (const name of ['Mark', 'London', 'Zorp', 'iPhone', 'NASA']) assert.equal(await go(name), name);
  assert.equal(await go('leave'), 'rời đi');
  assert.equal(await go('pinch', 'en', 'fr'), 'pinch'); // the list is Vietnamese only
  assert.equal(await go('to pinch'), 'véo, kẹp');
  assert.equal(await translateStyled('to run', 'en', 'vi', async () => ['Để chạy.']), 'chạy');
  assert.equal(await go('véo', 'vi', 'en'), 'pinch');
  assert.equal(await go('áo', 'vi', 'en'), 'shirt');
  assert.equal(await go('pinch me'), 'Pinch me');
});

test('tidies a line for the engine', () => {
  assert.deepEqual(tidy('i dont know what u mean', 'en'), { text: "I don't know what you mean.", added: '.' });
  assert.deepEqual(tidy('can you help', 'en'), { text: 'Can you help?', added: '?' });
  assert.deepEqual(tidy('bạn đi đâu', 'vi'), { text: 'Bạn đi đâu?', added: '?' });
  assert.deepEqual(tidy('Already fine!', 'en'), { text: 'Already fine!', added: '' });
  assert.equal(tidy('iPhone case', 'en').text, 'iPhone case.');
  assert.equal(tidy("don't, e-im i.e. U.S.", 'en').text, "Don't, e-im i.e. U.S.");
  assert.equal(tidy('今日は寒い', 'ja').text, '今日は寒い。');
  assert.equal(tidy('u dont', 'fr').text, 'U dont.'); // chat spellings are English only
});

test('uses "bạn" for you, but leaves other people alone', () => {
  assert.equal(neutralYou('Can you help?', 'Anh có thể giúp không?'), 'Bạn có thể giúp không?');
  assert.equal(neutralYou('It is up to you.', 'Tuỳ cậu.'), 'Tuỳ bạn.');
  for (const [en, vi] of [['Do you know him?', 'Anh có biết anh ấy không?'], ['I love you.', 'Anh yêu em.'], ['It is cold.', 'Anh thấy lạnh.'], ['Do you speak English?', 'Anh nói tiếng Anh không?']]) assert.equal(neutralYou(en, vi), vi);
  assert.equal(neutralYou('Are you free?', 'Thanh có danh sách không, anh?'), 'Thanh có danh sách không, bạn?');
});

test('keeps the layout and sends only unknown text to the engine', async () => {
  const sent = [];
  const engine = async (texts) => { sent.push(...texts); return texts.map((t) => `<${t.slice(0, -1)}>${t.slice(-1)}`); };
  const go = (t, from = 'en', to = 'vi') => translateStyled(t, from, to, engine);
  assert.equal(await go('1. open it\n\n  - click here\n---\nBest regards,'), '1. <Open it>\n\n  - <Click here>\n---\nTrân trọng,');
  assert.deepEqual(sent, ['Open it.', 'Click here.']);
  assert.equal(await go('It works. Thank you very much! See the report. It is long.'), '<It works>. Cảm ơn bạn rất nhiều! <See the report. It is long>.');
  assert.equal(await go('dog'), '<Dog>');
  assert.equal(await translateStyled('dog', 'en', 'vi', async () => ['Chó.']), 'chó');
  assert.equal(await translateStyled('Dog', 'en', 'vi', async () => ['Chó.']), 'Chó');
  sent.length = 0;
  const long = 'The report by Dr. Smith is ready. '.repeat(30).trim();
  assert.equal((await go(long)).match(/report/g).length, 30); // nothing lost at the seams
  assert.ok(sent.length > 2 && sent.every((x) => x.length < 300 && /Dr\. Smith is ready\.$/.test(x)), sent.join('\n'));
  sent.length = 0;
  await go('今日は寒いです。明日は暑いです。', 'ja', 'en');
  assert.deepEqual(sent, ['今日は寒いです。明日は暑いです。']);
  sent.length = 0;
  await go('  \n🙂');
  assert.deepEqual(sent, []);
});

test('translates capital letters like small ones', async () => {
  const asked = [];
  const know = { 'This is very important.': 'Điều này rất quan trọng.', 'The NASA report.': 'Báo cáo của NASA.', 'Learn SQL in 30 days.': 'Học SQL trong 30 ngày.', 'Please read. Do it now.': 'Hãy đọc. Làm ngay.', 'Several.': 'Khác Biệt.', 'Vietnam.': 'Việt Nam.', 'Broken.': 'Hỏng S\uFFFD.', 'Tôi yêu việt nam.': 'I love Vietnam.' };
  const engine = async (texts) => { asked.push(...texts); return texts.map((t) => know[t] || t); };
  const go = (t, from = 'en', to = 'vi') => translateStyled(t, from, to, engine);
  assert.equal(await go('DISTINCT'), 'KHÁC BIỆT, RIÊNG BIỆT');
  assert.equal(await go('SELECT DISTINCT'), 'CHỌN CÁC GIÁ TRỊ KHÁC NHAU');
  assert.equal(await go('HELLO!'), 'XIN CHÀO!');
  for (const name of ['NASA', 'IT', 'SQL', 'MP3']) assert.equal(await go(name), name);
  assert.equal(await go('THIS IS VERY IMPORTANT'), 'ĐIỀU NÀY RẤT QUAN TRỌNG');
  assert.equal(await go('THE NASA REPORT'), 'BÁO CÁO CỦA NASA');
  assert.equal(await go('LEARN SQL IN 30 DAYS'), 'HỌC SQL TRONG 30 NGÀY');
  assert.equal(await go('PLEASE READ. DO IT NOW.'), 'HÃY ĐỌC. LÀM NGAY.');
  assert.equal(await go('TÔI YÊU VIỆT NAM', 'vi', 'en'), 'I LOVE VIETNAM');
  assert.equal(await go('several'), 'khác biệt'); // no capital inside one word
  assert.equal(await go('vietnam'), 'Việt Nam');
  assert.equal(await go('Broken'), 'Hỏng S'); // never half a letter
  asked.length = 0;
  await go('Use SELECT DISTINCT here. I am A.');
  assert.deepEqual(asked, ['Use SELECT DISTINCT here. I am A.']); // capitals among small letters stay
});
