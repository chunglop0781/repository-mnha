# FIX-2027-01-05 — Chuẩn Word: ngắt section, đầu/chân trang, số trang, tab dẫn

Chỉ đổi chế độ "Chuẩn Word"; "Mặc định" giữ nguyên. Vẫn chạy hoàn toàn trên trình duyệt.

- Ngắt trang ở cuối section (trừ "continuous").
- Đầu/chân trang kế thừa từ section trước; hỗ trợ "trang đầu khác" (theo section đầu).
- Trường PAGE / NUMPAGES ở đầu/chân trang đánh số theo từng trang.
- Tab căn phải + dấu dẫn (mục lục).

Chưa làm: khổ ngang theo từng section, chia cột, lặp hàng tiêu đề bảng, đầu/chân trang riêng cho từng section.

File: services/word/docxToHtml.js, scripts/docxView.template.js, public/js/docxView.js (sinh lại), test/docx-sections.js (mới).

## Bổ sung
- Dấu ¶ cỡ to không còn kéo giãn mọi dòng của đoạn có chữ (lesson_8_and_lesson_9.docx: 5 trang → 4 trang, bằng LibreOffice).
- `test/word.js` chạy đạt sau `npm ci` (`@octokit/rest` đã có sẵn trong package.json, không phải sửa).
