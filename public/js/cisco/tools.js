/* Thanh công cụ chính + Common Tools của trình mô phỏng Cisco (tên nút và phím tắt theo Packet Tracer):
   New/Open/Save/Print, Network Information, Activity Wizard (kiểm tra kết nối), Tiled Background, Copy/Paste,
   Undo/Redo, Zoom, Drawing Palette, PDU List, Device List, Command Log, Viewport,
   Inspect, Resize Shape, Place Note, Line/Rectangle/Ellipse/Freeform, Add Complex PDU.
   Ghi chú + hình vẽ lưu trong net.annots (file .net). Phụ thuộc window.CiscoUI do ui.js dựng. */
(function () {
    'use strict';
    var U = window.CiscoUI, S = window.CiscoSim, $ = function (id) { return document.getElementById(id); };
    if (!U || !S) return;
    var svgEl = U.svgEl, N = U.getNet;
    // el(tag, thuộc tính, ...con): con là chuỗi, phần tử hoặc mảng
    var el = function (tag, attrs) {
        var n = document.createElement(tag); Object.keys(attrs || {}).forEach(function (k) { n[k] = attrs[k]; });
        var add = function (c) { if (c == null || c === false) return; if (Array.isArray(c)) return c.forEach(add); n.append(c.nodeType ? c : document.createTextNode(String(c))); };
        for (var i = 2; i < arguments.length; i++) add(arguments[i]);
        return n;
    };
    var style = { color: '#1d4f91', width: 2, fill: false }, selShape = null, cmdlog = [], clip = null;
    var hist = [], hi = -1, restoring = false;
    var uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
    var DRAW = /^(line|rect|ellipse|free)$/;

    // ---------- Undo / Redo (chụp lại toàn bộ file .net sau mỗi lần touch) ----------
    function snap() { return JSON.stringify(N().toJSON()); }
    function push() { var s = snap(); if (hist[hi] === s) return; hist = hist.slice(0, hi + 1); hist.push(s); if (hist.length > 60) hist.shift(); hi = hist.length - 1; }
    hist = [snap()]; hi = 0;
    U.onTouch = function () { if (!restoring) Promise.resolve().then(push); };
    function load(str) { restoring = true; U.setNet(S.Net.fromJSON(JSON.parse(str))); selShape = null; U.touch(); restoring = false; U.draw(); }
    function undo() { if (hi <= 0) return U.status('Không còn gì để Undo.'); hi--; load(hist[hi]); U.status('Undo'); }
    function redo() { if (hi >= hist.length - 1) return U.status('Không còn gì để Redo.'); hi++; load(hist[hi]); U.status('Redo'); }

    // ---------- hộp thoại ----------
    function modal(title, body, onClose) {
        var old = document.querySelector('.pt-modal'); if (old) old.remove();
        var ov = el('div', { className: 'pt-modal' }), box = el('div', { className: 'pt-modal-box', role: 'dialog' });
        var close = function () { ov.remove(); document.removeEventListener('keydown', esc, true); if (onClose) onClose(); };
        var esc = function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
        document.addEventListener('keydown', esc, true);
        ov.onpointerdown = function (e) { if (e.target === ov) close(); };
        box.append(el('div', { className: 'pt-modal-h' }, title), el('button', { type: 'button', className: 'pt-modal-x', onclick: close, title: 'Đóng' }, '✕'), body);
        ov.append(box); document.body.append(ov); return { close: close, box: box };
    }
    var devList = function (pred) { var n = N(); return Object.keys(n.devs).map(function (k) { return n.devs[k]; }).filter(pred || function () { return true; }); };
    var firstIp = function (d) { var f = N().l3ifs(d).filter(function (i) { return i.ip; })[0]; return f ? f.ip : null; };
    var ownerOf = function (ip) { var r = null; devList().forEach(function (d) { N().l3ifs(d).forEach(function (i) { if (i.ip === ip) r = d; }); }); return r; };

    // ---------- Network Information ----------
    function info() {
        var n = N(), A = n.annots, cnt = {}; devList().forEach(function (d) { cnt[d.type] = (cnt[d.type] || 0) + 1; });
        var ta = el('textarea', { className: 'pt-ta', rows: 8, placeholder: 'Mô tả mạng / đề bài / hướng dẫn cho bài lab…', value: A.info || '' });
        ta.onchange = function () { A.info = ta.value; U.touch(); };
        modal('Network Information', el('div', { className: 'pt-modal-body' }, el('p', null, 'Thiết bị: ' + devList().length + ' (' + (Object.keys(cnt).map(function (k) { return k + ' ' + cnt[k]; }).join(', ') || 'chưa có') + '). Dây nối: ' + n.links.length + '. Ghi chú: ' + A.notes.length + ', hình vẽ: ' + A.shapes.length + '.'), ta));
    }

    // ---------- Activity Wizard: danh sách kiểm tra ping, tính % hoàn thành ----------
    function wizard() {
        var n = N(), A = n.annots, res = {}, box = el('div', { className: 'pt-modal-body' }), m;
        var pct = el('p', { className: 'pt-pct' }, 'Chưa chạy kiểm tra.');
        var table = el('table', { className: 'pt-tbl' });
        var optSel = function () { var s = el('select', { className: 'pt-select' }); devList(function (d) { return firstIp(d); }).forEach(function (d) { s.add(new Option(d.name + ' (' + firstIp(d) + ')', d.id)); }); return s; };
        var src = optSel(), dst = optSel();
        function draw() {
            table.textContent = ''; table.append(el('tr', null, el('th', null, 'Từ'), el('th', null, 'Đến'), el('th', null, 'Kết quả'), el('th')));
            A.checks.forEach(function (c, i) {
                var a = n.devs[c.src], b = n.devs[c.dst];
                table.append(el('tr', null, el('td', null, a ? a.name : '(đã xoá)'), el('td', null, b ? b.name : '(đã xoá)'), el('td', null, res[i] === undefined ? '–' : res[i] ? '✔ đạt' : '✘ chưa'),
                    el('td', null, el('button', { type: 'button', className: 'pt-tbtn', onclick: function () { A.checks.splice(i, 1); res = {}; U.touch(); draw(); } }, '✕'))));
            });
        }
        function run() {
            var ok = 0; res = {};
            A.checks.forEach(function (c, i) {
                var a = n.devs[c.src], b = n.devs[c.dst], ip = b && firstIp(b), good = false;
                if (a && ip) { n.echo(a, ip, { queue: true }); good = n.echo(a, ip, { queue: true }).ok; }
                res[i] = good; if (good) ok++;
            });
            pct.textContent = A.checks.length ? 'Hoàn thành ' + Math.round(100 * ok / A.checks.length) + '% (' + ok + '/' + A.checks.length + ')' : 'Chưa có mục kiểm tra nào.'; draw();
        }
        box.append(el('p', null, 'Thêm các cặp thiết bị phải ping được, rồi bấm Kiểm tra (như thanh % của Activity Wizard).'),
            el('div', { className: 'pt-row' }, src, el('span', null, '→'), dst, el('button', { type: 'button', className: 'pt-tbtn', onclick: function () { if (!src.value || !dst.value || src.value === dst.value) return; A.checks.push({ src: src.value, dst: dst.value }); U.touch(); draw(); } }, 'Thêm'),
                el('button', { type: 'button', className: 'pt-tbtn on', onclick: run }, 'Kiểm tra')), pct, table);
        draw(); m = modal('Activity Wizard', box);
    }

    // ---------- Device List / Command Log / Viewport / Inspect / Complex PDU ----------
    function deviceTable() {
        var t = el('table', { className: 'pt-tbl' }); t.append(el('tr', null, ['Tên', 'Model', 'Loại', 'IP đầu tiên', 'Cổng lên'].map(function (h) { return el('th', null, h); })));
        devList().forEach(function (d) { var up = d.order.filter(function (p) { return N().portUp(d, p); }).length; t.append(el('tr', null, el('td', null, d.name), el('td', null, d.model), el('td', null, d.type), el('td', null, firstIp(d) || '–'), el('td', null, up + '/' + d.order.length))); });
        modal('Device List', el('div', { className: 'pt-modal-body' }, devList().length ? t : el('p', null, 'Chưa có thiết bị.')));
    }
    function cmdLog() { modal('Command Log', el('div', { className: 'pt-modal-body' }, el('pre', { className: 'pt-pre' }, cmdlog.length ? cmdlog.join('\n') : 'Chưa có lệnh nào trong phiên này.'))); }
    U.onCmd = function (d, line) { var t = new Date(); cmdlog.push(('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2) + ':' + ('0' + t.getSeconds()).slice(-2) + '  ' + d.name + ': ' + line); if (cmdlog.length > 500) cmdlog.shift(); };
    function viewport() {
        var st = $('ptStage'), z = U.getZoom(), k = 0.2, svg = svgEl(null, 'svg', { width: 280, height: 180, viewBox: '0 0 1400 900', class: 'pt-vp' });
        svgEl(svg, 'rect', { x: 0, y: 0, width: 1400, height: 900, fill: '#fff', stroke: '#9aa8b4', 'stroke-width': 4 });
        devList().forEach(function (d) { svgEl(svg, 'rect', { x: d.x - 20, y: d.y - 20, width: 40, height: 40, fill: '#2b8cba', rx: 6 }); });
        var vp = svgEl(svg, 'rect', { x: st.scrollLeft / z, y: st.scrollTop / z, width: st.clientWidth / z, height: st.clientHeight / z, fill: 'rgba(245,185,59,.25)', stroke: '#b87e0e', 'stroke-width': 6 });
        svg.onpointerdown = function (e) { var r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 1400, y = (e.clientY - r.top) / r.height * 900; st.scrollLeft = x * z - st.clientWidth / 2; st.scrollTop = y * z - st.clientHeight / 2; vp.setAttribute('x', st.scrollLeft / z); vp.setAttribute('y', st.scrollTop / z); };
        modal('Viewport', el('div', { className: 'pt-modal-body' }, svg, el('p', null, 'Bấm vào bản đồ để cuộn sơ đồ tới đó.')));
    }
    function inspect(d) {
        var n = N(), host = S.isHost(d), kinds = ['ARP Table'].concat(host ? [] : ['Routing Table']).concat(d.type === 'switch' ? ['MAC Table'] : []).concat(d.type === 'router' ? ['NAT Table'] : []);
        var pre = el('pre', { className: 'pt-pre' }), sel = el('select', { className: 'pt-select' });
        kinds.forEach(function (k) { sel.add(new Option(k, k)); });
        var cli = function (c) { var t = S.cli.term(); S.cli.exec(n, d, t, 'enable'); return S.cli.exec(n, d, t, c); };
        function show() {
            n.refresh(); var k = sel.value, o;
            if (k === 'ARP Table') o = Object.keys(d.arp).map(function (ip) { return ip + '\t' + d.arp[ip]; }).join('\n') || '(trống)';
            else if (k === 'MAC Table') o = Object.keys(d.mac).map(function (v) { return Object.keys(d.mac[v]).map(function (m) { return 'VLAN ' + v + '\t' + m + '\t' + d.mac[v][m]; }).join('\n'); }).filter(Boolean).join('\n') || '(trống)';
            else if (k === 'Routing Table') o = cli('show ip route');
            else o = cli('show ip nat translations') || '(trống)';
            pre.textContent = o;
        }
        sel.onchange = show; show();
        modal('Inspect: ' + d.name, el('div', { className: 'pt-modal-body' }, sel, pre));
    }
    function complexPdu(src) {
        var ip = el('input', { className: 'pt-input', placeholder: 'IPv4 đích, vd 192.168.1.1', value: '' }), ttl = el('input', { className: 'pt-input', type: 'number', min: 1, max: 255, value: 128 }),
            cnt = el('input', { className: 'pt-input', type: 'number', min: 1, max: 10, value: 1 }), msg = el('p', { className: 'pt-msg' });
        var go = el('button', { type: 'button', className: 'pt-tbtn on', onclick: function () {
            var d = ip.value.trim(); if (S.ip2n(d) === null) { msg.textContent = 'IP đích không hợp lệ.'; return; }
            var n = N(), c = Math.max(1, Math.min(10, +cnt.value || 1)), t = Math.max(1, Math.min(255, +ttl.value || 128)), start = n.events.length, last = null, dst = ownerOf(d);
            for (var i = 0; i < c; i++) { var t0 = performance.now(), r = n.echo(src, d, { queue: true, ttl: t, seq: i + 1 }); last = r; U.addPduRow(src.name, dst ? dst.name : d, 'ICMP', r.ok, r.err, ((performance.now() - t0) / 1000).toFixed(3), src.id, dst && dst.id); Object.assign(U.lastPdu(), { dstIp: d, ttl: t }); }
            U.beep(last.ok ? 880 : 210, 0.1, last.ok ? 'sine' : 'sawtooth'); U.status(src.name + ' → ' + d + ' x' + c + ': ' + (last.ok ? 'Thành công' : 'Thất bại (' + last.err + ')')); m.close(); U.draw(); U.play(start);
        } }, 'Gửi');
        var m = modal('Add Complex PDU từ ' + src.name, el('div', { className: 'pt-modal-body pt-form' }, el('label', null, 'Giao thức', el('select', { className: 'pt-select' }, el('option', null, 'ICMP Echo (ping)'))), el('label', null, 'IP đích', ip), el('label', null, 'TTL', ttl), el('label', null, 'Số gói (1-10)', cnt), go, msg));
    }
    U.onDevClick = function (d) {
        var t = U.getTool();
        if (t === 'inspect') { inspect(d); return true; }
        if (t === 'complex') { complexPdu(d); return true; }
        if (DRAW.test(t) || t === 'note' || t === 'resize') return true;
        return false;
    };

    // ---------- Copy / Paste thiết bị ----------
    function copy() { var id = U.getSel(), d = id && N().devs[id]; if (!d) return U.status('Chọn một thiết bị (bấm vào nó) trước khi Copy.'); clip = { model: d.model, snap: N().snapshot(d), name: d.name }; U.status('Đã copy ' + d.name + '. Bấm Paste để dán.'); }
    function paste() {
        if (!clip) return U.status('Chưa copy thiết bị nào.');
        var n = N(), src = n.devs[U.getSel()], d = n.addDevice(clip.model, { x: (src ? src.x : 120) + 50, y: (src ? src.y : 120) + 50 }); n.restore(d, clip.snap); d.cfg.hostname = d.cfg.hostname === clip.name ? d.name : d.cfg.hostname;
        d.x = Math.min(1352, d.x); d.y = Math.min(860, d.y); U.touch(); U.draw(); U.status('Đã dán ' + d.name + ' (dây nối không được copy).');
    }

    // ---------- hình vẽ + ghi chú ----------
    var cv = $('ptCanvas'), pos = function (e) { var r = cv.getBoundingClientRect(), z = U.getZoom(); return [Math.round((e.clientX - r.left) / z), Math.round((e.clientY - r.top) / z)]; };
    function bbox(s) { var xs = s.pts.map(function (p) { return p[0]; }), ys = s.pts.map(function (p) { return p[1]; }); return [Math.min.apply(0, xs), Math.min.apply(0, ys), Math.max.apply(0, xs), Math.max.apply(0, ys)]; }
    function renderShapes() {
        var svg = $('ptShapes'), A = N().annots, resizing = U.getTool() === 'resize'; svg.textContent = '';
        A.shapes.forEach(function (s) {
            var g = svgEl(svg, 'g', { 'data-id': s.id }), a = { stroke: s.color, 'stroke-width': s.w, fill: s.fill ? s.color : 'none', 'fill-opacity': s.fill ? 0.25 : 0 }, hit = { stroke: 'transparent', 'stroke-width': Math.max(12, s.w + 8), fill: s.fill ? 'transparent' : 'none', class: 'hit' }, add = function (tag, at) { svgEl(g, tag, Object.assign({}, a, at)); svgEl(g, tag, Object.assign({}, at, hit)); };
            if (s.k === 'line') add('line', { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, 'stroke-linecap': 'round' });
            else if (s.k === 'rect') add('rect', { x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), width: Math.abs(s.x2 - s.x1), height: Math.abs(s.y2 - s.y1) });
            else if (s.k === 'ellipse') add('ellipse', { cx: (s.x1 + s.x2) / 2, cy: (s.y1 + s.y2) / 2, rx: Math.abs(s.x2 - s.x1) / 2, ry: Math.abs(s.y2 - s.y1) / 2 });
            else add('polyline', { points: s.pts.map(function (p) { return p.join(','); }).join(' '), fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
            if (resizing && selShape === s.id) {
                var hs = s.k === 'free' ? (function (b) { return [[b[2], b[3], 'br']]; })(bbox(s)) : [[s.x1, s.y1, 1], [s.x2, s.y2, 2]];
                hs.forEach(function (h) { var r = svgEl(svg, 'rect', { x: h[0] - 5, y: h[1] - 5, width: 10, height: 10, class: 'pt-handle', 'data-h': h[2] }); r.onpointerdown = function (e) { e.stopPropagation(); e.preventDefault(); startResize(s, h[2]); }; });
            }
            g.onpointerdown = function (e) {
                var t = U.getTool(); if (!e.target.classList.contains('hit')) return;
                if (t === 'del') { A.shapes = A.shapes.filter(function (x) { return x.id !== s.id; }); N().annots = A; U.touch(); renderShapes(); U.beep(260, 0.08, 'triangle'); U.status('Đã xoá hình.'); }
                else if (t === 'resize') { selShape = s.id; renderShapes(); }
            };
        });
    }
    function startResize(s, h) {
        var orig = JSON.parse(JSON.stringify(s)), b = s.k === 'free' ? bbox(orig) : null;
        var mv = function (e) {
            var p = pos(e);
            if (s.k === 'free') { var w = Math.max(1, b[2] - b[0]), hh = Math.max(1, b[3] - b[1]), sx = Math.max(0.05, (p[0] - b[0]) / w), sy = Math.max(0.05, (p[1] - b[1]) / hh); s.pts = orig.pts.map(function (q) { return [Math.round(b[0] + (q[0] - b[0]) * sx), Math.round(b[1] + (q[1] - b[1]) * sy)]; }); }
            else { s['x' + h] = p[0]; s['y' + h] = p[1]; }
            renderShapes();
        };
        var up = function () { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); U.touch(); };
        document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
    }
    function renderNotes() {
        Array.prototype.slice.call(cv.querySelectorAll('.pt-note')).forEach(function (x) { x.remove(); });
        var A = N().annots;
        // note kiểu Packet Tracer: chỉ là chữ trên sơ đồ. Kéo để di chuyển, bấm để sửa, để trống thì tự xoá
        A.notes.forEach(function (nt) {
            var b = el('div', { className: 'pt-note', contentEditable: 'true', spellcheck: false, title: 'Bấm để sửa, kéo để di chuyển' });
            var drop = function () { A.notes = A.notes.filter(function (x) { return x !== nt; }); b.remove(); U.touch(); };
            var before = nt.text;
            b.textContent = nt.text; b.style.left = nt.x + 'px'; b.style.top = nt.y + 'px';
            b.oninput = function () { nt.text = b.innerText.replace(/\n$/, ''); };
            b.onfocus = function () { before = nt.text; };
            b.onblur = function () {
                if (!b.isConnected || A !== N().annots || A.notes.indexOf(nt) < 0) return;
                if (!nt.text.trim()) drop(); else if (nt.text !== before) U.touch();
            };
            b.onkeydown = function (e) { if (e.key === 'Escape') { e.stopPropagation(); b.blur(); } };
            b.onpointerdown = function (e) {
                if (U.getTool() === 'del') { e.preventDefault(); drop(); return U.status('Đã xoá ghi chú.'); }
                if (document.activeElement === b || e.button > 0) return;      // đang sửa: để chuột chọn chữ
                e.preventDefault();
                var sx = e.clientX, sy = e.clientY, x0 = nt.x, y0 = nt.y, z = U.getZoom(), moved = false;
                var mv = function (m) {
                    if (!moved && Math.abs(m.clientX - sx) + Math.abs(m.clientY - sy) < 4) return;
                    moved = true; nt.x = Math.max(0, Math.round(x0 + (m.clientX - sx) / z)); nt.y = Math.max(0, Math.round(y0 + (m.clientY - sy) / z)); b.style.left = nt.x + 'px'; b.style.top = nt.y + 'px';
                };
                var up = function () { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); if (moved) U.touch(); else b.focus(); };
                document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
            };
            cv.append(b); nt._el = b;
        });
    }
    U.onDraw = function () { renderShapes(); renderNotes(); };

    // bấm ra ngoài note thì thôi sửa (Chrome có thể giữ con trỏ trong note khi bấm vùng trống)
    cv.addEventListener('pointerdown', function (e) {
        var f = document.activeElement; if (f && f.classList.contains('pt-note') && !e.target.closest('.pt-note')) { f.blur(); window.getSelection().removeAllRanges(); }
    }, true);

    cv.addEventListener('pointerdown', function (e) {
        var t = U.getTool(); if (!(DRAW.test(t) || t === 'note') || e.target.closest('.pt-note') || e.button > 0) return;
        e.preventDefault(); e.stopPropagation();
        var A = N().annots, p = pos(e);
        if (t === 'note') { var nt = { id: uid(), x: p[0], y: p[1], text: '' }; A.notes.push(nt); U.touch(); renderNotes(); if (nt._el) nt._el.focus(); U.setTool('select'); return; }
        var s = { id: uid(), k: t, color: style.color, w: style.width, fill: style.fill && t !== 'line' && t !== 'free', x1: p[0], y1: p[1], x2: p[0], y2: p[1], pts: [p] };
        A.shapes.push(s);
        var mv = function (m) { var q = pos(m); if (t === 'free') s.pts.push(q); else { s.x2 = q[0]; s.y2 = q[1]; } renderShapes(); };
        var up = function () {
            document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
            var tiny = t === 'free' ? s.pts.length < 3 : Math.abs(s.x2 - s.x1) + Math.abs(s.y2 - s.y1) < 4;
            if (tiny) A.shapes.pop(); else { if (t === 'free') { var sp = []; s.pts.forEach(function (q, i) { if (!i || Math.abs(q[0] - sp[sp.length - 1][0]) + Math.abs(q[1] - sp[sp.length - 1][1]) > 2) sp.push(q); }); s.pts = sp; } U.touch(); }
            renderShapes();
        };
        document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
    }, true);

    // ---------- Drawing Palette ----------
    function palette() {
        var old = $('ptDrawPal'); if (old) { old.remove(); return; }
        var box = el('div', { id: 'ptDrawPal', className: 'pt-drawpal' }), COLORS = ['#1d4f91', '#c0392b', '#1e8449', '#b9770e', '#6c3483', '#17202a', '#7f8c8d', '#ffffff'];
        var sw = el('div', { className: 'pt-row' }), refresh = function () { Array.prototype.forEach.call(sw.children, function (b) { b.classList.toggle('on', b.getAttribute('data-c') === style.color); }); };
        COLORS.forEach(function (c) { var b = el('button', { type: 'button', className: 'pt-sw', title: c, onclick: function () { style.color = c; refresh(); } }); b.style.background = c; b.setAttribute('data-c', c); sw.append(b); });
        var w = el('select', { className: 'pt-select' }); [1, 2, 4, 6].forEach(function (x) { w.add(new Option('Nét ' + x + 'px', x)); }); w.value = style.width; w.onchange = function () { style.width = +w.value; };
        var f = el('input', { type: 'checkbox' }); f.checked = style.fill; f.onchange = function () { style.fill = f.checked; };
        var tools = el('div', { className: 'pt-row' }); [['select', '↖', 'Select'], ['line', '╱', 'Line'], ['rect', '▭', 'Rectangle'], ['ellipse', '◯', 'Ellipse'], ['free', '✎', 'Freeform'], ['note', '🗒', 'Note'], ['resize', '⤡', 'Resize']].forEach(function (t) { tools.append(el('button', { type: 'button', className: 'pt-tbtn', title: t[2], onclick: function () { U.setTool(t[0]); } }, t[1])); });
        box.append(el('div', { className: 'pt-modal-h' }, 'Drawing Palette'), tools, sw, el('div', { className: 'pt-row' }, w, el('label', null, f, ' Tô nền')));
        $('ptStage').parentNode.append(box); refresh();
    }

    // ---------- gắn nút ----------
    var btn = function (id, fn) { var b = $(id); if (b) b.onclick = fn; };
    var newNet = function () { if (U.isDirty() && !window.confirm('Mạng hiện tại chưa lưu. Tạo mạng mới (có thể Undo)?')) return; U.setNet(new S.Net()); selShape = null; U.touch(); push(); U.draw(); U.status('Mạng mới (chưa lưu, Ctrl+S sẽ ghi đè file này).'); };
    var openList = function () { window.location.href = '/code/cisco?dir=' + encodeURIComponent(U.dir); };
    var pduWin = function () { var w = $('ptPduWrap'); if (w) w.hidden = !w.hidden; };
    btn('ptNew', newNet); btn('ptOpen', openList); btn('ptSaveB', U.save); btn('ptPrint', function () { window.print(); }); btn('ptInfo', info); btn('ptWizard', wizard); btn('ptTiled', U.pickBg);
    btn('ptCopy', copy); btn('ptPaste', paste); btn('ptUndo', undo); btn('ptRedo', redo); btn('ptZoomReset', function () { U.setZoom(1); }); btn('ptDrawBtn', palette); btn('ptPduWin', pduWin);
    btn('ptDevTable', deviceTable); btn('ptCmdLog', cmdLog); btn('ptViewport', viewport);

    var MSG = { inspect: 'Inspect: bấm thiết bị để xem bảng ARP / MAC / định tuyến.', resize: 'Resize Shape: bấm một hình rồi kéo ô vuông ở góc.', note: 'Place Note: bấm vào chỗ trống trên sơ đồ để đặt ghi chú.', line: 'Kéo chuột để vẽ đường thẳng.', rect: 'Kéo chuột để vẽ hình chữ nhật.', ellipse: 'Kéo chuột để vẽ hình elip.', free: 'Giữ và kéo chuột để vẽ tự do.', complex: 'Add Complex PDU: bấm thiết bị nguồn rồi nhập IP đích, TTL, số gói.' };
    U.onTool = function (t) { if (t !== 'resize') selShape = null; renderShapes(); if (MSG[t]) U.status(MSG[t]); };

    document.addEventListener('keydown', function (e) {
        var t = e.target; if (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable || document.querySelector('.pt-modal')) return;
        var k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey, run = function (fn) { e.preventDefault(); fn(); };
        if (c && !e.altKey) {
            if (k === 'z') run(e.shiftKey ? redo : undo); else if (k === 'y') run(redo);
            else if (k === 'c' && !(window.getSelection && String(window.getSelection()))) run(copy); else if (k === 'v') run(paste);
            else if (k === 'p') run(function () { window.print(); }); else if (k === 'd') run(palette);
            else if (k === 'i') run(function () { U.setZoom(U.getZoom() + 0.1); }); else if (k === 'u') run(function () { U.setZoom(U.getZoom() - 0.1); });
            else if (k === 't' || k === '0') run(function () { U.setZoom(1); });
            else if (e.shiftKey && k === 'f') run(info); else if (e.shiftKey && k === 'o') run(pduWin); else if (e.shiftKey && k === 'v') run(cmdLog);
            else if (k === 'w') run(wizard); else if (k === 'n') run(newNet); else if (k === 'o') run(openList);
        } else if (e.altKey && !c) { if (k === 'r') run(function () { U.setTool('resize'); }); }
        else if (e.shiftKey) { if (k === 'i') run(U.pickBg); else if (k === 'v') run(viewport); }
        else { var m = { n: 'note', i: 'inspect', l: 'line', r: 'rect', e: 'ellipse', f: 'free', p: 'ping', c: 'complex' }[k]; if (m) run(function () { U.setTool(m); }); }
    });
    U.onDraw();
})();
