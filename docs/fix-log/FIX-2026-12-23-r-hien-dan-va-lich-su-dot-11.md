# R: hiện kết quả dần khi chạy, xem lại lịch sử dạng bốn khung (2026-12-23, đợt 11)
## Đã làm
- Chạy cả file: Console và hình hiện dần theo từng lệnh (trước đó đợi chạy hết mới hiện).
- Lịch sử: lần chạy R mới lưu thêm Environment và tối đa 30 hình (vẫn giới hạn 1,5 MB), xem lại theo bốn khung Code / Environment / Console / Plots. Bản ghi cũ giữ cách xem cũ.
- Nút "Xem lịch sử" nổi bật; tab History đổi thành "Lịch sử".
## File đụng tới
public/js/rPrelude.R, public/js/rStudio.js, public/js/codeHistory.js, public/css/rstudio.css, views/code/rstudio.pug, views/code/history.pug, controllers/code.controller.js, docs/fix-log/(file này)
## Đã thử
WebKitGTK, máy chủ giả: chạy file 34 lệnh có 22 hình (không in trùng), xem bản ghi mới và cũ.
## Chưa thử
Chrome/Windows, lưu thật lên GitHub.
