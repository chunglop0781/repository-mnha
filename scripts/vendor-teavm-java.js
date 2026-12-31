/* node scripts/vendor-teavm-java.js <thư mục package đã giải nén>
 * Nguồn: npm pack @live-codes/java-wasm@0.1.0 (javac 25 + TeaVM biên dịch sang WebAssembly).
 * Chép vào public/vendor/teavm-java/ và vá worker: nhập tương tác, in ra dần, nhiều file .java. */
'use strict';
const fs = require('fs'), path = require('path');
const src = process.argv[2], out = path.join(__dirname, '..', 'public', 'vendor', 'teavm-java');
if (!src) { console.error('Thiếu đường dẫn package'); process.exit(1); }
fs.mkdirSync(path.join(out, 'teavm'), { recursive: true });
for (const f of fs.readdirSync(path.join(src, 'dist', 'teavm'))) if (!/deobfuscator/.test(f)) fs.copyFileSync(path.join(src, 'dist', 'teavm', f), path.join(out, 'teavm', f));
for (const f of ['LICENSE', 'THIRD-PARTY-NOTICES.md']) fs.copyFileSync(path.join(src, f), path.join(out, f));
let w = fs.readFileSync(path.join(src, 'dist', 'worker-java.js'), 'utf8');
function patch(a, b) { if (w.split(a).length !== 2) throw new Error('Không khớp: ' + a); w = w.replace(a, () => b); }
patch('v.readStdin=()=>o<s.length?s[o++]:-1', 'v.readStdin=()=>self.mnhaRead()');
patch('v.putcharStdout=T=>{c+=String.fromCharCode(T&65535)}', 'v.putcharStdout=T=>self.mnhaPut(T,0)');
patch('v.putcharStderr=T=>{i+=String.fromCharCode(T&65535)}', 'v.putcharStderr=T=>self.mnhaPut(T,1)');
patch('o.addSourceFile("Main.java",t),', '(self.mnhaFiles||[{path:"Main.java",content:t}]).forEach(f=>o.addSourceFile(f.path,f.content)),');
patch('performance.now()-w>Me', 'performance.now()-w>1e12');
patch('let l=performance.now(),d=o.generateWebAssembly', 'self.postMessage({type:"compiled"});let l=performance.now(),d=o.generateWebAssembly');
patch('let{stdout:x,stderr:k,runMs:b,error:v}=await mt(g,r,s);', 'self.postMessage({type:"start"});let{stdout:x,stderr:k,runMs:b,error:v}=await mt(g,r,s);self.mnhaFlush();');
patch('z=(await Te(t+"compiler.wasm")).exports.createCompiler();', 'z=self.mnhaWrap((await Te(t+"compiler.wasm")).exports.createCompiler());');
patch('self.postMessage({type:"initialized",initMs:performance.now()-r})', 'self.postMessage({type:"initialized",initMs:performance.now()-r}),self.mnhaWarm()');
patch('stackDeobfuscator:{enabled:!0,', 'stackDeobfuscator:{enabled:!1,');
// Dùng lại kết quả khi code không đổi + làm nóng trình biên dịch ngay sau khi nạp
const helper = String.raw`self.mnhaWrap=function(c){var files=[],last=null,hit=false,key='',out=null,used=false;
 var warm='import java.util.*; public class W { public static void main(String[] a){ var l=new ArrayList<String>(); l.add(String.format("%d",1)); var m=new HashMap<String,Integer>(); m.put("a",1); System.out.println(l.toString()+m+new Scanner(System.in).hasNext()); } }';
 self.mnhaWarm=function(){setTimeout(function(){if(used)return;try{c.clearSourceFiles();c.addSourceFile('W.java',warm);if(c.compile())c.generateWebAssembly({outputName:'app',mainClass:'W',optimizationLevel:'SIMPLE'});}catch(e){}},300);};
 return{setSdk:function(a){c.setSdk(a);},setTeaVMClasslib:function(a){c.setTeaVMClasslib(a);},onDiagnostic:function(f){c.onDiagnostic(f);},
 clearSourceFiles:function(){files=[];used=true;},addSourceFile:function(p,s){files.push([p,s]);},
 compile:function(){key=JSON.stringify(files);hit=!!last&&last.files===key;if(hit)return true;last=null;c.clearSourceFiles();files.forEach(function(f){c.addSourceFile(f[0],f[1]);});return c.compile();},
 generateWebAssembly:function(o){if(hit&&last.main===o.mainClass){out=last.out;return true;}out=null;var ok=c.generateWebAssembly(o);if(ok){out=c.getWebAssemblyOutputFile('app.wasm');last=out?{files:key,main:o.mainClass,out:out}:null;}return ok;},
 getWebAssemblyOutputFile:function(){return out;}};};
`;
const pre = `/* Đã vá bởi scripts/vendor-teavm-java.js */
(function(){var buf=['',''],last=0,line=null,pos=0,eof=false,flag=null,data=null,enc=new TextEncoder();
function flush(){for(var i=0;i<2;i++)if(buf[i]){postMessage({type:'out',text:buf[i],err:!!i});buf[i]='';}last=performance.now();}
self.mnhaFlush=flush;
self.mnhaPut=function(c,e){buf[e]+=String.fromCharCode(c&65535);if(buf[e].length>4096||(c===10&&performance.now()-last>30))flush();};
self.mnhaRead=function(){if(line&&pos<line.length)return line[pos++];if(line){line=null;return -1;}if(eof||!flag)return -1;
 flush();Atomics.store(flag,0,0);postMessage({type:'need'});Atomics.wait(flag,0,0);var n=Atomics.load(flag,1);if(n<0){eof=true;return -1;}line=data.slice(0,n);pos=1;return line[0];};
self.mnhaReset=function(d){buf=['',''];line=null;eof=false;self.mnhaFiles=d.files;flag=d.sab?new Int32Array(d.sab,0,2):null;data=d.sab?new Uint8Array(d.sab,8):null;};})();
`;
const post = `
(function(){var h=self.onmessage;self.onmessage=function(e){if(e.data&&e.data.cmd==='run')self.mnhaReset(e.data);return h(e);};})();
`;
fs.writeFileSync(path.join(out, 'worker.js'), pre + helper + w + post);
console.log('OK');
