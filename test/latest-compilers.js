/* node test/latest-compilers.js — kiểm tra phần chạy được ngoài trình duyệt của compiler/latest + giới hạn 60 s của cppJs */
const assert = require('assert');
global.JAVA_TIME_LIMIT_MS = 1500;
const L = require('../public/js/compiler/latest/index.js');
const CppJs = require('../public/js/cppJs.js');
const run = async (code, feed) => {
    let out = '';
    const h = CppJs.start({ code, files: [], onOut: (t) => { out += t; }, onStatus() { }, onCompiled() { } });
    if (feed) feed(h);
    return Object.assign(await h.done, { out });
};
(async () => {
    assert.deepStrictEqual(L.javaEntry('package a.b;\nclass X{}\npublic class Y { public static void main(String[] a){} }', 'z.java'), { main: 'a.b.Y', file: 'Y.java' });
    assert.deepStrictEqual(L.javaEntry('class A { static void main(String[] a){ String s="class B {"; } }', 'Main.java'), { main: 'A', file: 'Main.java' });
    const has = (f) => require('fs').existsSync(__dirname + '/../' + f);
    assert.ok(has('public/vendor/jdk27/java.wasm'));
    for (const f of require('../scripts/xoa-jdk-cu.js').OLD) assert.ok(!has(f), f);
    assert.deepStrictEqual(['java', 'python'].map((l) => [L.compilerName(l, false), L.compilerName(l, true)]), [['JS mặc định', 'OpenJDK 27'], ['Brython 3.15.1', 'CPython (Pyodide)']]);
    for (const f of ['runtime', 'compiler', 'link', 'index']) require('../public/js/compiler/java/' + f + '.js');
    const lint = require('../public/js/javaLint.js');
    const bad = 'public class N {\n  void f(){\n    ten = "x";\n    System.out.printn(1);\n    System.out.println(ten);\n  }\n}\n';
    assert.deepStrictEqual(lint.diagnose(bad, { file: 'N.java' }).map((e) => e.line), [3, 4, 5]);
    assert.deepStrictEqual(lint.diagnose('public class N { void f(){ int a = 1; System.out.println(a); } }', { file: 'N.java' }), []);
    // JavaLink.deps chỉ lấy file liên quan: file lỗi ở thư mục khác không được kéo vào
    require('../public/js/compiler/java/link.js');
    assert.deepStrictEqual(globalThis.JavaLink.deps('package b; public class Main { public static void main(String[] a){ new S(); } }',
        { dir: 'b', file: 'Main.java', files: [{ path: 'b/S.java', content: 'package b; public class S {}' }, { path: 'lt/S.java', content: 'package lt; public class S { loi }' }] }), ['b/S.java']);
    let r = await run('#include <iostream>\nint main(){ long long i=0; while(true){ i++; } }');
    assert.strictEqual(r.status, 'timeout', r.out);
    // thời gian chờ nhập không tính
    r = await run('#include <iostream>\nint main(){ int n; std::cin>>n; std::cout<<n*2; }', (h) => setTimeout(() => h.send('21\n'), 2500));
    assert.strictEqual(r.status, 'finished', r.out); assert.ok(r.out.includes('42'));
    console.log('OK latest-compilers');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
