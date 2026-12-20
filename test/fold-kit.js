// Test: public/js/foldKit.js — dò khối C++/HTML/CSS/JS, thu gọn / mở (lồng nhau), bảo vệ dòng thu gọn khi sửa
const assert = require('assert');
const K = require('../public/js/foldKit');

const byStart = (rs) => { const m = {}; rs.forEach((r) => { m[r.s] = r; }); return m; };
const R = (s, e, h) => ({ s, e, h });

// --- cấu hình theo đuôi file
assert.ok(K.cfgFor('cpp', 'a.cpp') && K.cfgFor('cpp', 'a.h'));
assert.strictEqual(K.cfgFor('cpp', 'input.txt'), null);          // file dữ liệu: không gấp
assert.strictEqual(K.cfgFor('emu8086', 'a.asm'), null);
assert.ok(K.cfgFor('html', 'index.html').html && K.cfgFor('html', 'a.css') && K.cfgFor('html', 'a.js') && K.cfgFor('html', 'a.json'));
assert.strictEqual(K.cfgFor('html', 'a.txt'), null);

// --- C++: ngoặc, chuỗi/ký tự chứa ngoặc, else, chú thích nhiều dòng
const cpp = [
    '#include <iostream>',          // 0
    'using namespace std;',         // 1
    'struct A {',                   // 2
    '    int x;',                   // 3
    '};',                           // 4
    'int main() {',                 // 5
    '    string s = "{ not a brace";', // 6
    "    char c = '}';",            // 7
    '    if (x) {',                 // 8
    '        foo();',               // 9
    '    } else {',                 // 10
    '        bar();',               // 11
    '    }',                        // 12
    '    /* multi',                 // 13
    '       line */',               // 14
    '    int n = 1\'000;',          // 15  (dấu phân cách hàng nghìn không phải ký tự)
    '    // } đây là chú thích {',   // 16
    '    return 0;',                // 17
    '}',                            // 18
].join('\n');
const cr = byStart(K.computeRanges(cpp, K.cfgFor('cpp', 'a.cpp')));
assert.deepStrictEqual(cr[2], R(2, 4, true));
assert.deepStrictEqual(cr[5], R(5, 18, true));
assert.deepStrictEqual(cr[8], R(8, 9, false));       // "} else {" ở dòng 10 vẫn hiện
assert.deepStrictEqual(cr[10], R(10, 12, true));
assert.deepStrictEqual(cr[13], R(13, 14, true));
assert.strictEqual(Object.keys(cr).length, 5);

// raw string C++ không làm hỏng việc dò
const raw = ['auto s = R"x(', '{ {', ')x";', 'void f() {', '  a();', '}'].join('\n');
assert.deepStrictEqual(K.computeRanges(raw, K.cfgFor('cpp', 'a.cpp')), [R(3, 5, true)]);

// --- HTML: thẻ, chú thích, <style>/<script>
const html = [
    '<!DOCTYPE html>',              // 0
    '<html>',                       // 1
    '<head>',                       // 2
    '  <style>',                    // 3
    '    body {',                   // 4
    '      color: red;',            // 5
    '    }',                        // 6
    '  </style>',                   // 7
    '</head>',                      // 8
    '<body>',                       // 9
    '  <!-- a',                     // 10
    '       b -->',                 // 11
    '  <div class="x">',            // 12
    '    <br>',                     // 13
    '    <p>hi</p>',                // 14
    '  </div>',                     // 15
    '  <script>',                   // 16
    '    function f() {',           // 17
    '      return "</div>";',       // 18
    '    }',                        // 19
    '  </script>',                  // 20
    '</body>',                      // 21
    '</html>',                      // 22
].join('\n');
const hr = byStart(K.computeRanges(html, K.cfgFor('html', 'index.html')));
assert.deepStrictEqual(hr[1], R(1, 22, true));
assert.deepStrictEqual(hr[2], R(2, 8, true));
assert.deepStrictEqual(hr[3], R(3, 7, true));
assert.deepStrictEqual(hr[4], R(4, 6, true));           // CSS trong <style>
assert.deepStrictEqual(hr[9], R(9, 21, true));
assert.deepStrictEqual(hr[10], R(10, 11, true));        // chú thích nhiều dòng
assert.deepStrictEqual(hr[12], R(12, 15, true));
assert.deepStrictEqual(hr[16], R(16, 20, true));
assert.deepStrictEqual(hr[17], R(17, 19, true));        // JS trong <script>
assert.strictEqual(Object.keys(hr).length, 9);

