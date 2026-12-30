'use strict';
const assert = require('assert');
require('../public/js/cisco/engine.js');
const S = require('../public/js/cisco/cli.js');
const net = new S.Net();
const run = (d, lines) => { const t = S.cli.term(); return lines.map((l) => { const o = S.cli.exec(net, d, t, l); assert(!/(^|\n)%(?!LINK|LINEPROTO)/.test(o), l + ' → ' + o); return o; }).pop(); };
const host = (ip, gw) => { const d = net.addDevice('PC-PT'); Object.assign(d.ports.FastEthernet0, { ip, mask: '255.255.255.0' }); d.gw = gw; return d; };
const link = (a, ap, b, bp) => assert(net.connect(a.id, ap, b.id, bp).ok);
const a = host('192.168.1.10', '192.168.1.1'), b = host('192.168.2.10', '192.168.2.1');
const sw = net.addDevice('2960-24TT'), r1 = net.addDevice('1941'), r2 = net.addDevice('1941');
link(a, 'FastEthernet0', sw, 'FastEthernet0/1'); link(sw, 'GigabitEthernet0/1', r1, 'GigabitEthernet0/0');
link(r1, 'Serial0/0/0', r2, 'Serial0/0/0'); link(r2, 'GigabitEthernet0/0', b, 'FastEthernet0');
run(r1, ['en', 'conf t', 'int g0/0', 'ip add 192.168.1.1 255.255.255.0', 'no shut', 'int s0/0/0', 'ip add 10.0.0.1 255.255.255.252', 'clock rate 64000', 'no shut', 'router ospf 1', 'network 192.168.1.0 0.0.0.255 area 0', 'network 10.0.0.0 0.0.0.3 area 0']);
run(r2, ['en', 'conf t', 'int g0/0', 'ip add 192.168.2.1 255.255.255.0', 'no shut', 'int s0/0/0', 'ip add 10.0.0.2 255.255.255.252', 'no shut', 'router ospf 1', 'network 192.168.2.0 0.0.0.255 area 0', 'network 10.0.0.0 0.0.0.3 area 0']);
assert(/Received = [34]/.test(run(a, ['ping 192.168.2.10'])), 'ping qua OSPF');
assert(/Received = 4/.test(run(a, ['ping 192.168.2.10'])));
assert(/O +192\.168\.2\.0\/24/.test(run(r1, ['en', 'sh ip ro'])));
assert(/10\.0\.0\.2/.test(run(a, ['tracert 192.168.2.10'])));
run(r1, ['en', 'conf t', 'access-list 1 deny host 192.168.1.10', 'access-list 1 permit any', 'int g0/0', 'ip access-group 1 in']);
assert(/Received = 0/.test(run(a, ['ping 192.168.2.10'])), 'ACL chặn');
run(sw, ['en', 'conf t', 'vlan 10', 'name KETOAN', 'int range fa0/1 - 5', 'switchport mode access', 'switchport access vlan 10']);
assert(/KETOAN.*Fa0\/1/.test(run(sw, ['en', 'sh vlan br'])));
const again = S.Net.fromJSON(JSON.parse(JSON.stringify(net.toJSON())));
assert.strictEqual(Object.keys(again.devs).length, 5);
console.log('cisco-sim: OK');
require('../public/js/cisco/samples.js');
Object.keys(S.SAMPLES).forEach((name) => {
    const n = new S.Net(); S.SAMPLES[name](n);
    const pcs = Object.values(n.devs).filter((d) => d.type === 'pc');
    assert(n.echo(pcs[0], pcs[pcs.length - 1].ports.FastEthernet0.ip, { queue: true }).ok, name);
});
console.log('cisco-samples: OK');
{
    const n = new S.Net(); S.SAMPLES['Ba switch nối vòng (STP)'](n);
    const sw = Object.values(n.devs).filter((d) => d.type === 'switch'), pc = Object.values(n.devs).filter((d) => d.type === 'pc');
    const count = () => { n.refresh(); return sw.reduce((t, d) => t + Object.values(d.stp[1].ports).filter((p) => p.role === 'Altn').length, 0); };
    assert.strictEqual(count(), 1, 'STP chặn đúng 1 cổng');
    n.disconnect(n.links[0].id);
    assert.strictEqual(count(), 0, 'đứt link thì mở cổng dự phòng');
    assert(n.echo(pc[0], '192.168.1.2', { queue: true }).ok);
    console.log('cisco-stp: OK');
}
{
    const n = new S.Net(), add = (m) => n.addDevice(m), ln = (a, ap, b, bp) => assert(n.connect(a.id, ap, b.id, bp).ok);
    const h = (ip, gw) => { const d = add('PC-PT'); Object.assign(d.ports.FastEthernet0, { ip, mask: '255.255.255.0' }); d.gw = gw; return d; };
    const cfg = (d, lines) => { const t = S.cli.term(); return ['en', 'conf t', ...lines].map((l) => { const o = S.cli.exec(n, d, t, l); assert(!/(^|\n)% /.test(o), l + o); return o; }).pop(); };
    const a = h('192.168.1.10', '192.168.1.1'), b = h('172.16.0.10', '172.16.0.1'), r1 = add('1941'), r2 = add('1941');
    ln(a, 'FastEthernet0', r1, 'GigabitEthernet0/0'); ln(r1, 'GigabitEthernet0/1', r2, 'GigabitEthernet0/1'); ln(r2, 'GigabitEthernet0/0', b, 'FastEthernet0');
    cfg(r1, ['int g0/0', 'ip add 192.168.1.1 255.255.255.0', 'no shut', 'int g0/1', 'ip add 203.0.113.1 255.255.255.0', 'no shut', 'exit', 'ip route 0.0.0.0 0.0.0.0 203.0.113.2']);
    cfg(r2, ['int g0/0', 'ip add 172.16.0.1 255.255.255.0', 'no shut', 'int g0/1', 'ip add 203.0.113.2 255.255.255.0', 'no shut']);
    const ping = () => n.echo(a, '172.16.0.10', { queue: true }).ok;
    assert(!ping(), 'chưa NAT thì không về được');
    cfg(r1, ['int g0/0', 'ip nat inside', 'int g0/1', 'ip nat outside', 'exit', 'access-list 1 permit 192.168.1.0 0.0.0.255', 'ip nat inside source list 1 interface g0/1 overload']);
    assert(ping(), 'PAT');
    assert(/203\.0\.113\.1:\d+ +192\.168\.1\.10:/.test(cfg(r1, ['do sh ip nat translations'])));
    cfg(r1, ['ip nat inside source static 192.168.1.10 203.0.113.50']);
    assert(n.echo(b, '203.0.113.50', { queue: true }).ok, 'static NAT từ ngoài vào');
    console.log('cisco-nat: OK');
}
{
    const n = new S.Net(); S.SAMPLES['LAN qua switch'](n);
    const [sw, pc] = Object.values(n.devs); n.echo(pc, '192.168.1.2', { queue: true }); n.dirty = true; n.refresh();
    assert(Object.keys(sw.mac[1] || {}).length >= 2, 'bảng MAC giữ nguyên sau refresh');
    console.log('cisco-mac: OK');
}
{
    const n = new S.Net(); S.SAMPLES['Hai router OSPF'](n);
    const [a, b] = Object.values(n.devs).filter((d) => d.type === 'router'), pc = Object.values(n.devs).filter((d) => d.type === 'pc');
    const cfg = (d, lines) => { const t = S.cli.term(); return ['en', 'conf t', ...lines].map((l) => { const o = S.cli.exec(n, d, t, l); assert(!/(^|\n)% /.test(o), l + o); return o; }).pop(); };
    [a, b].forEach((r, i) => { r.cfg.ospf = null; cfg(r, ['router eigrp 100', 'network 192.168.' + (i + 1) + '.0', 'network 10.0.0.0 0.0.0.3', 'no auto-summary']); });
    assert(/D +192\.168\.2\.0\/24 \[90\/2170112\]/.test(cfg(a, ['do sh ip route'])), 'metric EIGRP');
    assert(/10\.0\.0\.2/.test(cfg(a, ['do sh ip eigrp neighbors'])));
    assert(n.echo(pc[0], '192.168.2.10', { queue: true }).ok);
    cfg(a, ['int g0/0', 'ip nat inside', 'int s0/0/0', 'ip nat outside', 'exit', 'access-list 1 permit any', 'ip nat pool P 203.0.113.10 203.0.113.11 netmask 255.255.255.0', 'ip nat inside source list 1 pool P']);
    cfg(b, ['ip route 203.0.113.0 255.255.255.0 10.0.0.1']);
    assert(n.echo(pc[0], '192.168.2.10', { queue: true }).ok, 'NAT pool');
    assert(/203\.0\.113\.10/.test(cfg(a, ['do sh ip nat translations'])));
    console.log('cisco-eigrp-natpool: OK');
}
{
    const n = new S.Net(), add = (m) => n.addDevice(m), ln = (a, ap, b, bp) => assert(n.connect(a.id, ap, b.id, bp).ok);
    const cfg = (d, lines) => { const t = S.cli.term(); return ['en', 'conf t', ...lines].map((l) => { const o = S.cli.exec(n, d, t, l); assert(!/(^|\n)% /.test(o), l + o); return o; }).pop(); };
    const a = add('PC-PT'), b = add('PC-PT'), r1 = add('1941'), r2 = add('1941');
    const set = (h, ip, gw) => Object.assign(h.ports.FastEthernet0, { ip6: S.v6.cidr(ip), gw6: S.v6.parse(gw) });
    set(a, '2001:db8:1::10/64', '2001:db8:1::1'); set(b, '2001:db8:2::10/64', '2001:db8:2::1');
    ln(a, 'FastEthernet0', r1, 'GigabitEthernet0/0'); ln(r1, 'GigabitEthernet0/1', r2, 'GigabitEthernet0/1'); ln(r2, 'GigabitEthernet0/0', b, 'FastEthernet0');
    [[r1, 1, 1, 2], [r2, 2, 2, 1]].forEach(([r, lan, me, other]) => cfg(r, ['ipv6 unicast-routing', 'int g0/0', 'ipv6 address 2001:db8:' + lan + '::1/64', 'no shut', 'int g0/1', 'ipv6 address 2001:db8:f::' + me + '/64', 'no shut', 'exit', 'ipv6 route 2001:db8:' + (3 - lan) + '::/64 2001:db8:f::' + other]));
    const ping = () => S.cli.exec(n, a, S.cli.term(), 'ping 2001:db8:2::10');
    assert(/Received = 4/.test(ping()), ping());
    assert(/S +2001:DB8:2::\/64/.test(cfg(r1, ['do sh ipv6 route'])));
    r2.cfg.v6.routes = []; n.dirty = true; assert(/Received = 0/.test(ping()), 'thiếu đường về');
    console.log('cisco-ipv6: OK');
}
{
    const n = new S.Net();
    Object.keys(S.MODELS).forEach((m) => {
        const d = n.addDevice(m); if (S.isHost(d)) return;
        if (d.type === 'hub') return;
        const t = S.cli.term(); ['en', 'conf t', ...d.order.flatMap((p) => ['int ' + p, 'no shut']), 'end', 'sh ip int br', 'sh run'].forEach((l) => assert(!/(^|\n)% /.test(S.cli.exec(n, d, t, l)), m + ' ' + l));
    });
    assert.strictEqual(Object.keys(S.Net.fromJSON(JSON.parse(JSON.stringify(n.toJSON()))).devs).length, Object.keys(S.MODELS).length);
    console.log('cisco-models: OK', Object.keys(S.MODELS).length);
}
{
    const n = new S.Net(), ap = n.addDevice('AccessPoint-PT'), sw = n.addDevice('2960-24TT');
    const h = (m, ip) => { const d = n.addDevice(m); Object.assign(d.ports.FastEthernet0, { ip, mask: '255.255.255.0' }); return d; };
    const a = h('Laptop-Wireless', '10.0.0.1'), b = h('PC-PT', '10.0.0.2');
    assert(n.connect(a.id, 'FastEthernet0', ap.id, 'Wlan0').ok);
    assert(n.connect(ap.id, 'Port0', sw.id, 'FastEthernet0/1').link.ok);
    assert(n.connect(b.id, 'FastEthernet0', sw.id, 'FastEthernet0/2').ok);
    assert(n.echo(a, '10.0.0.2', { queue: true }).ok, 'wifi ping');
    console.log('cisco-wireless: OK');
}

