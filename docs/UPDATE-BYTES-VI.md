# Bổ sung Python bytes (subset)

Hỗ trợ literal bytes ASCII và escape thông dụng, bytes(), bytes.fromhex(), len, index, slice, equality, bool, iteration, repr, hex, decode (UTF-8/ASCII/Latin-1 cơ bản), cộng và tìm kiếm cơ bản. Đây không phải CPython đầy đủ; xử lý codec, lỗi, định dạng, hashing, mọi trường hợp biên và các phương thức bytes còn thiếu. C/C++ vẫn dùng engine JS hiện có, chưa hoàn chỉnh theo chuẩn. Không tuyên bố tương đương GCC/CPython.

Chạy `DIFF_FILTER=python/bytes node test/differential/run.js` trên Linux; PowerShell đặt `$env:DIFF_FILTER='python/bytes'` trước khi chạy. Cần Python 3 và Node. Chạy toàn bộ bằng `npm run test:c-cpp-python-diff` (cần gcc, g++). Báo cáo lọc ghi riêng. Các bài test cũ vẫn giữ nguyên.
