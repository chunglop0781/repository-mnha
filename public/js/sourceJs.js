/* Java/Python subset → JavaScript + SQL.js runner. Runs browser-side; no server compiler. */
(function (root) {
  'use strict';
  function pyToJs(src) {
    var lines=String(src).replace(/\r/g,'').split('\n'), out=[], stack=[], classNames=[], scopes=[Object.create(null)];
    function closeTo(ind, continuation) {
      while(stack.length && (continuation ? ind < stack[stack.length-1].indent : ind <= stack[stack.length-1].indent)) {
        out.push('}'); var closed=stack.pop(); if(closed.kind==='function')scopes.pop();
      }
    }
    lines.forEach(function(raw){
      if (!raw.trim() || /^\s*#/.test(raw)) return;
      var ind=(raw.match(/^ */)||[''])[0].length, s=raw.trim(), cont=/^(elif\s+.+:|else:)/.test(s);
      closeTo(ind,cont);
      s=s.replace(/\bTrue\b/g,'true').replace(/\bFalse\b/g,'false').replace(/\bNone\b/g,'null')
        .replace(/\band\b/g,'&&').replace(/\bor\b/g,'||').replace(/\bnot\s+/g,'!')
        .replace(/\bprint\s*\(/g,'console.log(').replace(/\binput\s*\(/g,'prompt(')
        .replace(/\bself\./g,'this.').replace(/\.append\s*\(/g,'.push(')
        .replace(/\blen\(([^()]*)\)/g,'($1).length');
      var m, inClass=stack.some(function(x){return x.kind==='class';});
      if ((m=/^class\s+(\w+)(?:\s*\((\w+)\))?:$/.exec(s))) { classNames.push(m[1]); out.push('class '+m[1]+(m[2]&&m[2]!=='object'?' extends '+m[2]:'')+' {'); stack.push({indent:ind,kind:'class'}); return; }
      if ((m=/^def\s+(\w+)\s*\((.*)\)\s*(?:->\s*[^:]+)?\s*:$/.exec(s))) {
        var args=m[2].split(',').map(function(x){return x.trim().split('=')[0].trim().replace(/:\s*\w+(?:\[.*\])?$/,'');}).filter(Boolean);
        var ctor=inClass && m[1]==='__init__', method=inClass;
        if (method && args[0]==='self') args.shift();
        out.push((ctor?'constructor':method?m[1]:'function '+m[1])+'('+args.join(', ')+') {'); var scope=Object.create(null); args.forEach(function(a){scope[a]=true;}); scopes.push(scope); stack.push({indent:ind,kind:'function'}); return;
      }
      if ((m=/^if\s+(.+):$/.exec(s))) { out.push('if ('+m[1]+') {'); stack.push({indent:ind,kind:'if'}); return; }
      if ((m=/^elif\s+(.+):$/.exec(s))) { out.push('} else if ('+m[1]+') {'); if(!stack.length)stack.push({indent:ind,kind:'if'}); return; }
      if (/^else:$/.test(s)) { out.push('} else {'); if(!stack.length)stack.push({indent:ind,kind:'if'}); return; }
      if ((m=/^while\s+(.+):$/.exec(s))) { out.push('while ('+m[1]+') {'); stack.push({indent:ind,kind:'loop'}); return; }
      if ((m=/^for\s+(\w+)\s+in\s+range\(([^)]*)\):$/.exec(s))) {
        scopes[scopes.length-1][m[1]]=true; var a=m[2].split(',').map(function(x){return x.trim();});
        out.push('for (let '+m[1]+' = '+(a.length>1?a[0]:'0')+'; '+m[1]+' < '+(a.length>1?a[1]:a[0])+'; '+m[1]+'++) {'); stack.push({indent:ind,kind:'loop'}); return;
      }
      if ((m=/^for\s+(\w+)\s+in\s+(.+):$/.exec(s))) { scopes[scopes.length-1][m[1]]=true; out.push('for (const '+m[1]+' of '+m[2]+') {'); stack.push({indent:ind,kind:'loop'}); return; }
      if (s==='pass') return;
      var assign=/^([A-Za-z_$][\w$]*)\s*=/.exec(s); if(assign && !scopes[scopes.length-1][assign[1]]) { scopes[scopes.length-1][assign[1]]=true; s='let '+s; }
      s=s.replace(/:\s*$/,';'); if (!/[;{}]$/.test(s) && !/^(break|continue)$/.test(s)) s+=';';
      out.push(s);
    });
    while(stack.length){out.push('}');var last=stack.pop();if(last.kind==='function')scopes.pop();}
    var generated=out.join('\n'); classNames.forEach(function(n){generated=generated.replace(new RegExp('(^|[;\\n]\\s*)(let\\s+)?([A-Za-z_$][\\w$]*)\\s*=\\s*'+n+'\\s*\\(', 'g'), '$1$2$3 = new '+n+'(');}); return generated;
  }
  function javaBodyToJs(body) {
    return body.replace(/@Override\s*/g,'').replace(/System\.out\.println\s*\(/g,'console.log(').replace(/System\.out\.print\s*\(/g,'console.log(')
      .replace(/\bInteger\.parseInt\s*\(/g,'parseInt(').replace(/\bDouble\.parseDouble\s*\(/g,'parseFloat(')
      .replace(/\b(?:byte|short|int|long|float|double|boolean|char|String|var|[A-Z][A-Za-z0-9_]*(?:<[^>]+>)?(?:\[\])*)\s+(\w+)\s*(?==|;|,)/g,'let $1 ')
      .replace(/\bthis\./g,'this.').replace(/\bnew\s+ArrayList\s*<[^>]*>\s*\(/g,'[]');
  }
  function javaToJs(src) {
    var s=String(src).replace(/\r/g,'').replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*package\s+[^;]+;\s*/m,'').replace(/^\s*import\s+[^;]+;\s*/gm,'').replace(/@Override\s*/g,'');
    var classes=[], out='', pos=0, re=/(?:public\s+|protected\s+|private\s+|abstract\s+|final\s+)?class\s+(\w+)(?:\s+extends\s+(\w+))?\s*\{/g, m;
    while((m=re.exec(s))){
      var start=m.index, open=re.lastIndex, depth=1, i=open, quote='';
      for(;i<s.length&&depth;i++){var c=s[i];if(quote){if(c===quote&&s[i-1]!=='\\')quote='';continue;}if(c==='"'||c==="'"){quote=c;continue;}if(c==='{')depth++;else if(c==='}')depth--;}
      if(depth!==0)throw new Error('Java: dấu ngoặc class không cân bằng: '+m[1]);
      var body=s.slice(open,i-1), members=[], cursor=0, memberRe=/(?:public|protected|private|static|final|abstract|synchronized|native|transient|volatile)\s+|(?:[\w.$<>\[\], ?]+\s+)(?:\w+)\s*\(/g, mm;
      // Parse top-level class members by scanning semicolons and method/constructor bodies.
      while(cursor<body.length){while(cursor<body.length&&/\s/.test(body[cursor]))cursor++;if(cursor>=body.length)break;
        var tail=body.slice(cursor), head=/^((?:(?:public|protected|private|static|final|abstract|synchronized)\s+)*)([\w.$<>?, \[\]]+)\s+(\w+)\s*\(([^)]*)\)\s*(?:throws\s+[\w., ]+)?\s*\{/s.exec(tail);
        var ctor=/^((?:(?:public|protected|private)\s+)*)(\w+)\s*\(([^)]*)\)\s*\{/s.exec(tail);
        var chosen=head&&head[3]===m[1]?ctor:head||ctor;
        if(chosen){var isCtor=chosen===ctor, methodName=isCtor?'constructor':chosen[3], params=isCtor?chosen[3]:chosen[4], prefix=isCtor?chosen[1]:chosen[1], bodyStart=cursor+chosen[0].length, d=1,j=bodyStart,q='';for(;j<body.length&&d;j++){var ch=body[j];if(q){if(ch===q&&body[j-1]!=='\\')q='';continue;}if(ch==='"'||ch==="'"){q=ch;continue;}if(ch==='{')d++;else if(ch==='}')d--;}
          var p=params.split(',').map(function(x){return x.trim().replace(/^(?:final\s+)?[\w.$<>?, \[\]]+\s+(\w+)$/,'$1');}).filter(Boolean);
          var isStatic=/\bstatic\b/.test(prefix), isMain=methodName==='main'&&/\bstatic\b/.test(prefix);
          var args=p.join(', '), methodBody=javaBodyToJs(body.slice(bodyStart,j-1));
          members.push((isStatic?'static ':'')+methodName+'('+args+') { '+methodBody+' }');
          cursor=j; if(isMain)classes.push({name:m[1],main:true}); continue;
        }
        var semi=body.indexOf(';',cursor);if(semi<0)break;var field=body.slice(cursor,semi).trim();
        var fm=/^(?:(?:public|protected|private|static|final|transient|volatile)\s+)*([\w.$<>?, \[\]]+)\s+(\w+)(?:\s*=\s*([\s\S]+))?$/.exec(field);
        if(fm){var init=fm[3]||'null';members.push(fm[2]+' = '+init+';');}else members.push(javaBodyToJs(field)+';');cursor=semi+1;
      }
      classes.push({name:m[1],main:false});out+='class '+m[1]+(m[2]?' extends '+m[2]:'')+' {\n'+members.join('\n')+'\n}\n';pos=i;re.lastIndex=i;
    }
    if(!classes.length){out=javaBodyToJs(s);}
    var hasMain=/static\s+main\s*\(/.test(out);if(hasMain){var mainClass=classes.filter(function(c){return c.main;})[0]||classes[0];out+='\n'+mainClass.name+'.main([]);\n';}
    return out;
  }
  function runSql(source, log, done) {
    try {
      if (!root.SqlJs) throw new Error('SQL frontend chưa được nạp');
      var results = root.SqlJs.execute(source);
      log(root.SqlJs.format(results), undefined, { sql: results });
      done({ ok: true, error: null });
    } catch (e) {
      log('SQL Error: ' + (e.message || e) + '\n', 'err');
      done({ ok: false, error: e.message || String(e) });
    }
  }
  function compileIntermediate(lang, source) {
    var result;
    if (lang === 'java' && root.JavaJs) result = root.JavaJs.translate(source, arguments[2] || {});
    else if (lang === 'python' && root.PyBrython && root.document && root.PyBrython.handles(source)) return { js: '', ts: '', warnings: [], native: 'brython' };
    else if (lang === 'python' && root.PythonJs) { result = root.PythonJs.translate(source); return result; }
    else {
      result = { js: lang === 'python' ? pyToJs(source) : javaToJs(source), ts: '' };
    }
    return result;
  }
  /* Java/Python native: chương trình chạy ĐỒNG BỘ trong iframe nên không dừng giữa chừng để chờ gõ được.
     Cách bê kiểu nhập của C++: khi chương trình cần dòng nhập mà chưa có → dừng (Halt), hỏi người dùng ở khung kết quả,
     rồi chạy lại từ đầu với các dòng đã nhập (kết quả đã hiện thì bỏ qua, chỉ in phần mới).
     opts.needInput({ prompt }, supply): supply(dòng) hoặc supply(null) = EOF. Không có needInput → hộp thoại prompt như cũ.
     Trả về { stop() }, và run() ghi lại các dòng đã nhập vào h.inputs. */
  function nativeRun(kind, js, opts, log, done, asyncPython) {
    var start = performance.now(), inputs = [], eof = false, shown = 0, waitMs = 0, waitAt = 0, fr = null, recv = null, over = false, interactive = typeof opts.needInput === 'function';
    var rt = kind === 'java' ? root.JavaRuntime.source : root.PyRuntime.source, rtq = rt.replace(/<\/script/gi, '<\\/script'), jp = JSON.stringify(js).replace(/</g, '\\u003c');
    var handle = { inputs: inputs, stop: function () { if (over) return; cleanup(); over = true; done(false, 'Đã dừng bởi người dùng.'); } };
    function cleanup() { if (recv) window.removeEventListener('message', recv); recv = null; if (fr) fr.remove(); fr = null; }
    function finish(err) { if (over) return; cleanup(); over = true; opts.durationMs = performance.now() - start - waitMs; done(!err, err); }
    function html(token) {
      var head = '<script>const T=' + JSON.stringify(token) + ',IN=' + (interactive ? JSON.stringify(inputs).replace(/</g, '\\u003c') : '[]') + ',EOF=' + eof + ',IA=' + interactive + ';let pos=0,NEED=null;'
        + 'function send(type,text,kind,error){parent.postMessage({token:T,type:type,text:String(text),kind:kind,error:error||""},"*")}'
        + 'const rd=(q)=>{if(IA){if(pos<IN.length)return IN[pos++];if(EOF)return null;NEED={q:q||""};if($.flush)$.flush();throw new $.Halt("");}const v=window.prompt(q||"Nhập dữ liệu");return v===null?null:v;};';
      if (kind === 'java')
        return head + 'const createJavaRuntime=' + rtq + ';const $=createJavaRuntime({write:(t,k)=>send("log",t,k),read:rd,timeLimitMs:60000});'
          + 'let code=0;try{code=(new Function("$",' + jp + '))($)}catch(e){if(!NEED)send("log",(e&&e.stack)||String(e),"err");code=1}'
          + 'if(NEED)send("need",NEED.q);else send("done","","",code?"Exit code "+code:"")</script>';
      if (asyncPython) return head + 'const createPyRuntime=' + rtq + ';const $=createPyRuntime({write:(t,k)=>send("log",t,k),read:rd,timeLimitMs:60000});'
        + '(async()=>{try{const A=Object.getPrototypeOf(async function(){}).constructor;await(new A("$",' + jp + '))($);if(NEED)send("need",NEED.q);else send("done","")}catch(e){if(NEED)send("need",NEED.q);else{let m=$.isExc(e)?$.excText(e):(e&&e.stack)||String(e);send("log",m+"\\n","err");send("done","","",m.split("\\n").pop())}}})()</script>';
      return head + 'const createPyRuntime=' + rtq + ';const $=createPyRuntime({write:(t,k)=>send("log",t,k),read:rd,timeLimitMs:60000});'
        + 'try{(new Function("$",' + jp + '))($);if(NEED)send("need",NEED.q);else send("done","")}catch(e){if(NEED)send("need",NEED.q);else{let m;try{m=$.isHalt(e)?e.message:$.isExc(e)?"Traceback (most recent call last):\\n  dòng "+$.ln+"\\n"+$.excText(e):(e&&e.stack)||String(e)}catch(_){m=String(e&&e.message||e)}send("log",m+"\\n","err");send("done","","",m.split("\\n").pop())}}</script>';
    }
    function iteration() {
      var token = 'mnha-' + Date.now() + '-' + Math.random().toString(36).slice(2), emitted = 0;
      fr = document.createElement('iframe'); fr.setAttribute('sandbox', 'allow-scripts allow-modals'); fr.style.display = 'none'; document.body.appendChild(fr);
      recv = function (ev) {
        var d = ev.data; if (!d || d.token !== token || over) return;
        if (d.type === 'log') {                                   // chạy lại từ đầu: bỏ phần đã hiện, chỉ in phần mới
          var t = d.text, n = t.length;
          if (emitted + n > shown) { log(emitted >= shown ? t : t.slice(shown - emitted), d.kind === 'err' ? 'err' : undefined); shown = emitted + n; }
          emitted += n;
        } else if (d.type === 'need') {
          cleanup();
          if (kind === 'python' && d.text) { log(d.text); shown += d.text.length; }   // lời nhắc của input("...") hiện trước khi gõ; dòng gõ sẽ hiện nhờ lần chạy lại
          waitAt = Date.now();
          opts.needInput({ prompt: d.text }, function (line) {
            if (over || fr) return; waitMs += Date.now() - waitAt;
            if (line === null || line === undefined) { eof = true; log('^D (EOF)\n', 'in'); } else { line = String(line); inputs.push(line); if (kind === 'java') log(line + '\n', 'in'); }
            iteration();
          });
        } else if (d.type === 'done') finish(d.error);
      };
      window.addEventListener('message', recv);
      fr.srcdoc = html(token);
    }
    iteration();
    return handle;
  }
  function run(opts) {
    var lang=opts.lang, src=opts.source, log=opts.log, start=performance.now();
    function done(ok,err){opts.done({ok:ok,error:err||null,durationMs:opts.durationMs!=null?opts.durationMs:performance.now()-start});}
    if(lang==='sql') { runSql(src, log, function (r) { done(r.ok, r.error); }); return; }
    var result, js; try { result = opts.compiled || compileIntermediate(lang, src); js = result.compiled ? result.compiled.js : result.js; } catch(e){log(e.message+'\n','err');done(false,e.message);return;}
    if (result && result.native === 'brython') return root.PyBrython.run(opts, log, done);
    if (result && (result.native === 'java' || result.native === 'python')) return nativeRun(result.native, js, opts, log, done, result.async);
    js='let __mnhaSteps=0;const __mnhaMem=()=>{try{const p=performance.memory;return !!(p&&p.jsHeapSizeLimit&&p.usedJSHeapSize>p.jsHeapSizeLimit*0.8)}catch(e){return false}};\n'+js.replace(/\b(for|while)\s*\([^{}]*\)\s*\{/g, function(m){return m+' if (++__mnhaSteps > 1000000) throw new Error(\"Vuot qua 1.000.000 buoc lap\"); if ((__mnhaSteps&0x3fff)===0&&__mnhaMem()) throw new Error(\"TRAN BO NHO — bo nho tang qua muc, da dung chay code\");';});
    var frame=document.createElement('iframe'); frame.setAttribute('sandbox','allow-scripts allow-modals'); frame.style.display='none'; document.body.appendChild(frame);
    var token='mnha-'+Date.now()+'-'+Math.random().toString(36).slice(2);
    function receive(ev){if(!ev.data||ev.data.token!==token)return; if(ev.data.type==='log')log(ev.data.text); if(ev.data.type==='done'){window.removeEventListener('message',receive);frame.remove();done(!ev.data.error,ev.data.error);}}
    window.addEventListener('message',receive);
    var payload=JSON.stringify(js).replace(/</g,'\\u003c'), tok=JSON.stringify(token);
    frame.srcdoc='<script>const T='+tok+';function send(type,text){parent.postMessage({token:T,type:type,text:String(text)},"*")}const console={log:(...a)=>send("log",a.join(" ")+"\n"),error:(...a)=>send("log",a.join(" ")+"\n")};const range=(a,b,step)=>{if(b===undefined){b=a;a=0}step=step||1;const r=[];for(let i=a;step>0?i<b:i>b;i+=step)r.push(i);return r};try{(new Function("console","prompt","range",'+payload+'))(console,(q)=>{const v=window.prompt(q||"Nhập dữ liệu");return v===null?"":v;},range);send("done","")}catch(e){send("done",e.stack||e.message)}</script>';
  }
  root.SourceJs={run:run,translatePython:pyToJs,translateJava:javaToJs,compileIntermediate:compileIntermediate};
})(window);
