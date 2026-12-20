// Regression: C++ standard algorithms in browser interpreter.
'use strict';
const assert = require('assert');
const fs = require('fs');
const C = require('../public/js/cppJs.js');
(async () => {
  let out = '';
  const h = C.start({code:fs.readFileSync(__dirname + '/cpp-algorithm-extra.cpp','utf8'), onOut:s=>out+=s,onStatus(){},onCompiled(){}});
  const r = await h.done;
  assert.strictEqual(r.status, 'finished');
  assert.strictEqual(r.exitCode, 0);
  assert.strictEqual(out, '1\n1\n1\n0 2\n3\n');
  console.log('C++ algorithm regression: PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
