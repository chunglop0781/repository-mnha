# Northwind (MySQL Workbench) + thêm sản phẩm "Organic Tea"

- `SQL_2_database_MySQL_Workbench.sql`: file dump MySQL Workbench; câu `INSERT Product (...) VALUES ('Organic Tea', ...)` nằm ngay sau câu `INSERT INTO Product VALUES (...)` của 77 sản phẩm gốc, trong khối `LOCK TABLES Product`.
- `Product.expected.csv`: CSV của bảng `Product` sau khi chạy (78 dòng, dòng cuối `productId` = 78).
- Kiểm tra: `node test/run.js sql-northwind` (chạy file qua engine MySQL của web rồi so với CSV).
