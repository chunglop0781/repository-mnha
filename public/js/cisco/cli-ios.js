/* Lệnh IOS bổ sung. Lệnh qua keep() chỉ LƯU cấu hình (hiện trong show), chưa tác động gói tin. */
(function (S) {
    var C = S.cli.add, CONF = 'config if line router vlan dhcp acl', UP = 'user priv';
    var bad = function () { throw "Invalid input detected."; };
    var targets = function (c) {
        if (c.t.mode === 'if') return c.t.ifs.map(function (n) { return c.d.ports[n] || c.d.ifs[n]; });
        if (c.t.mode === 'router') return [c.d.cfg.rx = c.d.cfg.rx || {}];
        if (c.t.mode === 'dhcp') return [c.d.cfg.dx = c.d.cfg.dx || {}];
        return [c.d.cfg];
    };
    // pat: từ chữ thường cố định, X = 1 tham số. n = số từ đầu làm khoá (lệnh sau ghi đè lệnh trước)
    function keep(mode, pat, n, ok) {
        C(mode, pat, function (c, a, line) {
            if (ok && !ok(a)) bad();
            var w = pat.split(' ').map(function (p, i) { return p === 'X' ? line.split(' ')[i] : p; }), k = w.slice(0, n).join(' ');
            targets(c).forEach(function (o) { (o.x = o.x || {})[k] = w.join(' '); });
        });
        var head = pat.split(' ').slice(0, n);
        C(mode, 'no ' + head.join(' '), function (c, a, line) {
            var typed = line.split(' ').slice(1), k = head.map(function (p, i) { return p === 'X' ? typed[i] : p; }).join(' ');
            targets(c).forEach(function (o) { Object.keys(o.x || {}).forEach(function (y) { if (y === k || y.indexOf(k + ' ') === 0) delete o.x[y]; }); });
        });
    }
    var num = function (a) { return /^\d+$/.test(a[0]); };
    var int = function (v, lo, hi) { return /^\d+$/.test(v) && +v >= lo && +v <= hi; };
    var ip = function (v) { var p = String(v).split('.'); return p.length === 4 && p.every(function (x) { return int(x, 0, 255); }); };
    keep('config', 'clock timezone X X', 2);
    keep('line', 'exec-timeout X X', 1, num);
    keep('if', 'ipv6 enable', 2);
    keep('if', 'ipv6 address X link-local', 4, function (a) { return /^fe[89ab]/i.test(a[0]); });
    keep('if', 'ip helper-address X', 2, function (a) { return ip(a[0]); });
    keep('router', 'router-id X', 1);
    keep('router', 'default-information originate', 1);
    keep('dhcp', 'domain-name X', 1);
    keep('dhcp', 'lease X', 1, num);
    keep('config', 'username X privilege X secret X', 2);
    keep('config', 'username X secret X', 2);
    keep('config', 'crypto key generate rsa', 4);
    keep('config', 'crypto key generate rsa modulus X', 4, function (a) { return int(a[0], 360, 4096); });
    keep('config', 'ip ssh version X', 3, num);
    keep('if', 'standby X ip X', 3, function (a) { return int(a[0], 0, 255) && ip(a[1]); });
    keep('if', 'standby X priority X', 3, function (a) { return int(a[0], 0, 255) && int(a[1], 0, 255); });
    keep('if', 'standby X preempt', 3, function (a) { return int(a[0], 0, 255); });
    keep('config', 'spanning-tree mode X', 2, function (a) { return /^(pvst|rapid-pvst)$/.test(a[0]); });
    keep('if', 'spanning-tree portfast', 2);
    keep('if', 'spanning-tree bpduguard X', 2);
    keep('if', 'switchport mode dynamic X', 3, function (a) { return /^(auto|desirable)$/.test(a[0]); });
    keep('if', 'switchport port-security', 2);
    keep('if', 'switchport port-security maximum X', 3, function (a) { return int(a[0], 1, 8192); });
    keep('if', 'switchport port-security violation X', 3, function (a) { return /^(shutdown|restrict|protect)$/.test(a[0]); });
    keep('if', 'switchport port-security mac-address sticky', 3);
    keep('if', 'channel-group X mode X', 1, function (a) { return int(a[0], 1, 48) && /^(active|passive|desirable|auto|on)$/.test(a[1]); });

    var each = function (c, fn) { c.t.ifs.forEach(function (n) { fn(c.d.ports[n] || c.d.ifs[n]); }); };
    var range = function (s) { var r = []; s.split(',').forEach(function (p) { var m = p.split('-'), e = +m[m.length - 1]; if (!/^\d+(-\d+)?$/.test(p) || e > 4094) bad(); for (var i = +m[0]; i <= e; i++) r.push(i); }); return r; };
    C('if', 'switchport trunk allowed vlan add X', function (c, a) { var v = range(a[0]); each(c, function (i) { if (i.allowed) i.allowed = i.allowed.concat(v.filter(function (x) { return i.allowed.indexOf(x) < 0; })); }); });
    C('if', 'switchport trunk allowed vlan remove X', function (c, a) { var v = range(a[0]); each(c, function (i) { i.allowed = (i.allowed || range('1-4094')).filter(function (x) { return v.indexOf(x) < 0; }); }); });
    C('if', 'switchport trunk allowed vlan none', function (c) { each(c, function (i) { i.allowed = []; }); });

    var run = function (c, cmd) { return S.cli.exec(c.net, c.d, { mode: 'priv', ifs: [], hist: [] }, cmd); };
    var grep = function (c, re) {      // chỉ in khối interface/router có dòng khớp
        var head = '', out = [];
        run(c, 'show running-config').split('\n').forEach(function (l) {
            if (/^\S/.test(l)) head = l;
            if (!re.test(l) || /^interface/.test(l)) return;
            if (l !== head && head && out.indexOf(head) < 0) out.push(head);
            out.push(l);
        });
        return out.join('\n');
    };
    [['show ip arp', 'show arp'], ['show ip access-lists', 'show access-lists']].forEach(function (p) { C(UP, p[0], function (c) { return run(c, p[1]); }); });
    C(UP, 'show ip interface', function (c) { return run(c, 'show ip interface brief'); });
    [['rip', 'R'], ['ospf', 'O'], ['eigrp', 'D']].forEach(function (p) {
        C(UP, 'show ip route ' + p[0], function (c) { return run(c, 'show ip route').split('\n').filter(function (l) { return l.indexOf(p[1] + ' ') === 0; }).join('\n'); });
    });
    C('priv', 'show standby', function (c) { return grep(c, /^interface| standby /); });
    C('priv', 'show standby brief', function (c) { return grep(c, /^interface| standby /); });
    C('priv', 'show port-security', function (c) { return grep(c, /^interface| port-security/); });
    C('priv', 'show etherchannel summary', function (c) { return grep(c, /^interface| channel-group /); });
    C('line', 'login', function (c) { var l = c.d.cfg.lines; (l[c.t.line] = l[c.t.line] || []).push('login'); });
    var names = function (c) { return c.d.order.concat(Object.keys(c.d.ifs)); };
    var up = function (c, n) { c.net.refresh(); var l = run(c, 'show ip interface brief').split('\n').filter(function (r) { return r.indexOf(n + ' ') === 0; })[0]; return l || n; };
    C(UP, 'show interfaces description', function (c) { return ['Interface | Status / Description'].concat(names(c).map(function (n) { var i = c.d.ports[n] || c.d.ifs[n]; return S.shortIf(n) + '  ' + (i.shut ? 'admin down' : 'enabled') + '  ' + (i.desc || ''); })).join('\n'); });
    C(UP, 'show interfaces switchport', function (c) {
        if (c.d.type !== 'switch') throw 'Chỉ có trên switch';
        return c.d.order.map(function (n) { var p = c.d.ports[n]; return 'Name: ' + S.shortIf(n) + '\nAdministrative Mode: ' + p.mode + '\nAccess Mode VLAN: ' + p.vlan + '\nTrunking Native Mode VLAN: ' + p.native + '\nTrunking VLANs Enabled: ' + (p.allowed ? p.allowed.join(',') || 'NONE' : 'ALL'); }).join('\n\n');
    });
    var ospf = function (c) { return grep(c, /^router ospf| network .* area |router-id/); };
    C(UP, 'show ip ospf', ospf);
    C(UP, 'show ip ospf database', function () { return '% Chưa mô phỏng cơ sở dữ liệu LSA.'; });
    C('priv', 'show port-security interface X', function (c, a) { return grep({ net: c.net, d: c.d }, /^interface| port-security/) || 'Port Security: Disabled (' + a[0] + ')'; });
    C('priv', 'show port-security address', function () { return 'Vlan    Mac Address    Type    Ports\n(chưa mô phỏng học MAC sticky)'; });
    C(UP, 'show ip dhcp conflict', function () { return 'IP address        Detection method   Detection time'; });
    C('priv', 'clear ip dhcp binding *', function (c) { c.d.bindings = {}; });
    C('priv', 'show logging', function () { return 'Syslog logging: enabled (mô phỏng, không lưu bản ghi)'; });
    C('priv', 'show file systems', function () { return 'Size(b)     Free(b)     Type   Flags  Prefixes\n          -           -  flash  rw     flash:\n          -           -  nvram  rw     nvram:'; });
    C(UP, 'show cdp interface', function (c) { return names(c).filter(function (n) { return c.d.ports[n] && !c.d.ports[n].shut; }).map(function (n) { return n + ' is up\n  Sending CDP packets every 60 seconds'; }).join('\n'); });
    var l3 = function (c) { c.net.refresh(); return run(c, 'show ip interface brief'); };
    C(UP, 'show ip ospf interface', function (c) { return ospf(c) + '\n' + l3(c); });
    C(UP, 'show ip ospf neighbor', function (c) { return '% Chưa mô phỏng bảng láng giềng OSPF; xem tuyến bằng show ip route ospf.'; });
    C(UP, 'show ip eigrp topology', function (c) { return run(c, 'show ip route eigrp'); });
    C(UP, 'show ip nat statistics', function (c) { var g = c.d.cfg.nat || {}; return 'Total active translations: ' + (c.d.nat || []).length + ' (static: ' + (g.static || []).length + ')'; });
    C(UP, 'logout', function (c) { c.t.mode = 'user'; });
})(typeof window !== 'undefined' ? window.CiscoSim || window.S : require('./cli.js'));
