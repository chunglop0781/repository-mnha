# SQL chế độ MySQL: hàm cửa sổ, WITH ROLLUP, TRIM(BOTH…), VALUES ROW, LATERAL, EXPLAIN

## Đã thêm
- Hàm cửa sổ: ROW_NUMBER, RANK, DENSE_RANK, PERCENT_RANK, CUME_DIST, NTILE, LAG, LEAD, FIRST_VALUE, LAST_VALUE, NTH_VALUE, COUNT/SUM/AVG/MIN/MAX … OVER;
  PARTITION BY, ORDER BY, ROWS/RANGE, mệnh đề WINDOW. Lỗi 3579–3586, 3587, 3591, 3593, 3595, 1210, 1235.
- GROUP BY … WITH ROLLUP + GROUPING() (lỗi 3602).
- TRIM([BOTH|LEADING|TRAILING] [chuỗi] FROM s).
- VALUES ROW(…) (cột column_0…, lỗi 1136), INSERT … VALUES ROW(…).
- LATERAL; bí danh cột cho bảng dẫn xuất `AS t(a, b)` (lỗi 1353).
- EXPLAIN SELECT/INSERT/UPDATE/DELETE (không sửa dữ liệu), DESCRIBE <câu lệnh>.
- Sửa kèm: GROUP BY 1 trước đây gộp mọi dòng thành một nhóm; nay là số thứ tự cột.

## Giới hạn
- EXPLAIN là ước lượng theo luật đơn giản (engine không có bộ tối ưu): type/key/rows/filtered có thể khác MySQL thật.
- Chưa có: EXPLAIN ANALYZE, FORMAT=JSON/TREE, khung RANGE INTERVAL, GROUPS (báo 1235).

## File đã đụng
public/js/compiler/sql/index.js, public/js/sqlEngines.js, test/sql-mysql8.js (mới).

## Kiểm tra
`node test/sql-mysql8.js`; test/compiler/sql.js, test/sql-*.js, test/sqlite-db.js đạt (trừ sql-db.js: máy kiểm thiếu node_modules, hỏng sẵn từ trước khi sửa).
Hàm cửa sổ được so ngẫu nhiên 8000 ca với sqlite3: khớp.
