# R: đệ quy, browser()/debug(), list lồng sâu (2026-12-23, đợt 7)
## Đã làm
- Bật JIT (webR tắt sẵn) + expressions = 5000: tong(2000) chạy được; đệ quy vô hạn kiểu thường vẫn báo lỗi R. Qua lapply/sapply/do.call khoảng 158 tầng (trước ~105).
- browser(), debug(), debugonce(), undebug(): R dừng, gõ lệnh ở ô Console (n, c, Q, where, help, biểu thức). Nút Dừng khi đang tạm dừng = Q.
  Cơ chế: Module.webr.channel + Module.webr.readConsole trong worker (hàm NỘI BỘ của webR 0.6.1: đổi phiên bản webR phải thử lại).
- Auto-print / print() list lồng > 100 tầng: chỉ hiện 3 tầng đầu.
## Hạn chế
- Cần trang cô lập origin (Chrome/Edge/Firefox máy tính); Safari/iPhone chỉ hiện thông báo rồi chạy tiếp.
- Kết quả in ra và đồ thị trước điểm dừng chỉ hiện sau khi chạy xong.
- n đi từng câu ở thân hàm, không đi vào trong vòng lặp/if.
## File đụng tới
public/js/rPrelude.R, public/js/rStudio.js, views/code/rstudio.pug, docs/fix-log/(file này)
## Đã thử
Trang rstudio thật trên Chromium (máy chủ giả) và webR trên Node.
