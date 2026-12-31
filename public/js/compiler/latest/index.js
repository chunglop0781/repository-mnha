/* Trình biên dịch Java "bản mới" (TUỲ CHỌN, nút #btnEngine; mặc định vẫn là compiler/java):
 *  - JDK 25: javac + HotSpot Zero thật (bản dựng wangyenshu/jabref-web), tự host ở public/vendor/jdk25.
 *  - TeaVM: javac 25 + TeaVM biên dịch ra WebAssembly, file ở public/vendor/teavm-java (scripts/vendor-teavm-java.js).
 *  - OpenJDK 27: javac + HotSpot thật (bản dựng WjASM v0.1.0), file ở public/vendor/jdk27.
 * Ngắt sau 60 giây chạy (không tính biên dịch và thời gian chờ nhập). Chi tiết: docs/THEM-NGON-NGU.md */
(function (root) {
    'use strict';
    var LOAD_LIMIT_MS = 300000;
    function limit() { return root.JAVA_TIME_LIMIT_MS || 60000; }
    function timeoutText() { return 'TimeoutError: chương trình chạy quá ' + limit() / 1000 + ' giây (vòng lặp vô hạn?)\n'; }
    function bare(src) { return String(src || '').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, function (m) { return m[0] === '/' ? ' ' : '""'; }); }

    // ---------- chọn trình dịch: 'js' (mặc định) | 'jdk25' | 'teavm' | 'jdk27' ----------
    var NAMES = { js: 'JS mặc định', jdk25: 'JDK 25', teavm: 'TeaVM (Java 25)', jdk27: 'OpenJDK 27' };
    function engine() { try { var v = root.localStorage.getItem('mnha-engine-java'); return v === 'latest' ? 'jdk25' : NAMES[v] ? v : 'js'; } catch (e) { return 'js'; } }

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

    // ---------- TeaVM: javac 25 + TeaVM (WebAssembly, tự host, chạy bằng JIT của trình duyệt) ----------
    var TEAVM = '/vendor/teavm-java/', INPUT_MAX = 65536;
    var tea = null;   // {w, ready}: giữ trình biên dịch đã nạp cho lần chạy sau

    // Scanner của TeaVM đọc quá trước (đòi thêm dòng rồi mới xử lý) → thay bằng Scanner đọc từng dòng, cùng package với code người dùng
    var SCANNER = "import java.io.*;\nimport java.util.*;\nimport java.util.regex.*;\npublic class Scanner implements Closeable {\n  private static BufferedReader std;\n  private final BufferedReader in;\n  private Pattern delim = Pattern.compile(\"\\\\s+\");\n  private String buf = \"\";\n  private boolean eof;\n  public Scanner(InputStream s) { if (s == System.in) { if (std == null) std = new BufferedReader(new InputStreamReader(s)); in = std; } else in = new BufferedReader(new InputStreamReader(s)); }\n  public Scanner(Reader r) { in = new BufferedReader(r); }\n  public Scanner(String s) { in = new BufferedReader(new StringReader(s)); }\n  public Scanner(File f) throws FileNotFoundException { this(new FileInputStream(f)); }\n  public Scanner useDelimiter(String p) { delim = Pattern.compile(p); return this; }\n  private boolean fill() { if (eof) return false; try { String l = in.readLine(); if (l == null) { eof = true; return false; } buf += l + \"\\n\"; return true; } catch (IOException e) { eof = true; return false; } }\n  private int[] find() {\n    while (true) {\n      Matcher m = delim.matcher(buf);\n      int start = m.lookingAt() ? m.end() : 0;\n      if (start < buf.length()) {\n        if (m.find(start)) return new int[] { start, m.start() };\n        if (!fill()) return new int[] { start, buf.length() };\n      } else if (!fill()) return null;\n    }\n  }\n  private String peek() { int[] t = find(); return t == null ? null : buf.substring(t[0], t[1]); }\n  private String take() { int[] t = find(); if (t == null) throw new NoSuchElementException(); String v = buf.substring(t[0], t[1]); buf = buf.substring(t[1]); return v; }\n  public boolean hasNext() { return find() != null; }\n  public String next() { return take(); }\n  public boolean hasNextLine() { return buf.length() > 0 || fill(); }\n  public String nextLine() { if (!hasNextLine()) throw new NoSuchElementException(\"No line found\"); int i = buf.indexOf('\\n'); String v = i < 0 ? buf : buf.substring(0, i); buf = i < 0 ? \"\" : buf.substring(i + 1); return v; }\n  private <T> T read(java.util.function.Function<String, T> f) { String v = peek(); if (v == null) throw new NoSuchElementException(); T r; try { r = f.apply(v); } catch (NumberFormatException e) { throw new InputMismatchException(\"For input string: \" + v); } take(); return r; }\n  private boolean can(java.util.function.Function<String, ?> f) { String v = peek(); if (v == null) return false; try { f.apply(v); return true; } catch (RuntimeException e) { return false; } }\n  private static Boolean bool(String v) { if (v.equalsIgnoreCase(\"true\")) return true; if (v.equalsIgnoreCase(\"false\")) return false; throw new InputMismatchException(\"For input string: \" + v); }\n  public int nextInt() { return read(Integer::parseInt); }\n  public long nextLong() { return read(Long::parseLong); }\n  public short nextShort() { return read(Short::parseShort); }\n  public byte nextByte() { return read(Byte::parseByte); }\n  public double nextDouble() { return read(Double::parseDouble); }\n  public float nextFloat() { return read(Float::parseFloat); }\n  public boolean nextBoolean() { return read(Scanner::bool); }\n  public java.math.BigInteger nextBigInteger() { return read(java.math.BigInteger::new); }\n  public java.math.BigDecimal nextBigDecimal() { return read(java.math.BigDecimal::new); }\n  public boolean hasNextInt() { return can(Integer::parseInt); }\n  public boolean hasNextLong() { return can(Long::parseLong); }\n  public boolean hasNextDouble() { return can(Double::parseDouble); }\n  public boolean hasNextFloat() { return can(Float::parseFloat); }\n  public boolean hasNextBoolean() { return can(Scanner::bool); }\n  public void close() {}\n}\n";
    function teaFiles(files) {
        var use = files.some(function (f) { return /\bScanner\b/.test(bare(f.content)); });
        if (!use || files.some(function (f) { return /\b(class|record|enum|interface)\s+Scanner\b/.test(bare(f.content)); })) return files;
        var pkgs = {}, out = files.map(function (f) {
            pkgs[(bare(f.content).match(/^\s*package\s+([\w.]+)\s*;/m) || [])[1] || ''] = 1;
            return { path: f.path, content: f.content.replace(/\bimport\s+java\.util\.Scanner\s*;/g, '').replace(/\bjava\.util\.Scanner\b/g, 'Scanner') };
        });
        Object.keys(pkgs).forEach(function (p) { out.push({ path: (p ? p.replace(/\./g, '/') + '/' : '') + 'Scanner.java', content: (p ? 'package ' + p + '; ' : '') + SCANNER }); });
        return out;
    }

    function loadTea() {
        if (tea) return tea;
        var w = new Worker(TEAVM + 'worker.js?v=2'), t = tea = { w: w };
        t.ready = new Promise(function (ok, no) {
            w.onerror = function (e) { if (tea === t) tea = null; w.terminate(); no(new Error(e.message || 'không nạp được worker')); };
            w.onmessage = function (ev) { if (ev.data.type === 'initialized') ok(); else if (ev.data.type === 'init-error') { if (tea === t) tea = null; w.terminate(); no(new Error(ev.data.error)); } };
            w.postMessage({ cmd: 'init', baseUrl: new URL(TEAVM + 'teavm/', root.location.href).href });
        });
        t.ready.catch(function () { });
        return t;
    }

    // TeaVM chỉ nhận TÊN file (kèm thư mục → "class X is public, should be declared in a file named X.java").
    // Trả về danh sách gửi cho trình dịch + hàm đổi tên file trong thông báo lỗi về lại đường dẫn đầy đủ.
    function flatFiles(files) {
        var at = Object.create(null);
        var list = files.map(function (f) { var n = f.path.split('/').pop(); (at[n] = at[n] || []).push(f.path); return { path: n, content: f.content }; });
        return { list: list, restore: function (text) { return String(text).replace(/^([^\/:\n]+\.java)(?=:\d)/gm, function (m, n) { return at[n] && at[n].length === 1 ? at[n][0] : m; }); } };
    }

    function runTeaVM(opts, javaSrc, fileName) {
        var over = false, timer = null, runMs = 0, startAt = 0, sab = null;
        var src = javaSrc || {}, dir = src.dir || '', entry = javaEntry(opts.source, fileName);
        var own = (dir ? dir + '/' : '') + fileName;
        var handle = { inputs: [], stop: function () { finish('Đã dừng bởi người dùng.', !!tea); reload(); } };
        function reload() { if (sab && !tea) loadTea(); }   // worker vừa bị huỷ → nạp + làm nóng lại ngay cho lần chạy sau
        function finish(err, kill) {
            if (over) return; over = true; clearTimeout(timer);
            if (startAt) runMs += Date.now() - startAt;
            if (kill && tea) { tea.w.terminate(); tea = null; }
            opts.durationMs = runMs; opts.done({ ok: !err, error: err, durationMs: runMs });
        }
        function fail(msg) { opts.log(msg + '\n', 'err'); finish(msg, true); }
        function pause() { clearTimeout(timer); if (startAt) runMs += Date.now() - startAt; startAt = 0; }
        function resume() { startAt = Date.now(); clearTimeout(timer); timer = setTimeout(function () { opts.log(timeoutText(), 'err'); finish('Quá thời gian chạy.', true); reload(); }, Math.max(0, limit() - runMs)); }
        function send(line) {
            var flag = new Int32Array(sab, 0, 2), n = -1;
            if (line !== null) { var b = new TextEncoder().encode(line + '\n').slice(0, INPUT_MAX); new Uint8Array(sab, 8).set(b); n = b.length; }
            Atomics.store(flag, 1, n); Atomics.store(flag, 0, 1); Atomics.notify(flag, 0);
        }
        function start() {
            var files = (src.files || []).filter(function (f) { return f.path !== own && !/(^|\/)\.\.(\/|$)/.test(f.path); });
            // chỉ dịch file đang chạy + file nó dùng tới (file lỗi ở bài khác không chặn bài này)
            if (files.length && root.JavaLink && root.JavaLink.deps) {
                var need = root.JavaLink.deps(opts.source, { dir: dir, file: fileName, files: files });
                files = files.filter(function (f) { return need.indexOf(f.path) >= 0; });
            }
            files.push({ path: (dir && src.files ? dir + '/' : '') + entry.file, content: opts.source });
            var flat = flatFiles(teaFiles(files));
            sab = new SharedArrayBuffer(8 + INPUT_MAX);
            tea.w.onmessage = function (ev) {
                var d = ev.data; if (over) return;
                if (d.type === 'out') opts.log(d.text, d.err ? 'err' : undefined);
                else if (d.type === 'start') resume();
                else if (d.type === 'need') {
                    pause();
                    opts.needInput({ prompt: '' }, function (line) {
                        if (over) return;
                        if (line === null || line === undefined) { opts.log('^D (EOF)\n', 'in'); line = null; }
                        else { line = String(line); handle.inputs.push(line); opts.log(line + '\n', 'in'); }
                        resume(); send(line);
                    });
                } else if (d.type === 'result') {
                    if (d.stderr) opts.log(flat.restore(d.stderr) + '\n', 'err');
                    finish(d.ok ? null : (d.runMs === undefined ? 'Lỗi biên dịch.' : 'Chương trình kết thúc do lỗi.'));
                }
            };
            clearTimeout(timer); timer = setTimeout(function () { fail('Biên dịch quá 2 phút.'); }, 120000);
            tea.w.postMessage({ cmd: 'run', source: opts.source, mainClass: entry.main, files: flat.list, sab: sab });
        }
        Promise.resolve().then(function () {
            if (over) return;
            if (!root.crossOriginIsolated) { opts.log('TeaVM cần cô lập trang: hãy lưu code rồi tải lại trang (F5).\n', 'err'); return finish('Trang chưa được cô lập.'); }
            opts.status && opts.status('Đang nạp trình biên dịch TeaVM...');
            clearTimeout(timer); timer = setTimeout(function () { fail('Tải trình biên dịch quá 5 phút.'); }, LOAD_LIMIT_MS);
            return loadTea().ready.then(function () { if (!over) start(); });
        }).catch(function (e) { fail('Không chạy được TeaVM: ' + e.message); });
        return handle;
    }

    // ---------- JDK 25 / JDK 27 (OpenJDK thật, tự host, public/vendor/jvm/mnha-worker.js) ----------
    var WASM = { jdk25: '/vendor/jdk25/openjdk25.wasm', jdk27: '/vendor/jdk27/java.wasm' };
    var jvm = null, jvmName = '';   // một JVM thường trú cho cả tab; đổi trình dịch thì bỏ JVM cũ để trả RAM
    function dropJvm() { if (jvm) { jvm.terminate(); jvm = null; } }
    function loadJvm(name) {
        if (jvm && jvmName === name) return jvm;
        dropJvm(); jvmName = name;
        jvm = new Worker('/vendor/jvm/mnha-worker.js?jdk=' + name.slice(3));
        jvm.onerror = function () { this.terminate(); if (jvm === this) jvm = null; };
        jvm.postMessage({ type: 'load' });
        return jvm;
    }

    function runJdk(name, opts, javaSrc, fileName) {
        var over = false, timer = null, runMs = 0, startAt = 0, w = null, clean = false, sent = false;
        var label = NAMES[name], src = javaSrc || {}, dir = src.dir || '', entry = javaEntry(opts.source, fileName);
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
            function restart() { if (old === jvm) { dropJvm(); loadJvm(name); } }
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
            return fetch(WASM[name], { method: 'HEAD' }).then(function (r) {
                if (over) return;
                if (!r.ok) return fail('Máy chủ thiếu file của ' + label + ' (' + WASM[name] + ').');
                w = loadJvm(name); sent = true;
                w.onerror = function (e) { fail('Không chạy được ' + label + ': ' + (e.message || 'trình duyệt dừng worker (có thể hết bộ nhớ)')); };
                w.onmessage = function (ev) {
                    var d = ev.data; if (over) return;
                    if (d.type === 'status') opts.status && opts.status(d.text);
                    else if (d.type === 'start') resume();
                    else if (d.type === 'out') opts.log(d.text);
                    else if (d.type === 'err') opts.log(d.text, 'err');
                    else if (d.type === 'need') ask();
                    else if (d.type === 'done') { clean = true; if (d.broken && w === jvm) { dropJvm(); loadJvm(name); } finish(d.error); }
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
        var order = ['js', 'jdk25', 'teavm', 'jdk27'];
        // cookie để máy chủ gửi COOP/COEP cho trang (TeaVM dùng SharedArrayBuffer)
        var paint = function () {
            setTimeout(preload, 0);
            var v = engine(), iso = v !== 'js';   // các trình dịch thật cần SharedArrayBuffer
            doc.cookie = 'mnha_teavm=' + (iso ? '1; Max-Age=31536000' : '; Max-Age=0') + '; Path=/code; SameSite=Lax';
            btn.textContent = 'Trình dịch: ' + NAMES[v] + (iso && !root.crossOriginIsolated ? ' (tải lại trang)' : '');
            if (jvm && jvmName !== v) dropJvm();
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
        else if (engine() === 'teavm') loadTea();
        else if (WASM[engine()]) loadJvm(engine());
    }
    if (root.document) { bindButton(root.document); preload(); }

    root.LatestCompilers = { engine: engine, pyEngine: pyEngine, python: runPyodide, java: function (o, s, f) { var e = engine(); return e === 'teavm' ? runTeaVM(o, s, f) : runJdk(e === 'jdk27' ? e : 'jdk25', o, s, f); }, javaEntry: javaEntry };
    if (typeof module !== 'undefined') module.exports = root.LatestCompilers;
})(typeof window !== 'undefined' ? window : globalThis);
