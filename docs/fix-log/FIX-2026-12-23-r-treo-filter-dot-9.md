# R: Filter đệ quy bị treo, R hỏng không tự khởi động lại (2026-12-23, đợt 9)
## Đã làm
- `Filter` với hàm người dùng viết: gọi bằng R thuần (rPrelude.R). Trước: `h(600)` chạy quá 40 s không trả về; sau: `h(600)` xong, `h(900)` báo "nested too deeply".
- rStudio.js: lỗi lọt ra ngoài `.mnha$run` mà thông báo trống, hoặc R không qua được phép thử ngắn, thì khởi động lại R.
## File đụng tới
public/js/rPrelude.R, public/js/rStudio.js, docs/fix-log/(file này)
## Đã thử (WebKitGTK bật SharedArrayBuffer, webR 0.6.1, máy chủ giả)
Filter đệ quy và Filter thường; stop, warning, plot, sapply; Dừng vòng lặp vô hạn; Dừng một lần treo cố ý (khởi động lại, khôi phục biến); Map đệ quy quá sâu 4 lần liên tiếp (khởi động lại, khôi phục biến).
## Chưa thử
Safari Mac/iPhone thật, Chromium.
## Còn hạn chế
- Chưa rõ vì sao lỗi tràn ngăn xếp trong hàm C làm worker tính mãi. Gọi thẳng `base::Filter` vẫn treo được: bấm Dừng, chờ 5 s.
- mapply, Map nhiều dãy, tapply, do.call có tên đối số đệ quy sâu: vẫn làm R khởi động lại.
