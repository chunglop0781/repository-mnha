# Java package 100 file + CPython nhanh và nhẹ hơn + giữ Python trong máy
- link.js: chỉ mục thư mục/tên lớp, cache kết quả phân tích; index.js: cache lần dịch gần nhất; c1.js, g*.js: bỏ stack của lỗi dò cú pháp, bỏ regex cho từng cặp lớp (compiler.js build lại).
- code.controller.js: xem trên mạng 40 → 200 file, 8 → 32 package, 1 → 2 MB; tải 16 file một lượt.
- mnha-worker.mjs: giải phóng buffer ảnh, nạp sẵn thư viện vào ảnh, gieo lại random.
- public/sw.js (mới) + brython.js đăng ký: cache-first cho vendor/brython|pyodide. Đổi vendor → `node test/sw-cache.js` để lấy VERSION.
- Test mới: test/java-100-files.js, test/sw-cache.js; mẫu examples/java-100-files (100 file).
- Chưa test: Safari, iPhone/iPad, Vercel thật, Firefox (đợt này), GitHub thật với 100 file.
