/* Chấm bài .pka: so sơ đồ đang làm với bảng đáp án (COMPARISONS) lưu trong file.
   Kết quả mỗi mục: true / false / null (trình mô phỏng chưa chấm được, không tính vào %). */
(function (root) {
    'use strict';
    var S = root.CiscoSim;

    // MD5 (cho "enable secret 5 $1$...")
    var K = [], SH = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21], i;
    for (i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
    function md5(bytes) {
        var n = bytes.length, len = ((n + 8 >> 6) + 1) * 16, w = new Int32Array(len), j;
        for (j = 0; j < n; j++) w[j >> 2] |= bytes[j] << (j % 4 * 8);
        w[n >> 2] |= 128 << (n % 4 * 8); w[len - 2] = n * 8;
        var h = [1732584193, -271733879, -1732584194, 271733878];
        for (var p = 0; p < len; p += 16) {
            var a = h[0], b = h[1], c = h[2], d = h[3];
            for (j = 0; j < 64; j++) {
                var r = j >> 4, f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d);
                var g = r === 0 ? j : r === 1 ? (5 * j + 1) % 16 : r === 2 ? (3 * j + 5) % 16 : (7 * j) % 16;
                var x = (a + f + K[j] + w[p + g]) | 0, s = SH[r * 4 + j % 4];
                a = d; d = c; c = b; b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
            }
            h = [(h[0] + a) | 0, (h[1] + b) | 0, (h[2] + c) | 0, (h[3] + d) | 0];
        }
        var out = [];
        for (j = 0; j < 16; j++) out.push((h[j >> 2] >>> (j % 4 * 8)) & 255);
        return out;
    }
    function utf8(s) { return Array.from(new TextEncoder().encode(s)); }
    function md5crypt(pass, salt) {
        var pw = utf8(pass), sl = utf8(salt), alt = md5(pw.concat(sl, pw)), m = pw.concat(utf8('$1$'), sl), j;
        for (j = pw.length; j > 0; j -= 16) m = m.concat(alt.slice(0, Math.min(16, j)));
        for (j = pw.length; j; j >>= 1) m.push(j & 1 ? 0 : pw[0]);
        var h = md5(m);
        for (j = 0; j < 1000; j++) {
            var t = j & 1 ? pw.slice() : h.slice();
            if (j % 3) t = t.concat(sl);
            if (j % 7) t = t.concat(pw);
            h = md5(t.concat(j & 1 ? h : pw));
        }
        var A = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', out = '';
        var put = function (v, n) { while (n--) { out += A[v & 63]; v >>>= 6; } };
        [[0, 6, 12], [1, 7, 13], [2, 8, 14], [3, 9, 15], [4, 10, 5]].forEach(function (q) { put((h[q[0]] << 16) | (h[q[1]] << 8) | h[q[2]], 4); });
        put(h[11], 2);
        return '$1$' + salt + '$' + out;
    }
    var T7 = 'dsfd;kfoA,.iyewrkldJKDHSUBsgvca69834ncxv9873254k;fg87';
    function type7(s) {
        if (!/^\d\d([0-9A-F]{2})+$/i.test(s)) return null;
        var seed = +s.slice(0, 2), out = '';
        for (var j = 2; j < s.length; j += 2) out += String.fromCharCode(parseInt(s.substr(j, 2), 16) ^ T7.charCodeAt((seed + j / 2 - 1) % T7.length));
        return out;
    }
    // Đáp án có thể là chữ thường, MD5 hoặc type 7
    function samePass(mine, want) {
        if (mine == null) return false;
        want = want.replace(/^[57] /, '');
        var m = /^\$1\$([^$]+)\$/.exec(want);
        if (m) return mine === want || md5crypt(mine, m[1]) === want;
        return mine === want || type7(want) === mine;
    }

    var v6 = function (s) { var a = S.v6.parse(String(s).replace(/\/\d+$/, '')); return a || String(s).toLowerCase(); };
    var norm = function (s) { return String(s).trim().replace(/\s+/g, ' ').toLowerCase(); };
    function byName(net, n) { return Object.keys(net.devs).map(function (k) { return net.devs[k]; }).find(function (d) { return d.name === n; }); }

    // running-config của sơ đồ đang làm, dạng tập "lệnh cha|lệnh con"
    function config(net, d) {
        var t = S.cli.term(); t.mode = 'priv';
        var lines = S.cli.exec(net, d, t, 'show running-config').split('\n'), set = [], top = '';
        lines.forEach(function (l) {
            if (!l.trim() || l.trim() === '!') return;
            if (l[0] !== ' ') { top = norm(l); set.push({ top: '', line: top }); }
            else set.push({ top: top, line: norm(l) });
        });
        return set;
    }
    function lineCheck(net, d, id, value) {
        if (S.isHost(d)) return false;
        var line = norm(value), full = norm(id), top = full.length > line.length && full.slice(-line.length) === line ? full.slice(0, -line.length).trim() : '';
        var m = /^enable (secret|password)(?: level \d+)? (.+)$/.exec(line);
        if (m) return samePass(m[1] === 'secret' ? d.cfg.secret : d.cfg.enpass, value.trim().replace(/^enable (secret|password) /i, ''));
        var all = config(net, d);
        return all.some(function (c) { return c.line === line && (!top || c.top === top || c.top.replace(/^line con(sole)?/, 'line con') === top.replace(/^line con(sole)?/, 'line con')); });
    }

    // router-id đặt tay; không đặt thì như IOS: IP lớn nhất của Loopback, rồi tới các cổng đang bật
    function routerId(d, o) {
        var set = null; Object.keys(o.x || {}).forEach(function (k) { var m = /^router-id (\S+)/i.exec(o.x[k]); if (m) set = m[1]; });
        if (set) return set;
        var top = function (list) { return list.filter(function (i) { return i.ip && !i.shut; }).map(function (i) { return i.ip; }).sort(function (a, b) { return S.ip2n(b) - S.ip2n(a); })[0]; };
        var ifs = Object.keys(d.ifs).map(function (k) { return d.ifs[k]; });
        return top(ifs.filter(function (i) { return i.kind === 'lo'; })) || top(ifs.concat(d.order.map(function (n) { return d.ports[n]; }))) || '';
    }
    function lineCfg(d, re) { var out = null; Object.keys(d.cfg.lines).forEach(function (k) { if (re.test(k)) out = (out || []).concat(d.cfg.lines[k]); }); return out || []; }
    function arg(lines, re) { var r = null; lines.forEach(function (l) { var m = re.exec(l.trim()); if (m) r = m[1]; }); return r; }

    function portCheck(net, d, p, pn, rest, value) {
        var leaf = rest[rest.length - 1], k = rest[0];
        if (!p) return false;
        var link = /^Link to (.+)$/.exec(k);
        if (link) {
            var l = net.link(d.id, pn), peer = l && net.peerOf(l, d.id, pn), pd = peer && net.devs[peer.dev];
            if (!pd || pd.name !== link[1]) return false;
            var c = /^Connects to (.+)$/.exec(leaf);
            if (c) return peer.port === c[1];
            if (leaf === 'Type') return value === '0 0' ? l.cable === 'straight' : value === '0 1' ? l.cable === 'cross' : null;
            return null;
        }
        if (/IPv6 Addresses/.test(k)) {
            if (!p.ip6) return false;
            if (leaf === 'IP Address') return p.ip6.a === v6(value);
            if (leaf === 'Prefix Length') return String(p.ip6.len) === value;
            return rest.length === 2 ? p.ip6.a === v6(leaf.replace(/^\(deprecated\)/, '')) : null;
        }
        if (/^Trunk VLANs/.test(k)) {
            var want = [];
            value.split(',').forEach(function (r) { var m = r.trim().split(/\s*-\s*/); for (var j = +m[0]; j <= +m[m.length - 1] && want.length < 5000; j++) want.push(j); });
            return !!p.allowed && want.every(function (x) { return p.allowed.indexOf(x) >= 0; });
        }
        var yes = function (b) { return value === (b ? '1' : '0'); };
        switch (leaf) {
            case 'IP Address': return (p.ip || '0.0.0.0') === value;
            case 'Subnet Mask': return (p.mask || '0.0.0.0') === value;
            case 'Port Status': return yes(!p.shut);
            case 'Port Mode': return value === '0' ? p.mode === 'trunk' : value === '1' ? p.mode === 'access' : null;
            case 'Access VLAN': return String(p.vlan) === value;
            case 'Native VLAN': return String(p.native) === value;
            case 'Description': return (p.desc || '') === value;
            case 'Duplex': case 'Bandwidth': {
                var auto = /autoNegotiate=true/.test(value);
                if (leaf === 'Duplex') return auto ? (p.duplex || 'auto') === 'auto' : p.duplex === (/isFullDuplex=true/.test(value) ? 'full' : 'half');
                var bw = /bandwidth=(\d+)/.exec(value);
                return auto ? (p.speed || 'auto') === 'auto' : !!bw && p.speed === String(+bw[1] / 1000);
            }
            case 'NAT Mode': return value === '1' ? p.nat === 'inside' : value === '2' ? p.nat === 'outside' : !p.nat;
            case 'Access-group In': return String(p.aclIn || '') === value;
            case 'Access-group Out': return String(p.aclOut || '') === value;
            case 'Clock Rate': return String(p.clock || '') === value;
            case 'Link Local': return Object.keys(p.x || {}).some(function (key) { var m = /ipv6 address (\S+) link-local/i.exec(p.x[key]); return m && v6(m[1]) === v6(value); });
        }
        return null;
    }

    // item = { path: [tên thiết bị, ..., tên mục], id: chuỗi ID của mục, value: đáp án }
    function check(net, item, types) {
        var path = item.path, value = item.value, d = byName(net, path[0]);
        if (!d) return false;
        if (types && types[path[0]] && d.type !== types[path[0]]) return false;
        var g = d.cfg, sec = path[1], leaf = path[path.length - 1], port = d.ports[d.order[0]];
        if (path.indexOf('LINES') >= 0) return lineCheck(net, d, item.id || '', value);
        if (sec === 'Ports') {
            var pn = path[2], p = d.ports[pn] || d.ifs[pn];
            return path.length > 3 ? portCheck(net, d, p, pn, path.slice(3), value) : !!p;
        }
        if (sec === 'VLANS') { var m = /VLAN (\d+)/.exec(path[2] || ''); if (!m) return null; return path.length > 3 ? (leaf === 'VLAN Name' ? g.vlans[m[1]] === value : null) : !!g.vlans[m[1]]; }
        if (sec === 'ACL') {
            var acl = g.acls[path[2]];
            if (!acl) return false;
            var rules = config(net, d).filter(function (c) { return c.top === norm('ip access-list ' + acl.type + ' ' + path[2]); }).map(function (c) { return c.line; });
            return rules.join('\n') === value.split('\n').map(norm).join('\n');
        }
        if (sec === 'OSPF') {
            var o = (g.ospf || {})[(/\d+/.exec(path[2] || '') || [])[0]];
            if (!o) return false;
            if (leaf === 'Router ID') return routerId(d, o) === value;
            if (path[3] === 'Networks') return o.networks.some(function (n) { return n.ip + ' ' + n.wc + ' ' + n.area === value; });
            return null;
        }
        if (sec === 'NAT') {
            var nat = g.nat || { static: [], list: [] };
            if (path[2] === 'Inside Source Static') return path.length > 3 ? nat.static.some(function (s) { return norm(s.local + ' ' + s.global) === norm(value); }) : null;
            if (path[2] === 'Inside Source List') return path.length > 3 ? nat.list.some(function (l) { return (l.iface || l.pool) === value.trim(); }) : null;
            return null;
        }
        if (sec === 'DHCP Server') {
            if (path[2] === 'Excluded Addresses') return path.length > 3 ? g.excluded.some(function (x) { return norm(x.join(' ')) === norm(value); }) : null;
            var pm = /^Pool (.+)$/.exec(path[3] || ''), pool = pm && g.pools[pm[1]];
            if (path[2] !== 'Pools' || !pm) return null;
            if (!pool) return false;
            var key = { 'DNS server IP': 'dns', 'Default Gateway': 'gw', 'Network Address': 'network', 'Start IP address': 'network', 'Subnet mask': 'mask' }[leaf];
            return path.length === 4 ? true : key ? (pool[key] || '0.0.0.0') === value : null;
        }
        if (/^Routes/.test(sec)) {
            if (/Unicast Routing/.test(leaf)) return value === (g.v6 && g.v6.on ? '1' : '0');
            if (/Static Routes/.test(path[2] || '') && path.length > 3) {
                var f = value.split('-');
                if (sec === 'Routes') return g.routes.some(function (r) { return r.net === f[0] && String(S.maskLen(S.ip2n(r.mask))) === f[1] && f.slice(2).indexOf(r.nh || r.iface) >= 0; });
                var len = /\/(\d+)/.exec(f[0]);
                return ((g.v6 || {}).routes || []).some(function (r) { return r.net === v6(f[0]) && String(r.len) === (len ? len[1] : f[1]) && f.some(function (x) { return r.nh ? v6(x) === r.nh : x === r.iface; }); });
            }
            return null;
        }
        if (sec === 'Console Line' || sec === 'VTY Lines') {
            var cfg = lineCfg(d, sec === 'Console Line' ? /^con/i : /^vty/i);
            if (leaf === 'Password') return value ? samePass(arg(cfg, /^password (?:[057] )?(\S+)$/i), value) : null;
            if (leaf === 'Login') return value === '0' ? null : cfg.some(function (l) { return /^login/i.test(l.trim()); });
            return null;
        }
        if (sec === 'User Names' && path.length > 2) {
            var u = /^(\S+) (.+)$/.exec(value), have = u && (g.users || {})[u[1]];
            return u ? !!have && samePass(have[have.length - 1], u[2]) : null;
        }
        if (path.length > 2) {
            if (sec === 'DNS' && leaf === 'IP Domain Name') return (g.domain || '') === value;
            return null;
        }
        switch (leaf) {
            case 'Host Name': return g.hostname === value;
            case 'Enable Secret': return value ? samePass(g.secret, value) : !g.secret;
            case 'Enable Password': return value ? samePass(g.enpass, value) : !g.enpass;
            case 'Service Password Encryption': return value === (g.encrypt ? '1' : '0');
            case 'Banner MOTD': case 'MOTD Banner': return (g.banner || '') === value;
            case 'Default Gateway': return (d.gw || g.gw || '0.0.0.0') === value;
            case 'DNS Server IP': return (d.dns || '0.0.0.0') === value;
            case 'Default Gateway IPv6': return !!port.gw6 && port.gw6 === v6(value);
            case 'DNS Server IPv6': return !!d.dns6 && d.dns6 === v6(value);
        }
        return path.length === 1 ? true : null;
    }

    function score(net, items, types) {
        var rows = items.map(function (it) {
            var ok = null;
            try { ok = check(net, it, types); } catch (e) { /* mục lạ: coi như chưa chấm được */ }
            return { name: it.path.join(' › '), ok: ok, pts: it.points };
        });
        var sum = function (f) { return rows.filter(f).reduce(function (t, r) { return t + r.pts; }, 0); };
        var all = sum(function (r) { return r.ok !== null; });
        return { rows: rows, percent: all ? Math.floor(100 * sum(function (r) { return r.ok === true; }) / all) : 0, unknown: rows.filter(function (r) { return r.ok === null; }).length };
    }
    root.PTGrade = { score: score, md5crypt: md5crypt, type7: type7 };
})(typeof window !== 'undefined' ? window : globalThis);
