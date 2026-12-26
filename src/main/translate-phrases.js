'use strict';

// Everyday phrases and idioms the engine translates word by word. English = Vietnamese; variants
// are separated by "|" and the first one on each side is what Pisland answers with.
// "~" marks a side that is only looked up in the other direction (it has a better-known match).
// Single words come last, in lower case: the engine reads "sao nhãng" as "star" + "label".
const PAIRS = `
Best regards|best regard|regards|kind regards|warm regards|with best regards = Trân trọng
Yours sincerely|sincerely|yours faithfully|yours truly = Trân trọng kính chào|kính thư
Dear Sir or Madam|dear sir/madam|to whom it may concern = Kính gửi Quý vị|kính gửi quý ông bà
Dear all|hi all|hi everyone|hello everyone = Chào mọi người|xin chào mọi người
Hello|hi|hey|hi there|hello there = Xin chào|chào|chào bạn|xin chào bạn
Good morning = Chào buổi sáng
Good afternoon = Chào buổi chiều
Good evening = Chào buổi tối
Good night|goodnight|sweet dreams = Chúc ngủ ngon|ngủ ngon|chúc bạn ngủ ngon|ngủ ngon nhé
Goodbye|bye|bye bye = Tạm biệt|chào tạm biệt
See you later|see you|see ya|see you soon|see you again = Hẹn gặp lại|hẹn gặp lại bạn|gặp lại sau nhé
See you tomorrow = Hẹn gặp bạn ngày mai|mai gặp nhé|hẹn mai gặp
How are you?|how are you doing?|how have you been?|how's it going? = Bạn có khoẻ không?|bạn khoẻ không?|bạn khỏe không?|bạn có khỏe không?|dạo này bạn thế nào?
I'm fine, thank you|i'm fine|i am fine|i'm good|i'm fine thanks = Tôi khoẻ, cảm ơn bạn|tôi khoẻ|tôi khỏe|mình khoẻ
And you?|what about you?|how about you? = Còn bạn thì sao?|còn bạn?|bạn thì sao?
Nice to meet you|pleased to meet you|it's nice to meet you|glad to meet you = Rất vui được gặp bạn|rất vui được làm quen|rất vui được làm quen với bạn
Long time no see|it's been a while|it has been a while = Lâu rồi không gặp|lâu quá không gặp|đã lâu không gặp
What's up?|what is up?|sup? = Có gì mới không?|dạo này có gì mới không?
What's your name?|what is your name? = Bạn tên là gì?|tên bạn là gì?|bạn tên gì?
How old are you? = Bạn bao nhiêu tuổi?|bạn mấy tuổi?
Where are you from? = Bạn đến từ đâu?|bạn là người nước nào?|bạn người ở đâu?
What are you doing? = Bạn đang làm gì vậy?|bạn đang làm gì?|bạn đang làm gì thế?|đang làm gì đó?|anh đang làm gì đó?|em đang làm gì đó?
Have you eaten yet?|have you eaten?|did you eat? = Bạn ăn cơm chưa?|bạn ăn gì chưa?|ăn cơm chưa?|ăn gì chưa?
Thank you|thanks|thank u = Cảm ơn bạn|cảm ơn|cám ơn|cám ơn bạn|xin cảm ơn
Thank you very much|thank you so much|thanks a lot|many thanks|thanks so much = Cảm ơn bạn rất nhiều|cảm ơn bạn nhiều|cảm ơn nhiều|cảm ơn rất nhiều
Thanks in advance|thank you in advance = Cảm ơn bạn trước|xin cảm ơn trước
You're welcome|you are welcome|don't mention it|my pleasure|no worries|not at all = Không có gì|không có chi|không có gì đâu
No problem = Không sao đâu|không vấn đề gì|không thành vấn đề
Sorry|i'm sorry|i am sorry = Xin lỗi|tôi xin lỗi|mình xin lỗi|xin lỗi bạn
I'm so sorry|i am so sorry|i'm really sorry = Tôi thật sự xin lỗi|tôi rất xin lỗi
Excuse me = Xin lỗi, cho tôi hỏi|xin phép
Sorry for the late reply|sorry for the delayed response|sorry for my late reply|apologies for the late reply = Xin lỗi vì đã trả lời muộn|xin lỗi vì trả lời muộn|xin lỗi vì trả lời trễ|xin lỗi vì đã trả lời trễ
Sorry to bother you|sorry for bothering you = Xin lỗi đã làm phiền bạn|xin lỗi vì đã làm phiền|xin lỗi vì làm phiền
Sorry for the inconvenience|we apologize for the inconvenience|sorry for any inconvenience = Xin lỗi vì sự bất tiện này
Take care|take care of yourself|stay healthy = Giữ gìn sức khoẻ nhé|nhớ giữ gìn sức khoẻ|nhớ giữ gìn sức khỏe|bảo trọng nhé|bảo trọng|giữ gìn sức khoẻ
Good luck|best of luck|good luck to you = Chúc may mắn|chúc bạn may mắn
Congratulations|congrats = Chúc mừng bạn|chúc mừng|xin chúc mừng
Happy birthday|happy birthday to you = Chúc mừng sinh nhật|sinh nhật vui vẻ|chúc mừng sinh nhật bạn|chúc bạn sinh nhật vui vẻ
Happy New Year = Chúc mừng năm mới
Merry Christmas = Giáng sinh an lành|chúc giáng sinh vui vẻ|giáng sinh vui vẻ
Have a nice day|have a good day|have a great day|have a nice day ahead = Chúc bạn một ngày tốt lành|chúc một ngày tốt lành|ngày mới tốt lành|chúc bạn ngày mới tốt lành
Have a nice weekend|have a good weekend|have a great weekend = Chúc bạn cuối tuần vui vẻ|cuối tuần vui vẻ|cuối tuần vui vẻ nhé
Have a safe trip|have a good trip|safe travels|bon voyage = Chúc bạn thượng lộ bình an|thượng lộ bình an|đi đường cẩn thận nhé|đi đường cẩn thận
Enjoy your meal|bon appetit = Chúc bạn ngon miệng|chúc ngon miệng|ăn ngon miệng nhé
Get well soon|hope you feel better soon|feel better soon = Chúc bạn mau khoẻ|mau khoẻ nhé|chúc mau khoẻ|chúc bạn mau khỏe|mau khỏe nhé
Cheers = Cạn ly|dô|zô
Welcome = Chào mừng bạn|chào mừng
Make yourself at home = Cứ tự nhiên như ở nhà nhé|cứ tự nhiên như ở nhà
I love you = Tôi yêu bạn|anh yêu em|em yêu anh|mình yêu bạn|tớ yêu cậu
I miss you|miss you = Tôi nhớ bạn|anh nhớ em|em nhớ anh|mình nhớ bạn|nhớ bạn quá
Looking forward to hearing from you|i look forward to hearing from you|looking forward to your reply|i look forward to your reply|looking forward to your response = Rất mong nhận được phản hồi của bạn|mong nhận được phản hồi từ bạn|mong sớm nhận được phản hồi của bạn|rất mong nhận được hồi âm của bạn
Looking forward to seeing you|i look forward to seeing you|i look forward to meeting you|looking forward to meeting you = Rất mong được gặp bạn|mong được gặp bạn
I hope this email finds you well|hope this email finds you well|i hope you are doing well|i hope you're doing well|hope you are doing well|hope you're doing well = Hy vọng bạn vẫn khoẻ|hi vọng bạn vẫn khoẻ|hy vọng bạn vẫn khỏe
Please find attached|please see attached|please see the attachment|please see the attached file|please find the attached file|please find attached the file = Vui lòng xem file đính kèm|vui lòng xem tệp đính kèm|bạn xem file đính kèm nhé
Please let me know|let me know = Hãy cho tôi biết nhé|vui lòng cho tôi biết|cho tôi biết nhé
Let me know if you have any questions|please let me know if you have any questions|feel free to ask if you have any questions|if you have any questions, please let me know = Nếu có thắc mắc gì, hãy cho tôi biết nhé|nếu có thắc mắc gì hãy cho tôi biết|có gì thắc mắc cứ hỏi nhé|nếu có câu hỏi gì hãy cho tôi biết
Feel free to contact me|please feel free to contact me|don't hesitate to contact me|please do not hesitate to contact me = Bạn cứ liên hệ với tôi nhé|đừng ngần ngại liên hệ với tôi
Thank you for your time|thanks for your time = Cảm ơn bạn đã dành thời gian
Thank you for your support|thanks for your support = Cảm ơn bạn đã ủng hộ|cảm ơn sự ủng hộ của bạn
Thank you for your help|thanks for your help|thank you for helping me = Cảm ơn bạn đã giúp đỡ|cảm ơn bạn đã giúp|cảm ơn sự giúp đỡ của bạn
As soon as possible|asap = Càng sớm càng tốt
By the way|btw = Nhân tiện|à mà|tiện thể
For your information|fyi = Để bạn nắm thông tin|báo để bạn biết
On behalf of = Thay mặt
I'm on my way|i am on my way|on my way|omw = Tôi đang trên đường tới|tôi đang trên đường|tôi đang đến|mình đang trên đường|tôi đang trên đường đến
I'll be right back|be right back|brb = Tôi quay lại ngay|mình quay lại ngay
Wait a minute|wait a moment|just a moment|one moment please|hold on|just a minute|one moment = Chờ một chút nhé|đợi một chút|chờ một chút|đợi chút nhé|chờ xíu|đợi xíu
Hurry up = Nhanh lên|nhanh lên nào
Let's go = Đi thôi|đi nào|mình đi thôi
Come on = Thôi nào|coi nào
You can do it|go for it|keep it up|hang in there = Cố lên|cố lên nhé|cố gắng lên
Well done|good job|nice work|great job|nice job = Làm tốt lắm|giỏi lắm|tốt lắm
Never mind|nevermind|forget it|forget about it = Thôi bỏ qua đi|thôi bỏ đi|bỏ qua đi|thôi không sao đâu
It's up to you|it is up to you|up to you = Tuỳ bạn|tùy bạn|tuỳ bạn thôi|tùy bạn thôi|tuỳ bạn quyết định
It depends|that depends = Còn tuỳ|còn tùy|tuỳ trường hợp|cũng tuỳ
I don't know|i do not know|idk|i have no idea|no idea = Tôi không biết|mình không biết|không biết nữa|tôi chẳng biết
I don't understand|i do not understand = Tôi không hiểu|mình không hiểu
I think so = Tôi nghĩ vậy|mình nghĩ vậy
I don't think so = Tôi không nghĩ vậy|mình không nghĩ vậy|tôi không nghĩ thế
I agree|i agree with you = Tôi đồng ý|mình đồng ý|tôi đồng ý với bạn
Of course|sure|certainly|absolutely|sure thing = Tất nhiên rồi|dĩ nhiên rồi|chắc chắn rồi|tất nhiên
Sounds good|sounds great|that sounds good = Nghe hay đấy|nghe ổn đấy|được đó
That makes sense|makes sense|it makes sense = Hợp lý đấy|có lý|hợp lý
Got it|i got it|noted|understood|well noted = Tôi hiểu rồi|đã hiểu|mình hiểu rồi|hiểu rồi|tôi đã nắm được
Are you sure? = Bạn có chắc không?|bạn chắc không?|chắc không?
Really?|seriously?|for real? = Thật à?|thật không?|thật hả?|thật sao?
Are you kidding me?|are you kidding?|you must be kidding|are you joking? = Bạn đùa à?|đùa à?|bạn đùa tôi à?
What a pity|what a shame|that's too bad|too bad = Tiếc quá|thật đáng tiếc|tiếc thật
Don't worry|do not worry|don't worry about it = Đừng lo|đừng lo lắng|đừng lo nhé
Calm down|take it easy|relax = Bình tĩnh nào|bình tĩnh|cứ từ từ thôi
Be careful|watch out = Cẩn thận nhé|cẩn thận|coi chừng
Shut up = Im đi|câm miệng
Leave me alone = Để tôi yên|hãy để tôi yên
Can you help me?|could you help me? = Bạn giúp tôi được không?|bạn có thể giúp tôi không?|giúp tôi với|bạn giúp mình được không?
How much is it?|how much is this?|how much does it cost?|how much does this cost?|how much? = Cái này bao nhiêu tiền?|bao nhiêu tiền?|bao nhiêu tiền vậy?|cái này giá bao nhiêu?|giá bao nhiêu?
What time is it? = Mấy giờ rồi?|bây giờ là mấy giờ?|bây giờ mấy giờ rồi?
Where is the toilet?|where is the restroom?|where is the bathroom? = Nhà vệ sinh ở đâu?|toilet ở đâu?
Could you say that again?|can you repeat that?|could you repeat that?|pardon? = Bạn nói lại được không?|bạn có thể nhắc lại không?
I'm hungry|i am hungry = Tôi đói bụng|tôi đói|mình đói quá|đói quá
I'm tired|i am tired = Tôi mệt|mệt quá|tôi mệt quá|mình mệt quá
I'm busy|i am busy = Tôi đang bận|mình đang bận|tôi bận rồi
I've been so busy lately|i have been very busy lately|i've been busy lately = Dạo này tôi bận quá|dạo này bận quá|dạo này công việc bận quá|dạo này mình bận quá
Let's get coffee tomorrow|let's grab a coffee tomorrow = Mai đi cà phê nhé|mai mình đi cà phê nhé|ngày mai đi cà phê nhé
Let's keep in touch|keep in touch|stay in touch = Giữ liên lạc nhé|nhớ giữ liên lạc nhé
Piece of cake|it's a piece of cake|a piece of cake = Dễ như ăn bánh|dễ ợt|dễ như trở bàn tay
Break a leg = Chúc may mắn~
Once in a blue moon = Năm thì mười hoạ|hiếm khi lắm|năm thì mười họa
It's raining cats and dogs|raining cats and dogs = Trời mưa như trút nước|mưa như trút nước|mưa tầm tã
Better late than never = Muộn còn hơn không|thà muộn còn hơn không
Practice makes perfect = Có công mài sắt, có ngày nên kim|trăm hay không bằng tay quen
When in Rome, do as the Romans do|when in rome = Nhập gia tuỳ tục|nhập gia tùy tục
Like father, like son = Cha nào con nấy
No pain, no gain = Có làm mới có ăn|có khổ luyện mới thành tài
Out of sight, out of mind = Xa mặt cách lòng
Actions speak louder than words = Hành động quan trọng hơn lời nói|nói ít làm nhiều
Don't judge a book by its cover = Đừng trông mặt mà bắt hình dong|đừng đánh giá qua vẻ bề ngoài
Two heads are better than one = Hai cái đầu hơn một cái đầu|một cây làm chẳng nên non
Time flies|how time flies = Thời gian trôi nhanh thật|thời gian trôi nhanh quá
Speak of the devil = Vừa nhắc đã tới|vừa nhắc tào tháo, tào tháo đến
It's not my cup of tea|not my cup of tea = Đó không phải gu của tôi|không phải gu của tôi
I'm under the weather|i am under the weather|i'm feeling under the weather = Tôi thấy không được khoẻ|tôi không được khoẻ|tôi không được khỏe
So far so good = Đến giờ vẫn ổn|tới giờ vẫn ổn
To be honest|tbh|honestly = Nói thật là|thật lòng mà nói|nói thật
Long story short|to make a long story short = Nói ngắn gọn là|tóm lại là
Work in progress|wip = Đang thực hiện|đang làm dở
To be continued = Còn tiếp
Coming soon = Sắp ra mắt|sắp có
Out of stock|sold out = Hết hàng|đã hết hàng|cháy hàng
On sale = Đang giảm giá
Free shipping = Miễn phí vận chuyển|freeship|miễn phí giao hàng
Terms and conditions|terms & conditions = Điều khoản và điều kiện
All rights reserved = Đã đăng ký bản quyền|bảo lưu mọi quyền
Select distinct = Chọn các giá trị khác nhau~
Group by = Nhóm theo
Order by|sort by = Sắp xếp theo
API key = Khoá API|khóa API
Primary key = Khoá chính|khóa chính
Foreign key = Khoá ngoại|khóa ngoại
Inner join = Phép nối trong|kết trong
Left join = Phép nối trái|kết trái
Right join = Phép nối phải|kết phải
Outer join = Phép nối ngoài|kết ngoài
Stored procedure = Thủ tục lưu trữ|thủ tục nội tại
Begin transaction = Bắt đầu giao dịch
Commit transaction = Xác nhận giao dịch
Rollback transaction = Hoàn tác giao dịch|huỷ giao dịch|hủy giao dịch
Not null = Không được rỗng~
Is null = Là rỗng~
Drop table = Xoá bảng|xóa bảng
Union all = Gộp tất cả~
Do not enter|no entry = Cấm vào|cấm đi vào
No smoking = Cấm hút thuốc|không hút thuốc|cấm hút thuốc lá
No parking = Cấm đỗ xe|cấm đậu xe
distracted = sao nhãng|xao nhãng|sao lãng|xao lãng|mất tập trung
absent-minded = lơ đễnh|đãng trí|đãng trí quá
hard-working|diligent|industrious = chăm chỉ|siêng năng|cần cù|chịu khó
shy|timid = ngại ngùng|nhút nhát|e thẹn|rụt rè
clumsy = hậu đậu|vụng về
insecure = tự ti
kind|kind-hearted = tốt bụng
adorable = đáng yêu
funny|humorous = hài hước
uncomfortable = khó chịu
self-pity = tủi thân
homesick = nhớ nhà
jealous|envious = ghen tị|ghen tỵ|ganh tị
regret = hối hận|tiếc nuối
grateful|thankful = biết ơn
proud = tự hào
nervous = hồi hộp
spacious|roomy = rộng rãi
messy = bừa bộn|bừa bãi
neat|tidy = gọn gàng
cheap = rẻ|rẻ quá
sluggish|lethargic = uể oải
slow~ = lề mề|chậm chạp
be late|late = đi muộn|đi trễ|đến muộn|đến trễ
get off work|finish work = tan làm|tan ca
colleague|coworker = đồng nghiệp
homework = bài tập về nhà
fail a class|fail a subject = trượt môn|rớt môn
take attendance|roll call = điểm danh
skip class = cúp học|trốn học|cúp tiết|trốn tiết
flirt = thả thính
make up~ = làm lành
broken rice = cơm tấm
bun cha = bún chả
bread = bánh mì
go drinking = nhậu|đi nhậu
cough = ho
see a doctor = khám bệnh|đi khám bệnh|đi khám
medicine = thuốc
traffic jam = kẹt xe|tắc đường|tắc xe|kẹt đường
motorbike|motorcycle = xe máy
get gas = đổ xăng
bank transfer = chuyển khoản
exams~ = thi cử
study for exams = ôn thi
on time = đúng giờ|đúng hẹn
embarrassed|ashamed = xấu hổ|ngượng|ngại quá|quê quá
check~ = kiểm tra
headache = đau đầu|nhức đầu
flu = cảm cúm|bị cúm
pinch~ = véo
scratch~ = gãi
hit~ = đập
climb~ = leo|trèo
wade~ = lội
look~ = nhìn
lock~ = khoá|khóa
pull~ = kéo
shirt~ = áo
socks~ = tất|vớ
chili pepper~ = ớt
fish sauce~ = mắm|nước mắm
rambutan~ = chôm chôm
`;

