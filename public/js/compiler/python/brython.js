/* Python -> JavaScript bằng Brython 3.15.1 (public/vendor/brython): đủ cú pháp Python 3 + thư viện chuẩn.
 * Chạy trong Web Worker nằm trong iframe sandbox (không đụng được cookie/trang web). Dùng chung cho trình soạn
 * thảo code (PyBrython.run) và Cisco MCU/SBC (PyBrython.PY + public/js/cisco/iotPy.js).
 * Chỉ tải phần cần dùng: lõi Brython + đúng các module được import (public/vendor/brython/lib).
 * asyncio vẫn chạy bằng compiler riêng (compiler.js/runtime.js) vì Brython không có vòng lặp asyncio thật. */
(function (root) {
    'use strict';
    // Môi trường Python: stdout, input, hệ thống tệp ảo, sleep. `_w` = global của Worker.
    var PY = String.raw`
import sys, builtins, io, time, itertools
from browser import self as _w

class _Out(io.TextIOBase):
    def write(self, s):
        _w.pyOut(str(s))
        return len(s)
    def flush(self):
        _w.pyFlush()
    def writable(self):
        return True

sys.stdout = sys.stderr = sys.__stdout__ = sys.__stderr__ = _Out()

class _NeedInput(BaseException):
    pass

def _line():
    v = _w.pyRead()
    if v is None or v is False:
        return None
    return str(v)

def _input(prompt=''):
    _w.pyOut(str(prompt))
    v = _line()
    if v is None:
        if _w.pyNeed(str(prompt)):
            raise _NeedInput()
        raise EOFError('EOF when reading a line')
    _w.pyOut(v + '\n')
    return v

builtins.input = _input

class _In:
    encoding = 'utf-8'
    def readline(self, *a):
        v = _line()
        if v is None:
            if _w.pyNeed(''):
                raise _NeedInput()
            return ''
        _w.pyOut(v + '\n')
        return v + '\n'
    def __iter__(self):
        while True:
            s = self.readline()
            if not s:
                break
            yield s
    def read(self, *a):
        return ''.join(list(self))
    def readlines(self):
        return list(self)
    def isatty(self):
        return False

sys.stdin = sys.__stdin__ = _In()

def _sleep(seconds):
    if seconds < 0:
        raise ValueError('sleep length must be non-negative')
    _w.pySleep(seconds * 1000)

time.sleep = _sleep

if not hasattr(itertools, 'pairwise'):
    def _pairwise(iterable):
        a, b = itertools.tee(iterable)
        next(b, None)
        return zip(a, b)
    itertools.pairwise = _pairwise

# ----- Tệp ảo (chỉ tồn tại trong một lần chạy) -----
_files = {}
_dirs = set()
_writers = {}

def _norm(p):
    p = str(p).replace('\\', '/')
    parts = []
    for x in p.split('/'):
        if x == '..':
            if parts:
                parts.pop()
        elif x and x != '.':
            parts.append(x)
    return '/'.join(parts)

def _missing(p):
    return FileNotFoundError(2, 'No such file or directory', str(p))

class _File:
    def __init__(self, name, mode, encoding, newline):
        self.name, self.mode = str(name), mode
        self.encoding = encoding or 'utf-8'
        self.closed = False
        self._key = _norm(name)
        self._bin = 'b' in mode
        self._w = any(c in mode for c in 'wax+')
        for f in _writers.get(self._key, ()):
            if not f.closed:
                f.flush()      # file ghi chưa close vẫn đọc lại được (như CPython)
        if 'r' in mode and self._key not in _files:
            raise _missing(name)
        if 'x' in mode and self._key in _files:
            raise FileExistsError(17, 'File exists', self.name)
        old = b'' if 'w' in mode or 'x' in mode else _files.get(self._key, b'')
        if self._bin:
            self._b = io.BytesIO(old)
        else:
            text = old.decode(self.encoding)
            if newline is None:
                text = text.replace('\r\n', '\n')
            self._b = io.StringIO(text)
        if 'a' in mode:
            self._b.seek(0, 2)
        if self._w:
            _writers.setdefault(self._key, []).append(self)
            self.flush()
    def _check(self):
        if self.closed:
            raise ValueError('I/O operation on closed file.')
    def read(self, *a):
        self._check()
        return self._b.read(*a)
    def readline(self, *a):
        self._check()
        return self._b.readline(*a)
    def readlines(self, *a):
        return list(self)
    def __iter__(self):
        while True:
            s = self.readline()
            if not s:
                break
            yield s
    def __next__(self):
        s = self.readline()
        if not s:
            raise StopIteration
        return s
    def write(self, data):
        self._check()
        if not self._w:
            raise io.UnsupportedOperation('not writable')
        if self._bin and isinstance(data, str):
            raise TypeError("a bytes-like object is required, not 'str'")
        if not self._bin and not isinstance(data, str):
            raise TypeError('write() argument must be str, not ' + type(data).__name__)
        return self._b.write(data)
    def writelines(self, lines):
        for s in lines:
            self.write(s)
    def seek(self, *a):
        return self._b.seek(*a)
    def tell(self):
        return self._b.tell()
    def truncate(self, *a):
        return self._b.truncate(*a)
    def flush(self):
        if self._w:
            v = self._b.getvalue()
            _files[self._key] = bytes(v) if self._bin else v.encode(self.encoding)
    def close(self):
        if not self.closed:
            self.flush()
            self.closed = True
    def readable(self):
        return 'r' in self.mode or '+' in self.mode
    def writable(self):
        return self._w
    def seekable(self):
        return True
    def __enter__(self):
        self._check()
        return self
    def __exit__(self, *a):
        self.close()
        return False

def _open(file, mode='r', buffering=-1, encoding=None, errors=None, newline=None, closefd=True, opener=None):
    return _File(file, mode, encoding, newline)

def _isdir(p):
    k = _norm(p)
    return k == '' or k in _dirs or any(f.startswith(k + '/') for f in _files)

def _exists(p):
    return _norm(p) in _files or _isdir(p)

def _remove(p):
    if _norm(p) not in _files:
        raise _missing(p)
    del _files[_norm(p)]

def _rename(a, b):
    if _norm(a) not in _files:
        raise _missing(a)
    _files[_norm(b)] = _files.pop(_norm(a))

def _listdir(p='.'):
    k = _norm(p)
    pre = k + '/' if k else ''
    return sorted({f[len(pre):].split('/')[0] for f in list(_files) + list(_dirs) if f.startswith(pre) and f != k})

def _mkdir(p, mode=511):
    if _exists(p):
        raise FileExistsError(17, 'File exists', str(p))
    _dirs.add(_norm(p))

def _makedirs(p, mode=511, exist_ok=False):
    if _exists(p) and not exist_ok:
        raise FileExistsError(17, 'File exists', str(p))
    parts = _norm(p).split('/')
    for i in range(len(parts)):
        _dirs.add('/'.join(parts[:i + 1]))

def _setup(source):
    # không tải module qua mạng (Worker sandbox không có quyền): chỉ dùng thư viện chuẩn đóng kèm
    sys.meta_path[:] = [f for f in sys.meta_path if getattr(f, '__name__', '') != 'PathFinder']
    builtins.open = io.open = _open
    if 'csv' in source:
        import csv
        csv.DictWriter._dict_to_list = lambda self, d, _f=csv.DictWriter._dict_to_list: list(_f(self, d))
    if 'os' in source or 'shutil' in source:
        import os, os.path
        os.remove = os.unlink = _remove
        os.rename = os.replace = _rename
        os.listdir, os.mkdir, os.makedirs = _listdir, _mkdir, _makedirs
        os.getcwd = lambda: '/'
        os.path.exists, os.path.isdir = _exists, _isdir
        os.path.isfile = lambda p: _norm(p) in _files
        os.path.getsize = lambda p: len(_files[_norm(p)])
    if 'pathlib' in source:
        import pathlib
        P = pathlib.Path
        def rd(self, encoding=None, errors=None):
            with _open(str(self), 'r', encoding=encoding) as f:
                return f.read()
        def wr(self, data, encoding=None, errors=None, newline=None):
            with _open(str(self), 'w', encoding=encoding) as f:
                return f.write(data)
        def rb(self):
            with _open(str(self), 'rb') as f:
                return f.read()
        def wb(self, data):
            with _open(str(self), 'wb') as f:
                return f.write(data)
        P.read_text, P.write_text, P.read_bytes, P.write_bytes = rd, wr, rb, wb
        P.exists = lambda self: _exists(str(self))
        P.is_file = lambda self: _norm(str(self)) in _files
        P.is_dir = lambda self: _isdir(str(self))
        P.unlink = lambda self, missing_ok=False: None if missing_ok and not _exists(str(self)) else _remove(str(self))
        P.open = lambda self, mode='r', buffering=-1, encoding=None, errors=None, newline=None: _open(str(self), mode, encoding=encoding, newline=newline)

_NOLIB = ('numpy', 'pandas', 'matplotlib', 'scipy', 'sklearn', 'requests', 'tensorflow', 'torch', 'pygame', 'tkinter', 'turtle', 'sqlite3', 'PIL', 'cv2')

def _report(e, lines=None):
    import traceback
    name = getattr(e, 'name', None)
    if isinstance(e, ImportError) and name and name.split('.')[0] in _NOLIB:
        _w.pyOut("ModuleNotFoundError: thư viện '" + name + "' chưa chạy được trong trình duyệt.\n")
        return
    text = ''.join(traceback.format_exception(type(e), e, e.__traceback__))
    # bỏ các dòng của chính trình chạy
    out, skip = [], False
    for ln in text.split('\n'):
        if ln.startswith('  File '):
            skip = 'main.py' not in ln
        elif not ln.startswith('    '):
            skip = False
        if not skip:
            if lines and 'main.py' in ln and ', line ' in ln:
                head, tail = ln.split(', line ', 1)
                num = tail.split(',')[0]
                if num.isdigit():
                    ln = head + ', line ' + str(lines.get(int(num), int(num))) + tail[len(num):]
            out.append(ln.replace(', in __main__', ', in <module>'))
    _w.pyOut('\n'.join(out).rstrip() + '\n')
`;
    // Chạy một chương trình thường (trình soạn thảo). Phần này chạy sẵn khi Worker còn rảnh; bấm Chạy chỉ gọi _main().
    var MAIN = String.raw`
import random

def _warm(names):
    for n in str(names).split():
        try:
            __import__(n)
        except BaseException:
            pass

def _main():
    src = str(_w.pyCode)
    _setup(src)
    random.seed(int(_w.pySeed))
    try:
        exec(compile(src, 'main.py', 'exec'), {'__name__': '__main__', '__file__': 'main.py'})
    except _NeedInput:
        pass
    except SystemExit as e:
        c = e.args[0] if e.args else None
        if c is not None and not isinstance(c, int):
            _w.pyOut(str(c) + '\n')
            _w.pyExit(1)
        else:
            _w.pyExit(c or 0)
    except BaseException as e:
        _report(e)
        _w.pyError(type(e).__name__ + ': ' + str(e))
    sys.stdout.flush()

_w._mnha_main = _main
_w._mnha_warm = _warm
`;
    // Toàn bộ thân Worker (được chuyển thành chuỗi: không dùng biến bên ngoài)
    function workerMain(py, main) {
        var buf = '', last = 0, total = 0, inputs = [], need = null, err = '', interactive = false, eof = false, miss = {}, missed = false;
        var flush = function () { if (buf) { postMessage({ type: 'log', text: buf }); buf = ''; } last = Date.now(); };
        self.pyFlush = flush;
        self.pyOut = function (s) {
            if (need !== null || missed || total > 1500000) return;
            s = String(s); total += s.length; buf += s;
            if (total > 1500000) buf += '\n... (kết quả quá dài, đã cắt bớt)\n';
            if (buf.length > 8192 || Date.now() - last > 60) flush();
        };
        self.pyRead = function () { return inputs.length ? inputs.shift() : false; };
        self.pyNeed = function (q) { if (!interactive || eof) return false; need = String(q); return true; };
        self.pySleep = function (ms) { flush(); var end = Date.now() + Number(ms); while (Date.now() < end) { /* chờ */ } };
        self.pyExit = function (c) { c = Number(c); if (c) err = 'Exit code ' + c; };
        self.pyError = function (m) { err = String(m); };
        // Thư viện chuẩn nạp từng module: tên chưa nạp được "gài bẫy"; đụng tới thì báo trang tải thêm rồi chạy lại
        function install(mods) {
            var B = self.__BRYTHON__;
            Object.keys(mods || {}).forEach(function (n) {
                var e = JSON.parse(mods[n]); e.timestamp = B.VFS_TS;
                Object.defineProperty(B.VFS, n, { value: e, writable: true, enumerable: true, configurable: true });
            });
        }
        function boot(m) {
            importScripts(m.url);
            var B = self.__BRYTHON__, core = JSON.parse(m.core);
            B.VFS_TS = core.$timestamp; B.use_VFS = true; B.update_VFS(core);
            m.names.split(' ').forEach(function (n) {
                if (!Object.prototype.hasOwnProperty.call(B.VFS, n)) Object.defineProperty(B.VFS, n, { get: function () { miss[n] = 1; missed = true; }, enumerable: false, configurable: true });
            });
            B.runPythonSource(py + main, '__main__');
        }
        var broken = '';
        onmessage = function (e) {
            var m = e.data;
            try {
                if (m.type === 'load') return boot(m);
                if (broken) throw new Error(broken);
                install(m.mods);
                if (m.type === 'warm') { self._mnha_warm(m.names); miss = {}; missed = false; return; }
                inputs = m.inputs.slice(); interactive = m.interactive; eof = m.eof; self.pyCode = m.code; self.pySeed = m.seed;
                postMessage({ type: 'start' });
                self._mnha_main();
            } catch (x) {
                var text = (x && x.args && x.args.length ? String(x.args[0]) : (x && x.message) || String(x));
                if (m.type === 'load') { broken = text; return; }
                if (m.type === 'warm') { miss = {}; missed = false; return; }
                self.pyOut(text + '\n'); err = err || text;
            }
            flush();
            var names = Object.keys(miss);
            postMessage(names.length ? { type: 'mods', names: names } : need !== null ? { type: 'need', text: need } : { type: 'done', error: err });
        };
    }
    // Trong iframe sandbox: giữ sẵn một Worker đã nạp Brython để lần chạy sau khởi động ngay
    function hostMain(src) {
        var url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), spare = null, cur = null, load = null, warm = null;
        function make() { var w = new Worker(url); w.postMessage(load); if (warm) w.postMessage(warm); return w; }
        onmessage = function (e) {
            var m = e.data;
            if (m.type === 'assets') { load = { type: 'load', url: URL.createObjectURL(new Blob([m.brython], { type: 'text/javascript' })), core: m.core, names: m.names }; return; }
            if (m.type === 'warm') { warm = m; if (spare) spare.postMessage(m); else spare = make(); return; }
            if (cur) { cur.terminate(); cur = null; }
            if (m.type === 'stop') { if (!spare && load) spare = make(); return; }
            cur = spare || make(); spare = null;
            var w = cur, token = m.token;
            w.onmessage = function (ev) { var d = ev.data; d.token = token; parent.postMessage(d, '*'); if (d.type === 'done' || d.type === 'need' || d.type === 'mods') { w.terminate(); if (cur === w) cur = null; if (!spare) spare = make(); } };
            w.onerror = function (ev) { parent.postMessage({ token: token, type: 'done', error: 'Không chạy được trình Python: ' + ev.message }, '*'); };
            w.postMessage(m);
        };
    }

    // ---------- tải theo nhu cầu (public/vendor/brython/lib do scripts/split-brython.py tạo) ----------
    // Trang (không phải iframe) tải file: được cache HTTP bình thường; iframe sandbox tải trực tiếp sẽ bị CORP chặn và không giữ cache.
    var indexP = null, assetsP = null, texts = {};
    var base = function () { return new URL('/vendor/brython/', location.href).href; };
    function get(path) {
        return texts[path] || (texts[path] = fetch(base() + path).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + path);
            return r.text();
        }).catch(function (e) { delete texts[path]; throw e; }));
    }
    function index() {
        return indexP || (indexP = fetch(base() + 'lib/index.json', { cache: 'no-cache' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status + ' lib/index.json');
            return r.json();
        }).catch(function (e) { indexP = null; throw e; }));
    }
    function assets() {
        return assetsP || (assetsP = index().then(function (ix) {
            return Promise.all([get('brython.min.js?v=' + ix.ts), get('lib/' + ix.ts + '/core.json')]).then(function (a) {
                var core = {}; ix.core.forEach(function (n) { core[n] = 1; });
                return { ix: ix, core: core, brython: a[0], coreText: a[1], names: Object.keys(ix.deps).join(' ') };
            });
        }).catch(function (e) { assetsP = null; throw e; }));
    }
    // Tên module mà mã nguồn import (kể cả dạng nhiều dòng, __import__); sót thì "bẫy" trong Worker sẽ báo.
    function imports(source) {
        var out = [], m, src = String(source).replace(/\\\r?\n/g, ' ');
        var re = /(?:^|[;:])[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import[ \t]*(\([^)]*\)|[^\n;#]*)|import[ \t]+([^\n;#]+))|(?:__import__|import_module)\(\s*['"]([\w.]+)['"]/gm;
        while ((m = re.exec(src))) {
            if (m[4]) out.push(m[4]);
            else if (m[1]) { out.push(m[1]); m[2].replace(/#[^\n]*/g, '').replace(/[()]/g, '').split(',').forEach(function (x) { var n = x.trim().split(/\s+/)[0]; if (n) out.push(m[1] + '.' + n); }); }
            else m[3].split(',').forEach(function (x) { var n = x.trim().split(/\s+/)[0]; if (n) out.push(n); });
        }
        if (/\bos\b|\bshutil\b/.test(src)) out.push('os', 'os.path');       // _setup() vá thêm các module này
        if (/pathlib/.test(src)) out.push('pathlib');
        if (/\bcsv\b/.test(src)) out.push('csv');
        return out;
    }
    // Module cần tải thêm = module được import + mọi thứ nó kéo theo (đo sẵn trong index.json), trừ phần lõi
    function closure(a, names) {
        var need = {}, has = function (n) { return Object.prototype.hasOwnProperty.call(a.ix.deps, n); };
        function add(n) { if (has(n) && !a.core[n]) need[n] = 1; }
        names.forEach(function (name) {
            var parts = String(name).split('.');
            for (var i = 1; i <= parts.length; i++) { var n = parts.slice(0, i).join('.'); add(n); if (has(n)) a.ix.deps[n].forEach(add); }
        });
        return Object.keys(need);
    }
    function load(a, list) {
        return Promise.all(list.map(function (n) { return get('lib/' + a.ix.ts + '/' + n + '.json'); })).then(function (t) {
            var o = {}; list.forEach(function (n, i) { o[n] = t[i]; }); return o;
        });
    }
    var frame = null, ready = null;
    function host() {
        if (ready) return ready;
        ready = assets().then(function (a) {
            frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.style.display = 'none';
            var src = JSON.stringify('(' + workerMain + ')(' + JSON.stringify(PY) + ',' + JSON.stringify(MAIN) + ')').replace(/</g, '\\u003c');
            frame.srcdoc = '<script>(' + hostMain + ')(' + src + ')<\/script>';
            return new Promise(function (r) {
                frame.onload = function () { frame.contentWindow.postMessage({ type: 'assets', brython: a.brython, core: a.coreText, names: a.names }, '*'); r(frame.contentWindow); };
                document.body.appendChild(frame);
            });
        });
        ready.catch(function () { ready = null; });
        return ready;
    }
    // Khởi động sẵn một Worker (đã nạp lõi + các thư viện mà code đang dùng) để bấm Chạy là chạy luôn
    var NO_WARM = /^(this|antigravity|__hello__|__phello__|turtle|tkinter)\b/;
    function preload(source) {
        return host().then(function (w) {
            return assets().then(function (a) {
                var names = imports(source || '').filter(function (n) { return !NO_WARM.test(n) && a.ix.deps[n]; });
                return load(a, closure(a, names)).then(function (mods) { w.postMessage({ type: 'warm', names: names.join(' '), mods: mods }, '*'); });
            });
        });
    }
    function dispose() { if (frame) frame.remove(); frame = null; ready = null; }
    // Cùng giao thức với SourceJs: input() thiếu dữ liệu → hỏi người dùng rồi chạy lại từ đầu, chỉ in phần mới.
    function run(opts, log, done, limitMs) {
        var inputs = [], eof = false, shown = 0, total = 0, over = false, timer = null, recv = null, startAt = 0, seed = Math.floor(Math.random() * 1e9);
        var interactive = typeof opts.needInput === 'function', extra = imports(opts.source);
        var handle = { inputs: inputs, stop: function () { if (over) return; if (startAt && recv) total += Date.now() - startAt; kill(); finish('Đã dừng bởi người dùng.'); } };
        function off() { clearTimeout(timer); if (recv) window.removeEventListener('message', recv); recv = null; }
        function kill() { off(); if (ready) ready.then(function (w) { w.postMessage({ type: 'stop' }, '*'); }); }
        function finish(err) {
            if (over) return; over = true; off(); opts.durationMs = total; done(!err, err);
            if (frame) setTimeout(function () { preload(opts.source).catch(function () { }); }, 0);
        }
        function fail(e) { var m = 'Không tải được trình Python: ' + e.message; log(m + '\n', 'err'); finish(m); }
        function iteration() {
            var token = 'py-' + Date.now() + '-' + Math.random().toString(36).slice(2), emitted = 0;
            startAt = 0;
            var mods = assets().then(function (a) { return load(a, closure(a, extra)); });
            Promise.all([host(), mods]).then(function (r) {
                var w = r[0];
                if (over) return;
                recv = function (ev) {
                    var d = ev.data; if (ev.source !== frame.contentWindow || !d || d.token !== token || over) return;
                    if (d.type === 'start') {
                        startAt = Date.now();
                        timer = setTimeout(function () { total += Date.now() - startAt; kill(); log('TimeoutError: chương trình chạy quá ' + (limitMs || 60000) / 1000 + ' giây (vòng lặp vô hạn?)\n', 'err'); finish('Quá thời gian chạy.'); }, limitMs || 60000);
                    } else if (d.type === 'log') {
                        var t = d.text, n = t.length;
                        if (emitted + n > shown) { log(emitted >= shown ? t : t.slice(shown - emitted)); shown = emitted + n; }
                        emitted += n;
                    } else if (d.type === 'mods') {
                        // thiếu module (import động / import trong hàm) → tải thêm rồi chạy lại
                        off();
                        var fresh = d.names.filter(function (x) { return extra.indexOf(x) < 0; });
                        if (!fresh.length) return finish('Không nạp được module: ' + d.names.join(', '));
                        extra = extra.concat(fresh); iteration();
                    } else if (d.type === 'need') {
                        off(); total += Date.now() - startAt;
                        opts.needInput({ prompt: d.text }, function (line) {
                            if (over || recv) return;
                            if (line === null || line === undefined) { eof = true; log('^D (EOF)\n', 'in'); } else inputs.push(String(line));
                            iteration();
                        });
                    } else if (d.type === 'done') { if (startAt) total += Date.now() - startAt; finish(d.error); }
                };
                window.addEventListener('message', recv);
                w.postMessage({ type: 'run', token: token, mods: r[1], code: opts.source, inputs: inputs, interactive: interactive, eof: eof, seed: seed }, '*');
            }).catch(fail);
        }
        iteration();
        return handle;
    }
    // asyncio -> compiler riêng; mọi chương trình khác -> Brython
    function handles(source) { return !/^[ \t]*(import|from)[ \t]+([\w.]+[ \t]*,[ \t]*)*asyncio\b/m.test(source); }
    // Giữ bộ Python trong máy (public/sw.js): mở lại trang không tải lại
    if (root.navigator && root.navigator.serviceWorker) {
        root.navigator.serviceWorker.register('/sw.js').catch(function () { });
        if (root.navigator.storage && root.navigator.storage.persist) root.navigator.storage.persist().catch(function () { });
    }
    root.PyBrython = { PY: PY, MAIN: MAIN, run: run, handles: handles, preload: preload, assets: assets, imports: imports, closure: closure, load: load, dispose: dispose };
})(typeof window !== 'undefined' ? window : globalThis);
