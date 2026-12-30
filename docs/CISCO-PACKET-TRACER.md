# Cisco Packet Tracer

Menu Lap trinh > Cisco Packet Tracer. Files are stored under
{user_id}/codes/cisco/ on the GitHub storage pool, like other code.
Upload .pkt, .pka with the dedicated binary button (1 byte to 3 MiB).
Download individual files or use the folder ZIP download. Text notes use .txt.
The browser does not run Packet Tracer or simulate networks. Open .pkt/.pka
in the Cisco Packet Tracer desktop application. The .txt editor is for notes,
not an IOS terminal. GitHub URLs follow the existing code storage settings.

## Trinh mo phong tren web (ban tam, 2026-12-21)
File .net (JSON) mo ra trang mo phong; ma o public/js/cisco/{engine,cli,ui}.js; thu: node test/cisco-sim.js
KHONG phai Packet Tracer that: khong mo/chay duoc .pkt/.pka (chi luu va tai ve).
Chua co: che do Simulation tung goi tin, STP, NAT, EIGRP, IPv6, wireless, console cable, lich su ket qua co so giay (CODE.md), xem so do qua link GitHub.
Gioi han: OSPF/RIP tinh hoi tu tuc thi; ACL chi ip/icmp.

## Cap nhat 2026-12-21: switch L3 + thanh cong cu
Switch 3560-24PS / 3650-24PS: ip routing, interface vlan, no switchport (routed port), ip route, RIP/OSPF/EIGRP tren SVI va routed port. Test: node test/cisco-l3-switch.js.
Thanh cong cu: public/js/cisco/tools.js. Phim tat: Esc chon, N note, I inspect, L/R/E/F ve line/rect/ellipse/freeform, P simple PDU, C complex PDU, Alt+R resize, Delete xoa,
Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y undo-redo, Ctrl+C / Ctrl+V, Ctrl+P in, Ctrl+D drawing palette, Ctrl+I / Ctrl+U / Ctrl+T zoom, Ctrl+Shift+F network info, Ctrl+Shift+O PDU list, Ctrl+Shift+V command log, Shift+I nen, Shift+V viewport.
Ghi chu va hinh ve luu trong annots cua file .net.

## Xem file (2026-12-30)
Nut "Xem" giai ma .pkt/.pka ngay tren trinh duyet: de bai, day noi, IP, cau hinh (chi doc).
