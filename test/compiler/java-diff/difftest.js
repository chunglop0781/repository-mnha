// Dùng: node difftest.js [lọc tên]  — so output compiler project với JDK thật
const {execFileSync}=require('child_process'),fs=require('fs'),path=require('path');
require('../harness.js');
const filt=process.argv[2]||'';let pass=0,fail=0;
for(const f of fs.readdirSync(__dirname).filter(f=>f.endsWith('.java')&&f.includes(filt)).sort()){
  const src=fs.readFileSync(path.join(__dirname,f),'utf8');let exp;
  try{exp=execFileSync('java',['-Dstdout.encoding=UTF-8','-Dfile.encoding=UTF-8',path.join(__dirname,f)],{encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000}).toString();}catch(e){exp=(e.stdout||'')+'';}
  let got;try{const r=JavaJs.runLocal(src,[]);got=r.out+(r.error?'ERR: '+r.error+'\n':'');}catch(e){got='COMPILE ERR: '+e.message.split('\n')[0]+'\n';}
  if(got===exp){pass++;}else{fail++;console.log('✘ '+f+'\n--- expected\n'+exp.slice(0,600)+'--- got\n'+got.slice(0,600));}
}
console.log(pass+' pass, '+fail+' fail');
