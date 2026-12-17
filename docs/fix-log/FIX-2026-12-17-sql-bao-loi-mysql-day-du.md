# 2026-12-17 — SQL (MySQL): báo lỗi đầy đủ như MySQL thật

**Lỗi:** chạy SQL ở chế độ MySQL chỉ ra lỗi cộc lốc kiểu SQLite (`Câu lệnh 1: near "NOT": syntax error`, `no such table: X`...).

**Bây giờ:** mọi lỗi in đúng dạng của MySQL 8.0:

```
ERROR 1064 (42000) at line 3: You have an error in your SQL syntax; check the manual that corresponds to your
MySQL server version for the right syntax to use near 'EXIST ( ... )' at line 3
```

- `at line N` (ngoài) = dòng bắt đầu câu lệnh trong script; `at line N` (trong `near`) = dòng của từ sai bên trong câu lệnh.
- `near '...'` = từ sai tới hết câu lệnh (nhiều dòng giữ nguyên), cắt 80 ký tự như MySQL (`%-.80s`). `x NOT <từ lạ>` báo ở từ sau `NOT`.
- Lỗi dừng script tại câu sai; kết quả các câu trước vẫn in. Không còn tiền tố `SQL Error:` ở chế độ MySQL (SQLite giữ nguyên).
- `COMMIT`/`ROLLBACK` ngoài giao dịch không còn báo lỗi (MySQL không báo).

**Các loại lỗi đã có (errno / SQLSTATE):** 1064 cú pháp · 1146 bảng không tồn tại · 1051 DROP bảng/view không có · 1054 cột không có (field list / where / on / group statement / having / order clause) · 1052 cột mơ hồ · 1066 trùng alias · 1248 derived table thiếu alias · 1050 bảng đã có · 1060 trùng cột · 1061 trùng tên khoá · 1091 DROP cột/khoá không có · 1072 cột khoá không tồn tại · 1062 trùng khoá (`Duplicate entry '1' for key 'T.PRIMARY'`, khoá ghép `'1-2'`) · 1048 NULL vào cột NOT NULL · 1364 cột bỏ trống không có default · 1136 sai số cột/giá trị · 1406 chuỗi quá dài · 1264 số ngoài khoảng · 1366 sai kiểu số · 1292 sai ngày · 3819 CHECK · 1452/1451 khoá ngoại thêm/xoá-sửa cha · 3730 DROP bảng đang được tham chiếu · 1305 hàm/procedure không có · 1582 sai số tham số hàm · 1111 hàm nhóm dùng sai · 1222/1241/1242 UNION, subquery sai cột/nhiều dòng · 1318/1327/1304/1172/1339... của procedure/function/trigger · 1644 `SIGNAL` (hiện đúng `MESSAGE_TEXT`) · mã partition (1526, 1503...). Lỗi chưa có bảng ánh xạ → `ERROR 1105 (HY000): Unknown error: ...`.

**Làm thế nào:**
- `public/js/sqlErrors.js` (MỚI): `SqlErrors.wrap(err, {stmt, sql, db})` đổi lỗi engine → `ERROR errno (state) at line N: ...`.
- `public/js/sqlEngines.js`: `statements()` ghi vị trí token trong script gốc (`stmt.pos`, `stmt.src`); `runMysql` bọc lỗi qua `SqlErrors`, theo dõi `USE db` để in `db.table`.
- `public/js/compiler/sql/index.js`: engine ném lỗi kèm `e.my` (mã MySQL) / `e.pos` (vị trí lỗi cú pháp); thêm kiểm tra như MySQL strict mode (kiểu dữ liệu, độ dài, ngày, UPDATE cột không có, subquery >1 dòng, alias trùng, derived table thiếu alias); **sửa lỗi có sẵn**: bảng có `CHECK` thì mọi `INSERT` báo `incomplete input` (CHECK lưu dạng cây nhưng đọc như chuỗi).
- `public/js/sqlRoutines.js`: lỗi gọi FUNCTION sai số tham số có thêm `nhận N`; `DATE_FORMAT` hiểu đủ specifier (`%w`, `%D`, `%j`, `%U`, `%V`, ...).
- `views/code/editor.pug`: nạp `sqlErrors.js` trước `sqlEngines.js`.
- `test/sql-errors.js` (MỚI, ~70 ca gồm đúng ca `NOT EXIST` trong ảnh); `test/sql-routines.js` cập nhật theo chữ lỗi mới.

**Kiểm tra:** `node test/run.js sql` · không đụng timing `secTag/fmtMs`, `codeHistory.js`, `cppJs.js`.

**Chưa có:** đã làm ở `FIX-2026-12-17-sql-on-duplicate-key-database-them-loi.md`.
