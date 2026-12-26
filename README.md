# Pisland

Gửi ảnh, video, file và văn bản giữa máy tính Windows với điện thoại, hoặc giữa hai máy tính, qua mạng nội bộ. Dữ liệu đi thẳng giữa hai máy, không qua máy chủ bên thứ ba.

## Cách dùng
1. Chạy Pisland trên máy tính. Một "đảo" màu đen hiện ở mép trên màn hình.
2. Bấm vào đảo (hoặc để chuột yên trên đó) rồi quét mã QR bằng camera điện thoại. Trang Pisland sẽ mở trong trình duyệt của điện thoại.
3. Bấm **Cho phép** trên máy tính. Điện thoại được ghi nhớ, lần sau tự kết nối lại.
4. **Gửi từ máy tính:** kéo file vào đảo (hoặc vào cửa sổ chính). Điện thoại sẽ thấy file với nút "Tải về".
5. **Gửi từ điện thoại:** bấm "Ảnh & video" hoặc "File bất kỳ". File được lưu vào `Downloads\Pisland` (có thể đổi trong Cài đặt).
6. **Lấy file từ Lịch sử:** kéo một file trong **Lịch sử** thả ra Desktop, Explorer, trình duyệt hay ứng dụng chat. File gốc vẫn giữ nguyên. Thả vào đảo thì file được gửi lại sang thiết bị đang kết nối.

### Nối hai máy tính
1. Mở Pisland trên cả hai máy, dùng chung một mạng.
2. Ở một trong hai máy, mở cửa sổ Pisland, vào **Kết nối → Máy tính** và bấm **Kết nối** cạnh tên máy kia. Không thấy máy kia thì bấm **Nhập địa chỉ**.
3. Nhập mã 6 số đang hiện trên đảo của máy kia (tab Gửi file).

Từ đó gửi được cả hai chiều: file tự lưu vào thư mục nhận của máy kia, không phải bấm tải. Hai máy nhớ nhau, tự nối lại sau khi khởi động hoặc khi địa chỉ mạng thay đổi. File gửi lúc mất kết nối được chuyển khi nối lại (trong 3 ngày). Khi có nhiều thiết bị, thả file vào đúng ô của thiết bị trên đảo. Chọn **Allow** khi Tường lửa Windows hỏi, trên cả hai máy.

## Dịch văn bản
Tab **Dịch** trên đảo dịch qua lại giữa 20 ngôn ngữ, miễn phí và chạy ngay trên máy: văn bản không được gửi đi đâu. Mỗi ngôn ngữ cần một gói (30-75 MB), chỉ tải một lần từ kho của Mozilla khi bạn bấm tải, và có thể xoá trong **Cài đặt → Dịch văn bản**. Dịch giữa hai ngôn ngữ không phải tiếng Anh (ví dụ Việt → Nhật) sẽ đi qua tiếng Anh nên kém chính xác hơn một chút. Bản dịch hiện ngay trong lúc gõ; chữ IN HOA được dịch như chữ thường rồi viết hoa lại; các câu quen thuộc nằm trong `src/main/translate-phrases.js`, nghĩa của khoảng 2.000 từ đơn tiếng Anh nằm trong `src/main/translate-words.js`, có thể bổ sung tuỳ ý.

- **Phiên âm:** hiện dưới văn bản ngắn (tới 60 ký tự): IPA giọng Mỹ cho tiếng Anh, pinyin cho tiếng Trung, chữ Latinh cho tiếng Nhật, Hàn, Nga, Ukraina. Với đoạn dài, bôi đen một từ để xem riêng từ đó. Từ không có trong từ điển được đoán theo quy tắc nên có thể sai.
- **Phát âm:** nút loa đọc bằng giọng có sẵn của Windows, không cần Internet. Ngôn ngữ chưa có giọng thì thêm trong **Cài đặt Windows → Thời gian & ngôn ngữ → Giọng nói**, rồi mở lại Pisland.

