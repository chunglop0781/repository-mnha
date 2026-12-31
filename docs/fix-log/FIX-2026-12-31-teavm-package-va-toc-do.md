# TeaVM: lỗi với package + giảm thời gian chờ

- Lỗi `class X is public, should be declared in a file named X.java`: TeaVM không nhận đường dẫn có thư mục → gửi chỉ tên file (trùng tên khác package vẫn được), đổi lại đường dẫn đầy đủ trong thông báo lỗi.
- Chỉ dịch file đang chạy + file nó dùng tới (`JavaLink.deps`), lỗi ở bài khác không chặn.
- Worker: làm nóng trình biên dịch sau khi nạp; code không đổi thì dùng lại .wasm; bỏ tải deobfuscator (file không có); nạp lại ngay sau Dừng/quá giờ. `worker.js?v=2` để tránh cache cũ.
- Đo trong Node 22 (worker thật): lần đầu 3–6 s, sửa code ~2–3 s, chạy lại không đổi < 0,1 s. Phần sinh wasm của TeaVM là chỗ chậm (đã ở mức SIMPLE thấp nhất). Chưa thử trên trình duyệt thật.

File: `public/js/compiler/latest/index.js`, `public/js/compiler/java/link.js`, `public/vendor/teavm-java/worker.js`, `scripts/vendor-teavm-java.js`, `test/latest-compilers.js`.
