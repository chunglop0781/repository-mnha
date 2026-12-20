'use strict';
// Regression gate: distinguishes native Java validity from the browser Java subset.
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { run } = require('./harness.js');
const sourcePath = path.resolve(__dirname, '../../examples/full-regression/JavaFullTest.java');
const source = fs.readFileSync(sourcePath, 'utf8');
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('✓ ' + name); }
  else { fail++; console.error('✘ ' + name + (detail ? ': ' + detail : '')); }
}

// The complete sample must compile on a real JDK. This does not imply that the
// browser transpiler implements the same APIs.
const javac = cp.spawnSync('javac', ['-version'], { encoding: 'utf8' });
if (javac.error && javac.error.code === 'ENOENT') {
  console.log('SKIP native javac: JDK not installed');
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mnha-java-'));
  try {
    const c = cp.spawnSync('javac', ['-encoding', 'UTF-8', '-d', dir, sourcePath], { encoding: 'utf8' });
    check('JavaFullTest compiles with native javac', c.status === 0, c.stderr || c.stdout);
    if (c.status === 0) {
      const r = cp.spawnSync('java', ['-cp', dir, 'JavaFullTest'], { encoding: 'utf8' });
      check('JavaFullTest runs on native JVM', r.status === 0 && /All tests completed\./.test(r.stdout), r.stderr || r.stdout.slice(-500));
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// This test is deliberately a visible limitation gate: never silently report
// full Java compatibility while the browser frontend rejects this real-world
// JDK API fixture.
const browser = run('java', source);
check('Browser Java compiler rejects unsupported full-JDK APIs explicitly',
  /^COMPILE ERR:/.test(browser.out), browser.out.slice(0, 500));
console.log(`\n${pass} pass, ${fail} fail`);
if (fail) process.exitCode = 1;
