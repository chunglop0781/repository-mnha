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
