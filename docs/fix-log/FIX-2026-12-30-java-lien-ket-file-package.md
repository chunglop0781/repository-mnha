# Java: liên kết nhiều file .java / package
Lỗi: `chưa hỗ trợ lớp "SinhVien" trong new` vì chỉ dịch đúng file đang mở.
- Lấy mọi .java dưới Source Root trước khi chạy (không tính vào thời gian chạy), tối đa 200 file / 2MB.
- Cùng thư mục trước, rồi import / tên đầy đủ. Lỗi báo theo file + dòng gốc, dạng javac.
- File cùng thư mục không được gọi tới mà lỗi: in lỗi file, vẫn chạy.
- File: public/js/compiler/java/link.js (mới), index.js, public/js/codeEditor.js, controllers/code.controller.js, views/code/editor.pug, test/java-link.js (mới).
- Giới hạn: chưa áp dụng cho code xem trên mạng; 2 lớp trùng tên ở 2 package chưa hỗ trợ; chưa kiểm tra quyền truy cập thành viên giữa các package; trình dịch không bắt lỗi sai kiểu (int x = "a") (có từ trước).

## Bổ sung sau khi rà lại
- Sửa: `import static` từ lớp của người dùng báo "không tìm thấy phương thức".
- Sửa: `f(Ten)` bị nhận nhầm là ép kiểu nên kéo theo file `Ten.java` không liên quan.
- File: public/js/compiler/java/link.js, test/java-link.js (thêm 3 test).

## Sửa tiếp: nút Chạy vẫn báo `chưa hỗ trợ lớp`
- Nguyên nhân: `SourceJs.run` dịch lại riêng file đang mở, không kèm các file đã liên kết.
- Sửa: truyền bản đã dịch (`compiled`) từ `codeEditor.js` sang `SourceJs.run`.
- File: public/js/sourceJs.js, public/js/codeEditor.js, test/java-link-run.js (mới).
