/* Nút "Xem" cho .pkt/.pka: hiện đề bài, dây nối, IP và cấu hình của sơ đồ đang làm (không hiện đáp án). */
(function () {
    'use strict';
    function el(tag, text, cls) { var e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
    var VERSION = '16', cache = new Map();
    // Giải mã trong Web Worker; trình duyệt chặn Worker thì giải mã trên trang như cũ
    function decodeView(buf) {
        return new Promise(function (resolve, reject) {
            var w;
            function inPage() { PKA.decode(new Uint8Array(buf)).then(PKA.extract).then(resolve, reject); }
            try { w = new Worker('/js/cisco/pka.js?v=' + VERSION); } catch (e) { return inPage(); }
            w.onmessage = function (e) { w.terminate(); e.data.error ? reject(new Error(e.data.error)) : resolve(e.data.view); };
            w.onerror = function (e) { e.preventDefault(); w.terminate(); inPage(); };
            w.postMessage(buf);
        });
    }
    function parseXml(s) {
        var d = new DOMParser().parseFromString(s, 'application/xml');
        if (d.getElementsByTagName('parsererror').length) throw new Error('Không đọc được XML trong file');
        return d;
    }
    // Lưu kết quả theo file; ETag đổi (file được tải lên lại) thì giải mã lại
    async function load(url) {
        var r = await fetch(url, { cache: 'no-cache' });
        if (!r.ok) throw new Error('Không tải được file');
        var tag = r.headers.get('ETag'), hit = cache.get(url);
        if (tag && hit && hit.tag === tag) return hit.doc;
        var doc = parseXml(await decodeView(await r.arrayBuffer()));
        cache.set(url, { tag: tag, doc: doc });
        return doc;
    }
    function child(e, name) { return e && Array.prototype.find.call(e.children, function (c) { return c.tagName === name; }); }
    function kids(e, name) { return e ? Array.prototype.filter.call(e.children, function (c) { return c.tagName === name; }) : []; }
    function txt(e, name) { var c = child(e, name); return c ? c.textContent : ''; }
    function section(box, title, body) {
        var s = el('details', '', 'border rounded-lg p-3 mb-2');
        var pre = el('pre', '', 'text-xs whitespace-pre-wrap mt-2');
        // Chỉ dựng nội dung khi mở mục, để hộp xem hiện ngay dù cấu hình dài
        function fill() { if (!pre.textContent) pre.textContent = body; }
        s.addEventListener('toggle', function () { if (s.open) fill(); });
        s.append(el('summary', title, 'font-medium cursor-pointer'), pre);
        box.append(s);
        return s;
    }
    var ICONS = [[/multilayer/i, 'switch-l3'], [/router/i, 'router'], [/switch/i, 'switch'], [/laptop/i, 'laptop'], [/server/i, 'server'], [/printer/i, 'printer'], [/hub|repeater/i, 'hub'], [/cloud|modem/i, 'cloud'], [/asa|firewall/i, 'firewall'], [/access ?point|wireless|lightweight/i, 'ap'], [/phone|pda|smart/i, 'phone'], [/tablet/i, 'tablet'], [/tv/i, 'tv']];
    function svg(tag, attrs, text) { var e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (text) e.textContent = text; return e; }
    function shortPort(p) { return p.replace('GigabitEthernet', 'Gi').replace('FastEthernet', 'Fa').replace('Serial', 'Se').replace('Ethernet', 'Et'); }
    // Vẽ sơ đồ giống trình .net: biểu tượng, dây nối, tên cổng, IP và ghi chú
    function drawMap(box, net, devices) {
        var at = {}, pts = [];
        devices.forEach(function (e) {
            var type = txt(e, 'TYPE'), pos = child(child(e.parentNode, 'WORKSPACE'), 'LOGICAL');
            if (!pos || type === 'Power Distribution Device') return;
            var ips = Array.from(e.getElementsByTagName('PORT')).map(function (p) { return txt(p, 'IP'); }).filter(Boolean);
            at[txt(e, 'SAVE_REF_ID')] = { x: +txt(pos, 'X'), y: +txt(pos, 'Y'), name: txt(e, 'NAME'), ip: ips.slice(0, 2).join(', '), icon: (ICONS.find(function (i) { return i[0].test(type); }) || [0, 'pc'])[1] };
        });
        var notes = kids(child(net.ownerDocument.documentElement, 'LOGICALNOTES'), 'NOTE').map(function (n) { return { x: +txt(n, 'X'), y: +txt(n, 'Y'), text: txt(n, 'TEXT').slice(0, 80) }; }).filter(function (n) { return n.text && isFinite(n.x + n.y); });
        Object.keys(at).forEach(function (k) { pts.push(at[k]); });
        if (!pts.length) return;
        var xs = pts.concat(notes).map(function (p) { return p.x; }), ys = pts.concat(notes).map(function (p) { return p.y; });
        var x0 = Math.min.apply(null, xs) - 70, y0 = Math.min.apply(null, ys) - 50, w = Math.max.apply(null, xs) - x0 + 170, h = Math.max.apply(null, ys) - y0 + 80;
        var map = svg('svg', { viewBox: [x0, y0, w, h].join(' '), width: '100%', role: 'img', 'aria-label': 'Sơ đồ mạng' });
        map.style.cssText = 'min-width:' + Math.min(Math.max(w * 0.8, 320), 1400) + 'px;max-height:60vh;background:#fff;font:12px sans-serif';
        var labels = [];
        kids(child(net, 'LINKS'), 'LINK').forEach(function (l) {
            var c = child(l, 'CABLE'), a = c && at[txt(c, 'FROM')], b = c && at[txt(c, 'TO')];
            if (!a || !b) return;
            var port = kids(c, 'PORT'), type = txt(c, 'TYPE');
            var line = svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: /serial/i.test(txt(l, 'TYPE')) ? '#dc2626' : '#334155', 'stroke-width': 1.5 });
            if (/cross/i.test(type)) line.setAttribute('stroke-dasharray', '6 4');
            if (/roll|console/i.test(type + ' ' + txt(l, 'TYPE'))) {      // dây console: cong, xanh lơ như trong mô phỏng
                var k = b.x < a.x ? -0.2 : 0.2;
                line = svg('path', { d: 'M' + a.x + ',' + a.y + ' Q' + ((a.x + b.x) / 2 + (b.y - a.y) * k) + ',' + ((a.y + b.y) / 2 - (b.x - a.x) * k) + ' ' + b.x + ',' + b.y, fill: 'none', stroke: '#00d5e0', 'stroke-width': 2 });
            }
            map.append(line);
            [[a, b, port[0]], [b, a, port[1]]].forEach(function (q) {
                var d = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) || 1, t = Math.min(0.42, 46 / d);
                if (q[2]) labels.push(svg('text', { x: q[0].x + (q[1].x - q[0].x) * t, y: q[0].y + (q[1].y - q[0].y) * t, 'text-anchor': 'middle', fill: '#4338ca', 'font-size': 10, stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke' }, shortPort(q[2].textContent)));
            });
        });
        pts.forEach(function (d) {
            map.append(svg('image', { href: '/img/cisco/' + d.icon + '.svg', x: d.x - 22, y: d.y - 22, width: 44, height: 44 }),
                svg('text', { x: d.x, y: d.y + 34, 'text-anchor': 'middle', fill: '#0f172a', 'font-weight': 600 }, d.name));
            if (d.ip) map.append(svg('text', { x: d.x, y: d.y + 47, 'text-anchor': 'middle', fill: '#64748b', 'font-size': 10 }, d.ip));
        });
        notes.forEach(function (n) { map.append(svg('text', { x: n.x, y: n.y, fill: '#92400e' }, n.text)); });
        labels.forEach(function (t) { map.append(t); });
        var wrap = el('div', '', 'border rounded-lg mb-2 overflow-auto');
        wrap.append(map);
        box.append(wrap);
    }
    function render(box, doc) {
        var root = doc.documentElement;
        var net = child(child(root, 'PACKETTRACER5'), 'NETWORK');
        if (!net) throw new Error('Không tìm thấy sơ đồ mạng trong file');
        var pages = Array.from(child(root, 'INSTRUCTIONS')?.children || []).map(function (p) { return p.textContent; }).filter(function (p) { return p.trim(); });
        if (pages.length) {
            var q = section(box, 'Đề bài', '');
            q.lastChild.replaceWith(PKA.instructions(pages));
            q.open = true;
        }
        PKA.normalizeRefs(net.parentNode);
        var names = {}, devices = kids(child(net, 'DEVICES'), 'DEVICE').map(function (d) {
            var e = child(d, 'ENGINE');
            names[txt(e, 'SAVE_REF_ID')] = txt(e, 'NAME');
            return e;
        });
        drawMap(box, net, devices);
        var links = kids(child(net, 'LINKS'), 'LINK').map(function (l) {
            var c = child(l, 'CABLE'), p = kids(c, 'PORT');
            if (!c) return '';
            return (names[txt(c, 'FROM')] || '?') + ' ' + (p[0]?.textContent || '') + '  <->  ' + (names[txt(c, 'TO')] || '?') + ' ' + (p[1]?.textContent || '');
        }).filter(Boolean);
        section(box, 'Dây nối (' + links.length + ')', links.join('\n'));
        devices.filter(function (e) { return txt(e, 'TYPE') !== 'Power Distribution Device'; }).forEach(function (e) {
            var cfg = kids(child(e, 'RUNNINGCONFIG'), 'LINE').map(function (x) { return x.textContent; }).join('\n');
            if (!cfg) {
                var out = [];
                Array.from(e.getElementsByTagName('PORT')).forEach(function (p) {
                    if (txt(p, 'IP')) out.push('IP ' + txt(p, 'IP') + ' / ' + txt(p, 'SUBNET'));
                });
                if (txt(e, 'GATEWAY')) out.push('Gateway ' + txt(e, 'GATEWAY'));
                cfg = out.join('\n') || 'Chưa cấu hình IP';
            }
            section(box, txt(e, 'NAME') + ' (' + txt(e, 'TYPE') + ')', cfg);
        });
    }
    // "Làm bài": tạo <tên>-lam-bai.net gắn với file .pkt/.pka rồi mở trình mô phỏng; đã có thì mở tiếp, không ghi đè
    async function start(b, go, box) {
        // File của mình: sửa thẳng. Bài mẫu chỉ đọc (/examples) mới cần bản làm riêng .net
        if (b.dataset.url.indexOf('/code/cisco/binary') === 0) { location.href = b.dataset.url.replace('/binary?', '/edit?'); return; }
        go.disabled = true;
        var holder = document.getElementById('codeFiles'), dir = (holder && holder.dataset.dir) || new URLSearchParams(location.search).get('dir') || '';
        var file = b.dataset.file.replace(/\.pk[at]$/i, '') + '-lam-bai.net', q = 'dir=' + encodeURIComponent(dir) + '&file=' + encodeURIComponent(file);
        try {
            var has = await fetch('/code/cisco/download?' + q);
            if (has.status === 404) {
                var content = JSON.stringify({ v: 1, devices: [], links: [], annots: { activity: { url: b.dataset.url } } });
                var r = await fetch('/code/cisco/save', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ dir: dir, file: file, content: content }) });
                if (!r.ok) throw new Error((await r.json().catch(function () { return {}; })).error || 'Không tạo được file làm bài');
            } else if (!has.ok) throw new Error('Không kiểm tra được file làm bài');
            location.href = '/code/cisco/edit?' + q;
        } catch (e) { go.disabled = false; box.prepend(el('p', e.message, 'text-red-600')); }
    }
    document.querySelectorAll('.btn-do-pka').forEach(function (b) {
        b.onclick = function () { start(b, b, b.parentNode); };
    });
    document.querySelectorAll('.btn-view-pka').forEach(function (b) {
        b.onclick = async function () {
            var dlg = el('dialog', '', 'm-auto rounded-xl p-4 w-full max-w-3xl'), box = el('div', 'Đang giải mã…'), close = el('button', 'Đóng', 'text-sm text-indigo-600 float-right');
            close.onclick = function () { dlg.close(); };
            dlg.onclose = function () { dlg.remove(); };
            var go = el('button', 'Làm bài', 'px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-sm mb-3');
            go.type = 'button'; go.hidden = !/\.pk[at]$/i.test(b.dataset.file);
            go.onclick = function () { start(b, go, box); };
            dlg.append(close, el('h2', b.dataset.file, 'font-semibold mb-3'), go, box);
            document.body.append(dlg);
            dlg.showModal();
            try {
                var doc = await load(b.dataset.url);
                if (!dlg.isConnected) return; // đã đóng trong lúc chờ
                box.textContent = '';
                render(box, doc);
            } catch (e) { box.textContent = e.message; }
        };
    });
})();