// thẻ không đóng / thẻ đóng thừa không làm hỏng; thẻ đóng không đứng đầu dòng thì giữ lại dòng đó
const odd = ['<div>', '  <p>một', '  <p>hai', '  text</div>', '</span>'].join('\n');
const or_ = byStart(K.computeRanges(odd, K.cfgFor('html', 'a.html')));
assert.deepStrictEqual(or_[0], R(0, 2, false));

// --- CSS / JS / JSON
assert.deepStrictEqual(K.computeRanges('a {\n  b: c;\n}\n/* x\ny */', K.cfgFor('html', 'a.css')), [R(0, 2, true), R(3, 4, true)]);
assert.deepStrictEqual(K.computeRanges('foo(function () {\n  x();\n});', K.cfgFor('html', 'a.js')), [R(0, 2, true)]);
assert.deepStrictEqual(K.computeRanges('{\n "a": [\n  1,\n  2\n ]\n}', K.cfgFor('html', 'a.json')), [R(0, 5, true), R(1, 4, true)]);

// --- Doc: thu gọn / mở / bung lại đúng như cũ
function mk(text) { const d = new K.Doc(); return { d, lines: text.split('\n') }; }
const full = (x) => x.d.expand(x.lines.join('\n'));

let x = mk(cpp);
assert.ok(x.d.fold(x.lines, 5, 18, true));
assert.strictEqual(x.lines.length, 6);
assert.ok(/^int main\(\) \{ \u2026 \}/.test(x.lines[5]), x.lines[5]);
assert.strictEqual(full(x), cpp);
assert.strictEqual(x.d.layout(x.lines).total, 19);
assert.strictEqual(x.d.fold(x.lines, 5, 18, true), false);       // đã thu gọn rồi
assert.strictEqual(x.d.fold(x.lines, 8, 9, false), false);       // dòng bắt đầu đang bị ẩn
assert.strictEqual(x.d.unfold(x.lines, 5), 14);
assert.strictEqual(x.lines.join('\n'), cpp);
assert.strictEqual(x.d.count, 0);

// khối cắt ngang khối đã thu gọn → từ chối, không đổi gì
x = mk(cpp); x.d.fold(x.lines, 2, 4, true);
assert.strictEqual(x.d.fold(x.lines, 3, 6, true), false);        // dòng 3 đang bị ẩn
assert.strictEqual(x.d.fold(x.lines, 1, 3, false), false);       // kết thúc giữa khối đã gấp
assert.strictEqual(full(x), cpp);

// lồng nhau: gấp khối trong rồi khối ngoài; mở khối ngoài thì khối trong vẫn gấp
x = mk(cpp);
assert.ok(x.d.fold(x.lines, 8, 9, false));
assert.ok(x.d.fold(x.lines, 5, 18, true));
assert.strictEqual(x.lines.length, 6);
assert.strictEqual(full(x), cpp);
x.d.unfold(x.lines, 5);
assert.ok(x.d.idOf(x.lines[8]) > 0, 'khối trong vẫn thu gọn');
assert.strictEqual(x.d.layout(x.lines).total, 19);
assert.strictEqual(x.d.layout(x.lines).ol[9], 10);               // số dòng thật nhảy qua phần ẩn
assert.strictEqual(full(x), cpp);

