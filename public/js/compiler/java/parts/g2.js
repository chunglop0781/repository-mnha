    // ───── runtime probe (kiểm tra tên có tồn tại) ─────
    var RT0 = null; function rt0() { if (!RT0) RT0 = root.JavaRuntime.create({ write: function () { } }); return RT0; }
    var LAMT = { n: 'Object', a: null, d: 0, dyn: true, lam: true };
    var discard = false;
    function isLam(a) { return a.k === 'lambda' || a.k === 'mref'; }
    function simple(c) { return /^[\w$.]+$/.test(c); }
    function dnum(v) { var s = String(v); return v < 0 || Object.is(v, -0) ? '(' + s + ')' : s; }
    function prepArgs(nodes) { return nodes.map(function (a) { if (isLam(a)) return { n: a, e: null, t: LAMT }; var e = ex(a); return { n: a, e: e, t: e.t }; }); }
    function finishArgs(items, m) {
      var ps = m.params, n = ps.length, out = [], lim = m.va ? n - 1 : items.length;
      for (var i = 0; i < lim; i++) { var it = items[i]; if (!it.e) it.e = ex(it.n, ps[i].type); out.push(coerce(it.e, ps[i].type)); }
      if (m.va) {
        var vt = ps[n - 1].type, rest = items.slice(n - 1);
        if (rest.length === 1 && rest[0].t && rest[0].t.d > 0 && rest[0].t.d >= vt.d) { out.push(rest[0].e.c); }
        else { var ct = compT(vt); out.push('[' + rest.map(function (it) { if (!it.e) it.e = ex(it.n, ct); return coerce(it.e, ct); }).join(', ') + ']'); }
      }
      return out.join(', ');
    }
    function jdkArgs(items, rtT, name, mode) { // mode: 'box' | 'raw'
      return items.map(function (it, i) { if (!it.e) it.e = ex(it.n, { jdk: true, lp: lamParams(rtT, name, i, items.length) }); return mode === 'raw' ? (prim(it.e.t) ? it.e.c : box(it.e)) : box(it.e); });
    }
    function abstractMethod(inf) { var found = null; (function walk(c) { if (!c || found) return; Object.keys(c.methods).forEach(function (k) { c.methods[k].forEach(function (m) { if (!found && m.abstract && !m.static) found = m; }); }); ifs(c).forEach(walk); })(inf); return found; }
    function lamInfo(h) {
      if (!h) return { p: null, r: undefined };
      if (h.jdk) return { p: h.lp || null, r: undefined };
      var f = fiSig(h); if (f) return { p: f.p, r: f.r };
      var inf = C[h.n]; if (inf && inf.k === 'interface') { var am = abstractMethod(inf); if (am) return { p: am.params.map(function (p) { return p.type || DYN; }), r: am.ret || DYN }; }
      return { p: null, r: undefined };
    }
    function dynJs(name, arity) { var by = BYNAME[name]; if (by) for (var i = 0; i < by.length; i++) if (by[i].params.length === arity) return by[i].js; return name; }
    function pushScope() { cx.scopes.push(Object.create(null)); } function popScope() { cx.scopes.pop(); }
    // ───── biểu thức ─────
    function ex(n, hint) {
      var dis = discard; discard = false;
      switch (n.k) {
        case 'lit': return lit(n);
        case 'paren': { var pe = ex(n.e, hint); return { c: '(' + pe.c + ')', t: pe.t, ref: pe.ref, cls: pe.cls, name: pe.name, prov: pe.prov, cst: pe.cst }; }
        case 'name': return nameE(n);
        case 'this': if (cx.static) err('"this" không dùng được trong ngữ cảnh static', n); return { c: 'this', t: T(cx.cls.name || 'Object') };
        case 'outerThis': { var on = n.o.n, cls = cx.cls, th = cx.static ? null : 'this', c2 = cx; for (var g = 0; cls && g < 30; g++) { if (cls.name === on) return { c: th, t: T(on) }; if (cls.local) { var pc = c2.parent; if (!pc) break; th = pc.static ? null : aliasOf(pc); c2 = pc; cls = pc.cls; } else if (cls.outer) { th = cls.inner && th ? th + '.$o' : null; cls = cls.outer; } else break; } err('không tìm thấy ' + on + '.this', n); }
        case 'field': return fieldE(n);
        case 'idx': { var a = ex(n.o), i = coerce(ex(n.i), INT), et = a.t && a.t.d > 0 ? compT(a.t) : DYN; if (simple(a.c)) return { c: a.c + '[$.ix(' + a.c + ', ' + i + ')]', t: et }; var tm = newTmp(); return { c: '(' + tm + ' = ' + a.c + ')[$.ix(' + tm + ', ' + i + ')]', t: et }; }
        case 'call': { var ce = callE(n, hint); if (n.n === 'intern' && !n.args.length && ce && ce.t && isStr(ce.t)) ce.prov = 'L'; return ce; }
        case 'new': return newE(n, hint);
        case 'newarr': return newArr(n);
        case 'arrlit': return arrLit(n, hint);
        case 'un': return unE(n);
        case 'pre': case 'post': return incE(n, dis);
        case 'bin': return binE(n);
        case 'assign': return assignE(n);
        case 'cond': return condE(n, hint);
        case 'cast': return castE(n);
        case 'inst': return instE(n);
        case 'lambda': return lambdaE(n, hint);
        case 'mref': return mrefE(n, hint);
        case 'switchExpr': return switchExprE(n, hint);
        case 'classlit': {
          if (n.ty && n.ty.d > 0) return { c: '$.arrCls(' + JSON.stringify(arrTag(rt(n.ty, cx.tps) || n.ty)) + ')', t: T('Class') };
          var cln = n.ty && n.ty.k === 'name' ? n.ty.n : (n.ty && n.ty.n) || null, cinf = cln && C[cln];
          if (cinf) return { c: '$.classOf(' + clsCode(cinf) + ')', t: T('Class') };
          if (cln) return { c: '$.clsLit(' + JSON.stringify(cln) + ', ' + JSON.stringify(/^(String|Object|Integer|Long|Double|Float|Short|Byte|Character|Boolean|Number|Math|System|Thread|Runnable|Comparable|Exception|RuntimeException|Error|Throwable)$/.test(cln) || /(Exception|Error)$/.test(cln) && !/^(IOException|FileNotFoundException|UncheckedIOException)$/.test(cln) ? 'java.lang.' + cln : /^(IOException|FileNotFoundException)$/.test(cln) ? 'java.io.' + cln : /^(List|ArrayList|LinkedList|Map|HashMap|TreeMap|LinkedHashMap|Set|HashSet|TreeSet|Queue|Deque|ArrayDeque|PriorityQueue|Stack|Vector|Scanner|Random|Arrays|Collections|Objects|Optional|Iterator|Comparator)$/.test(cln) ? 'java.util.' + cln : cln) + ')', t: T('Class') };
          return { c: '$.O', t: T('Class') };
        }
        case 'super': return { c: 'super', t: T(cx.cls.ext ? cx.cls.ext.n : 'Object') };
      }
      err('biểu thức chưa hỗ trợ: ' + n.k, n);
    }
    function lit(n) {
      switch (n.ty) {
        case 'int': return { c: dnum(Number(n.v)), t: INT, cst: true };
        case 'long': return { c: n.v < 0n ? '(' + n.v + 'n)' : n.v + 'n', t: LONG };
        case 'double': return { c: dnum(n.v), t: DBL };
        case 'float': return { c: '$M.fround(' + dnum(n.v) + ')', t: FLT };
        case 'char': return { c: String(n.v), t: CHR };
        case 'String': return { c: JSON.stringify(n.v), t: STR, prov: 'L', cst: true };
        case 'boolean': return { c: String(n.v), t: BOOL };
      }
      return { c: 'null', t: NUL };
    }
    function nameE(n) {
      var v = lookupLocal(n.n); if (v) return { c: v.js, t: v.t, prov: v.prov, cst: v.cv };
      var r = resolveField(n.n); if (r) { if (r.err) err(r.err, n); checkAccess(r.f, 'field', n); return { c: r.code, t: r.f.type || DYN, field: r.f }; }
      if (C[n.n]) return { ref: 'user', cls: C[n.n], c: C[n.n].js, t: T(n.n) };
      if (n.n === 'java' || n.n === 'javax') return { ref: 'pkg', c: '' };
      if (JDK[n.n] || RT_EX[n.n] || STATIC_ONLY[n.n] || (rt0()[n.n] !== undefined)) return { ref: 'jdk', name: n.n, c: '$.' + n.n, t: T(n.n) };
      err('không tìm thấy biến "' + n.n + '"', n);
    }
    var CONSTT = { Integer: INT, Long: LONG, Short: SHORT, Byte: BYTE, Double: DBL, Float: FLT, Character: CHR, Boolean: BOOL, Math: DBL };
    function fieldE(n) {
      var o = ex(n.o);
      if (o.ref === 'pkg') { if (C[n.n]) return { ref: 'user', cls: C[n.n], c: C[n.n].js, t: T(n.n) }; if (JDK[n.n] || RT_EX[n.n]) return { ref: 'jdk', name: n.n, c: '$.' + n.n, t: T(n.n) }; return { ref: 'pkg', c: '' }; }
      if (o.ref === 'user') {
        var f = findField(o.cls, n.n); if (f && f.static) { checkAccess(f, 'field', n); return { c: staticRef(f) + '.' + f.js, t: f.type || DYN, field: f }; }
        if (C[n.n]) return { ref: 'user', cls: C[n.n], c: C[n.n].js, t: T(n.n) };
        if (n.n === 'length') err('không tìm thấy trường static "length"', n); err('không tìm thấy trường static "' + n.n + '" trong ' + o.cls.name, n);
      }
      if (o.ref === 'jdk') {
        if (o.name === 'System') { if (n.n === 'out' || n.n === 'err') return { c: '$.' + n.n, t: T('PrintStream') }; if (n.n === 'in') return { c: '$.in', t: T('InputStream') }; }
        if (CONSTT[o.name] && /^[A-Z_]+$/.test(n.n)) { var ct = CONSTT[o.name]; if (o.name === 'Character') ct = n.n === 'MAX_VALUE' || n.n === 'MIN_VALUE' ? CHR : INT; if (o.name === 'Boolean') ct = BOOL; return { c: '$.' + o.name + '.' + n.n, t: ct }; }
        if (JDK[n.n] || RT_EX[n.n]) return { ref: 'jdk', name: n.n, c: '$.' + n.n, t: T(n.n) };
        if (o.name === 'Map' && n.n === 'Entry') return { ref: 'jdk', name: 'Entry', c: '$.Entry', t: T('Entry') };
        return { c: '$.' + o.name + '.' + n.n, t: DYN };
      }
      var t = o.t || DYN;
      if (t.d > 0 && n.n === 'length') return { c: o.c + '.length', t: INT };
      var inf = !t.dyn && C[t.n];
      if (inf) { var f2 = findField(inf, n.n); if (f2) checkAccess(f2, 'field', n); if (f2) return { c: (f2.static ? staticRef(f2) + '.' : o.c + '.') + f2.js, t: f2.type || DYN, field: f2 }; err('không tìm thấy trường "' + n.n + '" trong ' + t.n, n); }
      if (t.dyn || t.n === 'Object') return { c: o.c + '._' + n.n, t: DYN };
      err('không tìm thấy trường "' + n.n + '" trong ' + typeName(t), n);
    }
    // lvalue
    function lvalue(n) {
      if (n.k === 'paren') return lvalue(n.e);
      if (n.k === 'name') {
        var v = lookupLocal(n.n); if (v) return { get: v.js, set: function (x) { return '(' + v.js + ' = ' + x + ')'; }, t: v.t };
        var r = resolveField(n.n); if (r) { if (r.err) err(r.err, n); checkAccess(r.f, 'field', n); return { get: r.code, set: function (x) { return '(' + r.code + ' = ' + x + ')'; }, t: r.f.type || DYN }; }
        err('không tìm thấy biến "' + n.n + '"', n);
      }
      if (n.k === 'field') {
        var e = fieldE(n); if (e.ref) err('không thể gán cho ' + n.n, n);
        var m = /^(.*)\.([\w$]+)$/.exec(e.c); if (!m || simple(m[1]) || /^\$th|^this/.test(m[1])) return { get: e.c, set: function (x) { return '(' + e.c + ' = ' + x + ')'; }, t: e.t };
        var tm = newTmp(); return { pre: tm + ' = ' + m[1], get: tm + '.' + m[2], set: function (x) { return '(' + tm + '.' + m[2] + ' = ' + x + ')'; }, t: e.t };
      }
      if (n.k === 'idx') {
        var a = ex(n.o), i = coerce(ex(n.i), INT), et = a.t && a.t.d > 0 ? compT(a.t) : DYN;
        if (simple(a.c) && simple(i)) { var g = a.c + '[$.ix(' + a.c + ', ' + i + ')]'; return { get: g, set: function (x) { return '(' + g + ' = ' + x + ')'; }, t: et }; }
        var ta = newTmp(), ti = newTmp(); return { pre: ta + ' = ' + a.c + ', ' + ti + ' = $.ix(' + ta + ', ' + i + ')', get: ta + '[' + ti + ']', set: function (x) { return '(' + ta + '[' + ti + '] = ' + x + ')'; }, t: et };
      }
      err('vế trái phép gán không hợp lệ', n);
    }
    function withPre(lv, code) { return lv.pre ? '(' + lv.pre + ', ' + code + ')' : code; }
    function castPrim(e, to) {
      var u = unboxE(e), f = u.t, c = u.c, b = to.n;
      if (!f || f.dyn || !prim(f)) { if (b === 'long') return '$B($.ub(' + c + '))'; return '$.ub(' + c + ')'; }
      var a = f.n; if (a === b) return c; if (a === 'boolean' || b === 'boolean') return c;
      var i32 = a === 'long' ? '$.l2i(' + c + ')' : (a === 'double' || a === 'float') ? '$.d2i(' + c + ')' : c;
      switch (b) {
        case 'int': return i32;
        case 'long': return a === 'double' || a === 'float' ? '$.d2l(' + c + ')' : '$B(' + c + ')';
        case 'double': return a === 'long' ? '$N(' + c + ')' : c;
        case 'float': return a === 'long' ? '$M.fround($N(' + c + '))' : '$M.fround(' + c + ')';
        case 'char': return '(' + i32 + ' & 65535)';
        case 'short': return '(' + i32 + ' << 16 >> 16)';
        case 'byte': return '(' + i32 + ' << 24 >> 24)';
      }
      return c;
    }
    function incCode(g, t, d) {
      var u = unbox(t || DYN), op = d > 0 ? '+ 1' : '- 1';
      switch (u.n) {
        case 'int': return '(' + g + ' ' + op + ' | 0)'; case 'long': return '$.l(' + g + ' ' + (d > 0 ? '+ 1n' : '- 1n') + ')';
        case 'double': return '(' + g + ' ' + op + ')'; case 'float': return '$M.fround(' + g + ' ' + op + ')';
        case 'char': return '(' + g + ' ' + op + ' & 65535)'; case 'short': return '(' + g + ' ' + op + ' << 16 >> 16)'; case 'byte': return '(' + g + ' ' + op + ' << 24 >> 24)';
      }
      return '$.dyn(\'' + (d > 0 ? '+' : '-') + '\', ' + g + ', 1)';
    }
    function incE(n, dis) {
      var lv = lvalue(n.e); if (n.e.k === 'name' && boxed(lv.t)) { var iv = lookupLocal(n.e.n); if (iv) iv.prov = 'B' + (++uid); }
      var d = n.op === '++' ? 1 : -1, boxedD = boxed(lv.t) && (lv.t.n === 'Double' || lv.t.n === 'Float' || lv.t.n === 'Character');
      var cur = boxedD ? '(' + lv.get + ').v' : lv.get; var nv = incCode(cur, lv.t, d); if (boxedD) nv = box({ c: nv, t: T(BOXES[lv.t.n]) });
      if (n.k === 'pre' || dis) return { c: withPre(lv, lv.set(nv)), t: unbox(lv.t) };
      var tm = newTmp(); return { c: '(' + (lv.pre ? lv.pre + ', ' : '') + tm + ' = ' + lv.get + ', ' + lv.set(incCode(boxedD ? '(' + tm + ').v' : tm, lv.t, d).replace(/^/, boxedD ? '' : '')) + ', ' + tm + ')', t: lv.t };
    }
    function unE(n) {
      var e = ex(n.e), t = numT(e.t), u = unboxE(e);
      switch (n.op) {
        case '!': return { c: '(!' + u.c + ')', t: BOOL };
        case '-': if (!t) return { c: '$.dyn(\'-\', 0, ' + box(e) + ')', t: DYN }; if (t.n === 'long') return { c: '$.l(-' + u.c + ')', t: LONG }; if (t.n === 'double' || t.n === 'float') return { c: '(-' + u.c + ')', t: t }; return { c: '(-' + u.c + ' | 0)', t: INT };
        case '+': return { c: u.c, t: t ? promote(t, INT) : DYN };
        case '~': return { c: '(~' + u.c + ')', t: t && t.n === 'long' ? LONG : INT };
      }
    }
    function binE(n) {
      var op = n.op;
      if (op === '&&' || op === '||') { var l = unboxE(ex(n.l)), r = unboxE(ex(n.r)); return { c: '(' + l.c + ' ' + op + ' ' + r.c + ')', t: BOOL }; }
      return binop(op, ex(n.l), ex(n.r), n);
    }
    function binop(op, l, r, n) {
      var lt = l.t || DYN, rt_ = r.t || DYN;
      if (op === '+' && (isStr(lt) || isStr(rt_))) { var cc = !!(l.cst && r.cst); return { c: '(' + strOf(l) + ' + ' + strOf(r) + ')', t: STR, prov: cc ? 'L' : 'F' + (++uid), cst: cc }; }
      if (op === '==' || op === '!=') {
        var js = op === '==' ? '===' : '!==', a = unboxE(l), b = unboxE(r);
        if (l.t === NUL || r.t === NUL || lt.n === 'null' || rt_.n === 'null') { var other = (lt.n === 'null' ? r : l); return { c: '(' + other.c + (op === '==' ? ' == ' : ' != ') + 'null)', t: BOOL }; }
        if (prim(a.t) && prim(b.t) && (prim(lt) || prim(rt_) || (boxed(lt) && boxed(rt_) && false))) {
          if (a.t.n === 'boolean') return { c: '(' + a.c + ' ' + js + ' ' + b.c + ')', t: BOOL };
          var pt = promote(a.t, b.t); return { c: '(' + widen(a.c, a.t, pt) + ' ' + js + ' ' + widen(b.c, b.t, pt) + ')', t: BOOL };
        }
        if ((prim(lt) && (rt_.dyn || rt_.n === 'Object')) || (prim(rt_) && (lt.dyn || lt.n === 'Object'))) return { c: '($.ub(' + box(l) + ') ' + js + ' $.ub(' + box(r) + '))', t: BOOL };
        /* So sánh tham chiếu String: chuỗi JS là giá trị nguyên thủy nên theo dõi "nguồn gốc" của biến cục bộ.
           'L' = chuỗi intern (literal/hằng/intern()); 'F<n>' = đối tượng mới (new String, nối chuỗi lúc chạy). */
        if (isStr(lt) && isStr(rt_) && l.prov && r.prov && !(l.prov === 'L' && r.prov === 'L')) {
          var sameS = l.prov === r.prov; return { c: '(' + l.c + ', ' + r.c + ', ' + (op === '==' ? sameS : !sameS) + ')', t: BOOL };
        }
        /* Integer/Long/Short/Byte/Character: == so sánh tham chiếu, chỉ cùng đối tượng khi nằm trong cache -128..127 hoặc là cùng một biến/bản sao. */
        if (boxed(lt) && boxed(rt_) && lt.n === rt_.n && /^(Integer|Long|Short|Byte|Character)$/.test(lt.n)) {
          var bc = '$.bxeq(' + l.c + ', ' + r.c + ', ' + !!(l.prov && l.prov === r.prov) + ')'; return { c: op === '==' ? bc : '(!' + bc + ')', t: BOOL };
        }
        return { c: '(' + l.c + ' ' + js + ' ' + r.c + ')', t: BOOL };
      }
      var a2 = unboxE(l), b2 = unboxE(r);
      if (prim(a2.t) && prim(b2.t) && a2.t.n === 'boolean' && b2.t.n === 'boolean') {
        if (op === '&') return { c: '!!(' + a2.c + ' & ' + b2.c + ')', t: BOOL }; if (op === '|') return { c: '!!(' + a2.c + ' | ' + b2.c + ')', t: BOOL }; if (op === '^') return { c: '(' + a2.c + ' !== ' + b2.c + ')', t: BOOL };
      }
      if (!prim(a2.t) || !prim(b2.t)) {
        if (op === '+') return { c: '$.add(' + box(l) + ', ' + box(r) + ')', t: DYN };
        if ('-*/%'.indexOf(op) >= 0) return { c: '$.dyn(\'' + op + '\', ' + box(l) + ', ' + box(r) + ')', t: DYN };
        if (op === '<' || op === '>' || op === '<=' || op === '>=') return { c: '($.ub(' + box(l) + ') ' + op + ' $.ub(' + box(r) + '))', t: BOOL };
        err('toán tử "' + op + '" không áp dụng cho ' + typeName(lt) + ' và ' + typeName(rt_), n);
      }
      if (op === '<' || op === '>' || op === '<=' || op === '>=') return { c: '(' + a2.c + ' ' + op + ' ' + b2.c + ')', t: BOOL };
      if (op === '<<' || op === '>>' || op === '>>>') {
        var sh = b2.t.n === 'long' ? '$N(' + b2.c + ')' : b2.c;
        if (a2.t.n === 'long') return { c: '$.' + (op === '<<' ? 'lshl' : op === '>>' ? 'lsar' : 'lshr') + '(' + a2.c + ', ' + b2.c + ')', t: LONG };
        return { c: op === '>>>' ? '((' + a2.c + ' >>> ' + sh + ') | 0)' : '(' + a2.c + ' ' + op + ' ' + sh + ')', t: INT };
      }
      var pt2 = promote(a2.t, b2.t), x = widen(a2.c, a2.t, pt2), y = widen(b2.c, b2.t, pt2), pn = pt2.n;
      if (op === '&' || op === '|' || op === '^') return { c: '(' + x + ' ' + op + ' ' + y + ')', t: pt2 };
      switch (pn) {
        case 'int': return { c: op === '*' ? '$M.imul(' + x + ', ' + y + ')' : op === '/' ? '$.idiv(' + x + ', ' + y + ')' : op === '%' ? '$.imod(' + x + ', ' + y + ')' : '((' + x + ' ' + op + ' ' + y + ') | 0)', t: INT };
        case 'long': return { c: op === '/' ? '$.ldiv(' + x + ', ' + y + ')' : op === '%' ? '$.lmod(' + x + ', ' + y + ')' : '$.l(' + x + ' ' + op + ' ' + y + ')', t: LONG };
        case 'float': return { c: '$M.fround(' + x + ' ' + op + ' ' + y + ')', t: FLT };
      }
      return { c: '(' + x + ' ' + op + ' ' + y + ')', t: DBL };
    }
    function assignE(n) {
      var lv = lvalue(n.l), lt = lv.t;
      var lvv = n.l.k === 'name' ? lookupLocal(n.l.n) : null, trk = lvv && (isStr(lt) || boxed(lt));
      if (n.op === '=') { var r = ex(n.r, lt); checkAssign(r.t, lt, n.r || n); if (trk) { lvv.prov = r.prov || (boxed(lt) ? 'B' + (++uid) : null); lvv.cv = false; } return { c: withPre(lv, lv.set(coerce(r, lt))), t: lt || DYN }; }
      var bop = n.op.slice(0, -1), rr = ex(n.r), cur = { c: lv.get, t: lt }, res = binop(bop, cur, rr, n), v;
      if (trk) { lvv.prov = (isStr(lt) ? 'F' : 'B') + (++uid); lvv.cv = false; }
      if (isStr(lt)) v = res.c; else if (prim(unbox(lt)) && prim(unbox(res.t))) { v = castPrim(res, unbox(lt)); if (boxed(lt)) v = box({ c: v, t: unbox(lt) }); } else v = box(res);
      return { c: withPre(lv, lv.set(v)), t: lt || DYN };
    }
    function condE(n, hint) {
      var c = unboxE(ex(n.c)), a = ex(n.a, hint), b = ex(n.b, hint), ta = a.t || DYN, tb = b.t || DYN, t, ca, cb;
      var na = numT(ta), nb = numT(tb);
      if (na && nb && ta.n !== 'null' && tb.n !== 'null' && (prim(ta) || prim(tb)) && !(na.n === 'boolean')) { t = na.n === nb.n ? na : promote(na, nb); ca = coerce(a, t); cb = coerce(b, t); }
      else if (na && na.n === 'boolean' && nb && nb.n === 'boolean') { t = BOOL; ca = unboxE(a).c; cb = unboxE(b).c; }
      else { t = isStr(ta) && (isStr(tb) || tb.n === 'null') ? STR : ta.n === 'null' ? (prim(tb) ? T(Ty.BOXOF[tb.n]) : tb) : tb.n === 'null' ? (prim(ta) ? T(Ty.BOXOF[ta.n]) : ta) : (ta.n === tb.n && ta.d === tb.d ? ta : DYN); ca = box(a); cb = box(b); }
      return { c: '(' + c.c + ' ? ' + ca + ' : ' + cb + ')', t: t };
    }
    // Ép kiểu từ Object/generic sang kiểu bọc/String: ném ClassCastException như Java nếu sai kiểu.
    function castChk(e, ty) {
      if (ty.d !== 0 || !/^(Integer|Long|Boolean|Character|String)$/.test(ty.n) || !e.t || prim(e.t)) return null;
      if (e.t.d === 0 && !e.t.dyn && !/^(Object|Number|Comparable|CharSequence)$/.test(e.t.n)) return null;
      return '$.cast(' + box(e) + ', ' + JSON.stringify(ty.n) + ', "java.lang.' + ty.n + '")';
    }
    function castE(n) {
      var ty = rt(n.ty, cx.tps), e = ex(n.e, ty);
      if (!ty) return e; if (ty.d === 0 && prim(ty)) return { c: castPrim(e, ty), t: ty };
      if (boxed(ty)) { if (prim(e.t)) return { c: coerce(e, ty), t: ty }; var ck0 = castChk(e, ty); return { c: ck0 || e.c, t: ty }; }
      if (ty.dyn) return { c: box(e), t: ty };
      var inf = C[ty.n]; if (inf && ty.d === 0) return { c: '$.cast(' + box(e) + ', ' + inf.js + ', ' + JSON.stringify(inf.name) + ')', t: ty };
      if (ty.d === 0 && (ty.n === 'String' || ty.n === 'Integer')) return { c: castChk(e, ty) || box(e), t: ty };
      return { c: box(e), t: ty };
    }
    function classRef(ty, n) {
      if (ty.d > 0) return null; var inf = C[ty.n]; if (inf) return inf.js;
      if (['String', 'Integer', 'Long', 'Double', 'Float', 'Character', 'Boolean', 'Number', 'Object', 'CharSequence', 'Comparable', 'Short', 'Byte'].indexOf(ty.n) >= 0) return JSON.stringify(ty.n);
      if (rt0()[ty.n] !== undefined) return '$.' + ty.n; err('instanceof/ép kiểu với kiểu "' + ty.n + '" chưa hỗ trợ', n);
    }
    function recCond(v, rp, n) {
      var inf = C[rp.ty.n]; if (!inf || !inf.d || !inf.d.comps) err('record pattern cần một record: ' + rp.ty.n, n);
      if (rp.subs.length !== inf.d.comps.length) err('record pattern ' + rp.ty.n + ' cần ' + inf.d.comps.length + ' thành phần', n);
      var parts = ['$.inst(' + v + ', ' + inf.js + ')'];
      rp.subs.forEach(function (sp, i) {
        var comp = inf.d.comps[i], ct = rt(comp.type, inf.tps) || DYN, acc = v + '._' + comp.name;
        if (sp.rp) { var t2 = '$rp' + (++uid); cx.temps[t2] = 1; parts.push('((' + t2 + ' = ' + acc + '), ' + recCond(t2, sp.rp, n) + ')'); return; }
        var isVar = sp.ty.n === 'var', pt = isVar ? ct : (rt(sp.ty, cx.tps) || DYN);
        if (!isVar && !pt.dyn && !(pt.d === 0 && prim(pt)) && !(pt.n === ct.n && pt.d === ct.d)) parts.push('$.inst(' + acc + ', ' + classRef(pt, n) + ')');
        var js = jsId(sp.bind) + '$b' + (++uid); cx.scopes[cx.scopes.length - 1][sp.bind] = { t: pt, js: js }; cx.temps[js] = 1;
        parts.push('((' + js + ' = ' + acc + '), true)');
      });
      return '(' + parts.join(' && ') + ')';
    }
    function instE(n) {
      if (n.rp) { var e0 = ex(n.e), tmp = '$rp' + (++uid); cx.temps[tmp] = 1; return { c: '((' + tmp + ' = ' + box(e0) + '), ' + recCond(tmp, n.rp, n) + ')', t: BOOL }; }
      var e = ex(n.e), ty = rt(n.ty, cx.tps) || DYN;
      var test = ty.d > 0 ? 'Array.isArray(' + box(e) + ')' : '$.inst(' + box(e) + ', ' + classRef(ty, n) + ')';
      if (!n.bind) return { c: test, t: BOOL };
      var js = jsId(n.bind) + '$b' + (++uid); cx.scopes[cx.scopes.length - 1][n.bind] = { t: ty, js: js }; cx.temps[js] = 1;
      return { c: '(' + test + ' && ((' + js + ' = ' + box(e) + '), true))', t: BOOL };
    }
    function arrTag(t) { return t.n + new Array(t.d + 1).join('[]'); }
    function newArr(n) {
      var ty = rt(n.ty, cx.tps), total = n.dims.length + n.extra, at = T(ty.n, ty.a, total);
      if (n.init) return arrLit(n.init, at);
      var dims = n.dims.map(function (d) { return coerce(ex(d), INT); });
      var leafDef = n.extra ? 'null' : defVal(T(ty.n, null, 0));
      var tag = JSON.stringify(arrTag(at));
      if (dims.length === 1) return { c: '$.na(' + dims[0] + ', ' + leafDef + ', ' + tag + ')', t: at };
      return { c: '$.nd([' + dims.join(', ') + '], ' + leafDef + ', 0, ' + tag + ')', t: at };
    }
    function arrLit(n, hint) {
      var at = hint && hint.d > 0 ? hint : T('Object', null, 1), ct = compT(at);
      return { c: '$.ta([' + n.elems.map(function (e) { return coerce(e.k === 'arrlit' ? arrLit(e, ct) : ex(e, ct), ct); }).join(', ') + '], ' + JSON.stringify(arrTag(at)) + ')', t: at };
    }
