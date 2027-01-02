/* Trình biên dịch Java "bản mới" (TUỲ CHỌN, nút #btnEngine; mặc định vẫn là compiler/java):
 *  - OpenJDK 27: javac + HotSpot thật (bản dựng WjASM v0.1.0), file ở public/vendor/jdk27.
 * Ngắt sau 60 giây chạy (không tính biên dịch và thời gian chờ nhập). Chi tiết: docs/THEM-NGON-NGU.md */
(function (root) {
    'use strict';
    var LOAD_LIMIT_MS = 300000;
    function limit() { return root.JAVA_TIME_LIMIT_MS || 60000; }
    function timeoutText() { return 'TimeoutError: chương trình chạy quá ' + limit() / 1000 + ' giây (vòng lặp vô hạn?)\n'; }
    function bare(src) { return String(src || '').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, function (m) { return m[0] === '/' ? ' ' : '""'; }); }

    // ---------- chọn trình dịch: 'js' (mặc định) | 'jdk27' — giá trị cũ đã bỏ (jdk25, teavm) về mặc định ----------
    var NAMES = { js: 'JS mặc định', jdk27: 'OpenJDK 27' };
    function engine() { try { return root.localStorage.getItem('mnha-engine-java') === 'jdk27' ? 'jdk27' : 'js'; } catch (e) { return 'js'; } }
    // Tên ghi vào lịch sử: trình đã thật sự chạy (code xem trên mạng luôn chạy bằng trình mặc định)
    function compilerName(lang, real) {
        if (lang === 'java') return real ? NAMES.jdk27 : NAMES.js;
        if (lang === 'python') return real ? 'CPython (Pyodide)' : 'Brython 3.15.1';
    }

    // ---------- Java ----------
    // Tên lớp chứa main (kèm package) và tên file phải dùng
    function javaEntry(src, fileName) {
        var s = bare(src), pkg = (s.match(/^\s*package\s+([\w.]+)\s*;/m) || [])[1];
        var re = /[{}]|(?<![.\w])(class|record|enum|interface)\s+([A-Za-z_$][\w$]*)|\bvoid\s+main\s*\(/g, depth = 0, type = null, main = null, pub = null, m;
        while ((m = re.exec(s))) {
            if (m[0] === '{') depth++;
            else if (m[0] === '}') depth--;
            else if (m[2]) { if (depth === 0) { type = m[2]; if (/\bpublic\b[^;{}]*$/.test(s.slice(0, m.index))) pub = m[2]; } }
            else if (depth === 1 && type && !main) main = type;
        }
        var base = String(fileName || 'Main.java').replace(/\.\w+$/, '');
        var file = (pub || (/^[A-Za-z_$][\w$]*$/.test(base) ? base : 'Main')) + '.java';
        return { main: (pkg ? pkg + '.' : '') + (main || file.slice(0, -5)), file: file };
    }

    var INPUT_MAX = 65536;

    // ---------- OpenJDK 27 (tự host, public/vendor/jvm/mnha-worker.js) ----------
    var WASM = '/vendor/jdk27/java.wasm';
    var jvm = null;   // một JVM thường trú cho cả tab
    function dropJvm() { if (jvm) { jvm.terminate(); jvm = null; } }
    function loadJvm() {
        if (jvm) return jvm;
        jvm = new Worker('/vendor/jvm/mnha-worker.js?v=27');
        jvm.onerror = function () { this.terminate(); if (jvm === this) jvm = null; };
        jvm.postMessage({ type: 'load' });
        return jvm;
    }

    function runJdk(opts, javaSrc, fileName) {
        var over = false, timer = null, runMs = 0, startAt = 0, w = null, clean = false, sent = false;
        var label = NAMES.jdk27, src = javaSrc || {}, dir = src.dir || '', entry = javaEntry(opts.source, fileName);
        var own = (dir ? dir + '/' : '') + fileName;
        var handle = { inputs: [], stop: function () { finish('Đã dừng bởi người dùng.'); } };
        function finish(err) {
            if (over) return; over = true; clearTimeout(timer);
            if (startAt) runMs += Date.now() - startAt;
            if (w && !clean && w === jvm) stopRun();
            opts.durationMs = runMs; opts.done({ ok: !err, error: err, durationMs: runMs });
        }
        function fail(msg) { opts.log(msg + '\n', 'err'); finish(msg); }
        // Dừng / quá giờ: bảo JVM tự dừng chương trình (giữ JVM, không tốn thêm RAM); không được thì mới khởi động lại
        function stopRun() {
            var old = w;
            function restart() { if (old === jvm) { dropJvm(); loadJvm(); } }
            if (!sent) return;
            old.stopping = new Promise(function (ok) {
                var kill = setTimeout(function () { restart(); ok(); }, 3000);
                old.onmessage = function (ev) { if (ev.data.type !== 'done') return; clearTimeout(kill); old.stopping = null; if (ev.data.broken) restart(); ok(); };
                old.postMessage({ type: 'stop' });
            });
        }
        function resume() { startAt = Date.now(); clearTimeout(timer); timer = setTimeout(function () { opts.log(timeoutText(), 'err'); finish('Quá thời gian chạy.'); }, Math.max(0, limit() - runMs)); }
        function ask() {
            clearTimeout(timer); if (startAt) runMs += Date.now() - startAt; startAt = 0;
            opts.needInput({ prompt: '' }, function (line) {
                if (over) return;
                resume();
                if (line === null || line === undefined) { opts.log('^D (EOF)\n', 'in'); w.postMessage({ type: 'stdin', text: null }); }
                else { line = String(line); handle.inputs.push(line); opts.log(line + '\n', 'in'); w.postMessage({ type: 'stdin', text: line + '\n' }); }
            });
        }
        Promise.resolve(jvm && jvm.stopping).then(function () {
            if (over) return;
            if (!root.crossOriginIsolated) return fail(label + ' cần cô lập trang: hãy lưu code rồi tải lại trang (F5).');
            return fetch(WASM, { method: 'HEAD' }).then(function (r) {
                if (over) return;
                if (!r.ok) return fail('Máy chủ thiếu file của ' + label + ' (' + WASM + ').');
                w = loadJvm(); sent = true;
                w.onerror = function (e) { fail('Không chạy được ' + label + ': ' + (e.message || 'trình duyệt dừng worker (có thể hết bộ nhớ)')); };
                w.onmessage = function (ev) {
                    var d = ev.data; if (over) return;
                    if (d.type === 'status') opts.status && opts.status(d.text);
                    else if (d.type === 'start') resume();
                    else if (d.type === 'out') opts.log(d.text);
                    else if (d.type === 'err') opts.log(d.text, 'err');
                    else if (d.type === 'need') ask();
                    else if (d.type === 'done') { clean = true; if (d.broken && w === jvm) { dropJvm(); loadJvm(); } finish(d.error); }
                };
                timer = setTimeout(function () { fail('Tải/biên dịch ' + label + ' quá 5 phút.'); }, LOAD_LIMIT_MS);
                var files = (src.files || []).filter(function (f) { return f.path !== own && !/(^|\/)\.\.(\/|$)/.test(f.path); });
                files.push({ path: (dir && src.files ? dir + '/' : '') + entry.file, content: opts.source });
                w.postMessage({ type: 'run', files: files, target: files[files.length - 1].path, main: entry.main });
            });
        }).catch(function (e) { fail('Không chạy được ' + label + ': ' + e.message); });
        return handle;
    }

    // ---------- Python: CPython thật (Pyodide 314.0.8, tự host ở public/vendor/pyodide) ----------
    var PYODIDE = '/vendor/pyodide/';
    function pyEngine() { try { return root.localStorage.getItem('mnha-engine-python') === 'pyodide' ? 'pyodide' : 'js'; } catch (e) { return 'js'; } }
    var spare = null;   // CPython nạp sẵn; mỗi lần chạy dùng một bản mới rồi nạp bản kế
    function loadPy() {
        if (spare) return spare;
        var w = new Worker(PYODIDE + 'mnha-worker.mjs', { type: 'module' }), t = spare = { w: w };
        t.ready = new Promise(function (ok, no) {
            function bad(m) { if (spare === t) spare = null; w.terminate(); no(new Error(m)); }
            w.onerror = function (e) { bad(e.message || 'không nạp được worker'); };
            w.addEventListener('message', function (ev) { if (ev.data.type === 'ready') { snapped = ev.data.snapshot === 'dùng'; ok(); } else if (ev.data.type === 'fail') bad(ev.data.text); });
        });
        t.ready.catch(function () { });
        w.postMessage({ type: 'load' });
        return t;
    }
    // Sau lần chạy đầu: chụp sẵn ảnh bộ nhớ CPython (worker phụ, xong thì huỷ) để các lần sau khởi động nhanh
    var snapped = false, snapping = false;
    function snapshot() {
        if (snapped || snapping) return; snapping = true;
        var w = new Worker(PYODIDE + 'mnha-worker.mjs', { type: 'module' });
        function end() { clearTimeout(kill); w.terminate(); snapped = true; }
        var kill = setTimeout(end, 60000);
        w.onerror = end; w.onmessage = function (ev) { if (ev.data.type === 'snapshotted') end(); };
        w.postMessage({ type: 'snapshot' });
    }
    function dropPy() { if (spare) { spare.w.terminate(); spare = null; } }

    function runPyodide(opts, fileName) {
        var over = false, timer = null, runMs = 0, startAt = 0, w = null, sab = null;
        var handle = { inputs: [], stop: function () { finish('Đã dừng bởi người dùng.'); } };
        function finish(err) {
            if (over) return; over = true; clearTimeout(timer);
            if (startAt) runMs += Date.now() - startAt;
            if (w) { w.terminate(); w = null; loadPy(); loadPy().ready.then(function () { setTimeout(snapshot, 1500); }, function () { }); }
            opts.durationMs = runMs; opts.done({ ok: !err, error: err, durationMs: runMs });
        }
        function fail(msg) { opts.log(msg + '\n', 'err'); finish(msg); }
        function resume() { startAt = Date.now(); clearTimeout(timer); timer = setTimeout(function () { opts.log(timeoutText(), 'err'); finish('Quá thời gian chạy.'); }, Math.max(0, limit() - runMs)); }
        Promise.resolve().then(function () {
            if (over) return;
            if (!root.crossOriginIsolated) return fail('CPython cần cô lập trang: hãy lưu code rồi tải lại trang (F5).');
            opts.status && opts.status('Đang tải CPython (Pyodide)...');
            sab = new SharedArrayBuffer(8 + INPUT_MAX);
            var t = loadPy(); spare = null; w = t.w;
            w.onerror = function (e) { fail('Không chạy được Pyodide: ' + e.message); };
            w.onmessage = function (ev) {
                var d = ev.data; if (over) return;
                if (d.type === 'start') resume();
                else if (d.type === 'out') opts.log(d.text, d.err ? 'err' : undefined);
                else if (d.type === 'need') {
                    clearTimeout(timer); runMs += Date.now() - startAt; startAt = 0;
                    opts.needInput({ prompt: '' }, function (line) {
                        if (over) return;
                        var flag = new Int32Array(sab, 0, 2), n = -1;
                        if (line === null || line === undefined) opts.log('^D (EOF)\n', 'in');
                        else { line = String(line); handle.inputs.push(line); opts.log(line + '\n', 'in'); var b = new TextEncoder().encode(line + '\n').slice(0, INPUT_MAX); new Uint8Array(sab, 8).set(b); n = b.length; }
                        resume(); Atomics.store(flag, 1, n); Atomics.store(flag, 0, 1); Atomics.notify(flag, 0);
                    });
                } else if (d.type === 'done') finish(d.error);
            };
            timer = setTimeout(function () { fail('Tải Pyodide quá 5 phút.'); }, LOAD_LIMIT_MS);
            return t.ready.then(function () { if (over) return; w.postMessage({ code: opts.source, file: fileName || 'main.py', sab: sab }); });
        }).catch(function (e) { fail('Không chạy được Pyodide: ' + e.message); });
        return handle;
    }

    // ---------- nút chọn trình biên dịch ----------
    function bindButton(doc) {
        var btn = doc.getElementById('btnEngine'); if (!btn) return;
        if (btn.getAttribute('data-lang') === 'python') {
            var show = function () {
                setTimeout(preload, 0);
                var on = pyEngine() === 'pyodide';
                // chỉ giữ trình chạy đang chọn trong RAM
                if (!on) dropPy(); else if (root.PyBrython) root.PyBrython.dispose();
                doc.cookie = 'mnha_pyodide=' + (on ? '1; Max-Age=31536000' : '; Max-Age=0') + '; Path=/code; SameSite=Lax';
                btn.textContent = 'Trình dịch: ' + (on ? 'CPython (Pyodide)' + (root.crossOriginIsolated ? '' : ' (tải lại trang)') : 'Brython 3.15.1');
            };
            btn.onclick = function () { try { root.localStorage.setItem('mnha-engine-python', pyEngine() === 'js' ? 'pyodide' : 'js'); } catch (e) { } show(); };
            return show();
        }
        var order = ['js', 'jdk27'];
        // cookie để máy chủ gửi COOP/COEP cho trang (OpenJDK 27 dùng SharedArrayBuffer)
        var paint = function () {
            setTimeout(preload, 0);
            var v = engine(), iso = v !== 'js';   // OpenJDK 27 cần SharedArrayBuffer
            doc.cookie = 'mnha_jdk=' + (iso ? '1; Max-Age=31536000' : '; Max-Age=0') + '; Path=/code; SameSite=Lax';
            btn.textContent = 'Trình dịch: ' + NAMES[v] + (iso && !root.crossOriginIsolated ? ' (tải lại trang)' : '');
            if (v === 'js') dropJvm();
        };
        btn.onclick = function () { try { root.localStorage.setItem('mnha-engine-java', order[(order.indexOf(engine()) + 1) % order.length]); } catch (e) { } paint(); };
        paint();
    }
    // Brython: trang rảnh thì tải sẵn file; chỉ khởi động trình chạy khi người dùng bắt đầu đụng vào code / nút Chạy (người chỉ đọc không tốn RAM)
    var warmBound = false;
    function warmBrython() {
        if (warmBound || !root.PyBrython) return; warmBound = true;
        var doc = root.document, ed = doc.getElementById('editor'), run = doc.getElementById('btnRun');
        (root.requestIdleCallback || setTimeout)(function () { root.PyBrython.assets().catch(function () { }); });
        function go() {
            [[ed, 'focus'], [ed, 'pointerdown'], [ed, 'keydown'], [run, 'pointerenter'], [run, 'pointerdown']].forEach(function (x) { if (x[0]) x[0].removeEventListener(x[1], go); });
            warmBound = false;
            if (pyEngine() === 'js') { warmBound = true; root.PyBrython.preload(ed ? ed.value : '').catch(function () { warmBound = false; }); }
        }
        [[ed, 'focus'], [ed, 'pointerdown'], [ed, 'keydown'], [run, 'pointerenter'], [run, 'pointerdown']].forEach(function (x) { if (x[0]) x[0].addEventListener(x[1], go); });
    }
    // Nạp sẵn trình dịch đang chọn ngay khi mở trang, để bấm Chạy là chạy luôn
    function preload() {
        var btn = root.document.getElementById('btnEngine'); if (!btn) return;
        if (btn.getAttribute('data-lang') === 'python') { if (pyEngine() === 'js') warmBrython(); else if (root.crossOriginIsolated) loadPy(); }
        else if (!root.crossOriginIsolated) return;
        else if (engine() === 'jdk27') loadJvm();
    }
    if (root.document) { bindButton(root.document); preload(); }

    root.LatestCompilers = { engine: engine, pyEngine: pyEngine, python: runPyodide, java: runJdk, compilerName: compilerName, javaEntry: javaEntry };
    if (typeof module !== 'undefined') module.exports = root.LatestCompilers;
})(typeof window !== 'undefined' ? window : globalThis);
