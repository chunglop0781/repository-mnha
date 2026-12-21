/* Bài lab mẫu tự soạn: dựng bằng chính các lệnh CLI. */
(function (root) {
    'use strict';
    var S = root.CiscoSim || require('./engine.js');
    function kit(net) {
        return {
            host: function (x, y, ip, gw) { var d = net.addDevice('PC-PT', { x: x, y: y }); if (ip) Object.assign(d.ports.FastEthernet0, { ip: ip, mask: '255.255.255.0' }); d.gw = gw || null; return d; },
            add: function (m, x, y) { return net.addDevice(m, { x: x, y: y }); },
            link: function (a, p, b, q) { net.connect(a.id, p, b.id, q, 'auto'); },
            run: function (d, lines) { var t = S.cli.term(); ['enable', 'configure terminal'].concat(lines).forEach(function (l) { var o = S.cli.exec(net, d, t, l); if (/(^|\n)% /.test(o)) throw new Error(l + ': ' + o); }); }
        };
    }
    var F = 'FastEthernet0', G0 = 'GigabitEthernet0/0';
    S.SAMPLES = {
        'LAN qua switch': function (net) {
            var k = kit(net), sw = k.add('2960-24TT', 300, 100);
            [1, 2, 3].forEach(function (i) { k.link(k.host(i * 160 - 20, 260, '192.168.1.' + i), F, sw, 'FastEthernet0/' + i); });
        },
        'VLAN + router-on-a-stick': function (net) {
            var k = kit(net), r = k.add('1941', 300, 60), sw = k.add('2960-24TT', 300, 190);
            k.link(r, G0, sw, 'GigabitEthernet0/1');
            k.link(k.host(160, 330, '192.168.10.2', '192.168.10.1'), F, sw, 'FastEthernet0/1');
            k.link(k.host(440, 330, '192.168.20.2', '192.168.20.1'), F, sw, 'FastEthernet0/2');
            k.run(sw, ['vlan 10', 'vlan 20', 'int fa0/1', 'switchport access vlan 10', 'int fa0/2', 'switchport access vlan 20', 'int g0/1', 'switchport mode trunk']);
            k.run(r, ['int g0/0', 'no shutdown', 'int g0/0.10', 'encapsulation dot1q 10', 'ip address 192.168.10.1 255.255.255.0', 'int g0/0.20', 'encapsulation dot1q 20', 'ip address 192.168.20.1 255.255.255.0']);
        },
        'Switch L3 (ip routing + SVI)': function (net) {
            var k = kit(net), sw = k.add('3560-24PS', 300, 110);
            k.link(k.host(160, 300, '192.168.10.2', '192.168.10.1'), F, sw, 'FastEthernet0/1');
            k.link(k.host(440, 300, '192.168.20.2', '192.168.20.1'), F, sw, 'FastEthernet0/2');
            k.run(sw, ['vlan 10', 'vlan 20', 'int fa0/1', 'switchport mode access', 'switchport access vlan 10', 'int fa0/2', 'switchport mode access', 'switchport access vlan 20',
                'int vlan 10', 'ip address 192.168.10.1 255.255.255.0', 'no shutdown', 'int vlan 20', 'ip address 192.168.20.1 255.255.255.0', 'no shutdown', 'exit', 'ip routing']);
        },
        'Ba switch nối vòng (STP)': function (net) {
            var k = kit(net), s = [[300, 70], [150, 220], [450, 220]].map(function (p) { return k.add('2960-24TT', p[0], p[1]); });
            k.link(s[0], 'GigabitEthernet0/1', s[1], 'GigabitEthernet0/1'); k.link(s[0], 'GigabitEthernet0/2', s[2], 'GigabitEthernet0/1'); k.link(s[1], 'GigabitEthernet0/2', s[2], 'GigabitEthernet0/2');
            [1, 2].forEach(function (i) { k.link(k.host(i * 300 - 150, 370, '192.168.1.' + i), F, s[i], 'FastEthernet0/1'); });
        },
        'Hai router OSPF': function (net) {
            var k = kit(net), a = k.add('1941', 220, 100), b = k.add('1941', 480, 100);
            k.link(k.host(100, 270, '192.168.1.10', '192.168.1.1'), F, a, G0); k.link(k.host(600, 270, '192.168.2.10', '192.168.2.1'), F, b, G0);
            k.link(a, 'Serial0/0/0', b, 'Serial0/0/0');
            [[a, 1, 1], [b, 2, 2]].forEach(function (x) {
                k.run(x[0], ['int g0/0', 'ip address 192.168.' + x[1] + '.1 255.255.255.0', 'no shutdown', 'int s0/0/0', 'ip address 10.0.0.' + x[2] + ' 255.255.255.252', 'clock rate 64000', 'no shutdown',
                    'router ospf 1', 'network 192.168.' + x[1] + '.0 0.0.0.255 area 0', 'network 10.0.0.0 0.0.0.3 area 0']);
            });
        }
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = S;
})(typeof window !== 'undefined' ? window : globalThis);
