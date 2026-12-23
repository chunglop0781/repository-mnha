/* Trang soạn Java: tab "Source Root" — chọn thư mục gốc (như IntelliJ: Mark Directory as → Sources Root; như VS Code: thư mục đang mở).
   Quy tắc: dòng `package` phải khớp đường dẫn từ Source Root tới thư mục chứa file.
     - file nằm đúng ở Source Root  → KHÔNG khai báo package;
     - file nằm trong thư mục con   → package = đường dẫn tương đối, nối bằng dấu chấm.
   Source Root là thuộc tính của "dự án": chọn 1 lần cho thư mục (vd buoi-02) thì mọi file bên dưới dùng chung.
   Mặc định (chưa chọn): gốc = thư mục gốc của codes/java (như cũ). Lưu ở localStorage 'mnha-java-srcroots' (mảng đường dẫn). */
(function (root) {
    'use strict';
    var STORE = 'mnha-java-srcroots';
    function norm(d) { return String(d || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').split('/').filter(Boolean).join('/'); }
    function isUnder(dir, anc) { return anc === '' || dir === anc || dir.indexOf(anc + '/') === 0; }
    function readRoots() { var r = []; try { r = JSON.parse(localStorage.getItem(STORE) || '[]'); } catch (_) { } return Array.isArray(r) ? r.filter(function (x) { return typeof x === 'string'; }).map(norm) : []; }
    function writeRoots(a) { try { localStorage.setItem(STORE, JSON.stringify(a)); } catch (_) { } }
    // Source Root áp dụng cho thư mục `dir`: gốc đã chọn gần file nhất (sâu nhất); không có → '' (gốc codes/java)
    function rootFor(dir, roots) {
        dir = norm(dir); var best = '';
        (roots || readRoots()).forEach(function (r) { if (r && isUnder(dir, r) && r.length > best.length) best = r; });
        return best;
    }
    // Thư mục tính từ Source Root tới file ('' = file nằm ngay ở gốc → không có package)
    function relDir(dir, srcRoot) { dir = norm(dir); srcRoot = norm(srcRoot); return srcRoot && isUnder(dir, srcRoot) ? dir.slice(srcRoot.length).replace(/^\//, '') : dir; }
    function expectedPackage(dir, srcRoot) { return relDir(dir, srcRoot).split('/').filter(Boolean).join('.').replace(/\s+/g, ''); }
    function currentRoot(dir) { return rootFor(dir); }
    function chosenRel(dir) { return relDir(dir, rootFor(dir)); }
    function explicit(dir) { return rootFor(dir) !== ''; }          // đã chọn Source Root → kiểm tra package nghiêm như javac/java thật
    var api = { norm: norm, isUnder: isUnder, rootFor: rootFor, relDir: relDir, expectedPackage: expectedPackage, currentRoot: currentRoot, chosenRel: chosenRel, explicit: explicit, readRoots: readRoots };
    root.JavaSrcRoot = api;
    if (typeof document === 'undefined') return;

    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    var P, dir, panel, tabCode, tabRoot, codeEdit, getText, built = false, sumEl, listEl, statEl;

    function pkgInCode() {
        var t = String(getText ? getText() : '').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
        var m = /^[ \t]*package\s+([^;\n]*?)\s*;/m.exec(t); return m ? m[1].replace(/\s+/g, '') : '';
    }
    function setRoot(r) {
        r = norm(r);
        var roots = readRoots().filter(function (x) { return !isUnder(dir, x); });     // bỏ gốc cũ nằm trên đường dẫn của file này
        if (r) roots.push(r);                                                           // '' = mặc định, không cần lưu
        writeRoots(roots); refreshLabel(); if (built) draw();
    }
    function refreshLabel() { var r = rootFor(dir); if (tabRoot) tabRoot.textContent = 'Source Root (' + (r || 'gốc') + ')'; }
    function segs() { return dir ? dir.split('/') : []; }
    function draw() {
        var cur = rootFor(dir), explicitRoot = cur !== '', exp = expectedPackage(dir, cur), declared = pkgInCode();
        listEl.textContent = '';
        var acc = '', chain = [{ path: '', name: '(gốc thư mục Java)' }];
        segs().forEach(function (s) { acc = acc ? acc + '/' + s : s; chain.push({ path: acc, name: s }); });
        chain.forEach(function (c, i) {
            var on = c.path === cur, row = el('label', 'dbp-row'); row.style.marginLeft = (i * 16) + 'px';
            var rb = el('input'); rb.type = 'radio'; rb.name = 'javaSrcRoot'; rb.checked = on; rb.onchange = function () { setRoot(c.path); };
            var txt = el('div', 'dbp-txt'), h = el('div', 'dbp-name', '📁 ' + c.name);
            if (on) h.appendChild(el('span', 'dbp-tag', 'Sources Root'));
            txt.appendChild(h);
            var rel = relDir(dir, c.path);
            txt.appendChild(el('div', 'dbp-sub', rel ? 'Chọn gốc ở đây → package của file này: ' + rel.split('/').join('.') : 'Chọn gốc ở đây → file này nằm ngay ở gốc: bỏ dòng package'));
            row.appendChild(rb); row.appendChild(txt); listEl.appendChild(row);
        });
        sumEl.textContent = '';
        sumEl.appendChild(el('div', 'dbp-name', 'File này: ' + (dir ? dir + '/' : '') + (P.file || '')));
        sumEl.appendChild(el('div', 'dbp-sub', exp ? 'Cần có dòng:  package ' + exp + ';' : 'File nằm ở Source Root → KHÔNG khai báo package (xoá dòng package nếu có).'));
        statEl.className = 'dbp-note';
        var shown = 'Trong code hiện tại: ' + (declared ? 'package ' + declared + ';' : '(không có dòng package)');
        if (declared === exp) { statEl.textContent = shown + '  ✔ khớp'; statEl.style.color = '#4ade80'; }
        else if (!declared && !explicitRoot) { statEl.textContent = shown + '  ⚠ chưa chọn Source Root nên chưa bắt lỗi; chọn gốc để kiểm tra nghiêm như java thật'; statEl.style.color = '#fbbf24'; }
        else { statEl.textContent = shown + '  ✘ không khớp — sẽ báo lỗi khi chạy'; statEl.style.color = '#f87171'; }
    }
    function build() {
        if (built) return; built = true; panel.textContent = '';
        panel.appendChild(el('div', 'dbp-help', 'Giống IntelliJ: chuột phải thư mục → Mark Directory as → Sources Root; giống VS Code: thư mục bạn mở làm gốc. Dòng package của file phải khớp đường dẫn từ Source Root tới file. Chọn 1 lần cho thư mục thì mọi file bên dưới dùng chung.'));
        sumEl = el('div', 'dbp-row'); sumEl.style.display = 'block'; sumEl.style.cursor = 'default'; panel.appendChild(sumEl);
        statEl = el('div', 'dbp-note'); panel.appendChild(statEl);
        var bar = el('div', 'dbp-bar'), b = el('button', 'code-btn', 'Mặc định (gốc thư mục Java)'); b.type = 'button'; b.onclick = function () { setRoot(''); }; bar.appendChild(b); panel.appendChild(bar);
        listEl = el('div', 'dbp-tree'); panel.appendChild(listEl);
        panel.appendChild(el('div', 'dbp-note', 'Chạy bằng terminal tương đương:  cd <Source Root>  →  javac <thư mục>/Ten.java  →  java <package>.Ten'));
    }
    function show(which) {
        var r = which === 'root';
        panel.classList.toggle('hidden', !r); codeEdit.classList.toggle('hidden', r);
        tabCode.classList.toggle('on', !r); tabRoot.classList.toggle('on', r);
        if (r) { build(); draw(); }
    }
    function init(payload, textFn) {
        panel = document.getElementById('rootPick'); tabCode = document.getElementById('tabCode'); tabRoot = document.getElementById('tabRoot'); codeEdit = document.getElementById('codeEdit');
        if (!panel || !tabCode || !tabRoot || !codeEdit) return;
        P = payload; dir = norm(P.dir); getText = textFn; refreshLabel();
        tabCode.onclick = function () { show('code'); }; tabRoot.onclick = function () { show('root'); };
    }
    api.init = init;
})(typeof window !== 'undefined' ? window : globalThis);
