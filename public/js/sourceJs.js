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
      log(root.SqlJs.format(results));
      done({ ok: true, error: null });
    } catch (e) {
      log('SQL Error: ' + (e.message || e) + '\n', 'err');
      done({ ok: false, error: e.message || String(e) });
    }
  }
  function compileIntermediate(lang, source) {
    var result;
    if (lang === 'java' && root.JavaJs) result = root.JavaJs.translate(source, arguments[2] || {});
    else if (lang === 'python' && root.PythonJs) { result = root.PythonJs.translate(source); return result; }
    else if (lang === 'typescript') {
      if (!root.MnhaTypeScript) throw new Error('TypeScript compiler chưa được nạp');
      result = { ts: String(source), compiled: root.MnhaTypeScript.compile(source, 'main.ts'), warnings: [] };
      result.js = result.compiled.js;
    } else result = { js: lang === 'python' ? pyToJs(source) : javaToJs(source), ts: '' };
    if (root.MnhaTypeScript && result.ts && !result.compiled) {
      try { result.compiled = root.MnhaTypeScript.compile(result.ts, 'generated-' + lang + '.ts'); }
      catch (e) { throw new Error('Lỗi khi kiểm tra mã trung gian TypeScript/JavaScript: ' + e.message); }
    }
    return result;
  }
  function run(opts) {
    var lang=opts.lang, src=opts.source, log=opts.log, start=performance.now();
    function done(ok,err){opts.done({ok:ok,error:err||null,durationMs:performance.now()-start});}
    if(lang==='sql') { runSql(src, log, function (r) { done(r.ok, r.error); }); return; }
    var result, js; try { result = compileIntermediate(lang, src); js = result.compiled ? result.compiled.js : result.js; } catch(e){log(e.message+'\n','err');done(false,e.message);return;}
    if (result && result.native === 'java') {
      var jf=document.createElement('iframe'); jf.setAttribute('sandbox','allow-scripts allow-modals'); jf.style.display='none'; document.body.appendChild(jf);
      var jtoken='mnha-'+Date.now()+'-'+Math.random().toString(36).slice(2);
      var jrecv=function(ev){if(!ev.data||ev.data.token!==jtoken)return; if(ev.data.type==='log')log(ev.data.text,ev.data.kind==='err'?'err':undefined); if(ev.data.type==='done'){window.removeEventListener('message',jrecv);jf.remove();done(!ev.data.error,ev.data.error);}};
      window.addEventListener('message',jrecv);
      var jp=JSON.stringify(js).replace(/</g,'\\u003c'), jtk=JSON.stringify(jtoken), jrt=root.JavaRuntime.source.replace(/<\/script/gi,'<\\/script');
      jf.srcdoc='<script>const T='+jtk+';function send(type,text,kind,error){parent.postMessage({token:T,type:type,text:String(text),kind:kind,error:error||""},"*")}'
        +'const createJavaRuntime='+jrt+';const $=createJavaRuntime({write:(t,k)=>send("log",t,k),read:(q)=>{const v=window.prompt(q||"Nhập dữ liệu");return v===null?null:v;},timeLimitMs:20000});'
        +'let code=0;try{code=(new Function("$",'+jp+'))($)}catch(e){send("log",(e&&e.stack)||String(e),"err");code=1}send("done","","",code?"Exit code "+code:"")</script>';
      return;
    }
    if (result && result.native === 'python') {
      var pf=document.createElement('iframe'); pf.setAttribute('sandbox','allow-scripts allow-modals'); pf.style.display='none'; document.body.appendChild(pf);
      var ptoken='mnha-'+Date.now()+'-'+Math.random().toString(36).slice(2);
      var precv=function(ev){if(!ev.data||ev.data.token!==ptoken)return; if(ev.data.type==='log')log(ev.data.text,ev.data.kind==='err'?'err':undefined); if(ev.data.type==='done'){window.removeEventListener('message',precv);pf.remove();done(!ev.data.error,ev.data.error);}};
      window.addEventListener('message',precv);
      var pp=JSON.stringify(js).replace(/</g,'\\u003c'), ptk=JSON.stringify(ptoken), prt=root.PyRuntime.source.replace(/<\/script/gi,'<\\/script');
      pf.srcdoc='<script>const T='+ptk+';function send(type,text,kind){parent.postMessage({token:T,type:type,text:String(text),kind:kind,error:kind==="fatal"?String(text):""},"*")}'
        +'const createPyRuntime='+prt+';const $=createPyRuntime({write:(t,k)=>send("log",t,k),read:(q)=>{const v=window.prompt(q||"Nhập dữ liệu");return v===null?null:v;},timeLimitMs:20000});'
        +'try{(new Function("$",'+pp+'))($);send("done","")}catch(e){let m;try{m=$.isHalt(e)?e.message:$.isExc(e)?"Traceback (most recent call last):\\n  dòng "+$.ln+"\\n"+$.excText(e):(e&&e.stack)||String(e)}catch(_){m=String(e&&e.message||e)}parent.postMessage({token:T,type:"log",text:m+"\\n",kind:"err"},"*");parent.postMessage({token:T,type:"done",text:"",error:m.split("\\n").pop()},"*")}</script>';
      return;
    }
    js='let __mnhaSteps=0;\n'+js.replace(/\b(for|while)\s*\([^{}]*\)\s*\{/g, function(m){return m+' if (++__mnhaSteps > 1000000) throw new Error(\"Vuot qua 1.000.000 buoc lap\");';});
    var frame=document.createElement('iframe'); frame.setAttribute('sandbox','allow-scripts allow-modals'); frame.style.display='none'; document.body.appendChild(frame);
    var token='mnha-'+Date.now()+'-'+Math.random().toString(36).slice(2);
    function receive(ev){if(!ev.data||ev.data.token!==token)return; if(ev.data.type==='log')log(ev.data.text); if(ev.data.type==='done'){window.removeEventListener('message',receive);frame.remove();done(!ev.data.error,ev.data.error);}}
    window.addEventListener('message',receive);
    var payload=JSON.stringify(js).replace(/</g,'\\u003c'), tok=JSON.stringify(token);
    frame.srcdoc='<script>const T='+tok+';function send(type,text){parent.postMessage({token:T,type:type,text:String(text)},"*")}const console={log:(...a)=>send("log",a.join(" ")+"\n"),error:(...a)=>send("log",a.join(" ")+"\n")};const range=(a,b,step)=>{if(b===undefined){b=a;a=0}step=step||1;const r=[];for(let i=a;step>0?i<b:i>b;i+=step)r.push(i);return r};try{(new Function("console","prompt","range",'+payload+'))(console,(q)=>{const v=window.prompt(q||"Nhập dữ liệu");return v===null?"":v;},range);send("done","")}catch(e){send("done",e.stack||e.message)}</script>';
  }
  root.SourceJs={run:run,translatePython:pyToJs,translateJava:javaToJs,compileIntermediate:compileIntermediate};
})(window);