{   // cáp console dùng cổng riêng RS 232 / Console, không chiếm cổng dữ liệu
    const n = new S.Net(), r = n.addDevice('829'), lp = n.addDevice('Laptop-PT'), sv = n.addDevice('Server-PT'), sw = n.addDevice('2960-24TT'), pc2 = n.addDevice('PC-PT'), tv = n.addDevice('TV-PT');
    assert.strictEqual(S.conPort(r), 'Console'); assert.strictEqual(S.conPort(lp), 'RS 232'); assert.strictEqual(S.conPort(tv), null);
    assert(n.connect(lp.id, 'RS 232', r.id, 'Console', 'console').ok, 'console laptop-router');
    assert(!n.link(r.id, 'GigabitEthernet0') && !n.link(lp.id, 'FastEthernet0'), 'console không chiếm cổng dữ liệu');
    assert(n.connect(sv.id, 'FastEthernet0', r.id, 'GigabitEthernet0', 'auto').ok, 'cổng dữ liệu vẫn nối được cùng lúc');
    assert(!n.connect(pc2.id, 'RS 232', r.id, 'Console', 'console').ok, 'Console chỉ cắm 1 dây');
    assert(n.connect(pc2.id, 'RS 232', sw.id, 'Console', 'console').ok, 'PC → switch');
    assert(!n.connect(pc2.id, 'RS 232', tv.id, 'RS 232', 'console').ok, 'TV không có RS 232');
    {   // như Packet Tracer: cắm được vào cổng Ethernet nhưng link không đúng (đèn đỏ)
        const m = new S.Net(), r1 = m.addDevice('829'), l1 = m.addDevice('Laptop-PT');
        const w = m.connect(l1.id, 'FastEthernet0', r1.id, 'GigabitEthernet1', 'console');
        assert(w.ok && !w.link.ok && !m.portUp(r1, 'GigabitEthernet1'), 'console cắm sai cổng');
    }
    const back = S.Net.fromJSON(JSON.parse(JSON.stringify(n.toJSON())));
    assert.strictEqual(back.links.filter((l) => l.cable === 'console').length, 2);
    console.log('cisco-console: OK');
}

