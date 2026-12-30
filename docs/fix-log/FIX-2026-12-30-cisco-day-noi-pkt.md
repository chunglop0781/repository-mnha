# Cisco: dây nối khi mở file .pkt trong trình mô phỏng

- File PT 7.0 trở về trước ghi đầu dây bằng số thứ tự thiết bị → trước đây mất toàn bộ dây. `PKA.normalizeRefs` xử lý cho nhập, xem, xuất (xuất giữ định dạng cũ).
- Thiết bị IoT (MCUComponent) và cổng `Port 0` trước bị bỏ qua kèm dây → nay dựng bằng `Thing`, nhãn giữ tên loại trong file.
- Đèn dây: ▲ xanh / ▼ đỏ đứng thẳng, vẽ trên mọi dây; dây console cong hơn.
- `.net` đã dựng bằng bản cũ: hiện nút "Nạp lại từ file" (không tự ghi đè).
- Kiểm tra: 17 file .pkt công khai trên GitHub (PT 6.0–9.0) + test.pkt, so từng đầu dây; xuất lại 5 file; `test/cisco-*.js`. Chưa mở file xuất bằng Packet Tracer thật.

File: `public/js/cisco/{pka,pkaView,ptActivity,ptExport,ui,engine}.js`, `public/css/pka.css`, `views/code/{cisco,files}.pug`.
