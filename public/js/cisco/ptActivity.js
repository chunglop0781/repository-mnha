/* Làm bài .pka trong trình mô phỏng: cửa sổ PT Activity (đề bài, đồng hồ, Check Results) như Packet Tracer. */
(function () {
    'use strict';
    var S = window.CiscoSim, UI = window.CiscoUI;
    var info = UI && UI.getNet().annots.activity;
    if (!info) return;
    var el = function (tag, text, cls) { var e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
    var kid = function (e, n) { return e && Array.prototype.find.call(e.children, function (c) { return c.tagName === n; }); };
    var kids = function (e, n) { return e ? Array.prototype.filter.call(e.children, function (c) { return c.tagName === n; }) : []; };
    var txt = function (e, n) { var c = kid(e, n); return c ? c.textContent.trim() : ''; };
    var FALLBACK = { MCUComponent: 'Thing', MCU: 'MCU-PT', SBC: 'SBC-PT', HomeGateway: 'DLC100', Pda: 'SMARTPHONE-PT', TV: 'TV-PT', AccessPoint: 'AccessPoint-PT', Router: '2911', Switch: '2960-24TT', MultiLayerSwitch: '3560-24PS', Pc: 'PC-PT', Laptop: 'Laptop-PT', Server: 'Server-PT' };
    var modelOf = function (e) { var t = kid(e, 'TYPE'), m = t && t.getAttribute('model'); return S.MODELS[m] ? m : t && FALLBACK[t.textContent]; };
    var devicesOf = function (x) { return kids(kid(kid(x, 'NETWORK'), 'DEVICES'), 'DEVICE').map(function (d) { return { e: kid(d, 'ENGINE'), pos: kid(kid(d, 'WORKSPACE'), 'LOGICAL') }; }).filter(function (o) { return txt(o.e, 'TYPE') !== 'Power Distribution Device'; }); };

    var IMPORT_VERSION = 2; // tăng khi cách nhập sơ đồ thay đổi: file .net dựng bằng bản cũ sẽ được mời nạp lại
    function addPort(d, name) {
        if (d.ports[name] || /^(Console|RS 232)$/.test(name) || !/Ethernet|Serial|^(Port ?\d|Coaxial|Phone|Modem|USB|D\d)/.test(name)) return;
        var base = d.ports[d.order[0]], n = d.order.length + 1;
        d.ports[name] = Object.assign(JSON.parse(JSON.stringify(base)), { name: name, mac: d.baseMac.slice(0, -4) + ('000' + n.toString(16)).slice(-4), shut: d.type === 'router', ip: null, mask: null, ip6: null, gw6: null });
        d.order.push(name);
    }

    // Sơ đồ XML trong file -> mạng của trình mô phỏng (cấu hình sẵn có được gõ lại qua CLI)
    function build(x) {
        var net = new S.Net(), ids = {}, skipped = [], list = devicesOf(x);
        var min = function (n) { return Math.min.apply(null, list.map(function (o) { return +txt(o.pos, n); })); }, mx = list.length ? min('X') : 80, my = list.length ? min('Y') : 80; // sơ đồ trống: tránh Infinity
        list.forEach(function (o) {
            var model = modelOf(o.e), name = txt(o.e, 'NAME');
            if (!model) { skipped.push(name); return; }
            var d = net.addDevice(model, { x: +txt(o.pos, 'X') - mx + 80, y: +txt(o.pos, 'Y') - my + 80, name: name });
            var real = kid(o.e, 'TYPE').getAttribute('model'); if (real && real !== model) d.ptModel = real; // hiện đúng tên loại trong file
            ids[txt(o.e, 'SAVE_REF_ID')] = d.id; d.ptRef = txt(o.e, 'SAVE_REF_ID');
            if (S.isHost(d)) {
                Array.from(o.e.getElementsByTagName('PORT')).forEach(function (p, i) { var pn = d.order[i]; if (pn && txt(p, 'IP')) Object.assign(d.ports[pn], { ip: txt(p, 'IP'), mask: txt(p, 'SUBNET') }); });
                d.gw = txt(o.e, 'GATEWAY') || null;
                var dns = txt(kid(o.e, 'DNS_CLIENT'), 'SERVER_IP'); d.dns = dns && dns !== '0.0.0.0' ? dns : null;
                return;
            }
            kids(kid(o.e, 'RUNNINGCONFIG'), 'LINE').forEach(function (l) { var m = /^interface ((?:Fast|Gigabit)?Ethernet[\d\/]+|Serial[\d\/]+)\s*$/.exec(l.textContent.trim()); if (m) addPort(d, m[1]); });
            var term = S.cli.term();
            ['enable', 'configure terminal'].concat(kids(kid(o.e, 'RUNNINGCONFIG'), 'LINE').map(function (l) { return l.textContent; })).forEach(function (l) {
                l = l.trim().replace(/^enable secret 5 /, 'enable secret ');
                if (l && l !== '!' && l !== 'end') { try { S.cli.exec(net, d, term, l); } catch (e) { /* lệnh chưa hỗ trợ */ } }
            });
        });
        kids(kid(kid(x, 'NETWORK'), 'LINKS'), 'LINK').forEach(function (l) {
            var c = kid(l, 'CABLE'), p = kids(c, 'PORT');
            if (!c || !ids[txt(c, 'FROM')] || !ids[txt(c, 'TO')] || p.length < 2) return;
            var ends = [[ids[txt(c, 'FROM')], p[0].textContent], [ids[txt(c, 'TO')], p[1].textContent]];
            ends.forEach(function (q) { addPort(net.devs[q[0]], q[1]); });
            var type = txt(c, 'TYPE') + ' ' + txt(l, 'TYPE');
            var cable = /console|rollover/i.test(type) ? 'console' : /Cross/i.test(type) ? 'cross' : /Straight/i.test(type) ? 'straight' : /octal/i.test(type) ? 'octal' : 'auto';     // loại khác: suy theo tên cổng
            var res = net.connect(ends[0][0], ends[0][1], ends[1][0], ends[1][1], cable);
            if (!res.ok) skipped.push('dây ' + net.devs[ends[0][0]].name + ' – ' + net.devs[ends[1][0]].name);
        });
        net.skipped = skipped;
        net.annots.ptOrigin = { x: mx - 80, y: my - 80 };
        net.annots.pt = PTExport.snapshot(net);
        net.annots.pt.refs = Object.keys(net.devs).map(function (k) { return net.devs[k].ptRef; });
        return net;
    }

    // Các mục được chấm: lá của cây COMPARISONS có checkType="2"
    function itemsOf(xml) {
        var out = [];
        (function walk(node, path) {
            var sub = kids(node, 'NODE'), name = kid(node, 'NAME');
            if (name && name.getAttribute('checkType') === '2' && !sub.length && path.length > 1) {
                var pt = parseInt(txt(node, 'POINTS'), 10);
                out.push({ path: path.slice(1), id: txt(node, 'ID'), value: name.getAttribute('nodeValue') || '', points: isNaN(pt) ? 1 : pt });
            }
            sub.forEach(function (n) { walk(n, path.concat(txt(n, 'NAME'))); });
        })(kid(kid(xml, 'COMPARISONS'), 'NODE'), ['Network']);
        return out;
    }

    // .pkt và .pka dùng chung đường nạp này. Đã dựng rồi mà trống trong khi file có thiết bị (lỗi bản cũ) thì dựng lại
    var isPkt = /\.pkt(&|$)/i.test(decodeURIComponent(info.url));
    var bytes = null, firstBase = null; // chỉ dùng khi sửa thẳng file
    function remember(net) { if (!firstBase) firstBase = { pt: net.annots.pt, ptOrigin: net.annots.ptOrigin, ptInitial: net.annots.ptInitial }; }
    async function directSave() {
        try {
            var net = UI.getNet();
            if (!net.annots.pt) Object.assign(net.annots, firstBase); // File > New làm mất mốc so sánh
            UI.status('Đang lưu vào ' + UI.file + '…');
            var res = await PTExport.build(net, bytes);
            if (res.problems.length && !confirm('Không ghi được vào file:\n- ' + res.problems.join('\n- ') + '\n\nVẫn ghi đè ' + UI.file + '? Phần trên sẽ mất khi mở lại.')) return UI.status('Chưa lưu.');
            var r = await fetch(info.url, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' }, body: res.bytes });
            if (!r.ok) throw new Error((await r.json().catch(function () { return {}; })).error || r.status);
            UI.clearDirty(); UI.status('Đã lưu thẳng vào ' + UI.file + '.');
        } catch (e) { UI.status('Lưu thất bại: ' + e.message); }
    }
    function load(source, initial) {
        var make = function () {
            info.built = true; info.v = IMPORT_VERSION;
            var net = build(source); net.annots.ptInitial = !!initial; use(net);
            if (info.direct) { remember(net); UI.directSave = directSave; UI.clearDirty(); } else UI.save(); // mở file không được tự ghi đè
            var note = !Object.keys(net.devs).length ? 'Đề này bắt đầu từ sơ đồ trống: hãy tự thêm thiết bị.' : net.skipped.length ? 'Chưa dựng được: ' + net.skipped.join(', ') : '';
            if (note) setTimeout(function () { UI.status(note); }, 3000);
        };
        var lost = info.built && info.v !== IMPORT_VERSION && !Object.keys(UI.getNet().devs).length && devicesOf(source).length;
        if (!info.built || lost) make();
        else if (info.v !== IMPORT_VERSION && (info.v || isPkt)) offerReload(function () { make(); });
    }
    function offerReload(reload) {
        var bar = el('div', 'Sơ đồ này được dựng bằng bản cũ nên dây hoặc đèn có thể khác file gốc. Nạp lại sẽ thay các chỉnh sửa bạn đã làm. ', 'pta-reload');
        var yes = el('button', 'Nạp lại từ file'), no = el('button', 'Giữ nguyên');
        yes.type = no.type = 'button';
        yes.onclick = function () { bar.remove(); reload(); };
        no.onclick = function () { bar.remove(); info.v = IMPORT_VERSION; UI.touch(); };
        bar.append(yes, no); document.body.append(bar);
    }

    var win = el('div', '', 'pta');
    if (/\.pkt(&|$)/i.test(decodeURIComponent(info.url))) win.hidden = true;
    var head = el('div', '', 'pta-head'), title = el('span', 'PT Activity'), min = el('button', '—', 'pta-min');
    var body = el('div', 'Đang mở bài…', 'pta-body'), status = el('div', '', 'pta-status'), left = el('span'), pct = el('span');
    var bar = el('div', '', 'pta-bar'), check = el('button', 'Check Results', 'pta-btn'), again = el('button', 'Reset Activity', 'pta-btn');
    var back = el('button', 'Back', 'pta-btn'), pageNo = el('span', '', 'pta-page'), next = el('button', 'Next', 'pta-btn');
    min.title = 'Thu gọn'; head.append(title, min); status.append(left, pct); bar.append(check, again, el('span', '', 'pta-gap'), back, pageNo, next);
    win.append(head, body, status, bar); document.body.append(win);
    min.onclick = function () { win.classList.toggle('mini'); };
    head.onpointerdown = function (e) {
        if (e.target === min) return;
        var r = win.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        head.setPointerCapture(e.pointerId);
        head.onpointermove = function (m) { win.style.left = Math.max(0, Math.min(innerWidth - 80, m.clientX - dx)) + 'px'; win.style.top = Math.max(0, Math.min(innerHeight - 40, m.clientY - dy)) + 'px'; win.style.right = 'auto'; };
        head.onpointerup = function () { head.onpointermove = null; };
    };

    var limit = 0, start = Date.now() - (info.spent || 0);
    var hms = function (ms) { return new Date(Math.max(0, ms)).toISOString().slice(11, 19); };
    function tick() {
        var a = UI.getNet().annots; a.activity = info; // Undo/New thay cả mạng: giữ lại bài đang làm
        info.spent = Date.now() - start;
        title.textContent = 'PT Activity: ' + hms(limit ? limit - info.spent : info.spent); // có giờ làm bài thì đếm ngược như Packet Tracer
        left.textContent = limit ? (info.spent >= limit ? 'Hết giờ' : 'Time Left: ' + hms(limit - info.spent)) : 'Time Elapsed: ' + hms(info.spent);
    }
    tick(); setInterval(tick, 1000);
    function use(net) { net.annots.activity = info; UI.setNet(net); UI.draw(); UI.touch(); }

    fetch(info.url, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('Không tải được file bài (.pka đã bị xoá hoặc đổi tên?)'); return r.arrayBuffer(); })
        .then(function (b) { bytes = new Uint8Array(b); return PKA.decode(bytes); }).then(function (s) {
            s = s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/&#(x0*[0-8bcef]|x0*1[0-9a-f]|0*([0-8]|1[124-9]|2\d|3[01]));/gi, '');
            var doc = new DOMParser().parseFromString(s, 'application/xml');
            if (doc.getElementsByTagName('parsererror').length) throw new Error('Không đọc được XML trong file');
            var xml = doc.documentElement, nets = kids(xml, 'PACKETTRACER5'), act = kid(xml, 'ACTIVITY');
            (nets.length ? nets : [xml]).forEach(PKA.normalizeRefs);
            if (xml.tagName === 'PACKETTRACER5') { // .pkt: gốc XML chính là sơ đồ
                win.remove();
                load(xml);
                return;
            }
            if (nets.length < 3 || !act) throw new Error('File này không phải bài tập Activity nên không chấm được.');
            limit = +act.getAttribute('COUNTDOWNMS') || 0; tick();
            var pages = Array.from((kid(act, 'INSTRUCTIONS') || act).children).map(function (p) { return p.textContent; }), page = 0, results = null;
            var items = itemsOf(xml), types = {};
            devicesOf(nets[2]).forEach(function (o) { var m = modelOf(o.e); if (m) types[txt(o.e, 'NAME')] = S.MODELS[m].type; });
            function show() {
                body.textContent = '';
                if (results) body.append(results); else body.append(PKA.instructions([pages[page] || '']));
                pageNo.textContent = (page + 1) + '/' + pages.length; body.scrollTop = 0;
                back.disabled = !!results || page === 0; next.disabled = !!results || page >= pages.length - 1;
                check.textContent = results ? 'Xem đề bài' : 'Check Results';
            }
            back.onclick = function () { page--; show(); };
            next.onclick = function () { page++; show(); };
            check.onclick = function () {
                if (results) { results = null; return show(); }
                var r = PTGrade.score(UI.getNet(), items, types);
                pct.textContent = 'Completion: ' + r.percent + '%';
                results = el('div');
                results.append(el('h3', 'Activity Results — ' + r.percent + '%', 'pta-h'));
                if (r.unknown) results.append(el('p', r.unknown + '/' + r.rows.length + ' mục web chưa chấm được (dấu ?), không tính vào %.', 'pta-warn'));
                r.rows.forEach(function (x) { results.append(el('div', (x.ok === null ? '? ' : x.ok ? '✓ ' : '✗ ') + x.name, 'pta-row ' + (x.ok === null ? 'warn' : x.ok ? 'ok' : 'bad'))); });
                win.classList.remove('mini'); show();
            };
            var asked;
            again.onclick = function () {
                if (!asked) { again.textContent = 'Bấm lần nữa để xoá bài'; asked = setTimeout(function () { asked = 0; again.textContent = 'Reset Activity'; }, 3000); return; }
                clearTimeout(asked); asked = 0; again.textContent = 'Reset Activity';
                start = Date.now(); results = null; pct.textContent = 'Completion: 0%'; var fresh = build(nets[1]); fresh.annots.ptInitial = true; use(fresh); tick(); show();
            };
            pct.textContent = 'Completion: 0%';
            // Sơ đồ đang làm trống thì lấy sơ đồ BAN ĐẦU của đề (không bao giờ lấy đáp án nets[2])
            var empty = !devicesOf(nets[0]).length;
            load(empty ? nets[1] : nets[0], empty);
            show();
        }).catch(function (e) { body.textContent = e.message; if (!win.isConnected) UI.status(e.message); });
})();
