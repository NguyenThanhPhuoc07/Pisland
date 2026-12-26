'use strict';

// Single English words in Vietnamese. The engine knows most of these inside a sentence, but gives them
// back unchanged when they stand alone ("pinch" → "Pinch"), or picks an odd meaning. The most usual
// meaning comes first. Forms such as "pinched" are found through the word they come from.
const LIST = `
aardvark=lợn đất; abide=tuân theo, chịu đựng; abysmal=tồi tệ, thậm tệ; accent=giọng, trọng âm; ace=quân át, xuất sắc; acorn=quả sồi
akin=giống, tương tự; album=album, tập ảnh; ally=đồng minh; alpha=alpha; amber=hổ phách; amp=ampe, bộ khuếch đại; amuse=làm vui, giải trí
anagram=phép đảo chữ; anorak=áo khoác có mũ; apostrophe=dấu nháy đơn; apple=quả táo; apt=thích hợp, có khuynh hướng; arc=hình cung, vòng cung
arcade=khu trò chơi, dãy cửa hàng có mái vòm; arcane=bí ẩn, khó hiểu; arch=mái vòm, vòm; arisen=đã phát sinh; arose=đã phát sinh; arrow=mũi tên
ash=tro; ashcan=thùng rác; ass=mông, con lừa; assembler=trình hợp dịch, thợ lắp ráp; asterisk=dấu hoa thị; atlas=tập bản đồ; audible=nghe được
axis=trục; backspace=phím xoá lùi; baffle=làm bối rối; ban=cấm, lệnh cấm; banal=tầm thường, sáo rỗng; bandwagon=trào lưu
bang=tiếng nổ, đập mạnh; banner=biểu ngữ, băng rôn; bar=quán bar, thanh, thỏi; bark=sủa, vỏ cây; baroque=phong cách Baroque; bash=đập mạnh, tiệc tùng
bass=âm trầm, cá vược; baud=baud (đơn vị tốc độ truyền); beam=chùm sáng, xà nhà; bean=hạt đậu; bell=chuông; bent=cong, bị bẻ cong; beta=beta, bản thử nghiệm
bigot=kẻ cố chấp; bill=hoá đơn, dự luật; billfold=ví tiền; bin=thùng rác; bitmap=ảnh bitmap; blew=đã thổi; blob=giọt, đốm; blues=nhạc blues, nỗi buồn
bob=nhấp nhô, tóc ngắn; bog=đầm lầy; boggle=sửng sốt; bolt=bu lông, tia chớp; bond=trái phiếu, mối liên kết; boot=ủng, khởi động; bore=làm chán, khoan
bound=bị ràng buộc, giới hạn; bout=trận đấu, cơn; breeze=gió nhẹ; brush=bàn chải, chải; buck=đô la, hươu đực; bug=lỗi phần mềm, con bọ; bugger=tên khốn
bull=bò đực; bump=va vào, chỗ u lên; bunch=chùm, bó; bush=bụi cây; byte=byte; cable=dây cáp; caffeine=caffein; cam=cam, máy quay; can=có thể, lon
canonical=chính tắc, chuẩn mực; cant=lời đạo đức giả; carbon=cacbon; carrier=hãng vận chuyển, người mang; carry=mang, vác; cassette=băng cassette
cater=phục vụ ăn uống; cellular=thuộc tế bào, di động; cent=xu; champagne=rượu sâm banh; chap=anh chàng, nứt nẻ; char=cháy sém, ký tự; checker=người kiểm tra, quân cờ
cheek=má; chip=con chip, khoai tây chiên; chop=chặt, băm; choral=thuộc hợp xướng; chuck=ném, quăng; chunk=khúc, miếng lớn; cite=trích dẫn; click=nhấp chuột
cliff=vách đá; clip=cái kẹp, đoạn phim ngắn; clique=bè phái, nhóm nhỏ; cobbler=thợ sửa giày; coin=đồng xu, đặt ra từ mới; colon=dấu hai chấm, ruột kết
comma=dấu phẩy; commentator=bình luận viên; common=phổ biến, chung; composite=tổng hợp, ghép; con=lừa đảo, mặt trái; concatenate=nối chuỗi, ghép nối
conception=quan niệm, sự thụ thai; concerto=bản concerto; concur=đồng ý, tán thành; container=thùng chứa, công-ten-nơ; continual=liên tục, liên miên
converse=trò chuyện, điều ngược lại; cookie=bánh quy; copy=sao chép, bản sao; correlate=tương quan; crass=thô lỗ; creed=tín ngưỡng; creep=bò, rón rén
cricket=con dế, môn cricket; crunch=nhai giòn, tiếng lạo xạo; cube=khối lập phương; cubic=lập phương, khối; cuckoo=chim cu; cue=tín hiệu, gậy bi-a
cup=tách, cốc; custard=sữa trứng; daft=ngớ ngẩn; dash=lao tới, dấu gạch ngang; datum=dữ liệu, dữ kiện; debugger=trình gỡ lỗi; decay=phân rã, sâu răng
deck=boong tàu, bộ bài; deduce=suy ra; deem=cho là, coi như; delta=delta, châu thổ; deny=phủ nhận, từ chối; derange=làm rối loạn; derive=bắt nguồn, suy ra
destine=định sẵn; detach=tháo rời, tách ra; detectable=có thể phát hiện; devious=xảo quyệt; devise=nghĩ ra, sáng chế; dice=xúc xắc; dim=mờ, lờ mờ
ditch=mương, vứt bỏ; ditto=như trên; divert=chuyển hướng; dodge=né tránh; doe=hươu cái; dole=trợ cấp thất nghiệp; don=mặc vào; doom=diệt vong, sự diệt vong
dot=dấu chấm; drew=đã vẽ; drivel=lời nhảm nhí; duff=vô dụng; echo=tiếng vang; ego=cái tôi; electron=electron, điện tử; elitist=theo chủ nghĩa tinh hoa
enterprise=doanh nghiệp; eraser=cục tẩy; ergo=do đó; err=sai lầm; even=thậm chí, bằng phẳng, chẵn; express=bày tỏ, nhanh, tốc hành; fainter=mờ hơn; fed=đã cho ăn
fender=tấm chắn bùn; fiddle=đàn vĩ cầm, nghịch; finer=mịn hơn, tốt hơn; fizzy=có ga, sủi bọt; flash=tia sáng, đèn flash; flaw=khuyết điểm; float=nổi, trôi nổi
floppy=mềm, đĩa mềm; fluffy=mềm mịn, bông xù; flush=xả nước, đỏ bừng mặt; font=phông chữ; forbade=đã cấm; fork=cái nĩa; forth=về phía trước; framework=khuôn khổ, khung
frank=thẳng thắn; fringe=rìa, tóc mái; fry=chiên, rán; fudge=kẹo mềm; fuller=đầy hơn; fusion=sự hợp nhất, phản ứng tổng hợp; fuss=làm ầm ĩ; fussy=cầu kỳ, kén chọn
galactic=thuộc thiên hà; gap=khoảng trống, khoảng cách; garble=làm sai lệch; gas=khí, xăng; gasp=thở hổn hển; gene=gen; gibberish=lời vô nghĩa; gig=buổi diễn, việc ngắn hạn
gin=rượu gin; glean=lượm lặt; gnome=thần lùn; golf=môn gôn; goodies=đồ ngon, quà; gossip=buôn chuyện, tin đồn; grace=sự duyên dáng, ân sủng
graffiti=hình vẽ trên tường; graffito=hình vẽ trên tường; grammatical=thuộc ngữ pháp; grant=trợ cấp, cấp cho; grim=ảm đạm, dữ tợn; gross=tổng, thô thiển
guinea=đồng ghi-nê; guitar=đàn ghi-ta; hack=xâm nhập máy tính, mẹo; hacker=tin tặc; ham=giăm bông; hammer=cái búa; handicap=khuyết tật, bất lợi; hardback=sách bìa cứng
harden=làm cứng, cứng lại; hardy=khoẻ mạnh, dẻo dai; hasty=vội vàng; hay=cỏ khô; heap=đống; heresy=dị giáo; heroin=ma tuý heroin; hexadecimal=hệ thập lục phân
hindsight=nhận thức muộn; hit=đánh, trúng; hog=con lợn; horde=đám đông; huh=hả; hum=ngân nga, vo ve; hut=túp lều; hydrogen=hydro; idiosyncratic=mang phong cách riêng
illiterate=mù chữ; impose=áp đặt; impulse=sự thôi thúc, xung lực; inane=ngớ ngẩn; inch=inch (2,54 cm); incline=dốc, nghiêng; incur=gánh chịu; index=chỉ số, mục lục
infantile=trẻ con, ấu trĩ; inhabit=sinh sống; integer=số nguyên; inter=chôn cất; interface=giao diện; intrinsic=vốn có, bản chất; invade=xâm lược; ion=ion
irate=giận dữ; jack=cái kích, giắc cắm; jam=mứt, kẹt; jargon=biệt ngữ; jazz=nhạc jazz; jelly=thạch; jerk=giật mạnh, kẻ khó ưa; jest=nói đùa; jolly=vui vẻ
junction=ngã ba, giao lộ; junior=cấp dưới, đàn em; keen=ham mê, nhạy bén; ken=tầm hiểu biết; kernel=nhân, hạt; key=chìa khoá, phím; kit=bộ dụng cụ; lag=độ trễ, tụt lại
lager=bia lager; lane=làn đường, ngõ; lark=chim sơn ca; laser=tia laze; lay=đặt, để; lean=dựa vào, gầy; libel=phỉ báng; lisp=nói ngọng; loader=máy xúc, trình nạp
lodge=nhà nghỉ, trú ngụ; logic=lô-gic; logically=một cách hợp lý; logo=biểu trưng; lunatic=kẻ điên; lung=phổi; lyric=lời bài hát, trữ tình; mangle=làm hỏng, xé nát
mania=chứng cuồng; manning=bố trí nhân lực; mark=dấu, điểm số, đánh dấu; marketing=tiếp thị; may=có thể; megabyte=megabyte; melody=giai điệu; metro=tàu điện ngầm
mile=dặm; mill=nhà máy, cối xay; mimic=bắt chước; moan=rên rỉ, than vãn; mock=chế nhạo; mod=bản chỉnh sửa; module=mô-đun; moron=kẻ ngu ngốc; mortal=phàm trần, chí tử
muck=phân, bùn; muddle=lộn xộn; mug=cốc có quai, trấn lột; mundane=trần tục, tẻ nhạt; nay=không; nick=vết khía, biệt danh; nil=số không; node=nút; norm=chuẩn mực
novice=người mới vào nghề; null=rỗng, vô hiệu; numeral=chữ số; nun=nữ tu; oar=mái chèo; offhand=ứng khẩu; onus=trách nhiệm; opera=nhạc kịch; opus=tác phẩm
orbital=thuộc quỹ đạo; organ=cơ quan, đàn organ; outlook=triển vọng, quan điểm; overprice=định giá quá cao; overrode=đã ghi đè; overtone=hàm ý; ozone=ozon
pad=miếng lót, tập giấy; pan=cái chảo; panel=bảng, ban hội thẩm; pant=thở hổn hển; par=mức ngang bằng; parenthesis=dấu ngoặc đơn; parity=sự ngang bằng
parrot=con vẹt; parse=phân tích cú pháp; pat=vỗ nhẹ; pedant=người câu nệ sách vở; pedantic=câu nệ, mô phạm; pedantry=tính câu nệ; peer=người ngang hàng, nhìn kỹ
pence=xu Anh; penny=đồng xu; per=mỗi, trên mỗi; petty=nhỏ nhặt; phrase=cụm từ; physic=thuốc; piano=đàn piano; pin=ghim, đinh ghim; pinch=véo, kẹp; pint=panh (đơn vị đo)
pitch=sân cỏ, cao độ, ném; pizza=bánh pizza; plotter=máy vẽ, kẻ âm mưu; ploy=mưu mẹo; poke=chọc, thúc; polar=thuộc địa cực; pole=cột, cực; pompous=khoa trương
pop=nhạc pop, nổ bốp; port=cảng, cổng; porter=người khuân vác; poster=áp phích; postscript=tái bút; postulate=giả định, tiên đề; pot=cái nồi, chậu; pound=bảng Anh, pao, đập
power=quyền lực, năng lượng, điện; premium=cao cấp, phí bảo hiểm; prevalent=phổ biến, thịnh hành; preview=xem trước; previous=trước, trước đó; prime=chính, số nguyên tố
pro=chuyên nghiệp, ưu điểm; protein=chất đạm; provoke=khiêu khích, gây ra; pseudo=giả; pudding=bánh pudding; pun=chơi chữ; punt=đá bóng, đánh cược; putt=gạt bóng gôn
python=con trăn; queen=nữ hoàng; queue=hàng đợi, xếp hàng; quibble=cãi vặt; rabid=dại, cuồng tín; rack=giá, kệ; radar=ra-đa; rag=giẻ; ram=cừu đực, đâm mạnh
ran=đã chạy; rang=đã reo; rant=nói huênh hoang, than phiền ầm ĩ; rave=nói say sưa, tiệc cuồng nhiệt; ray=tia; recursive=đệ quy; reign=trị vì, triều đại; rely=dựa vào, tin cậy
rend=xé rách; render=kết xuất, làm cho; resort=khu nghỉ dưỡng, viện đến; rhyme=vần, gieo vần; ribbon=ruy băng; rid=loại bỏ; rip=xé rách; rob=cướp; robot=người máy
rod=cây gậy, cần; roll=lăn, cuộn; roman=thuộc La Mã; root=rễ, gốc; rout=đánh bại hoàn toàn; rung=bậc thang, đã reo; rusty=gỉ sét; saga=truyện dài; sake=lợi ích, rượu sake
sample=mẫu; sane=tỉnh táo, lành mạnh; sang=đã hát; sank=đã chìm; scandal=vụ bê bối; scan=quét; scarlet=đỏ tươi; scotch=rượu Scotch, băng dính; scum=cặn bã
seal=hải cẩu, con dấu, niêm phong; sentient=có tri giác; serial=nhiều kỳ, nối tiếp; series=loạt, chuỗi; servant=người hầu; session=phiên, buổi; sexy=gợi cảm
shed=nhà kho, rụng; sheer=hoàn toàn, mỏng tang; shell=vỏ, vỏ sò; sic=nguyên văn; siding=tấm ốp tường; sigma=sigma; silicon=silic; sillier=ngớ ngẩn hơn; sine=hàm sin
skull=hộp sọ; slash=chém, dấu gạch chéo; slice=lát, cắt lát; slide=trượt, trang trình chiếu; slighter=nhẹ hơn; slot=khe, chỗ trống; smallish=hơi nhỏ; smith=thợ rèn
snag=trở ngại, vướng; sniff=ngửi, hít; sock=chiếc tất; sod=lớp cỏ; song=bài hát; sphere=hình cầu, lĩnh vực; spigot=vòi nước; spike=gai nhọn, tăng vọt; spool=ống cuộn
sprung=đã bật lên; spur=thúc đẩy, đinh thúc ngựa; square=hình vuông, quảng trường; squeeze=bóp, vắt; stall=quầy hàng, chết máy; standpoint=quan điểm; stark=hoàn toàn, trơ trụi
steer=lái, điều khiển; stereo=âm thanh nổi; sterling=đồng bảng Anh; stream=dòng suối, luồng, phát trực tuyến; stress=căng thẳng, trọng âm; studio=phòng thu, trường quay
stun=làm choáng; stunt=pha mạo hiểm, kìm hãm; subroutine=chương trình con; subset=tập hợp con; sue=kiện; suit=bộ com lê, phù hợp; sum=tổng, số tiền; sung=đã hát
superior=cao cấp hơn, cấp trên; sustain=duy trì; swing=đu đưa, xích đu; swum=đã bơi; symphony=bản giao hưởng; syndicate=nghiệp đoàn, tổ chức; tab=thẻ, tab; tack=đinh mũ
tag=nhãn, thẻ, gắn thẻ; tailor=thợ may; take=lấy, cầm; taker=người nhận; tame=thuần hoá, thuần; taxi=xe taxi; temper=tính khí, cơn giận; tend=có xu hướng, chăm sóc
terminally=ở giai đoạn cuối; thread=sợi chỉ, luồng; tidy=gọn gàng, dọn dẹp; tin=thiếc, hộp thiếc; toad=con cóc; toe=ngón chân; token=mã thông báo, vật tượng trưng
tolerate=chịu đựng, khoan dung; toll=lệ phí cầu đường, thiệt hại; tome=cuốn sách dày; ton=tấn; top=đỉnh, trên cùng; tore=đã xé; toss=tung, ném; tour=chuyến tham quan
trashcan=thùng rác; tread=giẫm lên, bước đi; trek=chuyến đi bộ dài; trifle=chuyện vặt; trigger=cò súng, kích hoạt; trilogy=bộ ba tác phẩm; trinity=bộ ba, Ba Ngôi
tripos=kỳ thi ở Đại học Cambridge; trumpet=kèn trumpet; truncate=cắt ngắn; typeset=sắp chữ; ugh=eo ôi; underlie=làm nền tảng; undid=đã hoàn tác; undo=hoàn tác
undoes=hoàn tác; united=thống nhất, đoàn kết; van=xe tải nhỏ; vanish=biến mất; vary=thay đổi, khác nhau; vat=thùng lớn; vector=vectơ; vend=bán; versus=đấu với, so với
via=thông qua, qua; vice=thói xấu, phó; video=video, đoạn phim; vile=đê hèn, ghê tởm; vinyl=nhựa vinyl, đĩa than; violin=đàn vi-ô-lông; virus=vi-rút
vital=quan trọng, thiết yếu; vouch=bảo đảm; wade=lội; waffle=bánh quế, nói dông dài; ward=khu bệnh, phường; warp=làm cong vênh; weasel=con chồn; wed=kết hôn
wee=nhỏ xíu; whim=ý thích bất chợt; whoops=ối; will=sẽ, ý chí, di chúc; wombat=gấu túi mũi trần; wrapper=giấy gói; wrecker=kẻ phá hoại, xe cứu hộ; wren=chim hồng tước
yeti=người tuyết; zero=số không

ban=cấm, lệnh cấm; boom=tiếng nổ, bùng nổ; clumsy=vụng về; comprise=bao gồm; deliver=giao, chuyển; disturb=làm phiền; exceptionally=đặc biệt; god=thần, Chúa; invaluable=vô giá
invert=đảo ngược; make=làm, tạo ra; misguide=dẫn dắt sai; pay=trả tiền; play=chơi; relate=liên quan; remember=nhớ, ghi nhớ; sicken=làm phát ốm; sneak=lén lút
speak=nói; tell=nói, kể; visit=thăm, chuyến thăm; wrath=cơn thịnh nộ; advisable=nên, thích hợp; does=làm; inhabited=có người ở; tailors=thợ may; answer=trả lời, câu trả lời

accost=bắt chuyện, chặn hỏi; acre=mẫu Anh; acrid=hăng, cay xé; alight=xuống xe, đang cháy; annul=huỷ bỏ; baggy=rộng thùng thình; bamboozle=lừa bịp; batsman=cầu thủ đánh bóng; beady=tròn và sáng (mắt)
beautician=chuyên viên làm đẹp; benediction=lời ban phước; bequeath=để lại di sản; bigamy=tội song hôn; blacktop=đường nhựa; blare=kêu inh ỏi; bode=báo trước; bony=gầy trơ xương; bootee=giày len em bé
brandish=vung, khua; bray=tiếng lừa kêu; broadside=lời công kích dữ dội; brood=ủ rũ, đàn con; browbeaten=bị doạ nạt; bud=nụ, chồi; buffoon=anh hề, kẻ lố bịch; buggy=xe đẩy, có lỗi; bugle=kèn hiệu; bulbous=phình tròn
burlap=vải bao bố; bushel=giạ (đơn vị đo); buttercup=hoa mao lương; buzzard=chim ó; cagey=kín đáo, dè dặt; callow=non nớt; castrate=thiến; catcall=tiếng huýt sáo chế giễu; chalky=như phấn; chum=bạn thân
claptrap=lời sáo rỗng; claustrophobia=chứng sợ không gian kín; cleave=chẻ, bổ; clime=vùng khí hậu; cloven=chẻ đôi; coax=dỗ dành; cockeyed=lệch, ngớ ngẩn; cogency=sức thuyết phục; compunction=sự ăn năn; connote=hàm ý
copperhead=rắn đầu đồng; cottonwood=cây dương; crabby=cáu kỉnh; crank=tay quay; cretinous=đần độn; crimson=đỏ thẫm; croak=tiếng ếch kêu; cursory=sơ sài, qua loa; dais=bục; dame=quý bà; daunt=làm nản lòng
diatribe=lời chỉ trích gay gắt; digress=lạc đề; dingy=tối tăm, xỉn màu; dioxide=điôxit; diphthong=nguyên âm đôi; dowdy=lôi thôi, lỗi thời; droll=khôi hài; drowse=ngủ gà ngủ gật; earmark=dành riêng; eke=kiếm sống chật vật
ellipsis=dấu ba chấm; equinox=điểm phân (xuân phân, thu phân); expletive=lời chửi thề; flagstone=phiến đá lát; fledged=đủ lông đủ cánh; flighty=hay thay đổi; flunky=tay sai; foment=kích động; foothill=chân đồi
forego=từ bỏ; forlorn=cô đơn, tuyệt vọng; foxy=ranh mãnh; gable=đầu hồi; gallivant=đi chơi rong; gangling=cao lêu nghêu; gawk=nhìn trân trân; gazette=công báo; gnat=con muỗi mắt; goatee=râu dê; graven=được khắc
grimy=bám đầy bụi bẩn; gripe=than phiền; groggy=choáng váng, lảo đảo; gruel=cháo loãng; gubernatorial=thuộc thống đốc; gusty=có gió giật; hag=mụ già xấu xí; harpist=nghệ sĩ đàn hạc; headlong=đâm đầu, hấp tấp
heave=nhấc lên, kéo mạnh; hilarity=sự vui nhộn; homonym=từ đồng âm; hotbed=ổ, nơi nảy sinh; hothead=người nóng nảy; humbug=trò bịp; idyllic=thanh bình; impish=tinh nghịch; indigo=màu chàm; instep=mu bàn chân
iris=mống mắt, hoa diên vĩ; jamb=thanh dọc khung cửa; jaunt=chuyến đi chơi; jerky=giật cục, thịt khô; jot=ghi vội; kennel=cũi chó; kindred=họ hàng, tương đồng; knotty=rắc rối, có nhiều nút; lampoon=đả kích, châm biếm
layman=người không chuyên; laymen=người không chuyên; leathery=dai như da; lectern=bục đọc; leeway=sự linh động; leotard=áo liền quần bó sát; levity=sự khinh suất; lint=xơ vải; livid=tái mét, giận tím mặt
locket=mặt dây chuyền có khung ảnh; lurch=lảo đảo; mace=cái chuỳ; magpie=chim ác là; maroon=màu hạt dẻ; masquerade=giả trang, dạ hội hoá trang; masticate=nhai; medley=hỗn hợp, liên khúc; militate=tác động chống lại
millinery=nghề làm mũ; mitt=găng tay; mongoose=cầy mangut; mutt=chó lai; mystify=làm hoang mang; nectarine=quả xuân đào; negligee=áo ngủ mỏng; nonchalance=sự thờ ơ; nugget=cục, miếng nhỏ; obtuse=tù (góc), đần độn
outhouse=nhà xí ngoài trời; outlast=bền hơn, tồn tại lâu hơn; paddock=bãi quây ngựa; pandemonium=cảnh hỗn loạn; paunchy=bụng phệ; pecan=quả hồ đào; peevish=cáu kỉnh; percolate=thấm, lọc; perusal=sự đọc kỹ
petticoat=váy lót; picket=hàng rào cọc, đứng biểu tình; piggish=như lợn, tham ăn; pigpen=chuồng lợn; platitude=lời sáo rỗng; plucky=gan dạ; portico=cổng vòm có cột; prodigious=phi thường, to lớn; prospector=người thăm dò mỏ
prow=mũi tàu; prude=người quá đoan trang; prudish=quá đoan trang; pugnacious=hiếu chiến; punchline=câu chốt gây cười; puny=nhỏ bé, yếu ớt; pushy=hay ép người khác; quandary=tình thế khó xử; quintet=nhóm năm người
quizzical=giễu cợt, thắc mắc; raccoon=gấu mèo Mỹ; racy=hơi tục, sống động; rankle=làm day dứt; rapt=say mê, chăm chú; ratty=xơ xác; raze=san bằng; regale=thết đãi; rein=dây cương, kiềm chế; requiem=lễ cầu siêu
ringlet=lọn tóc xoăn; roach=con gián; rouse=đánh thức, khuấy động; sacrilegious=báng bổ; sag=võng xuống, chảy xệ; screwy=lập dị; seedy=tồi tàn; seesaw=bập bênh; servile=khúm núm; siesta=giấc ngủ trưa
skinflint=kẻ keo kiệt; slake=làm dịu cơn khát; slop=làm đổ, thức ăn thừa; sluice=cống, cửa cống; smite=đánh mạnh; snide=mỉa mai; snooty=hợm hĩnh; snot=nước mũi; snuff=thuốc hít, dập tắt; spangle=trang kim
spellbind=mê hoặc; spellbound=bị mê hoặc; spendthrift=người tiêu hoang; splash=bắn tung toé; stern=nghiêm khắc, đuôi tàu; stirrup=bàn đạp yên ngựa; strove=đã phấn đấu; stub=mẩu, cuống; suede=da lộn; swerve=ngoặt gấp
tabulate=lập bảng; taciturn=ít nói; tailspin=sự lao dốc; talc=bột tan; teak=gỗ tếch; theist=người theo thuyết hữu thần; tinge=sắc thái nhẹ; tipsy=ngà ngà say; toadstool=nấm độc; tomcat=mèo đực; trawl=đánh lưới rê, lùng sục
tripe=lòng bò, chuyện nhảm; trudge=lê bước; turgid=khoa trương, sưng phồng; undergrowth=bụi rậm; unicycle=xe đạp một bánh; untiring=không biết mệt; vigilante=người tự ý thi hành luật pháp; viral=lan truyền mạnh, do vi-rút
vise=mỏ cặp; vitriolic=cay độc; wanton=bừa bãi, vô cớ; wedlock=hôn nhân; whiff=mùi thoảng qua; whisk=cây đánh trứng, phẩy; winsome=duyên dáng; wisecrack=câu nói đùa; wispy=lưa thưa, mỏng manh; woodwind=bộ kèn gỗ
woody=có nhiều cây, bằng gỗ; zany=ngộ nghĩnh, khôi hài

abacus=bàn tính; abate=giảm bớt; abject=khốn khổ; aborigine=thổ dân; accordion=đàn phong cầm; acrylic=nhựa acrylic; ado=sự rộn ràng; adobe=gạch sống; adroit=khéo léo; affable=niềm nở; afflict=làm đau khổ; afresh=lại từ đầu
ail=đau ốm; airy=thoáng khí; ajar=hé mở; alcove=hốc tường; ale=bia ale; alga=tảo; allay=làm dịu; allude=ám chỉ; alto=giọng nữ trầm; amalgamate=hợp nhất; ambidextrous=thuận cả hai tay; amble=đi thong thả; amen=a-men
amok=điên cuồng; ampere=ampe; ampersand=dấu và (&); amphetamine=chất kích thích amphetamine; anathema=điều bị ghét cay ghét đắng; android=người máy; antonym=từ trái nghĩa; anvil=cái đe; aplomb=sự điềm tĩnh; aquamarine=ngọc xanh biển
aqueduct=cầu máng; ardent=nồng nhiệt; armadillo=con tatu; arouse=khơi dậy; ashen=xám xịt; askew=xiên, lệch; asphyxiate=làm ngạt thở; aspirin=thuốc aspirin; auburn=màu nâu vàng; avail=có ích; avid=khao khát, ham mê; azalea=hoa đỗ quyên
azure=xanh da trời; backgammon=cờ tào cáo; backhand=cú đánh trái tay; backwoods=vùng rừng hẻo lánh; bale=kiện hàng; ballad=bản ballad; baloney=chuyện nhảm; bandstand=bục hoà nhạc; banjo=đàn banjo; barb=ngạnh; barbarian=kẻ man rợ
barbiturate=thuốc an thần; bard=thi sĩ; baritone=giọng nam trung; barnacle=con hà; barnyard=sân nông trại; barrage=loạt tấn công dồn dập; barrette=kẹp tóc; bask=tắm nắng; bassoon=kèn fagot; bawl=khóc ầm ĩ; bayou=nhánh sông lầy
beckon=vẫy gọi; bedlam=cảnh hỗn loạn; bedrock=nền tảng, đá nền; bedspread=khăn trải giường; beech=cây sồi; beefy=lực lưỡng; belch=ợ; belie=làm sai lệch, trái với; bellboy=nhân viên xách hành lý; bellow=gầm lên; bemoan=than khóc
bemuse=làm bối rối; beret=mũ nồi; berserk=điên cuồng; beseech=van xin; betrothal=lễ đính hôn; bide=chờ đợi; bifocals=kính hai tròng; bigamist=người phạm tội song hôn; bikini=áo tắm hai mảnh; billow=cuồn cuộn; bingo=trò lô tô
binomial=nhị thức; biped=động vật hai chân; blab=nói lộ bí mật; blackberry=quả mâm xôi đen; blackjack=trò xì dách; blanch=tái đi, chần nước sôi; blimp=khí cầu nhỏ; blithe=vô tư; blitz=cuộc tấn công chớp nhoáng; blog=nhật ký mạng
blot=vết mực, vết nhơ; bludgeon=dùi cui; bluebell=hoa chuông xanh; bluff=lừa gạt, tháu cáy; blur=làm mờ; boa=trăn Nam Mỹ; bobbin=ống chỉ; bobsled=xe trượt băng; boo=la ó; booby=kẻ khờ; bookend=giá chặn sách; boomerang=bu-mê-răng
boon=lợi ích lớn; boor=kẻ thô lỗ; bootleg=buôn lậu; bootstrap=tự khởi động; bourbon=rượu bourbon; bowlegged=chân vòng kiềng; boyish=như con trai; brainy=thông minh; braise=om, kho; brandy=rượu mạnh; brassiere=áo ngực; brat=đứa trẻ hư
brawny=vạm vỡ; brew=pha, ủ; brim=miệng cốc, vành mũ; brimstone=lưu huỳnh; bronco=ngựa hoang; brownie=bánh sô-cô-la; brunt=phần nặng nề nhất; brusque=cộc lốc; brute=kẻ vũ phu; buff=màu da bò, người say mê; buffet=tiệc tự chọn
bulldog=chó bun; bullfrog=ếch ương; bum=mông, kẻ vô công rồi nghề; bung=nút thùng; bungalow=nhà gỗ một tầng; bungle=làm hỏng việc; bunion=chai ở ngón chân cái; burble=róc rách; burnish=đánh bóng; burro=con lừa; bursar=thủ quỹ trường
butte=đồi trơ trọi; butterscotch=kẹo bơ đường; buxom=đẫy đà; buzz=tiếng vo ve; cabin=buồng, nhà gỗ nhỏ; caboose=toa cuối; cacao=ca cao; cache=bộ nhớ đệm, nơi cất giấu; cacti=cây xương rồng; cad=kẻ vô lại; caddie=người nhặt bóng gôn
cajole=tán tỉnh, dụ dỗ; calculi=phép tính; calico=vải trúc bâu; callus=vết chai; calorie=ca-lo; cameo=vai khách mời; cane=gậy, mía; cannery=nhà máy đồ hộp; canny=khôn khéo; canon=quy tắc, tác phẩm kinh điển; cantaloupe=dưa lưới
cantankerous=hay gây gổ; canvass=vận động, thăm dò; caprice=tính thất thường; caramel=nước hàng, kẹo caramen; carat=cara; carbohydrate=chất bột đường; caribou=tuần lộc; carouse=chè chén; carriageway=làn đường xe chạy; carrion=xác thối
cascade=thác nước nhỏ; cashmere=len cashmere; casserole=món hầm; castaway=người đắm tàu; castigate=khiển trách; catnap=giấc ngủ ngắn; caulk=trét kín; caustic=ăn da, cay độc; cavort=nhảy nhót; caw=tiếng quạ kêu; cedar=cây tuyết tùng
cello=đàn xen-lô; cellulose=xenlulozơ; chafe=chà xát, bực bội; chaff=vỏ trấu; charisma=sức hút; charlatan=lang băm; chaste=trong trắng; cheep=tiếng chiêm chiếp; cherub=tiểu thiên sứ; chide=mắng; chink=khe nứt; chipmunk=sóc chuột
chirp=tiếng hót líu lo; chloroform=clorofom; choke=nghẹt thở; cholesterol=cholesterol; choppy=gợn sóng, đứt quãng; chore=việc vặt trong nhà; chortle=cười khoái trá; chrome=crom; chromium=crom; chug=nốc cạn; chummy=thân thiết
chunky=dày, chắc nịch; churn=khuấy, thùng đánh bơ; cinch=việc dễ ợt; circumflex=dấu mũ; cistern=bể nước; citric=axit xitric; clack=tiếng lách cách; clad=mặc, phủ; clammy=ẩm và lạnh; clarinet=kèn clarinet; clef=khoá nhạc; cleft=khe nứt
clinch=giành được, chốt; clink=tiếng leng keng; clipboard=bảng kẹp giấy, bộ nhớ tạm; cloudburst=mưa rào; cluck=tiếng cục tác; cobble=đá cuội; cocaine=ma tuý cocain; cocktail=rượu cốc-tai; cogent=thuyết phục; cognac=rượu cô-nhắc
colic=đau bụng; condor=kền kền khoang cổ; congeal=đông lại; conjure=gợi lên, làm ảo thuật; constrict=thắt lại; construe=hiểu, diễn giải; contort=vặn vẹo; contraption=máy móc kỳ cục; contravene=vi phạm; convalescent=đang hồi phục
coo=gù (chim); cordon=hàng rào cảnh sát; corduroy=nhung kẻ; cornflakes=bánh bột ngô; corpulent=béo phệ; corpus=kho ngữ liệu; corral=bãi quây gia súc; corsage=hoa cài áo; cottage=nhà nhỏ ở nông thôn; crackle=tiếng lách tách
crackpot=kẻ lập dị; crag=vách đá; crepe=bánh crếp; crept=đã bò; crestfallen=chán nản; cretin=kẻ đần; crinkle=nếp nhăn; crisscross=đan chéo; crock=bình sành; crockery=bát đĩa; crocus=hoa nghệ tây; crook=kẻ lừa đảo; croon=ngân nga
croquet=môn bóng vồ; crosswalk=lối sang đường; crouch=cúi mình; crusty=có vỏ cứng; crybaby=người hay khóc nhè; cull=chọn lọc; cur=chó hoang; curio=đồ cổ hiếm lạ; curt=cộc lốc; curtsy=nhún gối chào; cutthroat=gay gắt, tàn khốc
dab=chấm nhẹ; dabble=học đòi, làm cho vui; dachshund=chó lạp xưởng; dainty=xinh xắn, thanh nhã; daisy=hoa cúc; damsel=trinh nữ; dandy=công tử bột; dangle=đung đưa; dank=ẩm ướt; darken=làm tối đi; daub=trát, bôi; dawdle=la cà
daybreak=rạng đông; daze=sự choáng váng; deacon=phó tế; debonair=lịch lãm; decibel=đê-xi-ben; decry=lên án; deluge=trận lụt lớn; delve=đào sâu; demean=hạ thấp; demerit=điểm trừ; demure=e lệ; den=hang, phòng riêng; denim=vải bò
depot=kho, nhà ga; derrick=giàn khoan; dethrone=truất ngôi; dill=thì là; dime=đồng 10 xu; din=tiếng ồn ào; dirge=bài ca ai oán; disembark=lên bờ, xuống tàu; disinherit=tước quyền thừa kế; divergent=khác nhau, phân kỳ; divisor=số chia
doleful=buồn thảm; domino=quân đô-mi-nô; dope=ma tuý, thông tin; dorsal=ở lưng; dote=yêu chiều; douse=dội nước; downcast=chán nản; downy=mềm như lông tơ; doze=ngủ gật; drape=rèm, phủ; drapery=màn, rèm; drawl=nói lè nhè
dub=lồng tiếng, đặt tên; dud=đồ vô dụng; dumbfound=làm sửng sốt; dumpy=lùn mập; dunce=học trò dốt; dunk=nhúng, úp rổ; dupe=lừa; duplex=nhà hai hộ, song công; dusky=mờ tối; dustpan=cái hót rác; eave=mái hiên; ebb=thuỷ triều rút
ebony=gỗ mun; eclipse=nhật thực, nguyệt thực; effusive=dạt dào; elegy=khúc bi thương; elm=cây du; email=thư điện tử; encore=diễn lại lần nữa; endow=ban cho, tài trợ; engross=thu hút; enliven=làm sôi nổi; enshrine=tôn thờ
entrails=ruột; entropy=entropi; entwine=quấn vào nhau; enzyme=enzim; epitaph=văn bia; evergreen=cây thường xanh; ewe=cừu cái; exacerbate=làm trầm trọng thêm; exalt=đề cao; excel=xuất sắc; exhume=khai quật tử thi; extol=ca tụng
eyesore=vật chướng mắt; facetious=bông đùa; facsimile=bản sao; falsetto=giọng gió; fathom=thấu hiểu, sải; faze=làm bối rối; fen=vùng đầm lầy; fetid=hôi thối; fib=nói dối vặt; fiend=ác quỷ; filch=ăn cắp vặt; filet=miếng phi lê
firmware=phần mềm cơ sở; fizz=sủi bọt; fizzle=xì hơi, thất bại; flagship=chủ lực, soái hạm; flail=vung loạn xạ; flak=lời chỉ trích, pháo phòng không; flake=mảnh nhỏ, bông; flannel=vải flanen; flare=loé sáng, pháo sáng; fleck=đốm
fleecy=mềm như lông cừu; flippant=thiếu nghiêm túc; flit=bay vụt qua; florid=hồng hào, hoa mỹ; floss=chỉ nha khoa; flue=ống khói; foolhardy=liều lĩnh dại dột; ford=chỗ nước cạn; foreleg=chân trước; foreskin=bao quy đầu
forestall=chặn trước; foretell=tiên đoán; forswear=thề từ bỏ; forte=sở trường; fracas=vụ ẩu đả; fractal=phân dạng; franc=đồng phrăng; frisk=lục soát, nô đùa; frisky=hay nô đùa; frock=váy; frolic=nô đùa; frond=lá dương xỉ
frontal=phía trước, trực diện; fulcrum=điểm tựa; fumigate=hun khói khử trùng; furl=cuộn lại; furlong=đơn vị 201 mét; gab=tán gẫu; gall=mật, sự trơ tráo; galley=bếp trên tàu; gallon=ga-lông; galore=rất nhiều; gambit=nước cờ mở đầu
gamma=gamma; gangplank=cầu tàu; gangway=lối đi; gape=há hốc miệng; gardenia=hoa dành dành; gargoyle=máng xối hình thú; garnet=ngọc hồng lựu; garret=gác xép; garrulous=lắm lời; gash=vết cắt dài; gaudy=loè loẹt; gaunt=hốc hác
gawky=vụng về, lóng ngóng; gaze=nhìn chăm chú; gel=keo, gel; gelatin=chất gelatin; genial=vui vẻ, thân thiện; gerbil=chuột nhảy; giddy=chóng mặt; gild=mạ vàng; girth=chu vi, vòng bụng; gizzard=mề; glade=trảng rừng; glaze=men, tráng men
glee=niềm vui sướng; glen=thung lũng hẹp; glib=dẻo mồm; glint=tia sáng loé; globule=giọt nhỏ; glucose=đường glucozơ; glum=rầu rĩ; gnash=nghiến răng; goad=thúc giục, chọc tức; godsend=của trời cho; gooey=nhớp nháp; gore=máu me
gory=đẫm máu; gosling=ngỗng con; gouge=khoét; goulash=món hầm Hungary; graceless=vô duyên; gradient=độ dốc, dải màu; gram=gam; granite=đá granit; granola=ngũ cốc granola; greenhorn=lính mới; gremlin=yêu tinh phá máy; grimace=nhăn mặt
gritty=có sạn, gan góc; grovel=khúm núm; grub=ấu trùng, đồ ăn; grubby=bẩn thỉu; guffaw=cười hô hố; guild=phường hội; guile=mưu mẹo; guise=vỏ bọc, lốt; gulch=khe núi; gullet=thực quản; gulp=nuốt ực; gumption=óc tháo vát
gurgle=tiếng ùng ục; guzzle=nốc ừng ực; gyrate=xoay tròn; hacksaw=cưa sắt; haddock=cá êfin; haggard=phờ phạc; hale=khoẻ mạnh; hangout=nơi tụ tập; harangue=bài diễn thuyết dài dòng; harmonica=kèn ácmônica; harpsichord=đàn clavico
harrow=cái bừa; hatch=nở, cửa sập; haul=kéo, lôi; haywire=rối tung; heath=bãi hoang; heckle=ngắt lời, la ó; hem=viền, gấu áo; hemlock=cây độc cần; heron=con diệc; herpes=bệnh mụn rộp; heuristic=suy nghiệm; hew=đẽo, chặt
hick=người nhà quê; highbrow=trí thức; hind=phía sau; hippy=dân híp-pi; hitch=trục trặc, đi nhờ xe; hive=tổ ong; hobble=đi khập khiễng; hobo=kẻ lang thang; hoist=kéo lên; homesick=nhớ nhà; homespun=giản dị; homestead=trang trại
homeward=về nhà; hone=mài giũa; hoodwink=lừa gạt; hoot=tiếng cú kêu, tiếng còi; hopscotch=trò nhảy lò cò; hormone=nội tiết tố; hovel=túp lều tồi tàn; hubbub=tiếng ồn ào; huddle=túm tụm; huff=cơn giận dỗi; hulk=người to lớn, xác tàu
humid=ẩm ướt; hunk=miếng to, người đàn ông vạm vỡ; hurrah=hoan hô; husky=khàn khàn, chó husky; hypochondria=chứng nghi bệnh; iguana=kỳ đà; imp=tiểu quỷ; impale=đâm xuyên; impel=thúc đẩy; incandescent=nóng sáng; incisor=răng cửa
indolent=lười biếng; inept=kém cỏi, vụng về; inkling=ý niệm mơ hồ; inlay=khảm; innuendo=lời nói bóng gió; insular=thuộc đảo, hẹp hòi; insulin=insulin; intercom=hệ thống liên lạc nội bộ; internet=mạng Internet; iridescent=óng ánh
irk=làm khó chịu; irrigate=tưới tiêu; ivy=cây thường xuân; jab=đâm, chọc; jalopy=xe cà tàng; jangle=tiếng leng keng; jaunty=vui nhộn; jay=chim giẻ cùi; jell=đông lại; jiffy=chốc lát; jig=điệu nhảy jig; jilt=bỏ rơi người yêu
jinx=vận rủi; jocular=vui đùa; judo=nhu đạo; jugular=tĩnh mạch cảnh; jumbo=khổng lồ; juncture=thời điểm quan trọng; juxtapose=đặt cạnh nhau; karate=võ karate; kayak=thuyền kayak; keel=sống tàu; kelp=tảo bẹ; keystone=nền tảng, đá đỉnh vòm
kickback=tiền lại quả; kilo=ki-lô; kilobyte=kilobyte; kilowatt=kilôoát; kilt=váy của người Scotland; kimono=áo kimono; kindle=nhóm lửa; kinfolk=họ hàng; kiwi=quả kiwi; knack=sở trường, mẹo; knelt=đã quỳ; knoll=gò nhỏ; koala=gấu túi
kudos=lời khen ngợi; lacerate=làm rách; lacy=bằng ren; landmark=địa danh nổi tiếng, mốc; lanky=cao gầy; lapel=ve áo; lard=mỡ lợn; lascivious=dâm dật; lash=quất, lông mi; lath=thanh gỗ mỏng; leaden=nặng trĩu, xám xịt
ledge=gờ, mép; leek=tỏi tây; leery=cảnh giác; levy=đánh thuế, tiền thuế; lewd=tục tĩu; liken=ví như; lilt=nhịp điệu nhịp nhàng; limerick=thơ hài hước năm dòng; limousine=xe limousine; linchpin=chốt trục, nhân tố chủ chốt
linoleum=vải sơn lót sàn; listless=bơ phờ; litany=lời kể lể dài dòng; lithe=uyển chuyển; lithium=liti; loam=đất mùn; lob=cú lốp bóng; loll=nằm ườn; loon=chim lặn, kẻ điên; loony=điên; lop=cắt, tỉa; lowdown=thông tin thật; lunge=lao tới
lupine=như sói; lute=đàn luýt; lynch=hành hình không xét xử; lyre=đàn lia; macaroni=mì ống; macho=ra vẻ nam tính; madden=làm phát điên; madman=người điên; maelstrom=xoáy nước lớn; magenta=màu đỏ tươi; mailmen=người đưa thư
maim=làm tàn phế; malady=bệnh tật; maltreat=ngược đãi; manacle=còng tay; mandolin=đàn măng-đô-lin; mangy=ghẻ lở, tồi tàn; manhandle=đối xử thô bạo; maniac=kẻ cuồng; manic=hưng cảm; mannish=như đàn ông; mantel=bệ lò sưởi
mantle=áo choàng, lớp phủ; mar=làm hỏng; marathon=cuộc chạy ma-ra-tông; marionette=con rối dây; marsupial=thú có túi; martial=thuộc quân sự, võ; marvel=kỳ quan, kinh ngạc; mascara=thuốc chải mi; masochist=người khổ dâm
masonry=công trình nề; massage=xoa bóp; matador=đấu sĩ bò tót; matriarch=nữ gia trưởng; maudlin=uỷ mị; maul=cắn xé; mauve=màu hoa cà; maverick=người độc lập, khác người; mayonnaise=sốt mayonnaise; megalomaniac=người cuồng quyền lực
memento=vật kỷ niệm; menagerie=bầy thú nuôi; mete=phân phát; mew=tiếng mèo kêu; microfilm=vi phim; midriff=vùng bụng trên; mince=băm; minnow=cá tuế; minstrel=người hát rong; minuet=điệu nhảy minuet; mirth=niềm vui
mislay=để thất lạc; mite=con ve, mạt; moccasin=giày da đanh; modicum=một chút; mohair=vải len dê; molar=răng hàm; moo=tiếng bò kêu; moonbeam=tia trăng; moor=neo thuyền, đồng hoang; moot=còn tranh cãi; mope=ủ rũ; morass=vũng lầy
morose=buồn rầu; morphine=moocphin; morsel=miếng nhỏ; mothball=viên long não; motley=hỗn tạp; mousse=kem bọt; mow=cắt cỏ; muff=làm hỏng; muffle=bóp nghẹt âm thanh; muggy=oi bức; mull=ngẫm nghĩ; munch=nhai rào rạo; murmur=thì thầm
mush=cháo đặc, đồ nhão; muss=làm rối; mustang=ngựa hoang; nab=tóm, bắt; napalm=bom na-pan; nape=gáy; natty=bảnh bao; neon=đèn nê-ông; neophyte=người mới; nepotism=nạn gia đình trị; nestle=nép mình; neutron=nơtron; newt=con sa giông
nibble=gặm, nhấm; niche=hốc tường, thị trường ngách; nicotine=nicotin; nip=cắn, kẹp nhẹ; nippy=lạnh buốt; nitwit=kẻ khờ; nonchalant=thờ ơ; nook=góc nhỏ; nosy=tò mò; notch=vết khía, nấc; nougat=kẹo hạnh nhân; nova=sao mới
nudge=huých nhẹ; nutshell=vỏ hạt; nutty=có vị hạt, gàn dở; nylon=ni lông; nymph=nữ thần, nhộng; oaf=kẻ vụng về; oboe=kèn ô-boa; octal=hệ bát phân; ode=bài thơ ca ngợi; ogle=liếc mắt đưa tình; ohm=ôm; omnibus=xe buýt, tuyển tập
onrush=sự xông tới; oodles=vô số; opal=ngọc mắt mèo; opossum=thú có túi opossum; orchid=hoa lan; ordain=phong chức; ore=quặng; organist=người chơi đàn organ; ornithology=điểu học; ounce=ao-xơ; outbound=đi ra ngoài; outdo=vượt hơn
outlay=chi phí bỏ ra; outshine=toả sáng hơn; outsmart=khôn hơn; pall=màn che, trở nên nhạt nhẽo; pallid=xanh xao; pallor=vẻ xanh xao; pane=ô kính; pang=cơn đau nhói; panhandle=ăn xin; pansy=hoa păng-xê; pantomime=kịch câm
paprika=ớt bột; paramount=tối quan trọng; parch=làm khô nẻ; pare=gọt; parka=áo khoác có mũ trùm; parsnip=củ cải vàng; partridge=gà gô; pastel=màu phấn; pasty=nhợt nhạt; pate=đầu, ba-tê; paternal=thuộc người cha; pathos=tính bi thương
patty=miếng thịt băm; pave=lát đường; pebble=viên sỏi; peeve=làm bực mình; pelt=ném tới tấp, tấm da thú; penicillin=penixilin; pennant=cờ đuôi nheo; peon=người làm công; pep=sự hăng hái; perfunctory=chiếu lệ; periscope=kính tiềm vọng
peroxide=peroxit; perspire=đổ mồ hôi; pert=lanh lợi; peruse=đọc kỹ; petulant=hay hờn dỗi; petunia=hoa dạ yến thảo; phonics=phương pháp ghép âm; photon=hạt photon; piccolo=sáo nhỏ; piggyback=cõng; pike=cá chó, giáo; pincushion=gối cắm kim
pinpoint=xác định chính xác; pique=sự hờn giận, khơi gợi; piranha=cá hổ; pirouette=xoay tròn trên mũi chân; piston=pít-tông; pitchfork=cái chĩa; pittance=số tiền ít ỏi; pivot=trục xoay; pixie=yêu tinh; placate=xoa dịu; planar=phẳng
plantain=chuối lá; pliant=dễ uốn; plod=lê bước; plop=tiếng rơi tõm; plumb=dây dọi, dò sâu; plume=chùm lông, cột khói; plutonium=plutoni; pockmark=vết rỗ; polka=điệu nhảy polka; polo=môn mã cầu; polyp=khối u nhỏ; poncho=áo pông-sô
ponder=suy ngẫm; pontoon=cầu phao; portend=báo điềm; portent=điềm báo; porthole=cửa sổ tàu; potion=thuốc nước, bùa; powdery=như bột; prance=nhảy cẫng; prattle=nói huyên thuyên; preen=rỉa lông, chải chuốt; preposterous=phi lý
prick=châm, chích; prim=nghiêm chỉnh, khuôn phép; primeval=nguyên thuỷ; prod=thúc, chọc; promontory=mũi đất; prong=ngạnh, răng nĩa; propel=đẩy tới; proton=hạt proton; protractor=thước đo góc; providence=ý trời; proxy=người uỷ quyền
puck=bóng khúc côn cầu; pudgy=mũm mĩm; puff=luồng hơi, phồng lên; puffy=sưng húp; pulley=ròng rọc; pulsate=đập theo nhịp; puma=báo sư tử; punk=nhạc punk, kẻ hư hỏng; putrid=thối rữa; putty=mát-tít; pyre=giàn thiêu; quadruped=động vật bốn chân
quark=hạt quark; quart=lít Anh; quiche=bánh trứng kiểu Pháp; quilt=chăn bông; quinine=ký ninh; rabble=đám đông hỗn tạp; radial=xuyên tâm; radii=bán kính; radium=rađi; ragtime=nhạc ragtime; rampage=cơn thịnh nộ; ramrod=que thông nòng
ramshackle=ọp ẹp; rap=nhạc rap, gõ; rasp=cái giũa, giọng khàn; raucous=ồn ào khàn khàn; ravel=làm rối; ravenous=đói cồn cào; ravish=làm say đắm; rayon=tơ nhân tạo; ream=ram giấy; reap=gặt hái; receptacle=đồ đựng; recur=tái diễn
redden=đỏ lên; redo=làm lại; reek=bốc mùi hôi; remit=gửi tiền; renegade=kẻ phản bội; renege=nuốt lời; retch=buồn nôn; revamp=cải tiến; rhapsody=khúc cuồng tưởng; rhubarb=cây đại hoàng; ricochet=nảy bật lại; riposte=lời đối đáp
roam=lang thang; robin=chim cổ đỏ; romp=nô đùa; rook=quân xe, con quạ; rostrum=bục diễn thuyết; rosy=hồng hào; rote=học vẹt; rouge=phấn hồng; roulette=trò quay roulette; rubric=tiêu chí chấm điểm, đề mục; ruby=hồng ngọc; rue=hối tiếc
ruffian=côn đồ; rum=rượu rum; rummy=trò bài rummy; rump=mông; rumple=làm nhàu; rune=chữ rune; rut=vết lún, lối mòn; rye=lúa mạch đen; sac=túi, bao; sacrilege=tội báng bổ; sadist=kẻ bạo dâm; safari=chuyến đi xem thú hoang
saffron=nhuỵ hoa nghệ tây; salad=món rau trộn; salami=xúc xích Ý; salon=thẩm mỹ viện, phòng khách; sapphire=ngọc bích xanh; sari=áo sari; sassy=hỗn xược, lanh lợi; satin=vải sa-tanh; saucy=hỗn láo; saxophone=kèn saxophone
scalar=vô hướng; scatterbrain=người đãng trí; scour=cọ rửa, lùng sục; scram=cút đi; scrawl=chữ viết nguệch ngoạc; scribble=viết nguệch ngoạc; scrounge=xin xỏ; scruff=gáy; scruffy=nhếch nhác; scurry=chạy lon ton; scuttle=chạy vụt đi
scythe=lưỡi hái; sear=làm cháy sém; sedan=xe sedan; sedate=điềm tĩnh, cho uống thuốc an thần; seethe=sôi sục; senile=lẩm cẩm; sentry=lính gác; sequin=kim sa; serenade=dạ khúc; shackle=cùm, xiềng xích; shamrock=cỏ ba lá; sheaf=bó, lượm
sheathe=tra vào vỏ; sherbet=kem trái cây; sherry=rượu sherry; shin=cẳng chân; shingle=ván lợp; shirk=trốn việc; shoo=xua đuổi; shotgun=súng săn; shuck=bóc vỏ; shun=tránh né; shunt=chuyển hướng; sidelong=liếc ngang; sidle=rón rén lại gần
silo=hầm chứa; siphon=ống xi-phông; sissy=người ẻo lả; sizzle=tiếng xèo xèo; skein=cuộn chỉ; skew=lệch, làm lệch; skim=đọc lướt, hớt bọt; skimp=bủn xỉn; skimpy=thiếu vải, ít ỏi; skittish=nhút nhát; skulk=lẩn lút; slam=đóng sầm
slat=thanh gỗ mỏng; slate=đá phiến, bảng đá; slew=vô số; slick=trơn, khéo léo; sling=dây đeo, địu; slingshot=ná cao su; slink=lẻn đi; slipshod=cẩu thả; slob=người luộm thuộm; slog=làm việc cật lực; slosh=té nước; slouch=ngồi thõng vai
slunk=đã lẻn đi; slur=nói líu nhíu, lời lăng mạ; slush=tuyết tan; smidgen=một tẹo; smock=áo khoác ngoài; smudge=vết bẩn; smut=nhọ, chuyện tục; snip=cắt nhanh; snipe=bắn tỉa, chỉ trích; snoop=rình mò; snooze=ngủ chợp mắt
snug=ấm cúng; sob=khóc nức nở; soda=nước ngọt có ga; sodden=ướt sũng; sodium=natri; sofa=ghế sô-pha; solicitous=ân cần; solitaire=trò xếp bài; sonata=bản xô-nát; sonorous=vang; sooty=đầy bồ hóng; sop=nhúng ướt; sophistry=nguỵ biện
spa=suối khoáng, khu làm đẹp; spaghetti=mì Ý; spar=đấu tập; spay=triệt sản; spearmint=bạc hà lục; spree=cuộc vui thả ga; sprig=cành nhỏ; spruce=cây vân sam; spry=nhanh nhẹn; spud=củ khoai tây; spun=đã quay; spunk=sự gan dạ
squat=ngồi xổm; squawk=tiếng kêu quang quác; squeamish=dễ buồn nôn; squelch=dập tắt; squire=địa chủ; squirm=quằn quại; squirt=phun ra; stave=thanh ván cong; stellar=thuộc sao, xuất sắc; stenography=tốc ký; stint=thời gian làm việc
stockade=hàng rào phòng thủ; stocky=chắc nịch; stodgy=nặng nề, tẻ nhạt; stoical=khắc kỷ; stoke=đốt thêm, khơi dậy; stopgap=giải pháp tạm; stowaway=người đi lậu vé tàu; straddle=ngồi dạng chân; straggle=tụt lại phía sau; stratum=tầng lớp
stringy=có xơ; strung=đã xâu; stubble=râu lởm chởm, gốc rạ; stud=đinh tán, ngựa giống; studious=chăm học; stunk=đã bốc mùi; stylus=bút cảm ứng; subsist=sống qua ngày; suck=mút, hút; suds=bọt xà phòng; sullen=ủ rũ; sultan=vua Hồi giáo
sundae=kem mứt; sundial=đồng hồ mặt trời; suntan=làn da rám nắng; sup=ăn tối, nhấp; swab=tăm bông, gạc; swarthy=ngăm đen; swat=đập (ruồi); swathe=quấn; swell=sưng lên; swift=nhanh, chim én; swig=nốc; swill=nốc ừng ực, cám lợn
swish=tiếng vút; swoon=ngất ngây; swoop=sà xuống; tabby=mèo vằn; tacky=loè loẹt, hơi dính; taco=bánh taco; tallow=mỡ động vật; talon=móng vuốt; tambourine=trống lục lạc; tangle=mớ rối; tango=điệu tăng-gô; tankard=cốc vại
tantamount=tương đương; tarantula=nhện lớn có lông; tarnish=làm mờ, làm hoen ố; tarry=nán lại; tart=bánh tạt, chua; tartan=vải kẻ ô; tattle=mách lẻo; tatty=tồi tàn; tautology=phép lặp thừa; tawdry=loè loẹt rẻ tiền; tawny=nâu vàng
tee=cọc đặt bóng gôn; teem=đầy ắp; teetotal=kiêng rượu; tenable=đứng vững được; tenor=giọng nam cao; tepee=lều da; tepid=âm ấm; termini=ga cuối; thatch=mái tranh; thesaurus=từ điển đồng nghĩa; thimble=cái đê khâu; thistle=cây kế
thong=dây da, quần lọt khe; threadbare=sờn rách; thresh=đập lúa; throttle=van tiết lưu, bóp cổ; thumbtack=đinh ghim; thunderbolt=sét; tickle=cù, chọc lét; tiff=cãi vặt; tilde=dấu ngã; tinkle=tiếng leng keng; tinsel=dây kim tuyến
tint=sắc màu, nhuộm nhẹ; tiptoe=đi nhón chân; tirade=tràng đả kích; titillate=kích thích; toboggan=xe trượt tuyết; toddle=đi chập chững; toga=áo choàng La Mã; tomahawk=rìu của thổ dân; tong=kẹp gắp; toot=tiếng còi; topaz=ngọc topaz
torrent=dòng nước xiết; torrential=xối xả; torrid=nóng bỏng; torso=thân mình; tortilla=bánh ngô mỏng; tot=trẻ nhỏ; tote=túi xách lớn, mang; totem=vật tổ; toucan=chim tu-căng; toupee=tóc giả; tourniquet=dây garô; tousle=làm rối tóc
tout=chào hàng, quảng bá; tramp=kẻ lang thang; trapeze=đu bay; traverse=đi ngang qua; treacle=mật đường; treble=gấp ba, âm bổng; trench=hào, rãnh; trestle=giá đỡ; trickery=trò gian trá; trill=láy rền; trite=sáo mòn; trod=đã giẫm
trombone=kèn trôm-bôn; trot=chạy nước kiệu; trounce=đánh bại thảm hại; trowel=cái bay; truancy=sự trốn học; truant=học sinh trốn học; tuba=kèn tuba; tuck=nhét, giắt; tuft=chùm, búi; tumble=ngã nhào; turban=khăn xếp; tureen=liễn xúp
turnpike=đường cao tốc thu phí; tussle=vật lộn; tuxedo=lễ phục nam; tweet=tiếng chim hót, bài đăng Twitter; twinge=cơn nhói; typhus=bệnh sốt phát ban; typify=tiêu biểu cho; ultra=cực kỳ; uncouth=thô lỗ; uncut=chưa cắt
undercut=bán rẻ hơn; underdog=kẻ yếu thế; underpass=đường hầm chui; undertone=giọng nhỏ, hàm ý; undertow=dòng nước ngầm; unhook=tháo móc; untie=cởi trói, tháo; unwrap=mở gói; uranium=urani; vacillate=do dự; vagabond=kẻ lang thang
vagary=sự thất thường; valentine=người yêu, thiệp tình nhân; vane=chong chóng gió; varnish=véc-ni; varsity=đội tuyển trường đại học; veil=mạng che mặt; ventriloquist=người nói tiếng bụng; verve=sự hăng hái; vex=làm bực mình
videotape=băng video; vie=ganh đua; vigil=sự thức canh; vindicate=minh oan, chứng minh đúng; viola=đàn vi-ô-la; virile=cường tráng; visa=thị thực; vitamin=vitamin; vociferous=ầm ĩ; vodka=rượu vodka; volition=ý chí; volt=vôn; voodoo=tà thuật
wad=nắm, cuộn; waddle=đi lạch bạch; waft=thoảng đưa; wag=vẫy (đuôi); wagon=xe ngựa, toa xe; waif=trẻ bơ vơ; wail=khóc than; wallop=đánh mạnh; waltz=điệu van; wan=xanh xao; warble=hót líu lo; watt=oát; waylay=chặn đường; web=mạng, mạng nhện
welt=vết lằn; whet=kích thích, mài; whew=phù; whip=roi, quất; whittle=gọt, đẽo; whiz=lao vút, chuyên gia; whoa=ồ, khoan đã; wicket=cọc gôn cricket; wigwam=lều của thổ dân; wince=nhăn mặt vì đau; windowpane=ô kính cửa sổ
wiry=gầy mà chắc; wisp=làn, lọn; wizened=nhăn nheo; wok=chảo sâu lòng; woo=tán tỉnh; wordy=dài dòng; wove=đã dệt; wring=vắt; wrung=đã vắt; wry=châm biếm, gượng gạo; xenophobia=nạn bài ngoại; xylophone=mộc cầm; yak=bò Tây Tạng
yap=sủa ăng ẳng; yelp=kêu ăng ẳng; yodel=hát đổi giọng; yoga=yoga; yokel=người nhà quê; yowl=gào; zillion=vô số; zip=khoá kéo, kéo khoá; zombie=thây ma; zoologist=nhà động vật học
distinct=khác biệt, riêng biệt; select=chọn, lựa chọn; where=ở đâu, nơi mà; from=từ; join=tham gia, nối; insert=chèn; create=tạo; drop=thả, làm rơi, xoá bỏ
table=bàn, bảng; view=xem, khung nhìn; function=chức năng, hàm; constraint=ràng buộc, hạn chế; unique=duy nhất, độc đáo; primary=chính, sơ cấp
rollback=hoàn tác, quay lui; commit=cam kết, xác nhận; union=liên minh, phép hợp; order=thứ tự, đơn hàng, lệnh; offset=độ lệch, bù đắp; count=đếm, số lượng
min=tối thiểu, phút; cast=đúc, ép kiểu, dàn diễn viên; record=bản ghi, ghi lại, kỷ lục; field=cánh đồng, lĩnh vực, trường; string=chuỗi, sợi dây
variable=biến, có thể thay đổi; branch=nhánh, chi nhánh, cành; override=ghi đè; references=tài liệu tham khảo, tham chiếu; abstract=trừu tượng, tóm tắt
exists=tồn tại; exit=lối ra, thoát; stack=ngăn xếp, chồng; clustered=gom cụm; return=trở về, trả lại; set=đặt, tập hợp, bộ; grant=cấp, trợ cấp; raiserror=báo lỗi
preview=xem trước; previewer=trình xem trước; playoff=trận đấu vòng loại trực tiếp; layover=quá cảnh; hatchback=xe hatchback; freelancer=người làm việc tự do; demo=bản dùng thử; mononucleosis=bệnh tăng bạch cầu đơn nhân; cola=nước cola
`;

