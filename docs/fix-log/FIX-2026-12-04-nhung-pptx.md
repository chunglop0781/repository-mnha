# FIX-2026-12-04 — Nhúng trình xem PPTX (lấy từ Luyện thi CNTT UTC) vào Lưu trữ file

Trước đây file PowerPoint ở Lưu trữ file chỉ Tải về. Giờ `.pptx .pptm .ppsx .ppsm` xem / trình chiếu được ngay trên web
(có chuyển cảnh + hiệu ứng), cả ở trang Lưu trữ file (`/code/files`) lẫn link công khai (`/f`).

## File thêm
- `public/js/pptxPlayer.js` — lõi dựng slide, chép NGUYÊN từ Luyện thi (`public/js/pptxPlayer.js`). Không sửa; muốn cập nhật thì chép đè bản mới.
- `public/js/pptxView.js` — lớp nhúng mới: thanh công cụ, zoom, cỡ chữ, toàn màn hình, phím, dọn dẹp (`destroy`), tự chèn CSS.
- `public/js/jszip.min.js` — JSZip 3.10.1 tự host (thay vì nạp từ cdnjs, để khỏi vướng COEP/CSP).
- `test/pptx-view.browser.js`, `test/fixtures/deck.pptx` — test Chromium thật (4 slide mẫu).

## File sửa
- `views/code/storage.pug` — nút **Xem slide** + nạp `pptxView.js`.
- `public/js/fileStorage.js` — nhánh `powerpoint` trong cửa sổ Xem (cửa sổ rộng như Excel; `destroy()` khi đóng / đổi file để gỡ bộ bắt phím).
- `public/js/filePublic.js` — trang `/f` tự dựng slide với `.pptx` ≤ 25MB (file lớn: bấm "Tải về").
- `controllers/files.controller.js` — trang `/f`: nạp `pptxView.js`; CSP thêm `img-src data:`, `font-src`, `media-src blob:`.
- `README.md` — mục "Xem / trình chiếu PowerPoint".

## Kiểm tra
`node --check` mọi JS đã sửa; `node test/run.js files` (7 test đạt); `node test/pptx-view.browser.js` đạt.
Chưa chạy được trên web thật (không có `node_modules`/GitHub token ở đây) — nên mở thử 1 file `.pptx` ở Lưu trữ file và ở link công khai sau khi deploy.
