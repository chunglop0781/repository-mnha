# Python: chạy bằng Brython 3.15.1 (trình soạn thảo code + Cisco MCU/SBC)

- Trình soạn thảo: mọi chương trình Python chạy bằng Brython (đủ cú pháp + thư viện chuẩn: datetime, csv, statistics, dataclasses, enum, re...). Riêng `import asyncio` vẫn dùng compiler cũ. Có input(), Stop, giới hạn 60 giây, số giây chạy, lịch sử.
- Thêm tệp ảo (open/os/pathlib, chỉ tồn tại trong một lần chạy), time.sleep, itertools.pairwise, sửa csv.DictWriter.
- Cisco: thay Skulpt bằng Brython. Hàm có sleep/delay/while tự chuyển thành async. Thêm millis, micros, sleep_ms, sleep_us, delayMicroseconds, detachInterrupt, remove_event_detect.
- Đã xoá `public/vendor/skulpt/` (chép đè thủ công thì xoá thư mục này).

Giới hạn: không có numpy/pandas/matplotlib/sqlite3/tkinter/turtle; `except*` của Brython trả cả nhóm lỗi; Cisco: sleep trong `__init__`, lambda, decorator, generator không chờ.

File: `public/js/compiler/python/brython.js` (mới), `public/vendor/brython/*` (mới), `public/js/sourceJs.js`, `public/js/cisco/iot.js`, `public/js/cisco/iotPy.js`, `views/code/editor.pug`, `views/code/cisco.pug`.

Kiểm tra: Chromium với trang thử (32 đoạn mã so với CPython: 31 đạt; GPIO, ngắt, TCP, HTTP, email, lỗi có số dòng), test Python/Cisco sẵn có. Chưa thử trên web thật.
