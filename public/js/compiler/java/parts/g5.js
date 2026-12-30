    // ───── câu lệnh ─────
    var brk = [], GUARD = 'if (--$.q < 0) $.tick();';
    function cond(n) { var ce = ex(n, BOOL); checkAssign(ce.t, BOOL, n); return coerce(ce, BOOL); }
    function lbl(n) { return 'L$' + jsId(n); }
    function sub(s) { pushScope(); var c = stmt(s); popScope(); return c.charAt(0) === '{' && c.charAt(c.length - 1) === '}' && s.k === 'block' ? c : '{ ' + c + ' }'; }
    function loopBody(s, pre) { brk.push('loop'); var c = sub(s); brk.pop(); return '{ ' + GUARD + (pre || '') + ' ' + c + ' }'; }
    function block(n) { pushScope(); var out = n.body.map(function (s) { return '$.line(' + (s.line || 0) + ');\n' + stmt(s); }).join('\n'); popScope(); return '{\n' + out + '\n}'; }
    function declList(n) { // 'let a = x, b = y'
      return 'let ' + n.decls.map(function (d) {
        var ty = rt(d.type, cx.tps), e = d.init ? ex(d.init, ty) : null, vt = ty || (e && e.t) || DYN;
        if (vt === NUL || vt.n === 'null') vt = DYN;
        var v = declare(d.name, vt);
        if (e && (isStr(vt) || boxed(vt))) { v.prov = e.prov || (boxed(vt) ? 'B' + (++uid) : null); v.cv = !!(n.fin && e.cst && e.prov === 'L'); }
        if (e && ty) checkAssign(e.t, ty, d.init || d); return v.js + (e ? ' = ' + (ty ? coerce(e, ty) : (prim(e.t) ? e.c : box(e))) : '');
      }).join(', ');
    }
    function arrElem(t) { return t && t.d > 0 ? compT(t) : null; }
    function iterElem(t) {
      if (!t) return DYN; if (t.d > 0) return compT(t);
      var inf = C[t.n];
      if (inf) { var r = null; (function walk(i, g) { if (r || !i || g > 20) return; (i.impl || []).forEach(function (x) { if (x.n === 'Iterable' && x.a && x.a[0]) r = rt(x.a[0], i.tps); else walk(C[x.n], g + 1); }); if (!r && i.ext) walk(C[i.ext.n], g + 1); })(inf, 0); return r || DYN; }
      return t.a && t.a[0] ? t.a[0] : DYN;
    }
    function excInst(ev, tn) {
      var name = tn.n; if (name === 'Throwable') return ev + ' instanceof $.Throwable';
      var inf = C[name]; if (inf) return ev + ' instanceof ' + inf.js;
      if (rt0()[name] === undefined) err('chưa hỗ trợ ngoại lệ "' + name + '"', tn);
      return ev + ' instanceof $.' + name;
    }
    function stmt(n) {
      switch (n.k) {
        case 'block': return block(n);
        case 'empty': return ';';
        case 'local': return declList(n) + ';';
        case 'localClass': { var li = reg(n.decl, cx.cls, true); li.parentCx = cx; return 'const ' + li.js + ' = ' + classExpr(li) + ';'; }
        case 'expr': { discard = true; var e = ex(n.e); discard = false; return e.c + ';'; }
        case 'if': return 'if (' + cond(n.c) + ') ' + sub(n.a) + (n.b ? ' else ' + sub(n.b) : '');
        case 'while': return 'while (' + cond(n.c) + ') ' + loopBody(n.body);
        case 'do': { var db = loopBody(n.body); return 'do ' + db + ' while (' + cond(n.c) + ');'; }
        case 'for': {
          pushScope(); var init = '';
          if (n.init && n.init.length) init = n.init[0].k === 'local' ? declList(n.init[0]) : n.init.map(function (s) { discard = true; var r = ex(s.e).c; discard = false; return r; }).join(', ');
          var c = n.c ? cond(n.c) : '', up = (n.up || []).map(function (u) { discard = true; var r = ex(u).c; discard = false; return r; }).join(', ');
          var body = loopBody(n.body); popScope();
          return 'for (' + init + '; ' + c + '; ' + up + ') ' + body;
        }
        case 'foreach': {
          var it = ex(n.it), t = it.t || DYN; pushScope();
          var decl = n.type && n.type.n !== 'var' ? rt(n.type, cx.tps) : null, el = iterElem(t), vt = decl || el || DYN;
          var itc = t.d > 0 ? it.c : '$.iter(' + it.c + ')', v = declare(n.name, vt), r;
          var same = !decl || !el || el.dyn || (decl.n === el.n && decl.d === el.d);
          if (same && !(decl && prim(decl) && el && el.dyn)) r = 'for (let ' + v.js + ' of ' + itc + ') ' + loopBody(n.body);
          else { var tv = '$e' + (++uid); r = 'for (let ' + tv + ' of ' + itc + ') ' + loopBody(n.body, ' let ' + v.js + ' = ' + coerce({ c: tv, t: el || DYN }, decl) + ';'); }
          popScope(); return r;
        }
        case 'labeled': return lbl(n.label) + ': ' + stmt(n.body);
        case 'break': { if (n.label) return 'break ' + lbl(n.label) + ';'; var tp = brk[brk.length - 1]; return typeof tp === 'object' && tp ? 'break ' + tp.lbl + ';' : 'break;'; }
        case 'continue': return n.label ? 'continue ' + lbl(n.label) + ';' : 'continue;';
        case 'return': {
          if (!n.e) return cx.isCtor ? 'return this;' : 'return;';
          var rtp = cx.ret; if (rtp && rtp.n === 'void' && !rtp.d) err('không thể trả giá trị từ phương thức void', n);
          var re = ex(n.e, rtp && rtp !== 'box' ? rtp : undefined);
          if (rtp && rtp !== 'box') checkAssign(re.t, rtp, n.e || n);
          return 'return ' + (rtp === 'box' || !rtp ? box(re) : coerce(re, rtp)) + ';';
        }
        case 'throw': { var te = ex(n.e); return 'throw ' + te.c + ';'; }
        case 'yield': { var y = cx.yd; if (!y) err('yield ngoài switch expression', n); var ye = ex(n.e, y.t || undefined); var tk = '@@A' + y.id + '_' + y.arms.length + '@@'; y.arms.push(ye); return 'return ' + tk + ';'; }
        case 'assert': return ';';
        case 'switchStmt': return switchCore(n.sw, 'stmt');
        case 'switch': return switchCore(n, 'stmt');
        case 'try': {
          pushScope(); var rc = [], rn = [];
          (n.res || []).forEach(function (r) {
            if (r.k === 'local') { rc.push(declList(r) + ';'); rn.push(cx.scopes[cx.scopes.length - 1][r.decls[0].name].js); }
            else { var re2 = ex(r.e), tmp = newTmp(); rc.push(tmp + ' = ' + re2.c + ';'); rn.push(tmp); }
          });
          var inner = block(n.body);
          for (var i = rn.length - 1; i >= 0; i--) inner = '{ ' + rc[i] + ' try ' + inner + ' finally { if (' + rn[i] + ' != null) ' + rn[i] + '.close(); } }';
          popScope();
          if (!n.catches.length && !n.fin) return inner;
          var s = 'try ' + (rn.length ? '{ ' + inner + ' }' : inner);
          if (n.catches.length) {
            var ev = '$e' + (++uid); s += ' catch (' + ev + ') { ' + ev + ' = $.exc(' + ev + '); ';
            n.catches.forEach(function (c, ci) {
              var conds = c.types.map(function (tn) { return excInst(ev, tn); });
              pushScope(); var cv = declare(c.name, c.types.length === 1 ? rt(c.types[0], cx.tps) : T('Throwable'));
              s += (ci ? ' else ' : '') + 'if (' + conds.join(' || ') + ') { let ' + cv.js + ' = ' + ev + '; ' + block(c.body) + ' }'; popScope();
            });
            s += ' else throw ' + ev + '; }';
          }
          if (n.fin) s += ' finally ' + block(n.fin);
          return s;
        }
        default: err('chưa hỗ trợ câu lệnh ' + n.k, n);
      }
    }
    // ───── switch (câu lệnh & biểu thức) ─────
    function unify(ts) {
      var r = null;
      for (var i = 0; i < ts.length; i++) {
        var t = ts[i]; if (!t || t.dyn || t === NUL || t.n === 'null') { if (t === NUL || (t && t.n === 'null')) continue; return null; }
        if (!r) { r = t; continue; }
        if (r.n === t.n && r.d === t.d) continue;
        if (numT(r) && numT(t) && !r.d && !t.d) { r = promote(r, t); continue; }
        if (prim(r) || prim(t)) return null;
        r = T('Object');
      }
      return r;
    }
    function switchCore(sw, mode, hint) {
      var sel = ex(sw.sel), st = sel.t || DYN, ei = C[st.n] && C[st.n].k === 'enum' ? C[st.n] : null;
      var sc = isStr(st) || ei || !numT(st) ? sel.c : unboxE(sel).c;
      var chain = sw.cases.some(function (c) { return c.pat || c.guard; });
      var id = ++uid, arms = [], saveYd = cx.yd, rtype0 = hint && !hint.jdk && hint.n && !hint.dyn ? hint : null;
      if (mode === 'expr') cx.yd = { id: id, arms: arms, t: rtype0 };
      function armE(e) { var tk = '@@A' + id + '_' + arms.length + '@@'; arms.push(e); return tk; }
      function labelCode(l) {
        if (l.k === 'lit' && l.ty === 'null') return 'null';
        if (ei) { var nm = l.k === 'name' ? l.n : l.k === 'field' ? l.n : null; if (nm && ei.fields[nm]) return ei.js + '._' + nm; }
        return ex(l).c;
      }
      function bodyCode(c) {
        var out;
        if (c.arrow) {
          var b = c.body[0];
          if (b.k === 'arrowExpr') { if (mode === 'expr') { var e = ex(b.e, rtype0 || undefined); out = 'return ' + armE(e) + ';'; } else { discard = true; var e2 = ex(b.e); discard = false; out = e2.c + ';'; } }
          else out = stmt(b);
          return mode === 'stmt' ? '{ ' + out + ' }' : '{ ' + out + ' }';
        }
        return c.body.map(stmt).join('\n');
      }
      pushScope(); var code;
      if (!chain) {
        brk.push('sw'); var parts = [];
        sw.cases.forEach(function (c) {
          var heads = c.labels.map(function (l) { return 'case ' + labelCode(l) + ':'; });
          if (c.isDefault) heads.push('default:');
          pushScope(); var b = bodyCode(c); popScope();
          parts.push(heads.join(' ') + ' ' + b + (c.arrow ? ' break;' : ''));
        });
        brk.pop(); code = 'switch (' + sc + ') {\n' + parts.join('\n') + '\n}';
      } else {
        var sv = newTmp(), key = '$sw' + id, L = '$S' + id; cx.scopes[cx.scopes.length - 1][key] = { t: st, js: sv };
        brk.push({ lbl: L }); var chainParts = [], def = null;
        sw.cases.forEach(function (c) {
          pushScope(); var conds = [];
          c.labels.forEach(function (l) { conds.push(sv + ' === ' + labelCode(l)); });
          if (c.pat) conds.push(ex({ k: 'inst', e: { k: 'name', n: key, line: c.line }, ty: c.pat.type, bind: c.pat.bind, rp: c.pat.rp, line: c.line }).c);
          var cd = conds.length ? (conds.length > 1 && !c.pat ? '(' + conds.join(' || ') + ')' : conds.join(' || ')) : 'true';
          if (c.guard) cd = '(' + cd + ') && ' + cond(c.guard);
          var b = bodyCode(c); popScope();
          if (c.isDefault && !conds.length) def = b; else chainParts.push('if (' + cd + ') { ' + b + ' break ' + L + '; }');
        });
        brk.pop(); code = L + ': { ' + sv + ' = ' + sc + '; ' + chainParts.join(' ') + (def ? ' ' + def : '') + ' }';
      }
      popScope();
      if (mode === 'stmt') return code;
      cx.yd = saveYd;
      var rtype = rtype0 || unify(arms.map(function (e) { return e.t; }));
      code = code.replace(new RegExp('@@A' + id + '_(\\d+)@@', 'g'), function (m, i) { var e = arms[+i]; return rtype ? coerce(e, rtype) : box(e); });
      return { c: '(() => { ' + code + ' throw new $.RuntimeException("MatchException"); })()', t: rtype || DYN };
    }
    function switchExprE(n, hint) { return switchCore(n.sw, 'expr', hint); }