// gấp tất cả / mở tất cả
x = mk(html);
const rs = K.computeRanges(html, K.cfgFor('html', 'a.html'));
assert.ok(x.d.foldAll(x.lines, rs));
assert.strictEqual(x.lines.length, 2);                           // <!DOCTYPE> + <html> … </html>
assert.strictEqual(full(x), html);
assert.ok(x.d.unfoldAll(x.lines));
assert.strictEqual(x.lines.join('\n'), html);

// --- bảo vệ dòng thu gọn khi sửa
x = mk(cpp); x.d.fold(x.lines, 5, 18, true);
const txt = x.lines.join('\n'), ls = txt.indexOf('int main'), le = txt.length;       // dòng thu gọn là dòng cuối = [ls, le]
assert.deepStrictEqual(x.d.touched(x.lines, ls, ls, 'insert'), [5]);       // gõ đầu dòng
assert.deepStrictEqual(x.d.touched(x.lines, le, le, 'insert'), [5]);       // gõ cuối dòng
assert.deepStrictEqual(x.d.touched(x.lines, ls, ls, 'newline'), []);       // Enter ở đầu dòng: đẩy cả dòng xuống, an toàn
assert.deepStrictEqual(x.d.touched(x.lines, le, le, 'newline'), []);       // Enter ở cuối dòng: an toàn
assert.deepStrictEqual(x.d.touched(x.lines, ls + 3, ls + 3, 'newline'), [5]);
assert.deepStrictEqual(x.d.touched(x.lines, le, le + 1, 'range'), [5]);    // Delete ở cuối dòng (nuốt xuống dòng)
assert.deepStrictEqual(x.d.touched(x.lines, ls - 1, ls, 'range'), [5]);    // Backspace ở đầu dòng (nối lên dòng trước)
assert.deepStrictEqual(x.d.touched(x.lines, 0, 5, 'range'), []);           // sửa dòng đầu file
assert.deepStrictEqual(x.d.touched(x.lines, 0, txt.length, 'range'), [5]); // chọn tất cả rồi gõ

// mở dòng bị chạm + dời con trỏ
x = mk(cpp); x.d.fold(x.lines, 5, 18, true); x.d.fold(x.lines, 2, 4, true);
const pts = [{ line: 3, col: 2 }, { line: 3, col: 999 }];        // dòng 3 = "int main() { … }"
x.d.unfoldMany(x.lines, [2, 3], pts);                                                  // mở cả struct (dòng 2) lẫn main (dòng 3)
assert.strictEqual(x.lines.join('\n'), cpp);
assert.deepStrictEqual(pts[0], { line: 5, col: 2 });          // con trỏ ở phần chữ → về dòng đầu của khối
assert.deepStrictEqual(pts[1], { line: 18, col: 1 });         // con trỏ ở phần "… }" → cuối dòng đóng

// chỉ mở struct (dòng 2) → dòng "main" thu gọn bị đẩy xuống đúng 2 dòng (struct chiếm 3 dòng thật), con trỏ đi theo
x = mk(cpp); x.d.fold(x.lines, 5, 18, true); x.d.fold(x.lines, 2, 4, true);
const p2 = [{ line: 3, col: 5 }];
x.d.unfoldMany(x.lines, [2], p2);
assert.deepStrictEqual(p2[0], { line: 5, col: 5 });
assert.ok(x.d.idOf(x.lines[5]) > 0);
assert.strictEqual(full(x), cpp);