const WORDS = new Map(LIST.split(/[;\n]/).map((e) => e.trim()).filter(Boolean).map((e) => {
  const at = e.indexOf('=');
  return [e.slice(0, at), e.slice(at + 1)];
}));
// with a capital these are far more often a name
const NAMES = new Set('amber apple bill bob bush cliff doe don frank gene ginger grace jack jazz ken mark may norm pat python ray rob roman smith sue taylor vat wade ward will wren'.split(' '));

const ONE_WORD = /^\p{Lu}?\p{Ll}+$/u;

/** The words `w` may be a form of: "pinches", "pinched", "pinching" → "pinch". */
function stems(w) {
  const out = [];
  const add = (end, ...instead) => { if (w.endsWith(end) && w.length - end.length >= 2) instead.forEach((i) => out.push(w.slice(0, -end.length) + i)); };
  add('ies', 'y');
  add('ied', 'y');
  add('es', '', 'e');
  if (!w.endsWith('ss')) add('s', '');
  add('ed', '', 'e');
  add('ing', '', 'e');
  const twice = /^(.+)([bdfglmnprtvz])\2(?:ed|ing)$/.exec(w); // "banned"
  if (twice) out.push(twice[1] + twice[2]);
  return out;
}

const like = (source, vi) => (/^\p{Lu}/u.test(source) ? vi[0].toUpperCase() + vi.slice(1) : vi);

