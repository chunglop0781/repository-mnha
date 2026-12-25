# Chế độ SQL Server: chạy được script SSMS "Generate Scripts"

## Lỗi (file CSDL QlSinhVien: 49 lỗi Msg 102 / 208)
- `WITH (PAD_INDEX = …) ON [PRIMARY]` trong CREATE TABLE báo syntax error → không tạo được bảng → mọi INSERT "Invalid object name".
- `ALTER TABLE … WITH CHECK ADD CONSTRAINT`, `CHECK CONSTRAINT` không hỗ trợ.
- Lỗi âm thầm có sẵn: không có `;`, lệnh đứng sau CREATE TABLE / ALTER TABLE / CREATE INDEX / INSERT … VALUES bị dính vào lệnh trước và bị bỏ qua.

## Đã sửa (public/js/tsqlEngine.js)
- Bỏ qua tuỳ chọn lưu trữ: WITH (…), ON [filegroup], TEXTIMAGE_ON, FILLFACTOR, NOT FOR REPLICATION, COLLATE kiểu SQL Server.
- ALTER TABLE ADD / DROP CONSTRAINT: PRIMARY KEY, UNIQUE, FOREIGN KEY, CHECK, DEFAULT (lỗi 547, 1776, 1779, 1781, 2714, 3728, 8111); CHECK/NOCHECK CONSTRAINT.
- Cột IDENTITY kèm ràng buộc PRIMARY KEY không còn lỗi "more than one primary key"; FULLTEXTSERVICEPROPERTY.

## Giới hạn
NOCHECK CONSTRAINT không tắt được ràng buộc; COLLATE bị bỏ (so sánh chuỗi vẫn phân biệt hoa thường).

## File đã đụng
public/js/tsqlEngine.js, test/sql-mssql.js, test/fixtures/ssms-qlsinhvien.sql (mới).

## Kiểm tra
`node test/sql-mssql.js`; test SQL khác đạt (trừ sql-db.js: thiếu node_modules ở máy kiểm, hỏng sẵn).
