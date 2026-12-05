// public/js/memScan.js — QUÉT CODE TRƯỚC KHI CHẠY: có lệnh chắc chắn gây TRÀN BỘ NHỚ là KHÔNG chạy, báo tràn bộ nhớ luôn.
// Dùng ở trình duyệt (codeEditor.js) và máy chủ (services/code/cppRunner.js). Chỉ bắt các mẫu RÕ RÀNG (ít báo nhầm):
//   1) vòng lặp vô hạn (while(true) / for(;;) / while True) KHÔNG có lối thoát mà cứ cấp phát thêm / in ra mãi
//   2) cấp phát một lần quá lớn: new T[N], malloc, vector(N), resize/reserve, mảng T a[N], string(N,..), [0]*N, new int[N] (Java)...
//   3) vòng lặp for với số lần cực lớn mà mỗi vòng đều thêm phần tử (push_back / append / add)
//   4) hàm đệ quy gọi chính nó mà KHÔNG có điều kiện dừng nào (không if / ?: / while / for / && / ||)
// scan(lang, code) → null (ổn) hoặc { line, why }.
(function (root) {
    'use strict';
    var LIMIT_BYTES = 256 * 1024 * 1024;          // một lần xin quá ~256 MB → tràn
    var LIMIT_ELEMS = 60 * 1000 * 1000;           // list/ArrayList/vòng lặp thêm phần tử quá ~60 triệu → tràn
    var KEYWORDS = /^(if|for|while|switch|catch|return|sizeof|else|do|new|delete|throw|case|using|namespace|class|struct|enum|union|typedef|template|operator|defined|decltype|alignof|static_assert)$/;

    // Bỏ chú thích + nội dung chuỗi/ký tự (giữ nguyên xuống dòng và độ dài để số dòng không lệch).
    function strip(code, lang) {
        var s = String(code), out = '', i = 0, n = s.length, c, d, q;
        while (i < n) {
            c = s[i]; d = s[i + 1];
            if (lang === 'python') {
                if (c === '#') { while (i < n && s[i] !== '\n') { out += ' '; i++; } continue; }
                if ((c === '"' || c === "'") && s[i + 1] === c && s[i + 2] === c) {          // chuỗi 3 dấu
                    q = c + c + c; out += q; i += 3;
                    while (i < n && s.substr(i, 3) !== q) { out += s[i] === '\n' ? '\n' : ' '; i++; }
                    if (i < n) { out += q; i += 3; } continue;
                }
            } else {
                if (c === '/' && d === '/') { while (i < n && s[i] !== '\n') { out += ' '; i++; } continue; }
                if (c === '/' && d === '*') { out += '  '; i += 2; while (i < n && !(s[i] === '*' && s[i + 1] === '/')) { out += s[i] === '\n' ? '\n' : ' '; i++; } if (i < n) { out += '  '; i += 2; } continue; }
            }
            if (c === '"' || c === "'") {
                if (lang !== 'python' && c === "'" && /\d/.test(s[i - 1] || '')) { out += c; i++; continue; }   // 1'000'000 (C++14)
                q = c; out += c; i++;
                while (i < n && s[i] !== q && s[i] !== '\n') { if (s[i] === '\\') { out += ' '; i++; } out += ' '; i++; }
                if (i < n && s[i] === q) { out += q; i++; } continue;
            }
            out += c; i++;
        }
        return out;
    }
    function lineOf(s, idx) { var n = 1; for (var i = 0; i < idx && i < s.length; i++) if (s.charCodeAt(i) === 10) n++; return n; }
    function matchBrace(s, open) {                // vị trí '}' khớp với '{' tại open (hoặc -1)
        var depth = 0;
        for (var i = open; i < s.length; i++) { if (s[i] === '{') depth++; else if (s[i] === '}') { depth--; if (depth === 0) return i; } }
        return -1;
    }
    function matchParen(s, open) {
        var depth = 0;
        for (var i = open; i < s.length; i++) { if (s[i] === '(') depth++; else if (s[i] === ')') { depth--; if (depth === 0) return i; } }
        return -1;
    }
    function bodyAfter(s, idx) {                  // thân lệnh bắt đầu từ idx: {...} hoặc 1 câu lệnh tới ';'
        var j = idx; while (j < s.length && /\s/.test(s[j])) j++;
        if (s[j] === '{') { var e = matchBrace(s, j); return e < 0 ? null : { text: s.slice(j + 1, e), start: j, end: e }; }
        var k = s.indexOf(';', j); return k < 0 ? null : { text: s.slice(j, k + 1), start: j, end: k };
    }

    // ---- tính biểu thức kích thước (chỉ số + hằng đã biết) ----
    function constMap(s, lang) {
        var m = {}, r;
        if (lang === 'cpp') {
            var re = /#\s*define\s+([A-Za-z_]\w*)[ \t]+([^\n]+)/g; while ((r = re.exec(s))) m[r[1]] = r[2].trim();
            re = /\b(?:const|constexpr)\s+(?:unsigned\s+|long\s+|signed\s+)*[\w:]+\s+([A-Za-z_]\w*)\s*=\s*([^;,]+)/g; while ((r = re.exec(s))) m[r[1]] = r[2].trim();
        } else if (lang === 'java') {
            var rj = /\b(?:final\s+)?(?:int|long|short)\s+([A-Za-z_]\w*)\s*=\s*([^;,]+)/g; while ((r = rj.exec(s))) if (/\bfinal\b/.test(s.slice(Math.max(0, r.index - 30), r.index + 12)) || /^[A-Z_0-9]+$/.test(r[1])) m[r[1]] = r[2].trim();
        } else {
            var rp = /^[ \t]*([A-Za-z_]\w*)[ \t]*=[ \t]*([^\n#]+)$/gm; while ((r = rp.exec(s))) m[r[1]] = r[2].trim();
        }
        m.INT_MAX = '2147483647'; m.UINT_MAX = '4294967295'; m.LLONG_MAX = '9223372036854775807'; m.LONG_MAX = '9223372036854775807'; m.ULLONG_MAX = '18446744073709551615';
        m.SIZE_MAX = '18446744073709551615'; m.INT_MIN = '-2147483648';
        m['Integer.MAX_VALUE'] = '2147483647'; m['Long.MAX_VALUE'] = '9223372036854775807'; m['Integer.MIN_VALUE'] = '-2147483648';
        m['sys.maxsize'] = '9223372036854775807';
        return m;
    }
    function evalNum(expr, consts) {
        var e = String(expr).trim(), k;
        if (!e) return null;
        for (var depth = 0; depth < 4; depth++) {
            e = e.replace(/\b(Integer|Long)\.MAX_VALUE\b|\bsys\.maxsize\b/g, function (m) { return '(' + consts[m] + ')'; });
            e = e.replace(/[A-Za-z_]\w*/g, function (id, off) {
                if (/^(e|E)$/.test(id)) return id;
                if (Object.prototype.hasOwnProperty.call(consts, id)) return '(' + consts[id] + ')';
                return id;
            });
        }
        e = e.replace(/(\d)(?:ull|llu|ll|ul|lu|u|l)\b/gi, '$1').replace(/(\d)L\b/g, '$1').replace(/(\d)_(?=\d)/g, '$1').replace(/\(\s*(?:long long|long|int|unsigned|size_t|double)\s*\)/g, '');
        e = e.replace(/\bpow\s*\(\s*([^,()]+),\s*([^()]+)\)/g, '(($1)**($2))').replace(/\bMath\.pow\s*\(\s*([^,()]+),\s*([^()]+)\)/g, '(($1)**($2))');
        for (var sh = 0; sh < 4; sh++) e = e.replace(/(\d+(?:\.\d+)?|\([^()]*\))\s*<<\s*(\d+|\([^()]*\))/g, '($1*2**$2)');      // a<<b tính theo số thực (JS << chỉ 32 bit)
        if (!/^[\d\s+\-*/()<<>.eE]*$/.test(e) || /[A-Za-z_]/.test(e.replace(/\d[eE][+-]?\d/g, '').replace(/\d\.\d*[eE]/g, ''))) return null;
        if (/(^|[^\d.])[eE]/.test(e)) return null;
        try { var v = Function('"use strict";return (' + e + ')')(); return typeof v === 'number' && isFinite(v) ? v : null; } catch (x) { return null; }
    }

    // ---- kích thước phần tử ----
    function eltSize(t) {
        t = String(t || '').replace(/\b(unsigned|signed|const|std::|static|long\s+long)\b/g, function (m) { return m.indexOf('long') === 0 ? 'long long' : ''; }).trim();
        if (/^(char|bool|int8_t|uint8_t|byte|boolean)$/.test(t)) return 1;
        if (/^(short|int16_t|uint16_t)$/.test(t)) return 2;
        if (/^(long long|long|double|int64_t|uint64_t|size_t|ll|ull|i64)$/.test(t)) return 8;
        if (/^(pair|tuple)/.test(t) || /\bpair\b/.test(t)) return 16;
        if (/^(string|vector|map|set)/.test(t)) return 32;
        return 4;
    }
    function fmtMB(b) { return b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB'; }
    function bytesWhy(what, b) { return what + ' xin ~' + fmtMB(b) + ' bộ nhớ một lần (vượt mức cho phép)'; }

    // ---- vòng lặp vô hạn / vòng lặp cực dài ----
    var EXIT_CPP = /\b(break|return|exit|_Exit|quick_exit|abort|terminate|goto|throw|pthread_exit)\b|std::exit/;
    var INPUT_CPP = /\b(cin|scanf|getline|getchar|gets|fgets|fscanf|read|ifstream|fin|istream|sscanf|getc|fread|sleep|usleep|this_thread|Sleep)\b/;
    var GROW_CPP = /\.\s*(push_back|emplace_back|push_front|emplace_front|push|emplace|insert|append|resize|assign|reserve)\s*\(|\bnew\b|\b(malloc|calloc|realloc|strdup)\s*\(|\bmake_(unique|shared)\b/;
    var OUT_CPP = /\b(cout|printf|puts|putchar|cerr|clog|fprintf|fputs|fwrite)\b|\bstd::cout/;

    function growthByString(body, names) {
        for (var i = 0; i < names.length; i++) {
            var n = names[i].replace(/[$]/g, '\\$');
            if (new RegExp('\\b' + n + '\\s*\\+=').test(body) || new RegExp('\\b' + n + '\\s*=\\s*' + n + '\\s*\\+').test(body)) return true;
        }
        return false;
    }

    // ================================ C++ ================================
    function scanCpp(raw) {
        var s = strip(raw, 'cpp'), consts = constMap(s, 'cpp'), m, re, hit;
        var strNames = []; re = /\b(?:std::)?string\s+(\w+)/g; while ((m = re.exec(s))) strNames.push(m[1]);
        var vecType = {}; re = /\bvector\s*<\s*([^<>]+(?:<[^<>]*>)?)\s*>\s*(\w+)/g; while ((m = re.exec(s))) vecType[m[2]] = m[1].trim();

        function infinite(kind, bodyStart, headIdx) {
            var b = bodyAfter(s, bodyStart); if (!b) return null;
            if (EXIT_CPP.test(b.text) || INPUT_CPP.test(b.text)) return null;
            if (GROW_CPP.test(b.text) || growthByString(b.text, strNames)) return { line: lineOf(s, headIdx), why: 'vòng lặp vô hạn (' + kind + ') không có lối thoát mà cứ cấp phát thêm bộ nhớ mãi (push_back / += / new...)' };
            if (OUT_CPP.test(b.text)) return { line: lineOf(s, headIdx), why: 'vòng lặp vô hạn (' + kind + ') không có lối thoát mà in ra mãi' };
            return null;
        }
        // while(true) / while(1)
        re = /\bwhile\s*\(\s*(?:true|1)\s*\)\s*(?!;)/g;
        while ((m = re.exec(s))) {
            var pre = s.slice(Math.max(0, m.index - 12), m.index);
            if (/\}\s*$/.test(pre) && /\bdo\b/.test(s.slice(Math.max(0, m.index - 4000), m.index))) {          // có thể là đuôi của do{...}while(true);
                var after = s.slice(m.index + m[0].length).trimStart(); if (after[0] === ';') continue;
            }
            if ((hit = infinite('while(true)', m.index + m[0].length, m.index))) return hit;
        }
        // for(;;)  /  for(init; true; step)
        re = /\bfor\s*\(/g;
        while ((m = re.exec(s))) {
            var po = m.index + m[0].length - 1, pc = matchParen(s, po); if (pc < 0) continue;
            var head = s.slice(po + 1, pc), parts = head.split(';');
            if (parts.length === 3 && /^\s*(true|1)?\s*$/.test(parts[1]) && !/[<>=!]/.test(parts[1])) { if ((hit = infinite('for(;;)', pc + 1, m.index))) return hit; }
            // for(...; i < N; ...) với N rất lớn + thân thêm phần tử
            if (parts.length === 3) {
                var cm = /^\s*[\w.]+\s*(<=|<)\s*(.+)$/.exec(parts[1]);
                if (cm) {
                    var N = evalNum(cm[2], consts);
                    if (N !== null && N >= LIMIT_ELEMS) {
                        var fb = bodyAfter(s, pc + 1);
                        if (fb && !EXIT_CPP.test(fb.text) && (/\.\s*(push_back|emplace_back|push_front|emplace_front|append)\s*\(/.test(fb.text) || growthByString(fb.text, strNames)))
                            return { line: lineOf(s, m.index), why: 'vòng lặp ' + String(N).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' lần mà mỗi vòng đều thêm phần tử → vượt bộ nhớ' };
                    }
                }
            }
        }
        // do { ... } while(true);
        re = /\bdo\s*\{/g;
        while ((m = re.exec(s))) {
            var ob = s.indexOf('{', m.index), cb = matchBrace(s, ob); if (cb < 0) continue;
            if (/^\s*while\s*\(\s*(true|1)\s*\)\s*;/.test(s.slice(cb + 1))) {
                var body = s.slice(ob + 1, cb);
                if (EXIT_CPP.test(body) || INPUT_CPP.test(body)) continue;
                if (GROW_CPP.test(body) || growthByString(body, strNames)) return { line: lineOf(s, m.index), why: 'vòng lặp vô hạn (do-while(true)) không có lối thoát mà cứ cấp phát thêm bộ nhớ mãi' };
                if (OUT_CPP.test(body)) return { line: lineOf(s, m.index), why: 'vòng lặp vô hạn (do-while(true)) không có lối thoát mà in ra mãi' };
            }
        }

        // ---- cấp phát quá lớn một lần ----
        function chk(idx, what, count, size) {
            var n = evalNum(count, consts); if (n === null || n < 0) return null;
            var b = n * size; if (b > LIMIT_BYTES) return { line: lineOf(s, idx), why: bytesWhy(what, b) };
            return null;
        }
        re = /\bnew\s+((?:unsigned\s+|signed\s+|long\s+|const\s+)*[\w:]+(?:\s*<[^<>]*>)?)\s*((?:\[[^\]]+\]\s*)+)/g;
        while ((m = re.exec(s))) {
            var dims = m[2].match(/\[([^\]]+)\]/g).map(function (x) { return x.slice(1, -1); }), prod = '1';
            dims = dims.map(function (d) { return '(' + d + ')'; }).join('*');
            if ((hit = chk(m.index, 'new ' + m[1].trim() + '[...]', dims, eltSize(m[1])))) return hit;
        }
        re = /\b(malloc|calloc|realloc)\s*\(/g;
        while ((m = re.exec(s))) {
            var po2 = m.index + m[0].length - 1, pc2 = matchParen(s, po2); if (pc2 < 0) continue;
            var arg = s.slice(po2 + 1, pc2).replace(/\bsizeof\s*\(\s*([^()]*?)\s*\)/g, function (_, t) { return String(eltSize(t.replace(/\*/g, '').trim())); });
            if (m[1] === 'calloc') { var cp = arg.split(','); if (cp.length === 2) arg = '(' + cp[0] + ')*(' + cp[1] + ')'; }
            if (m[1] === 'realloc') { var rp = arg.split(','); arg = rp[rp.length - 1]; }
            if ((hit = chk(m.index, m[1] + '()', arg, 1))) return hit;
        }
        // vector<vector<T>> v(N, vector<T>(M))
        re = /\bvector\s*<\s*vector\s*<\s*([^<>]+?)\s*>\s*>\s*\w*\s*\(\s*([^,()]+)\s*,\s*vector\s*<[^<>]+>\s*\(\s*([^,()]+)/g;
        while ((m = re.exec(s))) { if ((hit = chk(m.index, 'vector 2 chiều', '(' + m[2] + ')*(' + m[3] + ')', eltSize(m[1])))) return hit; }
        // vector<T> v(N ...)   (ngoặc tròn; ngoặc nhọn là danh sách khởi tạo → bỏ qua)
        re = /\bvector\s*<\s*([^<>]+(?:<[^<>]*>)?)\s*>\s*\w*\s*\(\s*([^,()]+)/g;
        while ((m = re.exec(s))) { if ((hit = chk(m.index, 'vector<' + m[1].trim() + '>(N)', m[2], eltSize(m[1])))) return hit; }
        // string s(N, 'c') / string(N, 'c')
        re = /\b(?:std::)?string\s*\w*\s*\(\s*([^,()]+)\s*,\s*'/g;
        while ((m = re.exec(s))) { if ((hit = chk(m.index, 'string(N, ký tự)', m[1], 1))) return hit; }
        // v.resize(N) / v.reserve(N) / v.assign(N, x)
        re = /(\w+)\s*\.\s*(resize|reserve|assign)\s*\(\s*([^,()]+)/g;
        while ((m = re.exec(s))) {
            var sz = vecType[m[1]] ? eltSize(vecType[m[1]]) : (strNames.indexOf(m[1]) >= 0 ? 1 : 4);
            if ((hit = chk(m.index, m[1] + '.' + m[2] + '(N)', m[3], sz))) return hit;
        }
        // mảng: T a[N][M];
        re = /\b((?:unsigned\s+|signed\s+)?(?:long\s+long|long|int|short|char|bool|double|float|int8_t|int16_t|int32_t|int64_t|uint8_t|uint16_t|uint32_t|uint64_t|size_t|ll|ull))\s+\w+\s*((?:\[[^\]]+\]\s*)+)(?=[;=,{)])/g;
        while ((m = re.exec(s))) {
            var d2 = m[2].match(/\[([^\]]+)\]/g).map(function (x) { return '(' + x.slice(1, -1) + ')'; }).join('*');
            if ((hit = chk(m.index, 'mảng ' + m[1].trim() + '[...]', d2, eltSize(m[1])))) return hit;
        }

        // ---- đệ quy không có điều kiện dừng ----
        var seen = {};
        re = /(^|[\s*&>,;{}:])([A-Za-z_]\w*)\s*\(([^()]*)\)\s*(?:const\s*)?(?:noexcept\s*)?\{/g;
        while ((m = re.exec(s))) {
            var name = m[2]; if (KEYWORDS.test(name) || seen[name]) continue;
            var before = s.slice(Math.max(0, m.index - 40), m.index + m[1].length);
            if (!/[\w*&>]\s*$/.test(before) && !/^\s*$/.test(m[1])) continue;                  // phải có kiểu trả về đứng trước (loại bỏ lời gọi hàm)
            if (!/\b(void|int|long|double|float|bool|char|auto|string|unsigned|short|ll|size_t|T|vector\s*<[^>]*>|\w+\s*[*&]?)\s*[*&]?\s*$/.test(before)) continue;
            var ob2 = s.indexOf('{', m.index + m[0].length - 1), cb2 = matchBrace(s, ob2); if (cb2 < 0) continue;
            var fbody = s.slice(ob2 + 1, cb2);
            // Lời gọi có qualifier (QLH::nhap(), obj.nhap(), p->nhap()) là gọi hàm của lớp cha / đối tượng khác, KHÔNG phải tự gọi lại chính nó
            var selfBody = fbody.replace(new RegExp('(?:::|\\.|->)\\s*' + name + '\\s*\\(', 'g'), ' (');
            if (!new RegExp('\\b' + name + '\\s*\\(').test(selfBody)) continue;
            if (/\b(if|switch|while|for|try|else|exit|abort|throw|goto)\b|\?|&&|\|\||\bassert\b/.test(fbody)) continue;
            var rest = s.slice(0, m.index) + ' ' + s.slice(cb2 + 1);
            if (name !== 'main' && !new RegExp('\\b' + name + '\\s*\\(').test(rest)) continue;       // không ai gọi → không chạy tới
            seen[name] = 1;
            return { line: lineOf(s, m.index), why: 'hàm ' + name + '() gọi lại chính nó mà không có điều kiện dừng → đệ quy vô hạn, tràn ngăn xếp/bộ nhớ' };
        }
        return null;
    }

    // ================================ Java ================================
    function scanJava(raw) {
        var s = strip(raw, 'java'), consts = constMap(s, 'java'), m, re, hit;
        var EXIT = /\b(break|return|System\.exit|throw|Runtime)\b/, INPUT = /\b(Scanner|BufferedReader|readLine|nextInt|nextLine|next|read|System\.in|Thread\.sleep|hasNext\w*)\b/;
        var GROW = /\.\s*(add|addAll|append|put|offer|push|addFirst|addLast|insert)\s*\(|\bnew\s+\w+\s*\[/;
        var OUT = /System\.(out|err)\.(print|println|printf|write)/;
        var strNames = []; re = /\bString\s+(\w+)/g; while ((m = re.exec(s))) strNames.push(m[1]);
        function infinite(kind, st, idx) {
            var b = bodyAfter(s, st); if (!b || EXIT.test(b.text) || INPUT.test(b.text)) return null;
            if (GROW.test(b.text) || growthByString(b.text, strNames)) return { line: lineOf(s, idx), why: 'vòng lặp vô hạn (' + kind + ') không có lối thoát mà cứ thêm phần tử / nối chuỗi mãi → OutOfMemoryError' };
            if (OUT.test(b.text)) return { line: lineOf(s, idx), why: 'vòng lặp vô hạn (' + kind + ') không có lối thoát mà in ra mãi' };
            return null;
        }
        re = /\bwhile\s*\(\s*true\s*\)\s*/g;
        while ((m = re.exec(s))) { if (/\}\s*$/.test(s.slice(Math.max(0, m.index - 6), m.index)) && s.slice(m.index + m[0].length).trimStart()[0] === ';') continue; if ((hit = infinite('while(true)', m.index + m[0].length, m.index))) return hit; }
        re = /\bfor\s*\(\s*;\s*;\s*\)\s*/g;
        while ((m = re.exec(s))) { if ((hit = infinite('for(;;)', m.index + m[0].length, m.index))) return hit; }
        function chk(idx, what, count, size) { var n = evalNum(count, consts); if (n === null || n < 0) return null; var b = n * size; return b > LIMIT_BYTES ? { line: lineOf(s, idx), why: bytesWhy(what, b) + ' (java.lang.OutOfMemoryError)' } : null; }
        re = /\bnew\s+(byte|boolean|char|short|int|float|long|double|[A-Z]\w*(?:\s*<[^<>]*>)?)\s*((?:\[[^\]]*\]\s*)+)/g;
        while ((m = re.exec(s))) {
            var ds = (m[2].match(/\[([^\]]+)\]/g) || []).map(function (x) { return '(' + x.slice(1, -1) + ')'; }); if (!ds.length) continue;
            if ((hit = chk(m.index, 'new ' + m[1] + '[...]', ds.join('*'), ({ byte: 1, boolean: 1, char: 2, short: 2, int: 4, float: 4, long: 8, double: 8 })[m[1]] || 4))) return hit;
        }
        re = /\bnew\s+(?:ArrayList|ArrayDeque|StringBuilder|StringBuffer|Vector|HashMap|HashSet|PriorityQueue)\s*(?:<[^<>]*>)?\s*\(\s*([^()]+)\)/g;
        while ((m = re.exec(s))) { if ((hit = chk(m.index, 'new ' + /new\s+(\w+)/.exec(m[0])[1] + '(N)', m[1], 4))) return hit; }
        re = /\bfor\s*\(\s*(?:int|long)\s+\w+\s*=\s*[^;]+;\s*\w+\s*(<=|<)\s*([^;]+);[^)]*\)\s*/g;
        while ((m = re.exec(s))) {
            var N = evalNum(m[2], consts);
            if (N !== null && N >= LIMIT_ELEMS) { var fb = bodyAfter(s, m.index + m[0].length); if (fb && !EXIT.test(fb.text) && (/\.\s*(add|append|put|push|offer|addLast)\s*\(/.test(fb.text) || growthByString(fb.text, strNames))) return { line: lineOf(s, m.index), why: 'vòng lặp ' + N + ' lần mà mỗi vòng đều thêm phần tử → vượt bộ nhớ' }; }
        }
        var seen = {};
        re = /\b(?:public|private|protected|static|final|synchronized|\s)+[\w<>\[\],.?]+\s+([A-Za-z_]\w*)\s*\(([^()]*)\)\s*(?:throws\s+[\w., ]+)?\{/g;
        while ((m = re.exec(s))) {
            var name = m[1]; if (KEYWORDS.test(name) || seen[name]) continue;
            var ob = s.indexOf('{', m.index + m[0].length - 1), cb = matchBrace(s, ob); if (cb < 0) continue;
            var fbody = s.slice(ob + 1, cb);
            if (!new RegExp('\\b' + name + '\\s*\\(').test(fbody) || /\b(if|switch|while|for|try|else|throw|System\.exit)\b|\?|&&|\|\|/.test(fbody)) continue;
            if (name !== 'main' && !new RegExp('\\b' + name + '\\s*\\(').test(s.slice(0, m.index) + ' ' + s.slice(cb + 1))) continue;
            seen[name] = 1; return { line: lineOf(s, m.index), why: 'phương thức ' + name + '() gọi lại chính nó mà không có điều kiện dừng → StackOverflowError / tràn bộ nhớ' };
        }
        return null;
    }

    // ================================ Python ================================
    function pyBlock(lines, i) {                 // khối thụt lề ngay sau dòng i
        var base = /^\s*/.exec(lines[i])[0].length, out = [], j = i + 1;
        for (; j < lines.length; j++) { if (!lines[j].trim()) { out.push(lines[j]); continue; } if (/^\s*/.exec(lines[j])[0].length <= base) break; out.push(lines[j]); }
        return out.join('\n');
    }
    function scanPython(raw) {
        var s = strip(raw, 'python'), lines = s.split('\n'), consts = constMap(s, 'python'), hit;
        var EXIT = /\b(break|return|exit|quit|raise|os\._exit)\b|sys\.exit/, INPUT = /\b(input|stdin|readline|readlines|sleep|recv|accept|get)\b\s*\(?|sys\.stdin/;
        var GROW = /\.\s*(append|extend|insert|add|update|appendleft|put)\s*\(|\w+\s*\+=\s*(\[|'|"|\w+\s*\*)|\b(\w+)\s*=\s*\3\s*\+\s*(\[|'|")/;
        var OUT = /\bprint\s*\(/;
        function chk(ln, what, count, size) { var n = evalNum(count, consts); if (n === null || n < 0) return null; var b = n * size; return b > LIMIT_BYTES ? { line: ln, why: bytesWhy(what, b) + ' (MemoryError)' } : null; }
        for (var i = 0; i < lines.length; i++) {
            var L = lines[i], ln = i + 1, m;
            if (/^\s*while\s+(True|1)\s*:\s*$/.test(L)) {
                var b = pyBlock(lines, i);
                if (!EXIT.test(b) && !INPUT.test(b)) {
                    if (GROW.test(b)) return { line: ln, why: 'vòng lặp vô hạn (while True) không có lối thoát mà cứ thêm phần tử / nối chuỗi mãi → MemoryError' };
                    if (OUT.test(b)) return { line: ln, why: 'vòng lặp vô hạn (while True) không có lối thoát mà in ra mãi' };
                }
            }
            if ((m = /^\s*for\s+\w+\s+in\s+range\s*\(\s*([^,()]+(?:\([^()]*\))?[^,()]*)\)\s*:\s*$/.exec(L))) {
                var N = evalNum(m[1], consts);
                if (N !== null && N >= LIMIT_ELEMS) { var fb = pyBlock(lines, i); if (!EXIT.test(fb) && /\.\s*(append|extend|add|appendleft)\s*\(|\w+\s*\+=\s*(\[|'|")/.test(fb)) return { line: ln, why: 'vòng lặp ' + N + ' lần mà mỗi vòng đều thêm phần tử → MemoryError' }; }
            }
            var re, mm;
            re = /\[[^\[\]]*\]\s*\*\s*([\w.*+\-()]+)/g; while ((mm = re.exec(L))) { if ((hit = chk(ln, '[x] * N', mm[1], 8))) return hit; }
            re = /['"][^'"]*['"]\s*\*\s*([\w.*+\-()]+)/g; while ((mm = re.exec(L))) { if ((hit = chk(ln, "'x' * N", mm[1], 1))) return hit; }
            re = /\b(?:list|tuple|set)\s*\(\s*range\s*\(\s*([^,()]+)\)\s*\)/g; while ((mm = re.exec(L))) { if ((hit = chk(ln, 'list(range(N))', mm[1], 32))) return hit; }
            re = /\b(?:bytearray|bytes)\s*\(\s*([^,()]+)\)/g; while ((mm = re.exec(L))) { if ((hit = chk(ln, 'bytearray(N)', mm[1], 1))) return hit; }
            re = /\[[^\[\]]+\bfor\s+\w+\s+in\s+range\s*\(\s*([^,()]+)\)\s*\]/g; while ((mm = re.exec(L))) { if ((hit = chk(ln, 'list comprehension range(N)', mm[1], 32))) return hit; }
        }
        // đệ quy không điều kiện dừng
        var seen = {};
        for (var k = 0; k < lines.length; k++) {
            var dm = /^(\s*)def\s+(\w+)\s*\(/.exec(lines[k]); if (!dm || seen[dm[2]]) continue;
            var body = pyBlock(lines, k), name = dm[2];
            // super().nhap() / Cha.nhap(self) / obj.nhap() là gọi hàm của lớp cha / đối tượng khác — chỉ self.nhap() hoặc nhap() mới là tự gọi lại
            var selfBody = body.replace(new RegExp('\\b(?!self\\b|cls\\b)\\w+(?:\\([^()]*\\))?\\s*\\.\\s*' + name + '\\s*\\(', 'g'), ' (');
            if (!new RegExp('\\b' + name + '\\s*\\(').test(selfBody)) continue;
            if (/\b(if|elif|while|for|try|except|raise|assert|and|or|else|yield|lambda|exit)\b|\bsys\.exit/.test(body)) continue;
            var rest = lines.slice(0, k).concat(lines.slice(k + 1 + body.split('\n').length)).join('\n');
            if (!new RegExp('\\b' + name + '\\s*\\(').test(rest)) continue;
            seen[name] = 1; return { line: k + 1, why: 'hàm ' + name + '() gọi lại chính nó mà không có điều kiện dừng → đệ quy vô hạn (RecursionError / tràn bộ nhớ)' };
        }
        return null;
    }

    function scan(lang, code) {
        try {
            if (lang === 'cpp') return scanCpp(code);
            if (lang === 'java') return scanJava(code);
            if (lang === 'python') return scanPython(code);
        } catch (e) { /* lỗi bất ngờ của bộ quét → không chặn, để bộ giới hạn lúc chạy lo */ }
        return null;
    }
    function message(r) { return '[⚠ TRÀN BỘ NHỚ — dòng ' + r.line + ': ' + r.why + '. Đã phát hiện trước khi chạy nên KHÔNG chạy code.]'; }

    root.MemScan = { scan: scan, message: message, _evalNum: evalNum };
    if (typeof module !== 'undefined' && module.exports) module.exports = root.MemScan;
})(typeof window !== 'undefined' ? window : globalThis);