// ================= Java / Python / SQL + môi trường mới tự có thu gọn =================
{
    const rs = (t, lang, file) => K.computeRanges(t, K.cfgFor(lang, file));

    // --- cấu hình theo đuôi file
    assert.ok(K.cfgFor('java', 'Main.java') && K.cfgFor('python', 'a.py') && K.cfgFor('sql', 'a.sql'));
    ['java', 'python', 'sql'].forEach((l) => assert.strictEqual(K.cfgFor(l, 'data.txt'), null));      // file dữ liệu: không gấp

    // --- Java: class/method/if-else, chuỗi + ký tự chứa ngoặc, text block """
    const java = [
        'public class Main {',                  // 0
        '    static String t = """',            // 1
        '        { không phải khối',            // 2
        '        """;',                         // 3
        '    public static void main(String[] a) {',   // 4
        "        char c = '}';",                // 5
        '        String s = "{";',              // 6
        '        if (a.length > 0) {',          // 7
        '            run();',                   // 8
        '        } else {',                     // 9
        '            stop();',                  // 10
        '        }',                            // 11
        '    }',                                // 12
        '}',                                    // 13
    ].join('\n');
    const jr = byStart(rs(java, 'java', 'Main.java'));
    assert.deepStrictEqual(jr[0], R(0, 13, true));
    assert.deepStrictEqual(jr[1], R(1, 3, true));
    assert.deepStrictEqual(jr[4], R(4, 12, true));
    assert.deepStrictEqual(jr[7], R(7, 8, false));
    assert.deepStrictEqual(jr[9], R(9, 11, true));
    assert.strictEqual(Object.keys(jr).length, 5);

    // --- Python: theo thụt lề, else/elif còn hiện, docstring, ngoặc nhiều dòng, chú thích cuối khối không tính, nối dòng bằng \
    const py = [
        'import os',                            // 0
        '',                                     // 1
        'class A:',                             // 2
        '    """Mô tả',                         // 3
        '    thêm"""',                          // 4
        '    def f(self, a,',                   // 5
        '              b):',                    // 6
        '        if a:',                        // 7
        '            return 1',                 // 8
        '        else:',                        // 9
        '            return [',                 // 10
        '                1,',                   // 11
        '            ]',                        // 12
        '',                                     // 13
        '        # chú thích cuối khối',        // 14
        '    def g(self): pass',                // 15
        'x = 1 + \\',                           // 16
        '    2',                                // 17
        'def h():',                             // 18
        '    s = "a # b"',                      // 19
        '    return s',                         // 20
    ].join('\n');
    const pr = byStart(rs(py, 'python', 'a.py'));
    assert.deepStrictEqual(pr[2], R(2, 15, false));              // class A: tới dòng code cuối còn thụt vào (def g...), không tính chú thích/dòng trống ở cuối def f
    assert.deepStrictEqual(pr[3], R(3, 4, true));                 // docstring nhiều dòng
    assert.deepStrictEqual(pr[6], R(6, 12, false));               // def f(...) nhiều dòng: gấp từ dòng cuối của tiêu đề
    assert.deepStrictEqual(pr[7], R(7, 8, false));                // if a:  (else vẫn hiện)
    assert.deepStrictEqual(pr[9], R(9, 12, false));               // else:
    assert.deepStrictEqual(pr[10], R(10, 12, true));              // [ ... ]
    assert.deepStrictEqual(pr[18], R(18, 20, false));
    assert.strictEqual(pr[16], undefined);                        // "x = 1 + \" nối dòng: không phải khối
    assert.strictEqual(pr[15], undefined);                        // def g(self): pass — 1 dòng
}

