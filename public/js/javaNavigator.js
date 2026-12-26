/* Trang soạn Java: tab "Navigator" (kiểu NetBeans → Members): cây lớp / hàm tạo / phương thức / thuộc tính kèm biểu tượng.
   Bấm 1 mục → về tab "Gõ code" và nhảy tới đúng dòng. Đọc code ngay trên trình duyệt, code đang viết dở vẫn đọc được phần đã đúng. */
(function (root) {
    'use strict';
    var MODS = /^(public|protected|private|static|final|abstract|synchronized|native|transient|volatile|strictfp|default|sealed)$/;
    var TYPE_KW = /^(class|interface|enum|record)$/;

    // tách token, bỏ chú thích; chuỗi/ký tự thay bằng "" để ngoặc bên trong không làm lệch
    function lex(src) {
        var re = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"""[\s\S]*?(?:"""|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|[\p{L}\p{N}_$]+|\.\.\.|->|\s+|[\s\S]/gu;
        var out = [], line = 1, m;
        while ((m = re.exec(src))) {
            var s = m[0];
            if (!/^(\/\/|\/\*|\s)/.test(s)) out.push({ v: s[0] === '"' || s[0] === "'" ? '""' : s, line: line });
            for (var i = 0; i < s.length; i++) if (s[i] === '\n') line++;
        }
        return out;
    }
    function join(ts) {
        return ts.map(function (t) { return t.v; }).join(' ').replace(/ ?([.<>\[\]]) ?/g, '$1').replace(/ ,/g, ',').replace(/>(?=[\p{L}_$])/gu, '> ').replace(/\] ?(?=[\p{L}_$])/gu, '] ').replace(/\?extends/g, '? extends ');
    }

    function parse(src) {
        var t = lex(String(src || '')), i = 0, n = t.length;
        function is(v) { return i < n && t[i].v === v; }
        function skipBlock(open, close) {          // đang đứng ở ngoặc mở → nhảy qua ngoặc đóng tương ứng
            var d = 0;
            for (; i < n; i++) { if (t[i].v === open) d++; else if (t[i].v === close && --d === 0) { i++; return; } }
        }
        function modifiers() {
            var mods = [], override = false;
            for (;;) {
                if (is('@') && t[i + 1] && t[i + 1].v !== 'interface') {
                    i++; if (t[i].v === 'Override') override = true; i++;
                    while (is('.')) i += 2;
                    if (is('(')) skipBlock('(', ')');
                } else if (i < n && MODS.test(t[i].v)) { mods.push(t[i].v); i++; }
                else if (is('non') && t[i + 1] && t[i + 1].v === '-') i += 3;
                else return { mods: mods, override: override };
            }
        }
        function node(kind, name, line, m) {
            var vis = ['public', 'protected', 'private'].filter(function (v) { return m.mods.indexOf(v) >= 0; })[0] || 'package';
            return { kind: kind, name: name, line: line, vis: vis, isStatic: m.mods.indexOf('static') >= 0, isAbstract: m.mods.indexOf('abstract') >= 0, override: m.override, type: '', params: '', children: [] };
        }
        function paramList() {                     // đang đứng ở "(" → "String ma, int tuoi"
            var from = i + 1; skipBlock('(', ')');
            var inner = t.slice(from, i - 1), parts = [[]], d = 0;
            inner.forEach(function (x) {
                if (x.v === '<' || x.v === '(') d++; else if (x.v === '>' || x.v === ')') d--;
                if (x.v === ',' && d === 0) parts.push([]); else parts[parts.length - 1].push(x);
            });
            return parts.map(function (p) { return join(p.filter(function (x, k) { return x.v !== 'final' && x.v !== '@' && (k === 0 || p[k - 1].v !== '@'); })); }).filter(Boolean).join(', ');
        }
        function typeDecl(m) {
            var kind = t[i].v; if (kind === '@') { kind = 'interface'; i++; }
            i++;
            if (i >= n) return null;
            var c = node(kind, t[i].v, t[i].line, m), comps = ''; i++;
            while (i < n && !is('{') && !is(';') && !is('}')) { if (is('(')) comps = paramList(); else i++; }
            if (comps) comps.split(', ').forEach(function (p) {
                var k = p.lastIndexOf(' '); if (k < 0) return;
                var f = node('field', p.slice(k + 1), c.line, { mods: ['private', 'final'] }); f.type = p.slice(0, k); c.children.push(f);
            });
            if (is('{')) { i++; body(c); }
            return c;
        }
        function enumConstants(c) {
            while (i < n && !is(';') && !is('}')) {
                var m = modifiers(); if (i >= n || is(';') || is('}')) break;
                var f = node('field', t[i].v, t[i].line, { mods: ['public', 'static', 'final'], override: m.override }); f.type = c.name; c.children.push(f); i++;
                if (is('(')) skipBlock('(', ')');
                if (is('{')) skipBlock('{', '}');
                if (is(',')) i++; else break;
            }
            if (is(';')) i++;
        }
        function body(c) {
            if (c.kind === 'enum') enumConstants(c);
            while (i < n) {
                if (is('}')) { i++; return; }
                if (is(';')) { i++; continue; }
                if (is('{')) { skipBlock('{', '}'); continue; }
                var m = modifiers();
                if (i >= n) return;
                if (is('{')) { skipBlock('{', '}'); continue; }                  // khối static { }
                if (TYPE_KW.test(t[i].v) && t[i + 1] && /^[\p{L}_$]/u.test(t[i + 1].v) || is('@')) { var sub = typeDecl(m); if (sub) c.children.push(sub); continue; }
                member(c, m);
            }
        }
        function member(c, m) {
            if (c.kind === 'interface' && m.mods.indexOf('private') < 0) m.mods.push('public');
            var head = [], d = 0;
            while (i < n) {
                var v = t[i].v;
                if (v === '<') d++; else if (v === '>') d--;
                if (d <= 0 && (v === '(' || v === '=' || v === ';' || v === ',' || v === '{' || v === '}')) break;
                head.push(t[i++]);
            }
            if (i >= n) return;
            if (head[0] && head[0].v === '<') { var k = 0, g = 0; for (; k < head.length; k++) { if (head[k].v === '<') g++; else if (head[k].v === '>' && --g === 0) break; } head = head.slice(k + 1); }
            if (is('}')) return;
            if (!head.length) { i++; return; }
            var name = head.pop();
            if (is('(')) {
                var ctor = !head.length && name.v === c.name;
                if (!ctor && !head.length) { skipBlock('(', ')'); return; }        // gõ dở, không phải khai báo
                var f = node(ctor ? 'ctor' : 'method', name.v, name.line, m);
                f.type = join(head); f.params = paramList();
                while (i < n && !is('{') && !is(';') && !is('}')) i++;
                if (is('{')) skipBlock('{', '}'); else if (is(';')) i++;
                c.children.push(f); return;
            }
            if (is('{')) { if (c.kind === 'record' && !head.length && name.v === c.name) skipBlock('{', '}'); return; }
            // thuộc tính (có thể nhiều tên: int a = 1, b, c[];)
            var dims = '';
            while (name.v === ']' || name.v === '[') { dims += name.v; name = head.pop(); if (!name) return; }
            var type = join(head);
            if (!type) { i++; return; }
            var add = function (nm, extra) { var f = node('field', nm.v, nm.line, m); f.type = type + extra; c.children.push(f); };
            add(name, dims ? '[]' : '');
            while (i < n) {
                if (is('=')) {                     // bỏ qua giá trị khởi tạo tới dấu , hoặc ; ở ngoài mọi ngoặc
                    var depth = 0;
                    for (i++; i < n; i++) {
                        var x = t[i].v;
                        if (x === '(' || x === '[' || x === '{') depth++;
                        else if (x === ')' || x === ']' || x === '}') { if (depth === 0) return; depth--; }
                        else if (depth === 0 && (x === ';' || (x === ',' && t[i + 1] && /^[\p{L}_$]/u.test(t[i + 1].v) && t[i + 2] && /^[=;,\[]$/.test(t[i + 2].v)))) break;
                    }
                }
                if (is(',') && t[i + 1]) { var nx = t[i + 1]; i += 2; var ex = ''; while (is('[') || is(']')) { if (t[i++].v === '[') ex += '[]'; } add(nx, ex); continue; }
                if (is(';')) i++;
                return;
            }
        }
        var top = [];
        while (i < n) {
            if (is('import') || is('package')) { while (i < n && !is(';')) i++; i++; continue; }
            var m = modifiers();
            if (i >= n) break;
            if (TYPE_KW.test(t[i].v) || is('@')) { var c = typeDecl(m); if (c) top.push(c); } else i++;
        }
        return top;
    }

    // ---- biểu tượng ----
    var SHAPE = {
        'class': '<rect x="2" y="2" width="8" height="8" rx="1" transform="rotate(45 6 6)" fill="#f59e0b" stroke="#b45309"/><circle cx="11" cy="11" r="3.5" fill="#fbbf24" stroke="#b45309"/>',
        'interface': '<circle cx="8" cy="8" r="6" fill="#a3e635" stroke="#4d7c0f"/><text x="8" y="11.2" font-size="9" font-weight="700" text-anchor="middle" fill="#1a2e05">I</text>',
        'enum': '<circle cx="8" cy="8" r="6" fill="#c4b5fd" stroke="#6d28d9"/><text x="8" y="11.2" font-size="9" font-weight="700" text-anchor="middle" fill="#2e1065">E</text>',
        'record': '<circle cx="8" cy="8" r="6" fill="#67e8f9" stroke="#0e7490"/><text x="8" y="11.2" font-size="9" font-weight="700" text-anchor="middle" fill="#083344">R</text>',
        ctor: '<path d="M8 2L14 8L8 14L2 8Z" fill="#facc15" stroke="#a16207"/>',
        method: '<circle cx="8" cy="8" r="5.5" fill="#f87171" stroke="#b91c1c"/>',
        field: '<rect x="3" y="3" width="10" height="10" rx="1.5" fill="#60a5fa" stroke="#1d4ed8"/>'
    };
    var BADGE = {
        'private': '<rect x="0.5" y="9" width="7" height="6" rx="1" fill="#fb923c" stroke="#7c2d12"/><path d="M2 9V7.5a2 2 0 014 0V9" fill="none" stroke="#fdba74" stroke-width="1.3"/>',
        'protected': '<path d="M4 8.5L8 12L4 15.5L0 12Z" fill="#fde047" stroke="#854d0e"/>',
        'package': '<path d="M4 8.5L8 15.5H0Z" fill="#4ade80" stroke="#166534"/>',
        'public': ''
    };
    function icon(kind, vis, isStatic) {
        var badge = /^(ctor|method|field)$/.test(kind) ? BADGE[vis] || '' : '';
        return '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">' + SHAPE[kind] + badge
            + (isStatic ? '<text x="12.5" y="7" font-size="8" font-weight="800" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="2" paint-order="stroke">S</text>' : '') + '</svg>';
    }
    function label(x) {
        if (x.kind === 'ctor') return x.name + '(' + x.params + ')';
        if (x.kind === 'method') return x.name + '(' + x.params + ')' + (x.type && x.type !== 'void' ? ' : ' + x.type : '') + (/^(toString|equals|hashCode)$/.test(x.name) && !x.isStatic ? ' ↑ Object' : x.override ? '  ↑' : '');
        if (x.kind === 'field') return x.name + ' : ' + x.type;
        return x.name;
    }
    var api = { parse: parse, label: label, icon: icon };
    if (typeof module === 'object' && module.exports) { module.exports = api; return; }
    root.JavaNavigator = api;

    // ---- giao diện ----
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    api.init = function (getText, goLine) {
        var tab = document.getElementById('tabNav'), panel = document.getElementById('navPanel'), edit = document.getElementById('codeEdit'),
            rootPanel = document.getElementById('rootPick'), tabCode = document.getElementById('tabCode'), tabRoot = document.getElementById('tabRoot');
        if (!tab || !panel || !edit) return;
        var opt = { fields: true, statics: true, nonPublic: true, byName: true, q: '' }, tree = el('div', 'nav-tree'), data = [];
        var bar = el('div', 'dbp-bar');
        var search = el('input', 'nav-search'); search.type = 'search'; search.placeholder = 'Members: tìm theo tên...';
        search.oninput = function () { opt.q = search.value.trim().toLowerCase(); draw(); };
        bar.appendChild(search);
        [['fields', 'Thuộc tính'], ['statics', 'Static'], ['nonPublic', 'Không public'], ['byName', 'Xếp theo tên']].forEach(function (o) {
            var l = el('label', 'nav-opt'), c = el('input'); c.type = 'checkbox'; c.checked = opt[o[0]]; c.onchange = function () { opt[o[0]] = c.checked; draw(); };
            l.appendChild(c); l.appendChild(document.createTextNode(' ' + o[1])); bar.appendChild(l);
        });
        var legend = el('div', 'nav-legend');
        [['class', 'public', 'Lớp'], ['ctor', 'public', 'Hàm tạo'], ['method', 'public', 'Phương thức'], ['field', 'public', 'Thuộc tính'], ['field', 'private', 'private (ổ khoá)'],
            ['method', 'protected', 'protected (hình thoi)'], ['method', 'package', 'mặc định (tam giác)'], ['method', 'public', 'static (chữ S)', true]].forEach(function (g) {
            var s = el('span', 'nav-key'); s.innerHTML = icon(g[0], g[1], g[3]); s.appendChild(document.createTextNode(g[2])); legend.appendChild(s);
        });
        panel.appendChild(bar); panel.appendChild(tree); panel.appendChild(legend);

        var ORDER = { ctor: 0, method: 1, field: 2 };
        function rank(x) { return x.kind in ORDER ? ORDER[x.kind] : 3; }
        function row(x, depth, into) {
            var isType = !(x.kind in ORDER);
            var kids = x.children.filter(function (k) {
                if (!(k.kind in ORDER)) return true;
                return (opt.fields || k.kind !== 'field') && (opt.statics || !k.isStatic) && (opt.nonPublic || k.vis === 'public') && (!opt.q || k.name.toLowerCase().indexOf(opt.q) >= 0);
            });
            if (opt.byName) kids.sort(function (a, b) { return rank(a) - rank(b) || a.name.localeCompare(b.name); });
            var b = el('button', 'nav-row' + (x.isAbstract ? ' abs' : '')); b.type = 'button'; b.style.paddingLeft = (8 + depth * 18) + 'px';
            b.innerHTML = icon(x.kind, x.vis, x.isStatic && !isType);
            b.appendChild(el('span', '', label(x))); b.title = (x.kind in ORDER ? x.vis + (x.isStatic ? ' static' : '') : x.kind) + ' — dòng ' + x.line;
            b.onclick = function () { show(false); tabCode.click(); goLine(x.line, x.name); };
            into.appendChild(b);
            kids.forEach(function (k) { row(k, depth + 1, into); });
        }
        function draw() {
            tree.textContent = '';
            if (!data.length) tree.appendChild(el('div', 'dbp-note', 'Chưa thấy class / interface / enum / record nào trong file này.'));
            data.forEach(function (c) { row(c, 0, tree); });
        }
        function show(on) {
            panel.classList.toggle('hidden', !on); tab.classList.toggle('on', on);
            if (!on) return;
            edit.classList.add('hidden'); if (rootPanel) rootPanel.classList.add('hidden');
            if (tabCode) tabCode.classList.remove('on'); if (tabRoot) tabRoot.classList.remove('on');
            data = parse(getText()); draw();
        }
        tab.addEventListener('click', function () { show(true); });
        if (tabCode) tabCode.addEventListener('click', function () { show(false); });
        if (tabRoot) tabRoot.addEventListener('click', function () { show(false); });
    };
})(typeof window !== 'undefined' ? window : globalThis);
