// Internal worker; one process per case so a hung interpreter cannot block the suite.
'use strict';
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '../..');
const c = JSON.parse(fs.readFileSync(0, 'utf8'));
(async () => {
  let out = '', err = '', status = '';
  if (c.lang === 'python') {
    global.window = global;
    for (const f of ['compiler/core/diagnostics.js','compiler/python/runtime.js',
      'compiler/python/compiler.js','compiler/python/index.js'])
      require(path.join(root,'public/js',f));
    global.PY_TIME_LIMIT_MS = 1500;
    try {
      const stdinLines = c.stdin ? c.stdin.replace(/\n$/, '').split('\n') : [];
      const t = global.PythonJs.translate(c.src);
      const r = t.async ? await global.PythonJs.runLocalAsync(c.src, stdinLines) : global.PythonJs.runLocal(c.src, stdinLines);
      out = r.out; err = r.error || ''; status = err ? 'error' : 'ok';
    } catch(e) { err = String(e.message || e); status = 'compile-error'; }
  } else {
    const cpp = require(path.join(root,'public/js/cppJs.js'));
    const h = cpp.start({code:c.src, files:[], onOut:(s,k)=>{if(k==='err') err+=s; else out+=s;},
      onStatus(){}, onCompiled(){}});
    if(c.stdin) h.send(c.stdin);
    h.endInput();
    const r = await h.done; status = r.status; if(r.error && !err) err = r.error;
  }
  process.stdout.write(JSON.stringify({out,err,status}), () => process.exit(0));
})().catch(e=>{process.stdout.write(JSON.stringify({out:'',err:String(e.stack),status:'worker-error'}));});
