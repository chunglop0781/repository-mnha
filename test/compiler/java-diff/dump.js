require('../harness.js');
const src=require('fs').readFileSync(process.argv[2],'utf8');
const r=JavaJs.runLocal(src,[]);console.log(r.js);console.log('--OUT--');console.log(r.out,r.error,r.stderr);