Phiên âm dùng [CMU Pronouncing Dictionary](https://github.com/words/cmu-pronouncing-dictionary), [phonemize](https://github.com/hans00/phonemize), [pinyin-pro](https://github.com/zh-lx/pinyin-pro), [kuromoji](https://github.com/sglkc/kuromoji.js) và [es-hangul](https://github.com/toss/es-hangul).

Bộ dịch là [Bergamot](https://github.com/browsermt/bergamot-translator) và các model của [Firefox Translations](https://github.com/mozilla/translations) (giấy phép MPL-2.0).

## Hỏi AI
Tab **Hỏi AI** trên đảo trò chuyện với model chạy ngay trên máy tính qua [Ollama](https://ollama.com): câu hỏi không rời khỏi máy và hội thoại không được lưu lại. Cần cài Ollama và tải ít nhất một model, ví dụ `ollama pull qwen3.5:9b` (6,5 GB, chạy tốt với card đồ hoạ 8 GB). Pisland tự nhận các model đã có và bỏ qua các model đám mây của Ollama.

**Gói ChatGPT của bạn:** trong **Cài đặt → Hỏi AI → ChatGPT** của cửa sổ Pisland, bấm **Tiếp tục với ChatGPT** để đăng nhập bằng gói Go, Plus hoặc Pro. Không cần API key và không phải mua thêm credit; câu hỏi được tính vào [hạn mức gói](https://chatgpt.com/settings/usage). Đây là tính năng [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source) của OpenAI, còn ở dạng xem trước.

**API key:** cũng ở đó, bạn có thể dùng Gemini, OpenAI hoặc Claude bằng API key của mình. Chọn AI trả lời ở nút tên model trên đảo. Với các dịch vụ cloud, câu hỏi, ảnh và hội thoại được gửi tới hãng tương ứng, và hãng có thể tính tiền theo lượng dùng. Pisland chỉ dùng dịch vụ cloud khi bạn chọn; phần đã nói với AI khác trước đó không được gửi theo.

- **Enter** để gửi, **Shift+Enter** để xuống dòng.
- **Ctrl+V** để dán ảnh trong clipboard (ảnh chụp màn hình, ảnh sao chép từ trình duyệt hoặc Explorer) rồi hỏi về ảnh, tối đa 3 ảnh mỗi câu. Cần model đọc được ảnh, như `qwen3.5:9b`.
- AI nhớ hội thoại tới khoảng 16.000 token; dài hơn thì quên dần từ câu cũ nhất. Model tự tạo có `SYSTEM` hoặc `num_ctx` riêng trong Modelfile thì Pisland giữ nguyên thiết lập đó.
- **Nghĩ kỹ** cho AI suy nghĩ trước khi trả lời: chậm hơn, hợp với câu khó. Nút này chỉ hiện với model hỗ trợ.
- Câu đầu tiên chậm hơn vài giây vì phải nạp model vào bộ nhớ. Model nhỏ có thể trả lời sai, nên kiểm tra lại những điều quan trọng.

## Gỡ cài đặt
Tải `Pisland-Uninstall-<phiên bản>.exe` ở trang [Releases](https://github.com/NguyenThanhPhuoc07/Pisland/releases) rồi chạy. File này gỡ được cả bản cài đặt lẫn bản portable: đóng Pisland, bỏ mục khởi động cùng Windows, gỡ bản cài đặt và chuyển file portable vào Thùng rác. Dữ liệu (điện thoại đã ghép nối, lịch sử, cài đặt, API key, gói dịch) chỉ bị xoá nếu bạn đánh dấu chọn. Các file đã nhận luôn được giữ lại.

Bản cài đặt cũng gỡ được trong **Cài đặt Windows → Ứng dụng**.

## Phát triển
```powershell
npm install
npm start        # chạy app
npm test         # test máy chủ (ghép nối, upload, download, Range, hai máy tính, bảo mật), dịch, AI
npm run dist     # đóng gói .exe (cài đặt, portable, gỡ cài đặt) vào thư mục release/
```

## Bộ nhớ
- Tắt tăng tốc phần cứng (đảo chỉ gồm khối màu đơn giản) giúp tiến trình GPU giảm từ ~180 MB xuống ~15 MB.
- Helper nhạc/toàn màn hình là một file `.exe` nhỏ viết bằng C# (`src/helper/sfmedia.cs`), được biên dịch bằng `csc` có sẵn trong Windows khi chạy `npm start` hoặc `npm run dist`. Helper này dùng khoảng 25–30 MB, so với ~90 MB của bản PowerShell. Nếu không biên dịch được, app tự dùng lại `src/main/media-helper.ps1`.
- Tổng RAM riêng khi chạy ở chế độ nền khoảng 155 MB (trước đây ~400 MB). Mở cửa sổ chính tốn thêm khoảng 30 MB, và phần này được giải phóng khi đóng cửa sổ.

## Cấu trúc
- `src/main/server.js`: máy chủ HTTP + WebSocket (ghép nối, nhận/gửi file dạng luồng, hỗ trợ Range để xem video).
- `src/main/peers.js`: nối với máy tính khác chạy Pisland (tìm trong mạng, ghép nối, gửi và nhận).
- `src/main/main.js`: Electron gồm đảo, cửa sổ chính, khay hệ thống và IPC.
- `src/main/translate*.js`: dịch offline (gói ngôn ngữ, nhận diện ngôn ngữ, bộ dịch chạy trong luồng riêng).
- `src/main/ai.js`: hỏi đáp với AI trên máy qua Ollama. `src/main/ai-cloud.js`: ChatGPT, Gemini, OpenAI, Claude. `src/main/chatgpt-login.js`: đăng nhập bằng gói ChatGPT.
- `src/uninstall/`: chương trình gỡ cài đặt, biên dịch bằng `scripts/build-uninstaller.js`.
- `src/renderer/`: giao diện đảo (`island.*`) và cửa sổ chính (`panel.*`).
- `src/web/`: trang web cho điện thoại.
- `src/shared/icons.js`: icon và hàm tiện ích dùng chung. `src/shared/markdown.js`: hiển thị câu trả lời của AI.

## Bảo mật
- Mã QR chứa một mã ngẫu nhiên chỉ dùng được một lần. Mỗi thiết bị mới phải được bấm cho phép trên máy tính.
- Thiết bị đã ghép nối dùng khoá riêng; máy tính chỉ lưu bản băm SHA-256 của khoá.
- Hai máy tính ghép nối bằng mã 6 số dùng một lần. Khoá của máy kia được Windows mã hoá (DPAPI), và chỉ được gửi đi sau khi máy kia chứng minh nó biết khoá đó.
- Các máy chạy Pisland trong cùng mạng thấy tên và địa chỉ của nhau (gói tin UDP, cổng 8765), nhưng không gửi được gì khi chưa ghép nối.
- API key và phiên đăng nhập của dịch vụ AI được Windows mã hoá (DPAPI) cho riêng tài khoản của bạn, và không bao giờ được đưa ra giao diện hay điện thoại.
- Gói ngôn ngữ tải về được kiểm tra mã MD5 ghi sẵn trong app trước khi dùng.
- Tên file nhận được được làm sạch để không ghi ra ngoài thư mục lưu.
- Kết nối dùng HTTP trong mạng nội bộ (không mã hoá). Chỉ nên dùng trên Wi-Fi bạn tin tưởng.

## Giấy phép
Phát hành theo giấy phép [MIT](LICENSE).