{
    const rs = (t, lang, file) => K.computeRanges(t, K.cfgFor(lang, file));
    // --- SQL: ngoặc, câu lệnh nhiều dòng, chú thích, DELIMITER + thủ tục, IF/WHILE, CASE, BEGIN; (giao dịch) không phải khối
    const sql = [
        '-- chú thích ( không tính',             // 0
        'CREATE TABLE t (',                     // 1
        '  id INT,',                            // 2
        "  name TEXT DEFAULT ');'",             // 3  (chuỗi chứa ) và ;)
        ');',                                   // 4
        'SELECT a,',                            // 5
        '  b',                                  // 6
        'FROM t',                               // 7
        'WHERE x = 1;',                         // 8
        '/* nhiều',                             // 9
        'dòng */',                              // 10
        'DELIMITER //',                         // 11
        'CREATE PROCEDURE p()',                 // 12
        'BEGIN',                                // 13
        '  DECLARE i INT DEFAULT 0;',           // 14
        '  WHILE i < 3 DO',                     // 15
        '    SET i = i + 1;',                   // 16
        '  END WHILE;',                         // 17
        '  IF i > 1 THEN',                      // 18
        '    SELECT',                           // 19
        '      1;',                             // 20
        '  END IF;',                            // 21
        'END //',                               // 22
        'DELIMITER ;',                          // 23
        'BEGIN;',                               // 24  (bắt đầu giao dịch)
        'SELECT CASE',                          // 25
        '  WHEN 1 THEN 2',                      // 26
        'END AS z;',                            // 27
        'COMMIT;',                              // 28
    ].join('\n');
    const sr = byStart(rs(sql, 'sql', 'a.sql'));
    assert.deepStrictEqual(sr[1], R(1, 4, true));        // CREATE TABLE ( ... );
    assert.deepStrictEqual(sr[5], R(5, 8, true));        // SELECT ... ;
    assert.deepStrictEqual(sr[9], R(9, 10, true));       // /* ... */
    assert.deepStrictEqual(sr[12], R(12, 22, true));     // CREATE PROCEDURE ... END //
    assert.deepStrictEqual(sr[13], R(13, 22, true));     // BEGIN ... END
    assert.deepStrictEqual(sr[15], R(15, 17, true));     // WHILE ... END WHILE
    assert.deepStrictEqual(sr[18], R(18, 21, true));     // IF ... END IF
    assert.deepStrictEqual(sr[19], R(19, 20, true));     // câu lệnh nhiều dòng NẰM TRONG IF
    assert.deepStrictEqual(sr[25], R(25, 27, true));     // SELECT CASE ... END AS z;
    assert.strictEqual(sr[0], undefined); assert.strictEqual(sr[24], undefined); assert.strictEqual(sr[28], undefined);
    assert.strictEqual(Object.keys(sr).length, 9);
    // câu lệnh chưa có dấu ; ở cuối file vẫn gấp được; SQLite trigger BEGIN ... END;
    assert.deepStrictEqual(rs('SELECT 1\nFROM t', 'sql', 'a.sql'), [R(0, 1, true)]);
    assert.deepStrictEqual(byStart(rs('CREATE TRIGGER x AFTER INSERT ON t BEGIN\n  UPDATE t SET a = 1;\n  DELETE FROM t;\nEND;', 'sql', 'a.sql'))[0], R(0, 3, true));
}

// --- Thêm môi trường code MỚI vào config/codeConfig.js thì thu gọn phải TỰ CÓ (xem ghi chú đầu foldKit.js)
{
    const { LANGS } = require('../config/codeConfig');
    Object.keys(LANGS).forEach((key) => {
        const lg = LANGS[key];
        const file = 'sample.' + (lg.runExt || (lg.exts && lg.exts[0]) || 'txt');
        const cfg = K.cfgFor(key, file);
        if (K.NO_FOLD[key]) assert.strictEqual(cfg, null, key + ': nằm trong NO_FOLD nên không được có cấu hình gấp');
        else assert.ok(cfg, 'môi trường "' + key + '" (' + file + ') chưa có thu gọn: thêm vào LANG_FOLD (hoặc NO_FOLD) trong public/js/foldKit.js');
        if (cfg) assert.ok(Array.isArray(K.computeRanges('x', cfg)), key + ': computeRanges phải chạy được');
    });
    assert.ok(K.cfgFor('ngon-ngu-moi', 'a.xyz'));                                   // chưa đăng ký riêng → mặc định gấp theo { }
    assert.deepStrictEqual(K.computeRanges('a {\n b\n}', K.cfgFor('ngon-ngu-moi', 'a.xyz')), [R(0, 2, true)]);
    assert.strictEqual(K.cfgFor('ngon-ngu-moi', 'input.txt'), null);
}

console.log('fold-kit: OK');
