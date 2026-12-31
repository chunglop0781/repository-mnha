# Python: tải theo nhu cầu, khởi động nhanh
- Lỗi cũ: chạy bằng Express (local/Render), Brython hỏng hẳn (sandbox bị CORP chặn). Trên header kiểu Vercel: mỗi lần mở trang tải lại ~6 MB. Cisco Python cùng lỗi.
- Brython: trang tải file rồi đưa vào sandbox; thư viện tách từng module (`public/vendor/brython/lib`, tạo bằng `python3 scripts/split-brython.py`; chạy lại khi nâng Brython hoặc sửa PY/MAIN); thiếu module thì tự tải thêm và chạy lại; giữ sẵn 1 Worker đã khởi động.
- CPython: chụp ảnh bộ nhớ vào Cache Storage sau lần chạy đầu (~31 MB trên đĩa); đổi trình chạy thì bỏ trình kia khỏi RAM.
- Express: nén brotli/gzip cho vendor Python (`utils/vendorCompress.js`); `vercel.json` cache brython.
- Sửa: tệp ảo ghi chưa close giờ đọc lại được.
- File: brython.js, latest/index.js, cisco/iot.js, cisco/iotPy.js, pyodide/mnha-worker.mjs, brython/lib/*, scripts/split-brython.py, utils/vendorCompress.js, server.js, vercel.json, views/code/cisco.pug.
- Test: Chromium + Firefox 162 (trang editor.pug thật, giả đăng nhập/lưu) đạt. Chưa: Safari, iPhone/iPad, Vercel thật.
- Đánh đổi: CPython tốn thêm RAM (đo ~+80 MB sau khi chạy, Chromium); một số import lần đầu chậm hơn (statistics ~0,6 s so với 0,13 s).
