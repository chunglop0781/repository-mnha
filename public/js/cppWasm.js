// public/js/cppWasm.js — biên dịch + chạy C++ NGAY TRONG TRÌNH DUYỆT (clang chạy bằng WebAssembly, qua Wasmer JS SDK).
// Dùng khi máy chủ không có g++ (Vercel). Cần: trang gửi header COOP/COEP (controller đã làm — utils/isolation.js chọn
// `credentialless` cho Chrome/Edge/Firefox và `require-corp` cho Safari/iOS), và tải được SDK + gói "clang/clang"
// (~vài chục MB, trình duyệt cache lại sau lần đầu; muốn khỏi phụ thuộc unpkg: `node scripts/vendor-wasmer.js`).
// Tối ưu: (1) tải trước SDK+clang lúc trình duyệt rảnh · (2) cache bản dịch wasm theo nội dung code (chạy lại cùng code = 0 giây dịch)
//         (3) tự đổi COEP sang require-corp nếu trình duyệt không cô lập được · (4) ghi file vào thư mục ảo song song.
(function (root) {
    var PK = root.PerfKit;                                     // perfKit.js phải nạp trước
    function readPayload() { try { var el = root.document && root.document.getElementById('payload'); return el ? JSON.parse(el.textContent) : {}; } catch (_) { return {}; } }
    var PAYLOAD = readPayload();
    var SDK_URL = root.WASMER_SDK_URL || PAYLOAD.sdkUrl || 'https://unpkg.com/@wasmer/sdk@0.8.0-beta.1/dist/index.mjs';
    var REGISTRY_URL = root.WASMER_REGISTRY_URL || PAYLOAD.wasmerRegistryUrl || '/api/wasmer/registry';
    var CLANG_PKG = root.WASMER_CLANG_PKG || 'clang/clang';
    // ⚠ Nếu clang báo thiếu thư viện C++ khi link, chỉnh các cờ ở đây (xem thông báo lỗi hiện ra khi dịch).
    var CLANG_ARGS = ['-x', 'c++', '-std=c++17', '-O0', '-w', '-I/project', '-include', '/project/mnha_prelude.h'];
    var LINK_ARGS = ['-lc++', '-lc++abi'];
    var COMPILE_LIMIT_MS = 240000;                                   // (giới hạn biên dịch giữ nguyên; KHÔNG còn giới hạn thời gian chạy)
    // Chặn tràn bộ nhớ: (1) trần bộ nhớ wasm 512MB lúc link → cấp phát quá mức sẽ báo bad_alloc thay vì ngốn hết RAM; (2) in quá nhiều; (3) đo RAM của trang.
    var MEM_ARGS = ['-Wl,--max-memory=536870912'];
    var MAX_OUT_CHARS = 16 * 1024 * 1024, MEM_PAGE_BYTES = 1536 * 1024 * 1024;
    var MEM_RE = /bad_alloc|out of memory|cannot allocate memory|memory access out of bounds|memory allocation|stack overflow|call stack size exceeded|RangeError|Array buffer allocation failed|grow memory|memory\.grow/i;
    var CACHE_VER = 'v2', CACHE_NAME = 'mnha-wasm-' + CACHE_VER, CACHE_MAX = 6;

    // ---- (3) Cô lập origin: Safari không hiểu COEP credentialless. Nếu UA bị đoán sai thì trình duyệt tự xin lại trang với ?coep=rc (1 lần).
    function ensureIsolation() {
        try {
            if (!root.location || root.crossOriginIsolated || root.isSecureContext === false) return false;
            if ((PAYLOAD.coep || root.MNHA_COEP) === 'require-corp') return false;       // đã là chế độ chặt nhất, đổi nữa cũng vậy
            var u = new URL(root.location.href);
            if (u.searchParams.has('coep')) return false;                                  // đã thử rồi, không lặp
            u.searchParams.set('coep', 'rc');
            root.location.replace(u.href);
            return true;
        } catch (_) { return false; }
    }
    var reloading = ensureIsolation();

    var sdkP = null, clangP = null;
    // Địa chỉ registry phải TUYỆT ĐỐI (SDK chạy trong Worker, không có base URL như trang) — đường dẫn tương đối dễ làm SDK treo/lỗi.
    function abs(u) { try { return new URL(u, root.location.href).href; } catch (_) { return u; } }
    // Mỗi bước có hạn riêng để khi kẹt biết CHÍNH XÁC kẹt ở đâu (thay vì im lặng 4 phút); thời gian từng bước ghi ở Console (F12).
    function step(p, ms, label) {
        var t, t0 = Date.now();
        var limit = new Promise(function (_, rej) { t = setTimeout(function () { rej(new Error('Kẹt ở bước "' + label + '" quá ' + ms / 1000 + ' giây. Mở Console/Network (F12) xem request nào đang treo hoặc bị chặn.')); }, ms); });
        return Promise.race([p, limit]).then(function (v) { clearTimeout(t); try { console.info('[MNHA wasm] ' + label + ': ' + ((Date.now() - t0) / 1000).toFixed(1) + ' giây'); } catch (_) { } return v; }, function (e) { clearTimeout(t); throw e; });
    }
    function loadSdk(onStatus) {
        if (!sdkP) sdkP = step(import(SDK_URL), 60000, 'tải SDK ' + SDK_URL).then(function (m) { return step(m.init({ registry: abs(REGISTRY_URL) }), 60000, 'khởi tạo SDK').then(function () { return m; }); });
        return sdkP.then(function (m) {
            if (!clangP) { onStatus('Đang tải trình biên dịch clang (lần đầu hơi lâu, các lần sau nhanh hơn)...'); clangP = step(m.Wasmer.fromRegistry(CLANG_PKG), 180000, 'tải gói ' + CLANG_PKG + ' từ registry'); }
            return clangP.then(function (clang) { return { sdk: m, clang: clang }; });
        }).catch(function (e) { sdkP = clangP = null; throw e; });
    }
    // ---- (1) Tải trước: vừa mở trang là nạp SDK + clang lúc rảnh, bấm Chạy là dịch được ngay.
    function preload(onStatus) { return loadSdk(onStatus || function () { }).then(function () { return true; }, function () { return false; }); }
    if (PK && !reloading && root.document && root.crossOriginIsolated && PK.shouldPreload(root.navigator)) PK.idle(function () { preload(); });

    // ---- (2) Cache bản dịch: cùng code + cùng header đi kèm + cùng cờ → dùng lại main.wasm (bộ nhớ + Cache Storage, giữ qua lần tải lại trang).
    var mem = PK ? new PK.Lru(CACHE_MAX) : null;
    function cacheReq(key) { var path = '/__mnha_wasm/' + key; return new Request(root.location && root.location.href ? new URL(path, root.location.href).href : path); }   // URL tuyệt đối: chạy được cả ngoài trình duyệt
    async function cacheGet(key) {
        var b = mem && mem.get(key); if (b) return b;
        try {
            if (!root.caches) return null;
            var c = await root.caches.open(CACHE_NAME), r = await c.match(cacheReq(key));
            if (!r) return null;
            b = new Uint8Array(await r.arrayBuffer()); if (mem) mem.set(key, b); return b;
        } catch (_) { return null; }
    }
    async function cachePut(key, bytes) {
        if (mem) mem.set(key, bytes);
        try {
            if (!root.caches) return;
            var c = await root.caches.open(CACHE_NAME);
            await c.put(cacheReq(key), new Response(bytes, { headers: { 'content-type': 'application/wasm' } }));
            var ks = await c.keys();
            for (var i = 0; i < ks.length - CACHE_MAX; i++) await c.delete(ks[i]);     // giữ CACHE_MAX bản gần nhất
        } catch (_) { /* Safari chế độ riêng tư / hết chỗ → bỏ qua, vẫn có cache bộ nhớ */ }
    }
    function cacheKey(code, srcFiles, lean) {
        var shim = root.CppShims.files, names = Object.keys(shim).sort();
        var parts = [CACHE_VER, CLANG_ARGS.join(' '), LINK_ARGS.join(' '), MEM_ARGS.join(' '), lean, code];
        names.forEach(function (n) { parts.push(n, n === 'bits/stdc++.h' ? '' : shim[n]); });
        srcFiles.slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; }).forEach(function (f) { parts.push(f.name, f.unit ? 'U' : 'H', f.content); });
        return PK.hash(parts);
    }

    var dec = new TextDecoder();
    function td(x) { return typeof x === 'string' ? x : dec.decode(x); }

    // opts: {code, files:[{name,content}], onStatus(msg), onOut(text, kind:'out'|'err'), onCompiled()}
    function start(opts) {
        var st = { stopped: false, finished: false, writer: null, pendingStdin: [], outChars: 0, memPoll: null };
        var done, project, userFiles = {};
        var promise = new Promise(function (r) { done = r; });
        function finish(res) { if (st.finished) return; st.finished = true; if (st.memPoll) { clearInterval(st.memPoll); st.memPoll = null; } done(res); }
        // Có dấu hiệu tràn bộ nhớ → dừng ngay, báo tràn bộ nhớ, không chạy tiếp.
        function overflow(why) {
            if (st.finished) return;
            st.stopped = true;
            opts.onOut('\n[⚠ TRÀN BỘ NHỚ' + (why ? ' — ' + why : '') + '. Thường do vòng lặp vô hạn cấp phát (vector / string / new), in vô hạn hoặc đệ quy không dừng. Đã dừng chạy code.]', 'err');
            finish({ status: 'memory', exitCode: null, files: {}, error: 'Tràn bộ nhớ' });
        }

        (async function () {
            try {
                var env = await loadSdk(opts.onStatus);
                if (st.stopped) return finish({ status: 'stopped', exitCode: null, files: {}, error: 'Đã dừng bởi người dùng.' });
                project = new env.sdk.Directory();
                try { await project.createDir('bits'); } catch (_) { /* đã có */ }
                var srcFiles = (opts.files || []).filter(function (f) { return f.src; });     // header / .cpp được #include cùng thư mục
                var allCode = opts.code + '\n' + srcFiles.map(function (f) { return f.content; }).join('\n');
                var unitPaths = srcFiles.filter(function (f) { return f.unit; }).map(function (f) { return '/project/' + f.name; });
                var shim = root.CppShims.files;
                var lean = root.CppShims.leanStdcpp(allCode);
                await Promise.all(Object.keys(shim).filter(function (n) { return n !== 'bits/stdc++.h'; }).map(function (n) { return project.writeFile(n, shim[n]); }).concat([project.writeFile('bits/stdc++.h', lean)]));   // chỉ include header code thực sự dùng → dịch nhanh hơn nhiều
                if (!root.crossOriginIsolated) opts.onOut('[Cảnh báo] Trang chưa ở chế độ cô lập (crossOriginIsolated=false) nên clang WASM có thể treo. Tải lại bằng Ctrl+F5; nếu vẫn vậy, máy chủ chưa gửi header COOP/COEP.\n', 'err');
                await project.writeFile('main.cpp', opts.code);
                (opts.files || []).forEach(function (f) { if (!f.src) userFiles[f.name] = f.content; });
                for (var si = 0; si < srcFiles.length; si++) {
                    var parts = srcFiles[si].name.split('/'); parts.pop();
                    for (var pi = 1; pi <= parts.length; pi++) { try { await project.createDir(parts.slice(0, pi).join('/')); } catch (_) { /* đã có */ } }
                    await project.writeFile(srcFiles[si].name, srcFiles[si].content);
                }
                await Promise.all(Object.keys(userFiles).map(function (fn) { return project.writeFile(fn, userFiles[fn]); }));

                var key = PK ? cacheKey(opts.code, srcFiles, lean) : null;
                var bytes = key ? await cacheGet(key) : null;
                if (opts.onCache) opts.onCache(!!bytes);
                if (bytes) opts.onStatus('Code không đổi — dùng lại bản đã dịch (bỏ qua biên dịch)...');
                else {
                    opts.onStatus('Đang biên dịch...');
                    var tryCompile = async function (link) {
                        var ci = await env.clang.entrypoint.run({ args: CLANG_ARGS.concat(['/project/main.cpp'], unitPaths, link, ['-o', '/project/main.wasm']), mount: { '/project': project } });
                        return ci.wait();
                    };
                    var t0 = Date.now(), tick = setInterval(function () { opts.onStatus('Đang biên dịch... ' + Math.round((Date.now() - t0) / 1000) + ' giây (lần đầu có thể mất 1–3 phút vì phải nạp clang)'); }, 1000);
                    var limitT, limit = new Promise(function (_, rej) { limitT = setTimeout(function () { rej(new Error('Biên dịch quá ' + COMPILE_LIMIT_MS / 1000 + ' giây — clang WASM không phản hồi. Thử Ctrl+F5, dùng Chrome/Edge bản mới, và kiểm tra tab Console (F12) xem có lỗi SharedArrayBuffer/COEP.')); }, COMPILE_LIMIT_MS); });
                    var co;
                    try {
                        co = await Promise.race([tryCompile(LINK_ARGS.concat(MEM_ARGS)), limit]);
                        // linker không nhận cờ trần bộ nhớ → thử lại không có cờ đó (vẫn còn chặn in quá nhiều + đo RAM trang)
                        if (!co.ok && /max-memory|--max-memory|unknown argument|unknown option|memory/i.test(td(co.stderr || '')) && !/error:.*(undefined|expected|redefinition)/i.test(td(co.stderr || ''))) co = await Promise.race([tryCompile(LINK_ARGS), limit]);
                    } catch (e) { clearTimeout(limitT); throw e; } finally { clearInterval(tick); }
                    // gói clang đã tự gắn libc++ thì cờ -lc++ có thể báo "không tìm thấy" → thử lại không có LINK_ARGS
                    if (!co.ok && /(-lc\+\+|unable to find library|cannot find -l)/.test(td(co.stderr || ''))) co = await Promise.race([tryCompile([]), limit]);
                    clearTimeout(limitT);
                    var cerr = td(co.stderr || '').split('/project/').join('');
                    if (!co.ok) { opts.onOut('Lỗi biên dịch:\n' + cerr + (co.stdout ? td(co.stdout) : ''), 'err'); return finish({ status: 'compile-error', exitCode: co.code, files: {}, error: 'Lỗi biên dịch' }); }
                    if (cerr.trim()) opts.onOut(cerr, 'err');
                    if (st.stopped) return finish({ status: 'stopped', exitCode: null, files: {}, error: 'Đã dừng bởi người dùng.' });

                    bytes = await project.readFile('main.wasm');
                    if (key) cachePut(key, bytes);      // không await: không làm chậm lúc chạy
                }
                if (st.stopped) return finish({ status: 'stopped', exitCode: null, files: {}, error: 'Đã dừng bởi người dùng.' });
                try { console.info('[MNHA wasm] main.wasm = ' + (bytes.length / 1048576).toFixed(2) + ' MB'); } catch (_) { }
                var runOpts = { mount: { '/project': project }, cwd: '/project' }, inst;
                if (typeof env.sdk.runWasix === 'function' && root.WebAssembly && typeof root.WebAssembly.compile === 'function') {
                    // Biên dịch BẤT ĐỒNG BỘ rồi đưa Module cho SDK: Wasmer.fromFile(bytes) biên dịch ĐỒNG BỘ trên luồng chính, mà Chrome cấm với module > 8 MB
                    // (main.wasm link libc++ thường lớn hơn) → SDK panic "module.rs: Result::unwrap() on an Err" rồi runtime chết, mọi thứ sau đó treo.
                    var mod = await root.WebAssembly.compile(bytes);
                    opts.onStatus('Đang chạy...'); if (opts.onCompiled) opts.onCompiled();
                    inst = await env.sdk.runWasix(mod, runOpts);
                } else {
                    var prog = await env.sdk.Wasmer.fromFile(bytes);
                    opts.onStatus('Đang chạy...'); if (opts.onCompiled) opts.onCompiled();
                    inst = await prog.entrypoint.run(runOpts);
                }
                if (inst.stdin && inst.stdin.getWriter) {
                    st.writer = inst.stdin.getWriter();
                    st.pendingStdin.forEach(function (t) { st.writer.write(new TextEncoder().encode(t)); });
                }
                var pump = function (stream, kind) {
                    if (!stream || !stream.getReader) return Promise.resolve();
                    var rd = stream.getReader();
                    return (function loop() { return rd.read().then(function (r) {
                        if (r.done || st.finished) return;
                        var txt = td(r.value);
                        st.outChars += txt.length;
                        if (!st.stopped) opts.onOut(txt, kind);
                        if (st.outChars > MAX_OUT_CHARS) { overflow('in ra quá nhiều dữ liệu'); return; }
                        if (kind === 'err' && /bad_alloc|std::bad_alloc|out of memory|Cannot allocate memory/i.test(txt)) { overflow('chương trình xin cấp phát quá lớn (bad_alloc)'); return; }
                        return loop();
                    }); })();
                };
                var streamed = !!(inst.stdout && inst.stdout.getReader);
                var pumps = Promise.all([pump(inst.stdout, 'out'), pump(inst.stderr, 'err')]).catch(function () { });
                // Đo RAM của cả trang (kể cả bộ nhớ wasm trong worker) — chỉ Chrome/Edge và khi trang đã cô lập; nơi khác thì dựa vào trần 512MB ở trên.
                if (root.crossOriginIsolated && root.performance && typeof root.performance.measureUserAgentSpecificMemory === 'function') {
                    var polling = false;
                    st.memPoll = setInterval(function () {
                        if (polling || st.finished) return; polling = true;
                        root.performance.measureUserAgentSpecificMemory().then(function (m) { polling = false; if (m && m.bytes > MEM_PAGE_BYTES) overflow('RAM của trang vượt ~' + Math.round(m.bytes / 1048576) + ' MB'); }, function () { polling = false; });
                    }, 1500);
                }
                var out = await inst.wait(); await pumps;
                if (st.finished) return;
                if (out && !out.ok && MEM_RE.test(td(out.stderr || ''))) return overflow('chương trình bị hủy vì hết bộ nhớ');
                if (!streamed) { if (out.stdout) opts.onOut(td(out.stdout), 'out'); if (out.stderr) opts.onOut(td(out.stderr), 'err'); }

                // file .txt chương trình ghi ra (output.txt...) hoặc đã sửa
                var files = {};
                try {
                    var names = await project.readDir('/');
                    for (var i = 0; i < names.length; i++) {
                        var name = typeof names[i] === 'string' ? names[i] : names[i].name;
                        if (!/\.txt$/i.test(name)) continue;
                        var content = td(await project.readFile(name));
                        var isNew = !(name in userFiles), changed = !isNew && userFiles[name] !== content;
                        if (isNew || changed) files[name] = { content: content, isNew: isNew, changed: changed };
                    }
                } catch (_) { /* không đọc được thì bỏ qua */ }
                finish({ status: 'finished', exitCode: out.code, files: files, error: out.ok ? null : 'Chương trình kết thúc với mã ' + out.code });
            } catch (e) {
                if (st.stopped || st.finished) return;
                if (/out of bounds|out of memory|bad_alloc|memory|stack overflow|call stack/i.test(String(e && e.message)) && !/import|fetch|network/i.test(String(e && e.message))) return overflow('chương trình bị hủy vì hết bộ nhớ');
                var msg = /import|fetch|Failed|network|load/i.test(String(e && e.message)) ? 'Không tải được trình biên dịch WebAssembly (' + e.message + '). Kiểm tra mạng / trình duyệt (cần Chrome/Edge/Firefox mới).' : String(e && e.message || e);
                opts.onOut(msg, 'err'); finish({ status: 'error', exitCode: null, files: {}, error: msg });
            }
        })();

        return {
            done: promise,
            send: function (text) { if (st.writer) st.writer.write(new TextEncoder().encode(text)); else st.pendingStdin.push(text); },
            stop: function () { st.stopped = true; finish({ status: 'stopped', exitCode: null, files: {}, error: 'Đã dừng bởi người dùng.' }); }
        };
    }
    // Thăm dò: clang có CHẠY được không? (1) `clang --version`  (2) dịch một chương trình C rỗng (không libc++) — tách "clang hỏng/treo" khỏi "C++ nặng quá".
    async function probe(onStatus, onLog) {
        onLog = onLog || function () { };
        var out = {}, env = await loadSdk(onStatus || function () { });
        var run = function (opts) { return env.clang.entrypoint.run(opts).then(function (i) { return i.wait(); }); };
        var t0 = Date.now();
        var v = await step(run({ args: ['--version'] }), 90000, 'chạy clang --version');
        out.version = (td(v.stdout || '') || td(v.stderr || '')).split('\n')[0]; out.versionCode = v.code; out.versionMs = Date.now() - t0;
        var dir = new env.sdk.Directory(); await dir.writeFile('t.c', 'int main(){return 0;}');
        t0 = Date.now();
        var c = await step(run({ args: ['-x', 'c', '-O0', '-w', '/p/t.c', '-o', '/p/t.wasm'], mount: { '/p': dir } }), 150000, 'clang dịch chương trình C rỗng');
        out.cOk = !!c.ok; out.cMs = Date.now() - t0; out.cErr = td(c.stderr || '').slice(0, 300);
        if (!out.cOk) return out;
        // Chia nhỏ để biết cái gì làm clang WASM sập (SDK panic = runtime chết, các bước sau sẽ treo → dừng ở lần lỗi đầu tiên).
        var base = ['-x', 'c++', '-std=c++17', '-O0', '-w'], libs = ['-lc++', '-lc++abi'], syn = ['-fsyntax-only'];
        var MAIN = 'int main(){return 0;}';
        // -fsyntax-only = chỉ parse header (không link): tách "clang không đọc nổi header" khỏi "wasm-ld không link nổi libc++".
        var cases = [
            ['parse <string>', '#include <string>\n' + MAIN, base.concat(syn)],
            ['parse <iostream>', '#include <iostream>\n' + MAIN, base.concat(syn)],
            ['parse <bits/stdc++.h>-tương-đương (algorithm+vector+map+iostream)', '#include <algorithm>\n#include <vector>\n#include <map>\n#include <iostream>\n' + MAIN, base.concat(syn)],
            ['dịch+link <vector>', '#include <vector>\nint main(){std::vector<int> v(3);return v.size()==3?0:1;}', base.concat(libs)],
            ['dịch+link <iostream>', '#include <iostream>\nint main(){std::cout<<"hi"<<std::endl;return 0;}', base.concat(libs)]
        ];
        for (var k = 0; k < cases.length; k++) {
            var nm = cases[k][0]; onLog('→ thử: ' + nm);
            try {
                var d2 = new env.sdk.Directory(); await d2.writeFile('t.cpp', cases[k][1]);
                t0 = Date.now();
                var r = await step(run({ args: cases[k][2].concat(cases[k][2].indexOf('-fsyntax-only') >= 0 ? ['/p/t.cpp'] : ['/p/t.cpp', '-o', '/p/t.wasm']), mount: { '/p': d2 } }), 60000, nm);
                onLog((r.ok ? '✔ ' : '✘ ') + nm + ': ' + (Date.now() - t0) + ' ms' + (r.ok ? '' : ' — ' + JSON.stringify(td(r.stderr || '').slice(0, 300))));
            } catch (e) { onLog('✘ ' + nm + ': ' + e.message + ' → dừng thăm dò (runtime có thể đã chết)'); break; }
        }
        return out;
    }
    root.CppWasm = { start: start, probe: probe, preload: preload, _cacheKey: cacheKey, _isolationReload: reloading };
})(window);
