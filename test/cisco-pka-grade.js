'use strict';
const assert = require('assert'), crypto = require('crypto');
require('../public/js/cisco/engine.js');
const S = require('../public/js/cisco/cli.js');
global.CiscoSim = S;
require('../public/js/cisco/cli-ios.js'); require('../public/js/cisco/ipv6.js'); require('../public/js/cisco/ptGrade.js'); require('../public/js/cisco/pka.js');
const G = global.PTGrade;
assert.strictEqual(G.type7('070C285F4D06'), 'cisco');
assert(/^\$1\$mERr\$.{22}$/.test(G.md5crypt('UTC@123', 'mERr')));
try { const ref = require('child_process').execFileSync('openssl', ['passwd', '-1', '-salt', 'mERr', 'UTC@123']).toString().trim(); assert.strictEqual(G.md5crypt('UTC@123', 'mERr'), ref); } catch (e) { if (e.code !== 'ENOENT') throw e; }
assert.strictEqual(global.PKA.fixGlyphs('ü  Đặt tên', ''), '✓  Đặt tên');
assert.strictEqual(global.PKA.fixGlyphs('·\u00a0\u00a0R-UTC', ''), '•\u00a0\u00a0R-UTC');
assert.strictEqual(global.PKA.fixGlyphs('ü', 'Wingdings'), '✓');
assert.strictEqual(global.PKA.fixGlyphs('Müller', ''), 'Müller');

const net = new S.Net(), sw = net.addDevice('2960-24TT', { name: 'SW' }), r = net.addDevice('2911', { name: 'R' }), pc = net.addDevice('PC-PT', { name: 'PC' });
net.connect(sw.id, 'GigabitEthernet0/1', r.id, 'GigabitEthernet0/0', 'auto');
const run = (d, ls) => { const t = S.cli.term(); ls.forEach((l) => S.cli.exec(net, d, t, l)); };
run(sw, ['en', 'conf t', 'hostname SW1', 'enable secret UTC@123', 'vlan 10', 'name KT', 'int g0/1', 'switchport mode trunk', 'switchport trunk allowed vlan 10,11', 'switchport trunk native vlan 10', 'speed 1000', 'duplex full', 'description Trunk-Port']);
run(r, ['en', 'conf t', 'ipv6 unicast-routing', 'int g0/0', 'ip address 10.0.0.1 255.255.255.0', 'ipv6 address 2001:db8::1/64', 'no shut', 'exit', 'ip route 0.0.0.0 0.0.0.0 10.0.0.2']);
pc.dns6 = S.v6.parse('2001:db8::3');
const items = (list) => list.map(([p, value, id]) => ({ path: p.split('>'), value, id: id || '', points: 1 }));
const good = [['SW>Host Name', 'SW1'], ['SW>Enable Secret', G.md5crypt('UTC@123', 'mERr')], ['SW>VLANS>VLAN 10>VLAN Name', 'KT'],
    ['SW>Ports>GigabitEthernet0/1>Port Mode', '0'], ['SW>Ports>GigabitEthernet0/1>Native VLAN', '10'], ['SW>Ports>GigabitEthernet0/1>Description', 'Trunk-Port'],
    ['SW>Ports>GigabitEthernet0/1>Duplex', 'autoNegotiate=false isFullDuplex=true'], ['SW>Ports>GigabitEthernet0/1>Bandwidth', 'autoNegotiate=false bandwidth=1000000'],
    ['SW>Ports>GigabitEthernet0/1>Trunk VLANs>10-11', '10-11'], ['SW>Ports>GigabitEthernet0/1>Link to R>Connects to GigabitEthernet0/0', 'Connects to GigabitEthernet0/0'],
    ['R>Routesv6>IPv6 Unicast Routing', '1'], ['R>Routes>Static Routes>Route1', '0.0.0.0-0-10.0.0.2-0-1'], ['R>Ports>GigabitEthernet0/0>IPv6 Addresses>2001:DB8::1/64>IP Address', '2001:DB8::1'],
    ['R>Ports>GigabitEthernet0/0>Port Status', '1'], ['PC>DNS Server IPv6', '2001:DB8::3'],
    ['R>IOS Configuration>Running Configuration>LINES>1 x', ' ip address 10.0.0.1 255.255.255.0', 'interface GigabitEthernet0/0 ip address 10.0.0.1 255.255.255.0']];
let res = G.score(net, items(good), { SW: 'switch', R: 'router', PC: 'pc' });
assert.deepStrictEqual(res.rows.filter((x) => x.ok !== true), []);
assert.strictEqual(res.percent, 100);
res = G.score(new S.Net(), items(good), {});
assert.strictEqual(res.percent, 0);
assert.strictEqual(G.score(net, items(good.slice(0, 3)), { SW: 'router' }).percent, 0, 'sai loại thiết bị');
console.log('cisco-pka-grade: OK');
