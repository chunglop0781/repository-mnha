/* Trang "Xem database": danh sách database (codes/sql-db) → bảng dạng lưới như Excel; xoá database thủ công. */
(function () {
    var app = document.getElementById('sqlDbApp'); if (!app) return;
    var listEl = document.getElementById('dbList'), detail = document.getElementById('dbDetail'), msg = document.getElementById('dbMsg');
    var current = null;
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    function api(method, url, body) {
        return fetch(url, { method: method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Lỗi'); return j; }); });
    }
    function say(t, bad) { msg.textContent = t; msg.className = 'mt-3 text-sm ' + (bad ? 'text-red-600' : 'text-emerald-700'); }
    try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('mnha-sql-db-v2') === 0) localStorage.removeItem(k); }); } catch (_) { }   // dọn bản tạm cũ của trình duyệt

    var tree = null, items = [];
    function renderList(dbs) {
        items = dbs.map(function (d) { return { dir: d.dir, file: d.file, path: d.path, key: d.dir + '|' + d.file, tables: d.tables || [], sample: !!d.sample, raw: d }; });
        if (!tree) { listEl.textContent = ''; tree = window.SqlDbTree.mount(listEl, { dark: false, check: false, onOpen: function (it) { open(it.raw); } }); }
        tree.set(items, null, current ? current.dir + '|' + current.file : null);
    }
    function open(d) {
        current = d; if (tree) tree.set(items, null, d.dir + '|' + d.file); detail.className = 'bg-white rounded-2xl border border-gray-200 p-4 text-sm text-gray-500'; detail.textContent = 'Đang tải...';
        api('GET', '/code/sql/db/load?dir=' + encodeURIComponent(d.dir) + '&file=' + encodeURIComponent(d.file)).then(function (j) {
            if (current !== d) return;
            if (!j.exists) { detail.textContent = 'Database này không còn nữa.'; return load(); }
            draw(d, j);
        }).catch(function (e) { detail.textContent = e.message; });
    }
    // Khung cấu trúc bảng: "Table: tên" + danh sách cột (khoá chính đậm & gạch chân, kèm kiểu và PK/FK)
    function schemaBox(t) {
        var low = function (x) { return String(x).toLowerCase(); };
        var pks = (t.pk || []).map(low), fks = [];
        (t.fks || []).forEach(function (f) { (f.cols || []).forEach(function (c) { fks.push(low(c)); }); });
        var box = el('div', 'mb-3 inline-block min-w-[220px] rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 font-mono text-sm leading-relaxed');
        var h = el('div', 'font-bold'); h.appendChild(document.createTextNode('Table: ')); var nm = el('span', '', t.name || ''); nm.style.color = '#15803d'; h.appendChild(nm); box.appendChild(h);
        box.appendChild(el('div', 'font-bold mt-1', 'Columns:'));
        (t.columns || []).forEach(function (c) {
            var row = el('div', 'pl-2 whitespace-nowrap'), isPk = pks.indexOf(low(c.name)) >= 0 || !!c.primary, isFk = fks.indexOf(low(c.name)) >= 0;
            var n = el('span', isPk ? 'font-bold' : '', c.name); if (isPk) n.style.textDecoration = 'underline'; if (isFk) n.style.fontStyle = 'italic';
            row.appendChild(n);
            var ty = el('span', 'text-gray-500', ' ' + (String(c.type || '').toLowerCase() || 'any') + (isPk ? ' PK' : '') + (isFk ? ' FK' : '')); row.appendChild(ty);
            box.appendChild(row);
        });
        return box;
    }
    function draw(d, j) {
        detail.className = 'bg-white rounded-2xl border border-gray-200 p-4'; detail.textContent = '';
        var head = el('div', 'flex flex-wrap items-center gap-2');
        head.appendChild(el('div', 'font-semibold text-gray-900 break-all flex-1', d.path));
        if (j.githubUrl) { var a = el('a', 'text-xs px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700', 'Mở trên GitHub'); a.href = j.githubUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; head.appendChild(a); }
        if (d.sample) {                     // database mẫu: chỉ đọc → không có nút Xoá, thay bằng "Sao chép về database của tôi"
            head.insertBefore(el('span', 'text-xs px-2 py-1 rounded-full text-white font-medium bg-gradient-to-r from-amber-500 to-orange-600', '🎓 Mẫu có sẵn · chỉ đọc'), head.firstChild);
            var cp = el('button', 'text-xs px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white', 'Sao chép về database của tôi');
            cp.onclick = function () {
                var name = prompt('Tên file .sql cho bản sao (lưu ở thư mục gốc database của bạn):', d.file); if (!name) return;
                cp.disabled = true;
                api('POST', '/code/sql/db/clone', { from: d.dir, file: d.file, name: name }).then(function (r) { say('Đã sao chép thành database "' + r.file + '" của bạn (không còn nhãn Mẫu).'); cp.disabled = false; load(); })
                    .catch(function (e) { cp.disabled = false; say(e.message, true); });
            };
            head.appendChild(cp); detail.appendChild(head);
        } else {
            var del = el('button', 'text-xs px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-600 hover:bg-red-50', 'Xoá database');
            del.onclick = function () {
                if (!confirm('Xoá database của "' + d.path + '"?\nCác file CSV trong codes/sql-db sẽ bị xoá; lần chạy sau bắt đầu từ database trống. Lịch sử chạy code vẫn giữ.')) return;
                del.disabled = true;
                api('POST', '/code/sql/db/delete', { dir: d.dir, file: d.file }).then(function () { say('Đã xoá database ' + d.path + '.'); current = null; detail.className = 'bg-white rounded-2xl border border-gray-200 p-4 text-sm text-gray-500'; detail.textContent = 'Chọn một database ở bên trái để xem các bảng.'; load(); })
                    .catch(function (e) { del.disabled = false; say(e.message, true); });
            };
            head.appendChild(del); detail.appendChild(head);
        }
        detail.appendChild(el('div', 'mt-1 text-xs text-gray-500 font-mono break-all', j.folder + '/'));
        var tabs = el('div', 'mt-3 flex flex-wrap gap-2'), body = el('div', 'mt-3'); detail.appendChild(tabs); detail.appendChild(body);
        var tables = (j.schema && j.schema.db && j.schema.db.tables) || {}, keys = Object.keys(tables);
        if (!keys.length) { body.appendChild(el('div', 'text-gray-500', 'Database chưa có bảng nào.')); return; }
        var btns = [];
        function show(k, btn) {
            btns.forEach(function (b) { b.className = 'px-3 py-1 rounded-lg border text-xs font-medium bg-white border-gray-300 text-gray-700 hover:bg-gray-50'; });
            btn.className = 'px-3 py-1 rounded-lg border text-xs font-medium bg-sky-600 border-sky-600 text-white';
            var t = tables[k], g = window.SqlDb.csvToGrid(j.csv[t.file] || '');
            body.textContent = '';
            var bar = el('div', 'flex items-center gap-3 mb-2');
            bar.appendChild(el('span', 'text-xs text-gray-500 font-mono', t.file));
            var dl = el('a', 'text-xs text-indigo-600 hover:underline', 'Tải CSV'); dl.href = URL.createObjectURL(new Blob([j.csv[t.file] || ''], { type: 'text/csv;charset=utf-8' })); dl.download = t.file; bar.appendChild(dl);
            body.appendChild(bar);
            body.appendChild(schemaBox(t));
            var w = window.SqlGrid.grid(g); w.className += ' sqldb-grid'; body.appendChild(w);
        }
        keys.forEach(function (k) {
            var b = el('button', '', tables[k].name || k); b.type = 'button'; b.onclick = function () { show(k, b); };
            btns.push(b); tabs.appendChild(b);
        });
        show(keys[0], btns[0]);
    }
    function load() {
        return api('GET', '/code/sql/db/list').then(function (j) { renderList(j.dbs || []); }).catch(function (e) { listEl.textContent = ''; listEl.appendChild(el('div', 'px-4 py-6 text-sm text-red-600', e.message)); });
    }
    load();
    if (window.lucide) lucide.createIcons();
})();
