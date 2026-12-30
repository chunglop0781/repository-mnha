    // ───── new / lớp ẩn danh / lambda / method ref ─────
    function pickCtor(inf, ats, n) {
      if (!inf.ctors.length) { if (ats.length) err('lớp ' + inf.name + ' không có constructor nhận ' + ats.length + ' tham số', n); return { idx: 0, params: [], none: true }; }
      var m = pickVisible(inf.ctors, ats); if (m) checkAccess(m, 'ctor', n); if (!m) err('không có constructor ' + inf.name + '(' + ats.map(function (t) { return typeName(t || DYN); }).join(', ') + ')', n); return m;
    }
    function outerRefFor(inf, n) {
      var cls = cx.cls, th = cx.static ? null : 'this', c2 = cx;
      for (var g = 0; cls && g < 30; g++) {
        if (th && (cls === inf.outer || isSub(cls.name, inf.outer.name))) return th;
        if (cls.local) { var pc = c2.parent; if (!pc) break; th = pc.static ? null : aliasOf(pc); c2 = pc; cls = pc.cls; } else if (cls.outer) { th = cls.inner && th ? th + '.$o' : null; cls = cls.outer; } else break;
      }
      err('lớp trong ' + inf.name + ' cần đối tượng của ' + inf.outer.name + ' bao ngoài (hãy tạo từ ngữ cảnh không-static)', n);
    }
    function newE(n, hint) {
      var ty = rt(n.ty, cx.tps) || DYN, name = ty.n;
      if (n.body) return anonE(n, ty, hint);
      var inf = C[name];
      if (inf) {
        if (inf.k === 'interface' || (inf.d.mods && inf.d.mods.abstract)) err('không thể khởi tạo ' + (inf.k === 'interface' ? 'interface ' : 'lớp trừu tượng ') + name, n);
        var items = prepArgs(n.args), ct = pickCtor(inf, items.map(function (i) { return i.t; }), n), args = finishArgs(items, ct);
        var outer = inf.inner ? (n.outer ? ex(n.outer).c : outerRefFor(inf, n)) : '';
        return { c: 'new ' + inf.js + '(' + outer + ').$c' + ct.idx + '(' + args + ')', t: T(name, ty.a || (hint && hint.a) || null) };
      }
      var jn = jdkNew(ty, n, hint); if (name === 'String') jn.prov = 'F' + (++uid); return jn;
    }
    function jdkNew(ty, n, hint) {
      var name = ty.n, items = prepArgs(n.args), el = ty.a && ty.a.length ? ty.a : (hint && hint.a) || null, rtT = T(name, el);
      function ev(i, h) { var it = items[i]; if (!it.e) it.e = ex(it.n, h); return it.e; }
      if (name === 'Object') return { c: 'new $.O()', t: T('Object') };
      if (name === 'String') { if (!items.length) return { c: '""', t: STR }; var s0 = ev(0); if (charsArg(s0) && items.length === 3) return { c: '$.valueOfChars(' + s0.c + ', ' + coerce(ev(1), INT) + ', ' + coerce(ev(2), INT) + ')', t: STR }; return { c: charsArg(s0) ? '$.cstr(' + s0.c + ')' : strOf(s0), t: STR }; }
      if (Ty.BOXES[name]) { var b0 = ev(0); return { c: coerce(b0, T(name)), t: T(name) }; }
      if (rt0()[name] === undefined) err('chưa hỗ trợ lớp "' + name + '" trong new', n);
      var E = el && el[0] ? el[0] : DYN, lp = name === 'Thread' ? [] : MAPS[name] || COLL[name] ? [E, E] : [DYN, DYN];
      var args = items.map(function (it, i) { return box(ev(i, { jdk: true, lp: lp })); });
      return { c: 'new $.' + name + '(' + args.join(', ') + ')', t: rtT };
    }
    var JDK_CLASSES = { Thread: 1, Object: 1, Random: 1, ArrayList: 1, LinkedList: 1, HashMap: 1, TreeMap: 1, LinkedHashMap: 1, HashSet: 1, TreeSet: 1, PriorityQueue: 1, ArrayDeque: 1, Stack: 1, Vector: 1 };
    function anonE(n, ty, hint) {
      var base = C[ty.n], decl = { k: 'class', name: '', mods: {}, members: n.body, ext: null, impl: [], tp: [] }, jdkClass = false;
      if (base) { if (base.k === 'interface') decl.impl = [n.ty]; else decl.ext = n.ty; }
      else if (RT_EX[ty.n] || JDK_CLASSES[ty.n]) { decl.ext = n.ty; jdkClass = true; } else decl.impl = [n.ty];
      var inf = reg(decl, cx.cls, true); inf.parentCx = cx; var items = prepArgs(n.args), code, ctorSup = -1;
      if (base && base.k !== 'interface') { var ct = pickCtor(base, items.map(function (i) { return i.t; }), n); ctorSup = ct.none ? 0 : ct.idx; inf.anonSup = ctorSup; var a = finishArgs(items, ct); code = 'new (' + classExpr(inf) + ')(' + (base.inner ? outerRefFor(base, n) : '') + ').$c0(' + a + ')'; }
      else if (jdkClass) code = 'new (' + classExpr(inf) + ')(' + jdkArgs(items, null, '', 'box').join(', ') + ').$c0()';
      else code = 'new (' + classExpr(inf) + ')().$c0()';
      return { c: code, t: T(ty.n, ty.a || (hint && hint.a) || null) };
    }
    function lambdaE(n, hint) {
      var li = lamInfo(hint), ps = n.params; pushScope();
      var names = ps.map(function (p, i) { var pt = p.type ? rt(p.type, cx.tps) : (li.p && li.p[i]) || DYN; return declare(p.name, pt || DYN).js; });
      var saveRet = cx.ret, body; cx.ret = li.r === undefined ? 'box' : li.r;
      if (n.body.k === 'block') body = block(n.body);
      else { var e = ex(n.body); body = li.r && li.r.n === 'void' ? '{ ' + e.c + '; }' : '{ return ' + (li.r === undefined || li.r.dyn ? box(e) : coerce(e, li.r)) + '; }'; }
      cx.ret = saveRet; popScope();
      return { c: lamWrap('((' + names.join(', ') + ') => ' + body + ')', hint), t: hint && !hint.jdk ? hint : DYN };
    }
    // Lambda gán cho interface của người dùng: gắn các method default (kể cả kế thừa) vào object lambda.
    function lamWrap(f, hint) { var inf = hint && !hint.dyn && !hint.jdk && hint.d === 0 && C[hint.n]; if (inf && inf.k === 'interface') return '$.LI(' + classExpr(inf) + ', ' + f + ')'; return '$.L(' + f + ')'; }
    function wrapRet(t, c) { if (!t) return c; if (t.d === 0 && t.n === 'double') return '$.D(' + c + ')'; if (t.d === 0 && t.n === 'float') return '$.D(' + c + ', true)'; if (t.d === 0 && t.n === 'char') return '$.C(' + c + ')'; return c; }
    function umName(ms, m) { var js = ms[0].js; for (var i = 1; i < ms.length; i++) if (ms[i].js !== js) return { dyn: true }; return { n: js }; }
    var INSTBOX = { intValue: '(x) => x', longValue: '(x) => $B(x)', shortValue: '(x) => x', byteValue: '(x) => x', booleanValue: '(x) => x' };
    function mrefE(n, hint) {
      var m = n.n, L = function (s) { return { c: lamWrap('(' + s + ')', hint), t: hint && !hint.jdk ? hint : DYN }; };
      if (n.o.k === 'tref') { var at = rt(n.o.ty, cx.tps); if (at.d > 0) return L('(x) => $.na(x, ' + defVal(T(at.n, null, at.d - 1)) + ', ' + JSON.stringify(arrTag(at)) + ')'); var f0 = ex({ k: 'new', ty: n.o.ty, args: [], body: null, line: n.line }); return L('() => ' + f0.c); }
      var o = ex(n.o);
      if (!o.ref) {
        var t = o.t || DYN, inf = !t.dyn && C[t.n], call;
        if (t.n === 'PrintStream' && (m === 'println' || m === 'print')) return L('(x) => ' + o.c + '.' + m + '($.str(x))');
        if (isStr(t)) call = '$.Str.' + m + '($o, ...a)';
        else if (inf && findMethods(inf, m).length) { var ms = findMethods(inf, m); if (!ms.some(accessible)) checkAccess(ms[0], 'method', n); var u = umName(ms, m); call = u.dyn ? '$o["' + m + '$" + a.length](...a)' : '$o.' + u.n + '(...a)'; call = wrapRet(ms[0].ret, call); }
        else call = '$o.' + m + '(...a)';
        return L('(($o) => $.L((...a) => ' + call + '))(' + o.c + ')'.replace(/^/, ''));
      }
      if (o.ref === 'user') {
        var ci = o.cls;
        if (m === 'new') { var cs = ci.ctors.length ? ci.ctors : [{ idx: 0, params: [] }]; var outer = ci.inner ? outerRefFor(ci, n) : ''; return L('(...a) => ' + cs.map(function (c) { return 'a.length === ' + c.params.length + ' ? new ' + ci.js + '(' + outer + ').$c' + c.idx + '(...a)'; }).join(' : ') + ' : null'); }
        var ms2 = findMethods(ci, m); if (!ms2.length) err('không tìm thấy phương thức ' + m + ' trong ' + ci.name, n);
         if (!ms2.some(accessible)) checkAccess(ms2[0], 'method', n);
        var st = ms2.filter(function (x) { return x.static; });
        if (st.length) { var us = umName(st, m); return L('(...a) => ' + wrapRet(st[0].ret, ci.js + '.' + (us.dyn ? '[\'' + m + '$\' + a.length]' : us.n) + '(...a)').replace(ci.js + '.[', ci.js + '[')); }
        var ui = umName(ms2, m); return L('(o, ...a) => ' + wrapRet(ms2[0].ret, ui.dyn ? 'o["' + m + '$" + (a.length)](...a)' : 'o.' + ui.n + '(...a)'));
      }
      var cls = o.name;
      if (cls === 'String') { if (m === 'valueOf') return L('(x) => $.str(x)'); if (m === 'format' || m === 'join') return L('(...a) => $.' + (m === 'join' ? 'join' : 'fmt') + '(...a)'); return L('(s, ...a) => ' + wrapRet(jret(STR, m, []), '$.Str.' + m + '(s, ...a)')); }
      if (/^(Integer|Long|Double|Float|Short|Byte|Boolean|Character)$/.test(cls)) {
        if (Object.prototype.hasOwnProperty.call(INSTBOX, m)) return L(INSTBOX[m]); if (m === 'doubleValue' || m === 'floatValue') return L('(x) => $.D($N($.ub(x)))'); if (m === 'compareTo') return L('(a, b) => $.cmp(a, b)'); if (m === 'equals') return L('(a, b) => $.eq(a, b)'); if (m === 'charValue') return L('(x) => x.v');
        var sr = Object.prototype.hasOwnProperty.call(SR[cls] || {}, m) ? SR[cls][m] : undefined; return L('(...a) => ' + wrapRet(sr, '$.' + cls + '.' + m + '(...a)'));
      }
      if (cls === 'Math') return L('(...a) => ' + (DBLF[m] ? '$.D($.Math.' + m + '(...a))' : '$.Math.' + m + '(...a)'));
      if (/^(Objects|Arrays|Collections|List|Set|Map|Optional|Stream|IntStream|Collectors|Comparator|Thread)$/.test(cls)) { var rc = rt0()[cls]; if (rc && typeof rc[m] !== 'function' && !/^(Objects|Arrays|Collections|Collectors)$/.test(cls)) return L('(o, ...a) => o.' + m + '(...a)'); return L('(...a) => $.' + cls + '.' + m + '(...a)'); }
      if (cls === 'Object') { if (m === 'toString') return L('(x) => $.str(x)'); if (m === 'equals') return L('(a, b) => $.eq(a, b)'); if (m === 'hashCode') return L('(x) => $.hash(x)'); }
      if (m === 'new') { if (rt0()[cls] === undefined) err('chưa hỗ trợ ' + cls + '::new', n); return L('(...a) => new $.' + cls + '(...a)'); }
      if (m === 'toString') return L('(x) => $.str(x)'); if (m === 'compareTo') return L('(a, b) => $.cmp(a, b)');
      return L('(o, ...a) => o.' + m + '(...a)');
    }
