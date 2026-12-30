/* Python cho MCU/SBC: Skulpt (public/vendor/skulpt) chạy trong cùng Worker sandbox với JavaScript.
 * Thư viện gpio/time/tcp/... của Python gọi lại đúng API JavaScript trong iot.js. */
(function (root) {
    'use strict';
    // Chạy bên trong Worker (được chuyển thành chuỗi: không dùng biến bên ngoài)
    function pyRun(msg, lib, log) {
        if (!self.Sk) msg.skulpt.forEach(function (s) { (0, eval)(s); });
        var Sk = self.Sk, queue = [], handles = {}, hid = 0;
        var push = function (h, ev) { return function () { queue.push([h, ev, Array.prototype.map.call(arguments, function (a) { return a && typeof a.connect === 'function' ? ['__sock__', wrap(a)] : a; })]); }; };
        var EVENTS = { TCPClient: ['onReceive', 'onConnectionChange'], TCPServer: ['onNewClient'], UDPSocket: ['onReceive'], HTTPClient: ['onDone'], EmailClient: ['onSend', 'onReceive'], IoEClient: ['onStateSet', 'onInputReceive'] };
        function wrap(o, kind) { var h = ++hid; handles[h] = o; (EVENTS[kind || 'TCPClient'] || []).forEach(function (ev) { o[ev] = push(h, ev); }); return h; }
        var named = {}, target = function (t) { if (typeof t === 'number') return handles[t]; return t ? self[t] : self; };
        var fn = function (f) { return new Sk.builtin.func(f); };
        var bridge = {
            make: fn(function (kind) { kind = kind.toString(); return Sk.ffi.remapToPy(wrap(new self[kind](), kind)); }),
            named: fn(function (name) { name = name.toString(); if (!named[name]) named[name] = wrap(self[name], name); return Sk.ffi.remapToPy(named[name]); }),
            invoke: fn(function (t, method, args) {
                var o = target(Sk.ffi.remapToJs(t)), r = o[method.toString()].apply(o, Sk.ffi.remapToJs(args));
                return r === undefined ? Sk.builtin.none.none$ : Sk.ffi.remapToPy(r);
            }),
            route: fn(function (path) {
                var p = path.toString();
                self.HTTPServer.route(p, function (url, res) { queue.push([0, 'route:' + p, [url, ['__res__', wrap(res, 'res')]]]); });
                return Sk.builtin.none.none$;
            }),
            irq: fn(function (slot) { var s = Sk.ffi.remapToJs(slot); self.attachInterrupt(s, function () { queue.push([0, 'irq:' + s, []]); }); return Sk.builtin.none.none$; }),
            next: fn(function () { return queue.length ? Sk.ffi.remapToPy(queue.shift()) : Sk.builtin.none.none$; }),
            wait: fn(function (ms) { var t = Math.max(0, Sk.ffi.remapToJs(ms)); return Sk.misceval.promiseToSuspension(new Promise(function (r) { setTimeout(function () { r(Sk.builtin.none.none$); }, t); })); })
        };
        var files = Sk.builtinFiles.files;
        Object.keys(files).forEach(function (k) { if (/^src\/lib\/(time\.js|email\/|http\/)/.test(k)) delete files[k]; });
        Object.keys(lib).forEach(function (k) { files['src/lib/' + k + '.py'] = lib[k]; });
        files['src/lib/_pt.js'] = 'var $builtinmodule = function () { return self.__ptbridge; };';
        self.__ptbridge = bridge;
        Sk.configure({
            __future__: Sk.python3, yieldLimit: 50, execLimit: null,
            output: log, inputfun: function () { return ''; },
            read: function (f) { if (files[f] === undefined) throw new Error('File not found: ' + f); return files[f]; }
        });
        return Sk.misceval.asyncToPromise(function () { return Sk.importMainWithBody('__main__', false, msg.code + '\nimport _ptlib as _pt_end\n_pt_end._idle()\n', true); })
            .catch(function (e) { log('Lỗi: ' + e.toString() + '\n'); });
    }

    var PTLIB = `
import _pt

HIGH = 1023
LOW = 0
IN = 0
INPUT = 0
OUT = 1
OUTPUT = 1
A0, A1, A2, A3, A4, A5 = 0, 1, 2, 3, 4, 5
_handlers = {}

def _g(name, *args):
    return _pt.invoke("", name, list(args))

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
    _pt.irq(pin)

attachInterrupt = add_event_detect

def uptime():
    return _g("uptime")

def _arg(a):
    if isinstance(a, list) and len(a) == 2:
        if a[0] == "__sock__":
            return TCPClient(a[1])
        if a[0] == "__res__":
            return _Response(a[1])
    return a

def _dispatch():
    for i in range(100):
        e = _pt.next()
        if e is None:
            return
        func = _handlers.get((e[0], e[1]))
        if func is not None:
            try:
                func(*[_arg(a) for a in e[2]])
            except Exception as ex:
                print("Lỗi trong " + e[1] + ": " + repr(ex))

def delay(ms):
    left = ms
    while True:
        _dispatch()
        if left <= 0:
            break
        step = min(left, 20)
        _pt.wait(step)
        left -= step
    if ms <= 0:
        _pt.wait(0)

def sleep(seconds):
    delay(seconds * 1000)

def time():
    return uptime()

def _idle():
    while True:
        _pt.wait(20)
        _dispatch()

class _Obj:
    def _call(self, method, *args):
        return _pt.invoke(self._h, method, list(args))
    def _on(self, event, func):
        _handlers[(self._h, event)] = func

class TCPClient(_Obj):
    def __init__(self, handle=None):
        self._h = handle if handle is not None else _pt.make("TCPClient")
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
        self._h = _pt.make("TCPServer")
    def listen(self, port):
        self._call("listen", port)
    def stop(self):
        self._call("stop")
    def onNewClient(self, func):
        self._on("onNewClient", func)

class UDPSocket(_Obj):
    def __init__(self):
        self._h = _pt.make("UDPSocket")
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
        self._h = _pt.make("HTTPClient")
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
        _pt.route(path)
    def start(self, port=80):
        return _pt.invoke("HTTPServer", "start", [port])
    def stop(self):
        _pt.invoke("HTTPServer", "stop", [])

HTTPServer = _HTTPServer()

class _Email(_Obj):
    def __init__(self):
        self._h = None
    def _call(self, method, *args):
        if self._h is None:
            self._h = _pt.named("EmailClient")
        return _pt.invoke(self._h, method, list(args))
    def _on(self, event, func):
        if self._h is None:
            self._h = _pt.named("EmailClient")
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
        self._h = _pt.named("IoEClient")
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
        return _pt.invoke(self._n, method, list(args))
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
        return _pt.invoke("Network", "localIP", [])

Network = _Network()
`;
    var from = function (names) { return 'from _ptlib import ' + names + '\n'; };
    var LIB = {
        _ptlib: PTLIB,
        gpio: from('pinMode, digitalWrite, digitalRead, analogWrite, analogRead, customWrite, customRead, add_event_detect, attachInterrupt, HIGH, LOW, IN, OUT, INPUT, OUTPUT, A0, A1, A2, A3, A4, A5, Serial'),
        time: from('sleep, delay, time, uptime'),
        usb: from('USB0, USB1'),
        ptmata: from('PTmata0, PTmata1'),
        tcp: from('TCPClient, TCPServer'),
        udp: from('UDPSocket'),
        http: from('HTTPClient, HTTPServer'),
        email: from('EmailClient'),
        ioeclient: from('IoEClient'),
        networking: from('Network')
    };
    var SAMPLE = 'from gpio import *\nfrom time import *\n\ndef main():\n    pinMode(0, OUT)\n    while True:\n        digitalWrite(0, HIGH)\n        sleep(1)\n        digitalWrite(0, LOW)\n        sleep(1)\n\nif __name__ == "__main__":\n    main()\n';
    var loading = null;
    function load() {
        if (loading) return loading;
        loading = Promise.all(['skulpt.min.js', 'skulpt-stdlib.js'].map(function (f) {
            return fetch('/vendor/skulpt/' + f).then(function (r) { if (!r.ok) throw new Error(f + ' ' + r.status); return r.text(); });
        }));
        loading.catch(function () { loading = null; });
        return loading;
    }
    root.CiscoPy = { worker: pyRun, lib: LIB, sample: SAMPLE, load: load };
})(window);
