# 2026-12-17 — SQL (MySQL): ON DUPLICATE KEY UPDATE, lỗi database (1049…), thêm nhiều mã lỗi

Làm tiếp `FIX-2026-12-17-sql-bao-loi-mysql-day-du.md` (mục "Chưa có").

## Mới
- **`INSERT … ON DUPLICATE KEY UPDATE a = VALUES(a), b = b + 1`** chạy được (dịch sang `ON CONFLICT DO UPDATE`, `VALUES(c)` → `excluded.c`); dạng MySQL 8 `… AS new ON DUPLICATE KEY UPDATE a = new.a` cũng được.
- **Danh sách database** (lưu cùng state, mục `dbs`; state cũ đã có bảng thì "legacy": `USE` tên lạ không báo lỗi để khỏi hỏng DB đã lưu): `USE` db không có → **1049**; `CREATE DATABASE` trùng → **1007**; `DROP DATABASE` không có → **1008**; DROP database hệ thống → **1044**; xoá database đang dùng rồi chạy lệnh cần bảng → **1046 No database selected**; `db.bang` với db lạ → 1049; `SHOW DATABASES`. (Các database dùng chung một kho bảng — chưa tách bảng theo database.)
- **GROUP BY như MySQL 8 (ONLY_FULL_GROUP_BY)**: **1055**, **1140**; hiểu phụ thuộc hàm qua khoá chính và điều kiện `=` (WHERE / INNER JOIN ON). Chỉ bật ở chế độ MySQL (`SqlJs.setFullGroupBy`).
- **Sửa lỗi có sẵn**: bí danh cột SELECT dùng được trong `GROUP BY` / `HAVING` (`group by y`, `having n > 1`) như MySQL.
- **CREATE TABLE**: 1059 tên dài · 1064 `VARCHAR` thiếu độ dài · 1074 · 1067 · 1101 · 1068 · 1075 · 1063 · 1171 · 1072 · 3820 (CHECK cột không có) · FK: 1824 / 1822 / 3780 / 1239.
- **ALTER**: 1068 ADD PRIMARY KEY khi đã có · 1072 · 1091 DROP PRIMARY KEY khi không có · 1054 MODIFY/CHANGE cột không có.
- **Khác**: 1701 TRUNCATE bảng đang bị tham chiếu · 1193 biến hệ thống lạ (`@@x`, `SET GLOBAL x`) · 1365 chia cho 0 khi INSERT/UPDATE · 1064 `LIMIT -1` / `LIMIT 'a'` · 1290 `INTO OUTFILE` / `LOAD DATA` · 1051 liệt kê đủ khi DROP nhiều bảng không có · 1054 khi `CREATE VIEW` tham chiếu cột lạ · GRANT user lạ → 1410, REVOKE/SHOW GRANTS → 1141 · tên tài khoản `'u'@'h'` in đúng.
- **Procedure / function**: 1308 (`LEAVE`/`ITERATE` không có nhãn) · 1309 · 1313 (`RETURN` ngoài FUNCTION) · 1320 (FUNCTION không có RETURN) · 1330 · 1331 · 1333 · 1325 (cursor đã mở) · 1329 (FETCH hết dữ liệu).
- **Lệnh mới chạy được**: `SHOW CREATE TABLE`, `SHOW COLUMNS/FIELDS FROM`, `SHOW INDEX` (báo 1146 nếu bảng không có), `CREATE TABLE a LIKE b`, `DROP INDEX i ON t`, `RENAME TABLE a TO b`.

## File đã đụng
`public/js/sqlEngines.js` · `public/js/sqlErrors.js` · `public/js/sqlRoutines.js` · `public/js/sqlDb.js` (lưu `dbs`) · `public/js/sqlDbPick.js` · `public/js/compiler/sql/index.js` · `test/sql-errors.js` (+40 ca) · `docs/fix-log/*`.

## Bổ sung cùng ngày (lần 2)
- **`ALTER TABLE … MODIFY / CHANGE [COLUMN]`** chạy được (đổi kiểu, NOT NULL, DEFAULT, đổi tên; bỏ qua `FIRST`/`AFTER`): dữ liệu cũ không hợp kiểu mới → **1366**, chuỗi dài hơn → **1265**, có NULL mà đặt NOT NULL → **1138**.
- **ENUM / SET** giữ danh sách giá trị (kiểu nội bộ `ENUM__<hex>`); giá trị sai → **1265 Data truncated**; `SHOW COLUMNS` hiện `enum('a','b')`.
- **`CAST(x AS kiểu lạ)`** → 1064 (chỉ nhận BINARY, CHAR, DATE, DATETIME, DECIMAL, DOUBLE, FLOAT, JSON, SIGNED, UNSIGNED, TIME, YEAR…); **`IN ()`** → 1064.
- Sửa `SHOW CREATE TABLE` in `DEFAULT` thừa dấu cách.
- File: `public/js/compiler/sql/index.js`, `public/js/sqlEngines.js`, `test/sql-errors.js`.

## Chưa làm
Tên cursor in chữ hoa trong thông báo lỗi; các database vẫn dùng chung kho bảng.

Kiểm tra: `node test/run.js sql` (4/4 đạt) · `node --check` các file JS đã sửa.
