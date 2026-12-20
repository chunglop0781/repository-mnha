# Bổ sung pattern và designated initializer

- Python: pattern literal, wildcard, capture, sequence lồng nhau và một starred capture; guard và OR. Chưa hỗ trợ mapping/class pattern, `as`, kiểm tra cú pháp pattern đầy đủ, hay async/await.
- C: designated initializer dạng `.field = value` cho struct cấp ngoài, có giá trị mặc định cho trường bỏ qua. Chưa hỗ trợ đầy đủ designator mảng, đường dẫn lồng nhau hoặc kiểm tra ràng buộc C.
- Không phải trình biên dịch GCC/CPython; không bảo đảm tương thích đầy đủ. C++ templates, STL, threading và function pointers vẫn cần triển khai tiếp.

Chạy test chọn lọc (Linux):
```
DIFF_FILTER=match- node test/differential/run.js
DIFF_FILTER=designated-struct node test/differential/run.js
```
