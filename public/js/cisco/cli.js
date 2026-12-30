/* Dòng lệnh: IOS (router/switch) và Command Prompt (PC). Cho phép gõ tắt, ?, Tab. */
(function (root) {
    'use strict';
    var S = root.CiscoSim || require('./engine.js');
    if (typeof module !== 'undefined' && !S.v6) require('./ipv6.js');
    var ip2n = S.ip2n, n2ip = S.n2ip;
    var IP = function (x) { if (ip2n(x) === null) throw 'Invalid IP address: ' + x; return x; };
    var MASK = function (x) { if (!S.validMask(ip2n(x))) throw 'Bad mask: ' + x; return x; };
    var NUM = function (x, lo, hi) { var n = Number(x); if (!/^\d+$/.test(x) || n < lo || n > hi) throw 'Invalid number: ' + x; return n; };
    var pad = function (s, n) { s = String(s); while (s.length < n) s += ' '; return s + ' '; };
    function ifName(t) {
        var m = /^([a-z]+)(\d[\d\/]*(\.\d+)?)$/i.exec(t || ''); if (!m) return null;
        var k = ['FastEthernet', 'GigabitEthernet', 'Serial', 'Loopback', 'Vlan'].filter(function (x) { return x.toLowerCase().indexOf(m[1].toLowerCase()) === 0; })[0];
        return k ? k + m[2] : null;
    }
    function getIf(net, d, t) {
        var po = /^(?:port-channel|po)(\d+)$/i.exec(t || '');
        if (po && d.type === 'switch') { var pn = 'Port-channel' + po[1]; d.ifs[pn] = d.ifs[pn] || { name: pn, kind: 'po', shut: false, ip: null, mask: null, mode: 'access', vlan: 1, native: 1, allowed: null }; return pn; }
        var n = ifName(t); if (!n) throw 'Invalid interface: ' + t;
        if (d.ports[n]) return n; if (d.ifs[n]) return n;
        var sub = /^(.+)\.(\d+)$/.exec(n);
        if (sub && d.type === 'router' && d.ports[sub[1]]) d.ifs[n] = { name: n, kind: 'sub', port: sub[1], dot1q: null, ip: null, mask: null, shut: false };
        else if (/^Vlan/.test(n) && d.type === 'switch') d.ifs[n] = { name: n, kind: 'svi', vlan: NUM(n.slice(4), 1, 4094), ip: null, mask: null, shut: true };
        else if (/^Loopback/.test(n) && d.type === 'router') d.ifs[n] = { name: n, kind: 'lo', ip: null, mask: null, shut: false };
        else throw 'Invalid interface: ' + t;
        return n;
    }
    var cmds = [];
    function C(modes, pat, fn) { cmds.push({ modes: modes.split(' '), p: pat.split(' '), fn: fn }); }
    var CONF = 'config if line router vlan dhcp acl';
    var go = function (t, m) { t.mode = m; };
    function each(c, fn) { c.t.ifs.forEach(function (n) { fn(c.d.ports[n] || c.d.ifs[n], n); }); }

    C('user', 'enable', function (c) { if (c.d.cfg.secret || c.d.cfg.enpass) { c.t.ask = 'enable'; return ''; } go(c.t, 'priv'); });
    C('priv', 'disable', function (c) { go(c.t, 'user'); });
    C('priv', 'configure', function (c) { c.t.ask = 'conf'; });      // IOS hỏi nguồn cấu hình, Enter = terminal
    C('priv', 'configure terminal', function (c) { go(c.t, 'config'); return 'Enter configuration commands, one per line.  End with CNTL/Z.'; });
    C(CONF, 'end', function (c) { go(c.t, 'priv'); });
    C('user priv ' + CONF, 'exit', function (c) { go(c.t, c.t.mode === 'config' ? 'priv' : c.t.mode === 'priv' || c.t.mode === 'user' ? 'user' : 'config'); });
    C(CONF, 'hostname X', function (c, a) { if (!/^[A-Za-z][\w-]{0,62}$/.test(a[0])) throw 'Invalid hostname'; c.d.cfg.hostname = a[0]; });
    C(CONF, 'enable secret X', function (c, a) { c.d.cfg.secret = a[0]; });
    C(CONF, 'no ip domain-lookup', function () {});
    C(CONF, 'banner motd *', function (c, a) { c.d.cfg.banner = a.join(' ').replace(/^(.)(.*)\1$/, '$2'); });
    C(CONF, 'line *', function (c, a) { var k = a.join(' '); if (!/^(con|console|vty|aux)\b/i.test(k)) throw 'Invalid line: ' + k; c.t.line = k; c.d.cfg.lines[k] = c.d.cfg.lines[k] || []; go(c.t, 'line'); });
    ['password X', 'login *', 'logging synchronous', 'transport input *'].forEach(function (p) {
        C('line', p, function (c, a, raw) { (c.d.cfg.lines[c.t.line] = c.d.cfg.lines[c.t.line] || []).push(raw); });
    });
    C(CONF, 'interface X', function (c, a) { c.t.ifs = [getIf(c.net, c.d, a[0])]; go(c.t, 'if'); });
    C(CONF, 'interface range *', function (c, a) {
        var out = [];
        a.join('').split(',').forEach(function (part) {
            var m = /^(.*\/)(\d+)-(\d+)$/.exec(part);
            if (!m) return out.push(getIf(c.net, c.d, part));
            for (var i = +m[2]; i <= +m[3] && i <= 48; i++) out.push(getIf(c.net, c.d, m[1] + i));
        });
        c.t.ifs = out; go(c.t, 'if');
    });
    C('if', 'ip address X X', function (c, a) {
        var ip = IP(a[0]), mask = MASK(a[1]);
        if (c.d.type === 'switch' && c.t.ifs.some(function (n) { return c.d.ports[n] && !c.d.ports[n].routed; })) throw 'IP address chỉ đặt trên interface Vlan';
        each(c, function (i) { i.ip = ip; i.mask = mask; });
    });
    C('if', 'no ip address', function (c) { each(c, function (i) { i.ip = i.mask = null; }); });
    C('if', 'shutdown', function (c) { each(c, function (i) { i.shut = true; }); });
    C('if', 'no shutdown', function (c) { var o = ''; each(c, function (i, n) { i.shut = false; var up = c.net.ifUp(c.d, c.net.ifByName(c.d, n)); o += '%LINK-5-CHANGED: Interface ' + n + ', changed state to ' + (up ? 'up' : 'down') + '\n' + (up ? '%LINEPROTO-5-UPDOWN: Line protocol on Interface ' + n + ', changed state to up\n' : ''); }); return o.trim(); });
    C('if', 'description *', function (c, a) { each(c, function (i) { i.desc = a.join(' '); }); });
    C('if', 'clock rate X', function (c, a) { var v = NUM(a[0], 1200, 4000000); each(c, function (i) { i.clock = v; }); });
    C('if', 'encapsulation dot1q X', function (c, a) { var v = NUM(a[0], 1, 4094); each(c, function (i) { if (i.kind !== 'sub') throw 'Chỉ dùng trên sub-interface'; i.dot1q = v; }); });
    C('if', 'switchport mode X', function (c, a) { if (!/^(access|trunk)$/.test(a[0])) throw 'Chỉ hỗ trợ access | trunk'; each(c, function (i) { i.mode = a[0]; i.modeSet = a[0] === 'access'; }); });
    C('if', 'switchport access vlan X', function (c, a) { var v = NUM(a[0], 1, 4094); c.d.cfg.vlans[v] = c.d.cfg.vlans[v] || 'VLAN' + ('000' + v).slice(-4); each(c, function (i) { i.vlan = v; }); });
    var vlist = function (s) { var r = []; s.split(',').forEach(function (p) { var m = p.split('-'); for (var i = NUM(m[0], 1, 4094), e = NUM(m[m.length - 1], 1, 4094); i <= e; i++) r.push(i); }); return r; };
    C('if', 'switchport trunk allowed vlan X', function (c, a) { var v = a[0] === 'all' ? null : vlist(a[0]); each(c, function (i) { i.allowed = v; }); });
    C('if', 'switchport trunk native vlan X', function (c, a) { var v = NUM(a[0], 1, 4094); each(c, function (i) { i.native = v; }); });
    C('if', 'ip access-group X X', function (c, a) { if (!/^(in|out)$/.test(a[1])) throw 'in | out'; each(c, function (i) { i[a[1] === 'in' ? 'aclIn' : 'aclOut'] = a[0]; }); });
    C(CONF, 'no enable secret', function (c) { c.d.cfg.secret = null; });
    C('if', 'no description', function (c) { each(c, function (i) { i.desc = ''; }); });
    var l3sw = function (c) { if (!S.isL3(c.d)) throw "Invalid input detected at '^' marker."; };
    C('if', 'no switchport', function (c) { l3sw(c); each(c, function (i, n) { if (!c.d.ports[n]) throw 'Chỉ dùng trên cổng vật lý'; i.routed = true; i.mode = 'access'; i.vlan = 1; i.allowed = null; i.native = 1; }); c.net.dirty = true; });
    C('if', 'switchport', function (c) { l3sw(c); each(c, function (i, n) { if (!c.d.ports[n]) throw 'Chỉ dùng trên cổng vật lý'; i.routed = false; i.ip = i.mask = null; i.aclIn = i.aclOut = null; }); c.net.dirty = true; });
    C(CONF, 'ip routing', function (c) { l3sw(c); c.d.cfg.ipRouting = true; c.net.dirty = true; });
    C(CONF, 'no ip routing', function (c) { l3sw(c); c.d.cfg.ipRouting = false; c.net.dirty = true; });
    C('if', 'no switchport mode', function (c) { each(c, function (i) { i.mode = 'access'; i.modeSet = false; }); });
    C('if', 'no switchport access vlan', function (c) { each(c, function (i) { i.vlan = 1; }); });
    C('if', 'no ip access-group X X', function (c, a) { each(c, function (i) { i[a[1] === 'in' ? 'aclIn' : 'aclOut'] = null; }); });
    C(CONF, 'vlan X', function (c, a) { if (c.d.type !== 'switch') throw 'Chỉ có trên switch'; c.t.vlan = NUM(a[0], 1, 4094); c.d.cfg.vlans[c.t.vlan] = c.d.cfg.vlans[c.t.vlan] || 'VLAN' + ('000' + c.t.vlan).slice(-4); go(c.t, 'vlan'); });
    C('vlan', 'name X', function (c, a) { c.d.cfg.vlans[c.t.vlan] = a[0]; });
    C(CONF, 'no vlan X', function (c, a) { if (a[0] !== '1') delete c.d.cfg.vlans[a[0]]; });
    C(CONF, 'ip default-gateway X', function (c, a) { c.d.cfg.gw = IP(a[0]); });
    var route = function (c, a) { return { net: IP(a[0]), mask: MASK(a[1]), nh: ip2n(a[2]) === null ? null : a[2], iface: ip2n(a[2]) === null ? getIf(c.net, c.d, a[2]) : null, ad: a[3] ? NUM(a[3], 1, 255) : 1 }; };
    C(CONF, 'ip route X X X', function (c, a) { c.d.cfg.routes.push(route(c, a)); });
    C(CONF, 'ip route X X X X', function (c, a) { c.d.cfg.routes.push(route(c, a)); });
    C(CONF, 'no ip route X X X', function (c, a) { c.d.cfg.routes = c.d.cfg.routes.filter(function (r) { return !(r.net === a[0] && r.mask === a[1] && (r.nh || r.iface) === (ip2n(a[2]) === null ? ifName(a[2]) : a[2])); }); });
    var onlyRouter = function (c) { if (c.d.type !== 'router' && !(S.isL3(c.d) && c.d.cfg.ipRouting)) throw c.d.type === 'switch' && S.isL3(c.d) ? 'Cần bật ip routing trước' : 'Chỉ có trên router'; };
    C(CONF, 'router rip', function (c) { onlyRouter(c); c.d.cfg.rip = c.d.cfg.rip || { networks: [], passive: [] }; c.t.proto = c.d.cfg.rip; go(c.t, 'router'); });
    C(CONF, 'router ospf X', function (c, a) { onlyRouter(c); var k = NUM(a[0], 1, 65535); c.d.cfg.ospf = c.d.cfg.ospf || {}; c.t.proto = c.d.cfg.ospf[k] = c.d.cfg.ospf[k] || { networks: [], passive: [] }; go(c.t, 'router'); });
    C('router', 'version X', function () {});
    C('router', 'no auto-summary', function (c) { c.t.proto.noSummary = true; });
    C('router', 'network X', function (c, a) { c.t.proto.networks.push({ ip: IP(a[0]) }); });
    C('router', 'network X X area X', function (c, a) { c.t.proto.networks.push({ ip: IP(a[0]), wc: IP(a[1]), area: a[2] }); });
    C('router', 'passive-interface X', function (c, a) { c.t.proto.passive.push(getIf(c.net, c.d, a[0])); });
    C(CONF, 'ip dhcp excluded-address X', function (c, a) { c.d.cfg.excluded.push([IP(a[0])]); });
    C(CONF, 'ip dhcp excluded-address X X', function (c, a) { c.d.cfg.excluded.push([IP(a[0]), IP(a[1])]); });
    C(CONF, 'ip dhcp pool X', function (c, a) { c.t.pool = c.d.cfg.pools[a[0]] = c.d.cfg.pools[a[0]] || {}; go(c.t, 'dhcp'); });
    C('dhcp', 'network X X', function (c, a) { c.t.pool.network = IP(a[0]); c.t.pool.mask = MASK(a[1]); });
    C('dhcp', 'default-router X', function (c, a) { c.t.pool.gw = IP(a[0]); });
    C('dhcp', 'dns-server X', function (c, a) { c.t.pool.dns = IP(a[0]); });
    function rule(a, std) {
        var i = 0, r = { action: a[i++] };
        if (!/^(permit|deny)$/.test(r.action)) throw 'permit | deny';
        r.proto = std ? 'ip' : a[i++];
        if (!/^(ip|icmp|tcp|udp)$/.test(r.proto)) throw 'Chỉ hỗ trợ ip | icmp | tcp | udp';
        var spec = function () { var x = a[i++]; if (x === 'any') return { any: true }; if (x === 'host') return { ip: IP(a[i++]), wc: '0.0.0.0' }; return { ip: IP(x), wc: a[i] && ip2n(a[i]) !== null ? a[i++] : '0.0.0.0' }; };
        r.src = spec(); if (!std) r.dst = spec();
        if (/^(tcp|udp)$/.test(r.proto) && a[i] === 'eq' && /^\d+$/.test(a[i + 1])) { r.port = +a[i + 1]; i += 2; }
        if (i < a.length) throw 'Tham số chưa hỗ trợ: ' + a.slice(i).join(' ');
        return r;
    }
    var acl = function (d, name, type) { return (d.cfg.acls[name] = d.cfg.acls[name] || { type: type, rules: [] }); };
    C(CONF, 'access-list X *', function (c, a) { var n = NUM(a[0], 1, 199), std = n < 100, r = rule(a.slice(1), std); acl(c.d, a[0], std ? 'standard' : 'extended').rules.push(r); });
    C(CONF, 'no access-list X', function (c, a) { delete c.d.cfg.acls[a[0]]; });
    C(CONF, 'ip access-list X X', function (c, a) { if (!/^(standard|extended)$/.test(a[0])) throw 'standard | extended'; c.t.acl = acl(c.d, a[1], a[0]); go(c.t, 'acl'); });
    C('acl', 'permit *', function (c, a) { c.t.acl.rules.push(rule(['permit'].concat(a), c.t.acl.type === 'standard')); });
    C('acl', 'deny *', function (c, a) { c.t.acl.rules.push(rule(['deny'].concat(a), c.t.acl.type === 'standard')); });

    var onlySw = function (c) { if (c.d.type !== 'switch') throw 'Chỉ có trên switch'; return (c.d.cfg.stp = c.d.cfg.stp || {}); };
    C(CONF, 'spanning-tree vlan X priority X', function (c, a) { var s = onlySw(c), p = NUM(a[1], 0, 61440); if (p % 4096) throw 'Bridge Priority must be in increments of 4096.'; s[NUM(a[0], 1, 4094)] = p; });
    C(CONF, 'spanning-tree vlan X root X', function (c, a) { if (!/^(primary|secondary)$/.test(a[1])) throw 'primary | secondary'; onlySw(c)[NUM(a[0], 1, 4094)] = a[1] === 'primary' ? 24576 : 28672; });
    C('user priv', 'show spanning-tree', function (c) {
        c.net.refresh();
        var o = Object.keys(c.d.stp).map(function (v) {
            var s = c.d.stp[v], me = s.root[1] === c.d.baseMac;
            return ['VLAN' + ('000' + v).slice(-4), '  Spanning tree enabled protocol ieee', '  Root ID    Priority    ' + s.root[0], '             Address     ' + s.root[1],
                me ? '             This bridge is the root' : '             Cost        ' + s.cost + '\n             Port        ' + s.ports[s.rootPort].idx + '(' + s.rootPort + ')',
                '', '  Bridge ID  Priority    ' + s.pri + '  (priority ' + (s.pri - v) + ' sys-id-ext ' + v + ')', '             Address     ' + c.d.baseMac, '',
                'Interface        Role Sts Cost      Prio.Nbr Type', '---------------- ---- --- --------- -------- --------------------------------']
                .concat(Object.keys(s.ports).map(function (pn) { var p = s.ports[pn]; return pad(S.shortIf(pn), 16) + pad(p.role, 4) + pad(p.role === 'Altn' ? 'BLK' : 'FWD', 3) + pad(p.cost, 9) + pad('128.' + p.idx, 8) + 'P2p'; })).join('\n');
        });
        return o.join('\n\n') || 'No spanning tree instance exists.';
    });

    var nat = function (c) { if (c.d.type !== 'router') throw 'Chỉ có trên router'; return (c.d.cfg.nat = c.d.cfg.nat || { static: [], list: [] }); };
    C('if', 'ip nat inside', function (c) { each(c, function (i) { i.nat = 'inside'; }); });
    C('if', 'ip nat outside', function (c) { each(c, function (i) { i.nat = 'outside'; }); });
    C('if', 'no ip nat inside', function (c) { each(c, function (i) { i.nat = null; }); });
    C('if', 'no ip nat outside', function (c) { each(c, function (i) { i.nat = null; }); });
    C(CONF, 'ip nat inside source static X X', function (c, a) { nat(c).static.push({ local: IP(a[0]), global: IP(a[1]) }); });
    C(CONF, 'no ip nat inside source static X X', function (c, a) { var n = nat(c); n.static = n.static.filter(function (s) { return s.local !== a[0] || s.global !== a[1]; }); });
    C(CONF, 'ip nat inside source list X interface X overload', function (c, a) { nat(c).list.push({ acl: a[0], iface: getIf(c.net, c.d, a[1]) }); });
    C(CONF, 'no ip nat inside source list X interface X overload', function (c, a) { var n = nat(c); n.list = n.list.filter(function (l) { return l.acl !== a[0]; }); });
    C('priv', 'clear ip nat translation *', function (c) { c.d.nat = []; });
    C('user priv', 'show ip nat translations', function (c) {
        var row = function (p, g, l, o) { return pad(p, 4) + pad(g, 21) + pad(l, 21) + pad(o, 19) + o; };
        var rows = ((c.d.cfg.nat || {}).static || []).map(function (s) { return row('---', s.global, s.local, '---'); })
            .concat(c.d.nat.map(function (e) { return row('icmp', e.global + ':' + e.id, e.local + ':' + e.id, e.dst + ':' + e.id); }));
        return ['Pro Inside global         Inside local          Outside local       Outside global'].concat(rows).join('\n');
    });

    C(CONF, 'router eigrp X', function (c, a) { onlyRouter(c); var k = NUM(a[0], 1, 65535), g = c.d.cfg.eigrp = c.d.cfg.eigrp || {}; c.t.proto = g[k] = g[k] || { networks: [], passive: [] }; go(c.t, 'router'); });
    C('router', 'network X X', function (c, a) { c.t.proto.networks.push({ ip: IP(a[0]), wc: IP(a[1]) }); });
    C('user priv', 'show ip eigrp neighbors', function (c) { c.net.refresh(); return ['H   Address         Interface'].concat((c.d.eigrpNb || []).map(function (n, i) { return pad(i, 3) + pad(n.ip, 15) + S.shortIf(n.iface); })).join('\n'); });
    C(CONF, 'ip nat pool X X X netmask X', function (c, a) { var n = nat(c), s = IP(a[1]), e = IP(a[2]); MASK(a[3]); if (ip2n(e) < ip2n(s)) throw 'End address less than start address'; (n.pools = n.pools || {})[a[0]] = { start: s, end: e, mask: a[3] }; });
    C(CONF, 'ip nat inside source list X pool X', function (c, a) { nat(c).list.push({ acl: a[0], pool: a[1] }); });
    C(CONF, 'ip nat inside source list X pool X overload', function (c, a) { nat(c).list.push({ acl: a[0], pool: a[1], overload: true }); });

    var CIDR = function (x) { var c = S.v6.cidr(x); if (!c) throw 'Invalid IPv6 prefix: ' + x; return c; };
    var v6 = function (c) { if (c.d.type !== 'router') throw 'Chỉ có trên router'; return (c.d.cfg.v6 = c.d.cfg.v6 || { on: false, routes: [] }); };
    C(CONF, 'ipv6 unicast-routing', function (c) { v6(c).on = true; });
    C(CONF, 'no ipv6 unicast-routing', function (c) { v6(c).on = false; });
    C('if', 'ipv6 address X', function (c, a) { v6(c); var x = CIDR(a[0]); each(c, function (i) { i.ip6 = x; }); });
    C('if', 'no ipv6 address', function (c) { each(c, function (i) { i.ip6 = null; }); });
    C(CONF, 'ipv6 route X X', function (c, a) {
        var x = CIDR(a[0]), nh = S.v6.parse(a[1]);
        v6(c).routes.push({ net: S.v6.prefix(x.a, x.len), len: x.len, nh: nh, iface: nh ? null : getIf(c.net, c.d, a[1]) });
    });
    C('user priv', 'show ipv6 interface brief', function (c) {
        return c.d.order.concat(Object.keys(c.d.ifs)).map(function (n) {
            var i = c.net.ifByName(c.d, n), up = c.net.ifUp(c.d, i) ? 'up' : 'down', p = c.d.ports[i.port || n];
            return pad(n, 26) + '[' + (i.shut ? 'administratively down' : up) + '/' + up + ']' + (i.ip6 ? '\n    ' + S.v6.fmt(S.v6.linkLocal(p ? p.mac : c.d.baseMac)) + '\n    ' + S.v6.fmt(i.ip6.a) : '\n    unassigned');
        }).join('\n');
    });
    C('user priv', 'show ipv6 route', function (c) {
        c.net.refresh();
        return ['IPv6 Routing Table', 'Codes: C - Connected, S - Static'].concat(c.net.routes6(c.d).map(function (r) {
            return r.p + '   ' + S.v6.fmt(r.net) + '/' + r.len + (r.p === 'C' ? '\n     via ' + r.iface + ', directly connected' : ' [1/0]\n     via ' + (r.nh ? S.v6.fmt(r.nh) : r.iface));
        })).join('\n');
    });
    function ping6(c, x) {
        var a = S.v6.parse(x); if (!a) throw 'Invalid IPv6 address: ' + x;
        var ok = c.net.ping6(c.d, a);
        return 'Type escape sequence to abort.\nSending 5, 100-byte ICMP Echos to ' + S.v6.fmt(a) + ', timeout is 2 seconds:\n' + (ok ? '!!!!!\nSuccess rate is 100 percent (5/5)' : '.....\nSuccess rate is 0 percent (0/5)');
    }
    C('user priv', 'ping ipv6 X', function (c, a) { return ping6(c, a[0]); });

    var specText = function (s) { return s.any ? 'any' : s.wc === '0.0.0.0' ? 'host ' + s.ip : s.ip + ' ' + s.wc; };
    function running(net, d) {
        var g = d.cfg, o = ['!', 'hostname ' + g.hostname];
        if (g.ipRouting) o.push('ip routing');
        if (g.secret) o.push('enable secret ' + g.secret);
        if (g.enpass) o.push('enable password ' + g.enpass);
        if (g.encrypt) o.push('service password-encryption');
        if (g.domain) o.push('ip domain-name ' + g.domain);
        Object.keys(g.users || {}).forEach(function (u) { o.push('username ' + u + ' ' + g.users[u].join(' ')); });
        Object.keys(g.hosts || {}).forEach(function (h) { o.push('ip host ' + h + ' ' + g.hosts[h]); });
        g.excluded.forEach(function (x) { o.push('ip dhcp excluded-address ' + x.join(' ')); });
        Object.keys(g.pools).forEach(function (k) { var p = g.pools[k]; o.push('ip dhcp pool ' + k); if (p.network) o.push(' network ' + p.network + ' ' + p.mask); if (p.gw) o.push(' default-router ' + p.gw); if (p.dns) o.push(' dns-server ' + p.dns); });
        if (d.type === 'switch') Object.keys(g.vlans).forEach(function (v) { if (v !== '1') o.push('vlan ' + v, ' name ' + g.vlans[v]); });
        Object.keys(g.stp || {}).forEach(function (v) { o.push('spanning-tree vlan ' + v + ' priority ' + g.stp[v]); });
        d.order.concat(Object.keys(d.ifs)).forEach(function (n) {
            var i = d.ports[n] || d.ifs[n]; o.push('!', 'interface ' + n);
            if (i.desc) o.push(' description ' + i.desc);
            if (i.dot1q) o.push(' encapsulation dot1Q ' + i.dot1q);
            if (d.type === 'switch' && d.ports[n] && !i.routed) { if (i.modeSet && i.mode === 'access') o.push(' switchport mode access'); if (i.vlan !== 1) o.push(' switchport access vlan ' + i.vlan); if (i.native !== 1) o.push(' switchport trunk native vlan ' + i.native); if (i.allowed) o.push(' switchport trunk allowed vlan ' + i.allowed.join(',')); if (i.mode === 'trunk') o.push(' switchport mode trunk'); }
            else { if (i.routed) o.push(' no switchport'); o.push(i.ip ? ' ip address ' + i.ip + ' ' + i.mask : ' no ip address'); }
            if (i.nat) o.push(' ip nat ' + i.nat);
            if (i.ip6) o.push(' ipv6 address ' + S.v6.fmt(i.ip6.a) + '/' + i.ip6.len);
            if (i.clock) o.push(' clock rate ' + i.clock);
            if (i.bw) o.push(' bandwidth ' + i.bw);
            if (i.duplex && i.duplex !== 'auto') o.push(' duplex ' + i.duplex);
            if (i.speed && i.speed !== 'auto') o.push(' speed ' + i.speed);
            if (i.aclIn) o.push(' ip access-group ' + i.aclIn + ' in');
            if (i.aclOut) o.push(' ip access-group ' + i.aclOut + ' out');
            if (i.kind === 'po') o.push(' switchport mode ' + i.mode);
            Object.keys(i.x || {}).forEach(function (k) { o.push(' ' + i.x[k]); });
            if (i.shut) o.push(' shutdown');
        });
        o.push('!');
        if (g.rip) { o.push('router rip'); g.rip.networks.forEach(function (n) { o.push(' network ' + n.ip); }); g.rip.passive.forEach(function (n) { o.push(' passive-interface ' + n); }); if (g.rip.noSummary) o.push(' no auto-summary'); }
        Object.keys(g.ospf || {}).forEach(function (k) { o.push('router ospf ' + k); g.ospf[k].networks.forEach(function (n) { o.push(' network ' + n.ip + ' ' + n.wc + ' area ' + n.area); }); g.ospf[k].passive.forEach(function (n) { o.push(' passive-interface ' + n); }); });
        if (g.nat) { Object.keys(g.nat.pools || {}).forEach(function (k) { var p = g.nat.pools[k]; o.push('ip nat pool ' + k + ' ' + p.start + ' ' + p.end + ' netmask ' + p.mask); }); g.nat.list.forEach(function (l) { o.push('ip nat inside source list ' + l.acl + (l.pool ? ' pool ' + l.pool + (l.overload ? ' overload' : '') : ' interface ' + l.iface + ' overload')); }); g.nat.static.forEach(function (s) { o.push('ip nat inside source static ' + s.local + ' ' + s.global); }); }
        Object.keys(g.eigrp || {}).forEach(function (k) { o.push('router eigrp ' + k); g.eigrp[k].networks.forEach(function (n) { o.push(' network ' + n.ip + (n.wc ? ' ' + n.wc : '')); }); g.eigrp[k].passive.forEach(function (n) { o.push(' passive-interface ' + n); });  if (g.eigrp[k].noSummary) o.push(' no auto-summary'); });
        if (g.v6) { if (g.v6.on) o.push('ipv6 unicast-routing'); g.v6.routes.forEach(function (r) { o.push('ipv6 route ' + S.v6.fmt(r.net) + '/' + r.len + ' ' + (r.nh ? S.v6.fmt(r.nh) : r.iface)); }); }
        if (g.gw) o.push('ip default-gateway ' + g.gw);
        g.routes.forEach(function (r) { o.push('ip route ' + r.net + ' ' + r.mask + ' ' + (r.nh || r.iface) + (r.ad > 1 ? ' ' + r.ad : '')); });
        Object.keys(g.acls).forEach(function (k) { o.push('ip access-list ' + g.acls[k].type + ' ' + k); g.acls[k].rules.forEach(function (r) { o.push(' ' + r.action + (g.acls[k].type === 'extended' ? ' ' + r.proto : '') + ' ' + specText(r.src) + (r.dst ? ' ' + specText(r.dst) : '') + (r.port ? ' eq ' + r.port : '')); }); });
        Object.keys(g.x || {}).forEach(function (k) { o.push(g.x[k]); });
        if (g.rx) Object.keys(g.rx.x || {}).forEach(function (k) { o.push('! router: ' + g.rx.x[k]); });
        if (g.dx) Object.keys(g.dx.x || {}).forEach(function (k) { o.push('! dhcp: ' + g.dx.x[k]); });
        if (g.banner) o.push('banner motd #' + g.banner + '#');
        Object.keys(g.lines).forEach(function (k) { o.push('line ' + k); g.lines[k].forEach(function (l) { o.push(' ' + l); }); });
        return o.concat('end').join('\n');
    }
    C('priv', 'show running-config', function (c) { return running(c.net, c.d); });
    C('priv', 'show startup-config', function (c) {
        if (!c.d.startup) return 'startup-config is not present';
        var s = JSON.parse(c.d.startup);
        return running(c.net, { type: c.d.type, order: c.d.order, ports: s.ports, ifs: s.ifs || {}, cfg: s.cfg });
    });
    var save = function (c) { c.d.startup = c.net.snapshot(c.d); return 'Building configuration...\n[OK]'; };
    C('priv', 'write', save); C('priv', 'write memory', save); C('priv', 'copy running-config startup-config', save);
    C('priv', 'reload', function (c) { c.net.restore(c.d, c.d.startup); go(c.t, 'user'); return 'System restarted.'; });
    C('user priv', 'show ip interface brief', function (c) {
        return ['Interface              IP-Address      OK? Method Status                Protocol'].concat(c.d.order.concat(Object.keys(c.d.ifs)).map(function (n) {
            var i = c.net.ifByName(c.d, n), up = c.net.ifUp(c.d, i);
            return pad(n, 22) + pad(i.ip || 'unassigned', 15) + 'YES ' + pad(i.ip ? 'manual' : 'unset', 6) + pad(i.shut ? 'administratively down' : up ? 'up' : 'down', 21) + (up ? 'up' : 'down');
        })).join('\n');
    });
    C('user priv', 'show ip route', function (c) {
        c.net.refresh();
        var rs = c.net.routesOf(c.d), def = rs.filter(function (r) { return r.len === 0; })[0];
        return ['Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP', '       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area', '       * - candidate default', '',
            'Gateway of last resort is ' + (def ? (def.nh || def.iface) + ' to network 0.0.0.0' : 'not set'), ''].concat(rs.map(function (r) {
            return pad(r.proto + (r.len === 0 ? '*' : ''), 8) + n2ip(r.net) + '/' + r.len + (r.proto === 'C' || r.proto === 'L' ? ' is directly connected, ' + r.iface : ' [' + r.ad + '/' + r.metric + '] via ' + (r.nh || r.iface));
        })).join('\n');
    });
    C('user priv', 'show vlan brief', function (c) {
        var row = function (v, name, ports) { return pad(v, 4) + pad(name, 32) + pad('active', 9) + ports; };
        return ['VLAN Name                             Status    Ports', '---- -------------------------------- --------- -------------------------------'].concat(Object.keys(c.d.cfg.vlans).map(function (v) {
            return row(v, c.d.cfg.vlans[v], c.d.order.filter(function (n) { var p = c.d.ports[n]; return !p.routed && p.mode === 'access' && p.vlan === +v; }).map(S.shortIf).join(', '));
        }), [row(1002, 'fddi-default', ''), row(1003, 'token-ring-default', ''), row(1004, 'fddinet-default', ''), row(1005, 'trnet-default', '')]).join('\n');
    });
    C('user priv', 'show mac address-table', function (c) { var o = ['Vlan  Mac Address     Port']; Object.keys(c.d.mac).forEach(function (v) { Object.keys(c.d.mac[v]).forEach(function (m) { o.push(pad(v, 5) + pad(m, 15) + S.shortIf(c.d.mac[v][m])); }); }); return o.join('\n'); });
    C('user priv', 'show arp', function (c) { return ['Address          Hardware Addr'].concat(Object.keys(c.d.arp).map(function (k) { return pad(k, 16) + c.d.arp[k]; })).join('\n'); });
    var stats = function (t) { return { min: Math.min.apply(null, t), max: Math.max.apply(null, t), avg: Math.round(t.reduce(function (a, b) { return a + b; }, 0) / t.length) }; };
    C('user priv', 'ping X', function (c, a) {
        if (a[0].indexOf(':') >= 0) return ping6(c, a[0]);
        var dst = IP(a[0]), s = '', times = [];
        for (var i = 1; i <= 5; i++) { var r = c.net.echo(c.d, dst, { seq: i }); s += r.ok ? '!' : r.err === 'unreach' ? 'U' : '.'; if (r.ok) times.push(r.ms); }
        var x = times.length ? stats(times) : null;
        return '\nType escape sequence to abort.\nSending 5, 100-byte ICMP Echos to ' + dst + ', timeout is 2 seconds:\n' + s + '\nSuccess rate is ' + times.length * 20 + ' percent (' + times.length + '/5)' + (x ? ', round-trip min/avg/max = ' + x.min + '/' + x.avg + '/' + x.max + ' ms' : '') + '\n';
    });
    function trace(net, d, dst) {
        var o = ['Tracing route to ' + dst];
        for (var t = 1; t <= 30; t++) {
            var r = net.echo(d, dst, { ttl: t, queue: true });
            o.push('  ' + t + '   ' + (r.ok || r.from ? r.from : '*'));
            if (r.ok || r.err !== 'ttl') break;
        }
        return o.concat('Trace complete.').join('\n');
    }
    C('user priv', 'traceroute X', function (c, a) { return trace(c.net, c.d, IP(a[0])); });

    function words(line) {
        var w = line.trim().split(/\s+/).filter(Boolean);
        for (var i = 0; i < w.length - 1; i++) if (/^(f|fa|fas|fast|fastethernet|g|gi|gig|gigabitethernet|s|se|serial|lo|loopback|vlan)$/i.test(w[i]) && /^\d+\//.test(w[i + 1]) || /^int/i.test(w[i - 1] || '') && /^[a-z]+$/i.test(w[i]) && /^\d/.test(w[i + 1])) w.splice(i, 2, w[i] + w[i + 1]);
        return w;
    }
    var lit = function (p) { return p !== 'X' && p !== '*'; };
    function fits(c, w, partial) {
        var star = c.p[c.p.length - 1] === '*';
        if (!partial && (star ? w.length < c.p.length : w.length !== c.p.length)) return false;
        if (partial && !star && w.length > c.p.length) return false;
        return w.every(function (t, i) { var p = i < c.p.length ? c.p[i] : '*'; return !lit(p) || p.indexOf(t.toLowerCase()) === 0; });
    }
    function next(mode, line) {
        var w = words(line), typing = /\s$/.test(line) || !line ? '' : w.pop(), seen = {};
        if (mode !== 'user' && mode !== 'priv' && w[0] === 'do') { w.shift(); mode = 'priv'; }
        cmds.forEach(function (c) { if (c.modes.indexOf(mode) >= 0 && fits(c, w, true) && c.p.length > w.length) { var p = c.p[w.length]; if (!lit(p) || p.indexOf(typing.toLowerCase()) === 0) seen[lit(p) ? p : '<giá trị>'] = 1; } });
        return { typing: typing, list: Object.keys(seen).sort() };
    }
    function pc(net, d, line) {
        var w = line.trim().split(/\s+/), k = w[0].toLowerCase(), p = d.ports[d.order[0]];
        if (!k) return '';
        if (k === 'ipconfig') {
            if (w[1] === '/renew') { if (!net.dhcpRequest(d)) return 'DHCP request failed.'; }
            var row = function (k, v) { while (k.length < 34) k += k.length % 2 ? ' ' : '.'; return '   ' + k + ': ' + v; };
            return ['', 'FastEthernet0 Connection:(default port)', ''].concat(w[1] === '/all' ? [row('Physical Address', p.mac.toUpperCase())] : [],
                [row('IPv4 Address', p.ip || '0.0.0.0'), row('Subnet Mask', p.mask || '0.0.0.0'), row('Default Gateway', d.gw || '0.0.0.0')], w[1] === '/all' ? [row('DNS Servers', d.dns || '0.0.0.0')] : [], ['']).join('\n');
        }
        if (k === 'arp') return Object.keys(d.arp).map(function (a) { return pad(a, 16) + d.arp[a]; }).join('\n') || 'No ARP Entries Found';
        if (k === 'ipv6config') return '\nFastEthernet0 Connection:(default port)\n\n   Link-local IPv6 Address.........: ' + S.v6.fmt(S.v6.linkLocal(p.mac)) + '\n   IPv6 Address....................: ' + (p.ip6 ? S.v6.fmt(p.ip6.a) + '/' + p.ip6.len : '::') + '\n   Default Gateway.................: ' + (p.gw6 ? S.v6.fmt(p.gw6) : '::') + '\n';
        if (k === 'ping' && (w[1] || '').indexOf(':') >= 0) {
            var a6 = S.v6.parse(w[1]); if (!a6) return 'Invalid IPv6 address.';
            var good = net.ping6(d, a6), n6 = good ? 4 : 0, to = S.v6.fmt(a6);
            return ['', 'Pinging ' + to + ' with 32 bytes of data:', ''].concat([1, 2, 3, 4].map(function () { return good ? 'Reply from ' + to + ': bytes=32 time<1ms' : 'Request timed out.'; }), ['', 'Ping statistics for ' + to + ':', '    Packets: Sent = 4, Received = ' + n6 + ', Lost = ' + (4 - n6) + ' (' + (4 - n6) * 25 + '% loss),', '']).join('\n');
        }
        if ((k === 'ping' || k === 'tracert') && ip2n(w[1]) === null) return 'Cần địa chỉ IP: ' + k + ' 192.168.1.1';
        if (k === 'tracert') return trace(net, d, w[1]);
        if (k === 'ping') {
            var o = ['', 'Pinging ' + w[1] + ' with 32 bytes of data:', ''], ok = 0, times = [];
            for (var i = 1; i <= 4; i++) { var r = net.echo(d, w[1], { seq: i }); if (r.ok) { ok++; times.push(r.ms); } o.push(r.ok ? 'Reply from ' + r.from + ': bytes=32 time=' + (r.ms || '<1') + 'ms TTL=' + r.ttl : r.err === 'unreach' ? 'Reply from ' + r.from + ': Destination host unreachable.' : r.err === 'ttl' ? 'Reply from ' + r.from + ': TTL expired in transit.' : 'Request timed out.'); }
            o.push('', 'Ping statistics for ' + w[1] + ':', '    Packets: Sent = 4, Received = ' + ok + ', Lost = ' + (4 - ok) + ' (' + (4 - ok) * 25 + '% loss),');
            if (ok) { var x = stats(times); o.push('Approximate round trip times in milli-seconds:', '    Minimum = ' + x.min + 'ms, Maximum = ' + x.max + 'ms, Average = ' + x.avg + 'ms'); }
            return o.concat('').join('\n');
        }
        return 'Lệnh: ipconfig [/all|/renew], ping <ip>, tracert <ip>, arp -a';
    }
    // ---------- lệnh bổ sung ----------
    var UP = 'user priv';
    var ifList = function (d) { return d.order.concat(Object.keys(d.ifs)); };
    var ifc = function (d, n) { return d.ports[n] || d.ifs[n]; };
    var findIf = function (d, t) { var n = ifName(t); if (!ifc(d, n)) throw "Invalid input: không có cổng " + t; return n; };
    var isUp = function (c, n) { var p = c.d.ports[n]; return p ? c.net.portUp(c.d, n) : !c.d.ifs[n].shut; };
    function ifText(c, n) {
        var i = ifc(c.d, n), st = i.shut ? 'administratively down' : isUp(c, n) ? 'up' : 'down';
        return [n + ' is ' + st + ', line protocol is ' + (st === 'up' ? 'up' : 'down'), i.mac ? '  Hardware address is ' + i.mac : null, i.desc ? '  Description: ' + i.desc : null,
            i.ip ? '  Internet address is ' + i.ip + '/' + S.maskLen(i.mask) : null,
            '  MTU 1500 bytes, BW ' + (i.bw || (/^Serial/.test(n) ? 1544 : /^Gig/.test(n) ? 1000000 : 100000)) + ' Kbit'].filter(Boolean).join('\n');
    }
    C(UP, 'show interfaces', function (c) { return ifList(c.d).map(function (n) { return ifText(c, n); }).join('\n'); });
    C(UP, 'show interfaces X', function (c, a) { return ifText(c, findIf(c.d, a[0])); });
    var swOnly = function (c) { if (c.d.type !== 'switch') throw 'Lệnh chỉ dùng trên switch'; };
    var phys = function (c) { return c.d.order.filter(function (n) { return !c.d.ports[n].routed; }); };
    C(UP, 'show interfaces status', function (c) {
        swOnly(c); return ['Port        Name            Status       Vlan       Duplex  Speed'].concat(c.d.order.map(function (n) { var p = c.d.ports[n];
            return pad(S.shortIf(n), 12) + pad((p.desc || '').slice(0, 15), 16) + pad(p.shut ? 'disabled' : isUp(c, n) ? 'connected' : 'notconnect', 13) + pad(p.mode === 'trunk' ? 'trunk' : p.routed ? 'routed' : String(p.vlan), 11) + pad(p.duplex || 'auto', 8) + (p.speed || 'auto'); })).join('\n');
    });
    C(UP, 'show interfaces trunk', function (c) {
        swOnly(c); return ['Port        Mode    Status      Native vlan  Vlans allowed'].concat(phys(c).filter(function (n) { return c.d.ports[n].mode === 'trunk'; }).map(function (n) { var p = c.d.ports[n];
            return pad(S.shortIf(n), 12) + pad('on', 8) + pad(isUp(c, n) ? 'trunking' : 'down', 12) + pad(String(p.native), 13) + (p.allowed ? [].concat(p.allowed).join(',') : '1-4094'); })).join('\n');
    });
    var peers = function (c) {
        return c.d.order.map(function (n) { var l = c.net.link(c.d.id, n); if (!l || !isUp(c, n)) return null; var q = c.net.peerOf(l, c.d.id, n), o = c.net.devs[q.dev]; return (o.type === 'router' || o.type === 'switch') ? { local: n, port: q.port, d: o } : null; }).filter(Boolean);
    };
    C(UP, 'show cdp neighbors', function (c) {
        return ['Capability Codes: R - Router, S - Switch', '', 'Device ID    Local Intrfce   Capability  Platform    Port ID'].concat(peers(c).map(function (x) {
            return pad(x.d.cfg.hostname, 13) + pad(S.shortIf(x.local), 16) + pad(x.d.type === 'router' ? 'R' : 'S', 12) + pad(x.d.model, 12) + S.shortIf(x.port); })).join('\n');
    });
    C(UP, 'show cdp neighbors detail', function (c) {
        return peers(c).map(function (x) { var ip = x.d.ports[x.port].ip; return '-------------------------\nDevice ID: ' + x.d.cfg.hostname + (ip ? '\nIP address: ' + ip : '') + '\nPlatform: cisco ' + x.d.model + '\nInterface: ' + x.local + ',  Port ID (outgoing port): ' + x.port; }).join('\n');
    });
    C(UP, 'show version', function (c) {
        var k = {}; c.d.order.forEach(function (n) { var t = n.replace(/[\d\/].*$/, ''); k[t] = (k[t] || 0) + 1; });
        return ['Cisco IOS Software (mô phỏng), ' + c.d.model, c.d.cfg.hostname + ' uptime is ' + Math.floor((Date.now() - born) / 60000) + ' minutes'].concat(Object.keys(k).map(function (t) { return k[t] + ' ' + t + ' interface(s)'; }), ['Configuration register is 0x2102']).join('\n');
    });
    var born = Date.now(), skew = 0;
    C(UP, 'show clock', function () { return new Date(Date.now() + skew).toString().replace(/ \(.*/, ''); });
    C('priv', 'clock set X X X X', function (c, a) { var t = Date.parse(a[1] + ' ' + a[2] + ' ' + a[3] + ' ' + a[0]); if (isNaN(t)) throw 'Cú pháp: clock set hh:mm:ss <ngày> <tháng> <năm>'; skew = t - Date.now(); });
    C(UP, 'show history', function (c) { return c.t.hist.slice(-20).map(function (l) { return '  ' + l; }).join('\n'); });
    C(UP, 'show users', function () { return '    Line       User       Host(s)              Idle\n*  0 con 0                idle                 00:00:00'; });
    C(UP, 'show flash', function (c) { return 'System flash directory:\n  1   ' + c.d.model.toLowerCase() + '-ios.bin (mô phỏng)\n  2   ' + (c.d.startup ? 'startup-config' : '(chưa có startup-config)'); });
    C(UP, 'show controllers X', function (c, a) {
        var n = findIf(c.d, a[0]); if (!/^Serial/.test(n)) throw 'Chỉ dùng cho cổng Serial';
        var l = c.net.link(c.d.id, n); if (!l) return 'Interface ' + n + '\nNo cable';
        var end = l.dce === 'a' ? l.a : l.b, dce = end.dev === c.d.id && end.port === n;
        return 'Interface ' + n + '\n' + (dce ? 'DCE V.35, clock rate ' + (c.d.ports[n].clock || 'chưa đặt') : 'DTE V.35 TX and RX clocks detected');
    });
    C(UP, 'show ip protocols', function (c) {
        var g = c.d.cfg, o = [];
        if (g.rip) o.push('Routing Protocol is "rip"', '  Routing for Networks:'), g.rip.networks.forEach(function (n) { o.push('    ' + n.ip); });
        ['ospf', 'eigrp'].forEach(function (p) { Object.keys(g[p] || {}).forEach(function (k) { o.push('Routing Protocol is "' + p + ' ' + k + '"', '  Routing for Networks:'); g[p][k].networks.forEach(function (n) { o.push('    ' + n.ip + (n.wc ? ' ' + n.wc : '') + (n.area != null ? ' area ' + n.area : '')); }); }); });
        return o.join('\n');
    });
    C(UP, 'show access-lists', function (c) {
        return Object.keys(c.d.cfg.acls).map(function (k) { var x = c.d.cfg.acls[k]; return (x.type === 'standard' ? 'Standard' : 'Extended') + ' IP access list ' + k + '\n' + x.rules.map(function (r, i) {
            return '    ' + (i + 1) * 10 + ' ' + r.action + ' ' + (x.type === 'extended' ? (r.proto || 'ip') + ' ' + specText(r.src) + ' ' + specText(r.dst) + (r.port ? ' eq ' + r.port : '') : specText(r.src)); }).join('\n'); }).join('\n');
    });
    C(UP, 'show ip dhcp binding', function (c) { return ['IP address       Hardware address'].concat(Object.keys(c.d.bindings).map(function (m) { return pad(c.d.bindings[m], 17) + m; })).join('\n'); });
    C(UP, 'show ip dhcp pool', function (c) { return Object.keys(c.d.cfg.pools).map(function (k) { var p = c.d.cfg.pools[k]; return 'Pool ' + k + ':\n  Network: ' + (p.network || '-') + ' ' + (p.mask || '') + '\n  Default router: ' + (p.gw || '-') + '\n  DNS server: ' + (p.dns || '-'); }).join('\n'); });
    C(UP, 'show vlan', function (c) { swOnly(c); return exec(c.net, c.d, { mode: 'priv', ifs: [], hist: [] }, 'show vlan brief'); });
    C('priv', 'show running-config interface X', function (c, a) {
        var n = findIf(c.d, a[0]), all = running(c.net, c.d).split('\n'), i = all.indexOf('interface ' + n), out = [];
        for (var k = i; k >= 0 && k < all.length && all[k] !== '!'; k++) out.push(all[k]);
        return out.join('\n');
    });

    // cấu hình
    var startup = function (c) { if (!c.d.startup) throw 'startup-config is not present'; c.net.restore(c.d, c.d.startup); c.net.dirty = true; return 'Destination filename [running-config]?\n[OK]'; };
    C('priv', 'copy startup-config running-config', startup);
    var erase = function (c) { c.d.startup = null; return 'Erasing the nvram filesystem...\n[OK]\nErase of nvram: complete'; };
    C('priv', 'erase startup-config', erase); C('priv', 'write erase', erase);
    C('priv', 'clear mac address-table', function (c) { c.d.mac = {}; }); C('priv', 'clear mac address-table dynamic', function (c) { c.d.mac = {}; });
    C('priv', 'clear arp-cache', function (c) { c.d.arp = {}; });
    C(CONF, 'enable password X', function (c, a) { c.d.cfg.enpass = a[0]; });
    C(CONF, 'no enable password', function (c) { delete c.d.cfg.enpass; });
    C(CONF, 'service password-encryption', function (c) { c.d.cfg.encrypt = true; });
    C(CONF, 'no service password-encryption', function (c) { delete c.d.cfg.encrypt; });
    C(CONF, 'ip domain-name X', function (c, a) { c.d.cfg.domain = a[0]; });
    C(CONF, 'username X password X', function (c, a) { (c.d.cfg.users = c.d.cfg.users || {})[a[0]] = ['password', a[1]]; });
    C(CONF, 'username X secret X', function (c, a) { (c.d.cfg.users = c.d.cfg.users || {})[a[0]] = ['secret', a[1]]; });
    C(CONF, 'no username X', function (c, a) { delete (c.d.cfg.users || {})[a[0]]; });
    C(CONF, 'ip host X X', function (c, a) { (c.d.cfg.hosts = c.d.cfg.hosts || {})[a[0]] = IP(a[1]); });
    C(CONF, 'no ip host X', function (c, a) { delete (c.d.cfg.hosts || {})[a[0]]; });
    C(UP, 'show hosts', function (c) { var h = c.d.cfg.hosts || {}; return ['Host                     Address(es)'].concat(Object.keys(h).map(function (k) { return pad(k, 25) + h[k]; })).join('\n'); });
    C(CONF, 'no hostname', function (c) { c.d.cfg.hostname = c.d.type === 'router' ? 'Router' : 'Switch'; });
    C(CONF, 'no banner motd', function (c) { c.d.cfg.banner = null; });
    C(CONF, 'no router rip', function (c) { c.d.cfg.rip = null; });
    C(CONF, 'no router ospf X', function (c, a) { delete (c.d.cfg.ospf || {})[a[0]]; });
    C(CONF, 'no router eigrp X', function (c, a) { delete (c.d.cfg.eigrp || {})[a[0]]; });
    C(CONF, 'no ip dhcp pool X', function (c, a) { delete c.d.cfg.pools[a[0]]; });
    C(CONF, 'no ip access-list X X', function (c, a) { delete c.d.cfg.acls[a[1]]; });
    C('if', 'speed X', function (c, a) { if (!/^(10|100|1000|auto)$/.test(a[0])) throw '10 | 100 | 1000 | auto'; each(c, function (i) { i.speed = a[0]; }); });
    C('if', 'duplex X', function (c, a) { if (!/^(auto|full|half)$/.test(a[0])) throw 'auto | full | half'; each(c, function (i) { i.duplex = a[0]; }); });
    C('if', 'bandwidth X', function (c, a) { var v = NUM(a[0], 1, 10000000); each(c, function (i) { i.bw = v; }); });
    C('if', 'no bandwidth', function (c) { each(c, function (i) { delete i.bw; }); });
    C('if', 'no clock rate', function (c) { each(c, function (i) { i.clock = null; }); });

    var SUFFIX = { user: '>', priv: '#', config: '(config)#', if: '(config-if)#', line: '(config-line)#', router: '(config-router)#', vlan: '(config-vlan)#', dhcp: '(dhcp-config)#', acl: '(config-nacl)#' };
    function exec(net, d, t, line) {
        if (S.isHost(d)) return pc(net, d, line);
        var pipe = !t.ask && /^(.*?)\s*\|\s*(include|exclude|begin|section|i|e|b|s)\s+(.+)$/i.exec(line);      // show ... | include/exclude/begin/section
        if (pipe) {
            var res = exec(net, d, t, pipe[1]), kind = pipe[2].charAt(0).toLowerCase(), has = function (l) { return l.indexOf(pipe[3]) >= 0; }, rows = res.split('\n');
            if (/^\s*(\^|%)/.test(res)) return res;
            if (kind === 'i') return rows.filter(has).join('\n');
            if (kind === 'e') return rows.filter(function (l) { return !has(l); }).join('\n');
            if (kind === 'b') { var at0 = rows.findIndex(has); return at0 < 0 ? '' : rows.slice(at0).join('\n'); }
            var on = false; return rows.filter(function (l) { if (!/^\s/.test(l)) on = has(l); return on; }).join('\n');
        }
        if (t.ask === 'conf') {
            t.ask = null;
            if (!/^\s*(t(e(r(m(i(n(a(l)?)?)?)?)?)?)?)?\s*$/i.test(line)) return '?Must be "terminal"';
            t.mode = 'config'; return 'Enter configuration commands, one per line.  End with CNTL/Z.';
        }
        if (t.ask) { t.ask = null; if (line !== (d.cfg.secret || d.cfg.enpass)) return '% Bad secrets'; t.mode = 'priv'; return ''; }
        var w = words(line); if (!w.length) return '';
        if (/\?$/.test(line)) return next(t.mode, line.slice(0, -1)).list.join('  ') || '<cr>';
        var mode = t.mode, isDo = mode !== 'user' && mode !== 'priv' && w[0] === 'do';
        if (isDo) { w.shift(); mode = 'priv'; }
        if (/^(ping|tr)/i.test(w[0]) && w[1] && d.cfg.hosts && d.cfg.hosts[w[1]]) w[1] = d.cfg.hosts[w[1]];
        var find = function (m) { return cmds.filter(function (c) { return c.modes.indexOf(m) >= 0 && fits(c, w); }); };
        var hit = find(mode);
        if (!hit.length && !isDo && CONF.split(' ').indexOf(mode) > 0) { hit = find('config'); if (hit.length) t.mode = 'config'; }
        var score = function (c) { return c.p.reduce(function (n, p, i) { return n + (lit(p) ? (p === (w[i] || '').toLowerCase() ? 3 : 2) : p === 'X' ? 1 : 0); }, 0); };
        hit.sort(function (a, b) { return score(b) - score(a); });
        if (!hit.length) {
            var some = function (k) { return cmds.some(function (c) { return c.modes.indexOf(mode) >= 0 && fits(c, w.slice(0, k), true); }); };
            var k = 0; while (k < w.length && some(k + 1)) k++;
            if (k === w.length) return '% Incomplete command.';
            var at = Math.max(0, line.indexOf(w[k]));
            return new Array(S.cli.prompt(d, t).length + at + 1).join(' ') + "^\n% Invalid input detected at '^' marker.";
        }
        if (hit[1] && score(hit[1]) === score(hit[0])) return '% Ambiguous command: "' + line.trim() + '"';
        var c = hit[0], args = [];
        c.p.forEach(function (p, i) { if (p === 'X') args.push(w[i]); else if (p === '*') args = args.concat(w.slice(i)); });
        if (args.some(function (x) { return x in {}; })) return '% Invalid input detected.';
        try { return c.fn({ net: net, d: d, t: t }, args, w.join(' ')) || ''; }
        catch (e) { if (typeof e !== 'string') throw e; return '% ' + e; }
        finally { net.dirty = true; }
    }
    S.cli = { add: C, exec: exec, next: next, running: running, prompt: function (d, t) { return S.isHost(d) ? 'C:\\>' : t.ask === 'conf' ? 'Configuring from terminal, memory, or network [terminal]? ' : t.ask ? 'Password:' : d.cfg.hostname + SUFFIX[t.mode]; }, term: function () { return { mode: 'user', ifs: [], out: '', hist: [] }; } };
    if (typeof module !== 'undefined' && module.exports) module.exports = S;
})(typeof window !== 'undefined' ? window : globalThis);
