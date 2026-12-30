/* Java compiler — phần 3a: bảng lớp, phân giải tên/phương thức, chuyển đổi kiểu */
(function (root) {
  'use strict';
  var P = root.JavaParser, Ty = root.JavaTypes, JErr = P.JErr;
  var DYN = Ty.DYN, T = Ty.T, INT = Ty.INT, LONG = Ty.LONG, DBL = Ty.DBL, FLT = Ty.FLT, BOOL = Ty.BOOL, CHR = Ty.CHR, STR = Ty.STR, VOID = Ty.VOID, NUL = Ty.NUL, BYTE = Ty.BYTE, SHORT = Ty.SHORT;
  var PRIMS = Ty.PRIMS, BOXES = Ty.BOXES, prim = Ty.prim, isStr = Ty.isStr, boxed = Ty.boxed, unbox = Ty.unbox, promote = Ty.promote, elemT = Ty.elemT, arrOf = Ty.arrOf, compT = Ty.compT, typeName = Ty.typeName, defVal = Ty.defVal, jsId = Ty.jsId, jret = Ty.jret, fiSig = Ty.fiSig, lamParams = Ty.lamParams;
  var COLL = Ty.COLL, MAPS = Ty.MAPS, JDK = Ty.JDK, RT_EX = Ty.RT_EX, STATIC_ONLY = Ty.STATIC_ONLY, JS_GLOBALS = Ty.JS_GLOBALS;
  var RANK = { byte: 1, short: 2, char: 2, int: 3, long: 4, float: 5, double: 6 };
  var CAN = { toString: [0], equals: [1], hashCode: [0], compareTo: [1], compare: [2], run: [0], apply: [1, 2], accept: [1, 2], test: [1, 2], get: [0], iterator: [0], hasNext: [0], next: [0], close: [0], getMessage: [0], call: [0], main: [1], size: [0], length: [0], charAt: [1], applyAsInt: [1, 2], applyAsDouble: [1, 2], applyAsLong: [1, 2] };
  function compile(src) {
    var units = P.parse(src), C = Object.create(null), list = [], uid = 0, cx = null, usedJs = Object.create(null), anonN = 0, BYNAME = Object.create(null);
    function err(m, n) { throw JErr(m, n && n.line); }
    function uniq(n) { var b = JS_GLOBALS[n] ? n + '$' : jsId(n); if (usedJs[b]) b += '$' + (++uid); usedJs[b] = 1; return b; }
    function rt(t, tps) {
      if (!t) return null; if (t.k === 'name') return T(t.n);
      if (t.n === 'var' && !t.d) return null;
      if (tps && tps[t.n] && !(t.a && t.a.length)) return { n: 'Object', a: null, d: t.d, dyn: true, tv: t.n };
      return T(t.n, t.a ? t.a.map(function (x) { return rt(x, tps) || DYN; }) : null, t.d);
    }
    function reg(d, outer, local) {
      var inf = { name: d.name, d: d, k: d.k, outer: outer || null, local: !!local, fields: Object.create(null), methods: Object.create(null), ctors: [], tp: d.tp || [], ext: d.ext || null, impl: d.impl || [], comps: d.comps || null, consts: d.consts || null, anon: !d.name };
      inf.static = !outer || !!(d.mods && d.mods.static) || d.k !== 'class' || outer.k === 'interface';
      inf.inner = !!outer && !inf.static && !local;
      inf.tps = Object.assign(Object.create(null), outer && !local ? outer.tps : null); (d.tp || []).forEach(function (x) { inf.tps[x] = 1; });
      inf.js = uniq(d.name || 'Anon' + (++anonN)); if (d.name) C[d.name] = inf;
      list.push(inf);
      function mkParams(ps, tps) { return ps.map(function (p) { return { type: rt(p.type, tps), name: p.name, va: p.va }; }); }
      if (d.k === 'record') {
        d.comps.forEach(function (c) { inf.fields[c.name] = { name: c.name, type: rt(c.type, inf.tps), static: false, js: '_' + c.name, owner: inf, final: true }; });
        d.comps.forEach(function (c) { if (!d.members.some(function (m) { return m.k === 'method' && m.name === c.name && !m.params.length; })) (inf.methods[c.name] = inf.methods[c.name] || []).push({ name: c.name, params: [], ret: rt(c.type, inf.tps), static: false, abstract: false, owner: inf, tps: inf.tps, syn: 'get', field: c.name }); });
      }
      if (d.k === 'enum') d.consts.forEach(function (c) { inf.fields[c.name] = { name: c.name, type: T(d.name), static: true, js: '_' + c.name, owner: inf, enumConst: true, final: true }; });
      d.members.forEach(function (m) {
        if (m.k === 'field') m.fields.forEach(function (f) { inf.fields[f.name] = { name: f.name, type: rt(f.type, inf.tps), static: !!m.static, init: f.init, js: '_' + f.name, owner: inf, final: !!(m.mods && m.mods.final), priv: !!(m.mods && m.mods.private), prot: !!(m.mods && m.mods.protected), pub: !!(m.mods && m.mods.public), node: f }; });
        else if (m.k === 'method') {
          var tps = Object.assign(Object.create(null), inf.tps); (m.tp || []).forEach(function (x) { tps[x] = 1; });
          var ps = mkParams(m.params, tps);
          (inf.methods[m.name] = inf.methods[m.name] || []).push({ m: m, name: m.name, params: ps, va: !!(ps.length && ps[ps.length - 1].va), ret: rt(m.ret, tps), static: !!m.static, abstract: !!m.abstract, owner: inf, tps: tps, js: m.$js || null, priv: !!(m.mods && m.mods.private), prot: !!(m.mods && m.mods.protected), pub: !!(m.mods && m.mods.public) });
        } else if (m.k === 'ctor') {
          var ps2 = m.compact ? d.comps.map(function (c) { return { type: rt(c.type, inf.tps), name: c.name }; }) : mkParams(m.params, inf.tps);
          inf.ctors.push({ m: m, params: ps2, va: !!(ps2.length && ps2[ps2.length - 1].va), owner: inf, idx: inf.ctors.length, tps: inf.tps, compact: !!m.compact, priv: !!(m.mods && m.mods.private) });
        } else if (m.k2 === 'nested') reg(m, inf, inf.local);
      });
      if (d.k === 'record' && !inf.ctors.some(function (c) { return !c.compact && c.params.length === d.comps.length; }) && !inf.ctors.some(function (c) { return c.compact; })) inf.ctors.push({ syn: 'canon', params: d.comps.map(function (c) { return { type: rt(c.type, inf.tps), name: c.name }; }), owner: inf, idx: inf.ctors.length, tps: inf.tps });
      return inf;
    }
    units.forEach(function (u) { reg(u, null, false); });
    function mangleAll() {
      var by = BYNAME;
      list.forEach(function (inf) { Object.keys(inf.methods).forEach(function (n) { (by[n] = by[n] || []).push.apply(by[n], inf.methods[n]); }); });
      (function walk(o) { // phương thức nằm trong lớp ẩn danh / lớp cục bộ
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) { o.forEach(walk); return; }
        var mem = o.k === 'new' && o.body ? o.body : o.k === 'localClass' ? o.decl.members : (!o.k && o.name && o.args && Array.isArray(o.body)) ? o.body : null;
        if (mem) mem.forEach(function (m) { if (m.k === 'method') (by[m.name] = by[m.name] || []).push({ name: m.name, params: m.params.map(function (p) { return { type: rt(p.type, null) }; }), owner: { js: 'anon' + (++uid) }, m: m }); });
        for (var k in o) if (k !== 'line') walk(o[k]);
      })(units);
      Object.keys(by).forEach(function (n) {
        var ms = by[n], ar = {}, sg = {}; ms.forEach(function (m) { ar[m.params.length] = 1; });
        var multiAr = Object.keys(ar).length > 1;
        ms.forEach(function (m) { var k = m.params.length + ':' + m.owner.js; sg[k] = (sg[k] || 0) + 1; });
        var clash = {}; Object.keys(sg).forEach(function (k) { if (sg[k] > 1) clash[k.split(':')[0]] = 1; });
        ms.forEach(function (m) {
          var a = m.params.length, can = CAN[n]; var js = jsId(n);
          if (can && can.indexOf(a) >= 0) js = n; else if (multiAr || clash[a] || (can && can.indexOf(a) < 0)) js = n + '$' + a;
          if (clash[a]) js += '$' + m.params.map(function (p) { return typeName(p.type || DYN).replace(/\[\]/g, 'A').replace(/\W/g, ''); }).join('_');
          m.js = js; if (m.m) m.m.$js = js;
        });
      });
    }
    mangleAll();
    // ───── phân giải lớp/phương thức/trường ─────
    function sup(inf) { return inf && inf.ext && C[inf.ext.n] || null; }
    function ifs(inf) { return (inf.impl || []).map(function (t) { return C[t.n]; }).filter(Boolean); }
    function isSub(a, b) { if (a === b) return true; var i = C[a]; if (!i) return false; if (i.ext && isSub(i.ext.n, b)) return true; return (i.impl || []).some(function (t) { return isSub(t.n, b); }); }
    function findField(inf, n) { for (var c = inf, seen = 0; c && seen < 50; c = sup(c), seen++) { if (c.fields[n]) return c.fields[n]; var r = null; ifs(c).some(function (i) { r = findField(i, n); return r; }); if (r) return r; } return null; }
    function findMethods(inf, n, out) {
      out = out || []; for (var c = inf; c; c = sup(c)) { (c.methods[n] || []).forEach(function (m) { out.push(m); }); ifs(c).forEach(function (i) { findMethods(i, n, out); }); }
      return out;
    }
    function hasMember(inf, n) { return findMethods(inf, n).length > 0; }
    function conv(a, p) {
      if (!p || p.dyn) return a && prim(a) ? 1 : 2; if (!a || a.dyn) return 1;
      if (a === NUL || a.n === 'null') return prim(p) ? -1 : 2;
      if (p.d !== a.d) { return p.d === 0 && (p.n === 'Object') ? 1 : -1; }
      if (a.d > 0) return a.n === p.n ? 4 : (prim(T(a.n)) || prim(T(p.n))) ? -1 : 2;
      if (prim(a)) {
        if (prim(p)) { if (a.n === p.n) return 4; if (a.n === 'boolean' || p.n === 'boolean') return -1; if (p.n === 'char') return -1; return RANK[a.n] < RANK[p.n] ? 3 - (RANK[p.n] - RANK[a.n]) * 0.1 : -1; }
        if (boxed(p)) return BOXES[p.n] === a.n ? 2.5 : -1;
        if (p.n === 'String') return -1; if (C[p.n]) return -1; return p.n === 'Object' || p.n === 'Number' || p.n === 'Comparable' ? 1 : 0.5;
      }
      if (prim(p)) { if (boxed(a)) return BOXES[a.n] === p.n ? 2 : RANK[BOXES[a.n]] < RANK[p.n] ? 1.5 : -1; return a.n === 'Object' ? 0.5 : -1; }
      if (a.n === p.n) return 4; if (C[a.n] && C[p.n]) return isSub(a.n, p.n) ? 3 : -1;
      if (a.n === 'String' && (C[p.n] || boxed(p))) return -1; if (p.n === 'Object') return 1; return 1.5;
    }
    function applicable(m, ats) {
      var n = m.params.length, sc = 0; if (m.va ? ats.length < n - 1 : ats.length !== n) return -1;
      for (var i = 0; i < ats.length; i++) {
        var pt = i < n - 1 || !m.va ? m.params[i].type : (ats.length === n && ats[i] && ats[i].d > 0 ? m.params[n - 1].type : compT(m.params[n - 1].type));
        var s = conv(ats[i], pt); if (s < 0) return -1; sc += s;
      }
      // JLS: method không varargs được ưu tiên khi cả hai đều applicable
      return sc - (m.va ? 2.0 : 0);
    }
    function pick(cands, ats) {
      var best = null, bs = -1;
      cands.forEach(function (m) {
        var s = applicable(m, ats);
        if (s > bs || (s === bs && best && best.va && !m.va)) { bs = s; best = m; }
      });
      return best;
    }
    // ───── chuyển đổi biểu thức ─────
    function box(e) { var t = e.t; if (!prim(t)) return e.c; if (t.n === 'double') return '$.D(' + e.c + ')'; if (t.n === 'float') return '$.D(' + e.c + ',true)'; if (t.n === 'char') return '$.C(' + e.c + ')'; return e.c; }
    function unboxE(e) { var t = e.t; if (boxed(t)) { var p = T(BOXES[t.n]); return { c: (p.n === 'double' || p.n === 'float' || p.n === 'char') ? '(' + e.c + ').v' : (e.nn ? e.c : '$.nn(' + e.c + ')'), t: p }; } return e; }
    function widen(c, from, to) {
      var a = from.n, b = to.n; if (a === b) return c;
      if (from.dyn) { if (b === 'long') return '$B($.ub(' + c + '))'; if (b === 'double' || b === 'float') return '$N($.ub(' + c + '))'; return '$.ub(' + c + ')'; }
      if (b === 'long') return a === 'double' || a === 'float' ? c : '$B(' + c + ')';
      if (b === 'double') return a === 'long' ? '$N(' + c + ')' : c;
      if (b === 'float') return a === 'long' ? '$M.fround($N(' + c + '))' : a === 'int' ? '$M.fround(' + c + ')' : c;
      return c;
    }
    // javac: thành viên private dùng được ở mọi nơi trong CÙNG lớp ngoài cùng (lớp lồng anh em, lớp cục bộ, lớp ẩn danh).
    function topCls(c) { while (c && c.outer) c = c.outer; return c; }
    function accessible(mem) {
      if (!mem || !mem.priv || !mem.owner || !cx || !cx.cls) return true;
      var top = topCls(mem.owner);
      for (var x = cx; x; x = x.parent) if (x.cls && topCls(x.cls) === top) return true;
      return false;
    }
    function checkAccess(mem, kind, node) {
      if (!accessible(mem)) err((kind === 'method' ? mem.name + '()' : kind === 'ctor' ? mem.owner.name + '()' : mem.name) + ' has private access in ' + mem.owner.name, node);
    }
    // Overload: javac bỏ qua ứng viên không truy cập được; chỉ báo private khi không còn ứng viên nào khác khớp.
    function pickVisible(cands, ats) { return pick(cands.filter(accessible), ats) || pick(cands, ats); }
    function checkAssign(from, to, node) {
      if (!from || !to || from.dyn || to.dyn || to.n === 'Object') return;
      if (from === NUL || from.n === 'null') {
        if (prim(to)) err('incompatible types: <null> cannot be converted to ' + typeName(to), node);
        return;
      }
      if (from.d !== to.d) {
        if (!(to.d === 0 && to.n === 'Object')) err('incompatible types: ' + typeName(from) + ' cannot be converted to ' + typeName(to), node);
        return;
      }
      if (to.d > 0) return;
      if (prim(to) && !prim(from) && !boxed(from)) {
        if (from.n === 'String' || C[from.n]) err('incompatible types: ' + typeName(from) + ' cannot be converted to ' + typeName(to), node);
      } else if (to.n === 'boolean' && from.n !== 'boolean' && from.n !== 'Boolean') {
        if (prim(from) || boxed(from) || from.n === 'String') err('incompatible types: ' + typeName(from) + ' cannot be converted to boolean', node);
      } else if (to.n === 'String' && prim(from)) {
        err('incompatible types: ' + typeName(from) + ' cannot be converted to String', node);
      } else if (C[from.n] && C[to.n] && !isSub(from.n, to.n)) {
        err('incompatible types: ' + typeName(from) + ' cannot be converted to ' + typeName(to), node);
      }
    }
    function coerce(e, to) {
      if (!to) return box(e); var f = e.t || DYN;
      if (to.d > 0) return e.c; if (to.dyn) return box(e);
      if (prim(to)) { if (prim(f) || boxed(f)) { var u = unboxE(e); return widen(u.c, u.t, to); } if (f.dyn || f.n === 'Object' || f.n === 'Number' || f.n === 'Comparable') return widen(e.c, DYN, to); return e.c; }
      if (boxed(to)) { if (boxed(f) && f.n === to.n) return e.c; var p = T(BOXES[to.n]); if (prim(f) || boxed(f)) { var u2 = unboxE(e); return box({ c: widen(u2.c, u2.t, p), t: p }); } return e.c; }
      return box(e);
    }
    function strOf(e) {
      var t = e.t || DYN; if (isStr(t)) return e.c;
      if (t.d === 0 && prim(t)) { switch (t.n) { case 'char': return '$.ch(' + e.c + ')'; case 'double': return '$.dstr(' + e.c + ')'; case 'float': return '$.fstr(' + e.c + ')'; default: return '(' + e.c + ')'; } }
      if (t.d === 1 && t.n === 'char' && e.chars) return '$.cstr(' + e.c + ')';
      return '$.str(' + e.c + ')';
    }
    function numT(t) { var u = unbox(t || DYN); return prim(u) && u.n !== 'boolean' ? u : null; }
    function newTmp() { var n = '$t' + (++uid); cx.temps[n] = 1; return n; }
    function aliasOf(c) { c.needAlias = true; return '$th' + c.id; }
    function lookupLocal(n) { for (var c = cx; c; c = c.parent) for (var i = c.scopes.length - 1; i >= 0; i--) if (c.scopes[i][n]) return c.scopes[i][n]; return null; }
    function declare(n, t) { var v = { t: t, js: jsId(n) }; cx.scopes[cx.scopes.length - 1][n] = v; return v; }
    function clsCode(inf) { return inf.js; }
    // Khởi tạo static lười (đúng Java): class có static block / static field khởi tạo bằng lời gọi hay new chỉ chạy khi dùng lần đầu.
    function lazyCls(inf) {
      if (inf.$lazy !== undefined) return inf.$lazy;
      var d = inf.d, r = false;
      if (d && inf.k === 'class' && !inf.anon && !inf.local && !(inf.methods.main || []).some(function (m) { return m.static; })) {
        try {
          r = d.members.some(function (m) {
            if (m.k === 'init' && m.static) return true;
            return m.k === 'field' && m.static && m.fields.some(function (f) { return f.init && /"k":"(call|new|lambda)"/.test(JSON.stringify(f.init, function (k, v) { return typeof v === 'bigint' ? 0 : v; })); });
          });
        } catch (e) { r = false; }
      }
      return (inf.$lazy = r);
    }
    function isConstField(f) { return !!(f.static && f.final && f.init && f.init.k === 'lit' && f.init.ty !== 'null'); }
    // Truy cập static field của class khác: kích hoạt khởi tạo trước (trừ hằng số compile-time).
    function staticRef(f) { var o = f.owner; return (lazyCls(o) && cx.cls !== o && !isConstField(f)) ? '(' + o.js + '.$ci(), ' + o.js + ')' : clsCode(o); }
    // trả về { f, code, owner } cho tên đơn / null
    function resolveField(n) {
      var c = cx, cls = cx.cls, th = cx.static ? null : 'this';
      for (var g = 0; cls && g < 30; g++) {
        var f = findField(cls, n);
        if (f) { if (f.static) return { f: f, code: clsCode(f.owner) + '.' + f.js }; if (!th) return { f: f, code: null, err: 'không thể truy cập trường không-static "' + n + '" từ ngữ cảnh static' }; return { f: f, code: th + '.' + f.js }; }
        if (cls.local) { var pc = c.parent; if (!pc) break; th = pc.static ? null : aliasOf(pc); c = pc; cls = pc.cls; }
        else if (cls.outer) { th = cls.inner && th ? th + '.$o' : null; cls = cls.outer; }
        else break;
      }
      return null;
    }
    function resolveMethodScope(n) { // tìm lớp (đi từ trong ra ngoài) có phương thức tên n → {cls, th}
      var c = cx, cls = cx.cls, th = cx.static ? null : 'this';
      for (var g = 0; cls && g < 30; g++) {
        if (hasMember(cls, n)) return { cls: cls, th: th };
        if (cls.local) { var pc = c.parent; if (!pc) break; th = pc.static ? null : aliasOf(pc); c = pc; cls = pc.cls; }
        else if (cls.outer) { th = cls.inner && th ? th + '.$o' : null; cls = cls.outer; }
        else break;
      }
      return null;
    }