/** The meaning of a single English word, or ''. With `forms`, also of a word it is a form of. */
function lookUp(source, forms = false) {
  const [, text, mark] = /^(?:to\s+(?=\p{Ll}+$))?(.*?)([.!?,;:…]*)$/su.exec(source.trim()); // "to pinch" too
  if (!ONE_WORD.test(text)) return '';
  const w = text.toLowerCase();
  if (w !== text && NAMES.has(w)) return '';
  const vi = WORDS.get(w) || (forms && stems(w).map((x) => WORDS.get(x)).find(Boolean)) || '';
  return vi && like(text, vi) + mark;
}

// For a word that is not in the list either: sentences to put it in, and what to take off afterwards.
const CARRIERS = [
  { put: (w) => `To ${w}.`, take: /^(?:để|đến|vì)\s+/i },
  { put: (w) => `This is a ${w}.`, take: /^(?:đây|đó) là\s+(?:một\s+)?/i },
  { put: (w) => `The ${w}.`, take: /^(?:những|các)\s+/i },
];

/** What the word most likely means, from its translations in the CARRIERS; '' if none is of use. */
function fromCarriers(source, results) {
  const w = source.toLowerCase();
  const said = results.map((r, i) => (CARRIERS[i].take.test(r) || i === 2 ? r.trim().replace(CARRIERS[i].take, '').replace(/[.!?]+$/, '').toLowerCase() : ''))
    .map((r) => (r && r.split(/\s+/).length <= 4 && !r.split(/[^\p{L}]+/u).includes(w) ? r : ''));
  const core = (r) => r.replace(/^(?:sự|cái|con|chiếc|người|tên|việc|vụ)\s+/, '');
  // one alone is wrong too often, and a wrong meaning is worse than none
  const agreed = said.find((r, i) => r && said.some((x, j) => j !== i && x && core(x) === core(r)));
  const pick = agreed && core(agreed);
  return pick ? like(source, pick) : '';
}

module.exports = { lookUp, stems, fromCarriers, CARRIERS, ONE_WORD };
