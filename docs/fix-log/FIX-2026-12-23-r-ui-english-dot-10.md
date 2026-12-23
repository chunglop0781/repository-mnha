# R: chữ bị mất khi bôi đen ở chế độ tối, giao diện tiếng Anh giống RStudio (2026-12-23, đợt 10)
## Đã làm
- Vùng chọn trong trình soạn đọc được ở cả hai theme; màu lấy theo TextMate (sáng) và Tomorrow Night (tối) của RStudio.
- Toàn bộ chữ của trang R (nút, thông báo, lời nhắc trong rPrelude.R) chuyển sang tiếng Anh; in banner khởi động như R thật.
- Bấm Stop không còn in lỗi "non-local transfer".
- Dòng thời gian chạy đổi thành "Completed in 1.23 s" (vẫn hiện số giây theo quy tắc CODE.md).
## File đụng tới
views/code/rstudio.pug, public/js/rStudio.js, public/js/rPrelude.R, public/css/rstudio.css, docs/fix-log/(file này)
## Đã thử
WebKitGTK, máy chủ giả: chạy lệnh, lỗi, help, Stop vòng lặp vô hạn, ảnh chụp chế độ tối.
## Chưa thử
Chromium/Windows thật, chế độ sáng.
