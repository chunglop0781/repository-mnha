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
