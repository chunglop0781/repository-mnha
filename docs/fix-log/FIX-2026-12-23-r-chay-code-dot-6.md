# R: sửa thêm phần chạy code (2026-12-23, đợt 6)
## Đã sửa
- Đệ quy tràn ngăn xếp trình duyệt ("Maximum call stack size exceeded") làm R hỏng tới khi tải lại trang: nay tự khởi động lại R, giữ code và file trong thư mục làm việc (biến mất).
- options(expressions): 400 → 600 (g(150) chạy được; trước lỗi từ khoảng 118 tầng). Kèm gợi ý khi "nested too deeply".
- In hàm trên dòng có tiếng Việt bị lẫn chữ phía sau (webR sai byte srcref): tính lại từ số cột.
- Đang sink() thì dòng lệnh in lại không còn chui vào file; nhắc khi quên sink().
- options(warn = 2 / 1 / -1) đúng như R; mặc định 0; cảnh báo có "In f(1) :"; warnings() chạy được.
- traceback() chạy được.
- scan(file("stdin")) đọc từ ô dữ liệu.
- Vòng lặp readline() khi hết dữ liệu không còn treo trang (dừng sau 100 lần).
- message("Error ...") không còn bị tính là lỗi trong lịch sử.
- cat("\014"), system("cls"), shell("cls") xoá Console; windows(), x11(), shell.exec() không còn báo lỗi khó hiểu.
## File đụng tới
public/js/rPrelude.R, public/js/rStudio.js, docs/fix-log/(file này)
## Đã thử
webR 0.6.1 trên Node; trang rstudio thật (webR từ npm, máy chủ giả) trên Chromium; R 4.3 cho prelude.
## Chưa thử
WebKit/Safari đợt này, cài gói thật trong webR, lưu thật lên GitHub.
## Còn hạn chế
- Đệ quy chỉ vài trăm tầng. In list lồng cực sâu (hàng nghìn tầng) có thể làm sập tab.
- browser()/debug() không dừng lại để gõ lệnh.
