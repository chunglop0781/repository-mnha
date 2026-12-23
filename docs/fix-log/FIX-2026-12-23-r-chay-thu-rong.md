# R Studio: chạy thử rộng và sửa lỗi (2026-12-23)
## Đã sửa
- Console đơ khi in nhiều dòng (20.000 dòng > 120 s → 0,9 s): gộp khối, hiện tối đa 200.000 ký tự cuối mỗi khối.
- Lịch sử: chỉ gửi 600.000 ký tự cuối của console (tránh vượt giới hạn request).
- In lại lệnh bị lẫn khi dòng có tiếng Việt và nhiều câu (cắt theo cột, không dùng as.character(srcref)).
- "Error in eval(ex[[i]], globalenv())" → "Error:".
- ?stats::sd, help(package=), ??x không còn báo lỗi nội bộ.
- scan(), readLines() đọc từ ô dữ liệu.
- q()/quit() chỉ báo, không tắt R.
- Dò gói cần cài bằng cây cú pháp R (.mnha$pkgs): hết nhầm "std::" trong chuỗi, hết sót khi có "#" trong chuỗi.
## File đụng tới
public/js/rPrelude.R, public/js/rStudio.js, docs/fix-log/(file này)
## Đã thử
- webR 0.6.1 (npm) trên Node và Chromium: trang thật, đồ thị, Viewer, Help, Dừng, readline/scan, 390px.
- R 4.3 của Ubuntu + prelude: psych, ggplot2 3.4.4, dplyr, plotly 4.10.4, ggplotly.
## Chưa thử
Cài gói từ repo.r-wasm.org trong webR (bản gói mới hơn bản đã thử), lưu thật lên GitHub, Safari/điện thoại thật.
## Đợt 2
- ?filter sau library(plotly): bỏ qua trang "reexports", báo các gói khác có cùng tên.
- ??từ_khoá đã chạy; help(package=) hiện mục lục gói; trợ giúp nhanh hơn (dùng chỉ mục của R).
- View() với list / hàm / mô hình hiện cấu trúc (tab Help) thay vì báo lỗi.
- setwd("D:/...") được bỏ qua kèm thông báo; file.choose() tự dùng file dữ liệu duy nhất; menu() đọc từ ô dữ liệu.
## Đợt 3
- library()/require() của shim webR hỏng với character.only=TRUE và help= → thay bằng bản trong rPrelude.R; webr::shim_install() chuyển vào prelude (chạy trước khi gắn mnha:tools), bỏ dòng gọi ở rStudio.js.
- library(help=x), library() hiện ở tab Help. Lỗi từ hàm base:: chỉ ghi "Error:".
- Đã thử trên WebKit (WebKitGTK 2.52, không cô lập origin): Source, đồ thị, csv, scan, View, ?help, 20.000 dòng, Dừng (tải lại trang), cửa sổ hẹp 447px. Đây không phải Safari thật.
## Đợt 4
- abline()/lines()/points()/text()/legend()/par(mfrow) chạy ở lần sau không còn báo "plot.new has not been called yet": dựng lại hình đang vẽ (recordPlot/replayPlot); vẽ thêm thì thay ảnh hiện tại.
- Tab Files ẩn thư mục con (bấm vào từng gây lỗi ngầm ErrnoError).
## Đợt 5
- Người dùng đặt tên trùng (parse <- function, eval, cat, paste...) làm hỏng cả console: prelude nay chạy trong môi trường riêng trên base; JS chỉ gọi hàm .mnha$..., không viết mã R trần.
- Ctrl+Enter ở giữa hàm / khối { } / pipe nhiều dòng chạy trọn câu lệnh cấp cao nhất (.mnha$block).
- mclapply chạy tuần tự (options(mc.cores = 1)) thay vì lỗi fork.
- Chạy lại toàn bộ bộ thử webR, Chromium, WebKit, R + gói thật: không còn ca hỏng ngoài các lỗi cố ý của ca thử.
## Còn lại
Cài gói thật trong webR, lưu thật lên GitHub, Safari trên Mac/iPhone.
