# FIX 2026-12-20 — Thu gọn code (code folding) cho Java, Python, SQL (như C++)

## Tính năng
Trước đây chỉ C++ và HTML có gấp/mở khối (mũi tên ▾ ở lề số dòng, Ctrl+Shift+[ / ], nút "Thu gọn tất cả / Mở rộng tất cả"). Nay Java, Python, SQL cũng có y như C++.
Môi trường code mới thêm vào `config/codeConfig.js` sẽ **tự động** có thu gọn.

## Cách làm
- `public/js/foldKit.js`
  - Bảng `LANG_FOLD` (ngôn ngữ → cấu hình theo đuôi file) + `NO_FOLD` (emu8086). `cfgFor()` mặc định gấp theo `{ }` cho ngôn ngữ chưa đăng ký (trừ `.txt`). Xuất thêm `NO_FOLD`, `LANG_FOLD`.
  - Java: dùng `scanBraces` + `textBlock` (chuỗi `"""` nhiều dòng, không bị ngoặc trong đó làm rối).
  - Python: `scanPython` — khối theo thụt lề (else/elif/except vẫn hiện), bỏ qua chú thích/chuỗi/nối dòng `\`, gấp thêm ngoặc nhiều dòng + docstring `"""`; chú thích/dòng trống cuối khối không bị tính vào khối.
  - SQL: `scanSql` — `( )`, cả câu lệnh nhiều dòng, `BEGIN…END`, `CASE…END`, `IF/WHILE/LOOP/REPEAT … END …`, `/* */`, `DELIMITER`; `BEGIN;`/`BEGIN TRANSACTION` không phải khối; chuỗi chứa `;` `)` không làm sai.
- `views/code/editor.pug`: bỏ điều kiện `lang.key === "cpp"` quanh 2 nút thu gọn (JS đã tự ẩn nút nếu ngôn ngữ/đuôi không gấp được, vd emu8086, `.txt`).
- `public/js/codeEditor.js`: chỉ sửa chú thích.
- `config/codeConfig.js`: ghi chú cách thêm môi trường mới. `CODE.md`: thêm quy tắc bắt buộc số 3 + cập nhật mục gấp/mở. `CLAUDE.md`: nhắc mục 3.
- Test: `test/fold-kit.js` (Java/Python/SQL + test duyệt mọi `LANGS` phải có thu gọn hoặc nằm trong `NO_FOLD`), `test/fold-kit-dom.js` (thu gọn tất cả → `getText()` đủ code → mở lại như cũ cho 3 ngôn ngữ).

## File đã đụng tới
`public/js/foldKit.js`, `public/js/codeEditor.js` (chú thích), `views/code/editor.pug`, `config/codeConfig.js` (chú thích), `CODE.md`, `CLAUDE.md`, `test/fold-kit.js`, `test/fold-kit-dom.js`, file này.

## Kiểm tra
`node test/run.js fold` (fold-kit, fold-kit-dom) đạt; `editor-kit`, `integration-code`, `code-isolation` đạt; pug biên dịch được. (`html-media`, `html-upload-client` lỗi sẵn từ bản gốc do tính năng tải âm thanh/video đã tắt — không liên quan.)
