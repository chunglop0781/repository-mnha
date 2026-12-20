# Mở rộng C++ / Python → JavaScript

Đây là bản mở rộng subset, không phải compiler GCC/CPython đầy đủ.

## Thay đổi
- C++: parser nhận lời gọi make_unique<T>, make_shared<T> (trường hợp đơn giản); runtime hỗ trợ dereference con trỏ tạo bởi các hàm này với giá trị số, và optional<T> với has_value, value, value_or, reset, emplace.
- Python: module re dùng JavaScript RegExp cho findall, sub, split, escape và một số cờ; không tương đương hoàn toàn CPython re (Unicode, cú pháp regex và xử lý match rỗng có thể khác).
- Sửa kỳ vọng test input để khớp hành vi không echo của runLocal.
- DIFF_FILTER cho phép chạy một nhóm ca đối chiếu; báo cáo lọc ghi riêng để không ghi đè báo cáo toàn bộ.

## Chạy
```
npm run test:c-cpp-python-diff
# Linux/macOS
DIFF_FILTER=cpp/optional npm run test:c-cpp-python-diff
# PowerShell
$env:DIFF_FILTER='cpp/optional'; npm run test:c-cpp-python-diff; Remove-Item Env:DIFF_FILTER
```

Cần gcc, g++, Python 3 và Node.js. Test chỉ chạy fixture tin cậy đi kèm.

## Giới hạn
Chưa có C/C++ compiler đầy đủ hay CPython: C designated initializer, function pointer, Python match/case, bytes, async/await vẫn cần triển khai. Smart pointer chưa mô phỏng đầy đủ ownership, lifetime, deleter, move và mọi overload; optional chưa hỗ trợ đầy đủ toán tử, nullopt và mọi kiểu. Không dùng kết quả này làm chứng nhận tương thích GCC/CPython. Không có kiểm thử toàn bộ sau thay đổi; chỉ các ca được chạy riêng mới có kết quả xác nhận.

## Bổ sung pattern matching Python
- Mapping pattern với khóa literal, pattern lồng nhau và `**rest`.
- Class pattern theo tên lớp, thuộc tính keyword và positional qua `__match_args__`.
- Chưa hỗ trợ đầy đủ dotted names, value patterns, builtin class positional patterns và mọi quy tắc kiểm tra cú pháp CPython.
- Chạy `DIFF_FILTER=python/match node test/differential/run.js`: 8/8 PASS trong môi trường kiểm thử này.
- `async/await`, con trỏ hàm C và STL/template/đa luồng C++ đầy đủ vẫn chưa triển khai. Thread hiện mô phỏng tuần tự, không phải song song thật.
