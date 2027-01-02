// Trang "Lịch sử chạy code": chỉ XEM code (đúng như lúc chạy) và màn hình kết quả — không sửa, không chạy lại.
(function () {
    var root = document.getElementById('histApp'); if (!root) return;
    var lang = root.dataset.lang;
    var $ = function (id) { return document.getElementById(id); };
    var list = $('histList'), codeEl = $('histCode'), gutter = $('histGutter'), out = $('histOut'), info = $('histInfo');
    var detail = {}, items = {};
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function api(url) { return fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Lỗi'); return j; }); }); }
    function safeLink(u) { return /^https:\/\/(github\.com|gitlab\.com)\//.test(u || '') ? u : null; }
    function lines(text) { var n = String(text).split('\n').length, s = ''; for (var i = 1; i <= n; i++) s += i + '\n'; gutter.textContent = s; }
    codeEl.addEventListener('scroll', function () { gutter.scrollTop = codeEl.scrollTop; });

    // Trình dịch của lần chạy Java/Python/SQL; lần chạy lưu trước bản này không có thông tin
    function compilerOf(r) { return lang === 'java' || lang === 'python' || lang === 'sql' ? r.compiler || 'không rõ (lần chạy cũ)' : ''; }
    function label(ts, r) {
        var b = items[ts]; if (!b) return;
        var time = new Date(ts).toLocaleString('vi-VN');
        if (!r) { b.innerHTML = '<span class="f">' + esc(time) + '</span>'; return; }
        b.innerHTML = '<span class="f">' + (r.origin ? '<span class="web" title="Code từ link trên mạng">🌐 </span>' : '') + esc(r.file || '(không tên)') + ' <span class="' + (r.status === 'ok' ? 'ok' : 'bad') + '">' + (r.status === 'ok' ? '✓' : '✗') + '</span></span><span class="t">' + esc(time) + '</span>' + (compilerOf(r) ? '<span class="t">⚙ ' + esc(compilerOf(r)) + '</span>' : '');
    }
    function screenText(r) {
        if (Array.isArray(r.screen) && r.screen.length) { var rows = r.screen.slice(); while (rows.length && !String(rows[rows.length - 1]).trim()) rows.pop(); return rows.join('\n'); }
        return String(r.console || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '');
    }
    // Lần chạy R có lưu Environment (từ đợt 11) → bốn khung như trang chạy; lần chạy cũ giữ cách xem cũ
    var dash = $('histDash'), editor = null, shots = [], at = 0;
    function plotAt(i) {
        at = Math.max(0, Math.min(i, shots.length - 1));
        $('histPlot').textContent = '';
        if (shots[at]) { var im = document.createElement('img'); im.src = shots[at]; im.alt = 'Đồ thị'; $('histPlot').appendChild(im); }
        $('histPlotNo').textContent = shots.length ? (at + 1) + '/' + shots.length : 'Không có đồ thị';
    }
    if (dash) { $('histPrev').onclick = function () { plotAt(at - 1); }; $('histNext').onclick = function () { plotAt(at + 1); }; }
    // CodeMirror + CSS chỉ tải khi thật sự mở khung R, và tải ngầm: CDN chậm thì trang vẫn hiện, code xem dạng chữ thường trước.
    var CM = 'https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/', cmLoading = null;
    function addCss(href) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; if (/^https:/.test(href)) l.crossOrigin = 'anonymous'; document.head.appendChild(l); }
    function addJs(src) {
        return new Promise(function (ok, fail) { var s = document.createElement('script'); s.src = src; s.crossOrigin = 'anonymous'; s.onload = ok; s.onerror = fail; document.head.appendChild(s); });
    }
    function loadEditor() {
        if (!cmLoading) cmLoading = (window.CodeMirror ? Promise.resolve() : addJs(CM + 'codemirror.min.js')).then(function () { return addJs(CM + 'mode/r/r.min.js'); });
        return cmLoading;
    }
    if (dash) { addCss(CM + 'codemirror.min.css'); addCss('/css/rstudio.css'); loadEditor().catch(function () { }); }
    var source = '';
    function paintEditor() {
        if (editor) { editor.setValue(source); editor.refresh(); return; }
        $('rEditor').textContent = source; $('rEditor').style.whiteSpace = 'pre';
        loadEditor().then(function () {
            if (editor) return;
            $('rEditor').textContent = ''; $('rEditor').style.whiteSpace = '';
            editor = CodeMirror($('rEditor'), { mode: 'r', readOnly: true, lineNumbers: true, value: source });
        }).catch(function () { });
    }
    function showDash(r) {
        var on = !!(dash && Array.isArray(r.env));
        if (dash) dash.hidden = !on;
        codeEl.parentElement.hidden = on; out.closest('.code-right').hidden = on;
        if (!on) return false;
        source = String(r.source || '');
        paintEditor();
        var con = $('rOut'); con.textContent = screenText(r);
        if (r.error && con.textContent.indexOf(r.error) < 0) { var e = document.createElement('div'); e.className = 'err'; e.textContent = r.error; con.appendChild(e); }
        var body = $('histEnv'); body.textContent = '';
        (r.env.length ? r.env : ['Environment trống']).forEach(function (v) {
            var p = String(v).split('\t'), tr = body.insertRow();
            p.forEach(function (t, i) { var c = document.createElement(i ? 'td' : 'th'); c.textContent = t; tr.appendChild(c); });
        });
        shots = (r.images || []).filter(function (u) { return /^data:image\/jpeg;base64,/.test(u); });
        plotAt(0);
        return true;
    }
    function show(ts, r) {
        Object.keys(items).forEach(function (k) { items[k].classList.toggle('on', k === String(ts)); });
        var src = r.source == null ? '' : String(r.source);
        codeEl.textContent = src; lines(src); codeEl.scrollTop = 0;
        var h = '';
        if (r.assemble && r.assemble.errors && r.assemble.errors.length) h += r.assemble.errors.map(function (e) { return '<div class="t-err">Dòng ' + esc(e.line) + ': ' + esc(e.message) + '</div>'; }).join('');
        if (r.compile && r.compile.output) h += '<div class="' + (r.compile.ok === false ? 't-err' : '') + '">' + esc(r.compile.output) + '</div>';
        h += esc(screenText(r));
        if (r.error) h += '\n<span class="t-err">' + esc(r.error) + '</span>';
        out.innerHTML = h || '(không có đầu ra)';
        if (lang === 'sql' && window.SqlGrid && !r.error) {   // kết quả SQL → vẽ bảng lưới như trang soạn SQL
            var tb = Array.isArray(r.tables) && r.tables.length ? r.tables : window.SqlGrid.fromText(r.console);
            if (tb) { out.textContent = ''; tb.forEach(function (t) { out.appendChild(window.SqlGrid.grid(t)); }); }
        }
        (r.images || []).forEach(function (u) {   // đồ thị của R
            if (!/^data:image\/jpeg;base64,/.test(u)) return;
            var im = document.createElement('img'); im.src = u; im.alt = 'Đồ thị'; im.style.cssText = 'display:block;max-width:100%;margin-top:8px'; out.appendChild(im);
        });
        var link = safeLink(r.origin);
        var infoEl = showDash(r) ? $('histDashInfo') : info;
        infoEl.innerHTML = 'File: <b>' + esc(r.file || '') + '</b> · ' + esc(new Date(r.timestamp || ts).toLocaleString('vi-VN')) + ' · ' +
            (r.status === 'ok' ? '<span class="ok">chạy xong</span>' : '<span class="bad">có lỗi</span>') +
            (r.exitCode != null ? ' (mã thoát ' + esc(r.exitCode) + ')' : '') +
            (compilerOf(r) ? ' · trình dịch: <b>' + esc(compilerOf(r)) + '</b>' : '') +
            perfText(r) +
            (link ? ' · nguồn: <a href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">' + esc(link) + '</a>' : '');
    }
    function num(v) { return v != null && v !== '' && isFinite(Number(v)) ? Number(v) : null; }
    function fmtMs(ms) { return ms < 1000 ? (ms < 10 ? Math.round(ms * 10) / 10 : Math.round(ms)) + ' ms' : (ms / 1000).toFixed(2) + ' s'; }
    // Chỉ hiện số đo khi lần chạy đó CÓ lưu (các lần chạy cũ không có → bỏ qua, không hiện null)
    function perfText(r) {
        var run = num(r.runMs), total = num(r.durationMs), steps = num(r.steps), wait = num(r.waitMs), parts = [];
        if (run != null) parts.push('thời gian chạy <b>' + fmtMs(run) + '</b>'); else if (total != null) parts.push('thời gian <b>' + fmtMs(total) + '</b>');
        if (run != null && wait != null && wait >= 1) parts.push('chờ nhập ' + fmtMs(wait));
        if (steps != null && steps > 0) { parts.push(steps.toLocaleString('vi-VN') + ' lệnh'); if (run != null) parts.push('≈ ' + (Math.round(run * 1000 / steps * 100) / 100) + ' µs/lệnh'); }
        return parts.length ? ' · ' + parts.join(' · ') : '';
    }
    // Mỗi lần chạy chỉ tải MỘT lần (bấm và nạp trước dùng chung 1 yêu cầu)
    var pending = {}, wanted = null;
    function load(ts) {
        if (detail[ts]) return Promise.resolve(detail[ts]);
        if (!pending[ts]) pending[ts] = api('/code/' + lang + '/results/' + ts)
            .then(function (r) { detail[ts] = r; delete pending[ts]; label(ts, r); return r; },
                function (e) { delete pending[ts]; throw e; });
        return pending[ts];
    }
    function open(ts) {
        wanted = ts;
        Object.keys(items).forEach(function (k) { items[k].classList.toggle('on', k === String(ts)); });   // sáng mục ngay khi bấm
        if (!detail[ts]) info.textContent = 'Đang tải...';
        return load(ts).then(function (r) { if (wanted === ts) show(ts, r); })       // bấm nhanh nhiều mục: chỉ vẽ mục bấm sau cùng
            .catch(function (e) { if (wanted === ts) info.innerHTML = '<span class="bad">' + esc(e.message) + '</span>'; });
    }
    // nạp trước nhãn của vài lần chạy gần nhất, tối đa 2 yêu cầu cùng lúc để không tranh mạng với mục đang xem
    function preload(tsList) {
        var q = tsList.slice(1, 8), running = 0;
        (function next() {
            while (running < 2 && q.length) {
                running++;
                load(q.shift()).catch(function () { }).then(function () { running--; next(); });
            }
        })();
    }

    api('/code/' + lang + '/results').then(function (j) {
        list.innerHTML = '';
        if (!j.results.length) { list.textContent = 'Chưa có lần chạy nào.'; return; }
        j.results.forEach(function (ts) {
            var b = document.createElement('button'); b.type = 'button'; b.className = 'hist-item';
            b.onclick = function () { open(ts); };
            items[ts] = b; label(ts, null); list.appendChild(b);
        });
        open(j.results[0]).then(function () { preload(j.results); });
    }).catch(function (e) { list.innerHTML = '<span class="bad" style="padding:10px;display:block">' + esc(e.message) + '</span>'; });
    if (window.lucide) lucide.createIcons();
})();
