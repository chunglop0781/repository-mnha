#!/usr/bin/env python3
"""Tách public/vendor/brython/brython_stdlib.js thành từng module + đo module nào kéo theo module nào.
Chạy lại khi nâng Brython hoặc sửa phần PY/MAIN trong brython.js:  python3 scripts/split-brython.py
Cần: node, pip install playwright && playwright install chromium"""
import json, os, re, shutil, subprocess
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
V = os.path.join(ROOT, 'public/vendor/brython')
read = lambda p: open(p, encoding='utf-8').read()

vfs = json.loads(subprocess.check_output(['node', '-e', """
global.__BRYTHON__={update_VFS(o){this.VFS=o}};
require('vm').runInThisContext(require('fs').readFileSync(process.argv[1],'utf8'));
process.stdout.write(JSON.stringify(__BRYTHON__.VFS))""", V + '/brython_stdlib.js']))
ts = vfs.pop('$timestamp')
PY, MAIN = json.loads(subprocess.check_output(['node', '-e',
    "require(process.argv[1]);process.stdout.write(JSON.stringify([PyBrython.PY,PyBrython.MAIN]))",
    os.path.join(ROOT, 'public/js/compiler/python/brython.js')]))

WORKER = r"""onmessage=function(e){var d=e.data;try{
importScripts(d.base+'brython.min.js',d.base+'brython_stdlib.js');
var seen={},B=self.__BRYTHON__,out='';B.use_VFS=true;
var watch=function(){B.VFS=new Proxy(B.VFS,{get:function(t,k){if(t[k]!==undefined&&k!=='$timestamp')seen[k]=1;return t[k]}})};
self.pyOut=function(s){out+=s};self.pyFlush=self.pyExit=self.pyError=self.pySleep=function(){};self.pyRead=function(){return false};self.pyNeed=function(){return false};
if(d.core)watch();
B.runPythonSource(d.py,'__main__');
if(d.core){d.progs.forEach(function(p){self.pyCode=p;self.pySeed=1;self._mnha_main()})}
else{watch();self._mnha_warm(d.name)}
postMessage({seen:Object.keys(seen)})}catch(x){postMessage({error:String(x&&x.message||x),seen:[]})}}"""
ASK = """([w,msg])=>new Promise(ok=>{var u=URL.createObjectURL(new Blob([w],{type:'text/javascript'})),k=new Worker(u);
var t=setTimeout(()=>{k.terminate();ok({error:'timeout',seen:[]})},20000);
k.onmessage=e=>{clearTimeout(t);k.terminate();ok(e.data)};msg.base=location.origin+'/v/';k.postMessage(msg)})"""
PROGS = ['print(1, 2.5, "%.2f" % 3, f"{10**30:,}", [1], {"a": (1,)})', '1/0', 'def f(:\n pass', 'x = input()', 'raise SystemExit("x")',
         'import khong_co_module', 'class A:\n def __init__(self): self.x = 1\nA().y', 'd = {}\nd["k"]', 'pritn(1)', 'def g(): return g()\ng()']

def page_route(route):
    name = route.request.url.split('/')[-1]
    if '/v/' in route.request.url:
        route.fulfill(body=read(V + '/' + name), content_type='text/javascript')
    else:
        route.fulfill(body='<p>', content_type='text/html')

cache_file = '/tmp/brython-deps-%s.json' % ts
deps = json.loads(read(cache_file)) if os.path.exists(cache_file) else {}
with sync_playwright() as pw:
    b = pw.chromium.launch(); p = b.new_page(); p.route('http://split.local/**', page_route); p.goto('http://split.local/')
    r = p.evaluate(ASK, [WORKER, {'core': True, 'py': PY + MAIN, 'progs': PROGS}])
    core = sorted(set(r['seen']) & set(vfs))
    assert core and not r.get('error'), r
    public = [n for n in vfs if not re.search(r'(^|\.)_|(^|\.)tests?(\.|_|$)|antigravity|^this$', n)]
    for i, n in enumerate(public):
        if n in deps or n in core:
            continue
        r = p.evaluate(ASK, [WORKER, {'py': PY + MAIN, 'name': n}])
        deps[n] = sorted((set(r['seen']) & set(vfs)) - set(core) - {n})
        if i % 40 == 0:
            open(cache_file, 'w').write(json.dumps(deps)); print(i, '/', len(public), flush=True)
    open(cache_file, 'w').write(json.dumps(deps))
    b.close()

lib = V + '/lib'
shutil.rmtree(lib, ignore_errors=True); os.makedirs('%s/%s' % (lib, ts))
dump = lambda o: json.dumps(o, separators=(',', ':'), ensure_ascii=False)
for n, e in vfs.items():
    open('%s/%s/%s.json' % (lib, ts, n), 'w', encoding='utf-8').write(dump(e))
open('%s/%s/core.json' % (lib, ts), 'w', encoding='utf-8').write(dump({'$timestamp': ts, **{n: vfs[n] for n in core}}))
open(lib + '/index.json', 'w').write(dump({'ts': ts, 'core': core, 'deps': {n: deps.get(n, []) for n in sorted(vfs)}}))
print('lõi', len(core), 'module,', os.path.getsize('%s/%s/core.json' % (lib, ts)), 'byte; tổng', len(vfs))
