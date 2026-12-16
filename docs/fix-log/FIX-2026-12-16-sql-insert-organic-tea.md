# 2026-12-16 — thêm `INSERT` "Organic Tea" vào file SQL Northwind (MySQL Workbench)

**Yêu cầu:** thêm `INSERT Product (productName, unitPrice, unitsInStock, discontinued) VALUES ('Organic Tea', 18.50, 50, 'Y');` vào file `SQL_2_database_MySQL_Workbench.sql` để chạy trên web ra đúng bảng `Product` 78 dòng.

**Kết luận:** KHÔNG cần sửa code web — engine MySQL (`public/js/sqlEngines.js` → `SqlJs`) đã hiểu `INSERT` bỏ `INTO`, `AUTO_INCREMENT`, và bỏ qua `CREATE DATABASE/USE/LOCK TABLES`. Chỉ thêm ví dụ + test.

**Làm gì:** câu `INSERT` đặt ngay sau `INSERT INTO Product VALUES (...)` của 77 dòng gốc, trong khối `LOCK TABLES Product`; `productId` tự tăng thành 78 (file tự `DROP/CREATE` bảng nên chạy lại không bị trùng 79, 80...).

**File đã đụng tới (đều là file mới, không sửa code có sẵn):**
- `examples/sql-northwind/SQL_2_database_MySQL_Workbench.sql`
- `examples/sql-northwind/Product.expected.csv`
- `examples/sql-northwind/README.md`
- `test/sql-northwind.js`
- `docs/fix-log/FIX-2026-12-16-sql-insert-organic-tea.md`

**Kiểm tra:** `node test/run.js sql-northwind` · không đụng timing `secTag/fmtMs`, `codeHistory.js`, `cppJs.js`.
