    // ───── gọi hàm ─────
    function subst(t, recvT, owner) {
      if (!t || !t.dyn || !t.tv || !recvT || !recvT.a || !owner || !owner.tp) return t;
      var i = owner.tp.indexOf(t.tv); if (i < 0 || !recvT.a[i]) return t; var a = recvT.a[i]; return T(a.n, a.a, a.d + t.d);
    }
    function enumOf() { for (var c = cx.cls; c; c = c.outer) if (c.k === 'enum') return c; return null; }
    function userCall(cls, name, n, recv, staticOnly, recvT) {
      var cands = findMethods(cls, name), items = prepArgs(n.args), ats = items.map(function (i) { return i.t; });
      var m = pickVisible(cands, ats);
      if (m) checkAccess(m, 'method', n);
      if (!m) err('không tìm thấy phương thức ' + name + '(' + ats.map(function (t) { return typeName(t || DYN); }).join(', ') + ') trong ' + (cls.name || 'lớp ẩn danh'), n);
      var args = finishArgs(items, m), ret = subst(m.ret, recvT, m.owner), code;
      if (m.static) code = clsCode(m.owner) + '.' + m.js + '(' + args + ')';
      else { if (staticOnly) err('phương thức "' + name + '" không phải static', n); if (!recv) err('không thể gọi phương thức không-static "' + name + '" từ ngữ cảnh static', n); code = recv + '.' + m.js + '(' + args + ')'; }
      return { c: code, t: ret || VOID };
    }
    function callE(n, hint) {
      var name = n.n;
      if (n.o === null) {
        var ms = resolveMethodScope(name);
        if (!ms) {
          var en = (name === 'values' || name === 'valueOf') && enumOf(); if (en) return enumStatic(en, name, n);
          /* phương thức kế thừa từ JDK (Object/Enum/Throwable/Thread...) gọi không qualifier: getClass(), ordinal(), getMessage()... ≡ this.xxx() */
          if (!cx.static && cx.cls && (/^(getClass|hashCode|equals|toString|ordinal|name|compareTo|getDeclaringClass|getMessage|getLocalizedMessage|getCause|initCause|printStackTrace|getStackTrace|addSuppressed|getSuppressed|start|run|join|interrupt|isAlive|isInterrupted|getName|setName|setDaemon|getId|clone)$/.test(name) || (cx.cls.ext && !C[cx.cls.ext.n]))) {
            var thisO = { c: 'this', t: T(cx.cls.name || 'Object') }, inh = instCall(thisO, n, hint);
            var kn = { ordinal: INT, hashCode: INT, compareTo: INT, name: STR, toString: STR, getMessage: STR, getLocalizedMessage: STR, equals: BOOL }[name]; if (kn && (!inh.t || inh.t.dyn)) inh.t = kn;
            return inh;
          }
          err('không tìm thấy phương thức "' + name + '"', n);
        }
        return userCall(ms.cls, name, n, ms.th, false, null);
      }
      if (n.o.k === 'super' && n.o.iface) {
        var ic = C[n.o.iface.n]; if (!ic) err('không tìm thấy interface ' + n.o.iface.n, n);
        var rs = userCall(ic, name, n, ic.js + '.prototype', false, null), kp = rs.c.indexOf('(', ic.js.length + 11);
        rs.c = rs.c.slice(0, kp) + '.call(this' + (rs.c.charAt(kp + 1) === ')' ? '' : ', ') + rs.c.slice(kp + 1); return rs;
      }
      if (n.o.k === 'super') {
        var sc = sup(cx.cls), cands = sc ? findMethods(sc, name) : [];
        if (!cands.length) { var ifc = ifs(cx.cls).map(function (i) { return findMethods(i, name); }).filter(function (a) { return a.length; })[0]; if (ifc) cands = ifc; }
        if (cands.length) return userCall(sc && findMethods(sc, name).length ? sc : ifs(cx.cls)[0], name, n, 'super', false, null);
        var items0 = prepArgs(n.args); return { c: 'super.' + name + '(' + jdkArgs(items0, null, name, 'box').join(', ') + ')', t: jret(T(cx.cls.ext ? cx.cls.ext.n : 'Object'), name, items0.map(function (i) { return i.t; })) || DYN };
      }
      var o = ex(n.o);
      if (o.ref === 'user') {
        if (o.cls.k === 'enum' && (name === 'values' || name === 'valueOf') && !findMethods(o.cls, name).length) return enumStatic(o.cls, name, n);
        return userCall(o.cls, name, n, null, true, null);
      }
      if (o.ref === 'jdk') return staticJdk(o.name, name, n, hint);
      if (o.ref === 'pkg') err('không hỗ trợ gọi qua tên gói', n);
      return instCall(o, n, hint);
    }
    function enumStatic(en, name, n) {
      if (name === 'values') return { c: en.js + '.$values()', t: arrOf(T(en.name), 1) - 0 === 0 ? T(en.name, null, 1) : T(en.name, null, 1) };
      var a = ex(n.args[0]); return { c: en.js + '.$valueOf(' + a.c + ')', t: T(en.name) };
    }
    function instCall(o, n, hint) {
      var t = o.t || DYN, name = n.n;
      if (t.d > 0) {
        if (name === 'clone') return { c: '$.cl(' + o.c + ')', t: t };
        if (name === 'length') err('mảng dùng .length, không phải length()', n);
        var ia = prepArgs(n.args); if (name === 'equals') return { c: '(' + o.c + ' === ' + box(ia[0].e) + ')', t: BOOL };
        if (name === 'toString' && !ia.length) return { c: '$.str($.nn(' + o.c + '))', t: STR }; if (name === 'hashCode') return { c: '$.hash(' + o.c + ')', t: INT }; if (name === 'getClass') return { c: '$.gc(' + o.c + ', ' + JSON.stringify(arrTag(t)) + ')', t: T('Class') };
        err('mảng không có phương thức ' + name, n);
      }
      var inf = !t.dyn && C[t.n];
      if (inf) { if (findMethods(inf, name).length) return userCall(inf, name, n, o.c, false, t); }
      return jdkInst(o, n, hint);
    }
    var STRBOX = { equals: 1, contentEquals: 1 };
    function jdkInst(o, n, hint) {
      var t = o.t || DYN, name = n.n, items = prepArgs(n.args), ats = items.map(function (i) { return i.t; }), tn = t.n;
      function ev(i, h) { var it = items[i]; if (!it.e) it.e = ex(it.n, h); return it.e; }
      function all(mode) { return jdkArgs(items, t, name, mode); }
      if (tn === 'PrintStream') {
        if (name === 'println' || name === 'print') { if (!items.length) return { c: o.c + '.' + name + '()', t: VOID }; var e = ev(0); return { c: o.c + '.' + name + '(' + (e.t && e.t.d === 1 && e.t.n === 'char' ? '$.cstr(' + e.c + ')' : strOf(e)) + ')', t: VOID }; }
        if (name === 'printf' || name === 'format') { var k = ats[0] && ats[0].n === 'Locale' ? 1 : 0, rest = []; for (var i = k + 1; i < items.length; i++) rest.push(box(ev(i))); var f = ev(k); return { c: o.c + '.printf(' + f.c + ', ' + (rest.length === 1 && items[k + 1].t && items[k + 1].t.d > 0 && !prim(compT(items[k + 1].t)) ? rest[0] : '[' + rest.join(', ') + ']') + ')', t: VOID }; }
        return { c: o.c + '.' + name + '(' + all('raw').join(', ') + ')', t: VOID };
      }
      if (isStr(t)) return strInst(o, name, items, ats, ev);
      if (tn === 'StringBuilder' || tn === 'StringBuffer') {
        if (name === 'append' || name === 'insert') { var ix = name === 'insert' ? 1 : 0, ps = []; for (var j = 0; j < items.length; j++) { var ej = ev(j); ps.push(j === ix ? (ej.t && ej.t.d === 1 && ej.t.n === 'char' ? '$.cstr(' + ej.c + ')' : strOf(ej)) : ej.c); } if (name === 'append' && items.length === 3) { ps = [ev(0).c, ev(1).c, ev(2).c]; } return { c: o.c + '.' + name + '(' + ps.join(', ') + ')', t: t }; }
        var a2 = all('raw'); var jr = jret(t, name, ats); if (/^(reverse|deleteCharAt|delete|replace)$/.test(name)) jr = t; return { c: o.c + '.' + name + '(' + a2.join(', ') + ')', t: jr || DYN };
      }
      if (name === 'getClass' && !items.length) return { c: '$.gc(' + o.c + ')', t: T('Class') };
      var objLike = t.dyn || tn === 'Object' || tn === 'Number' || tn === 'Comparable' || tn === 'CharSequence' || (C[tn] && false);
      var primBox = boxed(t) && !(tn === 'Double' || tn === 'Float' || tn === 'Character');
      if (objLike || primBox || (C[tn] && /^(equals|hashCode|toString|compareTo)$/.test(name) && false)) {
        switch (name) {
          case 'equals': return { c: '$.eq(' + o.c + ', ' + box(ev(0)) + ')', t: BOOL };
          case 'hashCode': return { c: '$.hash(' + o.c + ')', t: INT };
          case 'toString': return { c: '$.str(' + o.c + ')', t: STR };
          case 'compareTo': return { c: '$.cmp(' + o.c + ', ' + box(ev(0)) + ')', t: INT };
          case 'intValue': return { c: '$.d2i($N($.ub(' + o.c + ')))', t: INT }; case 'longValue': return { c: '$B($.ub(' + o.c + '))', t: LONG };
          case 'doubleValue': case 'floatValue': return { c: '$N($.ub(' + o.c + '))', t: DBL };
          case 'booleanValue': return { c: o.c, t: BOOL }; case 'charValue': return { c: '$.ub(' + o.c + ')', t: CHR };
          case 'length': if (tn === 'CharSequence' || t.dyn) return { c: '$.str(' + o.c + ').length', t: INT }; break;
          case 'charAt': if (tn === 'CharSequence') return { c: '$.Str.charAt($.str(' + o.c + '), ' + ev(0).c + ')', t: CHR }; break;
        }
      }
      if (boxed(t)) { var bm = { intValue: INT, longValue: LONG, doubleValue: DBL, floatValue: DBL, booleanValue: BOOL, charValue: CHR, equals: BOOL, compareTo: INT, isNaN: BOOL, isInfinite: BOOL, hashCode: INT, toString: STR, shortValue: INT, byteValue: INT }[name]; if (bm) return { c: o.c + '.' + name + '(' + items.map(function (it, i) { return box(ev(i)); }).join(', ') + ')', t: bm }; }
      var recvName = name;
      if (t.dyn || tn === 'Object') recvName = dynJs(name, items.length);
      else if (C[tn]) recvName = dynJs(name, items.length) === name ? name : name; // lớp người dùng kế thừa lớp JDK
      if (name === 'remove' && /^(List|ArrayList|LinkedList|Vector|Stack)$/.test(tn) && items.length === 1 && ats[0] && prim(ats[0]) && Ty.isIntLike(ats[0])) recvName = 'removeAt';
      var args = all('box');
      var rr = jret(t, name, ats); if (name === 'next' && /Iterator/.test(tn)) rr = elemT(t, 0); if (name === 'hasNext') rr = BOOL;
      if (/^(Comparator)$/.test(tn) && !rr) rr = t;
      return { c: o.c + '.' + recvName + '(' + args.join(', ') + ')', t: rr || DYN };
    }
    function strInst(o, name, items, ats, ev) {
      var S = rt0().Str;
      if (!S || typeof S[name] !== 'function') { var a0 = items.map(function (it, i) { return box(ev(i)); }); return { c: o.c + '.' + name + '(' + a0.join(', ') + ')', t: jret(STR, name, ats) || DYN }; }
      var args = items.map(function (it, i) { var e = ev(i); return STRBOX[name] ? box(e) : (isStr(e.t) || prim(e.t) ? e.c : box(e)); });
      var rr = jret(STR, name, ats) || DYN; if (/^(toString|intern|strip|trim|toUpperCase|toLowerCase|toLowerCase|concat|repeat|substring|replace|replaceAll|replaceFirst|stripLeading|stripTrailing|formatted|indent)$/.test(name)) rr = STR;
      if (name === 'chars') rr = T('IntStream'); if (name === 'toCharArray') rr = T('char', null, 1); if (name === 'split') rr = T('String', null, 1);
      return { c: '$.Str.' + name + '(' + [o.c].concat(args).join(', ') + ')', t: rr };
    }
    // ───── static JDK ─────
    var DBLF = Object.create(null); 'sqrt cbrt floor ceil rint pow sin cos tan asin acos atan atan2 exp log log10 sinh cosh tanh hypot toRadians toDegrees random signum expm1 log1p ulp nextUp nextDown copySign scalb IEEEremainder fma'.split(' ').forEach(function (k) { DBLF[k] = 1; });
    function evAll(items, lp) { return items.map(function (it, i) { return it.e || (it.e = ex(it.n, lp ? { jdk: true, lp: lp } : undefined)); }); }
    function mathCall(name, items, n) {
      var es = evAll(items), u = es.map(unboxE), ts = u.map(function (x) { return x.t; });
      var pt = ts.reduce(function (a, b) { return promote(a, b); }, INT);
      if (name === 'getExponent') return { c: '$.Math.getExponent(' + widen(u[0].c, ts[0], DBL) + ')', t: INT };
      if (name === 'multiplyHigh') return { c: '$.Math.multiplyHigh(' + u.map(function (x) { return widen(x.c, x.t, LONG); }).join(', ') + ')', t: LONG };
      if (name === 'clamp') {
        var fp = ts.some(function (t) { return t.n === 'double' || t.n === 'float'; });
        if (fp) return { c: '$.Math.clamp(' + u.map(function (x) { return widen(x.c, x.t, DBL); }).join(', ') + ')', t: DBL };
        var smallBounds = ts.length >= 3 && ts[1].n !== 'long' && ts[2].n !== 'long';
        if (smallBounds) return { c: '$.Math.clamp(' + widen(u[0].c, ts[0], LONG) + ', ' + u[1].c + ', ' + u[2].c + ')', t: INT };
        return { c: '$.Math.clamp(' + u.map(function (x) { return widen(x.c, x.t, LONG); }).join(', ') + ')', t: LONG };
      }
      if (/^(abs|max|min|floorDiv|floorMod|ceilDiv|ceilMod|absExact|addExact|subtractExact|multiplyExact|negateExact|incrementExact|decrementExact)$/.test(name)) {
        var tt = ts.length === 1 ? promote(ts[0], INT) : pt;
        var mc = '$.Math.' + name + '(' + u.map(function (x) { return widen(x.c, x.t, tt); }).join(', ') + ')';
        if (name === 'abs' && tt.d === 0 && tt.n === 'int') mc = '(' + mc + ' | 0)';
        return { c: mc, t: tt };
      }
      if (name === 'round') { var f = ts[0].n === 'float'; return { c: '$.Math.' + (f ? 'roundF' : 'round') + '(' + widen(u[0].c, ts[0], DBL) + ')', t: f ? INT : LONG }; }
      if (name === 'toIntExact') return { c: '$.Math.toIntExact(' + widen(u[0].c, ts[0], LONG) + ')', t: INT };
      if (DBLF[name]) return { c: '$.Math.' + name + '(' + u.map(function (x) { return widen(x.c, x.t, DBL); }).join(', ') + ')', t: DBL };
      err('Math.' + name + ' chưa được hỗ trợ', n);
    }
    var SR = {
      Integer: { parseInt: INT, valueOf: T('Integer'), toString: STR, toBinaryString: STR, toHexString: STR, toOctalString: STR, compare: INT, signum: INT, bitCount: INT, sum: INT, max: INT, min: INT, abs: INT, reverse: INT, hashCode: INT, parseUnsignedInt: INT, highestOneBit: INT, numberOfTrailingZeros: INT, numberOfLeadingZeros: INT },
      Long: { parseLong: LONG, valueOf: T('Long'), toString: STR, compare: INT, signum: INT, bitCount: INT, sum: LONG, max: LONG, min: LONG, abs: LONG, hashCode: INT, toBinaryString: STR, toHexString: STR },
      Double: { parseDouble: DBL, valueOf: T('Double'), toString: STR, compare: INT, isNaN: BOOL, isInfinite: BOOL, isFinite: BOOL, sum: DBL, max: DBL, min: DBL, hashCode: INT },
      Float: { parseFloat: FLT, valueOf: T('Float'), toString: STR, compare: INT, isNaN: BOOL, sum: FLT, max: FLT, min: FLT },
      Short: { parseShort: SHORT, valueOf: T('Short'), toString: STR, compare: INT }, Byte: { parseByte: BYTE, valueOf: T('Byte'), toString: STR, compare: INT },
      Boolean: { parseBoolean: BOOL, valueOf: BOOL, toString: STR, logicalAnd: BOOL, logicalOr: BOOL, logicalXor: BOOL, compare: INT },
      Character: { isDigit: BOOL, isLetter: BOOL, isLetterOrDigit: BOOL, isUpperCase: BOOL, isLowerCase: BOOL, isWhitespace: BOOL, isAlphabetic: BOOL, isSpaceChar: BOOL, getNumericValue: INT, toString: STR, valueOf: T('Character'), compare: INT, hashCode: INT, digit: INT, forDigit: CHR }
    };
    function wrapCall(cls, name, items, n) {
      var es = evAll(items), u = es.map(unboxE), rt1 = (SR[cls] || {})[name];
      if (cls === 'Character' && (name === 'toUpperCase' || name === 'toLowerCase')) rt1 = u[0] && u[0].t.n === 'char' ? CHR : INT;
      var args = u.map(function (x) { return cls === 'Long' && prim(x.t) && x.t.n !== 'long' && x.t.n !== 'double' ? widen(x.c, x.t, LONG) : x.c; });
      if (cls === 'Double' && name === 'valueOf' && u[0] && !isStr(u[0].t)) args = [widen(u[0].c, u[0].t, DBL)];
      return { c: '$.' + cls + '.' + name + '(' + args.join(', ') + ')', t: rt1 || DYN };
    }
    function charsArg(e) { return e.t && e.t.d === 1 && e.t.n === 'char'; }
    function strStatic(name, items, n) {
      var es = evAll(items);
      if (name === 'valueOf' || name === 'copyValueOf') { var e = es[0]; if (charsArg(e) && es.length === 3) return { c: '$.valueOfChars(' + e.c + ', ' + coerce(es[1], INT) + ', ' + coerce(es[2], INT) + ')', t: STR }; if (charsArg(e)) return { c: '$.cstr(' + e.c + ')', t: STR }; return { c: strOf(e), t: STR }; }
      if (name === 'format') { var k = es[0].t && es[0].t.n === 'Locale' ? 1 : 0; return { c: '$.fmt(' + es[k].c + ', [' + es.slice(k + 1).map(box).join(', ') + '])', t: STR }; }
      if (name === 'join') { var rest = es.slice(1); var xs = rest.length === 1 && rest[0].t && (rest[0].t.d > 0 || (rest[0].t.n !== 'String')) ? rest[0].c : '[' + rest.map(function (e) { return strOf(e); }).join(', ') + ']'; return { c: '$.join(' + es[0].c + ', ' + xs + ')', t: STR }; }
      err('String.' + name + ' chưa được hỗ trợ', n);
    }
    function elemBoxed(t) { var c = t && t.d > 0 ? compT(t) : (t && t.a && t.a[0]) || DYN; return prim(c) ? T(Ty.BOXOF[c.n]) : c; }
    function listOf(es) { var ts = es.map(function (e) { return prim(e.t) ? T(Ty.BOXOF[e.t.n]) : e.t; }); var same0 = ts.length && ts.every(function (t) { return t && t.n === ts[0].n && t.d === ts[0].d && t.n !== 'null'; }); return same0 ? ts[0] : DYN; }
    function arraysCall(name, items, n) {
      var first = items[0] && (items[0].e || (items[0].e = ex(items[0].n))), at = first && first.t, ct = at && at.d > 0 ? elemBoxed(at) : DYN;
      var es = items.map(function (it, i) { return it.e || (it.e = ex(it.n, { jdk: true, lp: [ct, ct] })); });
      var raw = es.map(function (e) { return e.c; });
      switch (name) {
        case 'toString': { var el = at && at.d === 1 ? at.n : ''; return { c: '$.Arrays.' + (el === 'double' ? 'toStringD' : el === 'float' ? 'toStringF' : el === 'char' ? 'toStringC' : 'toString') + '(' + raw[0] + ')', t: STR }; }
        case 'deepToString': return { c: '$.Arrays.deepToString(' + raw[0] + ')', t: STR };
        case 'fill': { var ect = at && at.d > 0 ? compT(at) : DYN; raw[raw.length - 1] = coerce(es[es.length - 1], ect); return { c: '$.Arrays.fill(' + raw.join(', ') + ')', t: VOID }; }
        case 'asList': { if (es.length === 1 && es[0].t && es[0].t.d > 0 && !prim(compT(es[0].t))) return { c: '$.Arrays.asList(...' + raw[0] + ')', t: T('List', [compT(es[0].t)]) }; return { c: '$.Arrays.asList(' + es.map(box).join(', ') + ')', t: T('List', [listOf(es)]) }; }
        case 'copyOf': case 'copyOfRange': return { c: '$.Arrays.' + name + '(' + raw.join(', ') + ', ' + defVal(compT(at)) + ')', t: at };
        case 'equals': case 'deepEquals': return { c: '$.Arrays.' + name + '(' + raw.join(', ') + ')', t: BOOL };
        case 'hashCode': case 'binarySearch': return { c: '$.Arrays.' + name + '(' + raw.join(', ') + ')', t: INT };
        case 'stream': { var c0 = at && at.d === 1 ? at.n : ''; return { c: '$.Arrays.stream(' + raw.join(', ') + ')', t: c0 === 'int' ? T('IntStream') : c0 === 'double' ? T('DoubleStream') : c0 === 'long' ? T('LongStream') : T('Stream', [ct]) }; }
        case 'sort': case 'setAll': case 'parallelSort': return { c: '$.Arrays.' + (name === 'parallelSort' ? 'sort' : name) + '(' + raw.join(', ') + ')', t: VOID };
      }
      err('Arrays.' + name + ' chưa được hỗ trợ', n);
    }
    function staticJdk(cls, name, n, hint) {
      var items = prepArgs(n.args);
      switch (cls) {
        case 'Math': case 'StrictMath': return mathCall(name, items, n);
        case 'Integer': case 'Long': case 'Short': case 'Byte': case 'Double': case 'Float': case 'Boolean': case 'Character': return wrapCall(cls, name, items, n);
        case 'String': return strStatic(name, items, n);
        case 'Arrays': return arraysCall(name, items, n);
        case 'System': {
          var es = evAll(items), rtS = { currentTimeMillis: LONG, nanoTime: LONG, exit: VOID, arraycopy: VOID, lineSeparator: STR, getProperty: STR, identityHashCode: INT, getenv: STR, gc: VOID }[name];
          return { c: '$.System.' + name + '(' + es.map(function (e) { return prim(e.t) ? e.c : box(e); }).join(', ') + ')', t: rtS || DYN };
        }
        case 'Objects': {
          var eo = evAll(items), bx = eo.map(box);
          switch (name) {
            case 'equals': return { c: '$.eq(' + bx.join(', ') + ')', t: BOOL }; case 'hashCode': return { c: '$.hash(' + bx[0] + ')', t: INT };
            case 'isNull': case 'nonNull': return { c: '$.Objects.' + name + '(' + bx[0] + ')', t: BOOL };
            case 'toString': return { c: '$.Objects.toString(' + bx.join(', ') + ')', t: STR };
            case 'requireNonNull': case 'requireNonNullElse': return { c: '$.Objects.' + name + '(' + bx.join(', ') + ')', t: eo[0].t };
            case 'hash': return { c: '$.Objects.hash(' + bx.join(', ') + ')', t: INT };
          }
          return { c: '$.Objects.' + name + '(' + bx.join(', ') + ')', t: DYN };
        }
        case 'Collections': {
          var c0 = items[0] && (items[0].e || (items[0].e = ex(items[0].n))), E = c0 && c0.t ? elemBoxed(c0.t) : DYN;
          var ec = items.map(function (it) { return it.e || (it.e = ex(it.n, { jdk: true, lp: [E, E] })); }).map(box);
          var rtC = { sort: VOID, reverse: VOID, shuffle: VOID, swap: VOID, fill: VOID, rotate: VOID, frequency: INT, binarySearch: INT, addAll: BOOL, disjoint: BOOL, max: E, min: E, nCopies: T('List', [items[1] && items[1].e ? elemBoxed(T('List', [items[1].e.t])) : DYN]), emptyList: T('List', [DYN]), emptyMap: T('Map', [DYN, DYN]), emptySet: T('Set', [DYN]), reverseOrder: T('Comparator', [E]), naturalOrder: T('Comparator', [E]) }[name];
          return { c: '$.Collections.' + name + '(' + ec.join(', ') + ')', t: rtC || (c0 ? c0.t : DYN) };
        }
        case 'List': case 'Set': case 'Map': case 'Optional': case 'Stream': case 'IntStream': case 'LongStream': case 'DoubleStream': case 'Comparator': case 'Collectors': case 'Function': case 'ThreadLocalRandom': case 'Thread': case 'TimeUnit': case 'Entry': case 'UnaryOperator': default: {
          var R = rt0()[cls]; if (R === undefined) err('chưa hỗ trợ ' + cls + '.' + name, n);
          var ea = items.map(function (it) { return it.e || (it.e = ex(it.n, { jdk: true, lp: [DYN, DYN] })); }), bxs = ea.map(box), ty = DYN;
          if (cls === 'List' || cls === 'Set') { ty = T(cls, [(name === 'copyOf') ? elemBoxed(ea[0].t) : listOf(ea)]); }
          else if (cls === 'Map') { if (name === 'of') { ty = T('Map', [listOf(ea.filter(function (e, i) { return i % 2 === 0; })), listOf(ea.filter(function (e, i) { return i % 2 === 1; }))]); } else if (name === 'entry') ty = T('Entry', [ea[0].t, ea[1].t].map(function (x) { return prim(x) ? T(Ty.BOXOF[x.n]) : x; })); else ty = T('Map', [DYN, DYN]); }
          else if (cls === 'Optional') ty = T('Optional', [ea[0] ? elemBoxed(T('List', [ea[0].t])) : (hint && hint.a ? hint.a[0] : DYN)]);
          else if (cls === 'Stream') ty = T('Stream', [name === 'of' ? listOf(ea) : DYN]);
          else if (cls === 'IntStream' || cls === 'LongStream' || cls === 'DoubleStream') ty = T(cls);
          else if (cls === 'Comparator') ty = T('Comparator', [DYN]);
          else if (cls === 'ThreadLocalRandom') ty = T('Random');
          else if (cls === 'Thread' && name === 'currentThread') ty = T('Thread'); else if (cls === 'Thread') ty = VOID;
          if (name === 'of' && (cls === 'List' || cls === 'Set' || cls === 'Stream') && ea.length === 1 && ea[0].t && ea[0].t.d > 0 && !prim(compT(ea[0].t))) return { c: '$.' + cls + '.of(...' + ea[0].c + ')', t: ty };
          return { c: '$.' + cls + '.' + name + '(' + bxs.join(', ') + ')', t: ty };
        }
      }
    }
