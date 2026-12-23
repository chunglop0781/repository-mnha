// Tên thư mục/file mà Java thật cấm vẫn chạy được, miễn đúng tên.
const assert = require('assert');
require('../public/js/compiler/java/runtime.js');
require('../public/js/compiler/java/compiler.js');
require('../public/js/compiler/java/index.js');
function run(file, code, dir) {
  const r = globalThis.JavaJs.translate(code, { dir, file, strictPackage: !!dir });
  let out = '';
  const $ = globalThis.JavaRuntime.create({ write: (t) => { out += t; }, read: () => null, timeLimitMs: 5000 });
  new Function('$', r.js)($);
  return out;
}
for (const n of ['00_lythuyet01', 'bai-1', 'Bai (2)', '01']) {
  const code = `public class ${n}{\n  int v = 1;\n  public ${n}(){}\n  static void chao(){ System.out.println("${n}"); }\n  public static void main(String[] args){ chao(); System.out.println(new ${n}().v); System.out.println(new ${n}().getClass().getSimpleName()); }\n}`;
  assert.strictEqual(run(n + '.java', code, ''), `${n}\n1\n${n}\n`, n);
  assert.strictEqual(run(n + '.java', 'package 28tech.buoi-04.(N04);\n' + code, '28tech/buoi-04/(N04)'), `${n}\n1\n${n}\n`, n);
}
assert.throws(() => run('00_a.java', 'public class 00_b{}', ''), /class 00_b is public/);
assert.throws(() => run('00_a.java', 'package 28tech.sai;\npublic class 00_a{}', '28tech'), /does not match/);
assert.throws(() => run('00_a.java', 'public class 00_a{ void f(){ 00_a x = y; } }', ''), (e) => !/Jx\d/.test(e.message));
console.log('java-ten-dac-biet: PASS');
