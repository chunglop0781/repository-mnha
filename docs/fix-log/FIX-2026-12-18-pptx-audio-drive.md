# FIX-2026-12-18 — PowerPoint: biểu tượng loa link Google Drive → CỬA SỔ NỔI kéo được chứa trình phát Drive

## Tính năng
- Ảnh (biểu tượng loa) có hyperlink `https://drive.google.com/file/d/<ID>/view` và title/tên gợi ý âm thanh (`*.MP3`, `audio`, `nghe`, `listen`, `sound`) → hiện một **cửa sổ nổi** trên slide, bên trong là trình phát của Drive (iframe `https://drive.google.com/file/d/<ID>/preview`: sóng âm, play/pause, tua, âm lượng).
- Thanh tiêu đề: **kéo để di chuyển** (chuột/chạm/bút; chia độ dời cho tỉ lệ co giãn của slide, không cho kéo mất khỏi slide), nút `–`/`□` thu gọn (nhấp đúp tiêu đề cũng được), `↗` mở trên Drive, `✕` ẩn cửa sổ.
- Thu gọn/ẩn KHÔNG dừng phát (iframe không dùng `display:none`; dùng chiều cao 0 / `visibility:hidden`). Bấm biểu tượng loa trên slide = hiện/ẩn cửa sổ. Qua slide khác thì cửa sổ biến mất và dừng phát.
- Vị trí + thu gọn/ẩn được nhớ theo ID tệp (`driveWin`) khi qua slide khác rồi quay lại.
- Link Drive không phải âm thanh (vd. Google Docs transcript) vẫn mở tab mới như cũ.
- Yêu cầu: tệp Drive chia sẻ **"Bất kỳ ai có đường liên kết"** (hoặc người xem đăng nhập Google có quyền).

## Lịch sử quyết định (đọc trước khi đổi lại)
Bản đầu dùng `<audio controls src=direct-link>` (`drive.usercontent.google.com/download?id=…`, `drive.google.com/uc?export=download&id=…`) nhưng trên site thật Drive từ chối (mã lỗi 4) → chủ dự án chọn dùng trình phát `/preview` của Drive. **Đừng quay lại direct link** trừ khi chủ dự án yêu cầu.

## File đụng tới
- `public/js/pptxPlayer.js` — `driveFileId`, `driveWin`, `Ctx.prototype.attachDriveAudio`; `renderPicture` gọi nó trước `attachYouTube`. (Bản y hệt ở Luyện thi CNTT UTC.)
- `controllers/files.controller.js` — CSP của `/f`: `frame-src` thêm `https://drive.google.com` (bắt buộc cho iframe `/preview`); `media-src` còn `drive.usercontent.google.com`, `drive.google.com`, `*.googleusercontent.com` (không còn cần, để dự phòng).

## Áp dụng cho deck "Ver 4 Pre — Lesson 11"
Slide 66 (Audio pronunciation), 79 (Activity 4), 84 (Activity 5), 133 (Magical Winner).

## Kiểm tra
`node --check`; Chromium thật (Playwright) dưới đúng CSP của `/f`, Drive giả lập bằng route, deck Lesson 11 slide 79: iframe `/preview` đúng ID; kéo đúng độ dời chuột; thu gọn (cao 22px) / mở; `✕` ẩn, bấm loa hiện lại; qua slide khác không còn cửa sổ; quay lại vị trí được nhớ; không lỗi JS. `pptx-view` + `pptx-audio` vẫn đạt. CHƯA thử Drive thật.
