# Làm bài .pka trên web (2026-12-30)

- Nút "Làm bài" (danh sách file, bài mẫu, hộp "Xem"): tạo `<tên>-lam-bai.net` rồi mở trình mô phỏng; đã có thì mở tiếp, không ghi đè.
- Cửa sổ PT Activity: đề bài nhiều trang, đồng hồ (đếm ngược nếu file có giờ), Check Results, Completion %, Reset Activity.
- Chấm theo bảng COMPARISONS trong file (mục lá, checkType=2), sai loại thiết bị hoặc tên hiển thị thì mất điểm. Mục chưa hỗ trợ hiện dấu "?" và không tính vào %.
- Đề bài: hết lỗi ký tự `ü`, `·` (font Wingdings/Symbol), giữ danh sách, đậm, gạch chân.
- Trình mô phỏng thêm: ô Display Name (tab Config), IPv6 DNS Server, running-config in `switchport mode access` và `no auto-summary`.

File: public/js/cisco/{ptActivity.js (mới), ptGrade.js (mới), pka.js, pkaView.js, ui.js, cli.js, engine.js}, public/css/{pka.css (mới), cisco.css}, views/code/{cisco.pug, files.pug}, test/cisco-pka-grade.js (mới).

Đã thử: test/cisco-*.js đạt; Chromium với server giả (không MongoDB/GitHub): 6 bài mẫu + 5 file pktlib, nạp sơ đồ đáp án đạt 100% (riêng rich.pka 81% vì running-config của đáp án không chứa tên VLAN).
Chưa thử: file đề thật của chủ repo, bản deploy, đồng hồ đếm ngược với file có giới hạn giờ.
Lưu ý: chấm trên trình duyệt nên người rành F12 xem được đáp án.

## Sửa tiếp: thêm .pkt
- Nút "Làm bài" có cả ở file .pkt: mở sơ đồ trong trình mô phỏng (không có đề, không chấm). Cổng model web chưa có thì tự thêm để giữ dây.
- Chưa nhập: dịch vụ trên Server, Wi-Fi, ghi chú/hình vẽ. Script ?v=7.

## Sửa tiếp: xuất .pkt/.pka, router 829, loại dây
- Nút "Xuất .pkt / .pka" (thanh tiêu đề trình mô phỏng): tải về máy và lưu `<tên>-web.pkt|pka` vào cùng thư mục. File .pka giữ nguyên phần đề + đáp án.
- File mới: public/js/cisco/ptExport.js, public/vendor/pktlib/ (mẫu thiết bị của pktlib, MIT, commit afed87a). pka.js thêm encode/decodeRaw.
- Nhập file giữ đúng dây thẳng/chéo; 829 có Gi0-Gi5, Gi1-Gi4 là cổng LAN bật sẵn (chưa chuyển mạch L2 giữa các cổng này).
- Đã thử: xuất trong Chromium chạy không lỗi; test/cisco-*.js đạt.
- CHƯA kiểm tra nội dung file xuất, CHƯA mở bằng Packet Tracer thật (bước đối chiếu bằng thư viện pktlib bị bộ kiểm tra an toàn của công cụ AI chặn).
- Chưa xuất: địa chỉ IPv6 trên PC/Server, dây console/cáp khác, dịch vụ Server, ghi chú/hình vẽ. Script ?v=8.
