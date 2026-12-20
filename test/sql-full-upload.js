const fs=require('fs'); global.window=global;
const ls=new Map(); global.localStorage={get length(){return ls.size},key(i){return [...ls.keys()][i]||null},getItem(k){return ls.get(k)||null},setItem(k,v){ls.set(k,String(v))},removeItem(k){ls.delete(k)}};
for(const f of ['js/compiler/core/diagnostics.js','js/compiler/sql/index.js','js/sqlDb.js','js/sqlRoutines.js','js/sqlEngines.js']) require('../public/'+f);
let result; SqlEngines.run('mysql',{source:fs.readFileSync(require('path').join(__dirname,'../examples/full-regression/mysql_practice_full.sql'),'utf8'),log(){},done(r){result=r}});
if(!result||!result.ok){console.error(result&&result.error);process.exitCode=1;}else console.log('Full SQL script OK');
