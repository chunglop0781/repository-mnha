/* Trang soạn SQL: tab "Chọn database chạy" — tick nhiều database (codes/sql-db) để chạy cùng nhau.
   Khi chạy: nạp các database đã tick, GỘP thành một (trùng tên → lấy bản của database đứng trước, file này đứng đầu);
   chạy xong: tách ngược từng bảng/view/… về đúng database gốc rồi lưu. Đối tượng MỚI tạo ra thuộc database của file này
   (nếu file này không được tick thì đối tượng mới không được lưu). Mặc định chỉ tick database của file này (như cũ). */
(function (root) {
    'use strict';
    var P, own, list = [], sel = {}, panel, tabCode, tabDb, codeEdit, ctx = null;
    var SECTIONS = ['tables', 'indexes', 'views', 'seq', 'triggers', 'procs', 'funcs', 'events', 'users', 'dbs'];
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    function keyOf(dir, file) { return (dir || '') + '|' + (file || ''); }
    function parseKey(k) { var i = k.lastIndexOf('|'); return { key: k, dir: k.slice(0, i), file: k.slice(i + 1) }; }
    function storeKey() { return 'mnha-sql-dbsel:' + own.key; }
    function readSel() {
        var s = {}, raw = null;
        try { raw = JSON.parse(localStorage.getItem(storeKey()) || 'null'); } catch (_) { }
        if (Array.isArray(raw)) raw.forEach(function (k) { if (typeof k === 'string') s[k] = 1; });
        else s[own.key] = 1;                       // mặc định: database của file đang mở
        return s;
    }
    function writeSel() { try { localStorage.setItem(storeKey(), JSON.stringify(Object.keys(sel))); } catch (_) { } updateLabel(); }
    function updateLabel() { if (tabDb) tabDb.textContent = 'Database chạy (' + Object.keys(sel).length + ')'; }
    function path(d) { return (d.dir === '@Example' ? 'Example (mẫu)' : d.dir) ? ((d.dir === '@Example' ? 'Example (mẫu)' : d.dir) + '/' + d.file) : d.file; }

    function fetchList() {
        return fetch('/code/sql/db/list', { cache: 'no-store', headers: { Accept: 'application/json' } })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Lỗi'); return j.dbs || []; }); });
    }
    var tree = null, msgEl = null;
    function ensureUi() {
        if (tree) return;
        panel.textContent = '';
        panel.appendChild(el('div', 'dbp-help', 'Tick các database muốn nạp khi bấm Chạy (tick cả thư mục được). Tick nhiều database thì các bảng được gộp lại để dùng chung (JOIN giữa các database). Mặc định chỉ tick database của file này.'));
        var bar = el('div', 'dbp-bar');
        function btn(t, fn) { var b = el('button', 'code-btn', t); b.type = 'button'; b.onclick = fn; bar.appendChild(b); }
        btn('Chọn tất cả', function () { list.forEach(function (d) { sel[d.key] = 1; }); writeSel(); tree.set(list, sel); });
        btn('Bỏ chọn hết', function () { sel = {}; writeSel(); tree.set(list, sel); });
        btn('Mặc định (file này)', function () { sel = {}; sel[own.key] = 1; writeSel(); tree.set(list, sel); });
        btn('Tải lại danh sách', function () { refresh(); });
        panel.appendChild(bar);
        msgEl = el('div', 'dbp-note'); panel.appendChild(msgEl);
        var box = el('div', 'dbp-tree'); panel.appendChild(box);
        panel.appendChild(el('div', 'dbp-note', 'Lưu: sau khi chạy, mỗi bảng được ghi lại vào database gốc của nó. Bảng mới tạo thuộc database của file này (không tick file này thì bảng mới không được lưu). Trùng tên bảng giữa các database: lấy bản của database đứng trước (file này luôn đứng đầu).'));
        tree = root.SqlDbTree.mount(box, {
            dark: true, check: true, ownKey: own.key,
            onToggle: function (keys, on) { keys.forEach(function (k) { if (on) sel[k] = 1; else delete sel[k]; }); writeSel(); tree.set(list, sel); }
        });
    }
    function refresh() {
        ensureUi(); msgEl.textContent = 'Đang tải danh sách database...';
        return fetchList().then(function (dbs) {
            list = dbs.map(function (d) { return { dir: d.dir, file: d.file, path: d.path, key: keyOf(d.dir, d.file), tables: d.tables || [], sample: !!d.sample }; });
            if (!list.some(function (d) { return d.key === own.key; })) list.unshift({ dir: own.dir, file: own.file, path: path(own), key: own.key, tables: [], virtual: true });
            var alive = {}; list.forEach(function (d) { alive[d.key] = 1; });
            Object.keys(sel).forEach(function (k) { if (!alive[k]) delete sel[k]; });     // database đã bị xoá
            updateLabel(); msgEl.textContent = ''; tree.set(list, sel);
        }).catch(function (e) { msgEl.textContent = 'Không tải được danh sách database: ' + e.message; });
    }
    function show(which) {
        var db = which === 'db';
        panel.classList.toggle('hidden', !db); codeEdit.classList.toggle('hidden', db);
        tabCode.classList.toggle('on', !db); tabDb.classList.toggle('on', db);
        if (db) refresh();
    }
    function init(payload) {
        panel = document.getElementById('dbPick'); tabCode = document.getElementById('tabCode'); tabDb = document.getElementById('tabDb'); codeEdit = document.getElementById('codeEdit');
        if (!panel || !tabCode || !tabDb || !codeEdit) return;
        P = payload; own = { dir: P.dir || '', file: P.file || 'main.sql' }; own.key = keyOf(own.dir, own.file);
        sel = readSel(); updateLabel();
        tabCode.onclick = function () { show('code'); }; tabDb.onclick = function () { show('db'); };
    }

    // Các database sẽ nạp: file này đứng đầu
    function chosen() {
        var keys = Object.keys(sel).sort(function (a, b) { return a === own.key ? -1 : b === own.key ? 1 : a.localeCompare(b); });
        return keys.map(parseKey);
    }
    // Nạp + gộp → { state: chuỗi trạng thái | null, warnings: [] }
    function load() {
        var dbs = chosen();
        return Promise.all(dbs.map(function (d) { return root.SqlDb.load(d.dir, d.file); })).then(function (states) {
            var merged = { v: 3, tables: {}, indexes: {}, views: {}, seq: {} }, origin = {}, shadow = {}, warnings = [], any = false, orig = {}, ownOv = [], skipped = {};
            SECTIONS.forEach(function (s) { origin[s] = {}; });
            states.forEach(function (raw, i) {
                if (!raw) return;
                var st = JSON.parse(raw), d = dbs[i];
                if (d.key === own.key) ownOv = Array.isArray(st.overrides) ? st.overrides : [];      // file này đã giữ bản sao của database mẫu nào
                if (root.SqlDb.isSample(d.dir) && ownOv.indexOf(d.key) >= 0) { skipped[d.key] = 1; return; }   // đã chép sang file này → dùng bản sao, bỏ bản mẫu gốc (không "sống lại" bảng đã DROP)
                any = true; merged.v = st.v || merged.v;
                if (root.SqlDb.isSample(d.dir)) {            // nhớ nguyên trạng để sau khi chạy biết mẫu có bị ghi đè không
                    orig[d.key] = {};
                    SECTIONS.forEach(function (sec) { orig[d.key][sec] = {}; Object.keys(st[sec] || {}).forEach(function (k) { orig[d.key][sec][k] = JSON.stringify(st[sec][k]); }); });
                }
                SECTIONS.forEach(function (sec) {
                    var src = st[sec] || {};
                    Object.keys(src).forEach(function (k) {
                        if (!merged[sec]) merged[sec] = {};
                        if (Object.prototype.hasOwnProperty.call(merged[sec], k)) {
                            (shadow[d.key] || (shadow[d.key] = {}))[sec] = (shadow[d.key][sec] || {}); shadow[d.key][sec][k] = src[k];
                            if (sec !== 'seq' && sec !== 'users' && !root.SqlDb.isSample(d.dir)) warnings.push(sec === 'tables' ? 'bảng \"' + k + '\"' : sec + ' \"' + k + '\"');
                            return;
                        }
                        merged[sec][k] = src[k]; origin[sec][k] = d.key;
                    });
                });
            });
            ctx = { dbs: dbs.filter(function (d) { return !skipped[d.key]; }), origin: origin, shadow: shadow, orig: orig, ownOv: ownOv };
            var uniq = warnings.filter(function (w, i) { return warnings.indexOf(w) === i; });
            return { state: any ? JSON.stringify(merged) : null, warnings: uniq.length ? ['Trùng tên, dùng bản của database đứng trước: ' + uniq.join(', ')] : [] };
        });
    }
    // Tách trạng thái sau khi chạy về từng database rồi lưu lần lượt → { text, bad }
    function save(stateJson) {
        var c = ctx || { dbs: chosen(), origin: {}, shadow: {} }, st = JSON.parse(stateJson), per = {}, targets = {}, discarded = 0;
        c.dbs.forEach(function (d) { targets[d.key] = d; per[d.key] = { v: st.v || 3, tables: {}, indexes: {}, views: {}, seq: {} }; });
        SECTIONS.forEach(function (sec) {
            Object.keys(st[sec] || {}).forEach(function (k) {
                var o = sec === 'seq' ? c.origin.tables[k] : c.origin[sec][k];
                if (o === undefined) o = own.key;                             // đối tượng mới tạo
                if (!per[o]) { if (sec !== 'seq') discarded++; return; }
                (per[o][sec] || (per[o][sec] = {}))[k] = st[sec][k];
            });
        });
        Object.keys(c.shadow).forEach(function (dk) {                          // bản bị che khi gộp vẫn thuộc database của nó
            if (!per[dk]) return;
            Object.keys(c.shadow[dk]).forEach(function (sec) { Object.keys(c.shadow[dk][sec]).forEach(function (k) { var m = per[dk][sec] || (per[dk][sec] = {}); if (!(k in m)) m[k] = c.shadow[dk][sec][k]; }); });
        });
        // Sao chép khi ghi: database mẫu (chỉ đọc) bị lệnh ghi đụng tới → chép NGUYÊN database mẫu đó (sau khi chạy) sang database của file này rồi lưu ở đó; bản mẫu giữ nguyên.
        var copied = [], ownT = per[own.key];
        if (ownT) ownT.overrides = (c.ownOv || []).slice();
        Object.keys(targets).filter(function (k) { return root.SqlDb.isSample(targets[k].dir); }).forEach(function (sk) {
            var o = (c.orig || {})[sk] || {}, changed = false;
            SECTIONS.forEach(function (sec) { Object.keys(o[sec] || {}).forEach(function (k) { var cur = (per[sk][sec] || {})[k]; if (cur === undefined || JSON.stringify(cur) !== o[sec][k]) changed = true; }); });
            if (changed) {
                if (ownT) {
                    SECTIONS.forEach(function (sec) { Object.keys(per[sk][sec] || {}).forEach(function (k) { var m = ownT[sec] || (ownT[sec] = {}); if (!(k in m)) m[k] = per[sk][sec][k]; }); });
                    if (ownT.overrides.indexOf(sk) < 0) ownT.overrides.push(sk);
                    copied.push(path(targets[sk]));
                } else discarded++;
            }
            delete per[sk]; delete targets[sk];
        });
        var keys = Object.keys(targets), saved = [], removed = [], errs = [];
        return keys.reduce(function (p, k) {
            return p.then(function () {
                var d = targets[k];
                return root.SqlDb.save(d.dir, d.file, JSON.stringify(per[k])).then(function (x) { if (x.saved) (x.removed ? removed : saved).push(path(d)); })
                    .catch(function (e) { errs.push(path(d) + ': ' + e.message); });
            });
        }, Promise.resolve()).then(function () {
            var t = [];
            if (saved.length) t.push('Đã lưu database (CSV): ' + saved.join(', ') + '.');
            if (removed.length) t.push('Database trống → đã xoá khỏi codes/sql-db: ' + removed.join(', ') + '.');
            if (!saved.length && !removed.length && !errs.length) t.push('Database không đổi.');
            if (copied.length) t.push('Database mẫu ' + copied.join(', ') + ' bị thay đổi nên đã được sao chép sang database của file ' + path(own) + ' và lưu ở đó; bản mẫu vẫn giữ nguyên.');
            if (discarded) t.push('Có ' + discarded + ' đối tượng mới không được lưu vì database của file này không được tick.');
            if (errs.length) t.push('Lỗi lưu: ' + errs.join('; '));
            return { text: t.join(' '), bad: errs.length > 0 };
        });
    }
    root.SqlDbPick = { init: init, load: load, save: save };
})(window);
