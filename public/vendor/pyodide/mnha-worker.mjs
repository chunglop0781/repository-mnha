/* Worker chạy CPython (Pyodide 314.0.8, MPL-2.0). input() chờ trang gửi dòng qua SharedArrayBuffer.
 * Khởi động nhanh: lần đầu chụp "ảnh bộ nhớ" của CPython vừa khởi tạo rồi cất vào Cache Storage của trình duyệt;
 * các lần sau khôi phục từ ảnh đó (~10 lần nhanh hơn). Không chụp/đọc được thì khởi động thường. */
'use strict';
import { loadPyodide, version } from './pyodide.mjs';
var indexURL = new URL('./', import.meta.url).href;
var CACHE = 'mnha-pyodide-snapshot', KEY = indexURL + 'snapshot-pre-' + version;
async function boot() {
    var cache = null;
    try { cache = await caches.open(CACHE); } catch (e) { }
    if (cache) {
        try {
            var hit = await cache.match(KEY);
            if (hit) { var buf = await hit.arrayBuffer(); var p = await loadPyodide({ indexURL: indexURL, _loadSnapshot: buf }); if (buf.byteLength && buf.transfer) buf.transfer(0);     // trả RAM ngay: CPython đã chép ảnh vào heap riêng
                p.runPython('import random; random.seed()');           // ảnh giữ nguyên hạt giống → phải gieo lại, không thì lần nào cũng ra cùng số
                return { py: p, snapshot: 'dùng' }; }
        } catch (e) { try { await cache.delete(KEY); } catch (x) { } }
    }
    return { py: await loadPyodide({ indexURL: indexURL }), snapshot: 'chưa có', cache: cache };
}
// Chụp ảnh ở một Worker riêng, chỉ khi trang bảo (lúc rảnh, sau lần chạy đầu) rồi Worker đó bị huỷ để trả RAM
async function makeSnapshot() {
    var cache = await caches.open(CACHE);
    if (await cache.match(KEY)) return;
    (await cache.keys()).forEach(function (k) { cache.delete(k); });      // bản Pyodide cũ
    var py = await loadPyodide({ indexURL: indexURL, _makeSnapshot: true });
    // nạp sẵn thư viện hay dùng vào ảnh → import tức thì
    py.runPython('import statistics, math, random, json, re, collections, itertools, heapq, bisect, datetime, string, functools, fractions, decimal');
    await cache.put(KEY, new Response(py.makeMemorySnapshot(), { headers: { 'Content-Type': 'application/octet-stream' } }));
}
var ready = null;
function start() {
    ready = boot();
    ready.then(function (r) { postMessage({ type: 'ready', snapshot: r.snapshot }); }, function (e) { postMessage({ type: 'fail', text: String(e && e.message || e) }); });
}
onmessage = async function (ev) {
    var m = ev.data;
    if (m.type === 'load') return start();
    if (m.type === 'snapshot') { try { await makeSnapshot(); postMessage({ type: 'snapshotted' }); } catch (e) { postMessage({ type: 'snapshotted', error: String(e && e.message || e) }); } return; }
    var py = (await ready).py;
    var flag = new Int32Array(m.sab, 0, 2), data = new Uint8Array(m.sab, 8);
    var dec = [new TextDecoder(), new TextDecoder()];
    var sink = function (i) { return { write: function (b) { postMessage({ type: 'out', err: !!i, text: dec[i].decode(b, { stream: true }) }); return b.length; } }; };
    py.setStdout(sink(0)); py.setStderr(sink(1));
    py.setStdin({ stdin: function () {
        Atomics.store(flag, 0, 0); postMessage({ type: 'need' }); Atomics.wait(flag, 0, 0);
        var n = Atomics.load(flag, 1);
        return n < 0 ? null : new TextDecoder().decode(data.slice(0, n));
    } });
    var globals = py.toPy({ __name__: '__main__' }), error = null;
    postMessage({ type: 'start' });
    try { py.runPython(m.code, { globals: globals, filename: m.file }); }
    catch (x) {
        var text = String(x.message || x);
        if (!/SystemExit: (0|None)?\s*$/.test(text)) {
            var at = text.indexOf('  File "' + m.file + '"');
            postMessage({ type: 'out', err: true, text: at >= 0 ? 'Traceback (most recent call last):\n' + text.slice(at) : text });
            error = 'Chương trình kết thúc do lỗi.';
        }
    }
    try { py.runPython('import sys; sys.stdout.flush(); sys.stderr.flush()'); } catch (x) { }
    globals.destroy();
    postMessage({ type: 'done', error: error });
};
