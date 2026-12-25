# Thêm database mẫu NguyenKimSao_Database_QLDiemTruongDaiHoc.sql

File đã đụng tới:
- public/sql-samples/Example/NguyenKimSao_Database_QLDiemTruongDaiHoc/ (mới: _schema.json + 11 file CSV, tạo từ script SSMS qua tsqlEngine)
- test/sql-samples.js (thêm tên vào danh sách mong đợi)

Lưu ý: cắt khoảng trắng thừa sau mã 'IT0.004.2' trong HocPhanTienQuyet (SQL Server bỏ qua khoảng trắng cuối khi so sánh, bộ mô phỏng thì không) để tạo được khoá ngoại FK_HocPhanTienQuyet_HocPhan1.

Đã chạy: node test/sql-samples.js, node test/sql-mssql.js.
