# Pisland

Gửi ảnh, video, file và văn bản giữa máy tính Windows và điện thoại qua Wi-Fi nội bộ. Dữ liệu đi thẳng giữa hai máy, không qua máy chủ bên thứ ba.

## Cách dùng
1. Chạy Pisland trên máy tính. Một "đảo" màu đen hiện ở mép trên màn hình.
2. Rê chuột vào đảo rồi quét mã QR bằng camera điện thoại. Trang Pisland sẽ mở trong trình duyệt của điện thoại.
3. Bấm **Cho phép** trên máy tính. Điện thoại được ghi nhớ, lần sau tự kết nối lại.
4. **Gửi từ máy tính:** kéo file vào đảo (hoặc vào cửa sổ chính). Điện thoại sẽ thấy file với nút "Tải về".
5. **Gửi từ điện thoại:** bấm "Ảnh & video" hoặc "File bất kỳ". File được lưu vào `Downloads\Pisland` (có thể đổi trong Cài đặt).

## Phát triển
```powershell
npm install
npm start        # chạy app
npm test         # test máy chủ (ghép nối, upload, download, Range, bảo mật)
npm run dist     # đóng gói .exe (cài đặt + portable) vào thư mục release/
```

## Bộ nhớ
- Tắt tăng tốc phần cứng (đảo chỉ gồm khối màu đơn giản) giúp tiến trình GPU giảm từ ~180 MB xuống ~15 MB.
- Helper nhạc/toàn màn hình là một file `.exe` nhỏ viết bằng C# (`src/helper/sfmedia.cs`), được biên dịch bằng `csc` có sẵn trong Windows khi chạy `npm start` hoặc `npm run dist`. Helper này dùng khoảng 25–30 MB, so với ~90 MB của bản PowerShell. Nếu không biên dịch được, app tự dùng lại `src/main/media-helper.ps1`.
- Tổng RAM riêng khi chạy ở chế độ nền khoảng 155 MB (trước đây ~400 MB). Mở cửa sổ chính tốn thêm khoảng 30 MB, và phần này được giải phóng khi đóng cửa sổ.

## Cấu trúc
- `src/main/server.js`: máy chủ HTTP + WebSocket (ghép nối, nhận/gửi file dạng luồng, hỗ trợ Range để xem video).
- `src/main/main.js`: Electron gồm đảo, cửa sổ chính, khay hệ thống và IPC.
- `src/renderer/`: giao diện đảo (`island.*`) và cửa sổ chính (`panel.*`).
- `src/web/`: trang web cho điện thoại.
- `src/shared/icons.js`: icon và hàm tiện ích dùng chung.

## Bảo mật
- Mã QR chứa một mã ngẫu nhiên chỉ dùng được một lần. Mỗi thiết bị mới phải được bấm cho phép trên máy tính.
- Thiết bị đã ghép nối dùng khoá riêng; máy tính chỉ lưu bản băm SHA-256 của khoá.
- Tên file nhận được được làm sạch để không ghi ra ngoài thư mục lưu.
- Kết nối dùng HTTP trong mạng nội bộ (không mã hoá). Chỉ nên dùng trên Wi-Fi bạn tin tưởng.

## Giấy phép
Phát hành theo giấy phép [MIT](LICENSE).
