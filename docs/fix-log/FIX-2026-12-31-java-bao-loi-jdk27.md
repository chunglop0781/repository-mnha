# Java báo lỗi khi đang gõ + JDK 27; bỏ Clang

- Dấu đỏ ở lề + gạch lượn sóng khi code Java sai (`public/js/javaLint.js`).
- Nút "Trình dịch" (chỉ Java): JS mặc định → JDK 25 → JDK 27. JDK 27 cần `node scripts/vendor-jdk27.js`; trang bật COOP/COEP qua cookie `mnha_jdk27`.
- Bỏ Clang 22 cho C++ (nặng). Giữ giới hạn 60 giây của cppJs.

File: `public/js/javaLint.js`, `public/vendor/jdk27/mnha-worker.js`, `scripts/vendor-jdk27.js` (mới); `public/js/compiler/latest/index.js`, `public/js/codeEditor.js`, `views/code/editor.pug`, `controllers/code.controller.js`, `vercel.json`, `test/latest-compilers.js`, `docs/THEM-NGON-NGU.md`, `CLAUDE.md`.

Kiểm tra: `node test/latest-compilers.js`; dấu đỏ trong Chromium; JDK 27 chỉ thử phần nối bằng JVM giả + Launcher trên JDK 21 (chưa chạy JDK 27 thật).
