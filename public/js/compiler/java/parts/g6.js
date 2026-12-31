    // ───── phát sinh lớp ─────
    function mkCx(inf, isStatic) { return { cls: inf, static: isStatic, scopes: [Object.create(null)], temps: Object.create(null), tps: inf.tps, ret: null, parent: inf.local ? inf.parentCx : null, id: ++uid, needAlias: false, yd: null }; }
    function withCx(c, fn) { var sv = cx, sb = brk; cx = c; brk = []; try { return fn(); } finally { cx = sv; brk = sb; } }
    function prologue(c) { var t = Object.keys(c.temps), s = ''; if (t.length) s += 'let ' + t.join(', ') + ';\n'; if (c.needAlias) s += 'const $th' + c.id + ' = this;\n'; return s; }
    function params(ps) { return ps.map(function (p) { return declare(p.name, p.type || DYN).js; }).join(', '); }
    function types(items) { return items.map(function (i) { return i.t; }); }
    function emitMethod(inf, mi) {
      var js = mi.js || jsId(mi.name);
      if (mi.syn === 'get') return js + '() { return this._' + mi.field + '; }';
      var nd = mi.m; if (!nd || !nd.body) return '';
      var c = mkCx(inf, !!mi.static); c.tps = mi.tps || inf.tps; c.ret = mi.ret || VOID;
      return withCx(c, function () { var ps = params(mi.params), body = block(nd.body); return (mi.static ? 'static ' : '') + js + '(' + ps + ') {\n' + prologue(c) + (mi.static && lazyCls(inf) ? inf.js + '.$ci();\n' : '') + '$.enter(' + JSON.stringify((function (i) { var a = []; while (i) { a.unshift(i.name || i.js); i = i.outer; } return a.join('$'); })(inf)) + ', ' + JSON.stringify(mi.name) + '); try {\n' + body + '\n} catch ($trace) { throw $.trace($trace); } finally { $.leave(); }\n}'; });
    }
    function emitCtor(inf, ct) {
      var d = inf.d, c = mkCx(inf, false), sp = sup(inf); c.ret = VOID; c.isCtor = true;
      return withCx(c, function () {
        var ps = params(ct.params), pre = '', fi = 'this.$fi_' + inf.js + '();', post = '', body = [];
        if (ct.syn === 'canon' || ct.compact) post = d.comps.map(function (k) { return 'this._' + k.name + ' = ' + lookupLocal(k.name).js + ';'; }).join(' ');
        if (ct.m) body = ct.m.body.body;
        var first = body[0], ec = first && first.k === 'expr' && first.e.k === 'call' && !first.e.o && (first.e.n === 'super' || first.e.n === 'this') ? first.e : null;
        var rest = ec ? body.slice(1) : body;
        if (ec && ec.n === 'this') { var it = prepArgs(ec.args), tg = pickCtor(inf, types(it), ec); pre = 'this.$c' + tg.idx + '(' + finishArgs(it, tg) + ');'; fi = ''; }
        else if (sp) { var it2 = prepArgs(ec ? ec.args : []), tg2 = pickCtor(sp, types(it2), ec || ct.m || d); pre = 'super.$c' + tg2.idx + '(' + finishArgs(it2, tg2) + ');'; }
        else if (ec && ec.args.length && inf.ext && RT_EX[inf.ext.n]) pre = 'super.$cx(' + jdkArgs(prepArgs(ec.args), null, '', 'box').join(', ') + ');';
        var code = rest.map(stmt).join('\n');
        return '$c' + ct.idx + '(' + ps + ') {\n' + prologue(c) + (lazyCls(inf) ? inf.js + '.$ci();\n' : '') + pre + ' ' + fi + '\n' + code + '\n' + post + '\nreturn this;\n}';
      });
    }
    function defaultCtor(inf) {
      var sp = sup(inf), pre = '', a = '';
      if (inf.anon && sp && inf.anonSup !== undefined && inf.anonSup >= 0) { a = '...a'; pre = 'super.$c' + inf.anonSup + '(...a);'; }
      else if (sp && !inf.anon) { var tg = pickCtor(sp, [], inf.d); pre = 'super.$c' + tg.idx + '();'; }
      return '$c0(' + a + ') { ' + (lazyCls(inf) ? inf.js + '.$ci(); ' : '') + pre + ' this.$fi_' + inf.js + '(); return this; }';
    }
    function emitFi(inf) {
      var c = mkCx(inf, false);
      return withCx(c, function () {
        var out = [];
        inf.d.members.forEach(function (m) {
          if (m.k === 'field' && !m.static && inf.k !== 'interface') m.fields.forEach(function (f) { if (f.init) { var fi = inf.fields[f.name], e = ex(f.init, fi.type || undefined); out.push('this.' + fi.js + ' = ' + (fi.type ? coerce(e, fi.type) : box(e)) + ';'); } });
          else if (m.k === 'init' && !m.static) out.push(block(m.body));
        });
        return '$fi_' + inf.js + '() {\n' + prologue(c) + out.join('\n') + '\n}';
      });
    }
    function staticDefaults(inf) {
      return Object.keys(inf.fields).filter(function (k) { var f = inf.fields[k]; return f.static && !f.enumConst; }).map(function (k) { var f = inf.fields[k]; return inf.js + '.' + f.js + ' = ' + defVal(f.type || DYN) + ';'; }).join('\n');
    }
    // Hằng số compile-time của class khởi tạo lười được gán ngay (đọc K không kích hoạt khởi tạo class).
    function constInits(inf) {
      var c = mkCx(inf, true); c.ret = VOID;
      return withCx(c, function () {
        var out = [];
        Object.keys(inf.fields).forEach(function (k) { var fi = inf.fields[k]; if (isConstField(fi)) { var e = ex(fi.init, fi.type || undefined); out.push(inf.js + '.' + fi.js + ' = ' + (fi.type ? coerce(e, fi.type) : box(e)) + ';'); } });
        return out.join('\n');
      });
    }
    function staticInit(inf) {
      var c = mkCx(inf, true); c.ret = VOID;
      return withCx(c, function () {
        var out = [], d = inf.d;
        if (inf.k === 'enum') {
          var names = [];
          d.consts.forEach(function (k, i) {
            var items = prepArgs(k.args || []), ct = pickCtor(inf, types(items), k), a, ctor;
            if (k.body) { var ai = reg({ k: 'class', name: '', mods: {}, members: k.body, ext: { n: inf.name, a: null, d: 0 }, impl: [], tp: [] }, inf, true); ai.parentCx = c; ai.anonSup = ct.none ? 0 : ct.idx; a = finishArgs(items, ct); ctor = 'new (' + classExpr(ai) + ')().$en(' + JSON.stringify(k.name) + ', ' + i + ').$c0(' + a + ')'; }
            else { a = finishArgs(items, ct); ctor = 'new ' + inf.js + '().$en(' + JSON.stringify(k.name) + ', ' + i + ').$c' + ct.idx + '(' + a + ')'; }
            out.push(inf.js + '._' + k.name + ' = ' + ctor + ';'); names.push(inf.js + '._' + k.name);
          });
          out.push(inf.js + '.$V = [' + names.join(', ') + '];');
        }
        d.members.forEach(function (m) {
          if (m.k === 'field' && (m.static || inf.k === 'interface')) m.fields.forEach(function (f) { if (f.init) { var fi = inf.fields[f.name], e = ex(f.init, fi.type || undefined); out.push(inf.js + '.' + fi.js + ' = ' + (fi.type ? coerce(e, fi.type) : box(e)) + ';'); } });
          else if (m.k === 'init' && m.static) out.push(block(m.body));
        });
        return prologue(c) + out.join('\n');
      });
    }
    function hasM(inf, n, ar) { return (inf.methods[n] || []).some(function (m) { return m.params.length === ar && m.m; }); }
    function classDecl(inf) {
      var d = inf.d, sp = sup(inf), baseJs = '$.O', jdkExt = false, parts = [];
      if (inf.k === 'enum') baseJs = '$Enum';
      else if (inf.k === 'interface') baseJs = null;
      else if (sp) baseJs = sp.js;
      else if (inf.ext && inf.ext.n !== 'Object') { if (rt0()[inf.ext.n] === undefined) err('chưa hỗ trợ lớp cha "' + inf.ext.n + '"', d); baseJs = '$.' + inf.ext.n; jdkExt = true; }
      if (inf.k !== 'interface') {
        var defs = Object.keys(inf.fields).filter(function (k) { return !inf.fields[k].static; }).map(function (k) { var f = inf.fields[k]; return 'this.' + f.js + ' = ' + defVal(f.type || DYN) + ';'; }).join(' ');
        var hd = jdkExt ? (inf.anon ? 'constructor(...a) { super(...a);' : 'constructor(o) { super();') : 'constructor(o) { super(' + (sp ? 'o' : '') + ');';
        parts.push(hd + (inf.inner ? ' this.$o = o;' : '') + ' ' + defs + ' }');
      }
      Object.keys(inf.methods).forEach(function (n) { inf.methods[n].forEach(function (mi) { var s = emitMethod(inf, mi); if (s) parts.push(s); }); });
      if (inf.k !== 'interface') {
        if (inf.ctors.length) inf.ctors.forEach(function (ct) { parts.push(emitCtor(inf, ct)); }); else parts.push(defaultCtor(inf));
        parts.push(emitFi(inf));
      }
      if (inf.k === 'enum') {
        parts.push('static $values() { return ' + inf.js + '.$V.slice(); }');
        parts.push('static $valueOf(s) { for (const x of ' + inf.js + '.$V) if (x.$n === s) return x; if (s === null) throw new $.NullPointerException("Name is null"); throw new $.IllegalArgumentException("No enum constant " + ' + JSON.stringify(inf.name) + ' + "." + s); }');
      }
      if (inf.k === 'record') {
        var cs = d.comps;
        if (!hasM(inf, 'toString', 0)) parts.push('toString() { return ' + JSON.stringify(inf.name + '[') + ' + ' + (cs.length ? cs.map(function (k, i) { var f = inf.fields[k.name]; return JSON.stringify((i ? ', ' : '') + k.name + '=') + ' + ' + strOf({ c: 'this._' + k.name, t: f.type || DYN }); }).join(' + ') : '""') + ' + "]"; }');
        if (!hasM(inf, 'equals', 1)) parts.push('equals(o) { return o instanceof ' + inf.js + cs.map(function (k) { var f = inf.fields[k.name]; return ' && ' + (f.type && prim(f.type) && !f.type.d ? 'this._' + k.name + ' === o._' + k.name : '$.eq(this._' + k.name + ', o._' + k.name + ')'); }).join('') + '; }');
        if (!hasM(inf, 'hashCode', 0)) parts.push('hashCode() { let h = 0; ' + cs.map(function (k) { return 'h = ($M.imul(h, 31) + $.hash(this._' + k.name + ')) | 0;'; }).join(' ') + ' return h; }');
      }
      var s = 'class ' + inf.js + (baseJs ? ' extends ' + baseJs : '') + ' {\n' + parts.join('\n') + '\n}\n' + inf.js + '.$n = ' + JSON.stringify(d.name || '') + ';';
      var im = (inf.impl || []).map(function (t) { return C[t.n] ? C[t.n].js : '$.' + t.n; });
      if (im.length) s += '\n$.mix(' + inf.js + ', [' + im.join(', ') + '].filter(Boolean));';
      return s;
    }
    function classExpr(inf) {
      if (!inf.local) return inf.js;
      if (inf.$ce) return inf.$ce;
      var decl = classDecl(inf), st = staticDefaults(inf), si = staticInit(inf);
      return (inf.$ce = '(() => { ' + decl + '\n' + st + '\n' + si + '\nreturn ' + inf.js + '; })()');
    }
    // ───── lắp ráp chương trình ─────
    var MEM = list.slice(), order = [], seen = Object.create(null);
    function visit(i) { if (seen[i.js]) return; seen[i.js] = 1; var s = sup(i); if (s && MEM.indexOf(s) >= 0) visit(s); ifs(i).forEach(function (x) { if (MEM.indexOf(x) >= 0) visit(x); }); order.push(i); }
    MEM.forEach(visit);
    var out = ['const $B = BigInt, $N = Number, $M = Math;',
      'class $Enum extends $.O { $en(n, o) { this.$n = n; this.$ord = o; return this; } name() { return this.$n; } ordinal() { return this.$ord; } toString() { return this.$n; } compareTo(x) { return this.$ord - x.$ord; } equals(x) { return this === x; } hashCode() { return $.hash(this.$n); } getDeclaringClass() { return this.getClass(); } }'];
    var lamN = []; MEM.forEach(function (i) { if (i.k === 'interface') { var am = abstractMethod(i); if (am) lamN.push(am.js || jsId(am.name)); } });
    if (lamN.length) out.push('$.lamNames(' + JSON.stringify(lamN) + ');');
    order.forEach(function (i) { out.push(classDecl(i)); });
    order.forEach(function (i) { var s = staticDefaults(i); if (s) out.push(s); });
    var mainCls = null, mainJs = 'main';
    MEM.forEach(function (i) {
      var ms = (i.methods.main || []).filter(function (m) { return m.static && m.m && m.params.length === 1 && m.params[0].type && m.params[0].type.d === 1; });
      if (ms.length && (!mainCls || (!i.outer && mainCls.outer))) { mainCls = i; mainJs = ms[0].js || 'main'; }
    });
    var initCode = Object.create(null); order.forEach(function (i) { initCode[i.js] = staticInit(i); });
    var lazyOut = [], initOrder = order.filter(function (i) { return i !== mainCls; }).concat(mainCls ? [mainCls] : []), done = Object.create(null), initOut = [];
    function visitInit(i) {
      if (done[i.js]) return; done[i.js] = 1; var code = initCode[i.js] || '';
      if (lazyCls(i)) { var sp0 = sup(i), trig = sp0 && lazyCls(sp0) ? sp0.js + '.$ci(); ' : ''; lazyOut.push(constInits(i)); lazyOut.push(i.js + '.$ci = function () { ' + i.js + '.$ci = function () {}; ' + trig + '\n' + code + '\n};'); return; }
      var used = new Set(code.match(/(?<![\p{L}\p{N}_$.])[\p{L}\p{N}_$]+/gu));   // quét code 1 lần, không tạo regex cho từng cặp lớp
      MEM.forEach(function (o) { if (o !== i && used.has(o.js)) visitInit(o); });
      if (code) initOut.push(code);
    }
    initOrder.forEach(visitInit);
    lazyOut.forEach(function (l) { out.push(l); });
    out.push('return $.run(() => {\n' + initOut.join('\n') + (mainCls ? '\n' + mainCls.js + '.' + mainJs + '([]);' : '') + '\n});');
    return { js: out.join('\n'), warnings: [], hasMain: !!mainCls };
  }
  root.JavaCompiler = { compile: compile };
})(typeof window !== 'undefined' ? window : globalThis);
