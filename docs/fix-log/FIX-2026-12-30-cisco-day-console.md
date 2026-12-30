# Cisco: dây console như Packet Tracer (2026-12-30)
- Cáp console cắm được vào cổng Ethernet (trước đây bị từ chối, file .pkt có dây kiểu này bị mất dây khi nhập). Sai cổng: dây xanh lơ cong + tam giác đỏ.
- Đúng cổng (RS 232 ↔ Console): chấm tròn đen thay tam giác đỏ. Terminal chỉ mở khi đúng cổng.
- Dây thẳng (đen liền), chéo (đen đứt) giữ nguyên.
- File: public/js/cisco/{engine,ui}.js, views/code/cisco.pug (?v=9), test/cisco-sim.js.

## Bổ sung đủ loại dây
- Thêm quang S/M, điện thoại, đồng trục, Serial DTE, Octal, IoT, USB; thêm cổng tương ứng cho một số thiết bị (đặt thiết bị MỚI mới có cổng này).
- Chưa nhập/xuất các dây mới qua .pkt. Icon: public/img/cisco/cable-*.svg. Script ?v=10.

## Octal + nhập .pkt
- Router có cáp Octal: tab CLI có nút mở console thiết bị đầu kia.
- Nhập .pkt: loại dây lạ được suy theo tên cổng. CHƯA thử với file .pkt thật.
- Chưa làm: xuất dây mới ra .pkt (chưa xác minh tên XML), truyền dữ liệu USB/IoT. Script ?v=11.

## IoT: lập trình MCU/SBC (iot.js)
- Tab Programming (JavaScript theo API PT): digital/analog/custom, delay, Serial, USB0/USB1; dây IoT (D0-D5), dây USB giữa các bo; thêm LED, Push Button (nhóm Hubs).
- Mã chạy trong Worker trong iframe sandbox, chỉ chạy khi bấm Run. Hàm tự viết có delay() thì phải gọi kèm await.
- Chưa làm: Python/Blockly, PTmata, IoEClient, mạng (TCP/HTTP), USB với PC. Script ?v=12.

## IoT bổ sung
- Hàm tự viết có delay() tự được await; thiết bị đã lưu tự có cổng mới; PTmata0/1; USB với PC (tab Desktop); HTTPClient/HTTPServer/Network.localIP giữa các bo; bo có lại tab Config.
- Chưa làm: Python, Blockly, IoT server (IoEClient), TCP/UDP, email. Script ?v=13.

## IoT server, TCP/UDP, email, Blockly
- IoEClient + trang theo dõi/điều khiển ở Server → Desktop (bo nhập IP IoT Server ở tab Programming); TCPClient/TCPServer, UDPSocket, EmailClient (giữa các bo, rút gọn: không kiểm tra mật khẩu); Blockly tải từ jsDelivr.
- Chưa làm: Python. Script ?v=14.
