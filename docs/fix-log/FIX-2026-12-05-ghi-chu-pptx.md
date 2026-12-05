# FIX-2026-12-05 — Nút "Ghi chú" chuyển từ trình xem PPTX sang trang Lưu trữ file, đổi tên "📝 Ghi chú PPTX"

## Thay đổi
- Trình xem slide (`/f?...&n=*.pptx`, và nút "Xem slide" ở Lưu trữ file): **bỏ** nút "📝 Ghi chú" khỏi thanh công cụ.
- Trang Lưu trữ file (`/code/files?dir=...`): thêm nút **📝 Ghi chú PPTX** cạnh "+ Thư mục mới"; bấm mở bảng hướng dẫn làm PowerPoint có giọng nói (cùng nội dung cũ) dạng cửa sổ nổi; đóng bằng nút Đóng / Esc / bấm nền.
- `PptxView.openNote()` / `closeNote()` là API mới (bảng tự chèn CSS, không phụ thuộc file đang xem).

## File đụng tới
- `public/js/pptxView.js` — bỏ nút/bảng trong player, thêm `openNote`, `closeNote`.
- `views/code/storage.pug` — nút `#btnPptxNote`.
- `public/js/fileStorage.js` — gắn click cho nút.
- `test/pptx-audio.browser.js` — kiểm tra player không còn nút Ghi chú, `openNote` mở/đóng bằng Esc.
