/* Cây thư mục database SQL (dùng cho trang "Xem database" và tab "Database chạy" của trình soạn SQL).
   mount(container, { dark, check, ownKey, onToggle(keys, on), onOpen(d) }) → { set(dbs, selected, activeKey), expandAll(on) }
   - thư mục hiện trước, file sau; bấm thư mục để mở/đóng; ô tìm kiếm lọc theo đường dẫn, tên file và tên bảng.
   - check = true: mỗi file/thư mục có ô tick (thư mục tick được cả nhóm); check = false: bấm file để mở (onOpen). */
(function (root) {
    'use strict';
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    function fold(s) { s = String(s || '').toLowerCase(); try { s = s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd'); } catch (_) { } return s; }
    function build(dbs) {
        var top = { name: '', path: '', dirs: {}, files: [] };
        dbs.forEach(function (d) {
            var node = top, acc = '';
            (d.dir ? d.dir.split('/') : []).forEach(function (seg) {
                acc = acc ? acc + '/' + seg : seg;
                var sample = !!d.sample && acc === seg;          // thư mục mẫu có sẵn: khoá '@Example', hiện tên 'Example' + logo riêng
                node = node.dirs[seg] || (node.dirs[seg] = { name: sample ? seg.replace(/^@/, '') : seg, path: acc, sample: sample, dirs: {}, files: [] });
            });
            node.files.push(d);
        });
        return top;
    }
    function filesUnder(n, out) { n.files.forEach(function (f) { out.push(f); }); Object.keys(n.dirs).forEach(function (k) { filesUnder(n.dirs[k], out); }); return out; }
    function prune(n, words) {
        var folderHit = n.path && words.every(function (w) { return fold(n.path).indexOf(w) >= 0; });
        var copy = { name: n.name, path: n.path, sample: n.sample, dirs: {}, files: [] };
        n.files.forEach(function (f) {
            var hay = fold(f.path + ' ' + (f.tables || []).join(' '));
            if (folderHit || words.every(function (w) { return hay.indexOf(w) >= 0; })) copy.files.push(f);
        });
        Object.keys(n.dirs).forEach(function (k) {
            var c = folderHit ? n.dirs[k] : prune(n.dirs[k], words);
            if (c.files.length || Object.keys(c.dirs).length) copy.dirs[k] = c;
        });
        return copy;
    }
    function mount(container, o) {
        o = o || {};
        var dbs = [], selected = {}, active = null, open = {}, term = '', seeded = false;
        container.textContent = '';
        var wrap = el('div', 'dbt ' + (o.dark ? 'dbt-dark' : 'dbt-light'));
        var search = el('input', 'dbt-search'); search.type = 'search'; search.placeholder = 'Tìm database, thư mục hoặc bảng...'; search.setAttribute('aria-label', 'Tìm database');
        var bar = el('div', 'dbt-bar'), listEl = el('div', 'dbt-list');
        wrap.appendChild(search); wrap.appendChild(bar); wrap.appendChild(listEl); container.appendChild(wrap);
        function mini(t, fn) { var b = el('button', 'dbt-mini', t); b.type = 'button'; b.onclick = fn; bar.appendChild(b); }
        mini('Mở hết thư mục', function () { setAll(true); }); mini('Đóng hết', function () { setAll(false); });
        var info = el('span', 'dbt-info'); bar.appendChild(info);
        search.oninput = function () { term = search.value; draw(); };
        function allFolders(n, out) { Object.keys(n.dirs).forEach(function (k) { out.push(n.dirs[k].path); allFolders(n.dirs[k], out); }); return out; }
        function setAll(on) { open = {}; if (on) allFolders(build(dbs), []).forEach(function (p) { open[p] = 1; }); draw(); }
        function openAncestors(dir) { var acc = ''; (dir ? dir.split('/') : []).forEach(function (s) { acc = acc ? acc + '/' + s : s; open[acc] = 1; }); }

        function fileRow(d, depth) {
            var row = el('div', 'dbt-row dbt-file' + (!o.check && active === d.key ? ' dbt-active' : '')); row.style.paddingLeft = (8 + depth * 16) + 'px';
            if (o.check) { var cb = el('input'); cb.type = 'checkbox'; cb.checked = !!selected[d.key]; cb.onclick = function (e) { e.stopPropagation(); }; cb.onchange = function () { o.onToggle([d.key], cb.checked); }; row.appendChild(cb); }
            else row.appendChild(el('span', 'dbt-ico', d.sample ? '🎓' : '🗄'));
            var txt = el('div', 'dbt-txt'), h = el('div', 'dbt-name', d.file);
            if (o.ownKey && d.key === o.ownKey) h.appendChild(el('span', 'dbt-tag', 'file này'));
            if (d.sample) h.appendChild(el('span', 'dbt-tag dbt-tag-sample', 'Mẫu'));
            txt.appendChild(h);
            txt.appendChild(el('div', 'dbt-sub', d.virtual ? 'Chưa có database (tạo khi chạy CREATE TABLE)' : (d.tables || []).length + ' bảng' + ((d.tables || []).length ? ': ' + d.tables.map(function (x) { return String(x).replace(/\.csv$/i, ''); }).join(', ') : '')));
            row.appendChild(txt);
            row.onclick = function () { if (o.check) { o.onToggle([d.key], !selected[d.key]); } else if (o.onOpen) o.onOpen(d); };
            return row;
        }
        function folderRow(n, depth, expanded) {
            var all = filesUnder(n, []), row = el('div', 'dbt-row dbt-folder'); row.style.paddingLeft = (8 + depth * 16) + 'px';
            row.appendChild(el('span', 'dbt-caret', expanded ? '▾' : '▸'));
            if (o.check && all.length) {
                var on = all.filter(function (f) { return selected[f.key]; }).length, cb = el('input'); cb.type = 'checkbox'; cb.checked = on === all.length; cb.indeterminate = on > 0 && on < all.length;
                cb.title = 'Tick/bỏ tick cả thư mục'; cb.onclick = function (e) { e.stopPropagation(); }; cb.onchange = function () { o.onToggle(all.map(function (f) { return f.key; }), cb.checked); };
                row.appendChild(cb);
            }
            if (n.sample) row.classList.add('dbt-sample');
            row.appendChild(el('span', 'dbt-ico', n.sample ? '🎓' : (expanded ? '📂' : '📁')));
            row.appendChild(el('span', 'dbt-fname', n.name));
            if (n.sample) { var tg = el('span', 'dbt-tag dbt-tag-sample', 'Có sẵn'); tg.title = 'Thư mục database mẫu của hệ thống (chỉ đọc). Thư mục do bạn tự tạo dùng biểu tượng 📁.'; row.appendChild(tg); }
            row.appendChild(el('span', 'dbt-count', String(all.length)));
            row.onclick = function () { if (open[n.path]) delete open[n.path]; else open[n.path] = 1; draw(); };
            return row;
        }
        function drawNode(n, depth, searching, into) {
            Object.keys(n.dirs).sort(function (a, b) {   // thư mục trước; thư mục mẫu có sẵn lên đầu
                var sa = n.dirs[a].sample ? 0 : 1, sb = n.dirs[b].sample ? 0 : 1;
                return sa - sb || a.localeCompare(b, undefined, { numeric: true });
            }).forEach(function (k) {
                var c = n.dirs[k], expanded = searching || !!open[c.path];
                into.appendChild(folderRow(c, depth, expanded));
                if (expanded) drawNode(c, depth + 1, searching, into);
            });
            n.files.slice().sort(function (a, b) { return a.file.localeCompare(b.file, undefined, { numeric: true }); }).forEach(function (f) { into.appendChild(fileRow(f, depth)); });
        }
        function draw() {
            var words = fold(term).split(/\s+/).filter(Boolean), searching = words.length > 0, tree = build(dbs);
            if (searching) tree = prune(tree, words);
            listEl.textContent = '';
            var n = filesUnder(tree, []).length;
            info.textContent = searching ? n + ' kết quả' : dbs.length + ' database';
            if (!n) { listEl.appendChild(el('div', 'dbt-empty', searching ? 'Không có database nào khớp.' : 'Chưa có database nào. Chạy một file .sql có CREATE TABLE để tạo.')); return; }
            drawNode(tree, 0, searching, listEl);
        }
        return {
            set: function (list, sel, act) {
                dbs = list || []; selected = sel || {}; active = act || null;
                if (!seeded) { seeded = true; if (o.ownKey) { var own = dbs.filter(function (d) { return d.key === o.ownKey; })[0]; if (own) openAncestors(own.dir); } Object.keys(selected).forEach(function (k) { var d = dbs.filter(function (x) { return x.key === k; })[0]; if (d) openAncestors(d.dir); }); }
                if (active) { var a = dbs.filter(function (x) { return x.key === active; })[0]; if (a) openAncestors(a.dir); }
                draw();
            }
        };
    }
    root.SqlDbTree = { mount: mount };
})(window);
