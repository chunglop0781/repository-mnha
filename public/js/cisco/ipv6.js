/* IPv6 rút gọn: địa chỉ, định tuyến tĩnh, ping theo từng chặng (không mô phỏng gói NDP). */
(function (root) {
    'use strict';
    var S = root.CiscoSim || require('./engine.js'), N = S.Net.prototype;
    function parse(s) {
        var h = String(s || '').toLowerCase().split('::'); if (h.length > 2) return null;
        var a = h[0] ? h[0].split(':') : [], b = h[1] ? h[1].split(':') : [], gap = 8 - a.length - b.length;
        if (h.length === 1 ? a.length !== 8 : gap < 1) return null;
        var g = h.length === 1 ? a : a.concat(new Array(gap).fill('0'), b);
        return g.every(function (x) { return /^[0-9a-f]{1,4}$/.test(x); }) ? g.map(function (x) { return ('000' + x).slice(-4); }).join('') : null;
    }
    function fmt(full) {
        var g = full.match(/.{4}/g).map(function (x) { return parseInt(x, 16).toString(16); }).join(':');
        var runs = g.match(/(^|:)0(:0)+(:|$)/g);
        if (runs) { var m = runs.sort(function (x, y) { return y.length - x.length; })[0]; g = g.replace(m, '::'); }
        return g.toUpperCase();
    }
    function prefix(full, len) {
        var out = ''; for (var i = 0; i < 32; i++) { var bits = Math.max(0, Math.min(4, len - i * 4)); out += (parseInt(full[i], 16) & (15 << (4 - bits)) & 15).toString(16); } return out;
    }
    function cidr(s) { var m = /^(.+)\/(\d{1,3})$/.exec(s || ''), a = m && parse(m[1]); return a && +m[2] <= 128 ? { a: a, len: +m[2] } : null; }
    function linkLocal(mac) { var h = mac.replace(/\./g, ''); return 'fe80000000000000' + ('0' + (parseInt(h.slice(0, 2), 16) ^ 2).toString(16)).slice(-2) + h.slice(2, 6) + 'fffe' + h.slice(6); }
    N.routes6 = function (d) {
        var self = this, r = [];
        this.l3ifs(d).forEach(function (i) { if (i.ip6 && i.kind !== 'svi' && self.ifUp(d, i)) r.push({ p: 'C', net: prefix(i.ip6.a, i.ip6.len), len: i.ip6.len, iface: i.name, nh: null }); });
        var port = d.ports[d.order[0]];
        var st = S.isHost(d) ? (port.gw6 ? [{ net: parse('::'), len: 0, nh: port.gw6 }] : []) : ((d.cfg.v6 || {}).routes || []);
        st.forEach(function (s) {
            var iface = s.iface;
            if (s.nh) { var c = r.filter(function (e) { return e.p === 'C' && prefix(s.nh, e.len) === e.net; })[0]; if (S.isHost(d) && /^fe80/.test(s.nh)) c = r[0]; iface = c && c.iface; }
            if (iface && self.ifUp(d, self.ifByName(d, iface) || { shut: true })) r.push({ p: 'S', net: s.net, len: s.len, iface: iface, nh: s.nh });
        });
        return r;
    };
    var has = function (i, a) { return i.ip6 && i.ip6.a === a; };
    N.walk6 = function (d, dst) {
        var self = this, first = null;
        for (var hop = 0; hop < 30; hop++) {
            if (this.l3ifs(d).some(function (i) { return has(i, dst) && self.ifUp(d, i); })) return { ok: true, dev: d, src: first };
            if (hop && !(d.type === 'router' && (d.cfg.v6 || {}).on)) break;
            var best = null; this.routes6(d).forEach(function (e) { if (prefix(dst, e.len) === e.net && (!best || e.len > best.len)) best = e; });
            if (!best) break;
            var out = this.ifByName(d, best.iface), nh = best.nh || dst, next = null;
            if (!first) first = out.ip6 && out.ip6.a;
            this.reachable(d, out.port || out.name, out.kind === 'sub' ? out.dot1q : null).forEach(function (e) {
                self.l3ifs(e.dev).forEach(function (i) {
                    var same = (i.port || i.name) === e.port && (i.kind === 'sub' ? i.dot1q === e.tag : e.tag == null);
                    if (same && !i.shut && i.ip6 && (has(i, nh) || linkLocal(e.dev.ports[e.port].mac) === nh)) next = e.dev;
                });
            });
            if (!next) break;
            d = next;
        }
        return { ok: false, src: first };
    };
    N.ping6 = function (d, dst) {
        if (this.dirty) this.refresh();
        var go = this.walk6(d, dst); if (!go.ok) return false;
        return go.dev === d || (!!go.src && this.walk6(go.dev, go.src).ok);
    };
    S.v6 = { parse: parse, fmt: fmt, cidr: cidr, prefix: prefix, linkLocal: linkLocal };
    if (typeof module !== 'undefined' && module.exports) module.exports = S;
})(typeof window !== 'undefined' ? window : globalThis);
