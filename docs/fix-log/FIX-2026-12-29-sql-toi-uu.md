# Tối ưu tốc độ chạy SQL (chế độ MySQL)

## Đã làm
- Ghép bản tối ưu của chủ dự án (sql-toi-uu): hash join và EXISTS với khoá số; thời gian chạy SQL không tính phần nạp/ghi database và vẽ kết quả.
- Tối ưu thêm trong `compiler/sql/index.js`:
  - Hash join / EXISTS dùng được cả khoá chuỗi (mã SV, mã lớp…).
  - `FROM a, b WHERE a.x = b.y` lọc ngay lúc nối, không dựng tích Descartes.
  - Truy vấn con tương quan `cột = cột_ngoài` tra chỉ mục thay vì quét cả bảng.
  - `clone()` chép đối tượng trực tiếp thay cho JSON (UPDATE/DELETE liên tiếp nhanh hơn).

## Đo (1500 sinh viên, 3000 điểm; trước → sau, ms)
JOIN khoá chuỗi 750→10 · nối dấu phẩy 2270→8 · EXISTS 1745→7 · truy vấn con trong SELECT 1605→20 · 200 UPDATE 2134→275

## File đã đụng
public/js/compiler/sql/index.js, public/js/sqlEngines.js, public/js/tsqlEngine.js, test/sql-toi-uu.js

## Kiểm tra
`node test/run.js sql`, `node test/compiler/sql.js`, đối chiếu 30000 truy vấn ngẫu nhiên với bản cũ (0 khác biệt).
`test/cloudflare-usage.js` không chạy được ở máy kiểm tra vì thiếu thư viện mongoose (chưa cài node_modules).
