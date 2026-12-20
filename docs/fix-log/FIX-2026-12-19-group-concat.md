# GROUP_CONCAT MySQL
- public/js/sqlEngines.js: giữ cú pháp GROUP_CONCAT cho parser MySQL.
- public/js/compiler/sql/index.js: hỗ trợ ORDER BY nhiều khóa, ASC/DESC, SEPARATOR, DISTINCT và nhiều biểu thức; bỏ qua NULL.
- test/sql-group-concat.js: kiểm thử ghép chuỗi và thứ tự.
- examples/full-regression/: lưu SQL và Java do người dùng gửi để thử lại.
- test/sql-full-upload.js: chạy thử toàn bộ SQL trên engine.
- Đã chạy sql-group-concat, sql-setops, sql-routines, sql-northwind, compiler/java-extra; JavaFullTest biên dịch/chạy bằng JDK 21. Đây không phải chứng nhận tương thích toàn bộ MySQL/Java.
