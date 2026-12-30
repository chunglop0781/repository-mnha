/* Xuất sơ đồ đang làm ra .pkt / .pka cho Packet Tracer thật.
   Mở từ file .pkt/.pka: sửa đúng sơ đồ đang làm trong file gốc (đề, đáp án giữ nguyên từng byte).
   Sơ đồ .net tự vẽ: ghép từ mẫu trống. Mẫu thiết bị: pktlib (MIT), public/vendor/pktlib. */
(function (root) {
    'use strict';
    var S = root.CiscoSim, P = root.PKA, BASE = '/vendor/pktlib/';
    var kid = function (e, n) { return e && Array.prototype.find.call(e.children, function (c) { return c.tagName === n; }); };
    var kids = function (e, n) { return e ? Array.prototype.filter.call(e.children, function (c) { return c.tagName === n; }) : []; };
    var path = function (e, p) { p.split('/').forEach(function (n) { e = kid(e, n); }); return e; };
    var txt = function (e, p) { var c = path(e, p); return c ? c.textContent.trim() : ''; };
    var set = function (e, p, v) { var c = path(e, p); if (c) c.textContent = v; return c; };
    var add = function (e, tag, text) { var c = e.ownerDocument.createElement(tag); if (text != null) c.textContent = text; e.appendChild(c); return c; };
    var rand = function (n) { return String(Math.floor(Math.random() * n)); };
    var addr = function () { return '1' + ('000000000000' + rand(1e12)).slice(-12); };
    var mac = function () { var h = '0002' + ('00000000' + Math.floor(Math.random() * 4294967296).toString(16)).slice(-8).toUpperCase(); return h.slice(0, 4) + '.' + h.slice(4, 8) + '.' + h.slice(8); };
    var uuid = function () { return '{' + 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return Math.floor(Math.random() * 16).toString(16); }) + '}'; };

    async function gunzip(name) {
        var r = await fetch(BASE + name);
        if (!r.ok) return null;
        return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text();
    }
    function parse(s) {
        s = s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/&#(x0*[0-8bcef]|x0*1[0-9a-f]|0*([0-8]|1[124-9]|2\d|3[01]));/gi, '');
        var d = new DOMParser().parseFromString(s, 'application/xml');
        if (d.getElementsByTagName('parsererror').length) throw new Error('Không đọc được XML trong file');
        return d;
    }

    // ---- Cấu hình IOS: chỉ áp phần người dùng đã đổi lên cấu hình gốc, lệnh web chưa hiểu vẫn giữ ----
    function running(net, d) {
        var t = S.cli.term(); t.mode = 'priv';
        return S.cli.exec(net, d, t, 'show running-config').split('\n').filter(function (l) { return l.trim() && l[0] !== '!' && !/^(end|Building|Current)/.test(l); });
    }
    var key = function (l) { return l.trim().replace(/\s+/g, ' ').toLowerCase().replace(/^line con(sole)?\b/, 'line con'); };
    function blocks(lines) { var out = []; lines.forEach(function (l) { if (l[0] === ' ' && out.length) out[out.length - 1].body.push(l); else out.push({ head: l, body: [] }); }); return out; }
    function merge(orig, base, now) {
        var index = function (lines) { var m = {}; blocks(lines).forEach(function (b) { var k = key(b.head); m[k] = m[k] || { head: b.head, body: {} }; b.body.forEach(function (l) { m[k].body[key(l)] = l; }); }); return m; };
        var A = index(base), B = index(now), out = blocks(orig);
        var find = function (k) { return out.find(function (b) { return key(b.head) === k; }); };
        Object.keys(A).forEach(function (k) {
            if (!B[k]) { out = out.filter(function (b) { return key(b.head) !== k; }); return; }
            var blk = find(k);
            if (blk) blk.body = blk.body.filter(function (l) { var x = key(l); return !(x in A[k].body && !(x in B[k].body)); });
        });
        Object.keys(B).forEach(function (k) {
            var fresh = Object.keys(B[k].body).filter(function (x) { return !A[k] || !(x in A[k].body); });
            if (A[k] && !fresh.length) return;
            var blk = find(k);
            if (!blk) {
                blk = { head: B[k].head, body: [] };
                var at = -1, wanted = /^(interface|router|line|ip access-list|vlan) /.test(k) ? /^(line |end$)/ : /^(interface |router |line |end$)/;
                out.some(function (b, i) { if (wanted.test(key(b.head))) { at = i; return true; } return false; });
                out.splice(at < 0 ? out.length : at, 0, blk);
            }
            fresh.forEach(function (x) { if (!blk.body.some(function (l) { return key(l) === x; })) blk.body.push(B[k].body[x]); });
        });
        var lines = [];
        out.forEach(function (b) { lines.push(b.head); lines.push.apply(lines, b.body); });
        return lines;
    }

    // Ghi nhớ trạng thái lúc vừa nhập, để khi xuất biết người dùng đã đổi gì
    function snapshot(net) {
        var cfg = {};
        Object.keys(net.devs).forEach(function (k) { var d = net.devs[k]; if (!S.isHost(d)) cfg[k] = running(net, d); });
        return { cfg: cfg, links: net.links.map(linkKey.bind(null, net)).filter(Boolean) };
    }
    function linkKey(net, l) {
        var a = net.devs[l.a.dev], b = net.devs[l.b.dev];
        return a && b && a.ptRef && b.ptRef ? [a.ptRef + '|' + l.a.port, b.ptRef + '|' + l.b.port].sort().join('~') : null;
    }
    var fileKey = function (c) { var p = kids(c, 'PORT'); return p.length > 1 ? [txt(c, 'FROM') + '|' + p[0].textContent, txt(c, 'TO') + '|' + p[1].textContent].sort().join('~') : ''; };

    function portsByName(eng, spec) {
        var els = Array.from(eng.getElementsByTagName('PORT')).filter(function (p) { return kid(p, 'TYPE'); }), out = {};
        ((spec && spec.port_names) || []).forEach(function (n, i) { if (n && els[i]) out[n] = els[i]; });
        return out;
    }
    function setLines(eng, tag, lines) { var el = kid(eng, tag); if (!el) return; el.textContent = ''; lines.forEach(function (l) { add(el, 'LINE', l); }); }

    async function addDevice(doc, netEl, d, spec) {
        var src = await gunzip('model-' + d.model + '.xml.gz');
        if (!src) return null;
        var tpl = parse(src).documentElement, dev = doc.importNode(kid(tpl, 'DEVICE'), true), eng = kid(dev, 'ENGINE'), fresh = {};
        set(eng, 'SAVE_REF_ID', 'save-ref-id:' + rand(9e15));
        if (kid(eng, 'SERIALNUMBER')) set(eng, 'SERIALNUMBER', 'PTT' + rand(1e10));
        Array.from(eng.getElementsByTagName('*')).forEach(function (e) {
            if (e.children.length || !/^[0-9A-F]{4}\.[0-9A-F]{4}\.[0-9A-F]{4}$/i.test(e.textContent.trim())) return;
            var old = e.textContent.trim(); fresh[old] = fresh[old] || mac(); e.textContent = fresh[old];
        });
        Array.from(eng.getElementsByTagName('PORT')).forEach(function (p) {
            var m = txt(p, 'MACADDRESS').replace(/\./g, '');
            if (m.length !== 12) return;
            var b = [(parseInt(m.slice(0, 2), 16) ^ 2).toString(16), m.slice(2, 6) + 'FF', 'FE' + m.slice(6, 8), m.slice(8)];
            var ll = 'FE80::' + [('0' + b[0]).slice(-2) + b[1].slice(0, 2), b[1].slice(2) + b[2].slice(0, 2), b[2].slice(2) + b[3].slice(0, 2), b[3].slice(2)].map(function (g) { return parseInt(g, 16).toString(16).toUpperCase(); }).join(':');
            ['IPV6_LINK_LOCAL', 'IPV6_DEFAULT_LINK_LOCAL'].forEach(function (t) { if (txt(p, t)) set(p, t, ll); });
        });
        set(dev, 'WORKSPACE/LOGICAL/MEM_ADDR', addr()); set(dev, 'WORKSPACE/LOGICAL/DEV_ADDR', addr());
        // Vị trí trong khung nhìn Physical: đặt cùng chỗ với loại thiết bị đó trong mẫu
        var pw = kid(netEl, 'PHYSICALWORKSPACE'), node = doc.importNode(kid(tpl, 'NODE'), true), id = uuid();
        var nodes = pw ? Array.from(pw.getElementsByTagName('NODE')) : [], parts = txt(dev, 'WORKSPACE/PHYSICAL').split(',').slice(0, -1);
        var parent = nodes.find(function (n) { return txt(n, 'UUID_STR') === parts[parts.length - 1]; }) || nodes.find(function (n) { return txt(n, 'TYPE') === (tpl.getAttribute('parent_type') || '4'); });
        if (parent) {
            set(node, 'UUID_STR', id);
            (kid(parent, 'CHILDREN') || add(parent, 'CHILDREN')).appendChild(node);
            var chain = [], n = parent;
            while (n && n !== pw) { if (n.tagName === 'NODE') chain.unshift(txt(n, 'UUID_STR')); n = n.parentNode; }
            set(dev, 'WORKSPACE/PHYSICAL', chain.concat(id).join(','));
            set(dev, 'WORKSPACE/PHYSICAL_CPUR/PARENT_PATH', chain.join(','));
            set(dev, 'WORKSPACE/PHYSICAL_CPUR/CONTAINER_ID', chain[chain.length - 1]);
        }
        path(netEl, 'NETWORK/DEVICES').appendChild(dev);
        return dev;
    }

    // Sửa phần sơ đồ XML (netEl = <PACKETTRACER5>) theo mạng trên web. Trả về danh sách thứ không xuất được.
    async function apply(doc, netEl, net, specs) {
        var devicesEl = path(netEl, 'NETWORK/DEVICES'), linksEl = path(netEl, 'NETWORK/LINKS'), info = (net.annots.pt || { cfg: {}, links: [] });
        var restoreRefs = P.normalizeRefs(netEl);
        var origin = net.annots.ptOrigin || { x: 0, y: 0 }, problems = [], map = {}, used = new Set();
        var list = kids(devicesEl, 'DEVICE').filter(function (x) { return txt(x, 'ENGINE/TYPE') !== 'Power Distribution Device'; });
        var ids = Object.keys(net.devs);
        for (var i = 0; i < ids.length; i++) {
            var d = net.devs[ids[i]], el = list.find(function (x) { return !used.has(x) && d.ptRef && txt(x, 'ENGINE/SAVE_REF_ID') === d.ptRef; }), isNew = !el, spec = specs[d.model];
            if (isNew) el = await addDevice(doc, netEl, d, spec);
            if (!el) { problems.push('thiết bị ' + d.name + ' (' + d.model + ')'); continue; }
            used.add(el); map[d.id] = el;
            var eng = kid(el, 'ENGINE'), ports = portsByName(eng, spec), old = txt(eng, 'NAME');
            set(eng, 'NAME', d.name);
            var uid = txt(el, 'WORKSPACE/PHYSICAL').split(',').pop(), pw = kid(netEl, 'PHYSICALWORKSPACE');
            if (pw && (isNew || old !== d.name)) Array.from(pw.getElementsByTagName('NODE')).forEach(function (n) { if (txt(n, 'UUID_STR') === uid) set(n, 'NAME', d.name); });
            set(el, 'WORKSPACE/LOGICAL/X', Math.max(10, d.x + origin.x)); set(el, 'WORKSPACE/LOGICAL/Y', Math.max(10, d.y + origin.y));
            if (S.isHost(d)) {
                d.order.forEach(function (pn) {
                    var p = d.ports[pn], e = ports[pn];
                    if (!e) return;
                    set(e, 'IP', p.ip || ''); set(e, 'SUBNET', p.mask || '');
                });
                var first = ports[d.order[0]];
                set(eng, 'GATEWAY', d.gw || ''); set(first, 'PORT_GATEWAY', d.gw || ''); set(first, 'PORT_DNS', d.dns || '');
                if (kid(eng, 'DNS_CLIENT')) set(eng, 'DNS_CLIENT/SERVER_IP', d.dns || '0.0.0.0');
                var p0 = d.ports[d.order[0]];
                if (p0.gw6 || d.dns6) { set(first, 'IPV6_ENABLED', 'true'); set(first, 'IPV6_PORT_GATEWAY', p0.gw6 ? S.v6.fmt(p0.gw6) : ''); set(first, 'IPV6_PORT_DNS', d.dns6 ? S.v6.fmt(d.dns6) : ''); }
                if (p0.ip6) problems.push('địa chỉ IPv6 của ' + d.name + ' (' + S.v6.fmt(p0.ip6.a) + '/' + p0.ip6.len + ', gõ lại trong Packet Tracer)');
                continue;
            }
            var now = running(net, d), cur = kids(kid(eng, 'RUNNINGCONFIG'), 'LINE').map(function (l) { return l.textContent; });
            var base = !isNew && info.cfg[d.id];
            if (!base) { var blank = new S.Net(), b = blank.addDevice(d.model, { name: d.name }); base = running(blank, b); }
            if (isNew) cur = cur.map(function (l) { return /^hostname /.test(l) ? 'hostname ' + d.cfg.hostname : l; });
            if (kid(eng, 'RUNNINGCONFIG') && (isNew || now.join('\n') !== base.join('\n'))) {
                var lines = merge(cur, base, now);
                if (!lines.some(function (l) { return l === 'end'; })) lines.push('end');
                setLines(eng, 'RUNNINGCONFIG', lines); setLines(eng, 'STARTUPCONFIG', lines);
                if (kid(eng, 'SYS_NAME')) set(eng, 'SYS_NAME', d.cfg.hostname);
                Array.from(eng.getElementsByTagName('FILE')).forEach(function (f) { var c = txt(f, 'NAME') === 'config.text' && path(f, 'FILE_CONTENT/CONFIG'); if (c) { c.textContent = ''; lines.forEach(function (l) { add(c, 'LINE', l); }); } });
            }
            var vl = kid(eng, 'VLANS');
            if (vl && d.type === 'switch') {
                kids(vl, 'VLAN').forEach(function (v) { var n = +v.getAttribute('number'); if (n !== 1 && (n < 1002 || n > 1005)) vl.removeChild(v); });
                Object.keys(d.cfg.vlans).forEach(function (n) { if (n === '1') return; var v = add(vl, 'VLAN'); v.setAttribute('name', d.cfg.vlans[n]); v.setAttribute('rspan', '0'); v.setAttribute('number', n); });
            }
        }
        // Thiết bị đã xoá trên web (chỉ xoá loại web dựng được)
        var removed = new Set();
        list.forEach(function (x) {
            var ref = txt(x, 'ENGINE/SAVE_REF_ID');
            if (used.has(x) || !info.refs || info.refs.indexOf(ref) < 0) return;
            removed.add(ref); devicesEl.removeChild(x);
        });
        // Dây: bỏ dây đã rút, thêm dây mới, giữ nguyên phần còn lại
        var want = {};
        net.links.forEach(function (l) { var a = map[l.a.dev], b = map[l.b.dev]; if (a && b) want[[txt(a, 'ENGINE/SAVE_REF_ID') + '|' + l.a.port, txt(b, 'ENGINE/SAVE_REF_ID') + '|' + l.b.port].sort().join('~')] = { l: l, a: a, b: b }; });
        kids(linksEl, 'LINK').forEach(function (x) {
            var c = kid(x, 'CABLE'), k = c ? fileKey(c) : '';
            if (want[k]) delete want[k];
            else if (info.links.indexOf(k) >= 0 || (c && (removed.has(txt(c, 'FROM')) || removed.has(txt(c, 'TO'))))) linksEl.removeChild(x);
        });
        Object.keys(want).forEach(function (k) {
            var w = want[k], type = w.l.cable;
            if (type !== 'straight' && type !== 'cross' && type !== 'serial' && type !== 'console') { problems.push('dây ' + type + ' ' + net.devs[w.l.a.dev].name + ' – ' + net.devs[w.l.b.dev].name); return; }
            var link = add(linksEl, 'LINK'); add(link, 'TYPE', type === 'serial' ? 'eSerial' : 'eCopper');
            var c = add(link, 'CABLE');
            [['LENGTH', '1'], ['FUNCTIONAL', 'true'], ['FROM', txt(w.a, 'ENGINE/SAVE_REF_ID')], ['PORT', w.l.a.port], ['TO', txt(w.b, 'ENGINE/SAVE_REF_ID')], ['PORT', w.l.b.port],
                ['FROM_DEVICE_MEM_ADDR', txt(w.a, 'WORKSPACE/LOGICAL/DEV_ADDR')], ['TO_DEVICE_MEM_ADDR', txt(w.b, 'WORKSPACE/LOGICAL/DEV_ADDR')], ['FROM_PORT_MEM_ADDR', addr()], ['TO_PORT_MEM_ADDR', addr()],
                ['GEO_VIEW_COLOR', '#6ba72e'], ['IS_MANAGED_IN_RACK_VIEW', 'false']].forEach(function (q) { add(c, q[0], q[1]); });
            if (type === 'serial') { var dce = w.l.dce === 'b' ? [w.b, w.l.b.port] : [w.a, w.l.a.port]; add(c, 'DCEDEV', txt(dce[0], 'ENGINE/SAVE_REF_ID')); add(c, 'DCEPORT', dce[1]); }
            else add(c, 'TYPE', type === 'straight' ? 'eStraightThrough' : type === 'console' ? 'eRollOver' : 'eCrossOver');
        });
        restoreRefs();
        return problems;
    }

    var bytesToText = function (b) { var s = ''; for (var i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return s; };
    var textToBytes = function (s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };

    // source = byte của file gốc (hoặc null). Trả { bytes, ext, problems }
    async function build(net, source) {
        var raw = source ? await P.decodeRaw(source) : textToBytes(unescape(encodeURIComponent(await gunzip('base.xml.gz'))));
        var latin = bytesToText(raw), open = latin.indexOf('<PACKETTRACER5>'), close = latin.indexOf('</PACKETTRACER5>', open);
        if (open < 0 || close < 0) throw new Error('Không tìm thấy sơ đồ mạng trong file gốc');
        close += '</PACKETTRACER5>'.length;
        // .pka có sơ đồ đang làm trống: web đã dựng từ sơ đồ ban đầu (khối thứ 2) nên lấy khối đó làm khung
        var from = open, to = close;
        if ((net.annots.ptInitial || latin.slice(open, close).indexOf('<DEVICE>') < 0) && /<PACKETTRACER5_ACTIVITY/.test(latin.slice(0, open))) {
            var o2 = latin.indexOf('<PACKETTRACER5>', close), c2 = latin.indexOf('</PACKETTRACER5>', o2);
            if (o2 >= 0 && c2 >= 0) { from = o2; to = c2 + '</PACKETTRACER5>'.length; }
        }
        var doc = parse(new TextDecoder().decode(raw.subarray(from, to))), specs = await (await fetch(BASE + 'devices.json')).json();
        var problems = await apply(doc, doc.documentElement, net, specs.devices || specs);
        var part = new TextEncoder().encode(new XMLSerializer().serializeToString(doc.documentElement));
        var out = new Uint8Array(open + part.length + raw.length - close);
        out.set(raw.subarray(0, open)); out.set(part, open); out.set(raw.subarray(close), open + part.length);
        return { bytes: await P.encode(out), ext: /<PACKETTRACER5_ACTIVITY/.test(latin.slice(0, open)) ? 'pka' : 'pkt', problems: problems };
    }
    root.PTExport = { build: build, snapshot: snapshot, merge: merge };

    var UI = root.CiscoUI, bar = root.document && document.querySelector('.pt-titlebar');
    if (!UI || !bar) return;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'pt-export'; btn.textContent = 'Xuất .pkt / .pka';
    btn.title = 'Lưu thành file Packet Tracer (vào cùng thư mục và tải về máy)';
    bar.insertBefore(btn, bar.querySelector('.pt-winx'));
    btn.onclick = async function () {
        btn.disabled = true; UI.status('Đang tạo file Packet Tracer…');
        try {
            var net = UI.getNet(), info = net.annots.activity, source = null;
            if (info && info.url) {
                if (!net.annots.pt) throw new Error('File .net này tạo từ bản cũ: xoá nó rồi bấm "Làm bài" lại để xuất được.');
                var r = await fetch(info.url);
                if (!r.ok) throw new Error('Không tải được file gốc (đã xoá hoặc đổi tên?)');
                source = new Uint8Array(await r.arrayBuffer());
            }
            var res = await build(net, source);
            var name = UI.file.replace(/\.(net|pkt|pka)$/i, '').replace(/-lam-bai$/, '') + '-web.' + res.ext;
            var url = URL.createObjectURL(new Blob([res.bytes])), a = document.createElement('a');
            a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
            var up = await fetch('/code/cisco/binary?dir=' + encodeURIComponent(UI.dir) + '&file=' + encodeURIComponent(name), { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' }, body: res.bytes });
            UI.status((up.ok ? 'Đã lưu ' + name + ' vào thư mục và tải về máy.' : 'Đã tải ' + name + ' về máy, nhưng chưa lưu được vào thư mục.') + (res.problems.length ? ' Không xuất được: ' + res.problems.join('; ') : ''));
        } catch (e) { UI.status('Xuất thất bại: ' + e.message); }
        btn.disabled = false;
    };
})(typeof window !== 'undefined' ? window : globalThis);
