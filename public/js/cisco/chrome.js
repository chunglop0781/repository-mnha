/* Khung giao diện kiểu Cisco Packet Tracer 8: menu thả xuống, icon thanh công cụ, đồng hồ, trợ giúp.
   Chỉ lo phần "vỏ" — mọi thao tác thật vẫn do ui.js / tools.js làm (menu chỉ bấm các nút có sẵn). */
(function () {
    'use strict';
    var U = window.CiscoUI, S = window.CiscoSim;
    if (!U || !S) return;
    var $ = function (id) { return document.getElementById(id); };
    var el = U.el;

    // ---------- icon (vẽ mới, nét đơn sắc) ----------
    var svg = function (p) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
    var ICONS = {
        ptNew: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
        ptOpen: '<path d="M3 7h6l2 2h10v10H3z"/><path d="M3 11h18" opacity=".5"/>',
        ptSaveB: '<path d="M4 4h13l3 3v13H4z"/><path d="M8 4v5h8V4"/><rect x="8" y="13" width="8" height="7"/>',
        ptPrint: '<path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="8" rx="1.5"/><rect x="7" y="14" width="10" height="6"/>',
        ptWizard: '<path d="M4 20L15 9"/><path d="M16 3l1 2.5 2.5 1-2.5 1L16 10l-1-2.5-2.5-1 2.5-1z"/><path d="M19 14l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/>',
        ptInfo: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.4v.2"/>',
        ptCopy: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
        ptPaste: '<rect x="5" y="5" width="14" height="16" rx="1.5"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M8.5 12h7M8.5 16h7"/>',
        ptUndo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6"/>',
        ptRedo: '<path d="M15 7l5 5-5 5"/><path d="M20 12H10a6 6 0 0 0-6 6"/>',
        ptZoomIn: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M7.5 10.5h6M10.5 7.5v6"/>',
        ptZoomReset: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M8 9.5h5M8 12h5"/>',
        ptZoomOut: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M7.5 10.5h6"/>',
        ptDrawBtn: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M8 16l6.5-6.5 2 2L10 18H8z"/>',
        ptPduWin: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9h16M8 13h8M8 16.5h5"/>',
        ptDevTable: '<rect x="3.5" y="5" width="17" height="14" rx="1"/><path d="M3.5 10h17M9 5v14M15 5v14"/>',
        ptCmdLog: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M7 10l3 2.5L7 15M12.5 15H17"/>',
        ptTiled: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 16l5-5 4 4 3-3 4 4"/><circle cx="9" cy="9" r="1.4"/>',
        ptViewport: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><rect x="8" y="9" width="8" height="6" stroke-dasharray="2 1.6"/>',
        select: '<rect x="3.5" y="3.5" width="13" height="13" stroke-dasharray="2.4 2"/><path d="M12 12l8 3.2-3.4 1.4 2.9 3.2-1.7 1.4-2.8-3.2-1.7 2.8z" fill="currentColor" stroke="none"/>',
        inspect: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
        del: '<path d="M6 6l12 12M18 6L6 18" stroke="#c62828" stroke-width="2.6"/>',
        resize: '<rect x="4" y="4" width="11" height="11" stroke-dasharray="2.4 2"/><path d="M14 14l7 7M21 15v6h-6"/>',
        note: '<path d="M5 4h14v12l-5 5H5z"/><path d="M14 21v-5h5"/><path d="M8.5 9h7M8.5 12.5h4"/>',
        line: '<path d="M5 19L19 5"/><circle cx="5" cy="19" r="1.4" fill="currentColor"/><circle cx="19" cy="5" r="1.4" fill="currentColor"/>',
        rect: '<rect x="4" y="6.5" width="16" height="11" rx=".5"/>',
        ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6"/>',
        free: '<path d="M4 17c3-9 5-9 6-4s3 4 5-1 3-3 5-5"/>',
        ping: '<rect x="3.5" y="6" width="17" height="12" rx="1.5" fill="#f4d06f" stroke="#7a5b00"/><path d="M3.8 6.6l8.2 6.4 8.2-6.4" stroke="#7a5b00"/>',
        complex: '<path d="M3.5 10l8.5-5 8.5 5v8.5a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3.5 18.5z" fill="#f4d06f" stroke="#7a5b00"/><path d="M3.8 10.4L12 16l8.2-5.6" stroke="#7a5b00"/><path d="M12 1.5l.9 1.8 2 .3-1.4 1.4.3 2-1.8-1-1.8 1 .3-2L9.1 3.6l2-.3z" fill="#e53935" stroke="none"/>'
    };
    var WICONS = {
        ptWBack: '<path d="M9 6L4 11l5 5"/><path d="M4 11h9a6 6 0 0 1 6 6"/>',
        ptWCluster: '<path d="M7 18a4 4 0 0 1-.6-7.9A5.5 5.5 0 0 1 17 8.5a4.3 4.3 0 0 1 .5 8.5z"/><path d="M12 11v5M9.5 13.5h5"/>',
        ptWMove: '<path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>',
        ptWTiled: ICONS.ptTiled, ptWViewport: ICONS.ptViewport,
        ptTimeReset: '<circle cx="12" cy="13" r="7"/><path d="M12 9v4l2.6 1.6M9 3h6"/>',
        ptTimeFwd: '<path d="M5 6l7 6-7 6zM13 6l7 6-7 6z" fill="currentColor"/>'
    };
    Object.keys(ICONS).forEach(function (k) { var b = $(k); if (b) b.innerHTML = svg(ICONS[k]); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-tool]'), function (b) { var k = b.getAttribute('data-tool'); if (ICONS[k]) b.innerHTML = svg(ICONS[k]); });
    Object.keys(WICONS).forEach(function (k) { var b = $(k); if (b) b.innerHTML = svg(WICONS[k]); });
    $('ptModeReal').insertAdjacentHTML('afterbegin', svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.2 2"/>'));
    $('ptModeSim').insertAdjacentHTML('afterbegin', svg('<circle cx="12" cy="12" r="8.5"/><path d="M10 8.5l5.5 3.5-5.5 3.5z" fill="currentColor"/>'));

    // ---------- nút phụ ----------
    var click = function (id) { var b = $(id); if (b) b.click(); };
    $('ptWTiled').onclick = function () { click('ptTiled'); };
    $('ptWViewport').onclick = function () { click('ptViewport'); };

    // ---------- đồng hồ ----------
    var t0 = Date.now(), offset = 0, pausedAt = null, p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    var hms = function (s) { return p2(Math.floor(s / 3600) % 24) + ':' + p2(Math.floor(s / 60) % 60) + ':' + p2(s % 60); };
    var simSec = function () { return Math.floor(((pausedAt || Date.now()) - t0) / 1000) + offset; };
    var envSec = function () { var e = U.getNet().annots.env; return simSec() + ((e && e.shift) || 0); };   // giờ của môi trường
    function tick() {
        $('ptTime').textContent = 'Time: ' + hms(simSec());
        $('ptClock').textContent = hms(envSec());
        var t = $('ptEnvTime'); if (t) t.textContent = hms(envSec());
    }
    $('ptTimeReset').onclick = function () { t0 = Date.now(); offset = 0; if (pausedAt) pausedAt = t0; tick(); U.status('Đã đặt lại đồng hồ mô phỏng về 00:00:00.'); };
    $('ptTimeFwd').onclick = function () { offset += 30; tick(); U.status('Fast Forward: đồng hồ mô phỏng +30 giây (mạng ở đây hội tụ ngay nên không cần chờ).'); };
    $('ptTimeFwd').title = 'Fast Forward Time (+30 giây)';
    tick(); setInterval(tick, 1000);

    // ---------- cửa sổ Environments (giá trị tĩnh, sửa được, lưu trong file .net) ----------
    var LOCS = ['Intercity', 'Home City', 'Corporate Office'];
    var ENV = [
        ['Earth Physical Features', [['Elevation', 22, 'm', 2], ['Soil pH', 7, 'pH', 2]]],
        ['Gravity', [['Gravity', 9.8, 'm/s²', 2]]],
        ['Gases', [['Argon', 0.934, '%', 4], ['CO', 0, '%', 2], ['CO₂', 0.036, '%', 4], ['He', 0.000524, '%', 7], ['H', 0.0005, '%', 5], ['Methane', 0.00015, '%', 6], ['Nitrogen', 78.084, '%', 4], ['O₂', 20.946, '%', 4]]],
        ['Light (Sun)', [['Electromagnetic Radiation', 0, '%', 2], ['Infrared', 0, '%', 2], ['Radiant Heat', 0, '%', 2], ['Sunlight', 0, '%', 2], ['Ultraviolet', 0, '%', 2], ['Visible', 0, '%', 2]]],
        ['Other', [['Atmospheric Pressure', 101.325, 'kPa', 4]]],
        ['Wind', [['Direction', 8.07, 'degrees', 2], ['Variance (gusts)', 0.72, '%', 2], ['Speed', 0, 'kph', 2]]],
        ['Radiation', [['Level', 0, 'mrem', 2]]],
        ['Temperature', [['Ambient Temperature', 0, 'C', 2]]]
    ];
    var loc = LOCS[0];
    function environments() {
        var old = $('ptEnv'); if (old) old.remove();
        var saved = function () { var a = U.getNet().annots; return a.env || (a.env = { values: {}, shift: 0 }); };
        var win = el('div', { id: 'ptEnv', className: 'pt-env' }), body = el('div', { className: 'pt-env-body' }), editing = false, query = '';
        var head = el('div', { className: 'pt-dlg-head' });
        head.append(el('span', null, 'Environments'), el('button', { type: 'button', title: 'Đóng', onclick: function () { win.remove(); } }, '✕'));
        var sel = el('select', { className: 'pt-env-loc' }); LOCS.forEach(function (n) { sel.add(new Option(n, n)); }); sel.value = loc;
        sel.onchange = function () { loc = sel.value; chart.textContent = ''; list(); };
        var edit = el('button', { type: 'button' }, 'Edit');
        edit.onclick = function () { editing = !editing; edit.textContent = editing ? 'Done' : 'Edit'; list(); };
        var time = el('span', { id: 'ptEnvTime' }, hms(envSec()));
        var setT = el('button', { type: 'button', onclick: function () {
            var v = window.prompt('Giờ môi trường (hh:mm:ss)', hms(envSec())), m = v && /^([01]?\d|2[0-3]):([0-5]\d):([0-5]\d)$/.exec(v.trim());
            if (!m) return;
            saved().shift = +m[1] * 3600 + +m[2] * 60 + +m[3] - simSec(); U.touch(); tick();
        } }, 'Edit');
        var pause = el('button', { type: 'button' }, pausedAt ? 'Resume' : 'Pause');
        pause.onclick = function () {
            if (pausedAt) { t0 += Date.now() - pausedAt; pausedAt = null; } else pausedAt = Date.now();
            pause.textContent = pausedAt ? 'Resume' : 'Pause'; tick();
        };
        var filter = el('input', { type: 'search', placeholder: 'Filter...' });
        var search = function () { query = filter.value.trim().toLowerCase(); list(); };
        filter.onkeydown = function (e) { if (e.key === 'Enter') search(); };
        var chart = el('div'), grid = el('div', { className: 'pt-env-grid' });
        var row = function (kids) { var r = el('div', { className: 'pt-env-row' }); r.append.apply(r, kids); return r; };
        body.append(row([el('b', null, 'Location:'), sel, edit]), row([el('span', null, 'Current Time:'), time, setT, pause]),
            el('div', null, 'Select an environment to show its chart.'),
            row([filter, el('button', { type: 'button', onclick: search }, 'Search'), el('button', { type: 'button', onclick: function () { filter.value = ''; search(); } }, 'Reset')]), chart, grid);
        function showChart(name, v, unit) {
            chart.textContent = '';
            chart.append(el('b', null, name + ': ' + v + ' ' + unit + ' (không đổi theo thời gian)'));
            var sv = U.svgEl(null, 'svg', { viewBox: '0 0 300 50', class: 'pt-env-chart' });
            U.svgEl(sv, 'path', { d: 'M0,49H300', stroke: '#999', fill: 'none' });
            U.svgEl(sv, 'path', { d: 'M0,25H300', stroke: '#1b63c6', 'stroke-width': 2, fill: 'none' });
            chart.append(sv);
        }
        function list() {
            grid.textContent = '';
            var vals = (U.getNet().annots.env || {}).values || {};
            ENV.forEach(function (g) {
                var items = g[1].filter(function (it) { return !query || (g[0] + ' ' + it[0]).toLowerCase().indexOf(query) >= 0; });
                if (!items.length) return;
                var box = el('details', { open: true }); box.append(el('summary', null, g[0]));
                items.forEach(function (it) {
                    var key = loc + '/' + it[0], v = vals[key] != null ? vals[key] : it[1], shown = (+v).toFixed(it[3]);
                    var line = el('div', { className: 'pt-env-it' }), name = el('button', { type: 'button', onclick: function () { showChart(it[0], shown, it[2]); } }, it[0]);
                    if (editing) {
                        var inp = el('input', { type: 'number', step: 'any', value: v });
                        inp.onchange = function () { var n = parseFloat(inp.value); if (isFinite(n)) { saved().values[key] = n; U.touch(); } };
                        line.append(name, inp);
                    } else line.append(name, el('span', null, shown + ' ' + it[2]));
                    box.append(line);
                });
                grid.append(box);
            });
        }
        list(); win.append(head, body); $('ptApp').append(win);
    }
    $('ptClock').onclick = environments;

    // ---------- hộp thoại thông tin ----------
    function info(title, lines) {
        var old = document.querySelector('.pt-modal'); if (old) old.remove();
        var m = el('div', { className: 'pt-modal' }), box = el('div', { className: 'pt-modal-box' }), body = el('div', { className: 'pt-modal-body' });
        lines.forEach(function (l) { body.append(el('div', null, l)); });
        box.append(el('div', { className: 'pt-modal-h' }, title), el('button', { className: 'pt-modal-x', type: 'button', onclick: function () { m.remove(); } }, '✕'), body);
        m.append(box); m.onclick = function (e) { if (e.target === m) m.remove(); };
        $('ptApp').append(m);
    }
    var SHORTCUTS = ['Esc: Select · I: Inspect · Delete: xoá · Alt+R: Resize Shape', 'N: Place Note · L / R / E / F: vẽ đường / chữ nhật / elip / tự do', 'P: Add Simple PDU · C: Add Complex PDU',
        'Ctrl+Z: Undo · Ctrl+Shift+Z / Ctrl+Y: Redo · Ctrl+C / Ctrl+V: Copy / Paste thiết bị', 'Ctrl+I / Ctrl+U / Ctrl+T: Zoom In / Out / Reset · Ctrl+S: Lưu · Ctrl+P: In',
        'Ctrl+D: Drawing Palette · Ctrl+Shift+F: Network Information · Ctrl+Shift+O: PDU List · Ctrl+Shift+V: Command Log · Shift+I: nền · Shift+V: Viewport',
        'Chọn thiết bị ở dock rồi bấm vào sơ đồ (hoặc kéo thả). Nối dây: Connections → chọn loại dây → bấm 2 thiết bị. Dây Console nối RS 232 (PC/Laptop/Server) với Console (router/switch).'];

    // ---------- menu thả xuống ----------
    var P = U.getPrefs;
    var pref = function (k, label) { return { label: label, check: function () { return P()[k]; }, act: function () { U.setPref(k, !P()[k]); } }; };
    var call = function (id) { return function () { click(id); }; };
    var tool = function (t) { return function () { U.setTool(t); }; };
    var samples = function () { return Array.prototype.slice.call($('ptSample').options, 1).map(function (o) { return { label: o.text, act: function () { $('ptSample').value = o.value; $('ptSample').dispatchEvent(new Event('change')); } }; }); };
    var backgrounds = function () { return Array.prototype.map.call($('ptBg').options, function (o) { return { label: o.text, check: function () { return $('ptBg').value === o.value; }, act: function () { $('ptBg').value = o.value; $('ptBg').dispatchEvent(new Event('change')); } }; }); };
    var MENUS = [
        ['File', [
            { label: 'New', key: 'Ctrl+N', act: call('ptNew') }, { label: 'Open (danh sách file)…', key: 'Ctrl+O', act: call('ptOpen') },
            { label: 'Open Samples', sub: samples }, { sep: 1 },
            { label: 'Save', key: 'Ctrl+S', act: call('ptSave') }, { label: 'Mở file trên GitHub', act: call('ptGithub') }, { sep: 1 },
            { label: 'Print', key: 'Ctrl+P', act: call('ptPrint') }, { sep: 1 }, { label: 'Exit', act: call('ptOpen') }]],
        ['Edit', [
            { label: 'Copy', key: 'Ctrl+C', act: call('ptCopy') }, { label: 'Paste', key: 'Ctrl+V', act: call('ptPaste') }, { sep: 1 },
            { label: 'New Cluster…', act: call('ptWCluster') }, { label: 'Move Object…', act: call('ptWMove') }, { label: 'Back', act: call('ptWBack') }, { sep: 1 },
            { label: 'Undo', key: 'Ctrl+Z', act: call('ptUndo') }, { label: 'Redo', key: 'Ctrl+Y', act: call('ptRedo') }]],
        ['Options', [
            pref('portLabels', 'Show Port Labels'), pref('devLabels', 'Show Device Model/Name Labels'), pref('linkLights', 'Show Link Lights'), pref('sound', 'Sound'), { sep: 1 },
            { label: 'Background', sub: backgrounds }]],
        ['View', [
            { label: 'Zoom In', key: 'Ctrl+I', act: call('ptZoomIn') }, { label: 'Zoom Out', key: 'Ctrl+U', act: call('ptZoomOut') }, { label: 'Reset Zoom', key: 'Ctrl+T', act: call('ptZoomReset') }, { sep: 1 },
            { label: 'Logical', act: call('ptWsLogical') }, { label: 'Physical', act: call('ptWsPhysical') }, { sep: 1 },
            { label: 'Environments', act: environments }, { label: 'Set Tiled Background', key: 'Shift+I', act: call('ptTiled') }, { label: 'Viewport', key: 'Shift+V', act: call('ptViewport') }]],
        ['Tools', [
            { label: 'Select', key: 'Esc', act: tool('select') }, { label: 'Inspect', key: 'I', act: tool('inspect') }, { label: 'Delete', key: 'Del', act: tool('del') }, { label: 'Resize Shape', key: 'Alt+R', act: tool('resize') }, { sep: 1 },
            { label: 'Place Note', key: 'N', act: tool('note') }, { label: 'Draw Line', key: 'L', act: tool('line') }, { label: 'Draw Rectangle', key: 'R', act: tool('rect') }, { label: 'Draw Ellipse', key: 'E', act: tool('ellipse') }, { label: 'Draw Freeform', key: 'F', act: tool('free') }, { sep: 1 },
            { label: 'Add Simple PDU', key: 'P', act: tool('ping') }, { label: 'Add Complex PDU', key: 'C', act: tool('complex') }, { sep: 1 },
            { label: 'Drawing Palette', key: 'Ctrl+D', act: call('ptDrawBtn') }]],
        ['Extensions', [
            { label: 'Activity Wizard', key: 'Ctrl+W', act: call('ptWizard') }, { label: 'Network Information', key: 'Ctrl+Shift+F', act: call('ptInfo') }, { sep: 1 },
            { label: 'Command Log', key: 'Ctrl+Shift+V', act: call('ptCmdLog') }, { label: 'Device List', act: call('ptDevTable') }]],
        ['Window', [
            { label: 'PDU List Window', key: 'Ctrl+Shift+O', act: call('ptPduWin') }, { sep: 1 },
            { label: 'Realtime', act: call('ptModeReal') }, { label: 'Simulation', act: call('ptModeSim') }, { sep: 1 },
            { label: 'Close device window', key: 'Esc', act: function () { $('ptPanel').hidden = true; } }]],
        ['Help', [
            { label: 'Keyboard Shortcuts…', act: function () { info('Phím tắt & cách dùng', SHORTCUTS); } },
            { label: 'About…', act: function () { info('Về trình mô phỏng', ['Mô phỏng mạng chạy hoàn toàn trên trình duyệt, giao diện theo phong cách Cisco Packet Tracer.', 'Không phải Packet Tracer thật: không mở được .pkt/.pka (chỉ lưu/tải về). Xem docs/CISCO-PACKET-TRACER.md.']); } }]]
    ];
    var bar = $('ptMenu'), openIdx = -1, dd = null;
    function closeMenu() { if (dd) dd.remove(); dd = null; if (openIdx >= 0) bar.children[openIdx].classList.remove('open'); openIdx = -1; }
    function build(items, host) {
        items.forEach(function (it) {
            if (it.sep) return host.append(el('div', { className: 'pt-dd-sep' }));
            var b = el('button', { type: 'button', className: 'pt-dd-it' + (it.sub ? ' pt-dd-has' : '') });
            var ck = el('span', { className: 'pt-ck' }, it.check && it.check() ? '✓' : '');
            b.append(ck, el('span', null, it.label));
            if (it.key) b.append(el('span', { className: 'pt-k' }, it.key));
            if (it.sub) {
                b.append(el('span', { className: 'pt-arr' }, '▸'));
                var sb = el('div', { className: 'pt-dd-sub' }); build(it.sub(), sb); b.append(sb);
            } else b.onclick = function (e) { e.stopPropagation(); closeMenu(); it.act(); };
            host.append(b);
        });
    }
    function openMenu(i) {
        closeMenu(); openIdx = i; var btn = bar.children[i]; btn.classList.add('open');
        dd = el('div', { className: 'pt-dd', role: 'menu' }); build(MENUS[i][1], dd);
        dd.style.left = btn.offsetLeft + 'px'; bar.append(dd);
    }
    MENUS.forEach(function (m, i) {
        var b = el('button', { type: 'button', className: 'pt-mi' }, m[0]);
        b.onclick = function (e) { e.stopPropagation(); if (openIdx === i) closeMenu(); else openMenu(i); };
        b.onmouseenter = function () { if (openIdx >= 0 && openIdx !== i) openMenu(i); };
        bar.append(b);
    });
    document.addEventListener('click', function () { closeMenu(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
    $('ptHelp').onclick = function (e) { e.preventDefault(); info('Phím tắt & cách dùng', SHORTCUTS); };
})();
