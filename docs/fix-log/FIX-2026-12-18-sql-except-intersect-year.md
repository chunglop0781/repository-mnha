# 2026-12-18 — SQL (MySQL): EXCEPT / INTERSECT đầy đủ + sửa YEAR()/MONTH()/DAY() báo ERROR 1064

**Lỗi người dùng gặp:** câu có `EXCEPT` trong `IN (...)` báo `ERROR 1064 ... near '' at line 7`:

```sql
select custId, companyName from Customer
where custId in (select custId from SalesOrder
                 except
                 select custId from SalesOrder where YEAR(orderDate) != '2006')
```

**Nguyên nhân thật:** engine ĐÃ có `UNION/INTERSECT/EXCEPT`; thủ phạm là `YEAR(orderDate)`. `sqlEngines.js` dịch `YEAR/MONTH/DAY` thành `CAST(strftime(...) AS INTEGER)`,
mà bước kiểm tra CAST kiểu MySQL (chỉ nhận `SIGNED/UNSIGNED/CHAR/DATE...`) từ chối `INTEGER` → lỗi cú pháp ở cuối câu. Bỏ `YEAR()` ra là câu `EXCEPT` chạy.
Sau khi hết lỗi cú pháp còn lộ lỗi kết quả: `2006 != '2006'` ra 1 (kiểu SQLite) nên vế phải lấy hết đơn hàng → `EXCEPT` rỗng. MySQL so số với chuỗi theo số.

**Đã sửa / thêm**
- `public/js/sqlEngines.js`: `YEAR/MONTH/DAY` → `CAST(strftime(...) AS SIGNED)`.
- `public/js/compiler/sql/index.js`:
  - `CAST(x AS SIGNED/UNSIGNED)` trả số nguyên (trước đó trả nguyên giá trị).
  - `cmpPair` (chỉ chế độ MySQL, cờ `fullGroupBy`): số so với chuỗi → so theo số (`YEAR(d) = '2006'`, `id = '5'`).
  - Toán tử tập hợp kiểu MySQL 8.0.31+: `UNION|EXCEPT|INTERSECT [ALL | DISTINCT]`; `INTERSECT ALL` = min(m,n), `EXCEPT ALL` = max(m−n,0);
    `INTERSECT` ưu tiên cao hơn `UNION/EXCEPT` (chỉ chế độ MySQL; SQLite giữ tuần tự trái → phải); mỗi vế được bọc ngoặc `(SELECT ...) EXCEPT (SELECT ...)` (cả đầu câu lệnh), vế có `ORDER BY/LIMIT` riêng.
- `test/sql-setops.js` (MỚI): ca gốc của người dùng + các toán tử trên + `YEAR/MONTH/DAY`, `CAST AS SIGNED`, so sánh số/chuỗi. `docs/LANGUAGE-COMPILERS.md`: ghi chú hỗ trợ.

**Kiểm tra:** `node test/run.js sql` (5 test đạt). Chạy toàn bộ `node test/run.js`: 5 test lỗi (`cloudflare-usage`, `cloudflare`, `html-media`, `html-upload-client`, `word`) — lỗi y hệt trên bản gốc, không liên quan.

**Phát hiện, CHƯA sửa (có từ trước):**
- `public/js/compiler/sql/index.js` khai báo `var NUM_RE` hai lần (dòng 43 khớp tiền tố, dòng ~2230 khớp toàn chuỗi); bản sau ghi đè bản trước nên `parseNum/looksNum` chỉ nhận chuỗi số trọn vẹn: `CAST('12abc' AS SIGNED)` ra 0 (MySQL ra 12), `2006 = '2006abc'` ra 0 (MySQL ra 1). Đổi tên bản thứ hai là sửa được nhưng đổi hành vi toàn engine nên cần test riêng.
- Tiêu đề cột của `SELECT YEAR(x)` hiện chuỗi đã dịch (`CAST ( strftime ...`) thay vì `YEAR(x)`.
