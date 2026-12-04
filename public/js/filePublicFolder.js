// public/js/filePublicFolder.js — trang xem THƯ MỤC công khai (/f/d): nút "Tải tất cả file (.zip)".
// Mỗi file: xin khoá ở /f/key → trình duyệt tự tải bản mã từ GitHub raw và giải mã → gói .zip ngay ở trình duyệt (không qua máy chủ).
// Thư mục con có MẬT KHẨU riêng: quét từng thư mục, hiện hộp nhập mật khẩu ngay (ghi rõ đường dẫn thư mục); Huỷ = bỏ qua thư mục đó (và thư mục con của nó), các thư mục khác vẫn tải.
(function () {
    'use strict';
    var b = document.body, btn = document.getElementById('btnZipAll'), msg = document.getElementById('zmsg');
    if (!btn) return;
    function say(t, err) { msg.textContent = t; msg.className = err ? 'err' : ''; }
    function sub(rel) { return rel ? (b.dataset.d ? b.dataset.d + '/' + rel : rel) : b.dataset.d; }
    function json(r) { return r.json().catch(function () { return {}; }).then(function (j) { return { r: r, j: j }; }); }

    // Hộp nhập mật khẩu (ô ẩn ký tự, có nút Hiện). → Promise<string|null> (null = Huỷ)
    function ask(title, hint, error) {
        return new Promise(function (done) {
            var ov = document.createElement('div');
            ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:50;padding:12px';
            var box = document.createElement('div');
            box.style.cssText = 'background:#fff;border-radius:14px;padding:20px;width:min(94vw,400px);box-shadow:0 10px 40px rgba(0,0,0,.25)';
            var h = document.createElement('div'); h.style.cssText = 'font-weight:600;font-size:16px;margin-bottom:6px'; h.textContent = '🔒 ' + title;
            var p = document.createElement('div'); p.style.cssText = 'font-size:13px;color:#475569;margin-bottom:10px;word-break:break-all'; p.textContent = hint;
            var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:6px';
            var inp = document.createElement('input'); inp.type = 'password'; inp.maxLength = 64; inp.autocomplete = 'off'; inp.placeholder = 'Mật khẩu';
            inp.style.cssText = 'flex:1;min-width:0;padding:9px 11px;border:1px solid #cbd5e1;border-radius:8px;font-size:15px';
            var tg = document.createElement('button'); tg.type = 'button'; tg.textContent = 'Hiện'; tg.style.cssText = 'padding:9px 12px;border:1px solid #c7d2fe;background:#fff;color:#4f46e5;border-radius:8px;cursor:pointer;font-size:13px';
            tg.onclick = function () { var show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; tg.textContent = show ? 'Ẩn' : 'Hiện'; };
            row.appendChild(inp); row.appendChild(tg);
            var er = document.createElement('div'); er.style.cssText = 'color:#b91c1c;font-size:13px;margin-top:8px'; er.textContent = error || '';
            var acts = document.createElement('div'); acts.style.cssText = 'display:flex;gap:8px;margin-top:14px;justify-content:flex-end';
            var no = document.createElement('button'); no.type = 'button'; no.textContent = 'Huỷ (bỏ qua thư mục này)'; no.style.cssText = 'padding:9px 12px;border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:8px;cursor:pointer;font-size:14px';
            var ok = document.createElement('button'); ok.type = 'button'; ok.textContent = 'Mở khoá'; ok.style.cssText = 'padding:9px 16px;border:0;background:#4f46e5;color:#fff;border-radius:8px;cursor:pointer;font-size:14px';
            acts.appendChild(no); acts.appendChild(ok);
            [h, p, row, er, acts].forEach(function (x) { box.appendChild(x); }); ov.appendChild(box); document.body.appendChild(ov);
            function fin(v) { document.removeEventListener('keydown', key); ov.remove(); done(v); }
            function key(e) { if (e.key === 'Escape') fin(null); }
            document.addEventListener('keydown', key);
            no.onclick = function () { fin(null); };
            ok.onclick = function () { if (inp.value) fin(inp.value); else { er.textContent = 'Hãy nhập mật khẩu hoặc bấm Huỷ.'; inp.focus(); } };
            inp.onkeydown = function (e) { if (e.key === 'Enter') ok.onclick(); };
            inp.focus();
        });
    }
    // Đường dẫn dễ đọc của thư mục có mật khẩu (tính từ thư mục đang xem)
    function label(at) {
        var root = b.dataset.d || '', top = b.dataset.zip || 'thư mục chính';
        if (at === root) return top + ' (thư mục chính)';
        return top + '/' + (root && at.indexOf(root + '/') === 0 ? at.slice(root.length + 1) : at);
    }
    function key(dir, name) {
        return fetch('/f/key?' + new URLSearchParams({ u: b.dataset.u, d: sub(dir), n: name }).toString(), { credentials: 'same-origin', cache: 'no-store' }).then(json);
    }
    function unlock(abs, pw) {
        var body = new URLSearchParams({ u: b.dataset.u, d: abs, password: pw, json: '1' });
        return fetch('/f/unlock', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: body.toString() }).then(json);
    }
    // Quét lần lượt từng thư mục (thư mục cha trước): cần mật khẩu → hỏi ngay; Huỷ → bỏ cả thư mục có khoá đó. → { items (file được phép tải), skipped: [đường dẫn] }
    async function scan(files) {
        var byDir = {}, order = [];
        files.forEach(function (f) { var d = f.dir || ''; if (!byDir[d]) { byDir[d] = []; order.push(d); } byDir[d].push(f); });
        order.sort(function (x, y) { return x.split('/').length - y.split('/').length || x.localeCompare(y); });
        var skippedAt = {}, skipped = [], items = [];
        for (var i = 0; i < order.length; i++) {
            var d = order[i], list = byDir[d], abs = sub(d);
            var dead = Object.keys(skippedAt).some(function (a) { return abs === a || abs.indexOf(a + '/') === 0; });      // nằm trong thư mục đã bỏ qua
            if (dead) { skipped.push(label(abs)); continue; }
            say('Đang kiểm tra thư mục ' + (i + 1) + '/' + order.length + ': ' + (d || '(thư mục chính)'));
            var res = await key(d, list[0].name), tries = 0, cancelled = false;
            while (res.r.status === 401 && res.j.code === 'LOCKED') {
                var at = res.j.at == null ? abs : res.j.at, err = '';
                if (skippedAt[at]) { cancelled = true; break; }
                for (;;) {
                    var pw = await ask('Thư mục cần mật khẩu', 'Đường dẫn: ' + label(at) + (at !== abs ? '\n(áp cho cả "' + label(abs) + '")' : ''), err);
                    if (pw === null) { skippedAt[at] = 1; cancelled = true; break; }
                    var u = await unlock(at, pw);
                    if (u.r.ok) break;
                    err = u.j.error || 'Sai mật khẩu.'; if (++tries >= 8) { skippedAt[at] = 1; cancelled = true; break; }
                }
                if (cancelled) break;
                res = await key(d, list[0].name);
            }
            if (cancelled) { skipped.push(label(abs)); continue; }
            items = items.concat(list);
        }
        return { items: items, skipped: skipped };
    }

    btn.onclick = function () {
        if (!window.MnhaFiles || !window.MnhaFiles.supported() || !window.MnhaZip) { say('Trình duyệt không hỗ trợ giải mã (cần https:// hoặc localhost).', true); return; }
        btn.disabled = true; say('Đang quét thư mục con…');
        var skipped = [];
        // cả cây file công khai (gồm thư mục con, kể cả khi thư mục này không có file trực tiếp)
        fetch('/f/tree?' + new URLSearchParams({ u: b.dataset.u, d: b.dataset.d }).toString(), { credentials: 'same-origin', cache: 'no-store' })
            .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ('Lỗi ' + r.status)); return j; }); })
            .then(function (t) {
                if (!t.files.length) throw new Error('Thư mục này chưa có file nào công khai.');
                return scan(t.files).then(function (sc) {
                    skipped = sc.skipped;
                    if (!sc.items.length) throw new Error('Không tải gì: ' + (skipped.length ? 'đã bỏ qua ' + skipped.length + ' thư mục cần mật khẩu (' + skipped.join(', ') + ').' : 'không có file nào.'));
                    return window.MnhaFiles.zipAll(sc.items, function (it) {
                        return key(it.dir, it.name).then(function (x) { if (!x.r.ok) throw new Error(x.j.error || ('Lỗi ' + x.r.status)); return x.j; });
                    }, { root: b.dataset.zip || 'thu-muc', onFile: function (i, n, nm) { say('Đang tải & giải mã ' + (i + 1) + '/' + n + ': ' + nm); } });
                });
            })
            .then(function (r) {
                window.MnhaZip.save(r.blob, (b.dataset.zip || 'thu-muc') + '.zip');
                var note = skipped.length ? ' Đã bỏ qua ' + skipped.length + ' thư mục chưa nhập mật khẩu: ' + skipped.join(', ') + '.' : '';
                say((r.failed.length ? 'Đã gói ' + r.count + ' file; ' + r.failed.length + ' file lỗi (' + r.failed[0].name + ': ' + r.failed[0].error + ').' : 'Xong — đã gói ' + r.count + ' file cùng thư mục con.') + note, r.failed.length > 0 || skipped.length > 0);
            })
            .catch(function (e) { say(e.message, true); })
            .then(function () { btn.disabled = false; });
    };
})();
