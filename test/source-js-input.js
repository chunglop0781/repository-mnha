'use strict';
// Java/Python nhập dữ liệu như C++: chương trình dừng chờ dòng nhập, chạy lại với các dòng đã gõ, không in trùng.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const base = path.join(__dirname, '..', 'public', 'js');
const listeners = [];
const win = { addEventListener: (t, f) => listeners.push(f), removeEventListener: (t, f) => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); }, prompt: () => { throw new Error('không được dùng prompt'); } };
const doc = { createElement: () => { const o = { style: {}, setAttribute() {}, remove() { o.removed = true; } }; let src; Object.defineProperty(o, 'srcdoc', { set(v) { src = v; setImmediate(() => runFrame(o, v)); }, get() { return src; } }); return o; }, body: { appendChild() {} } };
function runFrame(fr, html) {
  if (fr.removed) return;
  const code = html.replace(/^<script>/, '').replace(/<\/script>$/, '').replace(/<\\\/script/g, '</script');
  const parent = { postMessage: (d) => listeners.slice().forEach((f) => f({ data: d })) };
  vm.runInNewContext(code, { parent, window: win, Function, JSON, Date, Math, Object, Array, String, Number, RegExp, Error, Map, Set, Promise, BigInt, parseInt, parseFloat, isNaN, Infinity, NaN, console, performance: { now: () => Date.now() }, Symbol, DataView, ArrayBuffer, TypeError, RangeError, ReferenceError, Reflect, Proxy, WeakMap, WeakSet });
}
const ctx = vm.createContext({ console, Object, Array, String, Number, RegExp, Error, JSON, Math, Date, Map, Set, Promise, BigInt, parseInt, parseFloat, isNaN, Infinity, NaN, setImmediate, window: win, document: doc, performance: { now: () => Date.now() } });
ctx.globalThis = ctx; Object.assign(win, { }); ctx.window = win;
['compiler/java/runtime.js', 'compiler/java/compiler.js', 'compiler/java/index.js', 'compiler/python/runtime.js', 'compiler/python/compiler.js', 'compiler/python/index.js', 'sourceJs.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(base, f), 'utf8').replace(/\}\)\(window\);?\s*$/, '})(window);'), ctx, { filename: f }));
Object.keys(ctx).forEach((k) => { if (/^(JavaRuntime|JavaCompiler|JavaJs|PyRuntime|PythonJs|PyCompiler|SourceJs)$/.test(k)) win[k] = ctx[k]; });
const SJ = win.SourceJs || ctx.SourceJs;
function go(lang, source, feed) {
  return new Promise((resolve) => {
    let out = '', asked = [], i = 0;
    SJ.run({ lang, source, log: (t, k) => { out += k === 'in' ? '<' + t.replace(/\n$/, '') + '>\n' : t; },
      needInput: (req, supply) => { asked.push(req.prompt); setImmediate(() => { const v = feed[i++]; supply(v === undefined ? null : v); }); },
      done: (r) => resolve({ out, asked, r }) });
  });
}
(async () => {
  const java = 'import java.util.Scanner;\npublic class Main { public static void main(String[] a) { Scanner sc = new Scanner(System.in); System.out.print("Nhap nam: "); int n = sc.nextInt(); System.out.println("Nam " + n); System.out.print("Ten: "); String s = sc.next(); System.out.println("Xin chao " + s + (n % 4 == 0 ? " nhuan" : " thuong")); } }';
  let x = await go('java', java, ['2024', 'An']);
  assert.ok(x.r.ok, JSON.stringify(x.r));
  assert.strictEqual(x.out, 'Nhap nam: <2024>\nNam 2024\nTen: <An>\nXin chao An nhuan\n');
  x = await go('java', java, ['2024']);                                   // hết dữ liệu (EOF) → NoSuchElementException như java thật
  assert.ok(!x.r.ok && /NoSuchElement/.test(x.out), x.out);
  const py = 'n = int(input("Nhap n: "))\nprint("gap doi", n * 2)\nname = input("Ten: ")\nprint("Hi", name)\n';
  x = await go('python', py, ['21', 'Binh']);
  assert.ok(x.r.ok, JSON.stringify(x.r) + x.out);
  assert.strictEqual(x.out, 'Nhap n: 21\ngap doi 42\nTen: Binh\nHi Binh\n');
  x = await go('python', 'print("khong can nhap")', []);
  assert.ok(x.r.ok && x.out === 'khong can nhap\n' && x.asked.length === 0);
  console.log('source-js-input: PASS');
})().catch((e) => { console.error(e); process.exit(1); });
