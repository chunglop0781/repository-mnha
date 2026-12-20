/* cppWorkers.js — Đa luồng thực sự cho C++ bằng Web Worker (trình duyệt) và worker_threads (Node.js).
 * - Trình duyệt: tạo Worker thật qua Blob URL (không cần file tĩnh phụ hay cấu hình server).
 * - Node.js: tạo worker_threads.Worker thật (chạy song song trên nhiều lõi CPU).
 * - Hỗ trợ SharedArrayBuffer + Atomics (Mutex / Atomic<int>) khi môi trường hỗ trợ; tự động fallback
 *   về postMessage nếu thiếu COOP/COEP headers.
 */
(function (root) {
    'use strict';

    var _nextId = 1;
    var _activeWorkers = new Set();

    var hasWebWorker = (typeof Worker === 'function' && typeof Blob === 'function' && typeof URL === 'function' && typeof URL.createObjectURL === 'function');
    var _nodeWT = null;
    if (!hasWebWorker && typeof require === 'function') {
        try { _nodeWT = require('worker_threads'); } catch (_) { _nodeWT = null; }
    }
    var hasSAB = typeof SharedArrayBuffer === 'function' && typeof Atomics === 'object';

    function hardwareConcurrency() {
        try {
            if (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) return navigator.hardwareConcurrency;
            if (typeof require === 'function') {
                var os = require('os');
                if (os && typeof os.cpus === 'function') return Math.max(1, os.cpus().length);
            }
        } catch (_) {}
        return 4;
    }

    function mode() {
        if (hasWebWorker) return 'web-worker';
        if (_nodeWT) return 'worker_threads';
        return 'fallback';
    }

    // ---------- SharedArrayBuffer Mutex & AtomicInt (cho worker chạy song song thật) ----------
    function createSharedMutex() {
        if (!hasSAB) return null;
        var sab = new SharedArrayBuffer(4);
        var arr = new Int32Array(sab);
        return {
            sab: sab,
            lock: function () {
                while (Atomics.compareExchange(arr, 0, 0, 1) !== 0) {
                    if (typeof Atomics.wait === 'function') Atomics.wait(arr, 0, 1, 1);
                }
            },
            try_lock: function () {
                return Atomics.compareExchange(arr, 0, 0, 1) === 0;
            },
            unlock: function () {
                Atomics.store(arr, 0, 0);
                if (typeof Atomics.notify === 'function') Atomics.notify(arr, 0, 1);
            }
        };
    }

    function createSharedAtomicInt(initial) {
        if (!hasSAB) {
            var val = Number(initial) || 0;
            return {
                sab: null,
                load: function () { return val; },
                store: function (v) { val = Number(v) | 0; },
                fetch_add: function (v) { var o = val; val = (val + (Number(v) | 0)) | 0; return o; },
                fetch_sub: function (v) { var o = val; val = (val - (Number(v) | 0)) | 0; return o; },
                exchange: function (v) { var o = val; val = Number(v) | 0; return o; }
            };
        }
        var sab = new SharedArrayBuffer(4);
        var arr = new Int32Array(sab);
        Atomics.store(arr, 0, Number(initial) | 0);
        return {
            sab: sab,
            load: function () { return Atomics.load(arr, 0); },
            store: function (v) { Atomics.store(arr, 0, Number(v) | 0); },
            fetch_add: function (v) { return Atomics.add(arr, 0, Number(v) | 0); },
            fetch_sub: function (v) { return Atomics.sub(arr, 0, Number(v) | 0); },
            exchange: function (v) { return Atomics.exchange(arr, 0, Number(v) | 0); },
            compare_exchange: function (expected, desired) {
                var old = Atomics.compareExchange(arr, 0, expected | 0, desired | 0);
                return old === (expected | 0);
            }
        };
    }

    // ---------- Sinh mã worker chạy được cả trình duyệt lẫn Node.js ----------
    function buildBrowserWorkerScript(cppCode, fnName, args, workerId) {
        return [
            'self.onmessage = async function (ev) {',
            '  var msg = ev.data || {};',
            '  try {',
            '    var cppFn = msg.fnCode;',
            '    var args = msg.args || [];',
            '    var out = "";',
            '    var result = null;',
            '    var runner = new Function("args", "sab", "out", cppFn);',
            '    result = await runner(args, msg.sab || null, function (s) { out += s; });',
            '    self.postMessage({ ok: true, id: ' + workerId + ', result: result, out: out });',
            '  } catch (e) {',
            '    self.postMessage({ ok: false, id: ' + workerId + ', error: (e && e.message) || String(e) });',
            '  }',
            '};'
        ].join('\n');
    }

    function buildNodeWorkerScript() {
        return [
            'const { parentPort, workerData } = require("worker_threads");',
            '(async () => {',
            '  try {',
            '    let out = "";',
            '    const runner = new Function("args", "sab", "write", "threadId", workerData.fnCode);',
            '    const result = await runner(workerData.args || [], workerData.sab || null, (s) => { out += String(s); }, workerData.id);',
            '    parentPort.postMessage({ ok: true, id: workerData.id, result, out });',
            '  } catch (e) {',
            '    parentPort.postMessage({ ok: false, id: workerData.id, error: (e && e.message) || String(e) });',
            '  }',
            '})();'
        ].join('\n');
    }

    // Chạy chương trình C++ đầy đủ bên trong Web Worker / worker_thread riêng
    function runCppInWorker(cppSource, cppJsPath, opts) {
        opts = opts || {};
        var id = _nextId++;
        var worker = null;
        var blobUrl = null;
        var terminated = false;

        function cleanup() {
            if (terminated) return;
            terminated = true;
            if (worker) {
                try { worker.terminate(); } catch (_) {}
                _activeWorkers.delete(worker);
                worker = null;
            }
            if (blobUrl) {
                try { URL.revokeObjectURL(blobUrl); } catch (_) {}
                blobUrl = null;
            }
        }

        var promise = new Promise(function (resolve, reject) {
            if (hasWebWorker && opts.cppJsUrl) {
                var code = [
                    'importScripts(' + JSON.stringify(opts.cppJsUrl) + ');',
                    'self.onmessage = async function (ev) {',
                    '  var d = ev.data || {};',
                    '  var out = "", err = "";',
                    '  try {',
                    '    var h = self.CppJs.start({',
                    '      code: d.code, files: d.files || [],',
                    '      onOut: function (s, k) { if (k === "err") err += s; else out += s; },',
                    '      onStatus: function () {}, onCompiled: function () {}',
                    '    });',
                    '    if (d.stdin) h.send(d.stdin);',
                    '    h.endInput();',
                    '    var r = await h.done;',
                    '    self.postMessage({ ok: r.status === "finished" || r.status === "ok", id: ' + id + ', out: out, err: err || r.error || "", status: r.status });',
                    '  } catch (e) {',
                    '    self.postMessage({ ok: false, id: ' + id + ', out: out, err: (e && e.message) || String(e), status: "error" });',
                    '  }',
                    '};'
                ].join('\n');
                blobUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
                worker = new Worker(blobUrl);
                _activeWorkers.add(worker);
                worker.onmessage = function (ev) { cleanup(); resolve(ev.data); };
                worker.onerror = function (err) { cleanup(); reject(new Error(err.message || 'Web Worker error')); };
                worker.postMessage({ code: cppSource, files: opts.files || [], stdin: opts.stdin || '' });
            } else if (_nodeWT && cppJsPath) {
                var wtCode = [
                    'const { parentPort, workerData } = require("worker_threads");',
                    'const cpp = require(workerData.cppJsPath);',
                    '(async () => {',
                    '  let out = "", err = "";',
                    '  try {',
                    '    const h = cpp.start({',
                    '      code: workerData.code, files: workerData.files || [],',
                    '      onOut: (s, k) => { if (k === "err") err += s; else out += s; },',
                    '      onStatus() {}, onCompiled() {}',
                    '    });',
                    '    if (workerData.stdin) h.send(workerData.stdin);',
                    '    h.endInput();',
                    '    const r = await h.done;',
                    '    parentPort.postMessage({ ok: r.status === "finished" || r.status === "ok", id: workerData.id, out, err: err || r.error || "", status: r.status });',
                    '  } catch (e) {',
                    '    parentPort.postMessage({ ok: false, id: workerData.id, out, err: (e && e.message) || String(e), status: "error" });',
                    '  }',
                    '})();'
                ].join('\n');
                worker = new _nodeWT.Worker(wtCode, {
                    eval: true,
                    workerData: { id: id, cppJsPath: cppJsPath, code: cppSource, files: opts.files || [], stdin: opts.stdin || '' }
                });
                _activeWorkers.add(worker);
                worker.on('message', function (msg) { cleanup(); resolve(msg); });
                worker.on('error', function (err) { cleanup(); reject(err); });
            } else {
                reject(new Error('Môi trường hiện tại không hỗ trợ Web Worker / worker_threads'));
            }
        });

        var joinable = true;
        return {
            id: id,
            joinable: function () { return joinable; },
            getId: function () { return id; },
            join: function () { joinable = false; return promise; },
            detach: function () { joinable = false; },
            terminate: cleanup
        };
    }

    // Chạy một tác vụ JS song song trong Web Worker / worker_thread (có thể chia sẻ SharedArrayBuffer)
    function spawn(fnCode, args, opts) {
        opts = opts || {};
        var id = _nextId++;
        var worker = null;
        var blobUrl = null;
        var joinable = true;
        var terminated = false;
        var sab = opts.sab || null;

        function cleanup() {
            if (terminated) return;
            terminated = true;
            if (worker) {
                try { worker.terminate(); } catch (_) {}
                _activeWorkers.delete(worker);
                worker = null;
            }
            if (blobUrl) {
                try { URL.revokeObjectURL(blobUrl); } catch (_) {}
                blobUrl = null;
            }
        }

        var promise = new Promise(function (resolve, reject) {
            if (hasWebWorker) {
                var code = buildBrowserWorkerScript('', '', args, id);
                blobUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
                worker = new Worker(blobUrl);
                _activeWorkers.add(worker);
                worker.onmessage = function (ev) {
                    cleanup();
                    if (ev.data && ev.data.ok) resolve(ev.data);
                    else reject(new Error((ev.data && ev.data.error) || 'Worker failed'));
                };
                worker.onerror = function (err) { cleanup(); reject(new Error(err.message || 'Web Worker error')); };
                worker.postMessage({ fnCode: fnCode, args: args || [], sab: sab });
            } else if (_nodeWT) {
                worker = new _nodeWT.Worker(buildNodeWorkerScript(), {
                    eval: true,
                    workerData: { id: id, fnCode: fnCode, args: args || [], sab: sab }
                });
                _activeWorkers.add(worker);
                worker.on('message', function (msg) {
                    cleanup();
                    if (msg && msg.ok) resolve(msg);
                    else reject(new Error((msg && msg.error) || 'Worker failed'));
                });
                worker.on('error', function (err) { cleanup(); reject(err); });
            } else {
                // Fallback tuần tự khi môi trường không có worker
                Promise.resolve().then(function () {
                    var out = '';
                    var runner = new Function('args', 'sab', 'write', 'threadId', fnCode);
                    return Promise.resolve(runner(args || [], sab, function (s) { out += String(s); }, id))
                        .then(function (result) { resolve({ ok: true, id: id, result: result, out: out }); });
                }).catch(reject);
            }
        });

        return {
            id: id,
            joinable: function () { return joinable; },
            getId: function () { return id; },
            join: function () { joinable = false; return promise; },
            detach: function () { joinable = false; },
            terminate: cleanup
        };
    }

    function terminateAll() {
        _activeWorkers.forEach(function (w) {
            try { w.terminate(); } catch (_) {}
        });
        _activeWorkers.clear();
    }

    var api = {
        mode: mode,
        hasSharedMemory: hasSAB,
        hardwareConcurrency: hardwareConcurrency,
        createSharedMutex: createSharedMutex,
        createSharedAtomicInt: createSharedAtomicInt,
        spawn: spawn,
        runCppInWorker: runCppInWorker,
        terminateAll: terminateAll
    };

    root.CppWorkers = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
