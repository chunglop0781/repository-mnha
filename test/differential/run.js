// Differential tests: native compiler/interpreter vs the actual JS engines.
// Only run the trusted, bundled cases.json; never execute untrusted submissions here.
'use strict';
const fs=require('fs'), path=require('path'), os=require('os'), cp=require('child_process');
const cases=require('./cases.json');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mnha-diff-'));
const results=[];
const timeout=10000;
const run=(cmd,args,input)=>cp.spawnSync(cmd,args,{input,encoding:'utf8',timeout,maxBuffer:4*1024*1024});
const norm=s=>(s||'').replace(/\r\n/g,'\n');
try {
 for(const c of cases) {
  if (process.env.DIFF_FILTER && !(`${c.lang}/${c.name}`).includes(process.env.DIFF_FILTER)) continue;
  let ref;
  if(c.lang==='python') ref=run(process.env.PYTHON || 'python3',['-I','-c',c.src],c.stdin);
  else {
   const file=path.join(tmp,'main.'+(c.lang==='c'?'c':'cpp'));
   const exe=path.join(tmp,process.platform==='win32'?'main.exe':'main');
   fs.writeFileSync(file,c.src);
   const build=run(c.lang==='c'?(process.env.CC||'gcc'):(process.env.CXX||'g++'),
     [file,c.lang==='c'?'-std=c17':'-std=c++20','-pthread','-lm','-o',exe], '');
   if(build.status!==0) { results.push({lang:c.lang,name:c.name,result:'REFERENCE_BUILD_ERROR',detail:build.stderr||String(build.error)}); continue; }
   ref=run(exe,[],c.stdin);
  }
  if(ref.status!==0) { results.push({lang:c.lang,name:c.name,result:'REFERENCE_ERROR',detail:ref.stderr||String(ref.error)}); continue; }
  const js=run(process.execPath,[path.join(__dirname,'worker.js')],JSON.stringify(c));
  let actual;
  try { actual=JSON.parse(js.stdout); } catch(e) { actual={status:'worker-error',err:js.stderr||String(js.error),out:''}; }
  const ok=actual.status==='ok' || actual.status==='finished';
  const pass=ok && norm(actual.out)===norm(ref.stdout);
  const row={lang:c.lang,name:c.name,result:pass?'PASS':'DIFF',expected:ref.stdout,actual:actual.out,status:actual.status,error:actual.err};
  results.push(row);
  console.log(`${pass?'PASS':'DIFF'} ${c.lang}/${c.name}`+(pass?'':` expected=${JSON.stringify(ref.stdout)} actual=${JSON.stringify(actual.out)} status=${actual.status} error=${JSON.stringify(actual.err)}`));
 }
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
const report=path.join(__dirname,process.env.DIFF_FILTER ? 'report-filtered.json' : 'report.json'); fs.writeFileSync(report,JSON.stringify(results,null,2));
const counts=results.reduce((a,r)=>(a[r.result]=(a[r.result]||0)+1,a),{});
console.log(JSON.stringify(counts)); if(results.some(r=>r.result!=='PASS')) process.exitCode=1;
