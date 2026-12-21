'use strict';
// Switch lớp 3 (3560/3650): ip routing, interface vlan, routed port, ip route, OSPF qua SVI / routed port
const assert = require('assert');
require('../public/js/cisco/engine.js');
const S = require('../public/js/cisco/cli.js');
const net = new S.Net();
const run = (d, lines) => { const t = S.cli.term(); return lines.map((l) => S.cli.exec(net, d, t, l)).pop(); };
const ok = (d, lines) => { const t = S.cli.term(); lines.forEach((l) => { const o = S.cli.exec(net, d, t, l); assert(!/(^|\n)%(?!LINK|LINEPROTO)/.test(o), l + ' → ' + o); }); };
const host = (ip, gw) => { const d = net.addDevice('PC-PT'); Object.assign(d.ports.FastEthernet0, { ip, mask: '255.255.255.0' }); d.gw = gw; return d; };
const link = (a, ap, b, bp) => assert(net.connect(a.id, ap, b.id, bp).ok, ap + '-' + bp);
const ping = (d, ip) => run(d, ['ping ' + ip]);

// ---- 1. router-on-SVI: 2 VLAN trên 3560 ----
const mls = net.addDevice('3560-24PS'), pc1 = host('192.168.10.10', '192.168.10.1'), pc2 = host('192.168.20.10', '192.168.20.1');
link(pc1, 'FastEthernet0', mls, 'FastEthernet0/1'); link(pc2, 'FastEthernet0', mls, 'FastEthernet0/2');
ok(mls, ['en', 'conf t', 'vlan 10', 'vlan 20', 'int fa0/1', 'switchport mode access', 'switchport access vlan 10', 'int fa0/2', 'switchport mode access', 'switchport access vlan 20',
    'int vlan 10', 'ip address 192.168.10.1 255.255.255.0', 'no shutdown', 'int vlan 20', 'ip address 192.168.20.1 255.255.255.0', 'no shutdown']);
assert(/Received = 0/.test(ping(pc1, '192.168.20.10')), 'chưa ip routing thì không qua VLAN');
assert(/Received = [1-4]/.test(ping(pc1, '192.168.10.1')) && !/Received = 0/.test(ping(pc1, '192.168.10.1')), 'ping SVI của chính VLAN');
ok(mls, ['en', 'conf t', 'ip routing']);
assert(/Received = [34]/.test(ping(pc1, '192.168.20.10')), 'ip routing → ping giữa VLAN');
assert(/Received = 4/.test(ping(pc2, '192.168.10.10')));
assert(/192\.168\.20\.1/.test(run(pc1, ['tracert 192.168.20.10'])), 'tracert thấy SVI');
const rt = run(mls, ['en', 'show ip route']);
assert(/C +192\.168\.10\.0\/24 is directly connected, Vlan10/.test(rt) && /C +192\.168\.20\.0\/24 is directly connected, Vlan20/.test(rt), rt);
assert(/^ip routing$/m.test(run(mls, ['en', 'show running-config'])));
// ACL trên SVI
ok(mls, ['en', 'conf t', 'access-list 101 deny icmp host 192.168.10.10 any', 'access-list 101 permit ip any any', 'int vlan 10', 'ip access-group 101 in']);
assert(/Received = 0/.test(ping(pc1, '192.168.20.10')), 'ACL trên SVI chặn');
ok(mls, ['en', 'conf t', 'int vlan 10', 'no ip access-group 101 in']);
assert(/Received = 4/.test(ping(pc1, '192.168.20.10')));
// no ip routing
ok(mls, ['en', 'conf t', 'no ip routing']);
assert(/Received = 0/.test(ping(pc1, '192.168.20.10')), 'no ip routing');
ok(mls, ['en', 'conf t', 'ip routing']);

// ---- 2. routed port + ip route tĩnh tới router ----
const r1 = net.addDevice('2911'), pc3 = host('172.16.0.10', '172.16.0.1');
link(mls, 'GigabitEthernet0/1', r1, 'GigabitEthernet0/0'); link(r1, 'GigabitEthernet0/1', pc3, 'FastEthernet0');
ok(mls, ['en', 'conf t', 'int g0/1', 'no switchport', 'ip address 10.0.0.1 255.255.255.252', 'no shutdown', 'exit', 'ip route 172.16.0.0 255.255.255.0 10.0.0.2']);
ok(r1, ['en', 'conf t', 'int g0/0', 'ip address 10.0.0.2 255.255.255.252', 'no shutdown', 'int g0/1', 'ip address 172.16.0.1 255.255.255.0', 'no shutdown', 'exit', 'ip route 0.0.0.0 0.0.0.0 10.0.0.1']);
assert(/Received = [34]/.test(ping(pc1, '172.16.0.10')), 'PC VLAN10 → PC sau router qua routed port');
assert(/Received = 4/.test(ping(pc3, '192.168.20.10')), 'chiều ngược lại');
assert(/S +172\.16\.0\.0\/24 \[1\/0\] via 10\.0\.0\.2/.test(run(mls, ['en', 'show ip route'])));
assert(/ no switchport\n ip address 10\.0\.0\.1 255\.255\.255\.252/.test(run(mls, ['en', 'show running-config'])), 'running-config routed port');
assert(/GigabitEthernet0\/1 +10\.0\.0\.1/.test(run(mls, ['en', 'show ip interface brief'])));
// routed port không còn học MAC / không là cổng VLAN
assert(!/Gig0\/1/.test(run(mls, ['en', 'show vlan brief'])), 'routed port không nằm trong show vlan');
ok(mls, ['en', 'conf t', 'int g0/1', 'switchport']);

