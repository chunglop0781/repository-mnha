# 2026-12-17 — Đọc file SQL trên mạng 23MB, database theo ID người gửi

## Thay đổi
- Xem file `.sql` trên mạng: tối đa 23MB (trước 200KB). File > 1MB do trình duyệt tự tải (GitLab: qua `/code/sql/online/raw`), ô code chỉ hiện phần đầu, Chạy vẫn chạy toàn bộ.
- Chạy code của người khác: database lưu ở `codes/sql-db/<id người gửi>/<thư mục>/<tên file>/` của người đang chạy. File của chính mình dùng database cũ; link ngoài app lấy tên chủ repo.
- INSERT thường chỉ sao lưu bảng đang chèn (trước sao chép cả database mỗi lệnh nên rất chậm).
- Giới hạn 100.000 bước cộng thêm số lệnh trong file.
- Lịch sử chạy từ trình duyệt: cắt source 200KB, console 1MB trước khi gửi.

## File đã đụng
- controllers/code.controller.js
- services/code/remoteSource.js
- routes/code.js
- public/js/codeEditor.js
- public/js/compiler/sql/index.js
- public/js/sqlEngines.js
- public/js/sqlRoutines.js

## Đã kiểm tra / chưa làm
- Đạt: test/sql-northwind.js, test/sql-routines.js, test/compiler/sql.js; `node --check` các file đã sửa.
- Chưa thử trên Vercel và trình duyệt thật.
- Database lưu vẫn tối đa 4MB.

## Sửa thêm: lỗi màu
- Ô code trống khi file > 200.000 ký tự: lớp tô màu rỗng che textarea → ẩn lớp này khi không tô màu (`public/js/codeHighlight.js`). File lớn hiện chữ một màu.
- Trang Xem database, chế độ tối: không thấy tên thư mục, dòng đang chọn nền sáng → thêm bộ màu tối cho `.dbt-light` (`public/css/theme.css`).
- Đã chụp kiểm tra bằng Chromium không giao diện (dựng riêng ô code và cây thư mục).

## Sửa thêm: so sánh kết quả hàm với số
- `WHERE CHAR_LENGTH(content) > 15` (và LENGTH, BETWEEN, IN...) không ra dòng nào: kết quả hàm bị thừa hưởng kiểu chữ của cột bên trong.
- Sửa ở `public/js/compiler/sql/index.js`: chỉ cột mới mang affinity, vẫn giữ collation.
