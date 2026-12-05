# FIX-2026-12-05 — Nút phóng to / thu nhỏ ảnh trong trình xem ảnh

## Tính năng
Thanh nút ở trên ảnh: **－  [xx%]  ＋  Vừa khung  1:1** (xx% = cỡ đang hiển thị so với ảnh gốc).
- Phím: `+` phóng, `-` thu, `0` vừa khung. `←` `→` vẫn chuyển ảnh như cũ.
- **Ctrl + lăn chuột** (và chụm trên touchpad) phóng/thu quanh con trỏ; **chụm 2 ngón** trên điện thoại.
- **Bấm đúp** ảnh: vừa khung ↔ 2×. Khi đã phóng to: **kéo** ảnh để di chuyển, khung cuộn được.
- Mỗi lần đổi ảnh tự về "vừa khung". Phạm vi 10% – 1200%.

Áp dụng cho cả 3 chỗ xem ảnh: cửa sổ xem ở **Lưu trữ file** (`/code/files`), **trình phát** thư mục (`html-player`), và trang công khai **`/f`**.

## File đụng tới
- `public/js/imgZoom.js` (MỚI) — `ImgZoom.attach(img, { maxH })` bọc ảnh vào khung cuộn + thanh nút
- `public/js/fileStorage.js` (cửa sổ xem ảnh; `vwDeck = zoom` để `vwStop()` gỡ phím tắt khi đổi/đóng)
- `public/js/mediaPlayer.js` (trình phát ảnh; gỡ phím tắt khi chọn mục khác)
- `public/js/filePublic.js` + `controllers/files.controller.js` (nạp `imgZoom.js` ở trang `/f`)
- `views/code/storage.pug`, `views/code/html-player.pug` (nạp `imgZoom.js`)
- `test/img-zoom.browser.js` (MỚI) — nút, phím, bấm đúp, kéo, Ctrl+lăn

## Kiểm tra
`node test/img-zoom.browser.js` đạt; `node test/run.js files` (8 test) đạt.
