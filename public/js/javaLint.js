/* Báo lỗi Java ngay khi đang gõ (kiểu NetBeans): giữ số dòng, thêm dấu đỏ ở lề + gạch lượn sóng dưới chỗ sai.
 * Dùng trình dịch JS sẵn có (JavaJs.translate: chỉ dịch, không chạy) nên không bắt được hết mọi lỗi của javac. */
(function (root) {
    'use strict';
    // [{line, msg}] của file đang sửa
    function diagnose(source, context) {
        var lines = String(source).split('\n'), out = [], seen = {};
        var me = String(context.file || 'Main.java').split('/').pop();
        for (var round = 0; round < 8; round++) {
            var found = [];
            try { root.JavaJs.translate(lines.join('\n'), context); break; }
            catch (e) {
                String(e.message).split('\n').forEach(function (l) {
                    var m = /^(.*?):(\d+): error: (.*)$/.exec(l);
                    // "chưa hỗ trợ" là giới hạn của trình JS, không phải lỗi của code
                    if (m && m[1].split('/').pop() === me && !/chưa hỗ trợ/.test(m[3])) found.push({ line: +m[2], msg: m[3] });
                });
            }
            var more = false;
            found.forEach(function (f) {
                var k = f.line + f.msg; if (seen[k]) return; seen[k] = 1; out.push(f);
                // tìm tiếp lỗi phía sau: tạm bỏ câu lệnh lỗi (không bỏ dòng khai báo, kẻo sinh lỗi giả)
                var s = (lines[f.line - 1] || '').trim();
                if (/không tìm thấy|incompatible types/.test(f.msg) && /;$/.test(s) && !/^(final\s+)?[\w$<>\[\],.?]+(\s+|\s*\[\]\s*)[A-Za-z_$][\w$]*\s*(=|;|,|\[)/.test(s)) { lines[f.line - 1] = ';'; more = true; }
            });
            if (!more) break;
        }
        // trình JS không kiểm tra tên phương thức → bắt riêng lỗi gõ sai hay gặp System.out.xxx
        String(source).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"/g, function (m) { return m.replace(/[^\n]/g, ' '); }).split('\n').forEach(function (l, i) {
            var m = /\bSystem\.(?:out|err)\.(\w+)\s*\(/.exec(l);
            if (m && !/^(print|println|printf|format|write|writeBytes|flush|append|close|checkError|equals|hashCode|toString|getClass)$/.test(m[1])) out.push({ line: i + 1, msg: 'không tìm thấy phương thức "' + m[1] + '"' });
        });
        return out.sort(function (a, b) { return a.line - b.line; });
    }

    function attach(ed, gutter, o) {
        var errs = [], timer = null, files = [], layer = document.createElement('pre');
        var css = document.createElement('style');
        css.textContent = '.code-gutter.lint{padding-left:20px}.code-gutter.lint .fg-r{position:relative}' +
            '.fg-r.jl-err::before{content:"!";position:absolute;left:-16px;top:3px;width:14px;height:14px;border-radius:50%;background:#e5484d;color:#fff;font:700 11px/14px sans-serif;text-align:center}' +
            '.fg-r.jl-err{cursor:pointer}.jl-layer{position:absolute;margin:0;border:0;overflow:hidden;white-space:pre;pointer-events:none;box-sizing:border-box;color:transparent;z-index:2;background:none}' +
            '.jl-layer u{text-decoration:underline wavy #f14c4c;text-decoration-skip-ink:none}';
        document.head.appendChild(css);
        gutter.classList.add('lint');
        layer.className = 'jl-layer'; layer.setAttribute('aria-hidden', 'true');
        ed.parentNode.style.position = 'relative'; ed.parentNode.appendChild(layer);
        function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
        function place() {
            var cs = getComputedStyle(ed);
            ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'tabSize', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].forEach(function (k) { layer.style[k] = cs[k]; });
            layer.style.left = ed.offsetLeft + 'px'; layer.style.top = ed.offsetTop + 'px';
            layer.style.width = ed.clientWidth + 'px'; layer.style.height = ed.clientHeight + 'px';
            layer.scrollTop = ed.scrollTop; layer.scrollLeft = ed.scrollLeft;
        }
        function paint() {
            var rows = gutter.querySelectorAll('.fg-r'), at = {}, i;
            for (i = 0; i < rows.length; i++) { rows[i].classList.remove('jl-err'); rows[i].removeAttribute('title'); }
            errs.forEach(function (e) {
                var r = -1; for (var j = 0; j < rows.length && parseInt(rows[j].textContent, 10) <= e.line; j++) r = j;   // khối đang gấp → đánh ở dòng gấp
                if (r >= 0) (at[r] = at[r] || []).push(e);
            });
            var shown = ed.value.split('\n'), html = shown.map(esc);
            Object.keys(at).forEach(function (r) {
                var row = rows[r], text = shown[r] || '', msg = at[r].map(function (e) { return 'Dòng ' + e.line + ': ' + e.msg; }).join('\n');
                row.classList.add('jl-err'); row.title = msg;
                if (parseInt(row.textContent, 10) !== at[r][0].line) return;
                var word = (/"([^"]+)"/.exec(at[r][0].msg) || [])[1], a = word ? text.search(new RegExp('(?<![\\w$])' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w$])')) : -1, b;
                if (a >= 0) b = a + word.length; else { a = Math.max(0, text.search(/\S/)); b = text.length; }
                if (b > a) html[r] = esc(text.slice(0, a)) + '<u>' + esc(text.slice(a, b)) + '</u>' + esc(text.slice(b));
            });
            layer.innerHTML = errs.length ? html.join('\n') + '\n\n' : '';
            place();
        }
        function check() {
            try { errs = diagnose(o.text(), { dir: o.dir(), file: o.file, strictPackage: o.strict(), files: files }); } catch (e) { errs = []; }
            paint();
        }
        function later() { clearTimeout(timer); timer = setTimeout(check, 600); }
        ed.addEventListener('input', function () { layer.innerHTML = ''; later(); });
        ed.addEventListener('scroll', place);
        gutter.addEventListener('click', function (ev) { var r = ev.target.closest && ev.target.closest('.jl-err'); if (r && ev.target === r) o.show(r.title); });
        new MutationObserver(paint).observe(gutter, { childList: true });   // lề được vẽ lại khi gõ/gấp khối
        if (window.ResizeObserver) new ResizeObserver(place).observe(ed);
        later();
        // lớp khai báo ở file khác: nạp một lần, tránh báo nhầm "không tìm thấy"
        o.files().then(function (f) { files = f; later(); }).catch(function () { });
        return { check: check };
    }
    root.JavaLint = { diagnose: diagnose, attach: attach };
    if (typeof module !== 'undefined') module.exports = root.JavaLint;
})(typeof window !== 'undefined' ? window : globalThis);
