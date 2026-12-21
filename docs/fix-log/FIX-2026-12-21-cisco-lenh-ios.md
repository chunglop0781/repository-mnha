# Cisco: bổ sung lệnh IOS
- Mới: public/js/cisco/cli-ios.js. Sửa: cli.js (ACL tcp/udp eq, Port-channel, in cấu hình thêm), views/code/cisco.pug, test/cisco-sim.js.
- CHỈ LƯU CẤU HÌNH, chưa tác động gói tin: HSRP, port-security, EtherChannel, portfast/bpduguard, rapid-pvst, DHCP relay, lease/domain-name, SSH/username, router-id, default-information, ipv6 link-local/enable, DTP dynamic.
- Chưa mô phỏng: LSA database, láng giềng OSPF, gói TCP/UDP (ACL port chưa lọc được gì), DUAL.

## Kiểm tra lần 2
- Sửa: tham số sai được nhận (helper-address, standby, port-security, channel-group); `no` viết tắt không gỡ; Tab/? sau `do`; show standby/port-security/etherchannel liệt kê thừa cổng.
- Đã thử Chromium: nạp bài mẫu, CLI switch, Tab. Chưa thử Safari, cảm ứng, lưu GitHub; chưa đối chiếu thông báo lỗi với IOS thật.