/** The comparable form of a phrase: case, spacing, quotes and closing punctuation don't matter. */
function canon(text) {
  return text.normalize('NFC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/[\s.,!?…:;~]+$/, '').trim();
}

const en = new Map(); // canon English -> Vietnamese
const vi = new Map();
for (const line of PAIRS.trim().split('\n')) {
  const [left, right] = line.split(' = ').map((side) => side.split('|'));
  const onlyFromEn = right[0].endsWith('~');
  const onlyFromVi = left[0].endsWith('~');
  if (!onlyFromVi) for (const p of left) if (!en.has(canon(p))) en.set(canon(p), right[0].replace('~', ''));
  if (!onlyFromEn) for (const p of right) if (!vi.has(canon(p))) vi.set(canon(p), left[0].replace('~', ''));
}

// Vietnamese typed without accents ("cam on ban") is found too, as the engine can't read it.
const plain = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
const viPlain = new Map();
for (const [k, v] of vi) if (!viPlain.has(plain(k))) viPlain.set(plain(k), v);

/** The natural translation of a whole phrase between English and Vietnamese, or ''. */
function phrase(text, from, to) {
  const book = from === 'en' && to === 'vi' ? en : from === 'vi' && to === 'en' ? vi : null;
  const key = canon(text);
  const hit = book && (book.get(key) || (book === vi && plain(key) === key && viPlain.get(key)));
  if (!hit) return '';
  const end = text.trim().match(/[.,!?…:;]+$/); // "Best regards," keeps its comma
  return end ? hit.replace(/\?$/, '') + end[0] : hit;
}

module.exports = { phrase };
