# Java stack trace — tiếp tục (chưa hoàn tất)
- Thêm frame cho method Java do compiler sinh; cập nhật dòng ở đầu câu lệnh trong block, lưu snapshot khi tạo Throwable, in cause và phần frame chung.
- Sửa `parts/g5.js`, `g6.js`, `rt1.js`, `rt3.js`; build lại compiler/runtime. Thêm `test/compiler/java-stack/stackdiff.js`.
- So sánh 3 ca đơn giản với JDK 21 cục bộ: 3/3; Java 54, extra 18, concurrent 12, diff 16, full-regression và engines-js đạt.
- Chưa xác minh đầy đủ lambda, constructor/initializer, native/JDK frames, dòng biểu thức, tên file/package, suppressed exceptions và stack khi rethrow. Không coi là tương đương HotSpot.
