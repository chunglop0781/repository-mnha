// Compare supported user-code stack frames with the local JDK (javac + java).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const cp = require('child_process');
require('../harness.js');
const cases = [
  `public class Trace {
 static void fail() { throw new IllegalStateException("bad"); }
 public static void main(String[] args) { fail(); }
}`,
  `public class Trace {
 public static void main(String[] args) { throw new RuntimeException("bad"); }
}`,
  `public class Trace {
 public static void main(String[] args) {
  try { throw new IllegalArgumentException("bad"); }
  catch (Exception e) { throw new RuntimeException("wrapped", e); }
 }
}`
];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mnha-stack-'));
let pass = 0;
try {
 for (const src of cases) {
  fs.writeFileSync(path.join(dir, 'Trace.java'), src);
  cp.execFileSync('javac', ['Trace.java'], {cwd: dir});
  const r = cp.spawnSync('java', ['-cp', dir, 'Trace'], {encoding:'utf8'});
  const actual = JavaJs.runLocal(src, []).stderr;
  if (actual === r.stderr) pass++;
  else { console.error('Mismatch\\nJDK:\\n'+r.stderr+'Engine:\\n'+actual); process.exitCode = 1; }
 }
 console.log('Stack diff: '+pass+'/'+cases.length);
} finally { fs.rmSync(dir, {recursive:true, force:true}); }
