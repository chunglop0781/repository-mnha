(function () {
    var P = JSON.parse(document.getElementById('payload').textContent);
    var $ = function (id) { return document.getElementById(id); };
    if (window.SqlDbPick && P.lang === 'sql') SqlDbPick.init(Object.assign({}, P, { dir: P.dbDir != null ? P.dbDir : P.dir }));
    var ed = $('editor'), gutter = $('gutter'), termOut = $('termOut'), inputRow = $('inputRow'), inputBox = $('inputBox');
    var info = $('termInfo'), dirty = $('dirty'), btnRun = $('btnRun'), btnStop = $('btnStop');
    var saved = P.content, sid = null, timer = null, since = 0, firstAuto = null;
    ed.value = P.content; ed.disabled = false;
    // Gấp/mở khối code (mọi ngôn ngữ trong foldKit.js: C++, Java, Python, SQL...; ngôn ngữ mới tự có): PHẢI gắn trước EditorKit. Khi đang gấp, ed.value chứa dòng thay thế → luôn lấy code thật bằng text().
    var fold = window.FoldKit ? FoldKit.attach(ed, gutter, { lang: P.lang, file: P.file }) : null;
    var bigText = null;      // file SQL lớn từ link: giữ đủ trong bộ nhớ, ô soạn chỉ hiện phần đầu
    var dbDir = P.dbDir != null ? P.dbDir : (P.dir || '');
    function text() { return bigText !== null ? bigText : fold ? fold.getText() : ed.value; }
    if (window.JavaSrcRoot && P.lang === 'java' && P.runnable) JavaSrcRoot.init(P, text);   // tab "Source Root" (như chọn database của SQL)
    if (window.JavaNavigator && P.lang === 'java' && P.runnable) JavaNavigator.init(text, function (line, name) {      // tab "Navigator": nhảy tới dòng khai báo
        if (fold) fold.unfoldAll();
        var rows = ed.value.split('\n'), start = 0;
        for (var i = 0; i < line - 1 && i < rows.length; i++) start += rows[i].length + 1;
        var col = Math.max(0, (rows[line - 1] || '').indexOf(name));
        ed.focus(); ed.setSelectionRange(start + col, start + col + name.length);
        ed.scrollTop = Math.max(0, (line - 4) * (parseFloat(getComputedStyle(ed).lineHeight) || 20)); gutter.scrollTop = ed.scrollTop;
    });
    if (P.contentUrl) {
        ed.value = 'Đang tải file lớn...';
        fetch(P.contentUrl).then(function (r) { if (!r.ok) throw new Error('lỗi ' + r.status); return r.text(); }).then(function (t) {
            bigText = saved = t.replace(/^\uFEFF/, '');
            ed.value = bigText.slice(0, 100000) + '\n\n-- ... (file lớn: chỉ hiện phần đầu, bấm Chạy sẽ chạy toàn bộ file)'; lines();
        }).catch(function (e) { ed.value = 'Không tải được file: ' + e.message + '. Hãy tải lại trang.'; });
    }
    if (P.online) ed.readOnly = true;      // code lấy từ link trên mạng: chỉ xem, không sửa (vẫn chạy được)
    function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
    function api(method, url, body) {
        return fetch(url, { method: method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) { var er = new Error(j.error || 'Lỗi'); er.wake = !!j.wake; throw er; } return j; }); });
    }
    function lines() { if (fold) { fold.refresh(); return; } var n = ed.value.split('\n').length, s = ''; for (var i = 1; i <= n; i++) s += i + '\n'; gutter.textContent = s; }
    ed.addEventListener('input', function () { lines(); dirty.classList.toggle('hidden', text() === saved); });
    ed.addEventListener('scroll', function () { gutter.scrollTop = ed.scrollTop; });
    // Tab/Shift+Tab, tự đóng ngoặc, Enter giữ độ thụt, Ctrl+/ chú thích — dùng chung mọi ngôn ngữ (public/js/editorKit.js)
    // Java: báo lỗi ngay khi đang gõ (dấu đỏ cạnh số dòng + gạch chân lượn sóng)
    if (P.lang === 'java' && !P.online && window.JavaLint) JavaLint.attach(ed, gutter, {
        text: text, file: P.file,
        dir: function () { return window.JavaSrcRoot ? JavaSrcRoot.chosenRel(P.dir) : (P.dir || ''); },
        strict: function () { return !!window.JavaSrcRoot && JavaSrcRoot.explicit(P.dir); },
        files: function () { return api('GET', '/code/java/siblings?java=1&dir=' + encodeURIComponent(window.JavaSrcRoot ? JavaSrcRoot.rootFor(P.dir) : '') + '&cur=' + encodeURIComponent(window.JavaSrcRoot ? JavaSrcRoot.chosenRel(P.dir) : (P.dir || ''))).then(function (j) { return j.files || []; }); },
        show: function (m) { $('info').textContent = m; }
    });
    var kit = window.EditorKit ? EditorKit.attach(ed, { lang: P.lang, file: P.file, readOnly: !!P.online }) : null;
    if ($('btnComment')) {
        if (!kit || !kit.canComment) $('btnComment').classList.add('hidden');
        else { $('btnComment').onmousedown = function (e) { e.preventDefault(); }; $('btnComment').onclick = function () { ed.focus(); if (fold) fold.beforeEdit(); kit.comment(); }; }
    }
    // Gợi ý code (public/js/codeHint.js): mặc định TẮT; emu8086 không có. Bật lần đầu mới tải các file cùng thư mục để biết lớp/bảng ở file khác.
    if (window.CodeHint && $('btnHint')) {
        var hintSources = [], hintLoaded = false;
        CodeHint.attach(ed, {
            lang: P.lang, file: P.file, button: $('btnHint'), sources: function () { return hintSources; },
            onEnable: function () {
                if (hintLoaded || !/^(java|cpp|python|sql)$/.test(P.lang)) return;
                hintLoaded = true;
                api('GET', '/code/' + P.lang + '/siblings?hint=1&dir=' + encodeURIComponent(P.dir || '') + '&file=' + encodeURIComponent(P.file || ''))
                    .then(function (j) { hintSources = (j.files || []).map(function (f) { return f.content; }); })
                    .catch(function () { hintLoaded = false; });
            }
        });
    }
    ['btnFoldAll', 'btnUnfoldAll'].forEach(function (id) {
        var b = $(id); if (!b) return;
        if (!fold) { b.classList.add('hidden'); return; }
        b.onmousedown = function (e) { e.preventDefault(); };
        b.onclick = function () { if (id === 'btnFoldAll') fold.foldAll(); else fold.unfoldAll(); ed.focus(); };
    });
    ed.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
        if (e.key === 'F5') { e.preventDefault(); run(); }
    });
    lines();

    function save() {
        if (P.online) return Promise.resolve();      // code trên mạng không lưu vào thư mục của tôi
        var code = text();
        return (code.length > 1024 * 1024 ? window.MnhaBigSave(P.lang, P.dir, P.file, code) : api('POST', '/code/' + P.lang + '/save', { dir: P.dir, file: P.file, content: code })).then(function () { saved = text(); dirty.classList.add('hidden'); info.innerHTML = '<span class="ok">Đã lưu lên GitHub.</span>'; }).catch(function (e) { info.innerHTML = '<span class="bad">Lưu lỗi: ' + esc(e.message) + '</span>'; throw e; });
    }
    if ($('btnSave')) $('btnSave').onclick = function () { save().catch(function () { }); };

    // ---------- sao chép link GitHub để chia sẻ ----------
    var btnCopy = $('btnCopyLink'), ghLink = $('ghLink');
    if (btnCopy && ghLink) btnCopy.onclick = function () {
        var url = ghLink.href;
        function done(ok) { btnCopy.textContent = ok ? 'Đã sao chép ✓' : 'Chọn & copy thủ công'; setTimeout(function () { btnCopy.textContent = 'Sao chép'; }, 1800); }
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(function () { done(true); }, function () { done(false); });
        else { var t = document.createElement('textarea'); t.value = url; document.body.appendChild(t); t.select(); var ok = false; try { ok = document.execCommand('copy'); } catch (e) { } document.body.removeChild(t); done(ok); }
    };

    // ---------- chạy ----------
    function setRunning(on) { if (!btnRun) return; btnRun.classList.toggle('hidden', on); btnStop.classList.toggle('hidden', !on); }
    // ---------- C++ chạy trong trình duyệt (clang WebAssembly) khi máy chủ không có g++ ----------
    var wasmRun = null, wasmInputs = [], wasmConsole = '';
    var browserCpp = P.lang === 'cpp' && P.cppMode === 'browser' && (window.CppJs || window.CppWasm);
    function wasmOut(text, kind) {
        wasmConsole += text;
        if (/\x1b\[2J/.test(text)) { termOut.textContent = ''; text = text.slice(text.lastIndexOf('\x1b[2J') + 4); }
        text = text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '');
        var sp = document.createElement('span'); if (kind === 'err') sp.className = 't-err'; else if (kind === 'in') sp.className = 't-in'; sp.textContent = text; termOut.appendChild(sp);
    }
    // Code có dùng file ngoài không? (bỏ comment trước khi dò để dòng // freopen(...) bị tắt không làm chậm lần chạy)
    function needsSiblingFiles(src) {
        var t = String(src || '').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
        return /#\s*include\s*"/.test(t) || /\b(freopen|fopen|ifstream|ofstream|fstream|ifstream)\b/.test(t);
    }
    // QUY TẮC: MỌI lệnh chạy (cpp/java/python/sql/asm, chạy ở trình duyệt hay máy chủ) phải hiện số giây chạy ở dòng "Chạy xong" và gửi durationMs/runMs lên lịch sử. Ngôn ngữ mới thêm sau cũng phải làm vậy.
    function secTag(ms) { return ms != null && isFinite(Number(ms)) ? ', ' + fmtMs(Number(ms)) : ''; }
    function fmtMs(ms) { return ms < 1000 ? (ms < 10 ? Math.round(ms * 10) / 10 : Math.round(ms)) + ' ms' : (ms / 1000).toFixed(2) + ' s'; }
    function runBrowser() {
        if (wasmRun) return;
        termOut.textContent = ''; $('outFiles').innerHTML = ''; wasmInputs = []; wasmConsole = ''; setRunning(true);
        info.textContent = 'Đang chuẩn bị...';
        // Lưu GitHub chạy SONG SONG (không chặn việc bắt đầu chạy — code chạy ngay trong trình duyệt, không cần bản đã lưu).
        // Gọi /siblings chỉ khi code thật sự cần file khác (#include "..." / freopen / fopen / ifstream / ofstream); chương trình thuần cin/cout chạy ngay, không chờ mạng.
        if (text() !== saved) save().catch(function () { });
        var src0 = text();
        var needFiles = !!P.online || needsSiblingFiles(src0);
        (needFiles
            // file cùng thư mục: .txt + header #include (code của tôi: thư mục của tôi; code trên mạng: cùng thư mục trong repo GitHub/GitLab)
            ? api('POST', '/code/cpp/siblings', { dir: P.dir, file: P.file, code: src0, online: P.online || undefined }).catch(function (e) { info.innerHTML = '<span class=\"bad\">Không nạp được file cùng thư mục: ' + esc(e.message) + '</span>'; return { files: [] }; })
            : Promise.resolve({ files: [] })
        ).then(function (j) {
            var code = text();
            warnMissing(j.missing);
            wasmRun = (window.CppJs || window.CppWasm).start({
                code: code, files: j.files || [], fileName: P.file, onOut: wasmOut,
                onStatus: function (m) { info.textContent = m; },
                onCompiled: function () { showInput(true, 'line'); }
            });
            wasmRun.done.then(function (r) {
                wasmRun = null; setRunning(false); showInput(false);
                var ok = r.status === 'finished' && !r.error;
                info.innerHTML = (ok ? '<span class="ok">Chạy xong (mã thoát ' + r.exitCode + ')' + (r.runMs != null ? ', ' + fmtMs(r.runMs) : '') + '.</span>' : '<span class="bad">' + esc(r.error || r.status) + '</span>') + ' <span id="sv">Đang lưu kết quả lên GitHub...</span>';
                renderOutFiles(r.files);
                api('POST', '/code/cpp/client-result', { file: P.file, dir: P.dir, origin: P.online || undefined, source: code, console: wasmConsole, inputs: wasmInputs, exitCode: r.exitCode, error: r.error, files: r.files, durationMs: r.durationMs, runMs: r.runMs, waitMs: r.waitMs, steps: r.steps })
                    .then(function (x) { $('sv').innerHTML = 'Đã lưu: ' + esc(x.saved) + autoNote(x.autoSaved); loadHistory(); })
                    .catch(function (e) { var sv = $('sv'); if (sv) sv.innerHTML = '<span class="bad">Lưu kết quả lỗi: ' + esc(e.message) + '</span>'; });
            });
        });
    }
    // Runner C++ (Render gói free) có thể đang ngủ → tự thử lại cho tới khi chạy được. Mỗi lúc chỉ 1 yêu cầu,
    // giãn dần khoảng cách, tối đa ~3 phút, nút Dừng hủy ngay. (Máy chủ thăm dò /health trước nên không tạo phiên chạy thừa.)
    var cancelWake = false, wakeTimer = null;
    function startWithWake(body) {
        var t0 = Date.now(), n = 0;
        return new Promise(function (resolve, reject) {
            (function attempt() {
                if (cancelWake) return reject(new Error('Đã hủy.'));
                n++;
                api('POST', '/code/' + P.lang + '/run', body).then(resolve).catch(function (e) {
                    if (!e.wake || cancelWake) return reject(e);
                    var el = Math.round((Date.now() - t0) / 1000);
                    if (el > 180) return reject(new Error('Máy chạy code không phản hồi sau 3 phút. Kiểm tra dịch vụ runner trên Render rồi thử lại.'));
                    info.innerHTML = '<span class="ok">Máy chạy code đang thức dậy (Render gói miễn phí) — tự thử lại, đã chờ ' + el + ' giây, thường mất 30–60 giây...</span>';
                    wakeTimer = setTimeout(attempt, Math.min(3000 + n * 1000, 8000));
                });
            })();
        });
    }
    // Mở trang C++ → đánh thức runner sớm (thưa dần, dừng ngay khi sẵn sàng hoặc sau 6 lần)
    if (P.lang === 'cpp' && P.cppMode === 'server') {
        var warmTries = 0;
        (function warm() {
            if (document.hidden && warmTries) return void setTimeout(warm, 15000);
            if (++warmTries > 6) return;
            fetch('/code/cpp/warmup', { headers: { Accept: 'application/json' } }).then(function (r) { return r.json(); })
                .then(function (j) { if (!j.ready) setTimeout(warm, 10000); }).catch(function () { setTimeout(warm, 15000); });
        })();
    }
    function warnMissing(list) {      // #include "..." mà không tìm thấy file cùng thư mục
        if (!list || !list.length) return;
        termOut.insertAdjacentHTML('afterbegin', '<div class="t-err">[Không tìm thấy file include cùng thư mục: ' + list.map(esc).join(', ') + '. Kiểm tra tên (phân biệt HOA/thường), đúng nhánh, repo công khai và file nằm cạnh file đang chạy.]</div>');
    }
    // ---------- emu8086 chạy NGAY TRONG TRÌNH DUYỆT (public: /code/emu8086/engine.js → window.Emu8086) ----------
    // Mỗi người có máy ảo riêng trong tab của mình: không có phiên trên máy chủ nên nhiều người chạy cùng lúc thoải mái (Vercel nhiều instance cũng không làm mất phiên).
    var browserEmu = P.lang === 'emu8086' && !!window.Emu8086, emuRun = null;
    function emuDraw(r) {
        var m = r.m; if (!m) return;
        var snap = m.snapshot(), w = m.status === 'waiting' ? m.waiting : null;
        var v = { status: r.finished ? 'finished' : 'running', waiting: !!w, waitMode: w ? w.mode : null, screen: snap.screen, cursor: snap.cursor, regs: snap.regs, flags: snap.flags };
        renderScreen(v); renderRegs(v); r.lastDraw = Date.now();
        if (!r.finished) {
            showInput(!!w, v.waitMode);
            info.textContent = w ? (w.mode === 'char' ? 'Đang chờ phím — gõ trực tiếp vào màn hình đen (Enter = xuống dòng).' : 'Chương trình đang chờ bạn nhập...') : 'Đang chạy...';
        }
    }
    function emuPump(r) {
        if (r.finished || r.pumping) return;
        r.pumping = true;
        (function tick() {
            if (r.finished) { r.pumping = false; return; }
            var m = r.m;
            // Lát chạy tự chỉnh ≈ 12ms (PerfKit.nextBatch) và nhường bằng MessageChannel: không bị khoá ≥ 4ms của setTimeout(0)
            // (Chrome/Safari) nên vòng lặp nặng chạy nhanh hơn mà ô nhập/nút Dừng vẫn mượt. Không có PerfKit → như cũ (100000 lệnh).
            var PKit = window.PerfKit, t0 = PKit ? performance.now() : 0;
            var st = m.run(PKit ? (r.batch || (r.batch = 20000)) : 100000);
            if (PKit) r.batch = PKit.nextBatch(r.batch, performance.now() - t0);
            if (st === 'running') { if (Date.now() - r.lastDraw > 80) emuDraw(r); return void (PKit ? PKit.yieldNow(tick) : setTimeout(tick, 0)); }
            r.pumping = false;
            if (st === 'halted' || st === 'error') emuFinish(r); else emuDraw(r);
        })();
    }
    function emuSend(r, text) {
        if (!r || !r.m || r.finished) return false;
        var w = r.m.waiting, t = String(text).slice(0, 2000);
        if (w && w.mode === 'line') r.m.feed(t + '\r'); else r.m.feed(t === '' ? '\r' : t);
        emuPump(r); return true;
    }
    function emuFinish(r) {
        if (r.finished) return;
        r.finished = true; if (emuRun === r) emuRun = null;
        var m = r.m, snap = m ? m.snapshot() : null;
        if (m && m.error && !r.error) r.error = m.error;
        if (m) emuDraw(r);
        if (r.asmErrors) termOut.innerHTML = r.asmErrors.map(function (e) { return '<div class="t-err">Dòng ' + e.line + ': ' + esc(e.message) + '</div>'; }).join('');
        setRunning(false); showInput(false);
        var code = r.code, exit = snap ? snap.exitCode : null;
        info.innerHTML = (r.error ? '<span class="bad">' + esc(r.error) + '</span>' : '<span class="ok">Chạy xong' + (exit != null ? ' (mã thoát ' + exit + ')' : '') + secTag(Date.now() - r.startedAt) + '.</span>') + ' <span id="sv">Đang lưu kết quả lên GitHub...</span>';
        api('POST', '/code/emu8086/client-result', {
            file: P.file, dir: P.dir, origin: P.online || undefined, source: code, console: m ? m.screen.raw : '', screen: snap ? snap.screen : [], inputs: m ? m.inputLog : [],
            regs: snap ? snap.regs : null, flags: snap ? snap.flags : null, steps: snap ? snap.steps : 0, exitCode: exit, error: r.error, asmErrors: r.asmErrors || [],
            startedAt: new Date(r.startedAt).toISOString(), durationMs: Date.now() - r.startedAt
        }).then(function (x) { var sv = $('sv'); if (sv) sv.innerHTML = 'Đã lưu: ' + esc(x.saved); loadHistory(); })
            .catch(function (e) { var sv = $('sv'); if (sv) sv.innerHTML = '<span class="bad">Lưu kết quả lỗi: ' + esc(e.message) + '</span>'; });
    }
    function runEmuBrowser() {
        if (emuRun) return;
        termOut.textContent = ''; $('outFiles').innerHTML = ''; info.textContent = 'Đang khởi động...'; setRunning(true); showInput(false);
        var r = { m: null, code: '', finished: false, pumping: false, error: null, asmErrors: null, startedAt: Date.now(), lastDraw: 0 };
        emuRun = r;
        (text() !== saved ? save().catch(function () { }) : Promise.resolve()).then(function () {
            if (r.finished) return;
            r.code = text(); r.startedAt = Date.now();
            try { r.m = new Emu8086.Machine(r.code); }
            catch (e) {
                if (e && e.errors) { r.asmErrors = e.errors; r.error = 'Lỗi dịch hợp ngữ'; } else r.error = 'Lỗi: ' + (e && e.message);
                return emuFinish(r);
            }
            emuDraw(r); emuPump(r); term.focus();
        });
    }
    function emuStop() {
        var r = emuRun; if (!r) return;
        if (r.m) r.m.fault('Đã dừng bởi người dùng.');
        r.error = 'Đã dừng bởi người dùng.';
        if (!r.code) r.code = text();
        emuFinish(r);
    }
    var sqlGrid = window.SqlGrid && window.SqlGrid.grid, sqlTextToTables = window.SqlGrid && window.SqlGrid.fromText;   // dùng chung với trang lịch sử (public/js/sqlGrid.js)
    function sqlEngine() { var s = $('sqlEngine'); return s ? s.value : 'mysql'; }
    // Tên bộ chạy SQL ghi vào lịch sử (trang SQL không nạp compiler/latest/index.js)
    function sqlCompilerName(e) { return e === 'sqlite' ? 'SQLite (WebAssembly)' : e === 'mssql' ? 'SQL Server (SSMS) mô phỏng' : 'MySQL Workbench (engine MNHA)'; }
    var pickWarn = '', srcRun = null, srcSupply = null, srcConsoleIn = [];   // Java/Python: nhập dữ liệu ngay ở khung kết quả (như C++)
    function runSourceJs() {
        if (!P.runnable || !window.SourceJs || (P.contentUrl && bigText === null)) return;
        if (P.lang === 'java' && !P.online) return loadJavaThenRun();
        if (P.lang === 'java' && P.javaOnline) return runSourceJsNow(P.javaOnline);
        if (P.lang !== 'sql' || !window.SqlDb || !window.SqlJs) return runSourceJsNow();
        // SQL: khôi phục database từ GitHub (codes/sql-db, CSV) rồi mới chạy; không lấy được thì KHÔNG chạy (tránh ghi đè database bằng bản rỗng)
        termOut.textContent = ''; $('outFiles').innerHTML = ''; setRunning(true); info.textContent = 'Đang khôi phục database từ codes/sql-db...';
        (window.SqlDbPick ? SqlDbPick.load() : SqlDb.load(dbDir, P.file).then(function (state) { return { state: state, warnings: [] }; })).then(function (m) {
            SqlJs.useDatabase((dbDir || 'root') + '/' + (P.file || 'main.sql'));
            if (m.state) SqlJs.importState(m.state);
            pickWarn = (m.warnings || []).join(' ');
            runSourceJsNow();
        }).catch(function (e) { setRunning(false); info.innerHTML = '<span class="bad">Không khôi phục được database: ' + esc(e.message) + ' — chưa chạy để khỏi mất dữ liệu.</span>'; });
    }
    // Java: lấy mọi file .java dưới Source Root rồi mới dịch/chạy (như SQL khôi phục database). Thời gian lấy file KHÔNG tính vào thời gian chạy.
    function loadJavaThenRun() {
        var base = window.JavaSrcRoot ? JavaSrcRoot.rootFor(P.dir) : '';
        var cur = window.JavaSrcRoot ? JavaSrcRoot.chosenRel(P.dir) : (P.dir || '');
        termOut.textContent = ''; $('outFiles').innerHTML = ''; setRunning(true); info.textContent = 'Đang lấy các file .java trong package...';
        api('GET', '/code/java/siblings?java=1&dir=' + encodeURIComponent(base) + '&cur=' + encodeURIComponent(cur))
            .then(function (j) { return { files: j.files || [], note: j.truncated ? 'Chỉ nạp được một phần file .java (quá nhiều/quá lớn).' : '' }; })
            .catch(function (e) { return { files: [], note: 'Không lấy được các file .java khác: ' + e.message }; })
            .then(runSourceJsNow);
    }
    // Lỗi xảy ra TRƯỚC khi chạy (lỗi biên dịch, bị chặn tràn bộ nhớ...) cũng phải vào lịch sử như mọi lần chạy khác.
    function saveFailedRun(source, message, consoleText, compiler) {
        var el = $('sv'); if (!el) { info.insertAdjacentHTML('beforeend', ' <span id="sv">Đang lưu lịch sử...</span>'); el = $('sv'); }
        return api('POST', '/code/' + P.lang + '/client-result', { file: P.file, dir: P.dir, source: String(source || '').slice(0, 200 * 1024), console: String(consoleText == null ? message : consoleText).slice(0, 1024 * 1024), error: String(message || 'Có lỗi khi chạy').slice(0, 2000), durationMs: 0, exitCode: 1, compiler: compiler })
            .then(function (x) { var e = $('sv'); if (e) e.textContent = 'Đã lưu: ' + x.saved; loadHistory(); })
            .catch(function (er) { var e = $('sv'); if (e) e.textContent = 'Lưu lịch sử lỗi: ' + er.message; });
    }
    function runSourceJsNow(javaSrc) {
        termOut.textContent = ''; $('outFiles').innerHTML = ''; setRunning(true); info.textContent = 'Đang dịch mã nguồn sang JavaScript và chạy...';
        var source = text(); if (source !== saved) save().catch(function () {});
        var intermediate = null;
        var latestJava = P.lang === 'java' && !P.online && window.LatestCompilers && LatestCompilers.engine() !== 'js';
        var cpython = P.lang === 'python' && !P.online && window.LatestCompilers && LatestCompilers.pyEngine() === 'pyodide';
        if (!latestJava && !cpython && (P.lang === 'java' || P.lang === 'python')) {
            try { intermediate = SourceJs.compileIntermediate(P.lang, source, { dir: javaSrc && javaSrc.dir !== undefined ? javaSrc.dir : P.lang === 'java' && window.JavaSrcRoot ? JavaSrcRoot.chosenRel(P.dir) : (P.dir || ''), file: P.file || '', strictPackage: P.lang === 'java' && !P.online && !!window.JavaSrcRoot && JavaSrcRoot.explicit(P.dir), files: javaSrc ? javaSrc.files : undefined }); }
            catch (e) { var em = (javaSrc && javaSrc.note ? javaSrc.note + '\n' : '') + e.message; termOut.textContent = em; setRunning(false); info.innerHTML = '<span class="bad">Lỗi biên dịch.</span>'; saveFailedRun(source, em, em, window.LatestCompilers && LatestCompilers.compilerName(P.lang, false)); return; }
            var panels = '';
            if (intermediate.warnings && intermediate.warnings.length) panels += '<details open><summary>Cảnh báo tương thích (' + intermediate.warnings.length + ')</summary><pre data-output-warnings></pre></details>';
            $('outFiles').innerHTML = panels;
            var warnEl = $('outFiles').querySelector('[data-output-warnings]'); if (warnEl) warnEl.textContent = intermediate.warnings.join('\n');
        } else if (P.lang === 'sql') {
            var _eng = sqlEngine();
            $('outFiles').innerHTML = '<details open><summary>SQL engine</summary><pre>' + (_eng === 'sqlite'
                ? 'SQLite (WebAssembly). Database được khôi phục từ GitHub trước khi chạy và lưu lại (CSV) ở codes/sql-db/, dùng chung với MySQL Workbench. Cú pháp riêng của MySQL sẽ báo lỗi.'
                : (_eng === 'mssql'
                    ? 'SQL Server (SSMS / T-SQL) MÔ PHỎNG trên SQLite, không phải SQL Server thật. Hỗ trợ GO, biến, IF/WHILE, TRY…CATCH, giao dịch, cursor, procedure/function/trigger/view, MERGE, PIVOT, ROLLUP/CUBE, JSON, hàm SQL Server 2022. View hệ thống, DBCC và quyền chỉ mô phỏng một phần. Database được khôi phục từ GitHub trước khi chạy và lưu lại (CSV) ở codes/sql-db/.'
                    : 'MySQL Workbench (chế độ cú pháp MySQL trên engine MNHA, không phải MySQL Server thật). Hỗ trợ DELIMITER, stored procedure, function, trigger và khoá ngoại ở mức cơ bản. Database được khôi phục từ GitHub trước khi chạy và lưu lại (CSV) ở codes/sql-db/.')) + '</pre></details>';
        }
        var output = '', sqlTables = [];
        var compiler = P.lang === 'sql' ? sqlCompilerName(window.SqlEngines ? sqlEngine() : 'mysql') : window.LatestCompilers ? LatestCompilers.compilerName(P.lang, latestJava || cpython) : undefined;
        var reports = ((javaSrc && javaSrc.note) ? [javaSrc.note] : []).concat((intermediate && intermediate.fileReports) || []);
        if (reports.length) {
            var head = reports.join('\n\n') + '\n\n----- KẾT QUẢ CHẠY PACKAGE -----\n';
            var hs = document.createElement('span'); hs.className = 't-err'; hs.textContent = head; termOut.appendChild(hs); output += head;
        }
        var engine = P.lang === 'sql' && window.SqlEngines ? sqlEngine() : null;
        var runner = engine ? function (o) { window.SqlEngines.run(engine, o); } : latestJava ? function (o) {
            return LatestCompilers.java(o, javaSrc && javaSrc.files ? { files: javaSrc.files, dir: window.JavaSrcRoot ? JavaSrcRoot.chosenRel(P.dir) : (P.dir || '') } : null, P.file);
        } : cpython ? function (o) { return LatestCompilers.python(o, P.file); } : window.SourceJs.run;
        srcConsoleIn = []; inputQueue = []; srcRun = runner({ lang: P.lang, source: source, compiled: intermediate, log: function (t, kind, extra) { output += t; if (extra && extra.sql && extra.sql.length) { extra.sql.forEach(function (rs) { sqlTables.push({ columns: rs.columns, values: rs.values.map(function (r) { return r.map(function (x) { return x == null || typeof x === 'number' ? x : String(x); }); }) }); termOut.appendChild(sqlGrid(rs)); }); return; } var span = document.createElement('span'); if (kind === 'err') span.className = 't-err'; else if (kind === 'in') span.className = 't-in'; span.textContent = t; if (kind === 'in') srcConsoleIn.push(t); termOut.appendChild(span); },
            needInput: function (req, supply) {
                if (inputQueue.length) { var next = inputQueue.shift(); setTimeout(function () { supply(next); }, 0); return; }      // còn dòng đã dán → dùng tiếp, không hỏi lại
                srcSupply = supply; showInput(true, 'line'); info.textContent = 'Chương trình đang chờ bạn nhập...'; inputBox.focus(); }, done: function (r) {
            srcSupply = null; inputQueue = []; showInput(false);
            setRunning(false); info.innerHTML = (r.ok ? '<span class="ok">Chạy xong' + secTag(r.durationMs) + '.</span>' : '<span class="bad">' + esc(r.error || 'Có lỗi khi chạy') + '</span>') + ' <span id="sv">Đang lưu lịch sử...</span>' ;
            if (P.lang === 'sql' && r.ok && window.SqlDb && window.SqlJs) {
                info.insertAdjacentHTML('beforeend', ' <span id="dbsv">Đang lưu database...</span>');
                (window.SqlDbPick ? SqlDbPick.save(SqlJs.exportState()) : SqlDb.save(dbDir, P.file, SqlJs.exportState()).then(function (x) { return { text: x.saved ? (x.removed ? 'Database trống → đã xoá khỏi codes/sql-db.' : 'Đã lưu database (CSV) ở codes/sql-db.') : 'Database không đổi.' }; }))
                  .then(function (x) { var el = $('dbsv'); if (el) { el.textContent = x.text + (pickWarn ? ' ' + pickWarn : ''); if (x.bad) el.className = 'bad'; } })
                  .catch(function (e) { var el = $('dbsv'); if (el) el.innerHTML = '<span class="bad">Lưu database lỗi: ' + esc(e.message) + '</span>'; });
            }
            api('POST', '/code/' + P.lang + '/client-result', { file: P.file, dir: P.dir, source: source.slice(0, 200 * 1024), compiler: compiler, console: output.slice(0, 1024 * 1024), tables: sqlTables.length ? sqlTables : undefined, inputs: srcRun && srcRun.inputs && srcRun.inputs.length ? srcRun.inputs : undefined, error: r.error || null, durationMs: r.durationMs, exitCode: r.ok ? 0 : 1 })
              .then(function (x) { var el=$('sv'); if(el) el.textContent='Đã lưu: '+x.saved; loadHistory(); }).catch(function(e){var el=$('sv');if(el)el.textContent='Lưu lịch sử lỗi: '+e.message;});
        }});
    }
    // Quét code trước khi chạy: có lệnh chắc chắn gây TRÀN BỘ NHỚ thì KHÔNG chạy, báo luôn (memScan.js).
    function memBlocked() {
        if (!window.MemScan || !/^(cpp|java|python)$/.test(P.lang)) return false;
        var r = window.MemScan.scan(P.lang, text()); if (!r) return false;
        termOut.textContent = ''; $('outFiles').innerHTML = '';
        var sp = document.createElement('span'); sp.className = 't-err'; sp.textContent = window.MemScan.message(r) + '\n'; termOut.appendChild(sp);
        info.innerHTML = '<span class="bad">Tràn bộ nhớ — dòng ' + r.line + ' (không chạy code)</span>';
        var mm = window.MemScan.message(r); saveFailedRun(text(), mm, mm + '\n', 'Chưa dịch (bị chặn do tràn bộ nhớ)');
        return true;
    }
    function run() {
        if (memBlocked()) return;
        if (P.lang === 'java' || P.lang === 'python' || P.lang === 'sql') return runSourceJs();
        if (browserEmu) return P.runnable ? runEmuBrowser() : undefined;
        if (browserCpp) return P.runnable ? runBrowser() : undefined;
        if (!P.runnable || sid) return;
        termOut.textContent = ''; info.textContent = 'Đang khởi động...'; $('outFiles').innerHTML = ''; since = 0; showInput(false);
        setRunning(true);
        cancelWake = false;
        (text() !== saved ? save().catch(function () { }) : Promise.resolve()).then(function () {
            return startWithWake(P.online ? { online: P.online } : { dir: P.dir, file: P.file, content: text() });
        }).then(function (j) { sid = j.sid; poll(); if (isEmu) term.focus(); warnMissing(j.missing); }).catch(function (e) { info.innerHTML = '<span class="bad">' + esc(e.message) + '</span>'; setRunning(false); });
    }
    if (btnRun) btnRun.onclick = run;
    if ($('btnCompile')) $('btnCompile').onclick = function () {
        if (browserEmu) {
            try {
                var res = Emu8086.assemble(text());
                termOut.textContent = '';
                info.innerHTML = '<span class="ok">Compile thành công — không có lỗi (' + res.instructions.length + ' lệnh). Bấm Emulate để chạy.</span>';
            } catch (e) {
                var errs = (e && e.errors) ? e.errors : [{ line: 1, message: e && e.message || String(e) }];
                termOut.innerHTML = errs.map(function (er) { return '<div class="t-err">Dòng ' + er.line + ': ' + esc(er.message) + '</div>'; }).join('');
                info.innerHTML = '<span class="bad">Có ' + errs.length + ' lỗi.</span>';
            }
            return;
        }
        info.textContent = 'Đang dịch...';
        api('POST', '/code/emu8086/compile', { content: text() }).then(function (j) {
            if (j.ok) { termOut.textContent = ''; info.innerHTML = '<span class="ok">Compile thành công — không có lỗi' + (j.instructions != null ? ' (' + j.instructions + ' lệnh)' : '') + '. Bấm Emulate để chạy.</span>'; }
            else { termOut.innerHTML = j.errors.map(function (e) { return '<div class="t-err">Dòng ' + e.line + ': ' + esc(e.message) + '</div>'; }).join(''); info.innerHTML = '<span class="bad">Có ' + j.errors.length + ' lỗi.</span>'; }
        }).catch(function (e) { info.innerHTML = '<span class="bad">' + esc(e.message) + '</span>'; });
    };
    if (btnStop) btnStop.onclick = function () { if (srcRun && srcRun.stop && (P.lang === 'java' || P.lang === 'python')) { srcSupply = null; showInput(false); srcRun.stop(); return; } if (emuRun) { emuStop(); return; } if (wasmRun) { wasmRun.stop(); return; } if (!sid) { cancelWake = true; clearTimeout(wakeTimer); info.textContent = 'Đã hủy.'; setRunning(false); return; } if (sid) api('POST', '/code/session/' + sid + '/stop').catch(function () { }); };

    var isEmu = P.lang === 'emu8086', term = $('term'), keyQ = Promise.resolve(), inputQueue = [];
    // emu8086: gõ phím thẳng vào màn hình (mỗi phím gửi ngay, Enter = mã 13) — giống console thật.
    // Chỉ khi chương trình dùng INT 21h/AH=0Ah (nhập cả dòng) mới hiện ô nhập dòng.
    function showInput(on, mode) {
        var form = on && !(isEmu && mode === 'char');
        inputRow.classList.toggle('hidden', !form);
        if (form) { $('inputPrompt').textContent = mode === 'char' ? 'ký tự ›' : '›'; inputBox.focus(); }
        else if (on && isEmu) term.focus();
        hint();
    }
    function sendKey(t) {
        if (emuRun) { emuSend(emuRun, t); return; }
        if (!sid) return;
        var id = sid;
        keyQ = keyQ.then(function () { return api('POST', '/code/session/' + id + '/input', { text: t }); }).catch(function () { });
    }
    if (isEmu) {
        term.addEventListener('keydown', function (e) {
            if ((!sid && !emuRun) || e.ctrlKey || e.metaKey || e.altKey || !inputRow.classList.contains('hidden')) return;
            var t = null;
            if (e.key === 'Enter') t = '\r'; else if (e.key === 'Backspace') t = '\b'; else if (e.key.length === 1) t = e.key;
            if (t === null) return;
            e.preventDefault(); sendKey(t);
        });
        term.addEventListener('paste', function (e) {
            if ((!sid && !emuRun) || !inputRow.classList.contains('hidden')) return;
            e.preventDefault(); var x = (e.clipboardData || window.clipboardData).getData('text'); x.split(/\r\n|\n|\r/).forEach(function (l, i, a) { if (l) sendKey(l); if (i < a.length - 1) sendKey('\r'); });
        });
        term.addEventListener('click', function () { if (inputRow.classList.contains('hidden')) term.focus(); });
    }
    function renderScreen(v) {
        var rows = (v.screen || []).slice(), cur = v.status !== 'finished' && v.cursor;
        if (cur) while (rows.length <= cur.r) rows.push('');
        termOut.innerHTML = rows.map(function (l, r) {
            if (!cur || r !== cur.r) return esc(l);
            while (l.length < cur.c) l += ' ';
            return esc(l.slice(0, cur.c)) + '<span class="cur">' + (esc(l.charAt(cur.c)) || ' ') + '</span>' + esc(l.slice(cur.c + 1));
        }).join('\n');
    }
    var eofBtn = $('eofBtn');
    function sendEof() { if (srcSupply) { var sp = srcSupply; srcSupply = null; showInput(false); info.textContent = 'Đang chạy...'; sp(null); return; } if (wasmRun && wasmRun.endInput) { wasmOut('^D (EOF)\n', 'in'); wasmRun.endInput(); } }
    if (eofBtn) { if (isEmu) eofBtn.classList.add('hidden'); eofBtn.addEventListener('click', sendEof); }
    inputBox.addEventListener('keydown', function (e) { if (e.ctrlKey && (e.key === 'd' || e.key === 'D') && (wasmRun || srcSupply)) { e.preventDefault(); sendEof(); } });
    // Ô nhập nhiều dòng (C++/Java/Python): Enter = xuống dòng, Enter trên dòng trống (Enter 2 lần) = gửi cả khối. Emu8086 giữ Enter = gửi.
    function growInput() { inputBox.rows = Math.min(8, inputBox.value.split('\n').length); hint(); }
    // thông báo dưới ô nhập: cho biết còn phải nhấn Enter nữa thì dữ liệu mới được gửi
    function hint() {
        var h = $('inputHint'); if (!h) return;
        var v = inputBox.value, ready = /\n$/.test(v), n = v.replace(/\n+$/, '').split('\n').length;
        h.classList.toggle('hidden', isEmu || inputRow.classList.contains('hidden'));
        h.classList.toggle('ready', ready);
        h.textContent = ready ? '👉 Nhấn Enter lần nữa để gửi ' + n + ' dòng và chạy tiếp'
            : v ? 'Nhấn Enter để xuống dòng, rồi Enter lần nữa để chạy tiếp' : 'Gõ hoặc dán dữ liệu · Enter 2 lần để chạy tiếp';
    }
    function takeInput() { var v = inputBox.value; inputBox.value = ''; growInput(); return v; }
    function takeLines() { return takeInput().replace(/\r/g, '').replace(/\n+$/, '').split('\n'); }
    inputBox.addEventListener('input', growInput);
    inputBox.addEventListener('keyup', hint);
    inputBox.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
        var v = inputBox.value, atEnd = inputBox.selectionStart === v.length && inputBox.selectionEnd === v.length;
        if (!isEmu && !e.ctrlKey && !e.metaKey && !(atEnd && /\n$/.test(v))) return;      // Enter lần 1: để ô nhập tự xuống dòng
        e.preventDefault();
        inputRow.dispatchEvent(new Event('submit', { cancelable: true }));
    });
    inputRow.addEventListener('submit', function (e) {
        e.preventDefault();
        if (srcSupply) { var ls = takeLines(), sp = srcSupply; inputQueue = ls.slice(1); srcSupply = null; showInput(false); info.textContent = 'Đang chạy...'; sp(ls[0]); return; }
        if (wasmRun) { var wl = takeLines(), all = wl.join('\n') + '\n'; wl.forEach(function (l) { wasmInputs.push(l); }); wasmOut(all, 'in'); wasmRun.send(all); return; }
        if (emuRun) { var et = takeInput(); showInput(false); emuSend(emuRun, et); return; }
        if (!sid) return;
        var id = sid, rows = isEmu ? [takeInput()] : takeLines(); showInput(false);
        rows.forEach(function (t) {      // gửi lần lượt từng dòng, đúng thứ tự
            keyQ = keyQ.then(function () { return api('POST', '/code/session/' + id + '/input', { text: t }); }).catch(function (er) { info.innerHTML = '<span class="bad">' + esc(er.message) + '</span>'; });
        });
    });

    function renderRegs(v) {
        var box = $('emuRegs'); if (!box || !v.regs) return;
        var h = ''; ['AX', 'BX', 'CX', 'DX', 'SI', 'DI', 'BP', 'SP', 'CS', 'DS', 'ES', 'SS', 'IP'].forEach(function (k) { h += '<div><b>' + k + '</b> ' + v.regs[k] + 'h</div>'; });
        h += '<div style="grid-column:1/-1">'; Object.keys(v.flags).forEach(function (k) { h += '<span class="' + (v.flags[k] ? 'fl-on' : 'fl-off') + '">' + k + '=' + v.flags[k] + '</span> '; }); h += '</div>';
        box.innerHTML = h;
    }
    // code xem trên mạng: file chương trình ghi ra (output.txt...) được máy chủ tự lưu vào codes/cpp/tren-mang/
    function autoNote(a) {
        if (!a) return '';
        var h = '';
        if (a.saved && a.saved.length) h += ' <span class="ok">Đã tự tạo trong codes/' + esc(P.lang) + '/: ' + a.saved.map(esc).join(', ') + '.</span>';
        if (a.skipped && a.skipped.length) h += ' <span class="bad">Không lưu được: ' + a.skipped.map(function (k) { return esc(k.name) + ' (' + esc(k.reason) + ')'; }).join('; ') + '.</span>';
        return h;
    }
    function renderOutFiles(files) {
        var o = $('outFiles'); if (!files) return; var h = '';
        Object.keys(files).forEach(function (n) {
            var f = files[n]; if (!f.changed && !f.isNew) return;
            h += '<div class="f"><div class="fh"><span>' + esc(n) + (f.isNew ? ' (mới)' : ' (đã đổi)') + '</span>' + (P.online ? '<span style="color:#38bdf8">tự lưu → codes/' + esc(P.lang) + '/tren-mang/' + esc(n) + '</span>' : '<a href="#" data-save="' + esc(n) + '" style="color:#38bdf8">Lưu vào thư mục</a>') + '</div><pre>' + esc(f.content) + '</pre></div>';
        });
        o.innerHTML = h;
        o.querySelectorAll('[data-save]').forEach(function (a) {
            a.onclick = function (e) {
                e.preventDefault(); var n = a.dataset.save;
                api('POST', '/code/' + P.lang + '/save-output', { dir: P.dir, name: n, content: files[n].content }).then(function () { a.textContent = 'Đã lưu ✓'; }).catch(function (er) { alert(er.message); });
            };
        });
    }
    function poll() {
        api('GET', '/code/session/' + sid + '?since=' + since).then(function (v) {
            if (P.lang === 'emu8086') {
                renderScreen(v); renderRegs(v);
                if (v.asmErrors) termOut.innerHTML = v.asmErrors.map(function (e) { return '<div class="t-err">Dòng ' + e.line + ': ' + esc(e.message) + '</div>'; }).join('');
            } else {
                if (v.compileOutput && since === 0) termOut.innerHTML += '<div class="' + (v.compileOk === false ? 't-err' : '') + '">' + esc(v.compileOutput) + '</div>';
                (v.chunks || []).forEach(function (c) { var s = document.createElement('span'); if (c.t === 'err') s.className = 't-err'; if (c.t === 'in') s.className = 't-in'; s.textContent = c.s; termOut.appendChild(s); });
                since = v.next;
            }
            showInput(v.status !== 'finished' && v.waiting, v.waitMode);
            if (v.status === 'finished') {
                var msg = v.error ? '<span class="bad">' + esc(v.error) + '</span>' : '<span class="ok">Chạy xong' + (v.exitCode != null ? ' (mã thoát ' + v.exitCode + ')' : '') + secTag(v.runMs != null ? v.runMs : v.durationMs) + '.</span>';
                info.innerHTML = msg + ' <span id="sv">Đang lưu kết quả lên GitHub...</span>';
                renderOutFiles(v.files); firstAuto = v.autoSaved || null; finish(v); return;
            }
            info.textContent = v.waiting ? (isEmu && v.waitMode === 'char' ? 'Đang chờ phím — gõ trực tiếp vào màn hình đen (Enter = xuống dòng).' : 'Chương trình đang chờ bạn nhập...') : 'Đang chạy...';
            timer = setTimeout(poll, 150);
        }).catch(function (e) { info.innerHTML = '<span class="bad">' + esc(e.message) + '</span>'; sid = null; setRunning(false); });
    }
    function finish(v) {
        var id = sid, tries = 0;
        setRunning(false); showInput(false);
        (function waitSaved() {
            api('GET', '/code/session/' + id + '?since=999999').then(function (x) {
                var sv = $('sv'); if (!sv) return;
                if (x.saved) { sv.innerHTML = 'Đã lưu: ' + esc(x.saved) + autoNote(x.autoSaved || firstAuto); sid = null; loadHistory(); }
                else if (x.saveError) { sv.innerHTML = '<span class="bad">Lưu kết quả lỗi: ' + esc(x.saveError) + '</span>'; sid = null; }
                else if (++tries < 40) setTimeout(waitSaved, 500); else sid = null;
            }).catch(function () { sid = null; });
        })();
    }

    // ---------- lịch sử ----------
    function loadHistory() {
        api('GET', '/code/' + P.lang + '/results').then(function (j) {
            var h = $('history'); h.innerHTML = '';
            j.results.forEach(function (ts) {
                var a = document.createElement('a'); a.textContent = new Date(ts).toLocaleString('vi-VN') + '  (' + ts + '.json)';
                a.onclick = function () {
                    api('GET', '/code/' + P.lang + '/results/' + ts).then(function (r) {
                        termOut.textContent = ''; var sqlTb = P.lang === 'sql' ? ((Array.isArray(r.tables) && r.tables.length) ? r.tables : (r.error ? null : sqlTextToTables(r.console))) : null; if (sqlTb) sqlTb.forEach(function (t) { termOut.appendChild(sqlGrid(t)); }); else termOut.textContent = r.console || ''; info.innerHTML = 'Kết quả cũ — ' + esc(r.status) + (r.compiler ? ' · trình dịch: ' + esc(r.compiler) : '') + (r.error ? ': ' + esc(r.error) : '') + (r.compile && r.compile.output ? '\n' + esc(r.compile.output) : '');
                    });
                };
                h.appendChild(a);
            });
            if (!j.results.length) h.textContent = 'Chưa có kết quả nào.';
        }).catch(function () { });
    }
    loadHistory();
    window.addEventListener('beforeunload', function (e) { if (text() !== saved) { e.preventDefault(); e.returnValue = ''; } });
    if (window.lucide) lucide.createIcons();
})();

// Điện thoại: bấm Chạy thì tự cuộn xuống khung kết quả
(function () {
    var run = document.getElementById('btnRun'), out = document.querySelector('#codeApp .code-right');
    if (!run || !out) return;
    run.addEventListener('click', function () {
        if (window.matchMedia('(max-width:900px), (pointer:coarse) and (max-height:600px)').matches) out.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
})();
