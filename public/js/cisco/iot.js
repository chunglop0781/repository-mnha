/* IoT cho MCU/SBC: chương trình JavaScript theo API của Packet Tracer (digital/analog/custom, delay, Serial, USB0/USB1).
 * Mã người dùng chạy trong Worker nằm trong iframe sandbox (không đụng được cookie/trang web). */
(function (root) {
    'use strict';
    var BOARD = /^(MCU|MCU-PT|SBC-PT)$/, frame = null, ready = null, runs = {}, getNet, onChange;
    var SAMPLE = 'function setup() {\n  pinMode(0, OUTPUT);\n}\n\nfunction loop() {\n  digitalWrite(0, HIGH);\n  delay(1000);\n  digitalWrite(0, LOW);\n  delay(1000);\n}\n';

    // Chạy bên trong Worker
    function workerMain(pyRun) {
        var pins = {}, irq = {}, buf = [[], []], t0 = Date.now();
        var send = function (m) { postMessage(m); };
        var out = function (s, v) { send({ t: 'out', slot: s, v: v }); };
        self.HIGH = 1023; self.LOW = 0; self.INPUT = 0; self.OUTPUT = 1; for (var i = 0; i < 6; i++) self['A' + i] = i;
        self.pinMode = function () {};
        self.digitalWrite = function (s, v) { out(s, v ? 1023 : 0); };
        self.analogWrite = self.customWrite = out;
        self.digitalRead = function (s) { return Number(pins[s]) > 511 ? 1023 : 0; };
        self.analogRead = function (s) { return Number(pins[s]) || 0; };
        self.customRead = function (s) { return String(pins[s] == null ? '' : pins[s]); };
        self.attachInterrupt = function (s, f) { irq[s] = f; };
        self.detachInterrupt = function (s) { delete irq[s]; };
        self.uptime = function () { return (Date.now() - t0) / 1000; };
        self.__d = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
        self.Serial = { begin: function () {}, print: function (s) { send({ t: 'log', s: String(s) }); }, println: function (s) { send({ t: 'log', s: String(s) + '\n' }); } };
        [0, 1].forEach(function (p) {
            var q = buf[p], w = function (s) { s = String(s); send({ t: 'usb', port: p, data: s }); return s.length; };
            self['USB' + p] = {
                begin: function () {}, end: function () {}, print: w, write: w, println: function (s) { return w(s + '\n'); },
                available: function () { return q.length; },
                read: function () { return q.length ? q.shift().charCodeAt(0) : -1; }, peek: function () { return q.length ? q[0].charCodeAt(0) : -1; },
                readch: function () { return q.shift() || ''; }, peekch: function () { return q[0] || ''; },
                readln: function () { var s = '', c; while ((c = q.shift()) !== undefined && c !== '\n') s += c; return s; }
            };
        });
        var routes = {}, waits = {}, rid = 0, ip = '';
        [0, 1].forEach(function (p) {
            var q = [], far = {}, sent = {}, cmd = function (c) { return function (s, v) { send({ t: 'pt', port: p, c: c, slot: s, v: v }); }; };
            self['PTmata' + p] = {
                begin: function () {}, end: function () {}, pinMode: function () {}, _q: q,
                digitalWrite: function (s, v) { cmd('w')(s, v ? 1023 : 0); }, analogWrite: cmd('w'), customWrite: cmd('w'),
                digitalRead: function (s) { return Number(far[s]) > 511 ? 1023 : 0; }, analogRead: function (s) { return Number(far[s]) || 0; }, customRead: function (s) { return String(far[s] == null ? '' : far[s]); },
                available: function () { return q.length; },
                processInput: function () { var m = q.shift(); if (!m) return; if (m.c === 'w') out(m.slot, m.v); else far[m.slot] = m.v; },
                readAndReportData: function () { Object.keys(pins).forEach(function (s) { if (sent[s] !== pins[s]) { sent[s] = pins[s]; cmd('r')(Number(s), pins[s]); } }); }
            };
        });
        self.Network = { localIP: function () { return ip; } };
        self.HTTPClient = function () { var me = this; me.open = function (url) { waits[++rid] = me; send({ t: 'http', url: String(url), rid: rid }); }; me.stop = function () {}; };
        self.HTTPServer = { route: function (path, a, b) { routes[path] = b || a; }, start: function (port) { send({ t: 'listen', port: port || 80 }); return true; }, stop: function () { send({ t: 'listen', port: 0 }); } };
        var serve = function (m) {
            var key = Object.keys(routes).find(function (k) { return new RegExp('^' + k.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(m.path); });
            var done = function (status, data) { send({ t: 'res', to: m.from, rid: m.rid, status: status, data: String(data) }); };
            if (!key) return done(404, 'Not Found');
            return routes[key](m.path, { send: function (c) { done(200, c); }, setContentType: function () {}, sendNotFound: function () { done(404, 'Not Found'); } });
        };
        var net = function (m) { m.t = 'net'; send(m); }, socks = {}, udps = {}, servers = {}, sid = 0, api = null;
        var sock = function (cid, ip) { var c = socks[cid] = {
            connect: function (to, port) { ip = to; net({ k: 'syn', ip: to, port: port, cid: cid }); return true; },
            send: function (d) { net({ k: 'tcp', ip: ip, cid: cid, data: String(d) }); }, close: function () { net({ k: 'fin', ip: ip, cid: cid }); }, remoteIP: function () { return ip; } }; return c; };
        self.IPAddress = String;
        self.TCPClient = function () { return sock(Math.random().toString(36).slice(2), ''); };
        self.TCPServer = function () { var s = { listen: function (p) { servers[p] = s; net({ k: 'bind', proto: 'tcp', port: p }); }, stop: function () {} }; return s; };
        self.UDPSocket = function () { var u = { begin: function (p) { u.port = p; udps[p] = u; net({ k: 'bind', proto: 'udp', port: p }); return true; }, stop: function () { delete udps[u.port]; }, send: function (to, p, d) { net({ k: 'udp', ip: to, port: p, data: String(d) }); return true; } }; return u; };
        self.EmailClient = { setup: function (email, server) { net({ k: 'mailbox', email: email, ip: server }); }, send: function (to, subject, body) { net({ k: 'mail', to: to, subject: subject, body: body }); }, receive: function () { net({ k: 'fetch' }); } };
        self.IoEClient = { setup: function (a) { api = a; net({ k: 'iot', api: a }); }, reportStates: function (s) { net({ k: 'states', s: Array.isArray(s) ? s.map(String) : String(s).split(',') }); } };
        var onNet = async function (m) {
            var c = socks[m.cid];
            if (m.k === 'syn') { var s = servers[m.port]; if (s && s.onNewClient) await s.onNewClient(sock(m.cid, m.from)); }
            else if (m.k === 'tcp') { if (c && c.onReceive) await c.onReceive(m.data); }
            else if (m.k === 'fin' || m.k === 'fail') { if (c && c.onConnectionChange) await c.onConnectionChange(0); }
            else if (m.k === 'udp') { var u = udps[m.port]; if (u && u.onReceive) await u.onReceive(m.from, m.port, m.data); }
            else if (m.k === 'sent') { if (self.EmailClient.onSend) await self.EmailClient.onSend(m.ok); }
            else if (m.k === 'mail') { if (self.EmailClient.onReceive) await self.EmailClient.onReceive(m.sender, m.subject, m.body); }
            else if (m.k === 'set') { if (self.IoEClient.onStateSet) await self.IoEClient.onStateSet(m.name, m.value); if (self.IoEClient.onInputReceive) await self.IoEClient.onInputReceive(m.all); }
        };
        onmessage = async function (e) {
            var m = e.data;
            try {
                if (m.t === 'in') { pins[m.slot] = m.v; if (irq[m.slot]) irq[m.slot](); }
                else if (m.t === 'usb') Array.prototype.push.apply(buf[m.port], m.data.split(''));
                else if (m.t === 'pt') self['PTmata' + m.port]._q.push(m);
                else if (m.t === 'net') await onNet(m);
                else if (m.t === 'req') await serve(m);
                else if (m.t === 'res') { var c = waits[m.rid]; delete waits[m.rid]; if (c && c.onDone) await c.onDone(m.status, m.data); }
                else if (m.t === 'run') {
                    ip = m.ip;
                    if (m.lang === 'py') return pyRun(m, function (s) { send({ t: 'log', s: String(s) }); });
                    var code = m.code.replace(/\bfunction\b/g, 'async function').replace(/\bdelay\s*\(/g, 'await __d(');
                    var names = (m.code.match(/\bfunction\s+[\w$]+/g) || []).map(function (s) { return s.split(/\s+/)[1]; });
                    names.forEach(function (n) { if (n !== 'setup' && n !== 'loop') code = code.replace(new RegExp('(^|[^\\w$.])(' + n.replace(/\$/g, '\\$') + '\\s*\\()', 'g'), function (all, pre, call, at) { return /function\s*$/.test(code.slice(0, at + pre.length)) ? all : pre + 'await ' + call; }); });
                    var f = await (0, eval)('(async function(){' + code + '\n;return {s:typeof setup==="function"?setup:null,l:typeof loop==="function"?loop:null}})')();
                    if (f.s) await f.s();
                    while (f.l) { await f.l(); await self.__d(20); }
                }
            } catch (err) { send({ t: 'log', s: 'Lỗi: ' + err.message + '\n' }); }
        };
    }
    // Chạy bên trong iframe sandbox: mỗi bo một Worker
    function hostMain(src) {
        var url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), ws = {};
        onmessage = function (e) {
            var m = e.data, w = ws[m.id];
            if (m.t === 'run' || m.t === 'stop') { if (w) w.terminate(); delete ws[m.id]; if (m.t === 'stop') return; w = ws[m.id] = new Worker(url); w.onmessage = function (ev) { ev.data.id = m.id; parent.postMessage(ev.data, '*'); }; }
            if (w) w.postMessage(m);
        };
    }
    function host() {
        if (ready) return ready;
        frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.style.display = 'none';
        var src = JSON.stringify('(' + workerMain + ')(' + root.CiscoPy.worker + ')').replace(/</g, '\\u003c');
        frame.srcdoc = '<script>(' + hostMain + ')(' + src + ')<\/script>';
        ready = new Promise(function (r) { frame.onload = function () { r(frame.contentWindow); }; });
        document.body.appendChild(frame);
        window.addEventListener('message', onMsg);
        return ready;
    }
    var post = function (m) { host().then(function (w) { w.postMessage(m, '*'); }); };

    // Đầu bên kia của dây gắn ở cổng pn (đúng loại dây)
    function peer(net, d, pn, cable) {
        var l = d && net.link(d.id, pn); if (!l || l.cable !== cable) return null;
        var q = net.peerOf(l, d.id, pn); return { d: net.devs[q.dev], port: q.port };
    }
    var slotNo = function (pn) { return Number(pn.slice(1)); };
    function write(net, d, slot, v) {
        var q = peer(net, d, 'D' + slot, 'iot'); if (!q) return;
        if (q.d.model === 'LED') { q.d.iotOn = Number(v) > 0; onChange(); }
        else if (runs[q.d.id]) post({ t: 'in', id: q.d.id, slot: slotNo(q.port), v: v });
    }
    function onMsg(e) {
        if (!frame || e.source !== frame.contentWindow) return;
        var m = e.data, net = getNet(), d = net.devs[m.id], r = runs[m.id];
        if (!r) return; if (!d) return stop(m.id);
        if (m.t === 'needfull') {       // module chưa nạp (import động) → khởi động lại bo với đủ thư viện
            if (r.full) return; var view = r.view; stop(d.id); run(d, true); runs[d.id].view = view; if (view) view.textContent = ''; return;
        }
        if (m.t === 'log') { r.log = (r.log + m.s).slice(-4000); if (r.view) r.view.textContent = r.log; }
        else if (m.t === 'out') write(net, d, m.slot, m.v);
        else if (m.t === 'usb' || m.t === 'pt') {
            var q = peer(net, d, 'USB' + m.port, 'usb'); if (!q) return;
            if (runs[q.d.id]) post({ t: m.t, id: q.d.id, port: Number(q.port.slice(3)), data: m.data, c: m.c, slot: m.slot, v: m.v });
            else if (m.t === 'usb') { q.d.usbLog = ((q.d.usbLog || '') + m.data).slice(-4000); if (q.d.usbView) q.d.usbView.textContent = q.d.usbLog; }
        }
        else if (m.t === 'net') route(net, d, r, m);
        else if (m.t === 'listen') r.port = m.port;
        else if (m.t === 'http') {
            var u = /^(?:http:\/\/)?([\d.]+)(?::(\d+))?(\/.*)?$/.exec(m.url), id = u && Object.keys(runs).find(function (k) { var x = net.devs[k]; return x && runs[k].port === Number(u[2] || 80) && ipOf(x) === u[1]; });
            if (id && net.echo(d, u[1], { queue: true }).ok) post({ t: 'req', id: id, from: d.id, rid: m.rid, path: u[3] || '/' });
            else post({ t: 'res', id: d.id, rid: m.rid, status: 0, data: 'Không kết nối được' });
        }
        else if (m.t === 'res' && runs[m.to]) post({ t: 'res', id: m.to, rid: m.rid, status: m.status, data: m.data });
    }
    var ipOf = function (d) { var p = d.ports[d.order[0]]; return (p && p.ip) || ''; };
    // PC/Laptop: xem và gửi dữ liệu qua dây USB nối với bo
    function usbPanel(body, net, d) {
        var q = peer(net, d, 'USB0', 'usb'); if (!q) return;
        var view = document.createElement('pre'), input = document.createElement('input');
        view.textContent = d.usbLog || ''; view.style.cssText = 'height:80px;overflow:auto;background:#111;color:#eee;padding:6px'; d.usbView = view;
        input.placeholder = 'Gõ rồi Enter để gửi qua USB tới ' + q.d.name;
        input.onkeydown = function (e) { if (e.key === 'Enter' && runs[q.d.id]) { post({ t: 'usb', id: q.d.id, port: Number(q.port.slice(3)), data: input.value + '\n' }); input.value = ''; } };
        body.append(view, input);
    }
    // TCP/UDP/email/IoT giữa các bo: chỉ chuyển khi ping tới được IP đích
    function route(net, d, r, m) {
        var can = function (ip) { return net.echo(d, ip, { queue: true }).ok; };
        var find = function (f) { return Object.keys(runs).find(function (k) { return net.devs[k] && f(runs[k], net.devs[k]); }); };
        var to = function (id, x) { x.t = 'net'; x.id = id; x.from = ipOf(d); post(x); };
        if (m.k === 'bind') (r[m.proto] = r[m.proto] || {})[m.port] = true;
        else if (m.k === 'syn' || m.k === 'udp' || m.k === 'tcp' || m.k === 'fin') {
            var id = find(function (o, x) { return ipOf(x) === m.ip && (m.k === 'syn' ? (o.tcp || {})[m.port] : m.k === 'udp' ? (o.udp || {})[m.port] : true); });
            if (id && can(m.ip)) to(id, { k: m.k, port: m.port, cid: m.cid, data: m.data });
            else if (m.k !== 'udp') to(d.id, { k: 'fail', cid: m.cid });
        }
        else if (m.k === 'mailbox') { r.email = m.email; r.mailIp = m.ip; r.inbox = r.inbox || []; }
        else if (m.k === 'mail') { var t = find(function (o) { return o.email === m.to; }), ok = !!(t && r.mailIp && can(r.mailIp)); if (ok) runs[t].inbox.push({ k: 'mail', sender: r.email, subject: m.subject, body: m.body }); to(d.id, { k: 'sent', ok: ok }); }
        else if (m.k === 'fetch') { if (r.mailIp && can(r.mailIp)) (r.inbox || []).splice(0).forEach(function (x) { to(d.id, x); }); }
        else if (m.k === 'iot') { r.iot = { api: m.api, s: [] }; refresh(); }
        else if (m.k === 'states' && r.iot) { r.iot.s = m.s; refresh(); }
    }
    var mon = null;
    function refresh() { if (mon && mon.box.isConnected) mon.draw(); }
    // Trang theo dõi / điều khiển trên Server (thay cho trang web IoT server của PT)
    function monitor(body, net, server) {
        var box = document.createElement('div'); body.append(box);
        var add = function (tag, text, parent) { var n = document.createElement(tag); n.textContent = text || ''; (parent || box).append(n); return n; };
        var draw = function () {
            if (box.contains(document.activeElement)) return;
            box.textContent = ''; add('b', 'IoT Server');
            Object.keys(runs).forEach(function (id) {
                var d = net.devs[id], it = runs[id].iot;
                if (!d || !it || d.iotServer !== ipOf(server) || !net.echo(d, d.iotServer, { queue: true }).ok) return;
                add('p', d.name + ' (' + it.api.type + ')');
                (it.api.states || []).forEach(function (st, i) {
                    var row = add('div', st.name + ': ' + (it.s[i] == null ? '—' : it.s[i]) + ' ');
                    if (!(st.controllable || st.controlable)) return;
                    var inp = add('input', '', row), b = add('button', 'Set', row); inp.size = 6; b.type = 'button';
                    b.onclick = function () { it.s[i] = inp.value; post({ t: 'net', id: id, k: 'set', name: st.name, value: inp.value, all: it.s.join(',') }); inp.blur(); b.blur(); draw(); };
                });
            });
        };
        mon = { box: box, draw: draw }; draw();
    }
    // Blockly: tải khi bấm, sinh ra JavaScript vào ô mã
    var BLOCKLY = 'https://cdn.jsdelivr.net/npm/blockly@11.2.2/blockly.min.js';
    function defineBlocks() {
        var B = window.Blockly, G = window.javascript.javascriptGenerator;
        B.defineBlocksWithJsonArray([
            { type: 'pt_write', message0: 'ghi chân D%1 = %2', args0: [{ type: 'field_number', name: 'P', value: 0, min: 0, max: 5 }, { type: 'field_dropdown', name: 'V', options: [['HIGH', 'HIGH'], ['LOW', 'LOW']] }], previousStatement: null, nextStatement: null, colour: 160 },
            { type: 'pt_read', message0: 'đọc chân D%1', args0: [{ type: 'field_number', name: 'P', value: 0, min: 0, max: 5 }], output: 'Number', colour: 160 },
            { type: 'pt_delay', message0: 'chờ %1 ms', args0: [{ type: 'field_number', name: 'T', value: 1000, min: 0 }], previousStatement: null, nextStatement: null, colour: 40 },
            { type: 'pt_print', message0: 'in ra %1', args0: [{ type: 'input_value', name: 'S' }], previousStatement: null, nextStatement: null, colour: 40 }]);
        G.forBlock.pt_write = function (b) { return 'digitalWrite(' + b.getFieldValue('P') + ', ' + b.getFieldValue('V') + ');\n'; };
        G.forBlock.pt_read = function (b) { return ['digitalRead(' + b.getFieldValue('P') + ')', 0]; };
        G.forBlock.pt_delay = function (b) { return 'delay(' + b.getFieldValue('T') + ');\n'; };
        G.forBlock.pt_print = function (b) { return 'Serial.println(' + (G.valueToCode(b, 'S', 99) || "''") + ');\n'; };
    }
    function blockly(holder, d, code, changed, lang) {
        var start = function () {
            var B = window.Blockly; if (!B.Blocks.pt_write) defineBlocks();
            holder.textContent = ''; holder.style.height = '280px';
            var blk = function (t) { return { kind: 'block', type: t }; };
            var ws = B.inject(holder, { toolbox: { kind: 'flyoutToolbox', contents: ['pt_write', 'pt_delay', 'pt_read', 'pt_print', 'controls_if', 'controls_repeat_ext', 'logic_compare', 'math_number', 'text'].map(blk) } });
            if (d.blocks) B.serialization.workspaces.load(d.blocks, ws);
            ws.addChangeListener(function (ev) {
                if (ev.isUiEvent || ev.type === B.Events.FINISHED_LOADING) return;
                d.blocks = B.serialization.workspaces.save(ws);
                d.lang = lang.value = 'js';
                d.prog = code.value = 'function loop() {\n' + window.javascript.javascriptGenerator.workspaceToCode(ws) + '}\n'; changed();
            });
        };
        if (window.Blockly) return start();
        var s = document.createElement('script'); s.src = BLOCKLY; s.onload = start;
        s.onerror = function () { holder.textContent = 'Không tải được Blockly (cần mạng).'; s.remove(); }; document.head.append(s);
    }
    var codeOf = function (d) { return d.prog != null ? d.prog : d.lang === 'py' ? root.CiscoPy.sample : SAMPLE; };
    function run(d, full) {
        var r = runs[d.id] = { log: runs[d.id] ? runs[d.id].log : '' }, m = { t: 'run', id: d.id, ip: ipOf(d), lang: d.lang, code: codeOf(d) };
        if (d.lang !== 'py') return post(m);
        m.lib = root.CiscoPy.lib();
        r.full = full === true;
        var P = root.PyBrython;
        P.assets().then(function (a) {
            var list = r.full ? [] : P.closure(a, P.imports(m.lib).concat(P.imports(m.code)));
            return Promise.all([P.load(a, list), r.full ? fetch('/vendor/brython/brython_stdlib.js').then(function (x) { if (!x.ok) throw new Error('HTTP ' + x.status); return x.text(); }) : null]).then(function (got) {
                if (runs[d.id] !== r) return;      // đã dừng / chạy lại trong lúc tải
                m.py = { brython: a.brython, core: a.coreText, names: a.names, mods: got[0], stdlib: got[1] };
                post(m);
            });
        }).catch(function (e) { r.log += 'Không tải được trình Python: ' + e.message + '\n'; if (r.view) r.view.textContent = r.log; });
    }
    function stop(id) { if (runs[id]) { runs[id].view = null; delete runs[id]; post({ t: 'stop', id: id }); } }

    function panel(body, net, d, changed) {
        var mk = function (tag, text) { var n = document.createElement(tag); if (text) n.textContent = text; return n; };
        var btn = function (text) { var b = mk('button', text); b.type = 'button'; return b; };
        if (d.model === 'LED') return body.append(mk('p', 'LED sáng khi bo nối bằng dây IoT ghi HIGH.'));
        if (d.model === 'Push Button') {
            var b = btn('Giữ để nhấn'), set = function (v) { var q = peer(net, d, 'D0', 'iot'); if (q && runs[q.d.id]) post({ t: 'in', id: q.d.id, slot: slotNo(q.port), v: v }); };
            b.onpointerdown = function () { set(1023); }; b.onpointerup = b.onpointerleave = function () { set(0); };
            return body.append(b);
        }
        var code = mk('textarea'), view = mk('pre', runs[d.id] ? runs[d.id].log : ''), go = btn('▶ Run'), end = btn('■ Stop');
        code.value = codeOf(d);
        var lang = mk('select');
        [['js', 'JavaScript'], ['py', 'Python']].forEach(function (o) { var n = mk('option', o[1]); n.value = o[0]; lang.append(n); });
        lang.value = d.lang === 'py' ? 'py' : 'js';
        lang.onchange = function () {
            var untouched = d.prog == null || !d.prog.trim() || d.prog === SAMPLE || d.prog === root.CiscoPy.sample;
            stop(d.id); d.lang = lang.value; if (untouched) d.prog = null; code.value = codeOf(d); changed();
        }; code.spellcheck = false; code.style.cssText = 'width:100%;height:200px;font:12px monospace';
        view.style.cssText = 'height:80px;overflow:auto;background:#111;color:#eee;padding:6px';
        code.oninput = function () { d.prog = code.value; changed(); };
        go.onclick = function () { stop(d.id); run(d); runs[d.id].log = ''; runs[d.id].view = view; view.textContent = ''; };
        end.onclick = function () { stop(d.id); };
        if (runs[d.id]) runs[d.id].view = view;
        var srv = mk('input'), bb = btn('Blockly (sinh JavaScript, thay mã đang có)'), holder = mk('div');
        srv.placeholder = 'IP của IoT Server'; srv.value = d.iotServer || ''; srv.oninput = function () { d.iotServer = srv.value.trim(); changed(); };
        bb.onclick = function () { bb.disabled = true; blockly(holder, d, code, changed, lang); };
        body.append(srv, lang, bb, holder, code, go, end, view);
    }
    root.CiscoIoT = {
        init: function (netFn, redraw) { getNet = netFn; onChange = redraw; },
        has: function (d) { return BOARD.test(d.model) || d.model === 'LED' || d.model === 'Push Button'; },
        panel: panel, usbPanel: usbPanel, monitor: monitor, run: run, stop: stop
    };
})(window);