// ---- 3. OSPF: routed port (L3 switch ↔ router) ----
ok(mls, ['en', 'conf t', 'int g0/1', 'no switchport', 'ip address 10.0.0.1 255.255.255.252', 'no shutdown', 'no ip route 172.16.0.0 255.255.255.0 10.0.0.2',
    'router ospf 1', 'network 10.0.0.0 0.0.0.3 area 0', 'network 192.168.10.0 0.0.0.255 area 0', 'network 192.168.20.0 0.0.0.255 area 0']);
ok(r1, ['en', 'conf t', 'no ip route 0.0.0.0 0.0.0.0 10.0.0.1', 'router ospf 1', 'network 10.0.0.0 0.0.0.3 area 0', 'network 172.16.0.0 0.0.0.255 area 0']);
assert(/O +172\.16\.0\.0\/24/.test(run(mls, ['en', 'show ip route'])), run(mls, ['en', 'show ip route']));
assert(/O +192\.168\.10\.0\/24/.test(run(r1, ['en', 'show ip route'])));
assert(/Received = [34]/.test(ping(pc1, '172.16.0.10')), 'OSPF L3 switch ↔ router');

// ---- 4. OSPF giữa 2 switch L3 qua SVI trunk (VLAN 99) ----
const m2 = net.addDevice('3650-24PS'), pc4 = host('192.168.40.10', '192.168.40.1');
link(mls, 'FastEthernet0/24', m2, 'GigabitEthernet1/0/1'); link(pc4, 'FastEthernet0', m2, 'GigabitEthernet1/0/2');
ok(mls, ['en', 'conf t', 'vlan 99', 'int fa0/24', 'switchport mode trunk', 'int vlan 99', 'ip address 10.99.0.1 255.255.255.0', 'no shutdown', 'router ospf 1', 'network 10.99.0.0 0.0.0.255 area 0']);
ok(m2, ['en', 'conf t', 'ip routing', 'vlan 99', 'vlan 40', 'int g1/0/1', 'switchport mode trunk', 'int g1/0/2', 'switchport mode access', 'switchport access vlan 40',
    'int vlan 99', 'ip address 10.99.0.2 255.255.255.0', 'no shutdown', 'int vlan 40', 'ip address 192.168.40.1 255.255.255.0', 'no shutdown',
    'router ospf 1', 'network 10.99.0.0 0.0.0.255 area 0', 'network 192.168.40.0 0.0.0.255 area 0']);
assert(/O +192\.168\.40\.0\/24/.test(run(mls, ['en', 'show ip route'])), run(mls, ['en', 'show ip route']));
assert(/O +192\.168\.10\.0\/24/.test(run(m2, ['en', 'show ip route'])));
assert(/Received = [34]/.test(ping(pc4, '192.168.10.10')), 'OSPF qua SVI giữa 2 switch L3');
assert(/Received = [34]/.test(ping(pc4, '172.16.0.10')), 'xuyên qua 2 switch L3 + router');

// ---- 5. switch L2 không nhận lệnh L3 ----
const l2 = net.addDevice('2960-24TT');
assert(/^% /.test(run(l2, ['en', 'conf t', 'ip routing'])), 'L2 switch từ chối ip routing');
assert(/^% /.test(run(l2, ['en', 'conf t', 'int fa0/1', 'no switchport'])), 'L2 switch từ chối no switchport');
// ip default-gateway vẫn dùng khi tắt ip routing
const m3 = net.addDevice('3560-24PS'); ok(m3, ['en', 'conf t', 'ip default-gateway 10.1.1.254']);

// ---- 6. lưu / mở lại ----
const again = S.Net.fromJSON(JSON.parse(JSON.stringify(net.toJSON())));
const m = Object.values(again.devs).filter((d) => d.model === '3560-24PS')[0];
assert(m.cfg.ipRouting === true && m.ports['GigabitEthernet0/1'].routed === true, 'lưu cfg.ipRouting + routed');
const pcs = Object.values(again.devs).filter((d) => d.type === 'pc');
assert(again.echo(pcs[0], '192.168.20.10', { queue: true }).ok, 'sau khi mở lại vẫn ping được');
console.log('cisco-l3-switch: OK');
