// Tô màu code (google-code-prettify tự host ở /vendor/prettify). Ô soạn: lớp <pre> nằm sau textarea chữ trong suốt.
(function () {
    var PR = window.PR;
    if (!PR) return;
    var MAX = 200000; // file dài hơn thì để chữ thường cho khỏi giật
    PR.registerLangHandler(PR.createSimpleLexer([
        ['com', /^;[^\r\n]*/, null, ';'],
        ['str', /^(?:"[^"\r\n]*"?|'[^'\r\n]*'?)/, null, '"\''],
        ['pln', /^\s+/, null, ' \r\n\t']
    ], [
        ['kwd', /^(?:mov|add|adc|sub|sbb|mul|imul|div|idiv|inc|dec|cmp|and|or|xor|not|neg|shl|shr|sal|sar|rol|ror|rcl|rcr|push|pop|pusha|popa|pushf|popf|call|ret|int|iret|jmp|j[a-z]{1,3}|loop[a-z]*|lea|xchg|nop|hlt|rep[a-z]*|movs[bw]|cmps[bw]|stos[bw]|lods[bw]|scas[bw]|cld|std|clc|stc|cli|sti|cbw|cwd|test|in|out|org|db|dw|dd|equ|proc|endp|macro|endm|segment|ends|end|include|offset|ptr|byte|word)\b/i],
        ['typ', /^(?:[abcd][xhl]|si|di|bp|sp|cs|ds|es|ss|ip)\b/i],
        ['lit', /^(?:\d[0-9a-f]*h|[01]+b|\d+)\b/i],
        ['pln', /^[a-z_@.?$][\w@.?$]*/i],
        ['pun', /^[^\s\w;"']/]
    ]), ['asm']);

    var m = location.pathname.match(/^\/code\/([^/]+)/);
    var lang = { emu8086: 'asm', cpp: 'cpp', java: 'java', python: 'py', sql: 'sql', r: 'r', html: 'html' }[m && m[1]] || null;

    var fileName = null;   // đuôi file quyết định grammar (vd style.css trong trang HTML)
    try { fileName = JSON.parse(document.getElementById('payload').textContent).file; } catch (e) {}

    function render(text) {
        if (text.length > MAX) return null;
        var vs = window.VsTextmate && window.VsTextmate.render(text, m && m[1], fileName);
        if (typeof vs === 'string') return vs;
        var esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return PR.prettyPrintOne(esc, lang);
    }

    function overlay(ta) {
        var pre = document.createElement('pre');
        pre.className = 'hl hl-layer';
        pre.setAttribute('aria-hidden', 'true');
        ta.parentNode.insertBefore(pre, ta);
        ta.parentNode.style.position = 'relative';
        var last = null;
        function place() {
            var cs = getComputedStyle(ta);
            ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'tabSize', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']
                .forEach(function (k) { pre.style[k] = cs[k]; });
            pre.style.left = ta.offsetLeft + 'px';
            pre.style.top = ta.offsetTop + 'px';
            pre.style.width = ta.clientWidth + 'px';
            pre.style.height = ta.clientHeight + 'px';
            pre.scrollTop = ta.scrollTop;
            pre.scrollLeft = ta.scrollLeft;
        }
        function paint() {
            if (ta.value === last) return;
            last = ta.value;
            var html = render(last);
            ta.classList.toggle('hl-on', html !== null);
            pre.style.display = html === null ? 'none' : '';      // không tô màu thì ẩn hẳn lớp nền, kẻo nó che mất chữ
            // "\n" đầu bị <pre> nuốt; dòng đệm cuối để cuộn khớp với textarea
            pre.innerHTML = html === null ? '' : html + '\n\n';
            place();
        }
        window.addEventListener('vs-ready', function () { last = null; paint(); });
        ta.addEventListener('input', paint);
        ta.addEventListener('scroll', place);
        if (window.ResizeObserver) new ResizeObserver(place).observe(ta);
        setInterval(function () { paint(); place(); }, 150); // bắt cả khi code gán ta.value (mở file, gấp khối…)
        paint();
    }

    ['editor', 'hxEditor'].forEach(function (id) {
        var ta = document.getElementById(id);
        if (ta) overlay(ta);
    });

    var hist = document.getElementById('histCode');
    if (hist) {
        var mo = new MutationObserver(paint);
        window.addEventListener('vs-ready', function () { paint(); });
        function paint() {
            mo.disconnect();
            var html = render(hist.textContent);
            hist.classList.add('hl');
            if (html !== null) hist.innerHTML = html;
            mo.observe(hist, { childList: true, characterData: true, subtree: true });
        }
        mo.observe(hist, { childList: true, characterData: true, subtree: true });
    }
})();