{   // Auto-MDIX trên cổng Gigabit của router: cáp thẳng router↔server vẫn lên (như ảnh Packet Tracer)
    const n = new S.Net(), r = n.addDevice('829'), sv = n.addDevice('Server-PT'), r2 = n.addDevice('1841'), pc = n.addDevice('PC-PT');
    const l1 = n.connect(r.id, 'GigabitEthernet0', sv.id, 'FastEthernet0', 'straight');
    assert(l1.ok && l1.link.ok, 'Gigabit router + cáp thẳng → lên');
    const l2 = n.connect(r2.id, 'FastEthernet0/0', pc.id, 'FastEthernet0', 'straight');
    assert(l2.ok && !l2.link.ok, 'FastEthernet 1841 + cáp thẳng → vẫn sai cáp');
    console.log('cisco-mdix: OK');
}

{   // "configure" / "config" hỏi nguồn cấu hình như IOS
    const n = new S.Net(), r = n.addDevice('1941'), t = S.cli.term(), x = (l) => S.cli.exec(n, r, t, l);
    for (const cmd of ['config', 'configure', 'conf']) {
        x('end'); x('enable'); x(cmd); assert(/Configuring from terminal/.test(S.cli.prompt(r, t)), cmd);
        assert(/Enter configuration/.test(x('')) && t.mode === 'config', cmd + ' + Enter');
    }
    x('exit'); x('conf'); x('abc'); assert.strictEqual(t.mode, 'priv');
    x('conf t'); assert.strictEqual(t.mode, 'config');
    console.log('cisco-configure: OK');
}
{   // lệnh bổ sung
    const n = new S.Net(), r = n.addDevice('1941'), r2 = n.addDevice('1941'), sw = n.addDevice('2960-24TT'), t = S.cli.term();
    const on = (d, tm) => (l) => { const o = S.cli.exec(n, d, tm, l); assert(!/(^|\n)%(?!LINK|LINEPROTO)|\^\n/.test(o), l + ' → ' + o); return o; };
    const x = on(r, t), y = on(r2, S.cli.term()), z = on(sw, S.cli.term());
    n.connect(r.id, 'GigabitEthernet0/0', r2.id, 'GigabitEthernet0/0', 'cross');
    y('en'); y('conf t'); y('int g0/0'); y('no shut');
    ['en', 'conf t', 'int g0/0', 'ip add 10.0.0.1 255.255.255.0', 'no shut', 'bandwidth 5000', 'duplex full', 'exit', 'enable password abc', 'username a secret b', 'ip host R2 10.0.0.2', 'access-list 1 permit any', 'end'].forEach(x);
    assert(/BW 5000/.test(x('sh int g0/0'))); assert(/Router/.test(x('sh cdp nei'))); assert(/permit any/.test(x('sh access-lists')));
    assert.strictEqual(x('sh run | include username'), 'username a secret b');
    assert(/bandwidth 5000/.test(x('sh run int g0/0'))); assert(/ip address/.test(x('sh run | section interface')));
    x('wr'); x('conf t'); x('hostname Z'); x('end'); x('copy start run'); assert.strictEqual(r.cfg.hostname, 'Router');
    ['sh version', 'sh clock', 'sh ip protocols', 'sh hosts', 'sh flash', 'sh users', 'sh history', 'sh ip dhcp binding', 'erase startup-config'].forEach(x);
    z('en'); ['sh int status', 'sh int trunk', 'sh vlan', 'clear mac address-table'].forEach(z);
    assert.strictEqual(S.Net.fromJSON(JSON.parse(JSON.stringify(n.toJSON()))).devs[r.id].ports['GigabitEthernet0/0'].bw, 5000);
    console.log('cisco-extra-cli: OK');
}
{
    require('../public/js/cisco/cli-ios.js');
    const n = new S.Net(), d = n.addDevice('2960-24TT'), t = S.cli.term();
    const x = (l) => { const o = S.cli.exec(n, d, t, l); assert(!/(^|\n)% |Invalid/.test(o), l + ' → ' + o); return o; };
    ['en', 'conf t', 'int g0/1', 'switchport mode trunk', 'switchport trunk allowed vlan 10,20', 'switchport trunk allowed vlan add 30', 'switchport trunk allowed vlan remove 20',
        'switchport port-security', 'switchport port-security maximum 2', 'exit', 'ip access-list extended WEB', 'permit tcp any any eq 80', 'int po1', 'switchport mode trunk', 'end'].forEach(x);
    assert.deepStrictEqual(d.ports['GigabitEthernet0/1'].allowed, [10, 30]);
    const cfg = x('show run');
    assert(/port-security maximum 2/.test(cfg) && /eq 80/.test(cfg) && /interface Port-channel1/.test(cfg));
    console.log('cisco-ios-extra: OK');
}
{
    const n = new S.Net(), d = n.addDevice('2960-24TT'), t = S.cli.term(), x = (l) => S.cli.exec(n, d, t, l);
    ['en', 'conf t', 'int fa0/1', 'switchport port-security maximum 2'].forEach(x);
    assert(/Invalid/.test(x('standby 1 priority 999')) && /Invalid/.test(x('ip helper-address 999.1.1.1')) && /Invalid/.test(x('channel-group 1 mode xyz')));
    x('no sw port-sec max');
    assert(!/maximum/.test(x('do sh run')), 'no viết tắt');
    console.log('cisco-ios-errors: OK');
}
