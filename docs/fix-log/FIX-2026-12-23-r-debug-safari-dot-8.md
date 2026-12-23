# R: gỡ lỗi trên Safari, in ngay khi dừng, lệnh n, đệ quy (2026-12-23, đợt 8)
## Đã làm
- Trang R luôn gửi COOP/COEP (Safari/iOS dùng require-corp). webR không tải được thì tự tải lại với `?coep=off`.
- Chỉ bật browser()/debug() khi trang cô lập VÀ có SharedArrayBuffer (WebKitGTK cô lập nhưng không có).
- Đang dừng: hiện ngay phần đã in và đồ thị đã vẽ.
- Lệnh n đi vào trong for / while / repeat / if.
- lapply, sapply, vapply, Map (1 dãy), do.call (≤ 4 đối số không tên): với hàm người dùng viết thì gọi bằng R thuần (thử được 800–900 tầng).
- R khởi động lại: khôi phục biến (≤ 30 MB), thư viện và file (bản sao ≤ 5 MB).
- WebKit: lỗi "Out of bounds / call_indirect" cũng làm R khởi động lại. R treo: bấm Dừng, sau 5 giây hỏi khởi động lại.
## File đụng tới
public/js/rPrelude.R, public/js/rStudio.js, controllers/code.controller.js, docs/fix-log/(file này)
## Đã thử (webR 0.6.1 cài cùng máy chủ, máy chủ giả)
- Chromium: in/vẽ khi dừng, n trong vòng lặp/if, debug(), khôi phục biến, đệ quy 800 tầng, Dừng vòng lặp vô hạn.
- WebKitGTK bật SharedArrayBuffer: tạm dừng, in/vẽ khi dừng, tràn ngăn xếp, treo rồi Dừng, khôi phục biến và file.
- Test trong test/ (trừ *browser*): 8 file lỗi giống hệt bản trước khi sửa (cloudflare-usage, cloudflare, files-client, html-media, html-upload-client, native-runtime, ts-mux, word).
## Chưa thử
Safari Mac/iPhone thật; tải webR từ webr.r-wasm.org dưới require-corp; cài gói thật; lưu thật lên GitHub.
## Còn hạn chế
- WebKit có lúc treo (không báo lỗi) khi tràn ngăn xếp: phải bấm Dừng. Chưa rõ nguyên nhân.
- Đệ quy 1500 tầng qua lapply/sapply báo "nested too deeply".
- do.call có tên đối số hoặc hơn 4 đối số, Map nhiều dãy: vẫn như cũ (ít tầng).
