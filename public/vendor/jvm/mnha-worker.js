/* Worker chạy OpenJDK 27. Một JVM thường trú (server.jar = scripts/jvm/MnhaServer.java) vừa biên dịch vừa chạy,
 * nên tab chỉ giữ MỘT bộ nhớ Wasm. Trần bộ nhớ Wasm bị hạ còn 1 GB (bản gốc xin 2–4 GB) để Safari đỡ ngắt tab.
 * Các luồng của JVM cũng là Worker chạy chính file này (tên "em-pthread"). */
'use strict';
var BASE = '/vendor/jdk27/';
var MAX_PAGES = 16384;   // 1 GB
(function () {
    var Memory = WebAssembly.Memory;
    function Capped(d) { if (d && d.shared && d.maximum > MAX_PAGES) d = { initial: d.initial, maximum: MAX_PAGES, shared: true }; return new Memory(d); }
    Capped.prototype = Memory.prototype;
    WebAssembly.Memory = Capped;
})();
importScripts(BASE + 'java.js');

if (!String(self.name).startsWith('em-pthread')) {
    var M = null, ready = null, running = null, seq = 0, inSeq = 0, booted = false, dead = false;
    var enc = new TextEncoder(), errText = '', queue = [], timer = null;
    var JVM_OPTS = ['-XX:+UseSerialGC', '-XX:-UsePerfData', '-Xmx256m'];

    // gộp đầu ra rồi mới gửi (vòng lặp in liên tục không làm ngập trang)
    var flush = function () { clearTimeout(timer); timer = null; queue.forEach(function (q) { postMessage(q); }); queue = []; };
    var emit = function (type, text) {
        if (!text) return;
        var last = queue[queue.length - 1];
        if (last && last.type === type && last.text.length < 32768) last.text += text; else queue.push({ type: type, text: text });
        if (!timer) timer = setTimeout(flush, 30);
    };
    var finish = function (error, broken) {
        if (!running) return;
        running = null; flush(); postMessage({ type: 'done', error: error, broken: !!broken });
    };
    // stderr của JVM: xen các tín hiệu \u0001TÊN\u0001 do MnhaServer gửi
    var onErr = function (text, onReady) {
        errText += text;
        var m;
        while ((m = /\u0001(READY|NEED|START|COMPILE_FAIL|DIRTY|DONE:-?\d+)\u0001/.exec(errText))) {
            emit('err', errText.slice(0, m.index)); errText = errText.slice(m.index + m[0].length);
            var c = m[1];
            if (c === 'READY') { booted = true; onReady(); }
            else if (c === 'NEED') { flush(); postMessage({ type: 'need' }); }
            else if (c === 'START') { flush(); postMessage({ type: 'start' }); }
            else if (c === 'DIRTY') { if (running) running.dirty = true; }
            else if (c === 'COMPILE_FAIL') finish('Lỗi biên dịch.');
            else { var code = +c.slice(5); finish(code ? 'Mã thoát ' + code : null, running && running.dirty); }
        }
        var k = errText.indexOf('\u0001');
        emit('err', k < 0 ? errText : errText.slice(0, k)); errText = k < 0 ? '' : errText.slice(k);
    };
    var exited = function (code, ok, no) {
        dead = true;
        if (!booted) return no(new Error('JVM thoát sớm (mã ' + code + ')'));
        finish(code ? 'Mã thoát ' + code : null, true);   // chương trình gọi System.exit
    };

    var serverJar = function () { return fetch('server.jar').then(function (r) { if (!r.ok) throw new Error('server.jar: HTTP ' + r.status); return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); }); };

    var boot = function () {
        return new Promise(function (ok, no) {
            var dec = [new TextDecoder(), new TextDecoder()];
            var out = function (bytes) { emit('out', dec[0].decode(bytes, { stream: true })); };
            var err = function (bytes) { onErr(dec[1].decode(bytes, { stream: true }), ok); };
            serverJar().then(function (jar) {
                importScripts(BASE + 'jvm-host.js');
                return Promise.all([
                    fetch(BASE + 'java.wasm').then(function (r) { if (!r.ok) throw new Error('java.wasm: HTTP ' + r.status); return r.arrayBuffer(); }).then(function (b) { return WebAssembly.compile(b); }),
                    self.JvmHost.fetchBundle(BASE + 'jdk.bundle.gz')
                ]).then(function (got) {
                    var wasm = got[0];
                    self.JvmHost.runJava({
                        factory: self.createJava, jdk: got[1], stdout: out, stderr: err,
                        args: JVM_OPTS.concat(['-cp', '/mnha/server.jar', 'MnhaServer']),
                        setup: function (mod) { M = mod; mod.FS.mkdirTree('/mnha/in'); mod.FS.writeFile('/mnha/server.jar', jar); },
                        options: { mainScriptUrlOrBlob: self.location.href, instantiateWasm: function (imports, done) { WebAssembly.instantiate(wasm, imports).then(function (i) { done(i, wasm); }); return {}; } }
                    }).then(function (r) { exited(r.code, ok, no); }, function (e) { dead = true; no(e); finish(String(e.message || e), true); });
                });
            }).catch(no);
        });
    };
    var load = function () { if (!ready) { ready = boot(); ready.catch(function () { }); } return ready; };

    var remove = function (path) {
        var FS = M.FS;
        try {
            if (!FS.isDir(FS.stat(path).mode)) return FS.unlink(path);
            FS.readdir(path).forEach(function (n) { if (n !== '.' && n !== '..') remove(path + '/' + n); });
            FS.rmdir(path);
        } catch (e) { }
    };
    var writeText = function (path, text) { M.FS.mkdirTree(path.slice(0, path.lastIndexOf('/'))); M.FS.writeFile(path, enc.encode(text)); };

    self.onmessage = function (e) {
        var m = e.data;
        if (m.type === 'load') { load().catch(function () { }); return; }
        if (m.type === 'stop') { if (running && M) M.FS.writeFile('/mnha/stop', '1'); else if (!booted) postMessage({ type: 'done', broken: true }); return; }
        if (m.type === 'stdin') {
            if (!running) return;
            var body = m.text === null ? new Uint8Array([69]) : enc.encode('D' + m.text);
            M.FS.writeFile('/mnha/in/' + inSeq++, body); return;
        }
        postMessage({ type: 'status', text: booted ? 'Đang biên dịch bằng javac 27...' : 'Đang tải và khởi động JDK 27...' });
        load().then(function () {
            if (dead) throw new Error('JVM đã thoát');
            running = {};
            inSeq = 0; remove('/mnha/in'); M.FS.mkdirTree('/mnha/in');
            if (seq) remove('/mnha/r' + seq);
            var dir = '/mnha/r' + (++seq);
            m.files.forEach(function (f) { writeText(dir + '/src/' + f.path, f.content); });
            M.FS.mkdirTree(dir + '/out');
            writeText('/mnha/go', [dir, m.main, m.target].join('\n'));
        }).catch(function (x) {
            postMessage({ type: 'err', text: String(x && x.message || x) + '\n' });
            postMessage({ type: 'done', error: 'Không chạy được JDK 27.', broken: true });
        });
    };
}
