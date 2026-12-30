/* MNHA Cisco simulator — lõi mô phỏng mạng (chạy trong trình duyệt và Node).
 * Thiết bị: PC/Laptop/Server, Router 1941/2911, Switch 2960, Hub. L2 (MAC learning, VLAN access/trunk dot1q), ARP,
 * ICMP (ping/tracert), định tuyến tĩnh + RIP + OSPF (đơn vùng, tính toàn cục), ACL, DHCP, router-on-a-stick, SVI.
 * Đây là MÔ PHỎNG, không phải Packet Tracer thật: xem docs/CISCO-PACKET-TRACER.md. */
(function (root) {
    'use strict';
    var BC = 'ffff.ffff.ffff';
    function ip2n(s) { var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(s == null ? '' : s).trim()); if (!m) return null; var p = m.slice(1).map(Number); if (p.some(function (x) { return x > 255; })) return null; return ((p[0] * 16777216) + (p[1] << 16) + (p[2] << 8) + p[3]) >>> 0; }
    function n2ip(n) { return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'); }
    function validMask(n) { if (n === null) return false; var x = (~n) >>> 0; return ((x & ((x + 1) >>> 0)) >>> 0) === 0; }
    function maskLen(n) { var c = 0; for (var i = 31; i >= 0; i--) { if ((n >>> i) & 1) c++; else break; } return c; }
    function lenMask(l) { return l === 0 ? 0 : ((0xFFFFFFFF << (32 - l)) >>> 0); }
    function classBase(n) { var f = n >>> 24; return (f < 128 ? (n & 0xFF000000) : f < 192 ? (n & 0xFFFF0000) : (n & 0xFFFFFF00)) >>> 0; }
    function sameNet(a, b, m) { return ((a & m) >>> 0) === ((b & m) >>> 0); }
    function hex4(n) { return ('0000' + n.toString(16)).slice(-4); }

    var SW_PORTS = (function () { var a = []; for (var i = 1; i <= 24; i++) a.push('FastEthernet0/' + i); a.push('GigabitEthernet0/1', 'GigabitEthernet0/2'); return a; })();
    var MODELS = {
        'PC-PT': { type: 'pc', label: 'PC', base: 'PC', ports: ['FastEthernet0'] },
        'Laptop-PT': { type: 'laptop', label: 'Laptop', base: 'Laptop', ports: ['FastEthernet0'] },
        'Server-PT': { type: 'server', label: 'Server', base: 'Server', ports: ['FastEthernet0'] },
        '1941': { type: 'router', label: 'Router 1941', base: 'Router', ports: ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'Serial0/0/0', 'Serial0/0/1'] },
        '2911': { type: 'router', label: 'Router 2911', base: 'Router', ports: ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2', 'Serial0/0/0', 'Serial0/0/1'] },
        '2960-24TT': { type: 'switch', label: 'Switch 2960', base: 'Switch', ports: SW_PORTS },
        'Hub-PT': { type: 'hub', label: 'Hub', base: 'Hub', ports: ['Port0', 'Port1', 'Port2', 'Port3', 'Port4', 'Port5', 'Port6', 'Port7'] }
    };
    var seq = function (pre, from, to) { var a = []; for (var i = from; i <= to; i++) a.push(pre + i); return a; };
    var G = 'GigabitEthernet', Fe = 'FastEthernet', SER = ['Serial0/0/0', 'Serial0/0/1'];
    var more = function (type, base, list) { list.forEach(function (m) { MODELS[m[0]] = { type: type, label: m[0], base: base, ports: m[1] }; }); };
    more('router', 'Router', [
        ['PT8200', seq(G + '0/0/', 0, 3)], ['ISR4331', seq(G + '0/0/', 0, 2).concat(SER)], ['ISR4321', seq(G + '0/0/', 0, 1).concat(SER)], ['IR8340', seq(G + '0/0/', 0, 1)],
        ['2901', seq(G + '0/', 0, 1).concat(SER)], ['819HG-4G-IOX', [G + '0', 'Serial0']], ['819HGW', [G + '0', 'Serial0']], ['829', [G + '0', G + '1']], ['CGR1240', seq(G + '2/', 1, 2)], ['IR1101', seq(G + '0/0/', 0, 0)],
        ['1841', seq(Fe + '0/', 0, 1).concat(SER)], ['2620XM', [Fe + '0/0'].concat(SER)], ['2621XM', seq(Fe + '0/', 0, 1).concat(SER)], ['2811', seq(Fe + '0/', 0, 1).concat(SER)],
        ['Router-PT', [Fe + '0/0', Fe + '1/0', 'Serial2/0', 'Serial3/0']]]);
    more('switch', 'Switch', [
        ['2950-24', seq(Fe + '0/', 1, 24)], ['2950T-24', SW_PORTS], ['3560-24PS', SW_PORTS], ['3650-24PS', seq(G + '1/0/', 1, 24).concat(seq(G + '1/1/', 1, 4))],
        ['IE-2000', seq(Fe + '1/', 1, 8).concat(seq(G + '1/', 1, 2))], ['Switch-PT', seq(Fe, 0, 5).map(function (p, i) { return Fe + i + '/1'; })]]);
    MODELS['829'].ports = [0, 1, 2, 3, 4, 5].map(function (i) { return G + i; }); MODELS['829'].lan = [G + 1, G + 2, G + 3, G + 4];   // 829: Gi1-Gi4 là cổng LAN kiểu switch
    MODELS['3560-24PS'].l3 = true; MODELS['3650-24PS'].l3 = true;   // switch lớp 3: có ip routing / no switchport
    // Model ngoài Packet Tracer (có hình thật ở tab Physical): mô phỏng bằng lệnh kiểu IOS, không phải NX-OS / IOS XR / SAN-OS
    more('router', 'Router', [['C8300-1N1S-4T2X', seq(G + '0/0/', 0, 5)], ['C8500-12X', seq(G + '0/0/', 0, 11)], ['NCS-5501', seq(G + '0/0/', 0, 7)]]);
    var SW24 = seq(G + '1/0/', 1, 24), EXTRA_L3 = ['N9K-C93180YC-FX', 'N7K-C7010', 'C6506-E', 'C9300-24P', 'C9200-24P'];
    more('switch', 'Switch', EXTRA_L3.concat('DS-C9148S').map(function (m) { return [m, SW24]; }));
    EXTRA_L3.forEach(function (m) { MODELS[m].l3 = true; });
    // Máy chủ rack UCS: hoạt động như Server-PT, hai card mạng (chỉ card đầu nhận cấu hình IP như máy trạm)
    more('server', 'Server', ['UCS-C220-M6', 'UCS-C220-M7', 'UCS-C240-M6', 'UCS-C240-M7'].map(function (m) { return [m, [G + '0', G + '1']]; }));
    more('hub', 'Hub', [['Repeater-PT', ['Port0', 'Port1']]]);
    ['TabletPC-PT', 'SMARTPHONE-PT', 'Printer-PT', 'TV-PT', 'WiredEndDevice-PT', '7960', 'SBC-PT'].forEach(function (m) { more('pc', m.replace(/-PT$/, ''), [[m, [Fe + '0']]]); });
    // group = nhóm trên thanh thiết bị; các thiết bị dạng "hub" dưới đây chỉ chuyển tiếp lớp 2
    var thru = function (group, icon, names, wifi, uplink) {
        names.forEach(function (m) { MODELS[m] = { type: 'hub', group: group, icon: icon, uplink: uplink, label: m, base: m.replace(/-PT.*$/, ''), ports: seq('Port', 0, 3).concat(wifi ? seq('Wlan', 0, 9) : []) }; });
    };
    thru('wireless', 'ap', ['AccessPoint-PT', 'AccessPoint-PT-A', 'AccessPoint-PT-N', 'AccessPoint-PT-AC', 'LAP-PT', '3702i', 'Linksys-WRT300N', 'HomeRouter-PT-AC', 'Cell-Tower', '802', '803'], true, true);
    thru('wireless', 'ap', ['WLC-PT', 'WLC-2504', 'WLC-3504'], false, true);
    thru('security', 'firewall', ['5505', '5506-X', 'Meraki-MX65W'], false, true);
    thru('security', 'cloud', ['Cloud-PT', 'DSL-Modem-PT', 'Cable-Modem-PT'], false, true);
    thru('hub', 'hub', ['Bridge-PT', 'CoAxialSplitter-PT', 'Copper-Patch-Panel', 'Fiber-Patch-Panel', 'Copper-Wall-Mount', 'Fiber-Wall-Mount', 'Sniffer']);
    ['Laptop-Wireless', 'WirelessEndDevice-PT', 'Home-VoIP-PT', 'Analog-Phone-PT', 'Embedded-Server-PT', 'MCU-PT', 'Thing', 'DLC100', 'MCU', 'Power-Distribution-Device'].forEach(function (m) { if (m !== 'MCU') more('pc', m.replace(/-PT$/, ''), [[m, [Fe + '0']]]); });
    ['Central-Office-Server', 'Meraki-Server', 'NetworkController'].forEach(function (m) { more('server', m, [[m, [Fe + '0']]]); });
    more('pc', 'MCU', [['MCU-PT', [Fe + '0']]]);
    // Cổng cho các loại dây riêng (thêm cuối danh sách cổng để không đổi cổng cũ)
    var addP = function (names, ports) { names.forEach(function (m) { if (MODELS[m]) MODELS[m].ports = MODELS[m].ports.concat(ports); }); };
    addP(['Router-PT'], ['FastEthernet4/0', 'FastEthernet5/0']);     // cổng quang đặt tên như PT để CLI cấu hình được
    MODELS['Router-PT'].fiber = ['FastEthernet4/0', 'FastEthernet5/0']; MODELS['Switch-PT'].fiber = ['FastEthernet4/1', 'FastEthernet5/1']; MODELS['Fiber-Patch-Panel'].fiber = MODELS['Fiber-Patch-Panel'].ports;
    addP(['Cloud-PT'], ['Coaxial0', 'Phone0']); addP(['CoAxialSplitter-PT'], ['Coaxial0', 'Coaxial1', 'Coaxial2']);
    addP(['Cable-Modem-PT'], ['Coaxial0']); addP(['DSL-Modem-PT', 'Home-VoIP-PT', 'Analog-Phone-PT'], ['Phone0']);
    addP(['PC-PT', 'Laptop-PT'], ['USB0']); addP(['SBC-PT', 'MCU-PT', 'MCU'], ['USB0', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5']); addP(['SBC-PT'], ['USB1']);
    thru('hub', 'led', ['LED']); thru('hub', 'button', ['Push Button']); MODELS.LED.ports = ['D0']; MODELS['Push Button'].ports = ['D0']; addP(['Thing'], ['D0']);
    // cổng Async (cho cáp Octal) là cổng riêng như Console, không nằm trong d.ports
    var asyncPort = function (d) { return ['2811', '2620XM', '2621XM'].indexOf(d.model) >= 0 ? 'Async0/0/0' : null; };
    var portKind = function (pn, d) { if (d && (MODELS[d.model].fiber || []).indexOf(pn) >= 0) return 'fiber'; if (/^Modem/.test(pn)) return 'phone'; var m = /^(Fiber|Coaxial|Phone|USB|Async|D(?=\d)|Serial)/.exec(pn); return m ? m[1].toLowerCase() : 'eth'; };
    var CABLE_KIND = { straight: 'eth', cross: 'eth', serial: 'serial', 'fiber-s': 'fiber', 'fiber-m': 'fiber', coax: 'coaxial', phone: 'phone', usb: 'usb', iot: 'd' };
    var NO_DATA = { console: 1, octal: 1, usb: 1, iot: 1 };
    var isL3 = function (d) { return d.type === 'switch' && !!MODELS[d.model].l3; };
    var routing = function (d) { return d.type === 'router' || (isL3(d) && !!d.cfg.ipRouting); };
    var isHost = function (d) { return d.type === 'pc' || d.type === 'laptop' || d.type === 'server'; };
    var ttlOf = function (d) { return isHost(d) ? 128 : 255; };
    var shortIf = function (n) { return n.replace('FastEthernet', 'Fa').replace('GigabitEthernet', 'Gi').replace('Serial', 'Se').replace('Loopback', 'Lo'); };

    function Net() { this.devs = {}; this.links = []; this.seq = 0; this.events = []; this.dirty = true; this.depth = 0; this.seen = new Set(); this.fid = 0; this.pid = 0; this.count = {}; this.lid = 0; this.annots = { notes: [], shapes: [], info: '', checks: [] }; }
    var P = Net.prototype;

    P.addDevice = function (model, o) {
        o = o || {}; var M = MODELS[model]; if (!M) throw new Error('Model không có: ' + model);
        var seq = ++this.seq, n = this.count[M.base] = (this.count[M.base] == null ? 0 : this.count[M.base] + 1);
        var d = { id: o.id || ('d' + seq), type: M.type, model: model, name: o.name || (M.base + n), x: o.x || 100, y: o.y || 100, seq: seq, baseMac: '0001.' + hex4(seq) + '.0000', ports: {}, order: [], ifs: {}, gw: null, dns: null, dhcp: false, svc: null, startup: null,
            cfg: { hostname: M.base, vlans: { 1: 'default' }, routes: [], rip: null, ospf: null, acls: {}, pools: {}, excluded: [], gw: null, secret: null, lines: {}, banner: null } };
        if (d.type === 'server') d.svc = { dhcp: { on: false, gw: '', dns: '', start: '', mask: '255.255.255.0', max: 50 } };
        M.ports.forEach(function (pn, i) { d.order.push(pn); d.ports[pn] = { name: pn, mac: '0001.' + hex4(seq) + '.' + hex4(i + 1), shut: d.type === 'router', mode: 'access', vlan: 1, allowed: null, native: 1, desc: '', ip: null, mask: null, clock: null, aclIn: null, aclOut: null, duplex: 'auto', speed: 'auto' }; });
        (M.lan || []).forEach(function (pn) { d.ports[pn].lan = true; d.ports[pn].shut = false; });
        this.devs[d.id] = d; this.rt(d); this.dirty = true; return d;
    };
    P.rt = function (d) { d.mac = {}; d.arp = {}; d.pending = {}; d.waiting = {}; d.bindings = {}; d._rt = null; d._dyn = []; d.stp = {}; d.nat = []; };
    P.removeDevice = function (id) { var self = this; this.links.filter(function (l) { return l.a.dev === id || l.b.dev === id; }).forEach(function (l) { self.disconnect(l.id); }); delete this.devs[id]; this.dirty = true; };
    P.link = function (dev, port) { for (var i = 0; i < this.links.length; i++) { var l = this.links[i]; if ((l.a.dev === dev && l.a.port === port) || (l.b.dev === dev && l.b.port === port)) return l; } return null; };
    P.peerOf = function (l, dev, port) { return (l.a.dev === dev && l.a.port === port) ? l.b : l.a; };
    var cls = function (d, pn) { if (pn && d.ports[pn] && d.ports[pn].lan) return 'B'; return (d.type === 'switch' || d.type === 'hub') && !MODELS[d.model].uplink ? 'B' : 'A'; };
    // Cổng quản trị riêng (không nằm trong d.order, không chiếm cổng dữ liệu): PC/Laptop/Server có 'RS 232', router/switch có 'Console'
    var conPort = function (d) { return (d.model === 'PC-PT' || d.model === 'Laptop-PT' || d.model === 'Server-PT') ? 'RS 232' : (d.type === 'router' || d.type === 'switch') ? 'Console' : null; };
    P.connect = function (aId, aPort, bId, bPort, cable) {
        if (cable === 'serial-dte') {       // đầu bấm trước là DTE, đầu kia là DCE
            var r = this.connect(aId, aPort, bId, bPort, 'serial'); if (r.ok) r.link.dce = 'b'; return r;
        }
        var A = this.devs[aId], B = this.devs[bId]; if (!A || !B) return { ok: false, error: 'Thiết bị không tồn tại' };
        if (aId === bId) return { ok: false, error: 'Không nối thiết bị với chính nó' };
        if (cable === 'console') {          // cáp console: cắm được vào RS 232, Console hoặc cổng Ethernet đồng (như PT); chỉ đúng khi RS 232 ↔ Console
            var ca = conPort(A), cb = conPort(B);
            var fits = function (d, pn, cp) { return pn === cp || (!!d.ports[pn] && /Ethernet/.test(pn)); };
            if (!fits(A, aPort, ca) || !fits(B, bPort, cb)) return { ok: false, error: 'Cáp console chỉ cắm vào cổng RS 232, Console hoặc Ethernet' };
            if (this.link(aId, aPort) || this.link(bId, bPort)) return { ok: false, error: 'Cổng đã có dây' };
            var good = (aPort === 'RS 232' && bPort === 'Console') || (aPort === 'Console' && bPort === 'RS 232');
            var cl = { id: 'l' + (++this.lid), a: { dev: aId, port: aPort }, b: { dev: bId, port: bPort }, cable: 'console', dce: null, ok: good };
            this.links.push(cl); this.dirty = true; return { ok: true, link: cl };
        }
        var has = function (d, pn) { return !!d.ports[pn] || (cable === 'octal' && (pn === conPort(d) || pn === asyncPort(d))); };
        if (!has(A, aPort) || !has(B, bPort)) return { ok: false, error: 'Cổng không tồn tại' };
        if (this.link(aId, aPort) || this.link(bId, bPort)) return { ok: false, error: 'Cổng đã có dây' };
        var wa = /^Wlan/.test(aPort), wb = /^Wlan/.test(bPort);
        if (wa || wb) {
            if (wa === wb || !isHost(wa ? B : A)) return { ok: false, error: 'Sóng Wi-Fi chỉ nối access point với thiết bị cuối' };
            var w = { id: 'l' + (++this.lid), a: { dev: aId, port: aPort }, b: { dev: bId, port: bPort }, cable: 'wireless', dce: null, ok: true };
            this.links.push(w); this.dirty = true; return { ok: true, link: w };
        }
        if (cable === 'octal') {            // cáp Octal: cổng Async của router ↔ cổng Console
            var oct = (portKind(aPort) === 'async' && bPort === 'Console') || (portKind(bPort) === 'async' && aPort === 'Console');
            if (!oct) return { ok: false, error: 'Cáp Octal nối cổng Async với cổng Console' };
        }
        var serialA = /^Serial/.test(aPort), serialB = /^Serial/.test(bPort);
        var ka = portKind(aPort, A), kb = portKind(bPort, B);
        if (!cable || cable === 'auto') {
            if (ka !== kb) return { ok: false, error: 'Hai cổng khác loại, không có dây nối được' };
            cable = ka === 'eth' ? (cls(A, aPort) === cls(B, bPort) ? 'cross' : 'straight') : { serial: 'serial', fiber: 'fiber-m', coaxial: 'coax', phone: 'phone', usb: 'usb', d: 'iot' }[ka];
            if (!cable) return { ok: false, error: 'Chọn đúng loại dây cho cổng này' };
        }
        if (cable === 'serial' && !(serialA && serialB)) return { ok: false, error: 'Cáp serial chỉ nối cổng Serial' };
        if ((serialA || serialB) && cable !== 'serial') return { ok: false, error: 'Cổng Serial chỉ dùng cáp serial' };
        if (cable !== 'octal' && (ka !== CABLE_KIND[cable] || kb !== CABLE_KIND[cable])) return { ok: false, error: 'Loại dây này không cắm được vào ' + aPort + ' / ' + bPort };
        var l = { id: 'l' + (++this.lid), a: { dev: aId, port: aPort }, b: { dev: bId, port: bPort }, cable: cable, dce: cable === 'serial' ? 'a' : null };
        // cổng GigabitEthernet của router có Auto-MDIX: cáp thẳng hay chéo đều lên (như trong Packet Tracer)
        var mdix = (A.type === 'router' && !(A.ports[aPort] || {}).lan && /^GigabitEthernet/.test(aPort)) || (B.type === 'router' && !(B.ports[bPort] || {}).lan && /^GigabitEthernet/.test(bPort));
        if (cable === 'straight') l.ok = cls(A, aPort) !== cls(B, bPort) || mdix; else if (cable === 'cross') l.ok = cls(A, aPort) === cls(B, bPort) || mdix; else l.ok = true;
        this.links.push(l); this.dirty = true; return { ok: true, link: l };
    };
    P.disconnect = function (id) { this.links = this.links.filter(function (l) { return l.id !== id; }); this.dirty = true; };
    P.portUp = function (d, pn) {
        var p = d.ports[pn]; if (!p || p.shut) return false; var l = this.link(d.id, pn); if (!l || NO_DATA[l.cable] || !l.ok) return false;
        var peer = this.peerOf(l, d.id, pn), q = this.devs[peer.dev].ports[peer.port]; if (!q || q.shut) return false;
        if (l.cable === 'serial') { var dceEnd = l.dce === 'a' ? l.a : l.b, dp = this.devs[dceEnd.dev].ports[dceEnd.port]; if (!dp.clock) return false; }
        return true;
    };
    P.l3ifs = function (d) {
        var r = []; d.order.forEach(function (pn) { var p = d.ports[pn]; if (d.type === 'switch' && !p.routed) return; p.kind = 'phys'; p.port = pn; r.push(p); });
        Object.keys(d.ifs).forEach(function (k) { r.push(d.ifs[k]); }); return r;
    };
    P.ifByName = function (d, n) { return d.ports[n] ? (d.ports[n].kind = 'phys', d.ports[n].port = n, d.ports[n]) : d.ifs[n] || null; };
    P.ifUp = function (d, i) {
        if (i.shut) return false; var self = this;
        if (i.kind === 'sub') return this.portUp(d, i.port); if (i.kind === 'lo') return true;
        if (i.kind === 'svi') return d.order.some(function (q) { var p = d.ports[q]; return !p.routed && self.portUp(d, q) && (p.mode === 'trunk' ? self.allowed(p, i.vlan) : p.vlan === i.vlan); });
        return this.portUp(d, i.name);
    };
    P.allowed = function (p, v) { return p.allowed === null || p.allowed.indexOf(v) >= 0; };
    P.ifMac = function (d, i) { var q = d.ports[i.port || i.name]; return (d.type === 'switch' && !(q && q.routed)) ? d.baseMac : q.mac; };
    P.ownIf = function (d, ip) { var self = this, f = null; this.l3ifs(d).forEach(function (i) { if (i.ip === ip && self.ifUp(d, i)) f = i; }); return f; };

    // ---------- STP (PVST, hội tụ tức thì) ----------
    P.blocked = function (d, pn, v) { var s = d.stp && d.stp[v]; return !!(s && s.ports[pn] && s.ports[pn].role === 'Altn'); };
    P.stp = function () {
        var self = this, sws = Object.keys(this.devs).map(function (k) { return self.devs[k]; }).filter(function (d) { return d.type === 'switch'; }), vlans = {};
        var carries = function (d, pn, v) { var p = d.ports[pn]; return !p.routed && self.portUp(d, pn) && (p.mode === 'trunk' ? self.allowed(p, v) : p.vlan === v); };
        var cost = function (pn) { return /^Gig/.test(pn) ? 4 : 19; };
        var cmp = function (a, b) { for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; };
        sws.forEach(function (d) { d.stp = {}; Object.keys(d.cfg.vlans).forEach(function (v) { vlans[v] = 1; }); });
        Object.keys(vlans).map(Number).forEach(function (v) {
            var mem = sws.filter(function (d) { return d.cfg.vlans[v] && d.order.some(function (pn) { return carries(d, pn, v); }); }), edges = [];
            mem.forEach(function (d) {
                var pri = ((d.cfg.stp || {})[v] == null ? 32768 : d.cfg.stp[v]) + v, bid = [pri, d.baseMac];
                d.stp[v] = { pri: pri, bid: bid, root: bid, cost: 0, rootPort: null, ports: {} };
                d.order.forEach(function (pn, idx) {
                    if (!carries(d, pn, v)) return; d.stp[v].ports[pn] = { role: 'Desg', cost: cost(pn), idx: idx + 1 };
                    var l = self.link(d.id, pn), peer = self.peerOf(l, d.id, pn), q = self.devs[peer.dev];
                    if (q.type === 'switch' && carries(q, peer.port, v)) edges.push({ d: d, pn: pn, q: q, qp: peer.port, idx: idx });
                });
            });
            for (var ch = true, n = 0; ch && n < 100; n++) {
                ch = false;
                edges.forEach(function (e) {
                    var a = e.d.stp[v], b = e.q.stp[v]; if (!b) return;
                    var key = function (s, c, sender, port) { return [s.root[0], s.root[1], c, sender[0], sender[1], port]; };
                    var offer = key(b, b.cost + cost(e.pn), b.bid, e.q.order.indexOf(e.qp)), cur = a.best || [a.bid[0], a.bid[1], 0, a.bid[0], a.bid[1], -1];
                    if (cmp(offer, cur) < 0) { a.best = offer; a.root = b.root; a.cost = b.cost + cost(e.pn); a.rootPort = e.pn; ch = true; }
                });
            }
            edges.forEach(function (e) {
                var a = e.d.stp[v], b = e.q.stp[v]; if (!b) return;
                if (a.rootPort === e.pn) a.ports[e.pn].role = 'Root';
                else if (cmp([b.cost, b.bid[0], b.bid[1]], [a.cost, a.bid[0], a.bid[1]]) < 0) a.ports[e.pn].role = 'Altn';
            });
        });
    };

    // ---------- L2 ----------
    P.transmit = function (d, pn, fr) {
        if (this.depth > 120 || !this.portUp(d, pn)) return;
        var L = this.link(d.id, pn), peer = this.peerOf(L, d.id, pn);
        this.events.push({ t: this.events.length, from: { dev: d.id, port: pn }, to: { dev: peer.dev, port: peer.port }, kind: fr.kind, info: fr.info, vlan: fr.vlan, pdu: { smac: fr.src, dmac: fr.dst, ip: fr.ip, arp: fr.arp } });
        this.depth++;
        try { this.receive(this.devs[peer.dev], peer.port, Object.assign({}, fr)); } finally { this.depth--; }
    };
    P.receive = function (d, pn, fr) {
        var k = fr.id + '|' + d.id + '|' + pn; if (this.seen.has(k)) return; this.seen.add(k);
        if (d.type === 'hub') { var self = this; d.order.forEach(function (q) { if (q !== pn) self.transmit(d, q, fr); }); return; }
        if (d.type === 'switch') return this.swReceive(d, pn, fr);
        var p = d.ports[pn]; if (p.shut) return; var ifc;
        if (d.type === 'router') { if (fr.vlan != null) ifc = d.ifs && Object.keys(d.ifs).map(function (k2) { return d.ifs[k2]; }).filter(function (i) { return i.kind === 'sub' && i.port === pn && i.dot1q === fr.vlan; })[0]; else ifc = this.ifByName(d, pn); }
        else ifc = this.ifByName(d, pn);
        if (!ifc || ifc.shut) return;
        if (!(fr.dst === p.mac || fr.dst === BC || fr.dst === 'p2p')) return;
        this.l3in(d, ifc, fr);
    };
    P.swReceive = function (d, pn, fr) {
        var p = d.ports[pn]; if (p.shut) return; var v;
        if (p.routed) { if (fr.vlan != null) return; var ri = this.ifByName(d, pn); if (!ri || ri.shut || !(fr.dst === p.mac || fr.dst === BC)) return; return this.l3in(d, ri, fr); }
        if (p.mode === 'trunk') { v = fr.vlan != null ? fr.vlan : p.native; if (!this.allowed(p, v)) return; } else { if (fr.vlan != null) return; v = p.vlan; }
        if (this.blocked(d, pn, v)) return;
        d.mac[v] = d.mac[v] || {}; if (fr.src !== BC) d.mac[v][fr.src] = pn;
        var svi = d.ifs['Vlan' + v];
        if (svi && !svi.shut && (fr.dst === d.baseMac || fr.dst === BC)) { this.l3in(d, svi, Object.assign({}, fr)); if (fr.dst === d.baseMac) return; }
        this.swForward(d, pn, v, fr);
    };
    P.swForward = function (d, inPort, v, fr) {
        var self = this; d.mac[v] = d.mac[v] || {};
        var out = function (q) {
            if (q === inPort) return; var pq = d.ports[q]; if (pq.routed || pq.shut || self.blocked(d, q, v)) return; var f = Object.assign({}, fr);
            if (pq.mode === 'trunk') { if (!self.allowed(pq, v)) return; f.vlan = v === pq.native ? undefined : v; } else { if (pq.vlan !== v) return; f.vlan = undefined; }
            self.transmit(d, q, f);
        };
        var known = fr.dst !== BC && d.mac[v][fr.dst];
        if (known) out(known); else d.order.forEach(out);
    };
    P.sendFrame = function (d, ifc, fr) {
        fr.src = this.ifMac(d, ifc); fr.id = ++this.fid;
        if (ifc.kind === 'svi') { d.mac[ifc.vlan] = d.mac[ifc.vlan] || {}; return this.swForward(d, null, ifc.vlan, fr); }
        if (ifc.kind === 'lo') return;
        fr.vlan = ifc.kind === 'sub' ? ifc.dot1q : undefined; this.transmit(d, ifc.port, fr);
    };
    P.reachable = function (d, pn, startV, wantL3) {
        var res = [], self = this, L = this.link(d.id, pn); if (!L || !this.portUp(d, pn)) return res;
        var peer = this.peerOf(L, d.id, pn), q = [{ dev: peer.dev, port: peer.port, v: startV == null ? null : startV, via: null }], seen = {};
        while (q.length) {
            var it = q.shift(), n = this.devs[it.dev]; if (!n) continue;
            if (n.type !== 'switch' && n.type !== 'hub') { res.push({ dev: n, port: it.port, tag: it.via && it.via.mode === 'trunk' && it.v !== it.via.native ? it.v : null }); continue; }
            var v = it.v, p = n.ports[it.port];
            if (n.type === 'switch' && p.routed) { if (wantL3 && isL3(n) && n.cfg.ipRouting) res.push({ dev: n, port: it.port, tag: null }); continue; }
            if (n.type === 'switch') { if (p.mode === 'trunk') { v = v != null ? v : p.native; if (!this.allowed(p, v)) continue; } else { if (v != null) continue; v = p.vlan; } }
            if (n.type === 'switch' && this.blocked(n, it.port, v)) continue;
            var key = n.id + '|' + it.port + '|' + v; if (seen[key]) continue; seen[key] = 1;
            if (wantL3 && n.type === 'switch' && isL3(n) && n.cfg.ipRouting && n.ifs['Vlan' + v] && !n.ifs['Vlan' + v].shut) res.push({ dev: n, port: null, svi: 'Vlan' + v, tag: null });
            n.order.forEach(function (o) {
                if (o === it.port) return; var po = n.ports[o]; if (!self.portUp(n, o) || (n.type === 'switch' && self.blocked(n, o, v))) return;
                if (n.type === 'switch' && (po.routed || !(po.mode === 'trunk' ? self.allowed(po, v) : po.vlan === v))) return;
                var l2 = self.link(n.id, o), pr = self.peerOf(l2, n.id, o);
                q.push({ dev: pr.dev, port: pr.port, v: n.type === 'hub' ? v : v, via: n.type === 'switch' ? po : null });
            });
        }
        return res;
    };

    // ---------- L3 ----------
    P.l3in = function (d, ifc, fr) {
        if (fr.type === 'arp') return this.arpIn(d, ifc, fr);
        if (fr.type === 'ip') return this.ipIn(d, ifc, fr);
    };
    P.arpRequest = function (d, ifc, ip) { this.sendFrame(d, ifc, { type: 'arp', kind: 'ARP', info: 'Who has ' + ip + '?', dst: BC, arp: { op: 'req', sip: ifc.ip, smac: this.ifMac(d, ifc), tip: ip } }); };
    P.arpIn = function (d, ifc, fr) {
        var a = fr.arp; if (!ifc.ip || ifc.kind === 'lo') return;
        if (a.op === 'req') { var proxy = ifc.nat === 'outside' && d.cfg.nat && (d.cfg.nat.static.some(function (s) { return s.global === a.tip; }) || Object.keys(d.cfg.nat.pools || {}).some(function (k) { var p = d.cfg.nat.pools[k], x = ip2n(a.tip); return x >= ip2n(p.start) && x <= ip2n(p.end); })); if (a.tip !== ifc.ip && !proxy) return; d.arp[a.sip] = a.smac; this.sendFrame(d, ifc, { type: 'arp', kind: 'ARP', info: a.tip + ' is at ' + this.ifMac(d, ifc), dst: a.smac, arp: { op: 'rep', sip: a.tip, smac: this.ifMac(d, ifc), tip: a.sip } }); }
        else { d.arp[a.sip] = a.smac; var q = d.pending[a.sip]; delete d.pending[a.sip]; var self = this; (q || []).forEach(function (it) { self.ipOut(d, it.pkt, it.r, it.opt); }); }
    };
    P.acl = function (d, name, pkt) {      // true = cho qua
        if (!name) return true; var a = d.cfg.acls[name]; if (!a) return true;
        var m = function (spec, ip) { if (spec.any) return true; var x = ip2n(ip), s = ip2n(spec.ip), w = ip2n(spec.wc); return ((x & ~w) >>> 0) === ((s & ~w) >>> 0); };
        for (var i = 0; i < a.rules.length; i++) {
            var r = a.rules[i], pm = a.type === 'standard' || r.proto === 'ip' || r.proto === pkt.proto;
            if (pm && m(r.src, pkt.src) && (a.type === 'standard' || m(r.dst, pkt.dst))) return r.action === 'permit';
        }
        return false;
    };
    P.ipIn = function (d, ifc, fr) {
        var pkt = fr.ip;
        if (!this.acl(d, ifc.aclIn, pkt)) { if (routing(d)) this.icmpErr(d, pkt, ifc, 3, 13); return; }
        if (ifc.nat === 'outside' && d.cfg.nat) {
            var st = d.cfg.nat.static.filter(function (s) { return s.global === pkt.dst; })[0];
            var dy = d.nat.filter(function (e) { return e.global === pkt.dst && (e.one || (pkt.icmp && e.id === pkt.icmp.id)); })[0];
            if (st || dy) pkt = Object.assign({}, pkt, { dst: st ? st.local : dy.local });
        }
        if (this.ownIf(d, pkt.dst) || pkt.dst === '255.255.255.255') return this.ipLocal(d, ifc, pkt);
        if (!routing(d)) return;
        if (pkt.ttl <= 1) return this.icmpErr(d, pkt, ifc, 11, 0);
        var np = Object.assign({}, pkt, { ttl: pkt.ttl - 1 }), r = this.lookup(d, pkt.dst);
        if (!r) return this.icmpErr(d, pkt, ifc, 3, 0);
        var out = this.ifByName(d, r.iface);
        if (ifc.nat === 'inside' && out && out.nat === 'outside') { np.src = this.natSrc(d, np, out); if (!np.src) return; }
        this.ipOut(d, np, r, { forward: true });
    };
    P.natSrc = function (d, pkt, out) {
        var c = d.cfg.nat; if (!c) return pkt.src; var self = this, global = null;
        c.static.forEach(function (s) { if (s.local === pkt.src) global = s.global; });
        var one = false, full = false;
        if (!global) c.list.forEach(function (l) {
            var pool = l.pool && (c.pools || {})[l.pool]; if (global || !pool || !d.cfg.acls[l.acl] || !self.acl(d, l.acl, pkt)) return;
            if (l.overload) { global = pool.start; return; }
            var old = d.nat.filter(function (e) { return e.one && e.local === pkt.src; })[0]; if (old) { global = old.global; one = true; return; }
            for (var x = ip2n(pool.start); x <= ip2n(pool.end); x++) { var g = n2ip(x); if (!d.nat.some(function (e) { return e.one && e.global === g; })) { global = g; one = true; return; } }
            full = true;
        });
        if (!global && full) return null;
        if (!global) c.list.forEach(function (l) { var i = l.iface && self.ifByName(d, l.iface); if (!global && d.cfg.acls[l.acl] && i && i.ip && self.acl(d, l.acl, pkt)) global = i.ip; });
        if (!global) return pkt.src;
        var id = pkt.icmp && pkt.icmp.id;
        d.nat.push({ local: pkt.src, global: global, id: id, dst: pkt.dst, one: one }); if (d.nat.length > 200) d.nat.shift();
        return global;
    };
    P.icmpErr = function (d, pkt, ifc, type, code) {
        if (pkt.proto === 'icmp' && pkt.icmp.type !== 8) return;
        var r = this.lookup(d, pkt.src); if (!r) return;
        this.ipOut(d, { src: ifc.ip, dst: pkt.src, proto: 'icmp', icmp: { type: type, code: code, id: pkt.icmp && pkt.icmp.id, seq: pkt.icmp && pkt.icmp.seq }, ttl: 255 }, r, { local: true });
    };
    P.ipLocal = function (d, ifc, pkt) {
        if (pkt.proto !== 'icmp') return; var t = pkt.icmp.type;
        if (t === 8) { var r = this.lookup(d, pkt.src); if (!r) return; this.ipOut(d, { src: pkt.dst, dst: pkt.src, proto: 'icmp', icmp: { type: 0, id: pkt.icmp.id, seq: pkt.icmp.seq }, ttl: ttlOf(d) }, r, { local: true }); }
        else d.waiting[pkt.icmp.id] = { type: t, code: pkt.icmp.code, from: pkt.src, ttl: pkt.ttl, at: this.events.length };
    };
    P.ipOut = function (d, pkt, r, opt) {
        opt = opt || {}; var ifc = this.ifByName(d, r.iface); if (!ifc || !this.ifUp(d, ifc)) return false;
        if (opt.forward && !this.acl(d, ifc.aclOut, pkt)) { var ing = this.lookup(d, pkt.src); if (ing) this.icmpErr(d, pkt, this.ifByName(d, ing.iface) || ifc, 3, 13); return false; }
        var nh = r.nh || pkt.dst, info = pkt.proto === 'icmp' ? 'ICMP ' + ({ 8: 'Echo Request', 0: 'Echo Reply', 3: 'Unreachable', 11: 'Time Exceeded' }[pkt.icmp.type] || '') : pkt.proto;
        var fr = { type: 'ip', kind: pkt.proto.toUpperCase(), info: info + ' ' + pkt.src + ' → ' + pkt.dst, ip: pkt };
        if (/^Serial/.test(ifc.port || ifc.name)) { fr.dst = 'p2p'; this.sendFrame(d, ifc, fr); return true; }
        if (ifc.kind === 'lo') return false;
        var mac = d.arp[nh];
        if (!mac) { if (!opt.dropOnMiss) (d.pending[nh] = d.pending[nh] || []).push({ pkt: pkt, r: r, opt: opt }); this.arpRequest(d, ifc, nh); return false; }
        fr.dst = mac; this.sendFrame(d, ifc, fr); return true;
    };
    P.routesOf = function (d) {
        if (d._rt) return d._rt; var self = this, r = [];
        this.l3ifs(d).forEach(function (i) {
            if (!i.ip || !i.mask || !self.ifUp(d, i)) return; var m = ip2n(i.mask), ip = ip2n(i.ip);
            r.push({ net: (ip & m) >>> 0, mask: m, len: maskLen(m), proto: 'C', ad: 0, metric: 0, iface: i.name, nh: null });
            r.push({ net: ip, mask: 0xFFFFFFFF, len: 32, proto: 'L', ad: 0, metric: 0, iface: i.name, nh: null, local: true });
        });
        var conn = function (ip) { var x = ip2n(ip), f = null; r.forEach(function (e) { if (e.proto === 'C' && sameNet(x, e.net, e.mask)) f = e; }); return f; };
        var statics = d.cfg.routes.slice(); if ((d.type === 'switch' && d.cfg.gw && !d.cfg.ipRouting) ) statics.push({ net: '0.0.0.0', mask: '0.0.0.0', nh: d.cfg.gw, ad: 1 });
        if (isHost(d) && d.gw) statics.push({ net: '0.0.0.0', mask: '0.0.0.0', nh: d.gw, ad: 1 });
        statics.forEach(function (s) {
            var iface = s.iface, nh = s.nh || null;
            if (nh) { var c = conn(nh); if (!c) return; iface = c.iface; } else { var ii = self.ifByName(d, iface); if (!ii || !self.ifUp(d, ii)) return; }
            var m = ip2n(s.mask); r.push({ net: (ip2n(s.net) & m) >>> 0, mask: m, len: maskLen(m), proto: 'S', ad: s.ad || 1, metric: 0, iface: iface, nh: nh });
        });
        (d._dyn || []).forEach(function (e) { r.push(e); });
        return (d._rt = r);
    };
    P.lookup = function (d, dst) {
        if (this.dirty) this.refresh(); var x = ip2n(dst), best = null;
        this.routesOf(d).forEach(function (e) { if (e.local || !sameNet(x, e.net, e.mask)) return; if (!best || e.len > best.len || (e.len === best.len && (e.ad < best.ad || (e.ad === best.ad && e.metric < best.metric)))) best = e; });
        return best;
    };
    P.refresh = function () {
        var self = this; this.dirty = false;
        Object.keys(this.devs).forEach(function (k) { self.devs[k]._dyn = []; self.devs[k]._rt = null; });
        this.stp();
        // chỉ xoá bảng MAC khi cấu trúc mạng / STP đổi
        var sig = JSON.stringify(Object.keys(this.devs).map(function (k) { var d = self.devs[k]; return [k, d.order.map(function (pn) { var p = d.ports[pn]; return [self.portUp(d, pn), p.mode, p.vlan, p.allowed, p.native, Object.keys(d.stp).filter(function (v) { return self.blocked(d, pn, v); })]; })]; })) + JSON.stringify(this.links);
        if (sig !== this.sig) { this.sig = sig; Object.keys(this.devs).forEach(function (k) { self.devs[k].mac = {}; }); }
        var routers = Object.keys(this.devs).map(function (k) { return self.devs[k]; }).filter(routing);
        ['rip', 'ospf', 'eigrp'].forEach(function (proto) {
            var part = {};
            routers.forEach(function (r) {
                var cfgs = proto === 'rip' ? (r.cfg.rip ? [r.cfg.rip] : []) : Object.keys(r.cfg[proto] || {}).map(function (k) { return Object.assign({ as: k }, r.cfg[proto][k]); });
                if (!cfgs.length) return; var list = [];
                self.l3ifs(r).forEach(function (i) {
                    if (!i.ip || i.kind === 'lo' && false || !self.ifUp(r, i)) return; var ip = ip2n(i.ip);
                    cfgs.forEach(function (c) {
                        c.networks.forEach(function (n) {
                            var ok = (proto === 'rip' || !n.wc) ? classBase(ip) === classBase(ip2n(n.ip)) : ((ip & ~ip2n(n.wc)) >>> 0) === ((ip2n(n.ip) & ~ip2n(n.wc)) >>> 0);
                            if (ok && !list.some(function (e) { return e.ifc === i; })) list.push({ ifc: i, as: c.as, passive: c.passive.indexOf(i.name) >= 0 });
                        });
                    });
                });
                part[r.id] = list;
            });
            var ser = function (i) { return /^Serial/.test(i.port || i.name); }, bw = function (i) { return ser(i) ? 1544 : 1000000; }, dl = function (i) { return ser(i) ? 20000 : 10; };
            var em = function (b, d) { return 256 * (Math.floor(10000000 / b) + Math.floor(d / 10)); };
            var seenAdj = {}, cost = function (i) { return proto === 'rip' ? 1 : (/^Serial/.test(i.port || i.name) ? 64 : 1); }, adj = [], tab = {};
            Object.keys(part).forEach(function (rid) {
                var R = self.devs[rid]; tab[rid] = {};
                part[rid].forEach(function (pi) {
                    var m = ip2n(pi.ifc.mask), net = (ip2n(pi.ifc.ip) & m) >>> 0; tab[rid][net] = { net: net, mask: m, metric: proto === 'rip' ? 0 : proto === 'eigrp' ? em(bw(pi.ifc), dl(pi.ifc)) : cost(pi.ifc), bw: bw(pi.ifc), dl: dl(pi.ifc), conn: true };
                    if (pi.passive || pi.ifc.kind === 'lo') return;
                    var starts = [];
                    if (pi.ifc.kind === 'svi') {
                        var vv = pi.ifc.vlan; R.order.forEach(function (q) { var pq = R.ports[q]; if (pq.routed || !self.portUp(R, q)) return; if (pq.mode === 'trunk') { if (self.allowed(pq, vv)) starts.push({ port: q, v: vv === pq.native ? null : vv }); } else if (pq.vlan === vv) starts.push({ port: q, v: null }); });
                    } else starts.push({ port: pi.ifc.port || pi.ifc.name, v: pi.ifc.kind === 'sub' ? pi.ifc.dot1q : null });
                    starts.forEach(function (st) {
                        self.reachable(R, st.port, st.v, true).forEach(function (e) {
                            var S = e.dev; if (S.id === rid || !routing(S) || !part[S.id]) return;
                            part[S.id].forEach(function (pj) {
                                var hit = pj.ifc.kind === 'svi' ? e.svi === pj.ifc.name : (!e.svi && e.port === (pj.ifc.port || pj.ifc.name) && !(pj.ifc.kind === 'sub' && pj.ifc.dot1q !== e.tag));
                                if (pj.passive || (proto === 'eigrp' && pj.as !== pi.as) || !hit) return;
                                var ak = rid + '|' + pi.ifc.name + '|' + S.id + '|' + pj.ifc.name; if (seenAdj[ak]) return;
                                if (sameNet(ip2n(pj.ifc.ip), ip2n(pi.ifc.ip), m) && ip2n(pj.ifc.mask) === m) { seenAdj[ak] = 1; adj.push({ r: rid, i: pi.ifc, s: S.id, j: pj.ifc }); }
                            });
                        });
                    });
                });
            });
            for (var it = 0, ch = true; ch && it < 40; it++) {
                ch = false;
                adj.forEach(function (a) {
                    Object.keys(tab[a.s]).forEach(function (key) {
                        var e = tab[a.s][key], nb = Math.min(e.bw, bw(a.i)), nd = e.dl + dl(a.i), m2 = proto === 'eigrp' ? em(nb, nd) : e.metric + cost(a.i); if (proto === 'rip' && m2 > 15) return; var mine = tab[a.r][key];
                        if (!mine || (!mine.conn && m2 < mine.metric)) { tab[a.r][key] = { net: e.net, mask: e.mask, metric: m2, bw: nb, dl: nd, nh: a.j.ip, iface: a.i.name, conn: false }; ch = true; }
                    });
                });
            }
            if (proto === 'eigrp') { routers.forEach(function (r) { r.eigrpNb = []; }); adj.forEach(function (a) { self.devs[a.r].eigrpNb.push({ ip: a.j.ip, iface: a.i.name }); }); }
            Object.keys(tab).forEach(function (rid) { Object.keys(tab[rid]).forEach(function (k) { var e = tab[rid][k]; if (!e.conn) self.devs[rid]._dyn.push({ net: e.net, mask: e.mask, len: maskLen(e.mask), proto: { rip: 'R', ospf: 'O', eigrp: 'D' }[proto], ad: { rip: 120, ospf: 110, eigrp: 90 }[proto], metric: e.metric, iface: e.iface, nh: e.nh }); }); });
        });
    };

    // ---------- ping / tracert ----------
    P.echo = function (d, dstIp, o) {
        o = o || {}; var self = this; if (this.dirty) this.refresh();
        if (this.depth === 0) this.seen = new Set();
        var own = this.ownIf(d, dstIp), id = ++this.pid, before = this.events.length;
        if (own) return { ok: true, from: dstIp, ttl: ttlOf(d), ms: 0 };
        var r = this.lookup(d, dstIp); if (!r) return { ok: false, err: 'noroute' };
        var ifc = this.ifByName(d, r.iface), pkt = { src: ifc.ip, dst: dstIp, proto: 'icmp', icmp: { type: 8, id: id, seq: o.seq || 1 }, ttl: o.ttl || ttlOf(d) };
        this.ipOut(d, pkt, r, { local: true, dropOnMiss: !o.queue });
        var w = d.waiting[id]; delete d.waiting[id]; var ms = Math.floor((this.events.length - before) / 2);
        if (!w) return { ok: false, err: 'timeout' };
        if (w.type === 0) return { ok: true, from: w.from, ttl: w.ttl, ms: ms };
        return { ok: false, err: w.type === 11 ? 'ttl' : 'unreach', from: w.from, ms: ms, code: w.code };
    };
    P.dhcpRequest = function (d) {
        if (this.dirty) this.refresh(); var pn = d.order[0], self = this, ends = this.reachable(d, pn, null), got = null;
        ends.forEach(function (e) {
            if (got) return; var S = e.dev, mine = null;
            if (S.type === 'router') {
                var ifc = e.tag != null ? Object.keys(S.ifs).map(function (k) { return S.ifs[k]; }).filter(function (i) { return i.kind === 'sub' && i.port === e.port && i.dot1q === e.tag; })[0] : self.ifByName(S, e.port);
                if (!ifc || !ifc.ip || !self.ifUp(S, ifc)) return; var im = ip2n(ifc.mask);
                Object.keys(S.cfg.pools).forEach(function (k) { var pl = S.cfg.pools[k]; if (!mine && pl.network && sameNet(ip2n(pl.network), ip2n(ifc.ip), ip2n(pl.mask || '255.255.255.0'))) mine = { pool: pl, srv: S, own: ifc.ip, mask: pl.mask || n2ip(im), gw: pl.gw, dns: pl.dns, excl: S.cfg.excluded, name: k }; });
            } else if (S.type === 'server' && S.svc && S.svc.dhcp.on && S.svc.dhcp.start) {
                var sv = S.svc.dhcp; mine = { srv: S, own: S.ports.FastEthernet0.ip, mask: sv.mask, gw: sv.gw, dns: sv.dns, start: sv.start, max: sv.max, excl: [] };
            }
            if (!mine) return;
            var base = mine.pool ? ip2n(mine.pool.network) & ip2n(mine.mask) : ip2n(mine.start), cnt = mine.pool ? (~ip2n(mine.mask) >>> 0) - 1 : mine.max, taken = {};
            Object.keys(S.bindings).forEach(function (m) { taken[S.bindings[m]] = 1; });
            var mac = d.ports[pn].mac; if (S.bindings[mac]) { got = mine; mine.ip = S.bindings[mac]; return; }
            for (var i = mine.pool ? 1 : 0; i <= cnt; i++) {
                var cand = n2ip(((base + i) >>> 0)), ok = cand !== mine.own && !taken[cand] && !(mine.excl || []).some(function (x) { var lo = ip2n(x[0]), hi = ip2n(x[1] || x[0]), c = ip2n(cand); return c >= lo && c <= hi; });
                if (ok) { mine.ip = cand; S.bindings[mac] = cand; got = mine; return; }
            }
        });
        if (!got) return null;
        var p = d.ports[pn]; p.ip = got.ip; p.mask = got.mask; d.gw = got.gw || null; d.dns = got.dns || null; d.dhcpOn = true; this.dirty = true;
        this.events.push({ t: this.events.length, from: { dev: d.id, port: pn }, to: { dev: got.srv.id, port: '' }, kind: 'DHCP', info: 'DHCP ' + got.ip });
        return got;
    };

    // ---------- lưu / nạp ----------
    var PORT_KEYS = ['bw', 'shut', 'mode', 'vlan', 'allowed', 'native', 'desc', 'ip', 'mask', 'clock', 'aclIn', 'aclOut', 'nat', 'ip6', 'gw6', 'duplex', 'speed', 'routed', 'modeSet'];
    P.snapshot = function (d) { var ports = {}; d.order.forEach(function (pn) { var o = {}; PORT_KEYS.forEach(function (k) { o[k] = d.ports[pn][k]; }); ports[pn] = o; }); return JSON.stringify({ ports: ports, ifs: d.ifs, cfg: d.cfg, name: d.name, gw: d.gw, dns: d.dns, dns6: d.dns6, dhcp: d.dhcp }); };
    P.restore = function (d, snapStr) {
        this.rt(d); var s = snapStr ? JSON.parse(snapStr) : null;
        if (!s) { d.order.forEach(function (pn) { var p = d.ports[pn]; Object.assign(p, { shut: d.type === 'router', mode: 'access', vlan: 1, allowed: null, native: 1, desc: '', ip: null, mask: null, clock: null, aclIn: null, aclOut: null, nat: null, ip6: null, gw6: null, routed: false }); }); d.ifs = {}; d.cfg = { hostname: MODELS[d.model].base, vlans: { 1: 'default' }, routes: [], rip: null, ospf: null, acls: {}, pools: {}, excluded: [], gw: null, secret: null, lines: {}, banner: null }; d.gw = null; d.dns = null; d.dhcp = false; }
        else { d.order.forEach(function (pn) { Object.assign(d.ports[pn], s.ports[pn] || {}); }); d.ifs = s.ifs || {}; d.cfg = s.cfg; d.gw = s.gw; d.dns = s.dns; d.dns6 = s.dns6; d.dhcp = s.dhcp; }
        this.dirty = true;
    };
    P.toJSON = function () {
        var self = this; return { v: 1, seq: this.seq, count: this.count, lid: this.lid, annots: this.annots, links: this.links, devices: Object.keys(this.devs).map(function (k) { var d = self.devs[k]; return { id: d.id, type: d.type, model: d.model, name: d.name, x: d.x, y: d.y, seq: d.seq, baseMac: d.baseMac, ports: d.ports, order: d.order, ptRef: d.ptRef, ifs: d.ifs, cfg: d.cfg, gw: d.gw, dns: d.dns, dns6: d.dns6, dhcp: d.dhcp, svc: d.svc, startup: d.startup, prog: d.prog, ptModel: d.ptModel, lang: d.lang, blocks: d.blocks, iotServer: d.iotServer }; }) };
    };
    Net.fromJSON = function (j) {
        var n = new Net(); if (!j || !j.devices) return n; n.seq = j.seq || 0; n.count = j.count || {}; n.lid = j.lid || 0; n.links = j.links || []; n.annots = Object.assign({ notes: [], shapes: [], info: '', checks: [] }, j.annots || {});
        j.devices.forEach(function (o) { var d = Object.assign({ gw: null, dns: null, dhcp: false, svc: null, startup: null, ifs: {} }, o); n.rt(d); n.devs[d.id] = d;
            var M = MODELS[d.model]; if (M && d.ports) M.ports.forEach(function (pn) {
                if (d.ports[pn] || !/^(Coaxial|Phone|USB|D\d|FastEthernet[45]\/0$)/.test(pn)) return;
                d.ports[pn] = { name: pn, mac: d.baseMac.slice(0, -4) + hex4(d.order.length + 1), shut: d.type === 'router', mode: 'access', vlan: 1, allowed: null, native: 1, desc: '', ip: null, mask: null, clock: null, aclIn: null, aclOut: null, duplex: 'auto', speed: 'auto' }; d.order.push(pn);
            }); });
        n.dirty = true; return n;
    };

    root.CiscoSim = root.CiscoSim || {};
    Object.assign(root.CiscoSim, { Net: Net, MODELS: MODELS, conPort: conPort, asyncPort: asyncPort, ip2n: ip2n, n2ip: n2ip, validMask: validMask, maskLen: maskLen, lenMask: lenMask, isHost: isHost, isL3: isL3, routing: routing, shortIf: shortIf, BC: BC, ttlOf: ttlOf, sameNet: sameNet });
    if (typeof module !== 'undefined' && module.exports) module.exports = root.CiscoSim;
})(typeof window !== 'undefined' ? window : globalThis);
