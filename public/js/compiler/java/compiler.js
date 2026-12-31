/* Java → JavaScript compiler (lexer + parser + codegen có kiểu tĩnh). Chạy cùng JavaRuntime. */
(function (root) {
  'use strict';
  function JErr(msg, line) { var keep = Error.stackTraceLimit; Error.stackTraceLimit = 0;   // lỗi dùng để thử cách đọc khác → không cần stack (tốn thời gian)
    var e = new Error('Java: ' + (line ? 'dòng ' + line + ': ' : '') + msg); Error.stackTraceLimit = keep; e.javaLine = line; return e; }
  // ───────── Lexer ─────────
  var KW = Object.create(null); ('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null').split(' ').forEach(function (k) { KW[k] = 1; });
  var OPS = ['>>>=', '<<=', '>>=', '...', '->', '::', '++', '--', '&&', '||', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<'];
  function lex(src) {
    var toks = [], i = 0, n = src.length, line = 1;
    function push(t, v, p, ex) { var o = { t: t, v: v, l: line, p: p, e: i }; if (ex) for (var k in ex) o[k] = ex[k]; toks.push(o); }
    function esc() {
      var c = src[i++];
      switch (c) { case 'n': return '\n'; case 't': return '\t'; case 'r': return '\r'; case 'b': return '\b'; case 'f': return '\f'; case 's': return ' '; case '0': case '1': case '2': case '3': case '4': case '5': case '6': case '7': { var o = c; while (/[0-7]/.test(src[i]) && o.length < 3) o += src[i++]; return String.fromCharCode(parseInt(o, 8)); } case 'u': { while (src[i] === 'u') i++; var h = src.substr(i, 4); i += 4; return String.fromCharCode(parseInt(h, 16)); } case '\\': case '"': case "'": return c; }
      throw JErr('ký tự escape không hợp lệ \\' + c, line);
    }
    while (i < n) {
      var c = src[i], p = i;
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; } if (i >= n) throw JErr('chú thích /* chưa đóng', line); i += 2; continue; }
      if (/[A-Za-z_$]/.test(c) || c > '\x7f' && /\p{L}/u.test(c)) { while (i < n && /[\w$]/.test(src[i]) || (src[i] > '\x7f' && /\p{L}/u.test(src[i]))) i++; var w = src.slice(p, i); push(KW[w] ? 'kw' : 'id', w, p); continue; }
      if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] || ''))) {
        var m, ty = 'int', v;
        if ((m = /^0[xX][0-9a-fA-F_]+[lL]?/.exec(src.slice(i, i + 40)))) { i += m[0].length; var h = m[0].replace(/_/g, ''); ty = /[lL]$/.test(h) ? 'long' : 'int'; v = BigInt(h.replace(/[lL]$/, '')); if (ty === 'int') v = BigInt.asIntN(32, v); else v = BigInt.asIntN(64, v); }
        else if ((m = /^0[bB][01_]+[lL]?/.exec(src.slice(i, i + 80)))) { i += m[0].length; var b = m[0].replace(/_/g, ''); ty = /[lL]$/.test(b) ? 'long' : 'int'; v = BigInt(b.replace(/[lL]$/, '')); v = ty === 'int' ? BigInt.asIntN(32, v) : BigInt.asIntN(64, v); }
        else { m = /^(\d[\d_]*)?(\.\d[\d_]*|\.(?![A-Za-z_]))?([eE][+-]?\d+)?[fFdDlL]?/.exec(src.slice(i, i + 80)); var t = m[0]; i += t.length; var s = t.replace(/_/g, ''), suf = /[fFdDlL]$/.test(s) ? s.slice(-1).toLowerCase() : ''; if (suf) s = s.slice(0, -1);
          if (suf === 'l') { ty = 'long'; v = BigInt(s); } else if (suf === 'f') { ty = 'float'; v = Math.fround(parseFloat(s)); } else if (suf === 'd' || /[.eE]/.test(s)) { ty = 'double'; v = parseFloat(s); }
          else { if (/^0\d+$/.test(s)) v = BigInt(parseInt(s, 8)); else v = BigInt(s); if (v > 2147483648n) throw JErr('literal số nguyên quá lớn: ' + s + ' (thêm hậu tố L)', line); ty = 'int'; } }
        push('num', v, p, { ty: ty }); continue;
      }
      if (c === '"') {
        if (src.substr(i, 3) === '"""') { // text block
          i += 3; while (src[i] !== '\n') i++; i++; line++; var raw = '';
          while (i < n && src.substr(i, 3) !== '"""') { if (src[i] === '\\') { i++; if (src[i] === '\n') { i++; line++; continue; } raw += '\\' + src[i++]; continue; } if (src[i] === '\n') line++; raw += src[i++]; } i += 3;
          var ls = raw.split('\n'), ind = 1e9; ls.forEach(function (l, k) { if (l.trim() || k === ls.length - 1) ind = Math.min(ind, l.match(/^ */)[0].length); });
          var txt = ls.map(function (l) { return l.slice(Math.min(ind, l.length)).replace(/[ \t]+$/, ''); }).join('\n');
          txt = txt.replace(/\\(n|t|r|"|'|\\|s)/g, function (_, k) { return { n: '\n', t: '\t', r: '\r', '"': '"', "'": "'", '\\': '\\', s: ' ' }[k]; });
          push('str', txt, p); continue;
        }
        i++; var sv = ''; while (i < n && src[i] !== '"') { if (src[i] === '\n') throw JErr('chuỗi chưa đóng', line); if (src[i] === '\\') { i++; sv += esc(); } else sv += src[i++]; } if (i >= n) throw JErr('chuỗi chưa đóng', line); i++; push('str', sv, p); continue;
      }
      if (c === "'") {
        i++; var cv; if (src[i] === '\\') { i++; cv = esc(); } else cv = src[i++]; if (src[i] !== "'") throw JErr("ký tự hằng không hợp lệ", line); i++; push('chr', cv.charCodeAt(0), p); continue;
      }
      var op = null; for (var k = 0; k < OPS.length; k++) if (src.startsWith(OPS[k], i)) { op = OPS[k]; break; }
      if (!op) { if ('(){}[];,.@=<>!~?:+-*/&|^%'.indexOf(c) < 0) throw JErr("ký tự không hợp lệ '" + c + "'", line); op = c; }
      i += op.length; push('op', op, p);
    }
    toks.push({ t: 'eof', v: '<EOF>', l: line, p: n, e: n });
    return toks;
  }
  // ───────── Parser ─────────
  var PRIM = Object.assign(Object.create(null), { int: 1, long: 1, double: 1, float: 1, boolean: 1, char: 1, byte: 1, short: 1, void: 1 });
  var MODS = Object.assign(Object.create(null), { public: 1, private: 1, protected: 1, static: 1, final: 1, abstract: 1, native: 1, synchronized: 1, transient: 1, volatile: 1, strictfp: 1, default: 1, sealed: 1, 'non-sealed': 1 });
  function parse(src) {
    var T = lex(src), pos = 0;
    function peek(k) { return T[Math.min(pos + (k || 0), T.length - 1)]; }
    function next() { return T[pos < T.length - 1 ? pos++ : pos]; }
    function is(v, k) { var t = peek(k); return (t.t === 'op' || t.t === 'kw') && t.v === v; }
    function isId(v, k) { var t = peek(k); return t.t === 'id' && (v === undefined || t.v === v); }
    function accept(v) { if (is(v)) { next(); return true; } return false; }
    function fail(m) { var t = peek(); throw JErr(m + " (gặp '" + (t.t === 'eof' ? 'hết file' : String(t.v)) + "')", t.l); }
    function expect(v) { if (!is(v)) fail("thiếu '" + v + "'"); return next(); }
    function ident() { var t = peek(); if (t.t !== 'id') fail('cần tên định danh'); next(); return t.v; }
    function skipAnno() { while (is('@') && !is('interface', 1)) { next(); ident(); while (accept('.')) ident(); if (is('(')) { var d = 0; do { if (is('(')) d++; if (is(')')) d--; next(); } while (d > 0 && peek().t !== 'eof'); } } }
    function mods() { var m = {}; for (; ;) { skipAnno(); var t = peek(); if ((t.t === 'kw' || t.t === 'id') && MODS[t.v] && !(t.v === 'default' && (is(':', 1) || is('->', 1))) && !(t.t === 'id' && !(isId('sealed') || isId('non') ) && false)) { if (t.t === 'id' && t.v === 'sealed' && !(peek(1).v === 'class' || peek(1).v === 'interface' || peek(1).v === 'abstract' || MODS[peek(1).v])) break; m[t.v] = 1; next(); } else if (isId('non') && is('-', 1) && isId('sealed', 2)) { next(); next(); next(); } else break; } return m; }
    // kiểu
    // Record pattern: Point(int x, var y, Inner(String s)) — gọi sau khi đã đọc type, đang ở '('
    function recPatRest(ty) {
      expect('('); var subs = [];
      if (!is(')')) do { mods(); var st = type(); if (is('(')) subs.push({ ty: st, rp: recPatRest(st) }); else subs.push({ ty: st, bind: ident() }); } while (accept(','));
      expect(')'); if (peek().t === 'id' && !isId('when')) ident();
      return { ty: ty, subs: subs };
    }
    function typeArgs() { var a = []; expect('<'); if (accept('>')) return a; do { skipAnno(); if (accept('?')) { if (accept('extends') || accept('super')) a.push(type()); else a.push({ n: 'Object', d: 0 }); } else a.push(type()); } while (accept(',')); expect('>'); return a; }
    function type(noArr) {
      skipAnno(); var t = peek(), n, args = null;
      if (t.t === 'kw' && PRIM[t.v]) { next(); n = t.v; }
      else if (t.t === 'id') { n = ident(); if (is('<')) args = typeArgs(); while (is('.') && peek(1).t === 'id') { next(); n = ident(); if (is('<')) args = typeArgs(); } }
      else fail('cần kiểu dữ liệu');
      var d = 0; if (!noArr) while (is('[') && is(']', 1)) { next(); next(); d++; }
      return { n: n, a: args, d: d };
    }
    function tryP(f) { var s = pos; try { var r0 = f(); if (r0 === null || r0 === undefined) pos = s; return r0; } catch (e) { if (e && e.javaLine !== undefined) { pos = s; return null; } throw e; } }
    // khai báo
    function compilationUnit() {
      var types = [];
      skipAnno(); if (is('package')) { while (!is(';')) next(); next(); }
      while (is('import')) { while (!is(';')) next(); next(); }
      while (peek().t !== 'eof') { if (accept(';')) continue; types.push(typeDecl(mods())); }
      return types;
    }
    function typeDecl(m) {
      var t = peek(), line = t.l;
      if (accept('class')) { var c = { k: 'class', name: ident(), mods: m, line: line, impl: [], members: [], ext: null, tp: [] }; if (is('<')) c.tp = tparams(); if (accept('extends')) c.ext = type(); if (accept('implements')) do c.impl.push(type()); while (accept(',')); if (isId('permits')) { next(); do type(); while (accept(',')); } c.members = classBody(c); return c; }
      if (accept('interface')) { var i = { k: 'interface', name: ident(), mods: m, line: line, impl: [], members: [], ext: null, tp: [] }; if (is('<')) i.tp = tparams(); if (accept('extends')) do i.impl.push(type()); while (accept(',')); if (isId('permits')) { next(); do type(); while (accept(',')); } i.members = classBody(i); return i; }
      if (is('@') && is('interface', 1)) { next(); next(); var an = { k: 'interface', name: ident(), mods: m, impl: [], members: [], tp: [] }; expect('{'); var dd = 1; while (dd > 0) { if (is('{')) dd++; if (is('}')) dd--; next(); } return an; }
      if (accept('enum')) { var e = { k: 'enum', name: ident(), mods: m, line: line, impl: [], members: [], ext: null, consts: [], tp: [] }; if (accept('implements')) do e.impl.push(type()); while (accept(',')); enumBody(e); return e; }
      if (isId('record') && peek(1).t === 'id') { next(); var r = { k: 'record', name: ident(), mods: m, line: line, impl: [], members: [], ext: null, tp: [], comps: [] }; if (is('<')) r.tp = tparams(); expect('('); if (!is(')')) do { skipAnno(); var pt = type(); r.comps.push({ type: pt, name: ident() }); } while (accept(',')); expect(')'); if (accept('implements')) do r.impl.push(type()); while (accept(',')); r.members = classBody(r); return r; }
      fail('cần khai báo class/interface/enum/record');
    }
    function tparams() { var a = []; expect('<'); do { skipAnno(); a.push(ident()); if (accept('extends')) { type(); while (accept('&')) type(); } } while (accept(',')); expect('>'); return a; }
    function enumBody(e) {
      expect('{');
      while (!is(';') && !is('}')) { skipAnno(); var nm = ident(), args = []; if (is('(')) args = arguments_(); var body = null; if (is('{')) body = classBody({ k: 'class', name: '', members: [] }); e.consts.push({ name: nm, args: args, body: body, line: peek().l }); if (!accept(',')) break; }
      if (accept(';')) { while (!is('}')) { var mm = member(e); if (mm) e.members.push(mm); } }
      expect('}');
    }
    function classBody(owner) { expect('{'); var ms = []; while (!is('}')) { if (peek().t === 'eof') fail("thiếu '}'"); var m = member(owner); if (m) ms.push(m); } expect('}'); return ms; }
    function params() {
      expect('('); var ps = []; if (!is(')')) do { mods(); var t = type(), va = false; if (accept('...')) { va = true; t = { n: t.n, a: t.a, d: t.d + 1 }; } var nm = ident(); var d = 0; while (is('[')) { next(); expect(']'); d++; } if (d) t = { n: t.n, a: t.a, d: t.d + d }; ps.push({ type: t, name: nm, va: va }); } while (accept(','));
      expect(')'); return ps;
    }
    function member(owner) {
      if (accept(';')) return null;
      var line = peek().l, m = mods();
      if (is('{')) return { k: 'init', static: !!m.static, body: block(), line: line };
      if (is('class') || is('interface') || is('enum') || (is('@') && is('interface', 1)) || (isId('record') && peek(1).t === 'id' && (is('(', 2) || is('<', 2)))) { var td = typeDecl(m); td.k2 = 'nested'; return td; }
      var tps = null; if (is('<')) tps = tparams();
      if (peek().t === 'id' && peek().v === owner.name && is('(', 1)) { // constructor
        next(); var ps = params(); if (accept('throws')) do type(); while (accept(',')); return { k: 'ctor', mods: m, params: ps, body: block(), line: line };
      }
      if (owner.k === 'record' && peek().t === 'id' && peek().v === owner.name && is('{', 1)) { next(); return { k: 'ctor', compact: true, mods: m, params: null, body: block(), line: line }; }
      var ty = type(), nm = ident();
      if (is('(')) {
        var ps2 = params(), d = 0; while (is('[')) { next(); expect(']'); d++; } if (d) ty = { n: ty.n, a: ty.a, d: ty.d + d };
        if (accept('throws')) do type(); while (accept(','));
        var body = null; if (is('{')) body = block(); else { if (accept('default')) { expr(); } expect(';'); }
        var isStatic = !!m.static; var abstract = !body;
        if (owner.k === 'interface' && body && !m.static) m.default = 1;
        return { k: 'method', mods: m, ret: ty, name: nm, params: ps2, body: body, abstract: abstract, static: isStatic, tp: tps || [], line: line };
      }
      var fs = []; for (; ;) { var fty = ty, d2 = 0; while (is('[')) { next(); expect(']'); d2++; } if (d2) fty = { n: ty.n, a: ty.a, d: ty.d + d2 }; var init = null; if (accept('=')) init = is('{') ? arrayLit() : expr(); fs.push({ name: nm, type: fty, init: init }); if (accept(',')) { nm = ident(); continue; } break; }
      expect(';');
      return { k: 'field', mods: m, fields: fs, static: !!m.static || owner.k === 'interface', line: line };
    }
    // câu lệnh
    function block() { var line = peek().l; expect('{'); var ss = []; while (!is('}')) { if (peek().t === 'eof') fail("thiếu '}'"); ss.push(stmt()); } expect('}'); return { k: 'block', body: ss, line: line }; }
    function isLocalDecl() {
      var t = peek();
      if (t.t === 'kw' && PRIM[t.v] && t.v !== 'void') return true;
      if (t.t === 'kw' && t.v === 'final') return true;
      if (is('@')) return true;
      if (t.t !== 'id') return false;
      if (t.v === 'var' && peek(1).t === 'id') return true;
      var s = pos, ok = false;
      try { type(); ok = peek().t === 'id' && (is('=', 1) || is(';', 1) || is(',', 1) || is('[', 1) || is(':', 1)); } catch (e) { if (!(e && e.javaLine !== undefined)) throw e; }
      pos = s; return ok;
    }
    function localDecl(noSemi) {
      var line = peek().l, fin = peek().t === 'kw' && peek().v === 'final'; mods(); var ty = type(), ds = [];
      do { var nm = ident(), d = 0; while (is('[')) { next(); expect(']'); d++; } var vt = d ? { n: ty.n, a: ty.a, d: ty.d + d } : ty, init = null; if (accept('=')) init = is('{') ? arrayLit() : expr(); ds.push({ name: nm, type: vt, init: init }); } while (accept(','));
      if (!noSemi) expect(';'); return { k: 'local', decls: ds, line: line, fin: fin };
    }
    function stmt() {
      var t = peek(), line = t.l;
      if (t.t === 'op') { if (t.v === '{') return block(); if (t.v === ';') { next(); return { k: 'empty' }; } }
      if (t.t === 'id' && is(':', 1) && !is('::', 1)) { var lb = ident(); next(); return { k: 'labeled', label: lb, body: stmt(), line: line }; }
      if (t.t === 'kw') switch (t.v) {
        case 'if': { next(); expect('('); var c = expr(); expect(')'); var a = stmt(), b = null; if (accept('else')) b = stmt(); return { k: 'if', c: c, a: a, b: b, line: line }; }
        case 'while': { next(); expect('('); var wc = expr(); expect(')'); return { k: 'while', c: wc, body: stmt(), line: line }; }
        case 'do': { next(); var db = stmt(); expect('while'); expect('('); var dc = expr(); expect(')'); expect(';'); return { k: 'do', c: dc, body: db, line: line }; }
        case 'for': return forStmt();
        case 'return': { next(); var re = null; if (!is(';')) re = expr(); expect(';'); return { k: 'return', e: re, line: line }; }
        case 'break': { next(); var bl = null; if (peek().t === 'id') bl = ident(); expect(';'); return { k: 'break', label: bl, line: line }; }
        case 'continue': { next(); var cl = null; if (peek().t === 'id') cl = ident(); expect(';'); return { k: 'continue', label: cl, line: line }; }
        case 'throw': { next(); var te = expr(); expect(';'); return { k: 'throw', e: te, line: line }; }
        case 'try': return tryStmt();
        case 'switch': { var sw = switchNode(); if (sw.arrowExpr && !is(';', 0)) { } return { k: 'switchStmt', sw: sw, line: line }; }
        case 'synchronized': { next(); expect('('); expr(); expect(')'); return block(); }
        case 'assert': { next(); var ae = expr(); var am = null; if (accept(':')) am = expr(); expect(';'); return { k: 'assert', c: ae, m: am, line: line }; }
        case 'class': case 'interface': case 'enum': case 'abstract': case 'static': { var td = typeDecl(mods()); return { k: 'localClass', decl: td, line: line }; }
        case 'final': { if (is('class', 1) || is('abstract', 1)) { var td2 = typeDecl(mods()); return { k: 'localClass', decl: td2, line: line }; } }
      }
      if (t.t === 'id' && t.v === 'record' && peek(1).t === 'id' && (is('(', 2) || is('<', 2))) { return { k: 'localClass', decl: typeDecl({}), line: line }; }
      if (t.t === 'id' && t.v === 'yield' && !is('=', 1) && !is('.', 1) && !is('(', 1) && !is('++', 1) && !is('--', 1)) { next(); var ye = expr(); expect(';'); return { k: 'yield', e: ye, line: line }; }
      if (isLocalDecl()) return localDecl();
      var e = expr(); expect(';'); return { k: 'expr', e: e, line: line };
    }
    function forStmt() {
      var line = peek().l; expect('for'); expect('(');
      if (isLocalDecl()) {
        var s = pos; mods(); var ty = type(); if (peek().t === 'id' && is(':', 1)) { var nm = ident(); next(); var it = expr(); expect(')'); return { k: 'foreach', type: ty, name: nm, it: it, body: stmt(), line: line }; }
        pos = s; var init = localDecl(true); expect(';'); return forRest([init], line);
      }
      var inits = []; if (!is(';')) do inits.push({ k: 'expr', e: expr() }); while (accept(',')); expect(';'); return forRest(inits, line);
    }
    function forRest(inits, line) { var c = null; if (!is(';')) c = expr(); expect(';'); var ups = []; if (!is(')')) do ups.push(expr()); while (accept(',')); expect(')'); return { k: 'for', init: inits, c: c, up: ups, body: stmt(), line: line }; }
    function tryStmt() {
      var line = peek().l; expect('try'); var res = [];
      if (accept('(')) { while (!is(')')) { if (isLocalDecl()) { var l = localDecl(true); res.push(l); } else res.push({ k: 'expr', e: expr() }); if (!accept(';')) break; } expect(')'); }
      var body = block(), cs = [], fin = null;
      while (is('catch')) { next(); expect('('); mods(); var ts = [type()]; while (accept('|')) ts.push(type()); var nm = ident(); expect(')'); cs.push({ types: ts, name: nm, body: block() }); }
      if (accept('finally')) fin = block();
      if (!cs.length && !fin && !res.length) fail("thiếu 'catch' hoặc 'finally'");
      return { k: 'try', res: res, body: body, catches: cs, fin: fin, line: line };
    }
    var inCaseLabel = false;
    function switchNode() {
      var line = peek().l; expect('switch'); expect('('); var sel = expr(); expect(')'); expect('{'); var cases = [], arrow = false;
      while (!is('}')) {
        var c = { labels: [], isDefault: false, body: [], guard: null, line: peek().l, pat: null };
        if (accept('default')) c.isDefault = true;
        else { expect('case'); do { if (is('default')) { next(); c.isDefault = true; continue; } if (is('null')) { next(); c.labels.push({ k: 'lit', v: null, ty: 'null' }); continue; } var pt = tryP(function () { var ty = type(); if (is('(')) return { type: ty, rp: recPatRest(ty) }; if (peek().t === 'id' && !is('->') && !is(':')) { var bn = ident(); return { type: ty, bind: bn }; } if (is('(') && false) return null; return null; }); if (pt) { c.pat = pt; } else { inCaseLabel = true; try { c.labels.push(ternary()); } finally { inCaseLabel = false; } } } while (accept(',')); if (isId('when')) { next(); inCaseLabel = true; try { c.guard = expr(); } finally { inCaseLabel = false; } } }
        if (accept('->')) { arrow = true; c.arrow = true; if (is('{')) c.body = [block()]; else if (is('throw')) c.body = [stmt()]; else { var ex = expr(); expect(';'); c.body = [{ k: 'arrowExpr', e: ex }]; } }
        else { expect(':'); while (!is('case') && !is('default') && !is('}')) c.body.push(stmt()); if (is('default') && is('->', 1)) { } }
        cases.push(c);
      }
      expect('}'); return { k: 'switch', sel: sel, cases: cases, arrow: arrow, line: line };
    }
    // biểu thức
    function arguments_() { expect('('); var a = []; if (!is(')')) do a.push(expr()); while (accept(',')); expect(')'); return a; }
    function arrayLit() { var line = peek().l; expect('{'); var es = []; while (!is('}')) { es.push(is('{') ? arrayLit() : expr()); if (!accept(',')) break; } expect('}'); return { k: 'arrlit', elems: es, line: line }; }
    function expr() { return assignment(); }
    var ASSIGN = { '=': 1, '+=': 1, '-=': 1, '*=': 1, '/=': 1, '%=': 1, '&=': 1, '|=': 1, '^=': 1, '<<=': 1, '>>=': 1, '>>>=': 1 };
    function gtOp() { // gộp các '>' liền kề thành >>, >>>, >>=, >>>=
      var t = peek(); if (t.t !== 'op' || t.v !== '>') return null;
      var s = '>', k = 1; while (peek(k).t === 'op' && peek(k).p === peek(k - 1).e && (peek(k).v === '>' || peek(k).v === '>=') && s.length < 3) { s += peek(k).v; k++; if (peek(k - 1).v === '>=') break; }
      return { s: s, n: k };
    }
    function assignment() {
      var line = peek().l, l = ternary(); var t = peek();
      var op = null, cnt = 1; if (t.t === 'op' && ASSIGN[t.v]) op = t.v; else { var g = gtOp(); if (g && (g.s === '>>=' || g.s === '>>>=' || (g.s === '>>' && false))) { op = g.s; cnt = g.n; } }
      if (op) { for (var i = 0; i < cnt; i++) next(); var r = is('{') ? arrayLit() : assignment(); return { k: 'assign', op: op, l: l, r: r, line: line }; }
      return l;
    }
    function ternary() { var line = peek().l, c = binary(0); if (is('?')) { next(); var a = is('->', 1) || false ? null : ternaryOrLambda(); expect(':'); var b = ternaryOrLambda(); return { k: 'cond', c: c, a: a, b: b, line: line }; } return c; }
    function ternaryOrLambda() { return lambdaAhead() ? lambda() : ternary(); }
    var PREC = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, 'instanceof': 7, '<<': 8, '>>': 8, '>>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
    function binary(minP) {
      var l = unary();
      for (; ;) {
        var t = peek(), op, cnt = 1, line = t.l;
        if (t.t === 'kw' && t.v === 'instanceof') op = 'instanceof';
        else if (t.t === 'op') { if (t.v === '>') { var g = gtOp(); if (!g) break; if (g.s === '>>=' || g.s === '>>>=' || g.s[g.s.length - 1] === '=' && g.s !== '>=') break; op = g.s; cnt = g.n; if (op === '>=') { } } else op = t.v; } else break;
        var p = PREC[op]; if (!p || p <= minP - 1 + (0) && p < minP) break; if (p < minP) break;
        if (op === 'instanceof') { next(); mods(); var ty = type(), bind = null, rp = null; if (is('(')) rp = recPatRest(ty); else if (peek().t === 'id' && !(isId('when'))) bind = ident(); l = { k: 'inst', e: l, ty: ty, bind: bind, rp: rp, line: line }; continue; }
        for (var i = 0; i < cnt; i++) next();
        var r = binary(p + 1); l = { k: 'bin', op: op, l: l, r: r, line: line };
      }
      return l;
    }
    function lambdaAhead() {
      if (peek().t === 'id' && is('->', 1)) return true;
      if (!is('(')) return false; var d = 0, k = 0; for (; ;) { var t = peek(k); if (t.t === 'eof') return false; if (t.t === 'op' && t.v === '(') d++; else if (t.t === 'op' && t.v === ')') { d--; if (d === 0) break; } k++; } return is('->', k + 1);
    }
    function lambda() {
      var line = peek().l, ps = [];
      if (peek().t === 'id') ps.push({ name: ident() });
      else { expect('('); if (!is(')')) do { mods(); if (peek().t === 'id' && (is(',', 1) || is(')', 1))) ps.push({ name: ident() }); else { var ty = type(); ps.push({ type: ty.n === 'var' ? null : ty, name: ident() }); } } while (accept(',')); expect(')'); }
      expect('->'); var body = is('{') ? block() : expr(); return { k: 'lambda', params: ps, body: body, line: line };
    }
    function unary() {
      var t = peek(), line = t.l;
      if (t.t === 'op') {
        if (t.v === '+' || t.v === '-' || t.v === '!' || t.v === '~') { next(); if (t.v === '-' && peek().t === 'num' && !is('.', 1)) { var nt = peek(); if (nt.ty === 'int' && nt.v === 2147483648n || nt.ty === 'long' && nt.v === 9223372036854775808n) { next(); return postfix({ k: 'lit', v: -nt.v, ty: nt.ty, line: line }); } } return { k: 'un', op: t.v, e: unary(), line: line }; }
        if (t.v === '++' || t.v === '--') { next(); return { k: 'pre', op: t.v, e: unary(), line: line }; }
        if (t.v === '(') {
          if (lambdaAhead()) return lambda();
          var cast = tryP(function () { next(); var ty = type(); var extra = []; while (accept('&')) extra.push(type()); expect(')'); var n = peek(); var ok; if (PRIM[ty.n] && ty.d === 0) ok = !(n.t === 'op' && (n.v === ')' || n.v === ';' || n.v === ',' || n.v === '.')) ; else ok = n.t === 'id' || n.t === 'str' || n.t === 'chr' || n.t === 'num' || (n.t === 'kw' && (n.v === 'this' || n.v === 'new' || n.v === 'super' || n.v === 'true' || n.v === 'false' || n.v === 'null' || n.v === 'switch' || PRIM[n.v])) || (n.t === 'op' && (n.v === '(' || n.v === '!' || n.v === '~')); if (!ok) fail('không phải ép kiểu'); return ty; });
          if (cast) { var e = lambdaAhead() ? lambda() : unary(); return { k: 'cast', ty: cast, e: e, line: line }; }
        }
      }
      return postfix(primary());
    }
    function postfix(e) {
      for (; ;) {
        var t = peek(), line = t.l;
        if (t.t === 'op') {
          if (t.v === '.') {
            next(); if (is('<')) typeArgs();
            if (is('new')) { next(); var nt = type(true); var args = arguments_(); var body = null; if (is('{')) body = classBody({ k: 'class', name: '', members: [] }); e = { k: 'new', ty: nt, args: args, body: body, outer: e, line: line }; continue; }
            if (is('this')) { next(); e = { k: 'outerThis', o: e, line: line }; continue; }
            if (is('class')) { next(); e = { k: 'classlit', ty: e, line: line }; continue; }
            var nm = peek().t === 'kw' && is('super') ? (next(), 'super') : ident();
            if (nm === 'super' && is('.')) { next(); if (is('<')) typeArgs(); var smn = ident(); e = { k: 'call', o: { k: 'super', iface: e }, n: smn, args: arguments_(), line: line }; continue; }
            if (is('(')) e = { k: 'call', o: e, n: nm, args: arguments_(), line: line }; else e = { k: 'field', o: e, n: nm, line: line };
            continue;
          }
          if (t.v === '[') { next(); var i = expr(); expect(']'); e = { k: 'idx', o: e, i: i, line: line }; continue; }
          if (t.v === '++' || t.v === '--') { next(); e = { k: 'post', op: t.v, e: e, line: line }; continue; }
          if (t.v === '::') { next(); var mn = is('new') ? (next(), 'new') : ident(); e = { k: 'mref', o: e, n: mn, line: line }; continue; }
        }
        break;
      }
      return e;
    }
    function primary() {
      var t = peek(), line = t.l;
      switch (t.t) {
        case 'num': next(); return { k: 'lit', v: t.v, ty: t.ty, line: line };
        case 'str': next(); return { k: 'lit', v: t.v, ty: 'String', line: line };
        case 'chr': next(); return { k: 'lit', v: t.v, ty: 'char', line: line };
        case 'id': {
          if (is('->', 1) && !inCaseLabel) return lambda();
          next(); if (is('(')) return { k: 'call', o: null, n: t.v, args: arguments_(), line: line };
          // kiểu mảng / generic dùng với :: (vd int[]::new, List<String>::new)
          if (is('[') && is(']', 1)) { var d = 0; while (is('[') && is(']', 1)) { next(); next(); d++; } if (is('::')) return { k: 'tref', ty: { n: t.v, a: null, d: d }, line: line }; if (is('.') && is('class', 1)) { next(); next(); return { k: 'classlit', ty: { n: t.v, a: null, d: d }, line: line }; } fail('biểu thức không hợp lệ'); }
          if (is('<')) { var g = tryP(function () { var a = typeArgs(); if (!is('::')) fail('x'); return a; }); if (g) return { k: 'tref', ty: { n: t.v, a: g, d: 0 }, line: line }; }
          return { k: 'name', n: t.v, line: line };
        }
        case 'kw':
          switch (t.v) {
            case 'true': next(); return { k: 'lit', v: true, ty: 'boolean', line: line };
            case 'false': next(); return { k: 'lit', v: false, ty: 'boolean', line: line };
            case 'null': next(); return { k: 'lit', v: null, ty: 'null', line: line };
            case 'this': next(); if (is('(')) return { k: 'call', o: null, n: 'this', args: arguments_(), line: line }; return { k: 'this', line: line };
            case 'super': next(); if (is('(')) return { k: 'call', o: null, n: 'super', args: arguments_(), line: line }; if (is('::')) return { k: 'super', line: line }; expect('.'); if (is('<')) typeArgs(); var nm = ident(); if (is('(')) return { k: 'call', o: { k: 'super' }, n: nm, args: arguments_(), line: line }; return { k: 'field', o: { k: 'this' }, n: nm, line: line };
            case 'new': return newExpr();
            case 'switch': { var sw = switchNode(); return { k: 'switchExpr', sw: sw, line: line }; }
            case 'int': case 'long': case 'double': case 'float': case 'boolean': case 'char': case 'byte': case 'short': case 'void': { var ty = type(); if (is('::')) return { k: 'tref', ty: ty, line: line }; if (is('.') && is('class', 1)) { next(); next(); return { k: 'classlit', ty: ty.d ? ty : { k: 'name', n: ty.n }, line: line }; } fail('biểu thức không hợp lệ'); }
          }
          break;
        case 'op':
          if (t.v === '(') { next(); var e = expr(); expect(')'); return { k: 'paren', e: e, line: line }; }
          if (t.v === '{') return arrayLit();
      }
      fail('biểu thức không hợp lệ');
    }
    function newExpr() {
      var line = peek().l; expect('new'); skipAnno(); var ty = type(true);
      if (is('[')) {
        var dims = [], extra = 0; while (is('[')) { next(); if (is(']')) { next(); extra++; } else { if (extra) fail('mảng không hợp lệ'); dims.push(expr()); expect(']'); } }
        var init = null; if (is('{')) init = arrayLit();
        return { k: 'newarr', ty: ty, dims: dims, extra: extra, init: init, line: line };
      }
      var args = arguments_(), body = null; if (is('{')) body = classBody({ k: 'class', name: '', members: [] });
      return { k: 'new', ty: ty, args: args, body: body, line: line };
    }
    return compilationUnit();
  }
  root.JavaParser = { parse: parse, lex: lex, JErr: JErr };
})(typeof window !== 'undefined' ? window : globalThis);
/* Java compiler — phần 2: kiểu, bảng JDK, phân giải lớp */
(function (root) {
  'use strict';
  var JErr = root.JavaParser.JErr;
  var DYN = { n: 'Object', a: null, d: 0, dyn: true };
  function T(n, a, d) { return { n: n, a: a || null, d: d || 0 }; }
  var INT = T('int'), LONG = T('long'), DBL = T('double'), FLT = T('float'), BOOL = T('boolean'), CHR = T('char'), STR = T('String'), VOID = T('void'), NUL = T('null'), BYTE = T('byte'), SHORT = T('short');
  var PRIMS = { int: 1, long: 1, double: 1, float: 1, boolean: 1, char: 1, byte: 1, short: 1 };
  var BOXES = { Integer: 'int', Long: 'long', Double: 'double', Float: 'float', Short: 'short', Byte: 'byte', Character: 'char', Boolean: 'boolean' };
  var BOXOF = { int: 'Integer', long: 'Long', double: 'Double', float: 'Float', short: 'Short', byte: 'Byte', char: 'Character', boolean: 'Boolean' };
  var COLL = Object.create(null); 'List ArrayList LinkedList Set HashSet LinkedHashSet TreeSet Queue Deque ArrayDeque Stack PriorityQueue Collection Iterable Vector SortedSet NavigableSet Iterator ListIterator Optional Stream'.split(' ').forEach(function (k) { COLL[k] = 1; });
  var MAPS = Object.create(null); 'Map HashMap TreeMap LinkedHashMap SortedMap NavigableMap ConcurrentHashMap Hashtable EnumMap EnumSet'.split(' ').forEach(function (k) { MAPS[k] = 1; });
  var JDK = Object.create(null); ('CompletableFuture CompletionStage Future Executor ReentrantLock Lock Condition Semaphore CountDownLatch Pattern Matcher MatchResult LocalDate LocalTime LocalDateTime Duration Period ChronoUnit DayOfWeek Month DateTimeFormatter Object String StringBuilder StringBuffer StringJoiner Math Integer Long Double Float Short Byte Character Boolean Number System Arrays Collections Objects List ArrayList LinkedList Vector Stack Set HashSet LinkedHashSet TreeSet Map HashMap LinkedHashMap TreeMap Hashtable ConcurrentHashMap EnumMap EnumSet Queue Deque ArrayDeque PriorityQueue Collection Iterable Iterator ListIterator Optional OptionalInt OptionalDouble OptionalLong Stream IntStream LongStream DoubleStream Collectors Scanner Random ThreadLocalRandom Thread Runtime Runnable Comparable Comparator Function BiFunction Supplier Consumer BiConsumer Predicate BiPredicate UnaryOperator BinaryOperator Callable IntBinaryOperator IntUnaryOperator IntPredicate IntFunction ToIntFunction ToDoubleFunction ToLongFunction DoubleUnaryOperator DoubleBinaryOperator IntConsumer IntSupplier BooleanSupplier DoubleSupplier Entry SimpleEntry AtomicInteger AtomicLong AtomicBoolean BigInteger BigDecimal RoundingMode Constructor Field Method DataInputStream DataOutputStream ByteArrayInputStream ByteArrayOutputStream ObjectInputStream ObjectOutputStream MathContext BufferedReader InputStreamReader TimeUnit CharSequence AutoCloseable Closeable Cloneable Serializable SortedMap NavigableMap SortedSet NavigableSet Enum Record Throwable Exception Error RuntimeException IllegalArgumentException IllegalStateException ArithmeticException NullPointerException ClassCastException IndexOutOfBoundsException ArrayIndexOutOfBoundsException StringIndexOutOfBoundsException NumberFormatException UnsupportedOperationException NegativeArraySizeException ArrayStoreException CloneNotSupportedException InterruptedException StackOverflowError OutOfMemoryError AssertionError NoSuchElementException InputMismatchException EmptyStackException ConcurrentModificationException IOException FileNotFoundException UncheckedIOException TimeoutException ExecutionException').split(' ').forEach(function (k) { JDK[k] = 1; });
  var RT_EX = Object.create(null); ('CompletionException CancellationException IllegalMonitorStateException IllegalThreadStateException DateTimeException DateTimeParseException PatternSyntaxException Throwable Exception Error RuntimeException IllegalArgumentException IllegalStateException ArithmeticException NullPointerException ClassCastException IndexOutOfBoundsException ArrayIndexOutOfBoundsException StringIndexOutOfBoundsException NumberFormatException UnsupportedOperationException NegativeArraySizeException ArrayStoreException CloneNotSupportedException InterruptedException StackOverflowError OutOfMemoryError AssertionError NoSuchElementException InputMismatchException EmptyStackException ConcurrentModificationException IOException FileNotFoundException UncheckedIOException TimeoutException ExecutionException').split(' ').forEach(function (k) { RT_EX[k] = 1; });
  var STATIC_ONLY = { Math: 1, Arrays: 1, Collections: 1, Objects: 1, Collectors: 1, System: 1, Integer: 1, Long: 1, Double: 1, Float: 1, Short: 1, Byte: 1, Character: 1, Boolean: 1, String: 1, Thread: 1, Runtime: 1, List: 1, Set: 1, Map: 1, Optional: 1, Stream: 1, IntStream: 1, LongStream: 1, DoubleStream: 1, Comparator: 1, Function: 1, ThreadLocalRandom: 1, TimeUnit: 1, EnumSet: 1, EnumMap: 1 };
  var JS_GLOBALS = { Math: 1, String: 1, Number: 1, BigInt: 1, Array: 1, Object: 1, Symbol: 1, Error: 1, Function: 1, Date: 1, JSON: 1, Map: 1, Set: 1, Promise: 1, Boolean: 1, RegExp: 1, Infinity: 1, NaN: 1, undefined: 1, Int32Array: 1, Float64Array: 1, DataView: 1, ArrayBuffer: 1, RangeError: 1, TypeError: 1, Proxy: 1, Reflect: 1, performance: 1, console: 1, window: 1, globalThis: 1 };
  var JS_RESERVED = { function: 1, var: 1, let: 1, delete: 1, in: 1, typeof: 1, with: 1, yield: 1, await: 1, export: 1, debugger: 1, arguments: 1, eval: 1, undefined: 1, NaN: 1, Infinity: 1, async: 1, of: 0, static: 1, null: 1, true: 1, false: 1, enum: 1, implements: 1, package: 1, interface: 1, protected: 1, public: 1, private: 1 };
  var NOMANGLE = { toString: 1, equals: 1, hashCode: 1, compareTo: 1, compare: 1, run: 1, apply: 1, accept: 1, test: 1, get: 1, iterator: 1, hasNext: 1, next: 1, close: 1, getMessage: 1, call: 1, main: 1, getClass: 1, size: 1, length: 1, charAt: 1 };
  function prim(t) { return t && t.d === 0 && !!PRIMS[t.n]; }
  function isStr(t) { return t && t.d === 0 && t.n === 'String'; }
  function boxed(t) { return t && t.d === 0 && !!BOXES[t.n]; }
  function unbox(t) { return boxed(t) ? T(BOXES[t.n]) : t; }
  function boxT(t) { return prim(t) ? T(BOXOF[t.n]) : t; }
  function isNumT(t) { t = unbox(t); return prim(t) && t.n !== 'boolean'; }
  function isIntLike(t) { return t.d === 0 && (t.n === 'int' || t.n === 'short' || t.n === 'byte' || t.n === 'char'); }
  function same(a, b) { return a.n === b.n && a.d === b.d; }
  function promote(a, b) { a = unbox(a); b = unbox(b); if (a.n === 'double' || b.n === 'double') return DBL; if (a.n === 'float' || b.n === 'float') return FLT; if (a.n === 'long' || b.n === 'long') return LONG; return INT; }
  function elemT(t, i) { return t && t.a && t.a[i || 0] ? t.a[i || 0] : DYN; }
  function arrOf(t, k) { return T(t.n, t.a, t.d + (k === undefined ? 1 : k)); }
  function compT(t) { return t.d > 0 ? T(t.n, t.a, t.d - 1) : DYN; }
  function typeName(t) { return t.n + '[]'.repeat(t.d); }
  function defVal(t) { if (t.d > 0) return 'null'; switch (t.n) { case 'long': return '0n'; case 'boolean': return 'false'; case 'int': case 'short': case 'byte': case 'char': case 'double': case 'float': return '0'; } return 'null'; }
  function sigOf(t) { return t.n + 'A'.repeat(t.d); }
  function jsId(n) { return JS_RESERVED[n] ? n + '$' : n; }
  // bảng kiểu trả về của hàm JDK
  var M_INT = 'length size indexOf lastIndexOf compareTo compareToIgnoreCase compare hashCode ordinal intValue nextInt getAsInt codePointAt nextIndex previousIndex search capacity numberOfTrailingZeros bitCount'.split(' ');
  var M_BOOL = 'equals equalsIgnoreCase isEmpty contains startsWith endsWith containsKey containsValue hasNext hasNextInt hasNextLine hasNextDouble hasNextLong isPresent matches isBlank anyMatch allMatch noneMatch addAll removeAll retainAll removeIf containsAll offer offerFirst offerLast isNaN isInfinite nextBoolean test empty contentEquals hasPrevious isAlive'.split(' ');
  var M_STR = 'toString substring trim toUpperCase toLowerCase concat replace replaceAll replaceFirst repeat strip stripLeading stripTrailing name getMessage getLocalizedMessage getName getSimpleName nextLine readLine intern formatted'.split(' ');
  var MI = {}, MB = {}, MS = {}; M_INT.forEach(function (k) { MI[k] = 1; }); M_BOOL.forEach(function (k) { MB[k] = 1; }); M_STR.forEach(function (k) { MS[k] = 1; });
  function jret(rt, name, ats) {
    var n = rt && rt.d === 0 ? rt.n : '', nargs = ats.length;
    if (rt && rt.d > 0) { if (name === 'clone') return rt; if (name === 'length') return INT; return DYN; }
    if (n === 'String' || n === 'StringBuilder' || n === 'StringBuffer' || n === 'CharSequence') { if (name === 'charAt') return CHR; if (name === 'split') return T('String', null, 1); if (name === 'toCharArray') return T('char', null, 1); if (name === 'chars') return T('IntStream'); if (name === 'append' || name === 'insert' || name === 'reverse' || name === 'delete' || name === 'deleteCharAt' || name === 'replace' && n !== 'String') return rt; if (name === 'lines') return T('Stream', [STR]); if (name === 'getBytes') return T('byte', null, 1); if (name === 'isEmpty' || name === 'equals' || name === 'startsWith' || name === 'endsWith' || name === 'contains' || name === 'matches') return BOOL; if (name === 'hashCode' || name === 'length' || name === 'indexOf' || name === 'lastIndexOf' || name === 'compareTo' || name === 'compareToIgnoreCase' || name === 'codePointAt') return INT; if (MS[name] || name === 'substring') return STR; if (MB[name]) return BOOL; }
    if (n === 'Scanner') { if (name === 'next' || name === 'nextLine') return STR; if (name === 'nextInt' || name === 'nextShort' || name === 'nextByte') return INT; if (name === 'nextDouble') return DBL; if (name === 'nextFloat') return FLT; if (name === 'nextLong') return LONG; if (name === 'nextBoolean' || name.indexOf('hasNext') === 0) return BOOL; }
    if (n === 'BufferedReader') { if (name === 'readLine') return STR; if (name === 'read') return INT; }
    if (n === 'Random' || n === 'ThreadLocalRandom') { if (name === 'nextInt') return INT; if (name === 'nextDouble' || name === 'nextGaussian') return DBL; if (name === 'nextLong') return LONG; if (name === 'nextBoolean') return BOOL; if (name === 'nextFloat') return FLT; }
    if (n === 'AtomicInteger') { if (name === 'set') return VOID; if (name === 'compareAndSet') return BOOL; return INT; } if (n === 'AtomicLong') { if (name === 'set') return VOID; if (name === 'compareAndSet') return BOOL; return LONG; } if (n === 'AtomicBoolean') return name === 'set' ? VOID : BOOL;
    if (n === 'Thread') { if (name === 'getName') return STR; }
    if (n === 'Entry') { if (name === 'getKey') return elemT(rt, 0); if (name === 'getValue' || name === 'setValue') return elemT(rt, 1); }
    if (n === 'Stream' || n === 'IntStream' || n === 'LongStream' || n === 'DoubleStream') {
      var E = n === 'Stream' ? elemT(rt, 0) : n === 'IntStream' ? T('Integer') : n === 'LongStream' ? T('Long') : T('Double');
      switch (name) {
        case 'filter': case 'sorted': case 'distinct': case 'limit': case 'skip': case 'peek': case 'takeWhile': case 'dropWhile': case 'parallel': case 'sequential': return rt;
        case 'mapToInt': case 'chars': return T('IntStream'); case 'mapToLong': case 'asLongStream': return T('LongStream'); case 'mapToDouble': case 'asDoubleStream': return T('DoubleStream');
        case 'boxed': case 'mapToObj': case 'map': case 'flatMap': return T('Stream', [E]);
        case 'count': return LONG; case 'anyMatch': case 'allMatch': case 'noneMatch': return BOOL;
        case 'toList': return T('List', [E]); case 'toArray': return n === 'IntStream' ? T('int', null, 1) : n === 'DoubleStream' ? T('double', null, 1) : n === 'LongStream' ? T('long', null, 1) : T('Object', null, 1);
        case 'sum': return n === 'IntStream' ? INT : n === 'LongStream' ? LONG : DYN;
        case 'average': return T('OptionalDouble');
        case 'findFirst': case 'findAny': case 'max': case 'min': case 'reduce': if (nargs === 2 && name === 'reduce') return E; return n === 'IntStream' ? T('OptionalInt') : n === 'LongStream' ? T('OptionalLong') : n === 'DoubleStream' ? T('OptionalDouble') : T('Optional', [E]);
        case 'forEach': case 'forEachOrdered': return VOID;
      }
      return DYN;
    }
    if (n === 'Optional' || n === 'OptionalInt' || n === 'OptionalDouble' || n === 'OptionalLong') {
      var oe = n === 'OptionalInt' ? INT : n === 'OptionalLong' ? LONG : n === 'OptionalDouble' ? DYN : elemT(rt, 0);
      switch (name) { case 'get': case 'getAsInt': case 'getAsLong': case 'orElse': case 'orElseGet': case 'orElseThrow': return n === 'Optional' ? oe : n === 'OptionalDouble' ? DYN : oe; case 'getAsDouble': return DYN; case 'isPresent': case 'isEmpty': return BOOL; case 'ifPresent': return VOID; case 'map': case 'flatMap': return T('Optional', [DYN]); case 'filter': return rt; }
    }
    if (COLL[n] || MAPS[n] || n === 'Entry') {
      var isM = !!MAPS[n], E2 = elemT(rt, 0), V = elemT(rt, 1);
      switch (name) {
        case 'size': case 'indexOf': case 'lastIndexOf': case 'hashCode': return INT;
        case 'isEmpty': case 'contains': case 'containsKey': case 'containsValue': case 'hasNext': case 'containsAll': case 'addAll': case 'removeAll': case 'retainAll': case 'removeIf': case 'offer': case 'offerFirst': case 'offerLast': case 'equals': case 'empty': return BOOL;
        case 'add': return nargs === 2 ? VOID : BOOL;
        case 'get': return isM ? V : E2; case 'getOrDefault': case 'putIfAbsent': case 'merge': case 'computeIfAbsent': case 'computeIfPresent': case 'compute': case 'replace': return V;
        case 'put': return V; case 'set': return E2;
        case 'remove': if (isM) return V; if (nargs === 0) return E2; if ((n === 'List' || n === 'ArrayList' || n === 'LinkedList' || n === 'Vector') && nargs === 1 && prim(ats[0]) && isIntLike(ats[0])) return E2; return BOOL;
        case 'getFirst': case 'getLast': case 'peek': case 'poll': case 'pop': case 'element': case 'first': case 'last': case 'next': case 'peekFirst': case 'peekLast': case 'pollFirst': case 'pollLast': case 'removeFirst': case 'removeLast': case 'floor': case 'ceiling': case 'lower': case 'higher': case 'previous': case 'push': return isM ? DYN : (name === 'push' && n !== 'Stack' ? VOID : E2);
        case 'firstKey': case 'lastKey': case 'floorKey': case 'ceilingKey': case 'lowerKey': case 'higherKey': return E2;
        case 'firstEntry': case 'lastEntry': case 'floorEntry': case 'ceilingEntry': case 'lowerEntry': case 'higherEntry': case 'pollFirstEntry': case 'pollLastEntry': return T('Entry', rt.a);
        case 'keySet': case 'navigableKeySet': case 'descendingKeySet': return T('Set', [E2]); case 'values': return T('Collection', [V]); case 'entrySet': return T('Set', [T('Entry', rt.a)]);
        case 'iterator': case 'descendingIterator': case 'listIterator': return T('Iterator', [E2]); case 'stream': case 'parallelStream': return T('Stream', [E2]);
        case 'subList': case 'reversed': return rt; case 'headMap': case 'tailMap': case 'subMap': case 'descendingMap': return rt; case 'headSet': case 'tailSet': case 'subSet': case 'descendingSet': return rt;
        case 'toString': return STR; case 'forEach': case 'clear': case 'sort': case 'putAll': case 'addFirst': case 'addLast': case 'replaceAll': return VOID;
        case 'toArray': return T('Object', null, 1);
      }
      return DYN;
    }
    if (n === 'Iterator') return DYN;
    switch (name) {
      case 'getClass': return T('Class'); case 'hashCode': case 'ordinal': case 'compareTo': case 'length': return INT;
      case 'equals': return BOOL; case 'toString': case 'name': case 'getMessage': case 'getSimpleName': case 'getName': return STR;
      case 'charValue': return CHR; case 'intValue': return INT; case 'longValue': return LONG; case 'doubleValue': case 'floatValue': return DBL; case 'booleanValue': return BOOL;
    }
    return DYN;
  }
  // chữ ký interface hàm JDK: [kiểu tham số...] → kiểu trả về (chỉ số = đối số kiểu của generic)
  var FI = { Function: [['0'], '1'], BiFunction: [['0', '1'], '2'], Supplier: [[], '0'], Consumer: [['0'], 'void'], BiConsumer: [['0', '1'], 'void'], Predicate: [['0'], 'boolean'], BiPredicate: [['0', '1'], 'boolean'], UnaryOperator: [['0'], '0'], BinaryOperator: [['0', '0'], '0'], Comparator: [['0', '0'], 'int'], Runnable: [[], 'void'], Callable: [[], '0'],
    IntBinaryOperator: [['int', 'int'], 'int'], IntUnaryOperator: [['int'], 'int'], IntPredicate: [['int'], 'boolean'], IntFunction: [['int'], '0'], ToIntFunction: [['0'], 'int'], ToDoubleFunction: [['0'], 'double'], ToLongFunction: [['0'], 'long'], DoubleUnaryOperator: [['double'], 'double'], DoubleBinaryOperator: [['double', 'double'], 'double'], IntConsumer: [['int'], 'void'], IntSupplier: [[], 'int'], BooleanSupplier: [[], 'boolean'], DoubleSupplier: [[], 'double'] };
  function fiSig(t) {
    var f = FI[t.n]; if (!f || t.d) return null; var res = function (s) { return PRIMS[s] ? T(s) : s === 'void' ? VOID : (s >= '0' && s <= '9') ? (t.a && t.a[+s] ? t.a[+s] : DYN) : DYN; };
    return { p: f[0].map(res), r: res(f[1]) };
  }
  // kiểu tham số của lambda truyền vào phương thức JDK trên receiver
  function lamParams(rt, name, idx, nargs) {
    if (!rt || rt.d) return null; var n = rt.n, E = elemT(rt, 0), V = elemT(rt, 1);
    if (COLL[n] || n === 'IntStream' || n === 'LongStream' || n === 'DoubleStream') {
      if (n === 'IntStream') E = INT; else if (n === 'LongStream') E = LONG; else if (n === 'DoubleStream') E = DBL;
      switch (name) { case 'forEach': case 'filter': case 'map': case 'mapToInt': case 'mapToDouble': case 'mapToLong': case 'mapToObj': case 'anyMatch': case 'allMatch': case 'noneMatch': case 'removeIf': case 'peek': case 'flatMap': case 'takeWhile': case 'dropWhile': case 'ifPresent': case 'ifPresentOrElse': case 'forEachOrdered': case 'replaceAll': return [E];
        case 'sort': case 'sorted': case 'max': case 'min': return [E, E]; case 'reduce': return nargs === 1 ? [E, E] : (idx === 1 ? [E, E] : null); }
    }
    if (MAPS[n]) { switch (name) { case 'forEach': case 'replaceAll': case 'compute': case 'computeIfPresent': return [E, V]; case 'computeIfAbsent': return [E]; case 'merge': return [V, V]; } }
    return null;
  }
  root.JavaTypes = { DYN: DYN, T: T, INT: INT, LONG: LONG, DBL: DBL, FLT: FLT, BOOL: BOOL, CHR: CHR, STR: STR, VOID: VOID, NUL: NUL, BYTE: BYTE, SHORT: SHORT, PRIMS: PRIMS, BOXES: BOXES, BOXOF: BOXOF, COLL: COLL, MAPS: MAPS, JDK: JDK, RT_EX: RT_EX, STATIC_ONLY: STATIC_ONLY, JS_GLOBALS: JS_GLOBALS, NOMANGLE: NOMANGLE,
    prim: prim, isStr: isStr, boxed: boxed, unbox: unbox, boxT: boxT, isNumT: isNumT, isIntLike: isIntLike, same: same, promote: promote, elemT: elemT, arrOf: arrOf, compT: compT, typeName: typeName, defVal: defVal, sigOf: sigOf, jsId: jsId, jret: jret, fiSig: fiSig, lamParams: lamParams };
})(typeof window !== 'undefined' ? window : globalThis);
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
