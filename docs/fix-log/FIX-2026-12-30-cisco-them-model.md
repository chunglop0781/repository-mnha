# Thêm model và hình thiết bị thật (2026-12-30)
- Thêm hình cho model đã có: PT8200 (C8200-1N-4T), 5505, WLC-3504.
- Thêm 9 model mới: C8300-1N1S-4T2X, C8500-12X, NCS-5501 (router); N9K-C93180YC-FX, N7K-C7010, C6506-E, C9300-24P, C9200-24P (switch L3); DS-C9148S (switch).
- Sửa: public/js/cisco/engine.js, ui.js, physical.js; thêm public/img/cisco/hw/*.svg (chỉ đổi định dạng và cắt khung).
- Giới hạn: model mới dùng lệnh kiểu IOS và cổng GigabitEthernet đơn giản hoá; KHÔNG mô phỏng NX-OS, IOS XR, Fibre Channel. Sơ đồ cổng bấm được không giống phần cứng thật. Các model này không phải model của Packet Tracer nên đừng trông đợi xuất .pkt được.
- Chưa có: UCS (file unified-computing-system-hyperflex-systems_1.zip bị hỏng/tải thiếu).
- Đã thử: node --check, test/cisco-*.js, nối PC vào từng model mới, mở khung Physical trên Chromium. Chưa thử trên bản deploy.
