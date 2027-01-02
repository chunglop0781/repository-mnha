# Bỏ JDK 25 + TeaVM; lịch sử hiện trình dịch (Java, Python)
- Java chỉ còn `JS mặc định` và `OpenJDK 27`. Ai đang chọn JDK 25 / TeaVM sẽ về `JS mặc định`.
- Cookie `mnha_teavm` đổi thành `mnha_jdk`.
- Lịch sử lưu thêm `compiler` (Java, Python). Lần chạy cũ: "không rõ (lần chạy cũ)".
- Xoá: `public/vendor/jdk25/`, `public/vendor/teavm-java/`, `scripts/vendor-teavm-java.js`.
- Chép đè lên thư mục cũ: chạy `node scripts/xoa-jdk-cu.js` (`--thu` để xem trước).
- Sửa: `public/js/compiler/latest/index.js`, `public/vendor/jvm/mnha-worker.js`, `public/js/codeEditor.js`, `public/js/codeHistory.js`, `public/js/compiler/java/link.js`, `controllers/code.controller.js`, `views/code/editor.pug`, `vercel.json`, `test/latest-compilers.js`.
- Không đổi: `runner/Dockerfile` (openjdk-21, máy chủ runner riêng).
- Chưa chạy thử OpenJDK 27 trong trình duyệt và trên web thật.
