(function () {
    'use strict';
    var S = window.CiscoSim, $ = function (id) { return document.getElementById(id); };
    var P = JSON.parse($('payload').textContent), net, dirty = false, sel = null, tool = 'select', cableType = 'auto', from = null, terms = {};
    var zoom = 1, activeCat = 'network', activeTab = null, wsMode = 'logical', watching = false, timer = null, soundOn = true, pduList = [];
    var prefs = { portLabels: false, devLabels: true, linkLights: true, anim: true, sound: true }, placing = null;
    try { var pj = JSON.parse(localStorage.getItem('ptprefs') || '{}'); Object.keys(prefs).forEach(function (k) { if (typeof pj[k] === 'boolean') prefs[k] = pj[k]; }); } catch (e) { /* ignore */ }
    soundOn = prefs.sound;
    var savePrefs = function () { try { localStorage.setItem('ptprefs', JSON.stringify(prefs)); } catch (e) { /* ignore */ } };
    // tên model hiển thị như Packet Tracer (dòng trên của nhãn thiết bị / nhãn trong danh sách)
    var SHORT = { ISR4331: '4331', ISR4321: '4321', CGR1240: '1240', '819HG-4G-IOX': '819IOX', 'Router-PT': 'PT-Router' };
    var shortModel = function (m) { return SHORT[m] || m; };
    var ICON = { 'TV-PT': 'tv', 'Printer-PT': 'printer', 'SMARTPHONE-PT': 'phone', 'TabletPC-PT': 'tablet', '7960': 'voip', 'Home-VoIP-PT': 'voip', 'Analog-Phone-PT': 'voip', '3560-24PS': 'switch-l3', '3650-24PS': 'switch-l3', 'N9K-C93180YC-FX': 'switch-l3', 'N7K-C7010': 'switch-l3', 'C6506-E': 'switch-l3', 'C9300-24P': 'switch-l3', 'C9200-24P': 'switch-l3' };
    var iconOf = function (m) { var i = S.MODELS[m]; return ICON[m] || (i && (i.icon || i.type)) || 'pc'; };
    try { net = S.Net.fromJSON(JSON.parse(P.content || '{}')); }
    catch (e) { $('ptStatus').textContent = 'File .net bị hỏng: ' + e.message; return; }

    var el = function (tag, attrs, text) {
        var n = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) { n[k] = attrs[k]; });
        if (text != null) n.textContent = text;
        return n;
    };
    var svgEl = function (parent, tag, attrs, text) {
        var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
        if (text != null) n.textContent = text;
        if (parent) parent.appendChild(n);
        return n;
    };
    var status = function (s) { $('ptStatus').textContent = s; };
    var api = window.CiscoUI = {};   // tools.js (thanh công cụ chính, ghi chú, hình vẽ, undo...) dùng các hàm này
    var touch = function () { dirty = true; net.dirty = true; $('ptDirty').textContent = '● chưa lưu'; if (api.onTouch) api.onTouch(); };

    // Subtle synthesized Web Audio feedback (no copyrighted WAVs)
    var audioCtx = null;
    function beep(freq, dur, type) {
        if (!soundOn) return;
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            var osc = audioCtx.createOscillator(), g = audioCtx.createGain();
            osc.type = type || 'sine'; osc.frequency.value = freq;
            g.gain.setValueAtTime(0.05, audioCtx.currentTime);
            g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
            osc.connect(g); g.connect(audioCtx.destination);
            osc.start(); osc.stop(audioCtx.currentTime + dur);
        } catch (e) { /* ignore autoplay restrictions */ }
    }

    // Đèn dây như Packet Tracer: ▲ xanh (up), ▼ đỏ (down), ▲ cam (STP chặn); luôn đứng thẳng, không xoay theo dây
    function linkTriangle(svg, x, y, isUp, isBlk) {
        var up = isUp || isBlk, tip = up ? -6.5 : 6.5;
        svgEl(svg, 'polygon', { points: [x, y + tip, x - 6.5, y - tip * 0.75, x + 6.5, y - tip * 0.75].join(','), fill: isBlk ? '#f59b23' : isUp ? '#5fbf2f' : '#cf2030' });
    }

    // Authentic serial lightning bolt path
    function serialPath(x1, y1, x2, y2) {
        var mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        var dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
        var nx = -dy / len, ny = dx / len, ux = dx / len, uy = dy / len;
        var z1x = mx - ux * 8 + nx * 7, z1y = my - uy * 8 + ny * 7;
        var z2x = mx + ux * 8 - nx * 7, z2y = my + uy * 8 - ny * 7;
        return 'M' + x1 + ',' + y1 + ' L' + z1x + ',' + z1y + ' L' + z2x + ',' + z2y + ' L' + x2 + ',' + y2;
    }

    // Điểm điều khiển của dây console: luôn võng LÊN (không phụ thuộc đầu nào được bấm trước), độ cong theo chiều dài dây
    function consoleCtrl(a, b) {
        var dx = b.x - a.x, dy = b.y - a.y, k = dx < 0 ? -0.26 : 0.26;
        return { x: (a.x + b.x) / 2 + dy * k, y: (a.y + b.y) / 2 - dx * k };
    }

    window.CiscoIoT.init(function () { return net; }, function () { draw(); });
    var WIRE_COLOR = { 'fiber-s': '#f59a00', 'fiber-m': '#f59a00', octal: '#6fe23a', iot: '#66660f', usb: '#4b2a8a' };
    function draw() {
        if (net.dirty) net.refresh();
        var svg = $('ptWires'); svg.textContent = ''; if (api.sync) api.sync();
        var at = function (id) { var d = net.devs[id], r = api.rep ? api.rep(id) : d; if (!d || !r) return null; var o = Object.create(d); o.x = r.x; o.y = r.y; o.node = r; return o; };
        var marks = document.createElementNS(svg.namespaceURI, 'g'); // đèn dây: thêm sau cùng để không bị dây khác vẽ đè
        net.links.forEach(function (l) {
            var a = at(l.a.dev), b = at(l.b.dev);
            if (!a || !b || a.node === b.node) return;
            var dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
            var q = l.cable === 'console' ? consoleCtrl(a, b) : null;
            if (l.cable === 'serial') {
                svgEl(svg, 'path', { d: serialPath(a.x, a.y, b.x, b.y), fill: 'none', stroke: '#d62828', 'stroke-width': 2.3 });
            } else if (l.cable === 'console') {      // dây console: xanh lơ, hơi cong như trong Packet Tracer
                svgEl(svg, 'path', { d: 'M' + a.x + ',' + a.y + ' Q' + q.x + ',' + q.y + ' ' + b.x + ',' + b.y, fill: 'none', stroke: '#00ffff', 'stroke-width': 2.6, 'stroke-linecap': 'round' });
            } else if (l.cable === 'phone' || l.cable === 'coax') {   // dây điện thoại (đen đứt) và đồng trục (xanh dương): hình tia sét
                svgEl(svg, 'path', { d: serialPath(a.x, a.y, b.x, b.y), fill: 'none', stroke: l.cable === 'coax' ? '#1565e0' : '#111', 'stroke-width': 2.3, 'stroke-dasharray': l.cable === 'phone' ? '6 4' : '' });
            } else if (l.cable === 'wireless') {
                svgEl(svg, 'line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: '#1479c9', 'stroke-width': 2, 'stroke-dasharray': '2 6' });
            } else {
                svgEl(svg, 'line', {
                    x1: a.x, y1: a.y, x2: b.x, y2: b.y,
                    stroke: WIRE_COLOR[l.cable] || '#111', 'stroke-width': 2,
                    'stroke-dasharray': l.cable === 'cross' ? '7 4' : ''
                });
            }
            [[l.a, a, b], [l.b, b, a]].forEach(function (e) {
                var isCon = l.cable === 'console', off = Math.min(isCon ? 34 : 48, len * 0.4);
                var ux = (e[2].x - e[1].x) / len, uy = (e[2].y - e[1].y) / len;
                var x = e[1].x + ux * off, y = e[1].y + uy * off;
                if (q) {      // đèn và nhãn cổng nằm trên đường cong, mũi theo tiếp tuyến
                    var t0 = off / len, s0 = 1 - t0;
                    x = s0 * s0 * e[1].x + 2 * s0 * t0 * q.x + t0 * t0 * e[2].x;
                    y = s0 * s0 * e[1].y + 2 * s0 * t0 * q.y + t0 * t0 * e[2].y;
                    var tx = s0 * (q.x - e[1].x) + t0 * (e[2].x - q.x), ty = s0 * (q.y - e[1].y) + t0 * (e[2].y - q.y);
                    var tl = Math.hypot(tx, ty) || 1; ux = tx / tl; uy = ty / tl;
                }
                if (isCon && l.ok) {      // console cắm đúng cổng: chấm tròn đen như Packet Tracer
                    svgEl(marks, 'circle', { cx: x, cy: y, r: 4.5, fill: '#000' });
                } else if ((prefs.linkLights || isCon) && !/^(octal|iot|usb)$/.test(l.cable)) {
                    var up = !isCon && net.portUp(e[1], e[0].port);
                    var vs = isCon ? [] : Object.keys(e[1].stp || {}).filter(function (v) { return e[1].stp[v].ports[e[0].port]; });
                    linkTriangle(marks, x, y, up, vs.length > 0 && vs.every(function (v) { return net.blocked(e[1], e[0].port, v); }));
                }
                if (prefs.portLabels) {
                    var t = S.shortIf(e[0].port);
                    svgEl(svg, 'text', { x: x + ux * 10 - (ux < 0 ? t.length * 6 : 0), y: y + uy * 10 + 4, 'font-size': 10.5, 'font-family': 'Segoe UI,Arial,sans-serif', fill: '#000' }, t);
                }
            });
        });
        svg.appendChild(marks);

        Array.prototype.slice.call($('ptCanvas').querySelectorAll('.pt-dev')).forEach(function (n) { n.remove(); });
        Object.keys(net.devs).forEach(function (id) {
            var d = net.devs[id]; if (api.rep && api.rep(id) !== d) return;
            var n = el('div', { className: 'pt-dev' + (sel === id ? ' sel' : '') });
            n.style.left = d.x + 'px'; n.style.top = d.y + 'px';
            n.append(el('img', { src: '/img/cisco/' + iconOf(d.model) + (d.iotOn ? '-on' : '') + '.svg', alt: d.type, draggable: false }));
            if (prefs.devLabels) {      // nhãn 2 dòng: model rồi tên thiết bị (829 / Router0)
                var lbl = el('span', { className: 'pt-dev-lbl' });
                lbl.append(el('span', { className: 'pt-dev-model' }, shortModel(d.ptModel || d.model)), el('span', { className: 'pt-dev-name' }, d.name));
                n.append(lbl);
            }
            var ip0 = S.isHost(d) && d.ports[d.order[0]] && d.ports[d.order[0]].ip;
            if (ip0) n.append(el('span', { className: 'pt-dev-sub' }, ip0));
            drag(n, d);
            $('ptCanvas').appendChild(n);
        });
        if (api.drawClusters) api.drawClusters($('ptCanvas'));
        if (api.onDraw) api.onDraw();
    }

    function drag(n, d) {
        n.onpointerdown = function (ev) {
            var sx = ev.clientX, sy = ev.clientY, x = d.x, y = d.y, moved = false;
            n.setPointerCapture(ev.pointerId);
            n.onpointermove = function (e) {
                var dx = (e.clientX - sx) / zoom, dy = (e.clientY - sy) / zoom;
                if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
                moved = true;
                d.x = Math.max(48, Math.min(1352, Math.round(x + dx)));
                d.y = Math.max(30, Math.min(860, Math.round(y + dy)));
                n.style.left = d.x + 'px'; n.style.top = d.y + 'px';
            };
            n.onpointerup = function () {
                n.onpointermove = n.onpointerup = null;
                if (moved) { touch(); draw(); } else clickDev(d);
            };
        };
    }

    // cửa sổ nổi kéo được bằng thanh tiêu đề (giống cửa sổ thiết bị của Packet Tracer)
    function makeDraggable(win, head) {
        head.style.cursor = 'move';
        head.onpointerdown = function (e) {
            if (e.target.closest('button') || window.innerWidth <= 980) return;
            var host = win.parentNode.getBoundingClientRect(), r = win.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
            var mv = function (m) {
                win.style.left = Math.max(0, Math.min(host.width - 80, m.clientX - host.left - ox)) + 'px';
                win.style.top = Math.max(0, Math.min(host.height - 30, m.clientY - host.top - oy)) + 'px';
            };
            var up = function () { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); };
            document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); e.preventDefault();
        };
    }

    function pickPort(d, done) {
        var p = $('ptPanel'); p.hidden = false; p.textContent = ''; p.classList.remove('pt-panel-wide');
        p.append(el('div', { className: 'pt-dlg-head' }, null));
        p.firstChild.append(el('span', null, 'Chọn cổng: ' + d.name + ' (' + shortModel(d.model) + ')'), el('button', { type: 'button', onclick: function () { p.hidden = true; from = null; } }, '✕'));
        makeDraggable(p, p.firstChild);
        var body = el('div', { className: 'pt-dlg-body' }), grid = el('div', { className: 'pt-port-grid' });
        var con = cableType === 'console', cp = S.conPort(d), oc = cableType === 'octal';
        var free = con ? (cp ? [cp] : []).concat(d.order.filter(function (pn) { return /Ethernet/.test(pn); })).filter(function (pn) { return !net.link(d.id, pn); }) : d.order.concat(oc ? [cp === 'Console' ? cp : null, S.asyncPort(d)].filter(Boolean) : []).filter(function (pn) { return !net.link(d.id, pn); });
        if (!free.length) body.append(el('p', null, con ? 'Không còn cổng trống cắm được cáp console.' : 'Tất cả cổng đều đã nối dây.'));
        free.forEach(function (pn) {
            var btn = el('button', { type: 'button', className: 'pt-port-btn', onclick: function () { p.hidden = true; done(pn); } });
            if (!con && window.CiscoPhysical && window.CiscoPhysical.miniPortIcon) {
                btn.append(window.CiscoPhysical.miniPortIcon(pn, net.portUp(d, pn), false));
            }
            btn.append(el('span', null, pn));
            grid.append(btn);
        });
        body.append(grid); p.append(body);
    }

    var PDU_COLORS = ['#e41e26', '#1fa64a', '#1d6fd1', '#f2a900', '#8e44ad', '#00a8b5'], pduNum = 0;
    function renderPdu() {
        var tb = $('ptPduBody'); tb.textContent = '';
        pduList.forEach(function (row, idx) {
            var tr = el('tr'), fire = el('button', { type: 'button', className: 'pt-fire', title: 'Fire: gửi lại PDU này' });
            fire.append(el('img', { src: '/img/cisco/' + (row.ok ? 'pdu-ok.svg' : 'pdu-drop.svg'), className: 'pt-pdu-ico', alt: '' }));
            fire.onclick = function () { api.firePdu(row); };
            var c = el('td'), sw = el('span', { className: 'pt-pdu-sw' }); sw.style.background = row.color; c.append(sw);
            var del = el('button', { type: 'button', className: 'pt-pdu-del', title: 'Xoá PDU này' }, '(delete)');
            del.onclick = function () { pduList.splice(idx, 1); renderPdu(); };
            var f = el('td'); f.append(fire);
            var st = el('td', { className: row.ok ? 'pt-pdu-ok' : 'pt-pdu-fail' }, row.ok ? 'Successful' : 'Failed');
            var dl = el('td'); dl.append(del);
            tr.append(f, st, el('td', null, row.src), el('td', null, row.dst), el('td', null, row.type), c, el('td', null, row.sec), el('td', null, 'N'), el('td', null, String(row.num)), (function () { var td = el('td'); td.append(el('button', { type: 'button', className: 'pt-pdu-del pt-pdu-editbtn', onclick: function () { api.editPdu(row); } }, '(edit)')); return td; })(), dl);
            tb.append(tr);
        });
    }
    function addPduRow(srcName, dstName, type, ok, err, sec, srcId, dstId) {
        pduList.unshift({ src: srcName, dst: dstName, type: type, ok: ok, err: err, sec: sec, srcId: srcId, dstId: dstId, num: ++pduNum, color: PDU_COLORS[pduNum % PDU_COLORS.length] });
        if (pduList.length > 20) pduList.pop();
        renderPdu();
    }

    function sendPing(src, d) {
        var ips = net.l3ifs(d).filter(function (i) { return i.ip; });
        if (!ips.length) { beep(200, 0.14, 'sawtooth'); return status(d.name + ' chưa có địa chỉ IP.'); }
        var start = net.events.length, t0 = performance.now(), res = net.echo(src, ips[0].ip, { queue: true });
        var sec = ((performance.now() - t0) / 1000).toFixed(3);
        addPduRow(src.name, d.name, 'ICMP', res.ok, res.err, sec, src.id, d.id);
        beep(res.ok ? 880 : 210, res.ok ? 0.1 : 0.16, res.ok ? 'sine' : 'sawtooth');
        status(src.name + ' → ' + d.name + ' (' + ips[0].ip + '): ' + (res.ok ? 'Thành công' : 'Thất bại (' + res.err + ')') + ', ' + sec + 's');
        draw(); play(start);
    }

    function clickDev(d) {
        if (api.onDevClick && api.onDevClick(d)) return;
        if (tool === 'del') {
            net.removeDevice(d.id); delete terms[d.id];
            if (sel === d.id) { sel = null; $('ptPanel').hidden = true; }
            beep(260, 0.08, 'triangle'); touch(); status('Đã xoá ' + d.name); return draw();
        }
        if (tool === 'wire') {
            return pickPort(d, function (port) {
                if (!from) { from = { d: d, port: port }; return status('Đã chọn ' + d.name + ' (' + port + '). Bấm thiết bị đích để nối.'); }
                var r = net.connect(from.d.id, from.port, d.id, port, cableType); from = null;
                if (r.ok) { beep(660, 0.07); touch(); status('Đã nối dây (' + r.link.cable + ').' + (r.link.cable === 'console' ? (r.link.ok ? ' Dây console: mở Desktop → Terminal của PC/Laptop để quản trị.' : ' Cắm sai cổng (đèn đỏ): console phải nối RS 232 ↔ Console.') : ' Cổng router mặc định tắt: dùng no shutdown.')); }
                else { beep(200, 0.14, 'sawtooth'); status(r.error); }
                draw();
            });
        }
        if (tool === 'ping') {
            if (!from) { from = d; beep(520, 0.05); return status('PDU từ ' + d.name + ': bấm thiết bị đích.'); }
            var src = from; from = null;
            return sendPing(src, d);
        }
        sel = d.id;
        activeTab = S.isHost(d) ? 'desktop' : 'cli';
        openDialog(d);
        draw();
    }

    function openDialog(d) {
        var p = $('ptPanel'); p.hidden = false; p.textContent = '';
        var head = el('div', { className: 'pt-dlg-head' });
        head.append(
            el('span', null, d.name),
            el('button', { type: 'button', title: 'Đóng', onclick: function () { p.hidden = true; sel = null; draw(); } }, '✕')
        );
        makeDraggable(p, head);
        var iot = window.CiscoIoT.has(d);
        var board = iot && S.isHost(d);
        if (iot && !(board && activeTab === 'config')) activeTab = 'program';
        var tabs = iot ? [['program', 'Programming']].concat(board ? [['config', 'Config']] : []) : S.isHost(d)
            ? [['physical', 'Physical'], ['config', 'Config'], ['desktop', 'Desktop'], d.type === 'server' ? ['services', 'Services'] : null].filter(Boolean)
            : [['physical', 'Physical'], ['config', 'Config'], ['cli', 'CLI']];
        var tabBar = el('div', { className: 'pt-dlg-tabs' });
        tabs.forEach(function (t) {
            tabBar.append(el('button', {
                type: 'button', className: 'pt-dlg-tab' + (activeTab === t[0] ? ' on' : ''),
                onclick: function () { activeTab = t[0]; openDialog(d); }
            }, t[1]));
        });
        p.classList.toggle('pt-panel-wide', activeTab === 'physical');
        var body = el('div', { className: 'pt-dlg-body' });
        p.append(head, tabBar, body);

        if (activeTab === 'config') {          // Display Name: tên hiển thị trên sơ đồ (khác hostname cấu hình)
            var nameRow = el('label', { className: 'pt-dname' }), nameIn = el('input', { value: d.name, spellcheck: false });
            nameIn.onchange = function () {
                var v = nameIn.value.trim();
                if (!v || Object.keys(net.devs).some(function (k) { return k !== d.id && net.devs[k].name === v; })) { nameIn.value = d.name; return status(v ? 'Tên "' + v + '" đã có thiết bị khác dùng' : 'Tên không được để trống'); }
                d.name = v; head.firstChild.textContent = v; touch(); draw();
            };
            nameRow.append(el('span', null, 'Display Name'), nameIn);
            body.append(nameRow);
        }
        if (activeTab === 'desktop') { window.CiscoIoT.usbPanel(body, net, d); if (d.type === 'server') window.CiscoIoT.monitor(body, net, d); }
        if (activeTab === 'program') window.CiscoIoT.panel(body, net, d, touch);
        else if (activeTab === 'physical') renderPhysical(body, d);
        else if (activeTab === 'config') { if (S.isHost(d)) hostForm(body, d); else renderConfig(body, d); }
        else if (activeTab === 'services') renderServices(body, d);
        else if (activeTab === 'desktop') {
            var apps = el('div', { className: 'pt-desktop-apps' });
            var ipBtn = el('button', { type: 'button', className: 'pt-app-tile on', onclick: function () { hostSec.hidden = false; termSec.hidden = true; conSec.hidden = true; ipBtn.classList.add('on'); cmdBtn.classList.remove('on'); termBtn.classList.remove('on'); } });
            ipBtn.append(el('img', { src: '/img/cisco/app-ipconfig.svg', alt: '' }), el('span', null, 'IP Config'));
            var cmdBtn = el('button', { type: 'button', className: 'pt-app-tile', onclick: function () { hostSec.hidden = true; termSec.hidden = false; conSec.hidden = true; cmdBtn.classList.add('on'); ipBtn.classList.remove('on'); termBtn.classList.remove('on'); } });
            cmdBtn.append(el('img', { src: '/img/cisco/app-cmd.svg', alt: '' }), el('span', null, 'Command Prompt'));
            var termBtn = el('button', { type: 'button', className: 'pt-app-tile', onclick: function () { hostSec.hidden = true; termSec.hidden = true; conSec.hidden = false; ipBtn.classList.remove('on'); cmdBtn.classList.remove('on'); termBtn.classList.add('on'); showConsole(); } });
            termBtn.append(el('img', { src: '/img/cisco/app-terminal.svg', alt: '' }), el('span', null, 'Terminal'));
            apps.append(ipBtn, cmdBtn, termBtn);
            if (d.type === 'server') {
                var srvBtn = el('button', { type: 'button', className: 'pt-app-tile', onclick: function () { activeTab = 'services'; openDialog(d); } });
                srvBtn.append(el('img', { src: '/img/cisco/app-services.svg', alt: '' }), el('span', null, 'Services'));
                apps.append(srvBtn);
            }
            var hostSec = el('div', { style: 'display:flex;flex-direction:column;gap:6px' });
            var termSec = el('div', { style: 'flex:1;display:flex;flex-direction:column' });
            var conSec = el('div', { style: 'flex:1;display:flex;flex-direction:column;gap:6px' });
            // Terminal: chỉ dùng được khi có dây console từ cổng RS 232 tới cổng Console của router/switch
            var showConsole = function () {
                conSec.textContent = '';
                var cl = S.conPort(d) && net.link(d.id, S.conPort(d)), peer = cl && net.devs[net.peerOf(cl, d.id, S.conPort(d)).dev];
                if (!peer || !cl.ok) return conSec.append(el('p', { className: 'pt-msg' }, 'Chưa có dây console. Chọn Connections → Console, nối cổng RS 232 của ' + d.name + ' với cổng Console của router/switch.'));
                conSec.append(el('p', { className: 'pt-pct' }, 'Terminal — đang nối console tới ' + peer.name + ' (' + shortModel(peer.model) + ')'));
                var holder = el('div', { style: 'flex:1;display:flex;flex-direction:column' }); conSec.append(holder); terminal(holder, peer);
            };
            hostForm(hostSec, d);
            terminal(termSec, d);
            termSec.hidden = true; conSec.hidden = true;
            body.append(apps, hostSec, termSec, conSec);
        }
        else {
            // Cáp Octal: router có cổng Async mở được console của thiết bị ở đầu kia
            var ap = S.asyncPort(d), ol = ap && net.link(d.id, ap), far = ol && net.devs[net.peerOf(ol, d.id, ap).dev];
            if (!far) return terminal(body, d);
            var box = el('div', { style: 'flex:1;display:flex;flex-direction:column;gap:6px' }), holder = el('div', { style: 'flex:1;display:flex;flex-direction:column' });
            var open = function (x) { holder.textContent = ''; terminal(holder, x); };
            var bar = el('div', null); bar.append(el('button', { type: 'button', onclick: function () { open(d); } }, d.name), el('button', { type: 'button', onclick: function () { open(far); } }, 'Octal → console ' + far.name));
            box.append(bar, holder); body.append(box); open(d);
        }
    }

    function renderPhysical(body, d) {
        if (window.CiscoPhysical && window.CiscoPhysical.renderPhysicalPanel) {
            return window.CiscoPhysical.renderPhysicalPanel(body, net, d);
        }
        var rack = el('div', { className: 'pt-rack' });
        rack.append(el('div', { className: 'pt-rack-title' }, 'FACEPLATE — ' + d.model + ' (' + d.order.length + ' cổng)'));
        var ports = el('div', { className: 'pt-rack-ports' });
        d.order.forEach(function (pn) {
            var up = net.portUp(d, pn), j = el('div', { className: 'pt-jack' + (up ? ' up' : '') });
            j.append(el('div', { className: 'led' }), el('div', null, S.shortIf(pn)));
            ports.append(j);
        });
        rack.append(ports);
        body.append(rack, el('p', { style: 'font-size:12px;color:#3d5364;margin:4px 0 0' }, 'Đèn xanh: cổng đang hoạt động (up). Đèn đỏ: chưa nối hoặc đang shutdown.'));
    }

    function renderConfig(body, d) {
        var f = el('div', { className: 'pt-form' });
        var hn = el('input', { value: d.cfg.hostname || d.name });
        hn.onchange = function () {
            if (/^[A-Za-z][\w-]{0,62}$/.test(hn.value.trim())) { d.cfg.hostname = hn.value.trim(); touch(); draw(); openDialog(d); }
        };
        f.append(el('span', null, 'Hostname'), hn);
        body.append(f);
        var list = el('div', { className: 'pt-if-list' });
        d.order.forEach(function (pn) {
            var port = d.ports[pn], row = el('div', { className: 'pt-if-row' });
            var up = net.portUp(d, pn);
            row.append(
                el('strong', null, S.shortIf(pn)),
                el('span', null, port.ip ? (port.ip + ' / ' + (port.mask || '255.255.255.0')) : '—'),
                el('span', { className: up ? 'pt-badge-up' : 'pt-badge-dn' }, up ? 'UP' : 'DOWN')
            );
            list.append(row);
        });
        body.append(list);
    }

    function renderServices(body, d) {
        var c = d.svc.dhcp, f = el('div', { className: 'pt-form' });
        var isIp = function (v) { return S.ip2n(v) !== null; };
        var on = el('input', { type: 'checkbox', checked: c.on });
        on.onchange = function () { c.on = on.checked; touch(); };
        f.append(el('span', null, 'Bật DHCP server'), on);
        function field(label, val, set, check) {
            var i = el('input', { value: val || '' });
            i.onchange = function () {
                var v = i.value.trim();
                if (v && check && !check(v)) return status(label + ' không hợp lệ: ' + v);
                set(v || null); touch();
            };
            f.append(el('span', null, label), i);
        }
        field('Địa chỉ bắt đầu', c.start, function (v) { c.start = v; }, isIp);
        field('Mask cấp phát', c.mask, function (v) { c.mask = v; }, function (v) { return S.validMask(S.ip2n(v)); });
        field('Gateway cấp phát', c.gw, function (v) { c.gw = v; }, isIp);
        body.append(f);
    }

    function hostForm(body, d) {
        var port = d.ports[d.order[0]], f = el('div', { className: 'pt-form' });
        var isIp = function (v) { return S.ip2n(v) !== null; };
        var field = function (label, val, set, check) {
            var i = el('input', { value: val || '' });
            i.onchange = function () {
                var v = i.value.trim();
                if (v && check && !check(v)) return status(label + ' không hợp lệ: ' + v);
                set(v || null); touch(); draw();
            };
            f.append(el('span', null, label), i);
        };
        field('IPv4 Address', port.ip, function (v) { port.ip = v; if (v && !port.mask) port.mask = '255.255.255.0'; openDialog(d); }, isIp);
        field('Subnet Mask', port.mask, function (v) { port.mask = v; }, function (v) { return S.validMask(S.ip2n(v)); });
        field('Default Gateway', d.gw, function (v) { d.gw = v; }, isIp);
        field('IPv6 Address/Prefix', port.ip6 && S.v6.fmt(port.ip6.a) + '/' + port.ip6.len, function (v) { port.ip6 = v && S.v6.cidr(v); }, S.v6.cidr);
        field('IPv6 Gateway', port.gw6 && S.v6.fmt(port.gw6), function (v) { port.gw6 = v && S.v6.parse(v); }, S.v6.parse);
        field('DNS Server', d.dns, function (v) { d.dns = v; }, isIp);
        field('IPv6 DNS Server', d.dns6 && S.v6.fmt(d.dns6), function (v) { d.dns6 = v && S.v6.parse(v); }, S.v6.parse);
        body.append(f, el('button', {
            type: 'button', className: 'pt-tbtn',
            onclick: function () { var r = net.dhcpRequest(d); status(r ? 'DHCP cấp ' + r.ip : 'DHCP thất bại'); if (r) { beep(760, 0.08); touch(); } openDialog(d); draw(); }
        }, '↻ Xin IP bằng DHCP'));
    }

    function terminal(body, d) {
        var fresh = !terms[d.id], t = terms[d.id] = terms[d.id] || S.cli.term();
        if (fresh) t.out = S.isHost(d) ? 'Cisco Packet Tracer PC Command Line 1.0\n' : '\nPress RETURN to get started!\n\n';
        var box = el('div', { className: 'pt-term' }), out = el('pre', null, t.out);
        var label = el('label'), prompt = el('span'), input = el('input', { autocomplete: 'off', spellcheck: false, autocapitalize: 'off' }), at = t.hist.length;
        var show = function () { out.textContent = t.out; prompt.textContent = S.cli.prompt(d, t); input.type = t.ask === 'enable' ? 'password' : 'text'; out.scrollTop = out.scrollHeight; };
        input.onkeydown = function (e) {
            if (e.key === 'Enter') {
                var line = input.value, secret = t.ask === 'enable'; input.value = '';
                t.out += S.cli.prompt(d, t) + (secret ? '' : line) + '\n';
                if (line.trim() && !secret) t.hist.push(line); at = t.hist.length;
                var start = net.events.length, t0 = performance.now(), r;
                try { r = S.cli.exec(net, d, t, line); } catch (x) { r = '% Lỗi mô phỏng: ' + x.message; }
                if (r) t.out += r + '\n';
                if (line.trim() && !secret && api.onCmd) api.onCmd(d, line);
                if (line.trim()) status('Lệnh chạy trong ' + ((performance.now() - t0) / 1000).toFixed(3) + ' giây');
                if (!S.isHost(d) ? !/^\s*((do\s+)?sho?w?\s|ping|trace|.*\?$)/.test(line) : /renew/.test(line)) touch();
                show(); draw(); play(start);
            } else if (e.key === '?' && !S.isHost(d) && !t.ask) {
                e.preventDefault();
                t.out += S.cli.prompt(d, t) + input.value + '?\n  ' + (S.cli.next(t.mode, input.value).list.join('\n  ') || '<cr>') + '\n'; show();
            } else if (e.ctrlKey && e.key.toLowerCase() === 'z' && !S.isHost(d) && !/^(user|priv)$/.test(t.mode)) {
                e.preventDefault(); t.out += S.cli.prompt(d, t) + '^Z\n'; t.mode = 'priv'; input.value = ''; show();
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault(); at = Math.max(0, Math.min(t.hist.length, at + (e.key === 'ArrowUp' ? -1 : 1))); input.value = t.hist[at] || '';
            } else if (e.key === 'Tab' && !S.isHost(d)) {
                e.preventDefault(); var n = S.cli.next(t.mode, input.value);
                if (n.list.length === 1 && n.list[0][0] !== '<') input.value = input.value.slice(0, input.value.length - n.typing.length) + n.list[0] + ' ';
            }
        };
        label.append(prompt, input); box.append(out, label); body.append(box); show();
    }

    // Animated Envelope Packet in Simulation mode
    function drawEnvelope(svg, a, b, isArp) {
        var g = svgEl(svg, 'g');
        var color = isArp ? '#a962db' : '#f5b82e', stroke = isArp ? '#5a2282' : '#9c6c06';
        svgEl(g, 'rect', { x: -11, y: -7, width: 22, height: 14, rx: 2, fill: color, stroke: stroke, 'stroke-width': 1.4 });
        svgEl(g, 'polyline', { points: '-10,-6 0,2 10,-6', fill: 'none', stroke: stroke, 'stroke-width': 1.2 });
        var anim = svgEl(g, 'animateMotion', { dur: '0.62s', fill: 'freeze', begin: 'indefinite', path: 'M' + a.x + ',' + a.y + ' L' + b.x + ',' + b.y });
        svg.appendChild(g);
        if (anim.beginElement) anim.beginElement();
    }

    var sim = { list: [], i: -1, box: null };
    function simStop() { clearInterval(timer); timer = null; }
    function simStep(k) {
        if (k < 0 || k >= sim.list.length) return simStop();
        sim.i = k; var e = sim.list[k], a = net.devs[e.from.dev], b = net.devs[e.to.dev], p = e.pdu || {};
        draw(); var pa = a && (api.rep ? api.rep(a.id) : a), pb = b && (api.rep ? api.rep(b.id) : b); if (pa && pb && pa !== pb) drawEnvelope($('ptWires'), pa, pb, e.kind === 'ARP');
        Array.prototype.forEach.call(sim.rows.children, function (r, n) { r.classList.toggle('on', n === k); });
        sim.rows.children[k].scrollIntoView({ block: 'nearest' });
        var ip = p.ip, arp = p.arp;
        sim.info.textContent = ['Tại: ' + (a ? a.name : '?') + ' → ' + (b ? b.name : '?'),
            'Layer 1: ' + e.from.port + ' → ' + (e.to.port || '-'),
            p.smac ? 'Layer 2: ' + p.smac + ' → ' + p.dmac + (e.vlan ? ' (802.1Q VLAN ' + e.vlan + ')' : '') : '',
            ip ? 'Layer 3: IP ' + ip.src + ' → ' + ip.dst + ', TTL ' + ip.ttl + (ip.icmp ? ', ICMP type ' + ip.icmp.type : '') : '',
            arp ? 'ARP ' + (arp.op === 'req' ? 'request' : 'reply') + ': ' + arp.sip + ' → ' + arp.tip : '', e.info].filter(Boolean).join('\n');
    }
    function play(start) {
        var list = net.events.slice(start); if (!watching || !list.length) return;
        simStop(); simPanel(); sim.list = list; sim.i = -1; sim.rows.textContent = '';
        list.forEach(function (e, n) {
            var a = net.devs[e.from.dev], b = net.devs[e.to.dev];
            sim.rows.append(el('button', { type: 'button', onclick: function () { simStop(); simStep(n); } }, (n + 1) + '. ' + (a ? a.name : '?') + ' → ' + (b ? b.name : '?') + '  [' + e.kind + ']'));
        });
        simStep(0);
    }
    function simPanel() {
        if (sim.box) { sim.box.hidden = false; return; }
        var btn = function (label, fn) { return el('button', { type: 'button', className: 'pt-tbtn', onclick: fn }, label); };
        var bar = el('div', { className: 'pt-sim-bar' });
        sim.box = el('div', { className: 'pt-sim-panel' }); sim.rows = el('div', { className: 'pt-sim-rows' }); sim.info = el('pre');
        bar.append(btn('◀ Back', function () { simStop(); simStep(sim.i - 1); }), btn('Capture / Forward ▶', function () { simStop(); simStep(sim.i + 1); }),
            btn('⏯ Auto', function () { if (timer) return simStop(); timer = setInterval(function () { simStep(sim.i + 1); }, 750); }));
        sim.box.append(el('strong', null, 'Event List'), bar, sim.rows, el('strong', null, 'PDU Information'), sim.info);
        $('ptStage').parentNode.append(sim.box);
    }

    // Top tools wiring
    function setTool(nextTool) {
        tool = nextTool; from = null; placing = null; $('ptCanvas').classList.remove('placing');
        Array.prototype.forEach.call(document.querySelectorAll('.pt-toolbar [data-tool]'), function (b) {
            b.classList.toggle('on', b.getAttribute('data-tool') === tool);
        });
        $('ptCanvas').setAttribute('data-tool', tool); if (api.onTool) api.onTool(tool);
        renderPalette();
        var msg = { select: 'Chọn thiết bị để mở cấu hình, hoặc kéo để di chuyển.', del: 'Bấm vào thiết bị cần xoá.', ping: 'Gửi PDU: bấm thiết bị nguồn, sau đó bấm thiết bị đích.', wire: 'Nối dây (' + cableType + '): bấm thiết bị thứ nhất.' };
        status(msg[tool] || '');
    }
    Array.prototype.forEach.call(document.querySelectorAll('.pt-toolbar [data-tool]'), function (b) {
        b.onclick = function () { setTool(b.getAttribute('data-tool')); };
    });

    // Bottom Dock Category + Palette
    var CABLES = [
        ['auto', 'Tự động', 'cable-auto.svg', 'Automatically Choose Connection Type'],
        ['console', 'Console', 'cable-console.svg', 'Console (RS 232 ↔ Console)'],
        ['straight', 'Thẳng', 'cable-straight.svg', 'Copper Straight-Through'],
        ['cross', 'Chéo', 'cable-cross.svg', 'Copper Cross-Over'],
        ['fiber-s', 'Quang S', 'cable-fiber-s.svg', 'Fiber (Single-Mode)'],
        ['fiber-m', 'Quang M', 'cable-fiber-m.svg', 'Fiber (Multi-Mode)'],
        ['phone', 'Phone', 'cable-phone.svg', 'Phone'],
        ['coax', 'Coaxial', 'cable-coax.svg', 'Coaxial'],
        ['serial', 'Serial DCE', 'cable-serial.svg', 'Serial DCE'],
        ['serial-dte', 'Serial DTE', 'cable-serial-dte.svg', 'Serial DTE'],
        ['octal', 'Octal', 'cable-octal.svg', 'Octal'],
        ['iot', 'IoT', 'cable-iot.svg', 'IoT Custom Cable'],
        ['usb', 'USB', 'cable-usb.svg', 'USB']
    ];
    // Dock thiết bị 2 tầng như Packet Tracer: nhóm lớn → nhóm con (hàng icon dưới) → danh sách model
    var HOME = ['Home-VoIP-PT', 'Analog-Phone-PT', 'Embedded-Server-PT', 'MCU-PT', 'Thing', 'DLC100', 'Power-Distribution-Device', 'SBC-PT'], NETSRV = ['Central-Office-Server', 'Meraki-Server', 'NetworkController'];
    var isEnd = function (i) { return i.type === 'pc' || i.type === 'laptop' || i.type === 'server'; };
    var CATS = {
        network: { name: 'Network Devices', subs: [
            ['routers', 'Routers', 'router', function (m, i) { return i.type === 'router'; }],
            ['switches', 'Switches', 'switch', function (m, i) { return i.type === 'switch'; }],
            ['hubs', 'Hubs', 'hub', function (m, i) { return i.type === 'hub' && (!i.group || i.group === 'hub'); }],
            ['wireless', 'Wireless Devices', 'ap', function (m, i) { return i.group === 'wireless'; }],
            ['security', 'Security', 'firewall', function (m, i) { return i.group === 'security' && i.icon === 'firewall'; }],
            ['wan', 'WAN Emulation', 'cloud', function (m, i) { return i.group === 'security' && i.icon === 'cloud'; }]
        ] },
        end: { name: 'End Devices', subs: [
            ['enddev', 'End Devices', 'pc', function (m, i) { return isEnd(i) && HOME.indexOf(m) < 0 && NETSRV.indexOf(m) < 0; }],
            ['home', 'Home / IoT', 'tv', function (m) { return HOME.indexOf(m) >= 0; }],
            ['netsrv', 'Network Servers', 'server', function (m) { return NETSRV.indexOf(m) >= 0; }]
        ] },
        connections: { name: 'Connections', subs: [['cables', 'Connections', 'cable-auto']] }
    };
    var ORDER = {
        routers: ['PT8200', 'ISR4331', 'ISR4321', 'IR8340', '1941', '2901', '2911', '819HG-4G-IOX', '819HGW', '829', 'CGR1240', 'IR1101', 'Router-PT', 'C8300-1N1S-4T2X', 'C8500-12X', 'NCS-5501'],
        enddev: ['PC-PT', 'Laptop-PT', 'Server-PT', 'Printer-PT', 'TabletPC-PT', 'SMARTPHONE-PT', 'TV-PT', 'WiredEndDevice-PT', 'WirelessEndDevice-PT']
    };
    var activeSub = { network: 'routers', end: 'enddev', connections: 'cables' };
    function catName(t) { $('ptCatName').textContent = t; }
    function placeDevice(m, x, y) {
        var d = net.addDevice(m, { x: Math.max(50, Math.round(x)), y: Math.max(40, Math.round(y)) });
        beep(580, 0.05); touch(); draw(); status('Đã thêm ' + d.name + ' (' + shortModel(m) + ').');
    }
    function canvasPos(e) { var r = $('ptCanvas').getBoundingClientRect(); return [(e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom]; }
    function renderPalette() {
        var pal = $('ptPalette'); pal.textContent = '';
        var cat = CATS[activeCat] || CATS.network, sub = cat.subs.filter(function (x) { return x[0] === activeSub[activeCat]; })[0] || cat.subs[0];
        var subs = $('ptSubs'); subs.textContent = ''; subs.hidden = cat.subs.length < 2;
        cat.subs.forEach(function (sd) {
            var b = el('button', { type: 'button', className: 'pt-sub' + (sd === sub ? ' on' : ''), title: sd[1] });
            b.append(el('img', { src: '/img/cisco/' + sd[2] + '.svg', alt: sd[1], draggable: false }));
            b.onclick = function () { activeSub[activeCat] = sd[0]; renderPalette(); };
            b.onmouseenter = function () { catName(sd[1]); }; b.onmouseleave = function () { catName(sub[1]); };
            subs.append(b);
        });
        catName(sub[1]);
        if (activeCat === 'connections') {
            CABLES.forEach(function (c) {
                var btn = el('button', {
                    type: 'button', className: 'pt-pal-item pt-pal-cable' + (tool === 'wire' && cableType === c[0] ? ' on' : ''), title: c[1],
                    onclick: function () { cableType = c[0]; setTool('wire'); }
                });
                btn.onmouseenter = function () { catName(c[3]); }; btn.onmouseleave = function () { catName(sub[1]); };
                btn.append(el('img', { src: '/img/cisco/' + c[2], alt: c[1], draggable: false }));
                pal.append(btn);
            });
            return;
        }
        var models = Object.keys(S.MODELS).filter(function (m) { return sub[3](m, S.MODELS[m]); });
        var ord = ORDER[sub[0]] || [];
        models.sort(function (a, b) { var x = ord.indexOf(a), y = ord.indexOf(b); return (x < 0 ? 999 : x) - (y < 0 ? 999 : y); });
        models.forEach(function (m) {
            var info = S.MODELS[m];
            var btn = el('button', {
                type: 'button', className: 'pt-pal-item' + (placing === m ? ' on' : ''), title: shortModel(m) + ' — ' + info.label + '. Bấm rồi bấm vào sơ đồ, hoặc kéo thả.', draggable: true,
                onclick: function () { setTool('select'); placing = m; renderPalette(); $('ptCanvas').classList.add('placing'); status('Bấm vào sơ đồ để đặt ' + shortModel(m) + ' (Esc để huỷ), hoặc kéo thả từ danh sách.'); }
            });
            btn.ondragstart = function (e) { e.dataTransfer.setData('text/plain', 'pt-model:' + m); e.dataTransfer.effectAllowed = 'copy'; };
            btn.onmouseenter = function () { catName(shortModel(m) + ' — ' + info.label); }; btn.onmouseleave = function () { catName(sub[1]); };
            btn.append(el('img', { src: '/img/cisco/' + iconOf(m) + '.svg', alt: info.label, draggable: false }), el('span', null, shortModel(m)));
            pal.append(btn);
        });
    }
    $('ptCanvas').addEventListener('click', function (e) {
        if (!placing || e.target.closest('.pt-dev') || e.target.closest('.pt-note')) return;
        var m = placing, q = canvasPos(e); placing = null; $('ptCanvas').classList.remove('placing');
        placeDevice(m, q[0], q[1]); renderPalette();
    });
    $('ptCanvas').addEventListener('dragover', function (e) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    $('ptCanvas').addEventListener('drop', function (e) {
        var t = e.dataTransfer.getData('text/plain'); if (!/^pt-model:/.test(t)) return;
        e.preventDefault(); var m = t.slice(9); if (!S.MODELS[m]) return; var q = canvasPos(e); placing = null; $('ptCanvas').classList.remove('placing'); placeDevice(m, q[0], q[1]); renderPalette();
    });
    Array.prototype.forEach.call($('ptCats').querySelectorAll('.pt-cat'), function (b) {
        b.onclick = function () {
            activeCat = b.getAttribute('data-cat');
            Array.prototype.forEach.call($('ptCats').querySelectorAll('.pt-cat'), function (x) { x.classList.toggle('on', x === b); });
            renderPalette();
        };
        b.onmouseenter = function () { catName(b.getAttribute('data-name')); };
        b.onmouseleave = function () { var c = CATS[activeCat]; catName((c.subs.filter(function (x) { return x[0] === activeSub[activeCat]; })[0] || c.subs[0])[1]); };
    });

    // Realtime / Simulation toggle
    $('ptModeReal').onclick = function () {
        watching = false; simStop(); if (sim.box) sim.box.hidden = true;
        $('ptModeReal').classList.add('on'); $('ptModeSim').classList.remove('on');
        status('Chế độ Realtime.'); draw();
    };
    $('ptModeSim').onclick = function () {
        watching = true;
        $('ptModeSim').classList.add('on'); $('ptModeReal').classList.remove('on');
        status('Chế độ Simulation: chọn Add Simple PDU (P), bấm thiết bị nguồn rồi thiết bị đích để xem gói tin di chuyển.'); draw();
    };
    $('ptClearPdu').onclick = function () { pduList = []; renderPdu(); status('Đã xoá danh sách PDU.'); };
    $('ptPduNew').onclick = function () { setTool('ping'); };
    $('ptPduToggle').onclick = function () { $('ptPduWrap').hidden = !$('ptPduWrap').hidden; };

    // Samples
    var sampleSel = $('ptSample');
    ['Bài mẫu...'].concat(Object.keys(S.SAMPLES)).forEach(function (n) { sampleSel.add(new Option(n, n)); });
    sampleSel.onchange = function () {
        var make = S.SAMPLES[sampleSel.value]; sampleSel.selectedIndex = 0; if (!make) return;
        if (Object.keys(net.devs).length) return status('Bài mẫu chỉ nạp vào sơ đồ trống. Hãy tạo file .net mới.');
        make(net); touch(); draw(); beep(700, 0.08); status('Đã nạp bài mẫu. Dùng Add Simple PDU (P) rồi bấm 2 thiết bị để kiểm tra.');
    };

    // Sound toggle
    $('ptSound').onclick = function () {
        soundOn = !soundOn;
        $('ptSound').textContent = soundOn ? '🔊 Âm thanh' : '🔇 Tắt tiếng'; prefs.sound = soundOn; savePrefs();
    };

    // Zoom controls + Coordinates
    function setZoom(z) {
        zoom = Math.max(0.6, Math.min(1.6, Math.round(z * 10) / 10));
        $('ptCanvas').style.transform = 'scale(' + zoom + ')';
        $('ptZoomVal').textContent = Math.round(zoom * 100) + '%';
    }
    $('ptZoomIn').onclick = function () { setZoom(zoom + 0.1); };
    $('ptZoomOut').onclick = function () { setZoom(zoom - 0.1); };
    $('ptCanvas').onpointermove = function (e) {
        var r = $('ptCanvas').getBoundingClientRect();
        $('ptCoords').textContent = 'x: ' + Math.round((e.clientX - r.left) / zoom) + ', y: ' + Math.round((e.clientY - r.top) / zoom);
    };

    // Background + Logical / Physical workspace
    var bgKey = 'ptbg:' + P.file, bgImage = null, bgSel = $('ptBg'), bgFile = $('ptBgFile'), currentBg = 'gray';
    [['gray', 'Nền xám (mặc định)'], ['dots', 'Nền chấm'], ['none', 'Nền trắng'], ['10', 'Lưới 10'], ['25', 'Lưới 25'], ['50', 'Lưới 50'], ['100', 'Lưới 100'], ['city', 'Thành phố'], ['campus', 'Khuôn viên (Campus)'], ['building', 'Toà nhà'], ['intercity', 'Liên thành phố'], ['image', 'Ảnh đã chọn'], ['pick', 'Chọn ảnh từ máy...']].forEach(function (o) { bgSel.add(new Option(o[1], o[0])); });
    function applyBg(v) {
        var s = $('ptCanvas').style; s.background = '';
        if (v === 'gray') s.background = '#a0a0a0';
        else if (v === 'dots') s.background = 'radial-gradient(#b8c7d2 1px,transparent 1px) 0 0/20px 20px, #fff';
        else if (v === 'none') s.background = '#fff';
        else if (v === 'image' && bgImage) s.background = '#fff url("' + bgImage + '") 0 0/100% 100% no-repeat';
        else if (/^(city|campus|building|intercity)$/.test(v)) s.background = 'url("/img/cisco/bg-' + v + '.svg") 0 0/1400px 900px no-repeat';
        else if (+v) s.background = 'linear-gradient(#c3d0da 1px,transparent 1px) 0 0/' + v + 'px ' + v + 'px,linear-gradient(90deg,#c3d0da 1px,transparent 1px) 0 0/' + v + 'px ' + v + 'px,#fff';
        bgSel.value = v;
        Array.prototype.forEach.call($('ptPhysLevels').querySelectorAll('.pt-lv-btn'), function (b) { b.classList.toggle('on', b.getAttribute('data-bg') === v); });
    }
    function rememberBg(v) { try { localStorage.setItem(bgKey, v); if (bgImage) localStorage.setItem(bgKey + ':img', bgImage); } catch (e) { status('Ảnh quá lớn để nhớ cho lần sau.'); } }
    bgSel.onchange = function () {
        if (bgSel.value === 'pick' || (bgSel.value === 'image' && !bgImage)) { bgSel.value = currentBg; return bgFile.click(); }
        currentBg = bgSel.value; applyBg(currentBg); rememberBg(currentBg);
    };
    bgFile.onchange = function () {
        var f = bgFile.files[0]; if (!f) return;
        var url = URL.createObjectURL(f), img = new Image();
        img.onload = function () {
            var k = Math.min(1, 1400 / img.width), c = document.createElement('canvas');
            c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
            var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
            bgImage = c.toDataURL('image/jpeg', 0.8); URL.revokeObjectURL(url); currentBg = 'image'; applyBg(currentBg); rememberBg(currentBg);
        };
        img.onerror = function () { URL.revokeObjectURL(url); status('Không đọc được ảnh này.'); };
        img.src = url; bgFile.value = '';
    };
    $('ptWsLogical').onclick = function () {
        wsMode = 'logical'; $('ptWsLogical').classList.add('on'); $('ptWsPhysical').classList.remove('on');
        $('ptPhysLevels').hidden = true; applyBg(/^(city|campus|building|intercity)$/.test(currentBg) ? 'gray' : currentBg);
    };
    $('ptWsPhysical').onclick = function () {
        wsMode = 'physical'; $('ptWsPhysical').classList.add('on'); $('ptWsLogical').classList.remove('on');
        $('ptPhysLevels').hidden = false;
        currentBg = /^(city|campus|building|intercity)$/.test(currentBg) ? currentBg : 'city';
        applyBg(currentBg);
    };
    Array.prototype.forEach.call($('ptPhysLevels').querySelectorAll('.pt-lv-btn'), function (b) {
        b.onclick = function () { currentBg = b.getAttribute('data-bg'); applyBg(currentBg); rememberBg(currentBg); };
    });

    // Save
    function save() {
        // Đang sửa thẳng .pkt/.pka: tuyệt đối không ghi JSON đè lên file nhị phân
        if (P.direct) { if (api.directSave) api.directSave(); else status('Chưa mở xong file, chưa lưu được.'); return; }
        var body = JSON.stringify(net.toJSON());
        status('Đang lưu...');
        fetch('/code/cisco/save', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ dir: P.dir, file: P.file, content: body }) })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); }); })
            .then(function () { dirty = false; $('ptDirty').textContent = ''; beep(820, 0.08); status('Đã lưu lên GitHub.'); })
            .catch(function (e) { status('Lưu thất bại: ' + e.message); });
    }
    $('ptSave').onclick = save;
    document.addEventListener('keydown', function (e) {
        if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'Escape') { $('ptPanel').hidden = true; sel = null; placing = null; $('ptCanvas').classList.remove('placing'); setTool('select'); draw(); }
        else if (e.key === 'Delete') setTool('del');
    });
    document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } });
    window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

    Object.assign(api, { clickDev: clickDev, renderPdu: renderPdu, lastPdu: function () { return pduList[0]; }, getPrefs: function () { return prefs; }, setPref: function (k, v) { prefs[k] = v; if (k === 'sound') { soundOn = v; $('ptSound').textContent = v ? '🔊 Âm thanh' : '🔇 Tắt tiếng'; } savePrefs(); draw(); }, shortModel: shortModel, getNet: function () { return net; }, setNet: function (n) { net = n; sel = null; $('ptPanel').hidden = true; }, draw: draw, touch: touch, status: status, setTool: setTool, save: save, setZoom: setZoom, getZoom: function () { return zoom; },
        getTool: function () { return tool; }, getSel: function () { return sel; }, setSel: function (v) { sel = v; }, el: el, svgEl: svgEl, beep: beep, addPduRow: addPduRow, play: play, isDirty: function () { return dirty; }, clearDirty: function () { dirty = false; $('ptDirty').textContent = ''; },
        pickBg: function () { $('ptBgFile').click(); }, file: P.file, dir: P.dir, openDialog: openDialog, pduList: function () { return pduList; } });
    try { bgImage = localStorage.getItem(bgKey + ':img'); currentBg = localStorage.getItem(bgKey) || 'gray'; } catch (e) { /* ignore */ }
    applyBg(currentBg);
    renderPalette();
    draw();
})();
