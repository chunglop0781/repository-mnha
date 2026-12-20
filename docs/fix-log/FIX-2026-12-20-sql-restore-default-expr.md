# FIX 2026-12-20 — SQL: khôi phục database từ CSV và DEFAULT (...)

Đã test: Java (java 54, extra 18, concurrent 12, difftest 17, full-regression 3, engines-js) đều đạt, không phải sửa.

Sửa trong `public/js/compiler/sql/index.js`:
- `migrateDb`: đặt mặc định `procedures`, `trxCounter`, `rowVersions`, `undoLog`, `activeTrx` khi nạp database khôi phục từ CSV (`SqlDb.fromFiles` không mang theo) → `test/sql-db.js` đạt.
- `DEFAULT ( biểu_thức )` (CREATE TABLE / ADD COLUMN / MODIFY COLUMN): cắt đúng vị trí dấu `)` đóng. Trước đây có khoảng trắng như `DEFAULT ( CURRENT_DATE )` làm lưu thành " CURRENT_DATE )" → mọi INSERT sau đó báo `near ")": syntax error` → `test/sql-full-upload.js` đạt.

Không đụng phần khác (Word, upload âm thanh/video, cloudflare giữ nguyên).
