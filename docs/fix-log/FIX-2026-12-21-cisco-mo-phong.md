# Mô phỏng mạng Cisco (bản tạm)
- Mới: public/js/cisco/{engine,cli,ui}.js, public/css/cisco.css, views/code/cisco.pug, test/cisco-sim.js
- Sửa: config/codeConfig.js (đuôi mặc định .net), controllers/code.controller.js (mở .net bằng trang mô phỏng; bỏ 1 dòng trùng), docs/CISCO-PACKET-TRACER.md
- Đã chạy: test/cisco-sim.js, test/fold-kit.js, bấm thử trang trên Chromium (lưu được giả lập, chưa thử GitHub thật).
- Còn thiếu: xem docs/CISCO-PACKET-TRACER.md (gồm lịch sử chạy có số giây theo CODE.md).

## Chọn nền sơ đồ
- public/js/cisco/ui.js: lưới 10/25/50/100 bằng CSS, ảnh từ máy (lưu localStorage). Không chép tài nguyên của Cisco.

## Biểu tượng và nền tự vẽ
- public/img/cisco/*.svg (vẽ mới, không dựa trên tài nguyên Cisco), sửa ui.js, cisco.css.

## Bài mẫu và xem gói tin
- Mới: public/js/cisco/samples.js; sửa ui.js, cisco.pug, test/cisco-sim.js. Không chép tài nguyên trong plugins.zip.

## Vẽ lại toàn bộ giao diện & icon theo phong cách Cisco Packet Tracer
- Vẽ mới 14 file SVG gốc (không chép tài nguyên bản quyền của Cisco): `router.svg`, `switch.svg`, `hub.svg`, `pc.svg`, `laptop.svg`, `server.svg`, 5 icon cáp nối (`cable-{auto,straight,cross,serial,console}.svg`), và 3 nền Physical (`bg-{intercity,city,building}.svg`).
- Nâng cấp `views/code/cisco.pug`, `public/css/cisco.css`, `public/js/cisco/ui.js`:
  - Thanh dock phía dưới chia nhóm Mạng / Thiết bị cuối / Cáp nối giống Packet Tracer.
  - Chuyển đổi Logical / Physical (Intercity / City / Building), zoom, tọa độ X/Y.
  - Dây nối đặc/đứt/tia chớp Serial đỏ/Console xanh dương, tam giác xanh/đỏ báo trạng thái cổng.
  - Hộp thoại thiết bị chia tab (`Physical` có faceplate + đèn LED cổng, `Config`, `CLI`, `Desktop`, `Services`).
  - Chế độ Realtime / Simulation với phong bì gói tin chạy trên dây và bảng danh sách PDU.
  - Âm thanh phản hồi tổng hợp qua Web Audio (có nút bật/tắt).
- Kiểm tra: `node --check ui.js`, `node test/cisco-sim.js` OK, 14/14 SVG hợp lệ.

## Sửa lỗi và chỉnh giống IOS / Packet Tracer
- Lỗi: `shutdown` không đánh dấu chưa lưu (regex `^sh`); `show startup-config` chỉ in hostname; tab Config nhận hostname sai cú pháp.
- Giống IOS: lỗi có dấu `^`, Incomplete/Ambiguous; định dạng ping, ipconfig, show ip int brief / ip route / vlan brief; LINEPROTO; prompt không có dấu cách; `?` hiện ngay; Ctrl+Z; Press RETURN; Esc/Delete; vài lệnh `no`.
- File: public/js/cisco/{cli,ui,samples}.js, test/cisco-sim.js.
- Đã chạy: node --check, node test/cisco-sim.js (OK). Chưa bấm thử trên trình duyệt.

## Thêm STP
- PVST hội tụ tức thì, đèn cam cổng bị chặn, show spanning-tree, spanning-tree vlan priority/root, bài mẫu 3 switch. Chưa mô phỏng thời gian listening/learning, chưa xét vòng qua hub.
- File: public/js/cisco/{engine,cli,ui,samples}.js, test/cisco-sim.js. node test/cisco-sim.js OK; chưa thử trên trình duyệt.

## Thêm NAT và Simulation từng bước
- NAT static + PAT overload (chỉ ICMP; chưa có NAT pool), show/clear ip nat translations.
- Simulation: Event List, Back / Capture-Forward / Auto, PDU Information theo Layer 1-3.
- File: public/js/cisco/{engine,cli,ui}.js, public/css/cisco.css, test/cisco-sim.js. node test/cisco-sim.js OK; chưa thử trên trình duyệt.

## Kiểm tra trên Chromium và sửa
- Lỗi: bảng MAC bị xoá sau mỗi lệnh (do STP); thuộc tính hidden bị CSS đè (nút Physical hiện ở Logical, IP Config và Command Prompt hiện cùng lúc); bảng Event List che sơ đồ; nhãn thiết bị trùng "Switch" (nay dùng tên Switch0, Switch1…).
- File: public/js/cisco/{engine,ui}.js, public/css/cisco.css, test/cisco-sim.js.
- Đã chạy: node test/cisco-sim.js OK; thử giao diện trên Chromium (bản render không có layout chung, chưa thử lưu GitHub).

## Thử thêm (Chromium)
- Đã thử: render kèm layout, nối dây, DHCP server, lưu (giả lập API) rồi mở lại, xoá thiết bị, màn hình 390px.
- Sửa: bảng thiết bị trên điện thoại quá thấp, nay phủ toàn màn hình (public/css/cisco.css).
- Chưa thử: lưu thật lên GitHub, Safari/iOS, cảm ứng thật.

## Thử toàn bộ
- Fuzz 24.000 lệnh CLI: sửa lỗi sập khi dùng tên đặc biệt (vd. `line constructor`); `line` nay chỉ nhận console/vty/aux.
- Chromium: 4 bài mẫu gửi PDU thành công, kéo cảm ứng giả lập OK. Chưa thử được WebKit/Safari và lưu thật lên GitHub.

## Thêm EIGRP và NAT pool
- EIGRP (metric bandwidth+delay mặc định, AS phải trùng, show ip eigrp neighbors rút gọn; chưa có DUAL/feasible successor).
- ip nat pool (1-1 hoặc overload). Còn thiếu: IPv6, wireless; .pkt không hỗ trợ.
- node test/cisco-sim.js OK, fuzz CLI không lỗi; chưa thử lại trên trình duyệt.

## Thêm IPv6 (rút gọn)
- Địa chỉ trên router/PC, ipv6 unicast-routing, ipv6 route, ping, show ipv6 interface brief / route, ipv6config.
- Chưa có: NDP/Simulation cho IPv6, SVI IPv6, SLAAC, RIPng/OSPFv3, traceroute IPv6, wireless.
- File: public/js/cisco/{ipv6 (mới),cli,engine,ui}.js, views/code/cisco.pug, test/cisco-sim.js. node test OK; Chromium chỉ chạy lại 4 bài mẫu.

## Thêm model thiết bị
- Tổng 36 model; thanh dưới chia Router / Switch / Hub / Thiết bị cuối / Cáp.
- Nguồn danh sách: https://mats2208.github.io/MCP-Packet-Tracer/devices/ (+ tên trong ảnh Packet Tracer). Cổng của PT8200, IR8340, IR1101, CGR1240, 819, 829, Switch-PT là ước lượng, cần đối chiếu.
- Chưa có: wireless, ASA/WAN, Cloud, modem, component, module cắm thêm, L3 switching.
- node test/cisco-sim.js OK.

## Thêm các thiết bị còn lại
- 75 model; nhóm Wireless, Security/WAN; Wi-Fi (access point ↔ thiết bị cuối); icon mới ap/firewall/cloud.
- Wireless chưa có SSID/mật khẩu. ASA, Meraki, WLC, router Wi-Fi gia đình, Cloud, modem chỉ chuyển tiếp lớp 2 (chưa có NAT/DHCP/firewall).
- Chưa thêm: Router-PT-Empty, Switch-PT-Empty, module, linh kiện IoT, Multiuser.
- node test/cisco-sim.js OK.

## Switch L3 (3560 / 3650) + thanh công cụ theo Packet Tracer
- Switch L3: `ip routing` / `no ip routing`, `interface vlan` (SVI) định tuyến giữa VLAN, routed port (`no switchport` + `ip address`; `switchport` để trả lại cổng L2), `ip route`, ACL trên SVI, RIP/OSPF/EIGRP chạy trên routed port và SVI (kể cả 2 switch L3 nối trunk, router-on-stick với L3 switch). `ip default-gateway` bị bỏ qua khi bật ip routing. Switch L2 (2960…) báo lỗi với `ip routing` / `no switchport`. Chỉ 3560-24PS và 3650-24PS là L3 (cờ `l3` trong MODELS).
- Thanh công cụ (tên/phím tắt theo tutorials.ptnetacad.net, mục Keyboard Shortcuts): hàng chính New/Open/Save/Print, Network Information, Activity Wizard (danh sách ping cần đạt + % hoàn thành), Tiled Background, Copy/Paste thiết bị, Undo/Redo (60 bước), Zoom In/Reset/Out, Drawing Palette, PDU List, Device List, Command Log, Viewport; hàng Common Tools: Select, Inspect (ARP/MAC/Routing/NAT), Delete, Resize Shape, Place Note, Line/Rectangle/Ellipse/Freeform, Simple PDU, Complex PDU (IP đích, TTL, số gói), Nối dây. Ghi chú + hình vẽ lưu trong `annots` của file .net.
- Việc gán icon → chức năng trong ảnh là SUY ĐOÁN (Cisco không công bố bảng icon); Ctrl+N/O/W/T bị trình duyệt giữ nên dùng nút bấm.
- Đã sửa trong lúc thử: id `ptPalette` bị trùng (nút Drawing Palette với thanh thiết bị phía dưới) → đổi thành `ptDrawBtn`.
- File: public/js/cisco/{engine,cli,ui,samples}.js, public/js/cisco/tools.js (MỚI), public/css/cisco.css, views/code/cisco.pug, test/cisco-l3-switch.js (MỚI), docs/CISCO-PACKET-TRACER.md.
- Đã chạy: node --check, node test/cisco-sim.js + test/cisco-l3-switch.js OK; Chromium (Playwright): vẽ 4 loại hình, note, undo/redo, resize, inspect, Complex PDU, Wizard 100%, Viewport, Copy/Paste, Print, Save (API giả), 390px không tràn ngang. Chưa thử: lưu thật lên GitHub, Safari/iOS, cảm ứng thật.
- Còn thiếu so với Packet Tracer: Router/Switch-PT-Empty, module cắm thêm, linh kiện IoT, Multiuser, ASA (firewall/NAT thật), DHCP trên switch L3, EtherChannel, HSRP, rubber-band select (Ctrl+Space), Ctrl+mũi tên di chuyển.
