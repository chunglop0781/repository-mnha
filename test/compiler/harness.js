'use strict';
// Harness chạy chương trình thật qua compiler của dự án và so sánh output. Dùng: node test/compiler/python.js | java.js | sql.js
global.window = global;
const R = __dirname + '/../../public/';
global.ts = require(R + 'vendor/typescript/typescript.js');
for (const f of ['js/compiler/core/diagnostics.js', 'js/compiler/typescript/compiler.js', 'js/compiler/sql/index.js', 'js/sourceJs.js',
  'js/compiler/python/runtime.js', 'js/compiler/python/compiler.js', 'js/compiler/python/index.js',
  ...(require('fs').existsSync(R + 'js/compiler/java/runtime.js') ? ['js/compiler/java/runtime.js', 'js/compiler/java/compiler.js'] : []),
  'js/compiler/java/index.js']) require(R + f);
function runJs(js, stdin) {
  let out = ''; const con = { log: (...a) => { out += a.join(' ') + '\n'; }, error: (...a) => { out += a.join(' ') + '\n'; } };
  const inputs = (stdin || []).slice();
  try { (new Function('console', 'prompt', js))(con, () => (inputs.length ? inputs.shift() : '')); } catch (e) { out += 'RUNTIME ERR: ' + e.message + '\n'; }
  return out;
}
function run(lang, src, stdin) {
  try {
    if (lang === 'python') { const r = PythonJs.runLocal(src, stdin); return { out: r.out + (r.error ? 'ERR: ' + r.error + '\n' : ''), js: r.js, warnings: [] }; }
    if (lang === 'java' && JavaJs.runLocal) { const r = JavaJs.runLocal(src, stdin); return { out: r.out + (r.error ? 'ERR: ' + r.error + '\n' : ''), js: r.js || '', warnings: [] }; }
    const r = SourceJs.compileIntermediate(lang, src); const js = r.compiled ? r.compiled.js : r.js; return { out: runJs(js, stdin), js, warnings: r.warnings };
  } catch (e) { return { out: 'COMPILE ERR: ' + e.message.split('\n')[0], js: '', warnings: [] }; }
}
let pass = 0, fail = 0;
function check(name, lang, src, expected, stdin) {
  const r = run(lang, src, stdin); const ok = r.out === expected; ok ? pass++ : fail++;
  if (!ok) console.log('✘ ' + name + '\n   expected: ' + JSON.stringify(expected) + '\n   got:      ' + JSON.stringify(r.out));
}
module.exports = { run, check, runJs, summary: () => { console.log(`\n${pass} pass, ${fail} fail`); if (fail) process.exitCode = 1; } };
