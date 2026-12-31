/* Python cho MCU/SBC: Brython 3.15.1 (public/vendor/brython) chạy trong cùng Worker sandbox với JavaScript.
 * Hàm có sleep/delay/while được tự chuyển thành async để vẫn nhận được sự kiện (dây IoT, mạng, USB) trong lúc chờ.
 * Thư viện gpio/time/tcp/... của Python gọi lại đúng API JavaScript trong iot.js. */
(function (root) {
    'use strict';
    // Chạy bên trong Worker (được chuyển thành chuỗi: không dùng biến bên ngoài)
    function pyRun(msg, log) {
        // trang gửi sẵn mã (sandbox không tự tải được): lõi Brython + đúng các module cần; msg.py.stdlib = nạp đủ
        var py = msg.py, url = function (s) { return URL.createObjectURL(new Blob([s], { type: 'text/javascript' })); };
        importScripts(url(py.brython));
        var B = self.__BRYTHON__;
        if (py.stdlib) importScripts(url(py.stdlib));
        else {
            var vfs = JSON.parse(py.core), ts = vfs.$timestamp, asked = false;
            Object.keys(py.mods).forEach(function (n) { vfs[n] = JSON.parse(py.mods[n]); });
            B.use_VFS = true; B.update_VFS(vfs);
            py.names.split(' ').forEach(function (n) {
                if (!Object.prototype.hasOwnProperty.call(B.VFS, n)) Object.defineProperty(B.VFS, n, { get: function () { B.VFS_TS = ts; if (!asked) { asked = true; postMessage({ t: 'needfull' }); } }, enumerable: false, configurable: true });
            });
        }
        var queue = [], handles = {}, hid = 0;
        var push = function (h, ev) { return function () { queue.push([h, ev, Array.prototype.map.call(arguments, function (a) { return a && typeof a.connect === 'function' ? ['__sock__', wrap(a)] : a; })]); }; };
        var EVENTS = { TCPClient: ['onReceive', 'onConnectionChange'], TCPServer: ['onNewClient'], UDPSocket: ['onReceive'], HTTPClient: ['onDone'], EmailClient: ['onSend', 'onReceive'], IoEClient: ['onStateSet', 'onInputReceive'] };
        function wrap(o, kind) { var h = ++hid; handles[h] = o; (EVENTS[kind || 'TCPClient'] || []).forEach(function (ev) { o[ev] = push(h, ev); }); return h; }
        var named = {}, target = function (t) { if (typeof t === 'number') return handles[t]; return t ? self[t] : self; };
        self.ptMake = function (kind) { kind = String(kind); return wrap(new self[kind](), kind); };
        self.ptNamed = function (name) { name = String(name); if (!named[name]) named[name] = wrap(self[name], name); return named[name]; };
        self.ptInvoke = function (t, method, args) {       // tham số và kết quả đi qua JSON để không lệch kiểu Python/JS
            var o = target(JSON.parse(String(t))), r = o[String(method)].apply(o, JSON.parse(String(args)));
            return JSON.stringify(r === undefined ? null : r);
        };
        self.ptRoute = function (path) { var p = String(path); self.HTTPServer.route(p, function (url, res) { queue.push([0, 'route:' + p, [url, ['__res__', wrap(res, 'res')]]]); }); };
        self.ptIrq = function (slot) { var s = JSON.parse(String(slot)); self.attachInterrupt(s, function () { queue.push([0, 'irq:' + s, []]); }); };
        self.ptUnirq = function (slot) { self.detachInterrupt(JSON.parse(String(slot))); };
        self.ptNext = function () { return queue.length ? JSON.stringify(queue.shift()) : ''; };
        var total = 0;
        self.pyOut = function (s) { if (total < 200000) { s = String(s); total += s.length; log(s); } };
        self.pyFlush = function () {};
        self.pyRead = function () { return false; };
        self.pyNeed = function () { return false; };
        self.pySleep = function () {};
        self.pyExit = self.pyError = function () {};
        self.pyCode = msg.code;
        self.__BRYTHON__.runPythonSource(msg.lib, '__main__');
    }

    // Chuyển hàm có chờ thành async (giữ nguyên số dòng) rồi chạy
    var RUNNER = `
import ast, sys, types
from browser import aio

_WAITERS = {'sleep', 'delay', 'sleep_ms', 'sleep_us', 'delayMicroseconds', '_idle'}

_LINES = {}

async def __aw(x):
    if type(x).__name__ == 'coroutine':
        return await x
    return x

def _own(node):
    todo = list(ast.iter_child_nodes(node))
    while todo:
        n = todo.pop()
        yield n
        if not isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)):
            todo.extend(ast.iter_child_nodes(n))

def _called(n):
    f = n.func
    return f.id if isinstance(f, ast.Name) else f.attr if isinstance(f, ast.Attribute) else None

def _plain(fn):
    if fn.name.startswith('__') and fn.name.endswith('__'):
        return True
    if fn.decorator_list:
        return True
    return any(isinstance(n, (ast.Yield, ast.YieldFrom)) for n in _own(fn))

def _find(tree):
    names = set(_WAITERS)
    funcs = [n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and not _plain(n)]
    changed = True
    while changed:
        changed = False
        for f in funcs:
            if f.name not in names and any(isinstance(n, ast.While) or isinstance(n, ast.Call) and _called(n) in names for n in _own(f)):
                names.add(f.name)
                changed = True
    return names

def _offset(line, col):
    # cột của Brython tính theo đơn vị UTF-16
    return len(line.encode('utf-16-le')[:col * 2].decode('utf-16-le'))

def _build(source):
    # Sửa trực tiếp trên mã người dùng (không sinh lại mã) nên chuỗi, ghi chú và số dòng giữ nguyên
    source = source.replace('\\r\\n', '\\n')
    tree = ast.parse(source, 'main.py')
    names = _find(tree)
    lines = source.split('\\n')
    edits, keep, stars, glob = [], set(), [], []

    def add(line, col, text):
        edits.append((line - 1, _offset(lines[line - 1], col), text))

    def walk(node, ok):
        if isinstance(node, ast.Global):
            glob.extend(node.names)
        if isinstance(node, (ast.Constant, ast.JoinedStr)) and node.end_lineno > node.lineno:
            keep.update(range(node.lineno, node.end_lineno))
        if isinstance(node, ast.FunctionDef):
            ok = node.name in names and not _plain(node)
            if ok:
                add(node.lineno, node.col_offset, 'async ')
        elif isinstance(node, ast.AsyncFunctionDef):
            ok = True
        elif isinstance(node, (ast.Lambda, ast.GeneratorExp, ast.ClassDef)):
            ok = False
        if ok and isinstance(node, ast.While):
            add(node.test.lineno, node.test.col_offset, '(await __tick()) and (')
            add(node.test.end_lineno, node.test.end_col_offset, ')')
        if ok and isinstance(node, ast.Call) and _called(node) in names:
            add(node.lineno, node.col_offset, '(await __aw(')
            add(node.end_lineno, node.end_col_offset, '))')
        for child in ast.iter_child_nodes(node):
            walk(child, ok)

    for n in tree.body:
        walk(n, True)
        if isinstance(n, ast.ClassDef):
            glob.append(n.name)
    # sửa từ cuối lên; cùng một chỗ thì dấu đóng phải đứng trước dấu mở
    for row, col, text in sorted(edits, key=lambda e: (e[0], e[1], e[2].startswith(')') is False), reverse=True):
        lines[row] = lines[row][:col] + text + lines[row][col:]
    for n in tree.body:
        if isinstance(n, ast.ImportFrom) and (n.module == '__future__' or n.names[0].name == '*'):
            stars.append('from ' + '.' * n.level + (n.module or '') + ' import ' + ', '.join(a.name for a in n.names))
            for i in range(n.lineno - 1, n.end_lineno):
                lines[i] = ''
            lines[n.lineno - 1] = 'pass'
    pad = '\\t' if any(x.startswith('\\t') for x in lines) else '    '
    head = stars + ['async def __main__():']
    if glob:
        head.append(pad + 'global ' + ', '.join(dict.fromkeys(glob)))
    body = [x if i in keep or not x.strip() else pad + x for i, x in enumerate(lines)]
    _LINES.update({len(head) + i + 1: i + 1 for i in range(len(lines))})
    return compile('\\n'.join(head + body + [pad + 'pass', '']), 'main.py', 'exec')

async def _start():
    try:
        _setup(str(_w.pyCode))
        g = {'__name__': '__main__', '__aw': __aw, '__tick': sys.modules['_ptlib']._tick}
        exec(_build(str(_w.pyCode)), g)
        await g['__main__']()
        await sys.modules['_ptlib']._idle()
    except SystemExit:
        pass
    except BaseException as e:
        _report(e, _LINES)

def _install():
    real = sys.modules.get('time')
    if real is None:
        import time as real
    lib = types.ModuleType('_ptlib')
    sys.modules['_ptlib'] = lib
    exec(_PTLIB, lib.__dict__)
    def module(name, names, base=None):
        m = types.ModuleType(name)
        if base:
            m.__dict__.update({k: v for k, v in base.__dict__.items() if not k.startswith('__')})
        for k in names.split():
            setattr(m, k, getattr(lib, k))
        sys.modules[name] = m
    module('gpio', 'pinMode digitalWrite digitalRead analogWrite analogRead customWrite customRead add_event_detect remove_event_detect attachInterrupt detachInterrupt HIGH LOW IN OUT INPUT OUTPUT A0 A1 A2 A3 A4 A5 Serial')
    module('time', 'sleep delay time uptime millis micros sleep_ms sleep_us delayMicroseconds', real)
    module('usb', 'USB0 USB1')
    module('ptmata', 'PTmata0 PTmata1')
    module('tcp', 'TCPClient TCPServer')
    module('udp', 'UDPSocket')
    module('http', 'HTTPClient HTTPServer')
    module('email', 'EmailClient')
    module('ioeclient', 'IoEClient')
    module('networking', 'Network')

_install()
aio.run(_start())
`;

    var PTLIB = `
import json
from browser import self as _w, aio

def _inv(t, method, args):
    return json.loads(_w.ptInvoke(json.dumps(t), method, json.dumps(args, default=str)))

HIGH = 1023
LOW = 0
IN = 0
INPUT = 0
OUT = 1
OUTPUT = 1
A0, A1, A2, A3, A4, A5 = 0, 1, 2, 3, 4, 5
_handlers = {}

def _g(name, *args):
    return _inv("", name, list(args))

def pinMode(pin, mode):
    pass

def digitalWrite(pin, value):
    _g("digitalWrite", pin, value)

def analogWrite(pin, value):
    _g("analogWrite", pin, value)

def customWrite(pin, value):
    _g("customWrite", pin, value)

def digitalRead(pin):
    return _g("digitalRead", pin)

def analogRead(pin):
    return _g("analogRead", pin)

def customRead(pin):
    return _g("customRead", pin)

def add_event_detect(pin, func):
    _handlers[(0, "irq:" + str(pin))] = func
    _w.ptIrq(json.dumps(pin))

attachInterrupt = add_event_detect

def remove_event_detect(pin):
    _handlers.pop((0, "irq:" + str(pin)), None)
    _w.ptUnirq(json.dumps(pin))

detachInterrupt = remove_event_detect

def uptime():
    return _g("uptime")

def _arg(a):
    if isinstance(a, list) and len(a) == 2:
        if a[0] == "__sock__":
            return TCPClient(a[1])
        if a[0] == "__res__":
            return _Response(a[1])
    return a

async def _dispatch():
    for i in range(100):
        raw = _w.ptNext()
        if not raw:
            return
        e = json.loads(raw)
        func = _handlers.get((e[0], e[1]))
        if func is not None:
            try:
                r = func(*[_arg(a) for a in e[2]])
                if type(r).__name__ == "coroutine":
                    await r
            except Exception as ex:
                print("Lỗi trong " + e[1] + ": " + repr(ex))

_last = [0]

async def _pause(ms):
    await aio.sleep(ms / 1000)
    _last[0] = uptime()

async def delay(ms):
    end = uptime() + ms / 1000
    while True:
        await _dispatch()
        left = (end - uptime()) * 1000
        if left <= 0:
            break
        await _pause(min(left, 20))
    if ms <= 0:
        await _pause(0)

def sleep(seconds):
    return delay(seconds * 1000)

sleep_ms = delay

def sleep_us(us):
    return delay(us / 1000)

delayMicroseconds = sleep_us

def time():
    return uptime()

def millis():
    return int(uptime() * 1000)

def micros():
    return int(uptime() * 1000000)

async def _tick():
    # trong vòng while: lâu chưa nghỉ thì nghỉ một nhịp để nhận sự kiện / Stop
    if uptime() - _last[0] > 0.03:
        await _pause(0)
        await _dispatch()
    return True

async def _idle():
    while True:
        await _pause(20)
        await _dispatch()

class _Obj:
    def _call(self, method, *args):
        return _inv(self._h, method, list(args))
    def _on(self, event, func):
        _handlers[(self._h, event)] = func

class TCPClient(_Obj):
    def __init__(self, handle=None):
        self._h = handle if handle is not None else _w.ptMake("TCPClient")
    def connect(self, ip, port):
        return self._call("connect", ip, port)
    def send(self, data):
        self._call("send", str(data))
    def close(self):
        self._call("close")
    def remoteIP(self):
        return self._call("remoteIP")
    def onReceive(self, func):
        self._on("onReceive", func)
    def onConnectionChange(self, func):
        self._on("onConnectionChange", func)

class TCPServer(_Obj):
    def __init__(self):
        self._h = _w.ptMake("TCPServer")
    def listen(self, port):
        self._call("listen", port)
    def stop(self):
        self._call("stop")
    def onNewClient(self, func):
        self._on("onNewClient", func)

class UDPSocket(_Obj):
    def __init__(self):
        self._h = _w.ptMake("UDPSocket")
    def begin(self, port):
        return self._call("begin", port)
    def stop(self):
        self._call("stop")
    def send(self, ip, port, data):
        return self._call("send", ip, port, str(data))
    def onReceive(self, func):
        self._on("onReceive", func)

class HTTPClient(_Obj):
    def __init__(self):
        self._h = _w.ptMake("HTTPClient")
    def open(self, url):
        self._call("open", url)
    def stop(self):
        self._call("stop")
    def onDone(self, func):
        self._on("onDone", func)

class _Response(_Obj):
    def __init__(self, handle):
        self._h = handle
    def send(self, content):
        self._call("send", str(content))
    def setContentType(self, kind):
        pass
    def sendNotFound(self):
        self._call("sendNotFound")

class _HTTPServer:
    def route(self, path, func):
        _handlers[(0, "route:" + path)] = func
        _w.ptRoute(path)
    def start(self, port=80):
        return _inv("HTTPServer", "start", [port])
    def stop(self):
        _inv("HTTPServer", "stop", [])

HTTPServer = _HTTPServer()

class _Email(_Obj):
    def __init__(self):
        self._h = None
    def _call(self, method, *args):
        if self._h is None:
            self._h = _w.ptNamed("EmailClient")
        return _inv(self._h, method, list(args))
    def _on(self, event, func):
        if self._h is None:
            self._h = _w.ptNamed("EmailClient")
        _handlers[(self._h, event)] = func
    def setup(self, email, server):
        self._call("setup", email, server)
    def send(self, to, subject, body):
        self._call("send", to, subject, body)
    def receive(self):
        self._call("receive")
    def onSend(self, func):
        self._on("onSend", func)
    def onReceive(self, func):
        self._on("onReceive", func)

EmailClient = _Email()

class _IoE(_Obj):
    def __init__(self):
        self._h = _w.ptNamed("IoEClient")
    def setup(self, info):
        self._call("setup", info)
    def reportStates(self, states):
        self._call("reportStates", states)
    def onStateSet(self, func):
        self._on("onStateSet", func)
    def onInputReceive(self, func):
        self._on("onInputReceive", func)

IoEClient = _IoE()

class _Port:
    def __init__(self, name):
        self._n = name
    def _call(self, method, *args):
        return _inv(self._n, method, list(args))
    def begin(self, baud=9600):
        pass
    def end(self):
        pass

class _Serial(_Port):
    def print(self, s):
        self._call("print", str(s))
    def write(self, s):
        self._call("print", str(s))
    def println(self, s):
        self._call("println", str(s))

class _USB(_Port):
    def write(self, s):
        return self._call("write", str(s))
    def println(self, s):
        return self._call("println", str(s))
    def available(self):
        return self._call("available")
    def read(self):
        return self._call("read")
    def peek(self):
        return self._call("peek")
    def readch(self):
        return self._call("readch")
    def peekch(self):
        return self._call("peekch")
    def readln(self):
        return self._call("readln")

class _PTmata(_Port):
    def pinMode(self, pin, mode):
        pass
    def digitalWrite(self, pin, v):
        self._call("digitalWrite", pin, v)
    def analogWrite(self, pin, v):
        self._call("analogWrite", pin, v)
    def customWrite(self, pin, v):
        self._call("customWrite", pin, v)
    def digitalRead(self, pin):
        return self._call("digitalRead", pin)
    def analogRead(self, pin):
        return self._call("analogRead", pin)
    def customRead(self, pin):
        return self._call("customRead", pin)
    def available(self):
        return self._call("available")
    def processInput(self):
        self._call("processInput")
    def readAndReportData(self):
        self._call("readAndReportData")

Serial = _Serial("Serial")
USB0 = _USB("USB0")
USB1 = _USB("USB1")
PTmata0 = _PTmata("PTmata0")
PTmata1 = _PTmata("PTmata1")

class _Network:
    def localIP(self):
        return _inv("Network", "localIP", [])

Network = _Network()
`;
    var SAMPLE = 'from gpio import *\nfrom time import *\n\ndef main():\n    pinMode(0, OUT)\n    while True:\n        digitalWrite(0, HIGH)\n        sleep(1)\n        digitalWrite(0, LOW)\n        sleep(1)\n\nif __name__ == "__main__":\n    main()\n';
    // Ghép: môi trường chung (compiler/python/brython.js) + thư viện Packet Tracer + trình chạy
    function lib() { return root.PyBrython.PY + '\n_PTLIB = ' + JSON.stringify(PTLIB) + '\n' + RUNNER; }
    root.CiscoPy = { worker: pyRun, lib: lib, sample: SAMPLE };
})(window);
