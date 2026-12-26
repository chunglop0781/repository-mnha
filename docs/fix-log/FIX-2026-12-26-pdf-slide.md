# 2026-12-26 — Thêm chế độ "PDF slide"

- PDF có TẤT CẢ các trang ngang (rộng > cao) → hiện 2 lựa chọn: **PDF thường** (đầu tiên, mặc định, giữ nguyên như cũ) và **PDF slide**.
- Áp dụng: cửa sổ xem ở Lưu trữ file và trang công khai `/f`.
- Slide: ◀ ▶, nhập số trang, bấm/vuốt, phím ← → Space Home End, toàn màn hình (f).

File đã đụng:
- mới: `public/js/pdfSlide.js`, `public/vendor/pdfjs/` (pdfjs-dist 4.10.38 legacy + cmaps + standard_fonts, Apache-2.0)
- sửa (thêm dòng): `public/js/fileStorage.js`, `public/js/filePublic.js`, `controllers/files.controller.js`, `views/code/storage.pug`
