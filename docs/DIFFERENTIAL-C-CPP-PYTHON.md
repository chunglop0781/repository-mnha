# Kiểm thử C/C++/Python → JavaScript

## Chạy
Cần Node.js, GCC, G++, Python 3 trong PATH. Từ thư mục repo:

```sh
node test/differential/run.js
```

Windows nếu lệnh Python là `python`:
```powershell
$env:PYTHON="python"
node test/differential/run.js
```
Có thể đặt CC, CXX, PYTHON thành đường dẫn executable. Không thêm cờ vào tên executable.

## Cách hoạt động
- Mỗi ca trong `test/differential/cases.json` chạy bằng công cụ native làm chuẩn
  (C17, C++20, Python 3), sau đó chạy engine JavaScript hiện có của repo.
- So sánh stdout (chuẩn hóa CRLF), mã trạng thái và lỗi; báo cáo tại
  `test/differential/report.json`. Exit code 1 nếu có khác biệt.
- C và C++ hiện dùng cùng `cppJs.js`; đây không phải GCC/G++ chạy trong trình duyệt.
- Mỗi ca chạy trong tiến trình riêng, có timeout 10 giây. Chỉ dùng ca kiểm thử
  tin cậy đi kèm; không dùng runner native này để chạy code người dùng không tin cậy.
- Python `runLocal` tắt echo stdin để so sánh stdout với CPython. Giao diện
  tương tác vẫn giữ echo mặc định.
- Các ca có hành vi không xác định, phụ thuộc nền tảng hoặc thứ tự ngẫu nhiên
  không thích hợp để so sánh stdout trực tiếp.

## Mở rộng
Thêm đối tượng `{ "lang": "c|cpp|python", "name": "...", "src": "...", "stdin": "" }`
vào cases.json. Các ca DIFF là tính năng chưa tương thích hoặc lỗi engine, không
phải kết quả đạt. Chưa có bảo đảm tương thích 100% tiêu chuẩn ngôn ngữ.
C++ modules, ABI, native threads, thư viện hệ điều hành, toàn bộ thư viện chuẩn,
C23/C++26 và Python async/match/bytes cần triển khai và kiểm thử riêng.
Bộ này không thay thế bộ kiểm thử GCC/CPython hoặc kiểm thử trình duyệt.
