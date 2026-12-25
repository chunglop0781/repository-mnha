# Sửa lỗi chế độ SQL Server: Msg 547 (khoá ngoại)

## Lỗi
Chạy `Database_QLDiemTruongDaiHoc.sql` bị:

    Msg 547, Level 16, State 1, Line 1244
    The ALTER TABLE statement conflicted with the FOREIGN KEY constraint "FK_HocPhanTienQuyet_HocPhan1".

## Nguyên nhân
Một dòng dữ liệu có mã `'IT0.004.2                '` (thừa khoảng trắng cuối, dòng 325 của script).
SQL Server thật bỏ qua khoảng trắng cuối khi so sánh chuỗi, còn SQLite bên dưới engine thì không.

## Đã sửa
- `public/js/tsqlEngine.js`: cột char/varchar/nchar/nvarchar/text/ntext tạo ở chế độ SQL Server dùng `COLLATE RTRIM`
  (áp dụng cho `=`, khoá chính, UNIQUE, khoá ngoại, JOIN). Cột đã khai báo COLLATE khác thì giữ nguyên.
- `test/sql-mssql.js`: thêm test cho trường hợp này, gồm cả sau khi lưu và mở lại database.

- Chế độ SQL Server: sau mỗi INSERT/UPDATE, khoảng trắng thừa ở CUỐI chuỗi được tự cắt. Vẫn nạp đủ mọi dòng,
  khoảng trắng đầu và giữa giữ nguyên, file `.sql` của bạn không bị sửa.
  (SQL Server thật vẫn lưu khoảng trắng cuối của varchar, nên `DATALENGTH` có thể khác.)

## Đã kiểm tra
- Script chạy 0 lỗi; 12/12 dòng HocPhanTienQuyet nối được với HocPhan.
- Toàn bộ `test/sql*.js` đạt (chạy bằng Node, chưa thử trên trình duyệt).

## Lưu ý
- Bảng tạo TRƯỚC bản sửa vẫn so sánh kiểu cũ: xoá database (hoặc dùng database mới) rồi chạy lại script.
- Sau khi deploy, tải lại trang bằng Ctrl+F5 để lấy JavaScript mới.
