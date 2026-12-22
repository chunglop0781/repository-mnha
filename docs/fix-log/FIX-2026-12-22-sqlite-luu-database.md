# 2026-12-22 — SQLite lưu database y như MySQL
- Trước đây chế độ SQLite chạy trên database trống và không lưu. Nay: khôi phục từ codes/sql-db trước khi chạy, chạy không lỗi thì lưu lại (CSV + _schema.json), tab "Database chạy" và trang xem database dùng được như MySQL.
- Hai chế độ dùng CHUNG database của file. Cú pháp/lệnh không đổi.
- File: `public/js/sqliteStore.js` (mới), `public/js/sqlEngines.js`, `public/js/codeEditor.js`, `views/code/editor.pug`, `test/sqlite-db.js` (mới).
- Giới hạn: CHECK, procedure, trigger tạo ở chế độ MySQL được giữ trong database nhưng SQLite không thực thi trigger/procedure đó (CHECK của bảng MySQL cũng không kiểm tra khi chạy SQLite); dữ liệu BLOB, bảng ảo không lưu được (báo lỗi, database giữ nguyên).
