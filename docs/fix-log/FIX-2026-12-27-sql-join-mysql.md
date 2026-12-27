# 2026-12-27 — JOIN ở chế độ MySQL giống MySQL 8.0

Đối chiếu 139 trường hợp với MySQL 8.0.46 thật: trước sửa lệch nhiều (25/107 ở bộ đầu), sau sửa khớp 137/139
(2 chỗ còn lại chỉ khác tên cột hiển thị: `count ( e.id )` thay vì `count(e.id)`).

Ghi nhớ: `on employees.department_id = department_id` (bảng departments không có cột này) chạy ra 16/17 dòng là ĐÚNG
như MySQL thật — không phải lỗi web.

Đã sửa:
- LEFT/RIGHT [OUTER] JOIN thiếu ON/USING → 1064.
- FULL OUTER JOIN → 1064; `a FULL JOIN b` → FULL là bí danh của a.
- STRAIGHT_JOIN.
- JOIN ưu tiên hơn dấu phẩy.
- RIGHT JOIN USING / NATURAL RIGHT JOIN: thứ tự cột, cột của bảng không khớp = NULL; USING/NATURAL: cột chung đứng đầu.
- UPDATE nhiều bảng (JOIN hoặc dấu phẩy), `SET bảng.cột`; DELETE nhiều bảng (`DELETE a FROM …`, `DELETE FROM a USING …`).

Chỉ áp dụng khi chế độ MySQL (`fullGroupBy`); SQLite/SQL Server giữ nguyên.

File: `public/js/compiler/sql/index.js`, `test/sql-join.js`.

## Thêm database mẫu NguyenKimSao_QLBanSach.sql
- public/sql-samples/Example/NguyenKimSao_QLBanSach/ (mới: _schema.json + 10 file CSV, tạo từ script SSMS qua tsqlEngine; 10 bảng, 10 khoá ngoại)
- test/sql-samples.js (thêm tên vào danh sách mong đợi)
