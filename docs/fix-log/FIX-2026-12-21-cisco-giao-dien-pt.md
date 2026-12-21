# Cisco: giao diện kiểu Packet Tracer + sửa lỗi
- Giao diện toàn màn hình: thanh tiêu đề, menu, 2 hàng công cụ, Logical/Physical, Realtime/Simulation, dock 2 tầng kéo-thả, bảng PDU, cửa sổ thiết bị nổi.
- Sửa: cáp console dùng cổng riêng RS 232/Console (không chiếm cổng dữ liệu) + app Terminal; cổng Gigabit router Auto-MDIX.
- Mới: cửa sổ Environments (bấm đồng hồ góc phải, hoặc View > Environments); giá trị tĩnh, sửa được, lưu trong .net.
- File: views/code/cisco.pug, public/css/cisco.css, public/js/cisco/{engine,ui,tools,chrome(mới)}.js, public/img/cisco/{tv,printer,phone,tablet,voip,switch-l3}.svg, test/cisco-sim.js
- Đã thử: node --check, test cisco-sim + cisco-l3-switch, Chromium (render không có layout chung). Chưa thử: lưu thật lên GitHub, Safari/iOS.

## Cluster, Move Object, Edit PDU
- New Cluster / Move Object / Back hoạt động (public/js/cisco/cluster.js, lưu trong annots của .net). Xoá cụm = giải tán, giữ thiết bị. Ghi chú/hình vẽ chỉ hiện ở Root.
- (edit) trong bảng PDU: đổi nguồn, đích, TTL rồi gửi lại. Sửa lỗi: Fire trên Complex PDU báo thiết bị đã bị xoá.
- File: cluster.js (mới), ui.js, tools.js, chrome.js, cisco.pug, cisco.css. Đã thử Chromium + test cisco-sim/l3-switch.

## Note kiểu Packet Tracer
- Note là chữ trên sơ đồ (bỏ khung vàng): kéo để di chuyển, bấm để sửa, để trống tự xoá, Delete để xoá. Sửa lỗi con trỏ kẹt trong note khi bấm ra ngoài.
- File: public/js/cisco/tools.js, public/css/cisco.css

## CLI: lệnh configure
- `config` / `configure` hỏi nguồn cấu hình như IOS (Enter = terminal). Cửa sổ CLI không còn cuộn cả khung.
- File: public/js/cisco/{cli,ui}.js, public/css/cisco.css, test/cisco-sim.js

## Thêm lệnh CLI
- show version/clock/history/interfaces [status|trunk]/cdp neighbors/ip protocols/access-lists/ip dhcp binding|pool/controllers/flash/hosts/users/vlan; lọc "| include|exclude|begin|section"; copy start run, erase startup-config, clear ...; enable password, username, ip host, speed/duplex/bandwidth, nhiều lệnh "no".
- Không phải toàn bộ IOS. File: public/js/cisco/{cli,engine}.js, test/cisco-sim.js
