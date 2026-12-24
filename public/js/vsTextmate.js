// Tô màu bằng đúng engine + grammar + theme của VS Code (public/vendor/vscode, tải bằng scripts/vendor-vscode.js).
// QUY TẮC KHI THÊM NGÔN NGỮ: tìm grammar chính thức của VS Code trên mạng, không tự đoán màu.
// VsTextmate.render(code, lang, file) → HTML, hoặc null khi chưa nạp xong / không hỗ trợ.
(function () {
    'use strict';
    var BASE = '/vendor/vscode/';
    var BY_EXT = { java: 'source.java', py: 'source.python', cpp: 'source.cpp', c: 'source.cpp', h: 'source.cpp', hpp: 'source.cpp', hh: 'source.cpp', hxx: 'source.cpp', inl: 'source.cpp', ipp: 'source.cpp', tpp: 'source.cpp', sql: 'source.sql', r: 'source.r', html: 'text.html.basic', htm: 'text.html.basic', css: 'source.css', js: 'source.js', json: 'source.json', svg: 'text.xml' };
    var BY_LANG = { java: 'java', python: 'py', cpp: 'cpp', sql: 'sql', r: 'r', html: 'html' };
    var BRACKETS = ['#ffd700', '#da70d6', '#179fff'];
    var grammars = {}, loading = {}, cache = {}, registry = null, tm = null;

    function scopeOf(lang, file) {
        var ext = file && /\.([^.\/]+)$/.exec(file);
        ext = ext ? ext[1].toLowerCase() : BY_LANG[lang];
        return Object.prototype.hasOwnProperty.call(BY_EXT, ext) ? BY_EXT[ext] : null;   // .txt, .asm… → không tô ở đây
    }
    function script(name) {
        return new Promise(function (ok, fail) {
            var s = document.createElement('script');
            s.src = BASE + name; s.onload = ok; s.onerror = fail;
            document.head.appendChild(s);
        });
    }
    function json(name) { return fetch(BASE + name).then(function (r) { if (!r.ok) throw new Error(name); return r.json(); }); }
    function setup() {
        if (registry) return registry;
        registry = script('textmate.js').then(function () { return script('oniguruma.js'); }).then(function () {
            tm = window.vscodetextmate;
            var lib = fetch(BASE + 'onig.wasm').then(function (r) { return r.arrayBuffer(); })
                .then(function (b) { return window.onig.loadWASM(b); })
                .then(function () {
                    return { createOnigScanner: function (p) { return new window.onig.OnigScanner(p); }, createOnigString: function (s) { return new window.onig.OnigString(s); } };
                });
            return json('theme.json').then(function (theme) {
                return new tm.Registry({
                    onigLib: lib, theme: theme,
                    loadGrammar: function (scope) { return json(scope + '.json').then(function (g) { return tm.parseRawGrammar(JSON.stringify(g), scope + '.json'); }).catch(function () { return null; }); }
                });
            });
        });
        return registry;
    }
    function load(scope) {
        if (!loading[scope]) loading[scope] = setup().then(function (reg) {
            return reg.loadGrammar(scope).then(function (g) {
                grammars[scope] = { g: g, colors: reg.getColorMap() };
                window.dispatchEvent(new Event('vs-ready'));   // codeHighlight.js tô lại
            });
        }).catch(function (e) { console.warn('Không nạp được bộ tô màu VS Code', e); });
        return loading[scope];
    }
    function esc(v) { return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

    function render(code, lang, file) {
        var scope = scopeOf(lang, file);
        if (!scope) return null;
        var G = grammars[scope];
        if (!G) { load(scope); return null; }
        var old = cache[scope] || [], now = [], state = tm.INITIAL, depth = 0, out = [];
        code.split('\n').forEach(function (line, n) {
            var c = old[n];
            // dùng lại dòng cũ nếu chữ, trạng thái đầu dòng và cấp ngoặc không đổi → gõ phím không phải tô lại cả file
            if (!c || c.line !== line || c.depth !== depth || !c.from.equals(state)) {
                var r = G.g.tokenizeLine2(line, state, 500), html = '', d = depth;
                for (var i = 0; i < r.tokens.length; i += 2) {
                    var meta = r.tokens[i + 1], type = (meta >>> 8) & 3;   // 0 = mã, 1 = chú thích, 2 = chuỗi
                    var text = line.slice(r.tokens[i], i + 2 < r.tokens.length ? r.tokens[i + 2] : line.length);
                    var color = G.colors[(meta >>> 15) & 511];
                    var parts = type === 0 && scope.indexOf('source.') === 0 ? text.split(/([()\[\]{}])/) : [text];
                    for (var k = 0; k < parts.length; k++) {
                        if (!parts[k]) continue;
                        var col = color;
                        if (k % 2) col = BRACKETS[(/[(\[{]/.test(parts[k]) ? d++ : (d = Math.max(0, d - 1))) % 3];
                        html += '<span style="color:' + col + '">' + esc(parts[k]) + '</span>';
                    }
                }
                c = { line: line, from: state, to: r.ruleStack, depth: depth, end: d, html: html };
            }
            now.push(c); out.push(c.html); state = c.to; depth = c.end;
        });
        cache[scope] = now;
        return out.join('\n');
    }
    window.VsTextmate = { render: render };
})();
