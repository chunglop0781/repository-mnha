# BẢN TẠM: JDK 25 tự host + giảm RAM (chưa xong)

## Đã đổi
- JDK 25: bỏ CheerpJ (CDN), dùng OpenJDK 25.0.5.1 WebAssembly tự host ở `public/vendor/jdk25/`
  (lấy từ github.com/wangyenshu/jabref-web, nhánh gh-pages, thư mục runtime/; GPLv2 + Classpath; bản build của cá nhân).
- Worker dùng chung cho JDK 25/27: `public/vendor/jvm/mnha-worker.js` (xoá `public/vendor/jdk27/mnha-worker.js`).
- Một JVM thường trú vừa biên dịch vừa chạy: `scripts/jvm/{MnhaServer,MnhaPatch,MnhaExit}.java`,
  build bằng `scripts/jvm/build.sh` (cần JDK 25) ra `public/vendor/jvm/server.jar`.
- System.exit / Dừng / quá giờ xử lý trong JVM, không khởi động lại. Trần bộ nhớ Wasm 1 GB.
- Sửa: `public/js/compiler/latest/index.js`, `vercel.json`, `views/code/editor.pug`.
- Bỏ phần ẩn / cảnh báo OpenJDK 27 trên Safari, iOS.

## Đã test (trang thử gọi index.js, không phải trang soạn code)
- Chromium, JDK 25: 18/18, RAM đỉnh 730 MB.
- WebKitGTK, JDK 25: một lượt đạt (~1,47 GB); 8 vòng: 135 đạt, 1 lỗi (~2,1 GB).
- Chromium, JDK 27: 14/14, TRƯỚC khi thêm phần Dừng/exit.

## Lỗi còn lại / chưa làm
- Thread không join: có lần mất output (nghi do đoạn chờ thread trong MnhaServer.run).
- Một lần treo khi biên dịch trên WebKit, chưa tái hiện được.
- JDK 27 sập ~3,6 GB trên WebKit trước khi sửa, CHƯA test lại. Vì đã bỏ ẩn trên iOS, chưa nên coi là chạy được ở đó.
- Chưa test: Safari/iPhone thật, Firefox, Vercel, TeaVM sau khi sửa.
- Chưa có script tải lại JDK 25 (đã có SHA256SUMS).
