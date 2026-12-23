# Thêm môi trường R (giao diện kiểu RStudio)
- R thật qua webR 0.6.1 (R 4.6, WebAssembly, tải từ webr.r-wasm.org) — không tự viết trình dịch R bằng JS.
- File mới: views/code/rstudio.pug, public/js/rStudio.js, public/js/rPrelude.R, public/css/rstudio.css.
- Sửa: config/codeConfig.js (LANGS.r), controllers/code.controller.js (trang R, lưu lịch sử 'r').
- Bổ sung: ô dữ liệu cho readline(); tự nạp .r/.csv/.txt cùng thư mục (≤ 2MB); nút "Lưu lên GitHub" cho file R ghi ra; đồ thị (JPEG nhỏ) lưu vào lịch sử (đụng public/js/codeHistory.js).
- Đã thử trên Chromium headless (webR lấy từ npm, máy chủ giả): Source, đồ thị, lm, readline, read.csv/write.csv, Environment, View, ?help, Dừng.
- Đợt 2: SỬA lỗi mọi lệnh đều hỏng khi ô readline() để trống; thêm thông báo rõ khi không cài được gói.
- Đã thử thêm: edit/save/client-result của controller (kho lưu giả), trang lịch sử có ảnh, màn hình 390px, khung Viewer vẽ plotly (dữ liệu giả).
- CHƯA thử: cài gói thật (psych, ggplot2...), ggplotly thật, lưu thật lên GitHub, Safari/WebKit, điện thoại thật.
