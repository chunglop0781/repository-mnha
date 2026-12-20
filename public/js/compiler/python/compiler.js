/* Python → JavaScript compiler: lexer, parser (AST), phân tích scope, sinh mã.
 * Hỗ trợ: hàm (default/*args/**kwargs/keyword-only), class (đa kế thừa, super, property, dataclass),
 * generator, comprehension, f-string, try/except/finally, with, lambda, decorator, global/nonlocal, import (module có sẵn).
 * Chưa hỗ trợ: async/await, match, metaclass, bytes, hệ thống import/stdlib đầy đủ. */
(function (root) {
  'use strict';
  function CE(msg, line, col, code) {
    var D = root.MnhaDiagnostics;
    return D ? new D.CompileError('Python', msg, line, col, code || 'E_SYNTAX') : Object.assign(new Error(msg), { line: line, column: col, language: 'Python', code: code || 'E_SYNTAX' });
  }
  var KEYWORDS = new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield']);
  var OPS3 = ['**=', '//=', '>>=', '<<=', '...'];
  var OPS2 = ['**', '//', '>>', '<<', '<=', '>=', '==', '!=', '->', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '@=', ':='];
  var OPS1 = '+-*/%@&|^~<>()[]{},:.;=';
  // ───────────────────────── lexer ─────────────────────────
  function tokenize(src, baseLine) {
    src = String(src).replace(/\r\n?/g, '\n');
    var toks = [], pos = 0, line = baseLine || 1, lineStart = 0, n = src.length, indents = [0], depth = 0, atStart = true;
    function tok(type, value, l, c, extra) { var t = { type: type, value: value, line: l, col: c }; if (extra) for (var k in extra) t[k] = extra[k]; toks.push(t); return t; }
    while (pos < n) {
      if (atStart && depth === 0) {
        var col = 0, p = pos;
        while (p < n && (src[p] === ' ' || src[p] === '\t' || src[p] === '\f')) { col = src[p] === '\t' ? (Math.floor(col / 8) + 1) * 8 : col + 1; p++; }
        if (p >= n) { pos = p; break; }
        if (src[p] === '\n') { pos = p + 1; line++; lineStart = pos; continue; }
        if (src[p] === '#') { while (p < n && src[p] !== '\n') p++; pos = p; continue; }
        if (src[p] === '\\' && src[p + 1] === '\n') { pos = p + 2; line++; lineStart = pos; continue; }
        pos = p;
        if (col > indents[indents.length - 1]) { indents.push(col); tok('INDENT', col, line, 1); }
        else if (col < indents[indents.length - 1]) {
          while (col < indents[indents.length - 1]) { indents.pop(); tok('DEDENT', col, line, 1); }
          if (col !== indents[indents.length - 1]) throw CE('IndentationError: unindent does not match any outer indentation level', line, col + 1, 'E_INDENT');
        }
        atStart = false;
      }
      var ch = src[pos], c0 = pos - lineStart + 1;
      if (ch === ' ' || ch === '\t' || ch === '\f') { pos++; continue; }
      if (ch === '#') { while (pos < n && src[pos] !== '\n') pos++; continue; }
      if (ch === '\\' && src[pos + 1] === '\n') { pos += 2; line++; lineStart = pos; continue; }
      if (ch === '\n') {
        pos++;
        if (depth > 0) { line++; lineStart = pos; continue; }
        if (toks.length && toks[toks.length - 1].type !== 'NEWLINE') tok('NEWLINE', '\n', line, c0);
        line++; lineStart = pos; atStart = true; continue;
      }
      // chuỗi (có tiền tố)
      var sm = /^([rRbBuUfF]{0,2})('''|"""|'|")/.exec(src.slice(pos, pos + 5));
      if (sm && (sm[1] === '' || /^(?:[rR][bBfF]?|[bBfF][rR]?|[uU])$/.test(sm[1]))) {
        var prefix = sm[1].toLowerCase(), q = sm[2], i = pos + sm[0].length, startLine = line, startCol = c0, body = '', closed = false;
        while (i < n) {
          var cc = src[i];
          if (cc === '\\' && i + 1 < n) { body += cc + src[i + 1]; if (src[i + 1] === '\n') { line++; lineStart = i + 2; } i += 2; continue; }
          if (src.startsWith(q, i)) { closed = true; i += q.length; break; }
          if (cc === '\n') { if (q.length === 1) throw CE('SyntaxError: unterminated string literal (detected at line ' + line + ')', startLine, startCol); line++; lineStart = i + 1; }
          body += cc; i++;
        }
        if (!closed) throw CE('SyntaxError: unterminated string literal (detected at line ' + line + ')', startLine, startCol);
        tok('STR', body, startLine, startCol, { prefix: prefix });
        pos = i; continue;
      }
      if (/[A-Za-z_\u0080-\uffff]/.test(ch)) {
        var j = pos + 1; while (j < n && /[A-Za-z0-9_\u0080-\uffff]/.test(src[j])) j++;
        var w = src.slice(pos, j); tok(KEYWORDS.has(w) ? 'KW' : 'NAME', w, line, c0); pos = j; continue;
      }
      if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[pos + 1] || ''))) {
        var m = /^(?:0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:[0-9][0-9_]*)?\.?[0-9_]*(?:[eE][+-]?[0-9_]+)?)/.exec(src.slice(pos));
        var text = m[0];
        if (/^(?:[0-9][0-9_]*\.?[0-9_]*|\.[0-9_]+)[eE]$/.test(text + (src[pos + text.length] === undefined ? '' : ''))) { /* e không hợp lệ */ }
        if (/[jJ]/.test(src[pos + text.length] || '')) throw CE('SyntaxError: số phức chưa được hỗ trợ', line, c0);
        var clean = text.replace(/_/g, '');
        var isFloat = !/^0[xXoObB]/.test(clean) && /[.eE]/.test(clean);
        tok('NUM', clean, line, c0, { isFloat: isFloat }); pos += text.length;
        if (/[A-Za-z_]/.test(src[pos] || '')) throw CE('SyntaxError: invalid decimal literal', line, c0);
        continue;
      }
      var three = src.substr(pos, 3), two = src.substr(pos, 2);
      if (OPS3.indexOf(three) >= 0) { tok('OP', three, line, c0); pos += 3; continue; }
      if (OPS2.indexOf(two) >= 0) { tok('OP', two, line, c0); pos += 2; continue; }
      if (OPS1.indexOf(ch) >= 0) {
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') { depth--; if (depth < 0) throw CE("SyntaxError: unmatched '" + ch + "'", line, c0); }
        tok('OP', ch, line, c0); pos++; continue;
      }
      if (ch === '!' || ch === '?' || ch === '$' || ch === '`') throw CE("SyntaxError: ký tự không hợp lệ '" + ch + "'", line, c0);
      throw CE("SyntaxError: ký tự không hợp lệ '" + ch + "'", line, c0);
    }
    if (depth > 0) throw CE('SyntaxError: ngoặc chưa được đóng', line, 1);
    if (toks.length && toks[toks.length - 1].type !== 'NEWLINE') tok('NEWLINE', '\n', line, 1);
    while (indents.length > 1) { indents.pop(); tok('DEDENT', 0, line, 1); }
    tok('EOF', null, line, 1);
    return toks;
  }
  // ───────────────────────── xử lý literal chuỗi ─────────────────────────
  function unescape(s, raw, line, col) {
    if (raw) return s;
    return s.replace(/\\(\n|[\\'"abfnrtv]|[0-7]{1,3}|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|N\{[^}]*\}|.)/gs, function (m, e) {
      switch (e[0]) {
        case '\n': return '';
        case '\\': return '\\'; case "'": return "'"; case '"': return '"';
        case 'a': return '\x07'; case 'b': return '\b'; case 'f': return '\f'; case 'n': return '\n'; case 'r': return '\r'; case 't': return '\t'; case 'v': return '\v';
        case 'x': if (e.length === 3) return String.fromCharCode(parseInt(e.slice(1), 16)); break;
        case 'u': if (e.length === 5) return String.fromCharCode(parseInt(e.slice(1), 16)); break;
        case 'U': if (e.length === 9) return String.fromCodePoint(parseInt(e.slice(1), 16)); break;
        case 'N': throw CE('SyntaxError: \\N{...} chưa được hỗ trợ', line, col);
      }
      if (/^[0-7]{1,3}$/.test(e)) return String.fromCharCode(parseInt(e, 8));
      return '\\' + e;
    });
  }
  // ───────────────────────── parser ─────────────────────────
  function Parser(toks) { this.toks = toks; this.i = 0; }
  var P = Parser.prototype;
  P.peek = function (o) { return this.toks[Math.min(this.i + (o || 0), this.toks.length - 1)]; };
  P.next = function () { var t = this.toks[this.i]; if (this.i < this.toks.length - 1) this.i++; return t; };
  P.isOp = function (v, o) { var t = this.peek(o); return t.type === 'OP' && t.value === v; };
  P.isKw = function (v, o) { var t = this.peek(o); return t.type === 'KW' && t.value === v; };
  P.acceptOp = function (v) { if (this.isOp(v)) { this.next(); return true; } return false; };
  P.acceptKw = function (v) { if (this.isKw(v)) { this.next(); return true; } return false; };
  P.err = function (msg, t) { t = t || this.peek(); return CE(msg, t.line, t.col); };
  P.unexpected = function (t) { t = t || this.peek(); if (t.type === 'EOF') return this.err('SyntaxError: kết thúc tệp bất ngờ', t); if (t.type === 'NEWLINE') return this.err('SyntaxError: câu lệnh chưa hoàn chỉnh', t); if (t.type === 'INDENT') return this.err('IndentationError: unexpected indent', t); return this.err("SyntaxError: token không hợp lệ '" + (t.type === 'STR' ? 'chuỗi' : t.value) + "'", t); };
  P.expectOp = function (v) { if (!this.isOp(v)) throw this.unexpected(); return this.next(); };
  P.expectKw = function (v) { if (!this.isKw(v)) throw this.unexpected(); return this.next(); };
  P.expectName = function () { var t = this.peek(); if (t.type !== 'NAME') throw this.unexpected(); return this.next().value; };
  P.node = function (type, t, props) { var o = { type: type, line: t.line, col: t.col }; for (var k in props) o[k] = props[k]; return o; };
  P.parseModule = function () {
    var body = [];
    while (this.peek().type !== 'EOF') { if (this.peek().type === 'NEWLINE') { this.next(); continue; } this.parseStatement(body); }
    return body;
  };
  P.parseBlock = function () {
    // sau ':' → hoặc simple_stmt cùng dòng, hoặc NEWLINE INDENT stmts DEDENT
    var body = [];
    if (this.peek().type === 'NEWLINE') {
      this.next();
      if (this.peek().type !== 'INDENT') throw this.err('IndentationError: expected an indented block', this.peek());
      this.next();
      while (this.peek().type !== 'DEDENT' && this.peek().type !== 'EOF') { if (this.peek().type === 'NEWLINE') { this.next(); continue; } this.parseStatement(body); }
      if (this.peek().type === 'DEDENT') this.next();
    } else this.parseSimpleLine(body);
    return body;
  };
  P.parseStatement = function (out) {
    var t = this.peek();
    if (t.type === 'INDENT') throw this.err('IndentationError: unexpected indent', t);
    if (t.type === 'KW') {
      switch (t.value) {
        case 'if': out.push(this.parseIf()); return;
        case 'while': out.push(this.parseWhile()); return;
        case 'for': out.push(this.parseFor()); return;
        case 'try': out.push(this.parseTry()); return;
        case 'with': out.push(this.parseWith()); return;
        case 'def': out.push(this.parseDef([])); return;
        case 'class': out.push(this.parseClass([])); return;
        case 'async': { this.next(); if (this.isKw('def')) { var f = this.parseDef([]); f.async = true; out.push(f); return; } if (this.isKw('for') || this.isKw('with')) { var a = this.isKw('for') ? this.parseFor() : this.parseWith(); a.async = true; out.push(a); return; } throw this.unexpected(); }
      }
    }
    if (t.type === 'OP' && t.value === '@') { out.push(this.parseDecorated()); return; }
    if (t.type === 'NAME' && t.value === 'match' && this.looksLikeMatch()) { out.push(this.parseMatch()); return; }
    this.parseSimpleLine(out);
  };
  P.looksLikeMatch = function () { var j = this.i + 1, t = this.toks[j]; if (!t || t.type === 'NEWLINE' || (t.type === 'OP' && /^[=.,)\]:+\-*\/%<>!]/.test(t.value) && t.value !== '(' && t.value !== '[' && t.value !== '{' && t.value !== '-')) return false; var k = j, depth = 0; while (k < this.toks.length && this.toks[k].type !== 'NEWLINE') { var x = this.toks[k]; if (x.type === 'OP' && '([{'.indexOf(x.value) >= 0) depth++; if (x.type === 'OP' && ')]}'.indexOf(x.value) >= 0) depth--; k++; } var last = this.toks[k - 1]; return last && last.type === 'OP' && last.value === ':' && this.toks[k + 1] && this.toks[k + 1].type === 'INDENT'; };
  // Structural patterns: literals, captures, nested sequences, and one starred capture.
  P.parsePattern = function () {
    var t = this.peek();
    if (this.isOp('[') || this.isOp('(')) {
      var end = this.next().value === '[' ? ']' : ')', parts = [], star = false;
      while (!this.isOp(end)) {
        if (this.acceptOp('*')) {
          if (star) throw this.err('SyntaxError: multiple starred names in sequence pattern', t);
          star = true; var name = this.expectName(); parts.push({kind:'star', name:name});
        } else parts.push(this.parsePattern());
        if (!this.acceptOp(',')) break;
      }
      this.expectOp(end); return {kind:'seq', parts:parts};
    }
    if (this.acceptOp('{')) {
      var entries = [], rest = null;
      while (!this.isOp('}')) {
        if (this.acceptOp('**')) { rest = this.expectName(); this.acceptOp(','); break; }
        var key = this.parseFactor(); this.expectOp(':');
        entries.push({key:key, pattern:this.parsePattern()});
        if (!this.acceptOp(',')) break;
      }
      this.expectOp('}'); return {kind:'map', entries:entries, rest:rest};
    }
    if (t.type === 'NAME') {
      this.next();
      if (this.acceptOp('(')) {
        var positional = [], keywords = [];
        while (!this.isOp(')')) {
          var a = this.peek(), b = this.toks[this.i+1];
          if (a.type === 'NAME' && b && b.value === '=') {
            var name = this.next().value; this.next(); keywords.push({name:name, pattern:this.parsePattern()});
          } else positional.push(this.parsePattern());
          if (!this.acceptOp(',')) break;
        }
        this.expectOp(')'); return {kind:'class', cls:{type:'Name',id:t.value}, positional:positional, keywords:keywords};
      }
      return {kind:t.value === '_' ? 'any' : 'capture', name:t.value};
    }
    if (t.type === 'NUM' || t.type === 'STR' || (t.type === 'KW' && ['True','False','None'].indexOf(t.value) >= 0) || this.isOp('-'))
      return {kind:'literal', value:this.parseFactor()};
    throw this.err('SyntaxError: pattern chưa được hỗ trợ', t);
  };
  P.parseMatch = function () {
    var t = this.next(), subject = this.parseNamedTest(), cases = [];
    this.expectOp(':');
    if (this.peek().type !== 'NEWLINE') throw this.unexpected();
    this.next(); if (this.peek().type !== 'INDENT') throw this.unexpected(); this.next();
    while (this.peek().type !== 'DEDENT' && this.peek().type !== 'EOF') {
      if (this.peek().type === 'NEWLINE') { this.next(); continue; }
      var ct = this.peek(); if (ct.type !== 'NAME' || ct.value !== 'case') throw this.unexpected();
      this.next(); var patterns = [this.parsePattern()];
      while (this.acceptOp('|')) patterns.push(this.parsePattern());
      var guard = null; if (this.acceptKw('if')) guard = this.parseNamedTest();
      this.expectOp(':'); cases.push({patterns:patterns, guard:guard, body:this.parseBlock()});
    }
    if (this.peek().type === 'DEDENT') this.next();
    return this.node('Match', t, {subject:subject, cases:cases});
  };
  P.parseSimpleLine = function (out) {
    out.push(this.parseSimple());
    while (this.acceptOp(';')) { if (this.peek().type === 'NEWLINE') break; out.push(this.parseSimple()); }
    if (this.peek().type === 'NEWLINE') this.next(); else if (this.peek().type !== 'EOF' && this.peek().type !== 'DEDENT') throw this.unexpected();
  };
  P.parseSimple = function () {
    var t = this.peek();
    if (t.type === 'KW') {
      switch (t.value) {
        case 'pass': this.next(); return this.node('Pass', t, {});
        case 'break': this.next(); return this.node('Break', t, {});
        case 'continue': this.next(); return this.node('Continue', t, {});
        case 'return': { this.next(); var v = null; if (!this.atStmtEnd()) v = this.parseTestListStar(); return this.node('Return', t, { value: v }); }
        case 'raise': { this.next(); var exc = null, cause = null; if (!this.atStmtEnd()) { exc = this.parseTest(); if (this.acceptKw('from')) cause = this.parseTest(); } return this.node('Raise', t, { exc: exc, cause: cause }); }
        case 'global': case 'nonlocal': { this.next(); var names = [this.expectName()]; while (this.acceptOp(',')) names.push(this.expectName()); return this.node(t.value === 'global' ? 'Global' : 'Nonlocal', t, { names: names }); }
        case 'del': { this.next(); var targets = [], e = this.parseTestListStar(); targets = e.type === 'Tuple' && !e.paren ? e.elts : [e]; return this.node('Delete', t, { targets: targets }); }
        case 'assert': { this.next(); var test = this.parseTest(), msg = null; if (this.acceptOp(',')) msg = this.parseTest(); return this.node('Assert', t, { test: test, msg: msg }); }
        case 'import': return this.parseImport();
        case 'from': return this.parseFromImport();
        case 'yield': { var y = this.parseYield(); return this.node('Expr', t, { value: y }); }
      }
    }
    var first = this.parseTestListStar();
    var nt = this.peek();
    if (nt.type === 'OP') {
      if (nt.value === '=') {
        var targets2 = [first], value;
        while (this.acceptOp('=')) { value = this.isKw('yield') ? this.parseYield() : this.parseTestListStar(); if (this.isOp('=')) targets2.push(value); }
        targets2.forEach(function (tg) { this.checkTarget(tg); }, this);
        return this.node('Assign', t, { targets: targets2, value: value });
      }
      if (/^(?:\+|-|\*|\/|\/\/|%|\*\*|>>|<<|&|\||\^|@)=$/.test(nt.value)) {
        this.next(); this.checkTarget(first, true);
        if (first.type === 'Tuple' || first.type === 'List') throw this.err('SyntaxError: không thể dùng phép gán tăng cường cho tuple/list', nt);
        var val = this.isKw('yield') ? this.parseYield() : this.parseTestListStar();
        return this.node('AugAssign', t, { target: first, op: nt.value.slice(0, -1), value: val });
      }
      if (nt.value === ':' ) {
        this.next(); this.checkTarget(first, true);
        var ann = this.parseTest(), v2 = null; if (this.acceptOp('=')) v2 = this.isKw('yield') ? this.parseYield() : this.parseTestListStar();
        return this.node('AnnAssign', t, { target: first, annotation: ann, value: v2 });
      }
    }
    return this.node('Expr', t, { value: first });
  };
  P.atStmtEnd = function () { var t = this.peek(); return t.type === 'NEWLINE' || t.type === 'EOF' || (t.type === 'OP' && t.value === ';') || t.type === 'DEDENT'; };
  P.checkTarget = function (e, single) {
    switch (e.type) {
      case 'Name': case 'Attribute': case 'Subscript': return;
      case 'Tuple': case 'List': e.elts.forEach(function (x) { this.checkTarget(x); }, this); return;
      case 'Starred': this.checkTarget(e.value); return;
    }
    throw CE('SyntaxError: không thể gán giá trị cho ' + ({ Call: 'lời gọi hàm', Num: 'hằng số', Str: 'chuỗi', Const: 'hằng', BinOp: 'biểu thức', Compare: 'biểu thức so sánh', Lambda: 'lambda', IfExp: 'biểu thức điều kiện' }[e.type] || 'biểu thức'), e.line, e.col);
  };
  P.parseYield = function () {
    var t = this.expectKw('yield');
    if (this.acceptKw('from')) return this.node('YieldFrom', t, { value: this.parseTest() });
    var v = null; if (!this.atStmtEnd() && !this.isOp(')') && !this.isOp('=')) v = this.parseTestListStar();
    return this.node('Yield', t, { value: v });
  };
  P.parseImport = function () {
    var t = this.expectKw('import'), names = [];
    do { var nm = this.expectName(); while (this.acceptOp('.')) nm += '.' + this.expectName(); var as = null; if (this.acceptKw('as')) as = this.expectName(); names.push({ name: nm, asname: as }); } while (this.acceptOp(','));
    return this.node('Import', t, { names: names });
  };
  P.parseFromImport = function () {
    var t = this.expectKw('from'), mod = '';
    while (this.isOp('.')) { this.next(); mod += '.'; }
    if (!this.isKw('import')) { mod += this.expectName(); while (this.acceptOp('.')) mod += '.' + this.expectName(); }
    this.expectKw('import');
    var names = [];
    if (this.acceptOp('*')) names.push({ name: '*', asname: null });
    else { var paren = this.acceptOp('('); do { if (paren && this.isOp(')')) break; var nm = this.expectName(), as = null; if (this.acceptKw('as')) as = this.expectName(); names.push({ name: nm, asname: as }); } while (this.acceptOp(',')); if (paren) this.expectOp(')'); }
    return this.node('ImportFrom', t, { module: mod, names: names });
  };
  P.parseIf = function () {
    var t = this.next(); // if / elif
    var test = this.parseNamedTest(); this.expectOp(':');
    var body = this.parseBlock(), orelse = [];
    if (this.isKw('elif')) orelse = [this.parseIf()];
    else if (this.acceptKw('else')) { this.expectOp(':'); orelse = this.parseBlock(); }
    return this.node('If', t, { test: test, body: body, orelse: orelse });
  };
  P.parseWhile = function () {
    var t = this.next(), test = this.parseNamedTest(); this.expectOp(':');
    var body = this.parseBlock(), orelse = [];
    if (this.acceptKw('else')) { this.expectOp(':'); orelse = this.parseBlock(); }
    return this.node('While', t, { test: test, body: body, orelse: orelse });
  };
  P.parseTargetList = function () {
    var t = this.peek(), elts = [], trailing = false;
    do { if (this.isKw('in')) break; elts.push(this.isOp('*') ? this.parseStarTarget() : this.parseBitOr()); trailing = this.isOp(','); } while (this.acceptOp(','));
    var e = elts.length === 1 && !trailing ? elts[0] : this.node('Tuple', t, { elts: elts });
    this.checkTarget(e); return e;
  };
  P.parseStarTarget = function () { var t = this.expectOp('*'); return this.node('Starred', t, { value: this.parseBitOr() }); };
  P.parseFor = function () {
    var t = this.next(), target = this.parseTargetList(); this.expectKw('in');
    var iter = this.parseTestListStar(); this.expectOp(':');
    var body = this.parseBlock(), orelse = [];
    if (this.acceptKw('else')) { this.expectOp(':'); orelse = this.parseBlock(); }
    return this.node('For', t, { target: target, iter: iter, body: body, orelse: orelse });
  };
  P.parseTry = function () {
    var t = this.next(); this.expectOp(':');
    var body = this.parseBlock(), handlers = [], orelse = [], fin = [];
    while (this.isKw('except')) {
      var ht = this.next(), type = null, name = null;
      if (this.isOp('*')) throw this.err('SyntaxError: except* chưa được hỗ trợ', ht);
      if (!this.isOp(':')) { type = this.parseTest(); if (this.acceptKw('as')) name = this.expectName(); else if (this.isOp(',')) throw this.err('SyntaxError: nhiều ngoại lệ phải đặt trong ngoặc: except (A, B):', this.peek()); }
      this.expectOp(':'); handlers.push({ type: type, name: name, body: this.parseBlock(), line: ht.line });
    }
    if (handlers.length && this.acceptKw('else')) { this.expectOp(':'); orelse = this.parseBlock(); }
    if (this.acceptKw('finally')) { this.expectOp(':'); fin = this.parseBlock(); }
    if (!handlers.length && !fin.length) throw this.err("SyntaxError: câu lệnh 'try' cần 'except' hoặc 'finally'", this.peek());
    return this.node('Try', t, { body: body, handlers: handlers, orelse: orelse, finalbody: fin });
  };
  P.parseWith = function () {
    var t = this.next(), items = [], paren = false;
    if (this.isOp('(') ) { // with (a as b, c as d): — thử phân tích
      var save = this.i; try { this.next(); var its = []; do { if (this.isOp(')')) break; var e = this.parseTest(), v = null; if (this.acceptKw('as')) v = this.parseBitOr(); its.push({ expr: e, vars: v }); } while (this.acceptOp(',')); this.expectOp(')'); if (this.isOp(':')) { items = its; paren = true; } else this.i = save; } catch (ex) { this.i = save; }
    }
    if (!paren) do { var e2 = this.parseTest(), v2 = null; if (this.acceptKw('as')) v2 = this.parseBitOr(); items.push({ expr: e2, vars: v2 }); } while (this.acceptOp(','));
    this.expectOp(':');
    return this.node('With', t, { items: items, body: this.parseBlock() });
  };
  P.parseDecorated = function () {
    var decs = [];
    while (this.isOp('@')) { this.next(); decs.push(this.parseNamedTest()); if (this.peek().type !== 'NEWLINE') throw this.unexpected(); this.next(); }
    if (this.isKw('def')) return this.parseDef(decs);
    if (this.isKw('class')) return this.parseClass(decs);
    if (this.isKw('async')) { this.next(); var f = this.parseDef(decs); f.async = true; return f; }
    throw this.unexpected();
  };
  P.parseParams = function (end, lambda) {
    var args = { params: [], vararg: null, kwonly: [], kwarg: null }, seenStar = false;
    while (!this.isOp(end)) {
      if (this.acceptOp('/')) { if (!this.acceptOp(',')) break; continue; }
      if (this.acceptOp('**')) { args.kwarg = this.expectName(); if (!lambda && this.acceptOp(':')) this.parseTest(); this.acceptOp(','); break; }
      if (this.acceptOp('*')) {
        seenStar = true;
        if (this.peek().type === 'NAME') { args.vararg = this.expectName(); if (!lambda && this.acceptOp(':')) this.parseTest(); }
        if (!this.acceptOp(',')) break; continue;
      }
      var name = this.expectName(); if (!lambda && this.acceptOp(':')) this.parseTest();
      var def = null; if (this.acceptOp('=')) def = this.parseTest();
      (seenStar ? args.kwonly : args.params).push({ name: name, def: def });
      if (!this.acceptOp(',')) break;
    }
    var seenDef = false;
    args.params.forEach(function (p) { if (p.def) seenDef = true; else if (seenDef) throw CE('SyntaxError: tham số không có giá trị mặc định đứng sau tham số có giá trị mặc định', this.peek().line, this.peek().col); }, this);
    return args;
  };
  P.parseDef = function (decs) {
    var t = this.expectKw('def'), name = this.expectName(); this.expectOp('(');
    var args = this.parseParams(')', false); this.expectOp(')');
    if (this.acceptOp('->')) this.parseTest();
    this.expectOp(':');
    return this.node('FunctionDef', t, { name: name, args: args, body: this.parseBlock(), decorators: decs });
  };
  P.parseClass = function (decs) {
    var t = this.expectKw('class'), name = this.expectName(), bases = [], kws = [];
    if (this.acceptOp('(')) {
      while (!this.isOp(')')) {
        if (this.peek().type === 'NAME' && this.isOp('=', 1)) { var k = this.next().value; this.next(); kws.push({ arg: k, value: this.parseTest() }); }
        else bases.push(this.parseTest());
        if (!this.acceptOp(',')) break;
      }
      this.expectOp(')');
    }
    this.expectOp(':');
    kws.forEach(function (k) { if (k.arg === 'metaclass') throw CE('SyntaxError: metaclass chưa được hỗ trợ', t.line, t.col); });
    return this.node('ClassDef', t, { name: name, bases: bases, body: this.parseBlock(), decorators: decs });
  };
  // ── biểu thức
  P.parseNamedTest = function () {
    if (this.peek().type === 'NAME' && this.isOp(':=', 1)) { var t = this.next(); this.next(); return this.node('NamedExpr', t, { target: this.node('Name', t, { id: t.value }), value: this.parseTest() }); }
    return this.parseTest();
  };
  P.parseTestListStar = function () {
    var t = this.peek(), first = this.parseStarOrTest();
    if (!this.isOp(',')) { if (first.type === 'Starred') throw CE('SyntaxError: không thể dùng biểu thức * ở đây', first.line, first.col); return first; }
    var elts = [first];
    while (this.acceptOp(',')) { if (this.atTestListEnd()) break; elts.push(this.parseStarOrTest()); }
    return this.node('Tuple', t, { elts: elts });
  };
  P.atTestListEnd = function () { var t = this.peek(); if (t.type === 'NEWLINE' || t.type === 'EOF' || t.type === 'DEDENT') return true; if (t.type === 'OP') return /^(?:=|\)|\]|\}|:|;|\+=|-=|\*=|\/=|%=|\/\/=|\*\*=|>>=|<<=|&=|\|=|\^=|@=)$/.test(t.value); if (t.type === 'KW') return t.value === 'in' || t.value === 'for'; return false; };
  P.parseStarOrTest = function () { if (this.isOp('*')) { var t = this.next(); return this.node('Starred', t, { value: this.parseBitOr() }); } return this.parseNamedTest(); };
  P.parseTest = function () {
    if (this.isKw('lambda')) return this.parseLambda();
    var t = this.peek(), e = this.parseOr();
    if (this.isKw('if')) {
      this.next(); var test = this.parseOr(); this.expectKw('else'); var orelse = this.parseTest();
      return this.node('IfExp', t, { test: test, body: e, orelse: orelse });
    }
    return e;
  };
  P.parseLambda = function () {
    var t = this.expectKw('lambda'), args = this.parseParams(':', true); this.expectOp(':');
    return this.node('Lambda', t, { args: args, body: this.parseTest() });
  };
  P.parseOr = function () { var t = this.peek(), e = this.parseAnd(); if (!this.isKw('or')) return e; var vals = [e]; while (this.acceptKw('or')) vals.push(this.parseAnd()); return this.node('BoolOp', t, { op: 'or', values: vals }); };
  P.parseAnd = function () { var t = this.peek(), e = this.parseNot(); if (!this.isKw('and')) return e; var vals = [e]; while (this.acceptKw('and')) vals.push(this.parseNot()); return this.node('BoolOp', t, { op: 'and', values: vals }); };
  P.parseNot = function () { if (this.isKw('not')) { var t = this.next(); return this.node('UnaryOp', t, { op: 'not', operand: this.parseNot() }); } return this.parseComparison(); };
  P.parseComparison = function () {
    var t = this.peek(), left = this.parseBitOr(), ops = [], comps = [];
    while (true) {
      var p = this.peek(), op = null;
      if (p.type === 'OP' && /^(?:<|>|<=|>=|==|!=)$/.test(p.value)) { op = p.value; this.next(); }
      else if (p.type === 'KW' && p.value === 'in') { op = 'in'; this.next(); }
      else if (p.type === 'KW' && p.value === 'not' && this.isKw('in', 1)) { op = 'not in'; this.next(); this.next(); }
      else if (p.type === 'KW' && p.value === 'is') { this.next(); if (this.acceptKw('not')) op = 'is not'; else op = 'is'; }
      else break;
      ops.push(op); comps.push(this.parseBitOr());
    }
    return ops.length ? this.node('Compare', t, { left: left, ops: ops, comparators: comps }) : left;
  };
  function binLevel(name, next, ops) {
    P[name] = function () {
      var t = this.peek(), left = this[next]();
      while (this.peek().type === 'OP' && ops.indexOf(this.peek().value) >= 0) { var op = this.next().value; left = this.node('BinOp', t, { op: op, left: left, right: this[next]() }); }
      return left;
    };
  }
  binLevel('parseBitOr', 'parseBitXor', ['|']); binLevel('parseBitXor', 'parseBitAnd', ['^']); binLevel('parseBitAnd', 'parseShift', ['&']);
  binLevel('parseShift', 'parseArith', ['<<', '>>']); binLevel('parseArith', 'parseTerm', ['+', '-']); binLevel('parseTerm', 'parseFactor', ['*', '/', '//', '%', '@']);
  P.parseFactor = function () {
    var t = this.peek();
    if (t.type === 'OP' && (t.value === '-' || t.value === '+' || t.value === '~')) { this.next(); return this.node('UnaryOp', t, { op: t.value, operand: this.parseFactor() }); }
    return this.parsePower();
  };
  P.parsePower = function () {
    var t = this.peek();
    if (this.acceptKw('await')) return this.node('Await', t, { value: this.parsePrimary() });
    var base = this.parsePrimary();
    if (this.isOp('**')) { this.next(); return this.node('BinOp', t, { op: '**', left: base, right: this.parseFactor() }); }
    return base;
  };
  P.parsePrimary = function () {
    var t = this.peek(), e = this.parseAtom();
    while (true) {
      if (this.isOp('.')) { this.next(); var nm = this.peek(); if (nm.type !== 'NAME' && nm.type !== 'KW') throw this.unexpected(); this.next(); e = this.node('Attribute', t, { value: e, attr: nm.value }); }
      else if (this.isOp('(')) { e = this.parseCall(e, t); }
      else if (this.isOp('[')) { this.next(); var sl = this.parseSubscript(); this.expectOp(']'); e = this.node('Subscript', t, { value: e, slice: sl }); }
      else break;
    }
    return e;
  };
  P.parseCall = function (func, t) {
    this.expectOp('(');
    var args = [], kws = [];
    while (!this.isOp(')')) {
      if (this.isOp('*')) { var st = this.next(); args.push(this.node('Starred', st, { value: this.parseTest() })); }
      else if (this.isOp('**')) { this.next(); kws.push({ arg: null, value: this.parseTest() }); }
      else if (this.peek().type === 'NAME' && this.isOp('=', 1)) { var k = this.next().value; this.next(); kws.push({ arg: k, value: this.parseTest() }); }
      else {
        var a = this.parseNamedTest();
        if (this.isKw('for')) { var gens = this.parseCompFor(); a = this.node('GeneratorExp', a, { elt: a, generators: gens }); }
        else if (kws.length && !(a.type === 'Starred')) { /* vị trí sau keyword */ var eo = this.peek(); if (!kws.every(function (k2) { return k2.arg === null; })) throw CE('SyntaxError: đối số vị trí không được đứng sau đối số từ khóa', a.line, a.col); }
        args.push(a);
      }
      if (!this.acceptOp(',')) break;
    }
    this.expectOp(')');
    return this.node('Call', t, { func: func, args: args, keywords: kws });
  };
  P.parseSubscript = function () {
    var t = this.peek(), items = [], trailing = false;
    do {
      if (this.isOp(']')) break;
      items.push(this.parseSliceItem()); trailing = this.isOp(',');
    } while (this.acceptOp(','));
    return items.length === 1 && !trailing ? items[0] : this.node('Tuple', t, { elts: items });
  };
  P.parseSliceItem = function () {
    var t = this.peek(), lower = null, upper = null, step = null;
    if (this.isOp('*')) { var st = this.next(); return this.node('Starred', st, { value: this.parseBitOr() }); }
    if (!this.isOp(':')) { lower = this.parseNamedTest(); if (!this.isOp(':')) return lower; }
    this.expectOp(':');
    if (!this.isOp(':') && !this.isOp(']') && !this.isOp(',')) upper = this.parseTest();
    if (this.acceptOp(':')) { if (!this.isOp(']') && !this.isOp(',')) step = this.parseTest(); }
    return this.node('Slice', t, { lower: lower, upper: upper, step: step });
  };
  P.parseCompFor = function () {
    var gens = [];
    while (this.isKw('for')) {
      this.next(); var target = this.parseTargetList(); this.expectKw('in');
      var iter = this.parseOr(), ifs = [];
      while (this.isKw('if')) { this.next(); ifs.push(this.parseCondNoTernary()); }
      gens.push({ target: target, iter: iter, ifs: ifs });
    }
    return gens;
  };
  P.parseCondNoTernary = function () { if (this.peek().type === 'NAME' && this.isOp(':=', 1)) return this.parseNamedTest(); return this.parseOr(); };
  P.parseAtom = function () {
    var t = this.peek();
    switch (t.type) {
      case 'NAME': this.next(); return this.node('Name', t, { id: t.value });
      case 'NUM': this.next(); return this.node('Num', t, { text: t.value, isFloat: t.isFloat });
      case 'STR': return this.parseStrings();
      case 'KW':
        if (t.value === 'True' || t.value === 'False' || t.value === 'None') { this.next(); return this.node('Const', t, { value: t.value }); }
        if (t.value === 'lambda') return this.parseLambda();
        if (t.value === 'yield') return this.parseYield();
        break;
      case 'OP':
        if (t.value === '(') return this.parseParen();
        if (t.value === '[') return this.parseListDisplay();
        if (t.value === '{') return this.parseBraces();
        if (t.value === '...') { this.next(); return this.node('Const', t, { value: 'Ellipsis' }); }
        break;
    }
    throw this.unexpected();
  };
  P.parseParen = function () {
    var t = this.expectOp('(');
    if (this.acceptOp(')')) return this.node('Tuple', t, { elts: [], paren: true });
    if (this.isKw('yield')) { var y = this.parseYield(); this.expectOp(')'); return y; }
    var first = this.parseStarOrTest();
    if (this.isKw('for')) { var gens = this.parseCompFor(); this.expectOp(')'); return this.node('GeneratorExp', t, { elt: first, generators: gens }); }
    if (this.isOp(',')) {
      var elts = [first];
      while (this.acceptOp(',')) { if (this.isOp(')')) break; elts.push(this.parseStarOrTest()); }
      this.expectOp(')'); return this.node('Tuple', t, { elts: elts, paren: true });
    }
    this.expectOp(')');
    if (first.type === 'Starred') throw CE('SyntaxError: không thể dùng biểu thức * ở đây', first.line, first.col);
    first.paren = true; return first;
  };
  P.parseListDisplay = function () {
    var t = this.expectOp('[');
    if (this.acceptOp(']')) return this.node('List', t, { elts: [] });
    var first = this.parseStarOrTest();
    if (this.isKw('for')) { var gens = this.parseCompFor(); this.expectOp(']'); return this.node('ListComp', t, { elt: first, generators: gens }); }
    var elts = [first];
    while (this.acceptOp(',')) { if (this.isOp(']')) break; elts.push(this.parseStarOrTest()); }
    this.expectOp(']'); return this.node('List', t, { elts: elts });
  };
  P.parseBraces = function () {
    var t = this.expectOp('{');
    if (this.acceptOp('}')) return this.node('Dict', t, { keys: [], values: [] });
    if (this.isOp('**')) { return this.finishDict(t, [], []); }
    var first = this.parseStarOrTest();
    if (this.isOp(':')) {
      this.next(); var v = this.parseTest();
      if (this.isKw('for')) { var gens = this.parseCompFor(); this.expectOp('}'); return this.node('DictComp', t, { key: first, value: v, generators: gens }); }
      return this.finishDict(t, [first], [v]);
    }
    if (this.isKw('for')) { var gens2 = this.parseCompFor(); this.expectOp('}'); return this.node('SetComp', t, { elt: first, generators: gens2 }); }
    var elts = [first];
    while (this.acceptOp(',')) { if (this.isOp('}')) break; elts.push(this.parseStarOrTest()); }
    this.expectOp('}'); return this.node('Set', t, { elts: elts });
  };
  P.finishDict = function (t, keys, values) {
    if (keys.length) { if (!this.acceptOp(',')) { this.expectOp('}'); return this.node('Dict', t, { keys: keys, values: values }); } }
    while (!this.isOp('}')) {
      if (this.acceptOp('**')) { keys.push(null); values.push(this.parseBitOr()); }
      else { var k = this.parseTest(); this.expectOp(':'); keys.push(k); values.push(this.parseTest()); }
      if (!this.acceptOp(',')) break;
    }
    this.expectOp('}'); return this.node('Dict', t, { keys: keys, values: values });
  };
  // ── chuỗi & f-string
  P.parseStrings = function () {
    var t = this.peek(), parts = [], isF = false;
    while (this.peek().type === 'STR') {
      var s = this.next(), pf = s.prefix;
      if (pf.indexOf('b') >= 0) {
        if (isF || parts.length && !parts[0].$bytes) throw CE('SyntaxError: cannot mix bytes and nonbytes literals', s.line, s.col);
        if (/[^\x00-\x7f]/.test(s.value)) throw CE('SyntaxError: bytes can only contain ASCII literal characters', s.line, s.col);
        var bv = unescape(s.value, pf.indexOf('r') >= 0, s.line, s.col);
        parts.push({$bytes: Array.from(bv, function(c){return c.charCodeAt(0) & 255;})}); continue;
      }
      if (parts.length && parts[0].$bytes) throw CE('SyntaxError: cannot mix bytes and nonbytes literals', s.line, s.col);
      var raw = pf.indexOf('r') >= 0;
      if (pf.indexOf('f') >= 0) { isF = true; this.parseFString(s.value, raw, s, parts); }
      else parts.push(unescape(s.value, raw, s.line, s.col));
    }
    if (parts.length && parts[0].$bytes) return this.node('Bytes', t, {value: [].concat.apply([], parts.map(function(p){return p.$bytes;}))});
    if (!isF) return this.node('Str', t, { value: parts.join('') });
    // gộp literal liền kề
    var merged = [];
    parts.forEach(function (p) { if (typeof p === 'string' && typeof merged[merged.length - 1] === 'string') merged[merged.length - 1] += p; else merged.push(p); });
    return this.node('FStr', t, { parts: merged });
  };
  P.parseFString = function (body, raw, tk, parts) {
    var i = 0, n = body.length, lit = '';
    var flush = function () { if (lit) { parts.push(unescape(lit, raw, tk.line, tk.col)); lit = ''; } };
    while (i < n) {
      var c = body[i];
      if (c === '\\' && !raw && i + 1 < n) { lit += c + body[i + 1]; i += 2; continue; }
      if (c === '{') {
        if (body[i + 1] === '{') { lit += '{'; i += 2; continue; }
        flush();
        var depth = 0, j = i + 1, q = '', exprEnd = -1, conv = null, specStart = -1;
        for (; j < n; j++) {
          var ch = body[j];
          if (q) { if (ch === '\\') { j++; continue; } if (ch === q) q = ''; continue; }
          if (ch === '"' || ch === "'") { q = ch; continue; }
          if (ch === '(' || ch === '[' || ch === '{') depth++;
          else if (ch === ')' || ch === ']') depth--;
          else if (ch === '}') { if (depth === 0) break; depth--; }
          else if (depth === 0 && ch === '!' && body[j + 1] !== '=' && exprEnd < 0) { exprEnd = j; conv = body[j + 1]; j++; }
          else if (depth === 0 && ch === ':' && specStart < 0) { if (exprEnd < 0) exprEnd = j; specStart = j + 1; // spec chạy tới '}' tương ứng (có thể lồng {})
            var d2 = 0, k = j + 1; for (; k < n; k++) { if (body[k] === '{') d2++; else if (body[k] === '}') { if (d2 === 0) break; d2--; } } j = k; break; }
        }
        if (j >= n) throw CE("SyntaxError: f-string: thiếu '}'", tk.line, tk.col);
        var exprText = body.slice(i + 1, exprEnd >= 0 ? exprEnd : j), spec = null, debug = null;
        if (specStart >= 0) { var specParts = []; this.parseFString(body.slice(specStart, j), raw, tk, specParts); spec = specParts; }
        var dm = /^(.*[^=!<>])=\s*$/s.exec(exprText);
        if (dm && exprText.indexOf('==') < 0 || (dm && /^[^=]*$/.test(dm[1]))) { debug = exprText; exprText = dm[1]; }
        if (!exprText.trim()) throw CE('SyntaxError: f-string: biểu thức rỗng', tk.line, tk.col);
        var sub = new Parser(tokenize('(' + exprText + ')', tk.line)), ex;
        try { ex = sub.parseTestListStar(); } catch (e) { throw CE('SyntaxError: f-string: ' + String(e.message).replace(/^SyntaxError:\s*/, ''), tk.line, tk.col); }
        if (debug !== null) parts.push(debug + '=');
        parts.push({ expr: ex, conv: conv || (debug !== null && !spec ? 'r' : null), spec: spec });
        i = j + 1; continue;
      }
      if (c === '}') { if (body[i + 1] === '}') { lit += '}'; i += 2; continue; } throw CE("SyntaxError: f-string: '}' đơn lẻ không được phép", tk.line, tk.col); }
      lit += c; i++;
    }
    flush();
  };
  // ───────────────────────── phân tích scope ─────────────────────────
  var RESERVED = new Set(['break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'let', 'static', 'implements', 'interface', 'package', 'private', 'protected', 'public', 'await', 'async', 'arguments', 'eval', 'undefined', 'NaN', 'Infinity', 'of']);
  function jsName(id) { return RESERVED.has(id) ? id + '$' : id; }
  function Scope(kind, parent) { this.kind = kind; this.parent = parent; this.vars = new Set(); this.params = new Set(); this.globals = new Set(); this.nonlocals = new Set(); this.isGen = false; this.temps = 0; this.classRef = null; this.firstParam = null; }
  function targetNames(t, out) {
    if (!t) return;
    if (t.type === 'Name') out.push(t.id);
    else if (t.type === 'Tuple' || t.type === 'List') t.elts.forEach(function (e) { targetNames(e, out); });
    else if (t.type === 'Starred') targetNames(t.value, out);
  }
  var CHILD_KEYS = {
    Match: ['subject', 'cases'], Expr: ['value'], Assign: ['targets', 'value'], AugAssign: ['target', 'value'], AnnAssign: ['target', 'value'], Return: ['value'], If: ['test', 'body', 'orelse'], While: ['test', 'body', 'orelse'], For: ['target', 'iter', 'body', 'orelse'],
    Try: ['body', 'handlers', 'orelse', 'finalbody'], With: ['items', 'body'], Raise: ['exc', 'cause'], Assert: ['test', 'msg'], Delete: ['targets'],
    Await: ['value'], BinOp: ['left', 'right'], UnaryOp: ['operand'], BoolOp: ['values'], Compare: ['left', 'comparators'], Call: ['func', 'args', 'keywords'], Attribute: ['value'], Subscript: ['value', 'slice'], Slice: ['lower', 'upper', 'step'],
    IfExp: ['test', 'body', 'orelse'], List: ['elts'], Tuple: ['elts'], Set: ['elts'], Dict: ['keys', 'values'], Starred: ['value'], Yield: ['value'], YieldFrom: ['value'], NamedExpr: ['target', 'value'], FStr: ['parts'],
    ListComp: ['elt', 'generators'], SetComp: ['elt', 'generators'], GeneratorExp: ['elt', 'generators'], DictComp: ['key', 'value', 'generators']
  };
  // duyệt mà không đi vào def/class/lambda (ranh giới scope)
  function walk(node, cb) {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) { node.forEach(function (x) { walk(x, cb); }); return; }
    if (typeof node !== 'object') return;
    if (node.type === undefined) { // handlers, items, generators, keywords, parts
      for (var k in node) if (node[k] && typeof node[k] === 'object' && k !== 'spec') walk(node[k], cb);
      if (node.spec) walk(node.spec, cb);
      return;
    }
    cb(node);
    if (node.type === 'FunctionDef' || node.type === 'ClassDef' || node.type === 'Lambda') return;
    var keys = CHILD_KEYS[node.type]; if (!keys) return;
    keys.forEach(function (key) { walk(node[key], cb); });
  }
  function analyze(body, scope, extraTargets) {
    walk(body, function (n) {
      switch (n.type) {
        case 'Assign': n.targets.forEach(function (t) { var o = []; targetNames(t, o); o.forEach(function (x) { scope.vars.add(x); }); }); break;
        case 'AugAssign': case 'AnnAssign': { var o2 = []; targetNames(n.target, o2); o2.forEach(function (x) { scope.vars.add(x); }); break; }
        case 'For': { var o3 = []; targetNames(n.target, o3); o3.forEach(function (x) { scope.vars.add(x); }); break; }
        case 'With': n.items.forEach(function (it) { var o4 = []; targetNames(it.vars, o4); o4.forEach(function (x) { scope.vars.add(x); }); }); break;
        case 'Try': n.handlers.forEach(function (h) { if (h.name) scope.vars.add(h.name); }); break;
        case 'Import': n.names.forEach(function (a) { scope.vars.add(a.asname || a.name.split('.')[0]); }); break;
        case 'ImportFrom': n.names.forEach(function (a) { if (a.name !== '*') scope.vars.add(a.asname || a.name); }); break;
        case 'Match':
          function captures(p) { if (p.kind === 'capture' || (p.kind === 'star' && p.name !== '_')) scope.vars.add(p.name); if (p.parts) p.parts.forEach(captures); if (p.entries) p.entries.forEach(function(e){ captures(e.pattern); }); if (p.rest) scope.vars.add(p.rest); if (p.positional) p.positional.forEach(captures); if (p.keywords) p.keywords.forEach(function(e){ captures(e.pattern); }); }
          n.cases.forEach(function(c) { c.patterns.forEach(captures); }); break;
        case 'FunctionDef': case 'ClassDef': scope.vars.add(n.name); break;
        case 'NamedExpr': scope.vars.add(n.target.id); break;
        case 'Delete': n.targets.forEach(function (t) { var o5 = []; targetNames(t, o5); o5.forEach(function (x) { scope.vars.add(x); }); }); break;
        case 'Global': n.names.forEach(function (x) { scope.globals.add(x); }); break;
        case 'Nonlocal': n.names.forEach(function (x) { scope.nonlocals.add(x); }); break;
        case 'Yield': case 'YieldFrom': scope.isGen = true; break;
      }
    });
    scope.globals.forEach(function (x) { scope.vars.delete(x); });
    scope.nonlocals.forEach(function (x) { scope.vars.delete(x); });
  }
  // ───────────────────────── sinh mã ─────────────────────────
  function Gen(builtinNames, opts) {
    this.asyncioTopAwait = !!(opts && opts.asyncioTopAwait);
    this.asyncioAliases = (opts && opts.asyncioAliases) || new Set();
    this.asyncioRunAliases = (opts && opts.asyncioRunAliases) || new Set();
    this.builtins = new Set(builtinNames || []); this.scope = null; this.out = []; this.ind = 0; this.consts = []; this.constMap = {}; this.uid = 0;
    this.loopStack = []; this.excStack = []; this.moduleScope = null; this.warnings = [];
  }
  var G = Gen.prototype;
  G.emit = function (s) { this.out.push('  '.repeat(this.ind) + s); };
  G.fresh = function (p) { return '$' + (p || 't') + (++this.uid); };
  G.tmp = function () { // biến tạm khai báo ở đầu scope hàm
    var s = this.scope; while (s.kind === 'class') s = s.parent;
    if (!s.tempList) s.tempList = [];
    var name = '$t' + (++this.uid); s.tempList.push(name); return name;
  };
  G.err = function (msg, node) { return CE(msg, node ? node.line : 1, node ? node.col : 1); };
  G.cname = function (id) { return jsName(id); };
  G.resolve = function (id, node) {
    var s = this.scope, first = true;
    for (var sc = s; sc; sc = sc.parent) {
      if (sc.kind === 'class' && sc !== s) continue;
      if (sc.globals.has(id)) return this.moduleScope.vars.has(id) ? jsName(id) : (this.moduleScope.vars.add(id), jsName(id));
      if (sc.nonlocals.has(id)) { var p = sc.parent; while (p && !(p.vars.has(id) || p.params.has(id))) p = p.parent; if (!p) throw this.err("SyntaxError: no binding for nonlocal '" + id + "' found", node); continue; }
      if (sc.vars.has(id) || sc.params.has(id)) return sc.kind === 'class' ? id + '$c' : jsName(id);
    }
    if (this.builtins.has(id)) return '$.B.' + id;
    return '$.g(' + JSON.stringify(id) + ')';
  };
  G.constF = function (text) { var key = 'f' + text; if (!this.constMap[key]) { var nm = '$f' + this.consts.length; this.consts.push('const ' + nm + ' = $.F(' + text + ');'); this.constMap[key] = nm; } return this.constMap[key]; };
  G.module = function (body) {
    var scope = new Scope('module', null); this.scope = scope; this.moduleScope = scope;
    analyze(body, scope);
    // global khai báo trong hàm lồng nhau cũng cần tồn tại ở module
    var self = this;
    (function scan(nodes) { walkAll(nodes, function (n) { if (n.type === 'Global') n.names.forEach(function (x) { scope.vars.add(x); }); }); })(body);
    if (scope.isGen) throw this.err("SyntaxError: 'yield' bên ngoài hàm", body[0]);
    this.out = [];
    var bodyOut = this.block(body, true);
    var decl = Array.from(scope.vars).filter(function (v) { return v !== '__name__'; }).map(jsName);
    if (scope.tempList) decl = decl.concat(scope.tempList);
    var head = ['"use strict";'].concat(this.consts);
    head.push('let __name__ = "__main__"' + (decl.length ? ', ' + decl.join(', ') : '') + ';');
    return head.join('\n') + '\n' + bodyOut.join('\n') + '\n';
  };
  function walkAll(node, cb) { // duyệt cả vào def/class/lambda
    if (node === null || node === undefined || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(function (x) { walkAll(x, cb); }); return; }
    if (node.type !== undefined) { cb(node); var keys = CHILD_KEYS[node.type]; if (node.type === 'FunctionDef' || node.type === 'ClassDef') keys = ['body']; else if (node.type === 'Lambda') keys = ['body']; if (keys) keys.forEach(function (k) { walkAll(node[k], cb); }); return; }
    for (var k in node) if (node[k] && typeof node[k] === 'object') walkAll(node[k], cb);
  }
  G.block = function (stmts, top) {
    var saved = this.out, saveInd = this.ind; this.out = []; if (!top) this.ind = saveInd; else this.ind = 0;
    var self = this;
    stmts.forEach(function (s) { self.stmt(s); });
    var res = this.out; this.out = saved; this.ind = saveInd; return res;
  };
  G.body = function (stmts) { // sinh khối có thụt lề
    this.ind++; var self = this; stmts.forEach(function (s) { self.stmt(s); }); if (!stmts.length) this.emit(';'); this.ind--;
  };
  G.lineMark = function (n) { this.emit('$.ln = ' + n.line + ';'); };
  G.assignTo = function (target, valueJs, node) { // sinh lệnh gán (chuỗi câu lệnh) từ biểu thức giá trị đã tính
    switch (target.type) {
      case 'Name': this.emit(this.targetName(target) + ' = ' + valueJs + ';'); return;
      case 'Attribute': this.emit('$.sa(' + this.expr(target.value) + ', ' + JSON.stringify(target.attr) + ', ' + valueJs + ');'); return;
      case 'Subscript': this.emit('$.si(' + this.expr(target.value) + ', ' + this.subscriptKey(target.slice) + ', ' + valueJs + ');'); return;
      case 'Tuple': case 'List': {
        var elts = target.elts, star = -1; elts.forEach(function (e, i) { if (e.type === 'Starred') { if (star >= 0) throw this.err('SyntaxError: nhiều biểu thức * trong phép gán', e); star = i; } }, this);
        var tmp = this.fresh('u');
        if (star < 0) this.emit('const ' + tmp + ' = $.unpack(' + valueJs + ', ' + elts.length + ');');
        else this.emit('const ' + tmp + ' = $.unpackS(' + valueJs + ', ' + star + ', ' + (elts.length - star - 1) + ');');
        var self = this;
        elts.forEach(function (e, i) { self.assignTo(e.type === 'Starred' ? e.value : e, tmp + '[' + i + ']', node); });
        return;
      }
    }
    throw this.err('SyntaxError: đích gán không hợp lệ', target);
  };
  G.targetName = function (t) {
    var s = this.scope;
    if (s.kind === 'class' && !s.globals.has(t.id) && s.vars.has(t.id)) return t.id + '$c';
    return this.resolve(t.id, t);
  };
  G.subscriptKey = function (sl) { return this.expr(sl); };
  G.loopBegin = function () { var ctx = { hasElse: false, flag: null }; this.loopStack.push(ctx); return ctx; };
  G.stmt = function (n) {
    switch (n.type) {
      case 'Expr': {
        if (n.value.type === 'Str' || (n.value.type === 'Const' && n.value.value === 'Ellipsis')) return; // docstring
        this.lineMark(n); this.emit(this.exprStmt(n.value) + ';'); return;
      }
      case 'Pass': return;
      case 'Assign': {
        this.lineMark(n);
        var tg = n.targets;
        if (tg.length === 1 && tg[0].type === 'Name') { this.emit(this.targetName(tg[0]) + ' = ' + this.expr(n.value) + ';'); return; }
        if (tg.length === 1 && (tg[0].type === 'Tuple' || tg[0].type === 'List') && n.value.type === 'Tuple' && n.value.elts.length === tg[0].elts.length && !n.value.elts.some(function (e) { return e.type === 'Starred'; }) && !tg[0].elts.some(function (e) { return e.type === 'Starred' || e.type !== 'Name'; })) {
          var vals = n.value.elts.map(this.expr, this), tmps = vals.map(function () { return this.fresh('v'); }, this);
          this.emit('{ ' + tmps.map(function (t, i) { return 'const ' + t + ' = ' + vals[i] + ';'; }).join(' ') + ' ' + tg[0].elts.map(function (e, i) { return this.targetName(e) + ' = ' + tmps[i] + ';'; }, this).join(' ') + ' }'); return;
        }
        var tv = this.fresh('a');
        this.emit('{ const ' + tv + ' = ' + this.expr(n.value) + ';'); this.ind++;
        var self = this; tg.forEach(function (t) { self.assignTo(t, tv, n); });
        this.ind--; this.emit('}'); return;
      }
      case 'AugAssign': this.lineMark(n); this.augAssign(n); return;
      case 'AnnAssign': {
        this.lineMark(n);
        if (this.scope.kind === 'class' && n.target.type === 'Name') this.emit('$.ann(' + this.scope.classRefSelf + ', ' + JSON.stringify(n.target.id) + ');');
        if (n.value) { if (n.target.type === 'Name') this.emit(this.targetName(n.target) + ' = ' + this.expr(n.value) + ';'); else this.assignTo(n.target, this.expr(n.value), n); }
        return;
      }
      case 'Return': {
        if (this.scope.kind === 'module') throw this.err("SyntaxError: 'return' bên ngoài hàm", n);
        if (this.scope.kind === 'class') throw this.err("SyntaxError: 'return' bên ngoài hàm", n);
        this.lineMark(n); this.emit('return ' + (n.value ? this.expr(n.value) : 'null') + ';'); return;
      }
      case 'Match': {
        this.lineMark(n);
        var subject = this.fresh('match'), done = this.fresh('matched'), self = this;
        this.emit('{ const ' + subject + ' = ' + this.expr(n.subject) + '; let ' + done + ' = false;');
        this.ind++;
        n.cases.forEach(function (c) {
          var bindings = self.fresh('bindings');
          function descriptor(p) {
            if (p.kind === 'literal') return '{kind:"literal",value:' + self.expr(p.value) + '}';
            if (p.kind === 'seq') return '{kind:"seq",parts:[' + p.parts.map(descriptor).join(',') + ']}';
            if (p.kind === 'map') return '{kind:"map",rest:' + JSON.stringify(p.rest) + ',entries:[' + p.entries.map(function(e){return '{key:' + self.expr(e.key) + ',pattern:' + descriptor(e.pattern) + '}';}).join(',') + ']}';
            if (p.kind === 'class') return '{kind:"class",cls:' + self.expr(p.cls) + ',positional:[' + p.positional.map(descriptor).join(',') + '],keywords:[' + p.keywords.map(function(e){return '{name:' + JSON.stringify(e.name) + ',pattern:' + descriptor(e.pattern) + '}';}).join(',') + ']}';
            return JSON.stringify(p);
          }
          var names = [];
          function collect(p) { if ((p.kind === 'capture' || p.kind === 'star') && p.name !== '_') { if (names.indexOf(p.name) < 0) names.push(p.name); } if (p.parts) p.parts.forEach(collect); if (p.entries) p.entries.forEach(function(e){collect(e.pattern);}); if (p.rest && names.indexOf(p.rest)<0) names.push(p.rest); if (p.positional) p.positional.forEach(collect); if (p.keywords) p.keywords.forEach(function(e){collect(e.pattern);}); }
          c.patterns.forEach(collect);
          self.emit('if (!' + done + ') {'); self.ind++;
          self.emit('const ' + bindings + ' = $.matchPattern(' + subject + ', [' + c.patterns.map(descriptor).join(',') + ']);');
          self.emit('if (' + bindings + ' !== null) {'); self.ind++;
          names.forEach(function(name) { self.emit(self.targetName({id:name}) + ' = ' + bindings + '[' + JSON.stringify(name) + '];'); });
          self.emit('if (' + (c.guard ? self.cond(c.guard) : 'true') + ') {'); self.ind++;
          self.emit(done + ' = true;'); self.body(c.body); self.ind--; self.emit('}');
          self.ind--; self.emit('}'); self.ind--; self.emit('}');
        });
        this.ind--; this.emit('}'); return;
      }
      case 'If': {
        this.lineMark(n); this.emit('if (' + this.cond(n.test) + ') {'); this.body(n.body);
        var o = n.orelse;
        while (o.length === 1 && o[0].type === 'If') { this.emit('} else if (' + this.cond(o[0].test) + ') {'); this.body(o[0].body); o = o[0].orelse; }
        if (o.length) { this.emit('} else {'); this.body(o); }
        this.emit('}'); return;
      }
      case 'While': {
        var ctx = this.loopBegin(); ctx.hasElse = n.orelse.length > 0;
        if (ctx.hasElse) { ctx.flag = this.fresh('brk'); this.emit('let ' + ctx.flag + ' = false;'); }
        this.emit('while (' + this.cond(n.test) + ') {'); this.ind++; this.emit('$.tick();'); this.ind--; this.body(n.body); this.emit('}');
        this.loopStack.pop();
        if (ctx.hasElse) { this.emit('if (!' + ctx.flag + ') {'); this.body(n.orelse); this.emit('}'); }
        return;
      }
      case 'For': this.forStmt(n); return;
      case 'Break': {
        var l = this.loopStack[this.loopStack.length - 1]; if (!l) throw this.err("SyntaxError: 'break' bên ngoài vòng lặp", n);
        this.emit((l.flag ? l.flag + ' = true; ' : '') + 'break;'); return;
      }
      case 'Continue': if (!this.loopStack.length) throw this.err("SyntaxError: 'continue' không nằm trong vòng lặp", n); this.emit('continue;'); return;
      case 'FunctionDef': this.lineMark(n); this.funcDef(n); return;
      case 'ClassDef': this.lineMark(n); this.classDef(n); return;
      case 'Try': this.lineMark(n); this.tryStmt(n); return;
      case 'Raise': {
        this.lineMark(n);
        if (!n.exc) { var cur = this.excStack[this.excStack.length - 1]; if (!cur) { this.emit('throw $.mkexc("RuntimeError", "No active exception to reraise");'); return; } this.emit('throw ' + cur + ';'); return; }
        this.emit('throw $.raise(' + this.expr(n.exc) + (n.cause ? ', ' + this.expr(n.cause) : '') + ');'); return;
      }
      case 'Global': case 'Nonlocal': return;
      case 'Delete': this.lineMark(n); n.targets.forEach(function (t) {
        if (t.type === 'Name') this.emit(this.targetName(t) + ' = undefined;');
        else if (t.type === 'Subscript') this.emit('$.di(' + this.expr(t.value) + ', ' + this.subscriptKey(t.slice) + ');');
        else if (t.type === 'Attribute') this.emit('$.da(' + this.expr(t.value) + ', ' + JSON.stringify(t.attr) + ');');
        else throw this.err('SyntaxError: không thể xóa biểu thức này', t);
      }, this); return;
      case 'Assert': this.lineMark(n); this.emit('if (!' + this.cond(n.test) + ') throw $.mkexc("AssertionError"' + (n.msg ? ', ' + this.expr(n.msg) : '') + ');'); return;
      case 'Import': this.lineMark(n); n.names.forEach(function (a) {
        var top = a.name.split('.')[0];
        if (a.name.indexOf('.') >= 0 && !a.asname) { this.emit(this.targetName({ id: top }) + ' = $.imp(' + JSON.stringify(top) + ');'); return; }
        this.emit(this.targetName({ id: a.asname || top }) + ' = $.imp(' + JSON.stringify(a.asname ? a.name : top) + ');');
      }, this); return;
      case 'ImportFrom': this.lineMark(n);
        if (n.module.charAt(0) === '.') throw this.err('ImportError: import tương đối chưa được hỗ trợ (chương trình chạy một tệp)', n);
        n.names.forEach(function (a) { if (a.name === '*') { this.emit('Object.assign(globalThis, {}); /* import * bị bỏ qua */'); throw this.err('SyntaxError: from ... import * chưa được hỗ trợ', n); } this.emit(this.targetName({ id: a.asname || a.name }) + ' = $.impfrom(' + JSON.stringify(n.module) + ', ' + JSON.stringify(a.name) + ');'); }, this); return;
      case 'With': this.lineMark(n); this.withStmt(n); return;
    }
    throw this.err('Không hỗ trợ câu lệnh: ' + n.type, n);
  };
  G.augAssign = function (n) {
    var opMap = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '//': 'fdiv', '%': 'mod', '**': 'pow', '@': 'matmul', '<<': 'shl', '>>': 'shr', '&': 'band', '|': 'bor', '^': 'bxor' };
    var fname = n.op === '+' ? 'iadd' : n.op === '*' ? 'imul' : opMap[n.op], t = n.target, v = this.expr(n.value);
    if (t.type === 'Name') { var nm = this.targetName(t); this.emit(nm + ' = $.' + fname + '(' + this.expr(t) + ', ' + v + ');'); return; }
    if (t.type === 'Attribute') { var o = this.fresh('o'); this.emit('{ const ' + o + ' = ' + this.expr(t.value) + ';'); this.ind++; this.emit('$.sa(' + o + ', ' + JSON.stringify(t.attr) + ', $.' + fname + '($.ga(' + o + ', ' + JSON.stringify(t.attr) + '), ' + v + '));'); this.ind--; this.emit('}'); return; }
    if (t.type === 'Subscript') { var o2 = this.fresh('o'), k = this.fresh('k'); this.emit('{ const ' + o2 + ' = ' + this.expr(t.value) + ', ' + k + ' = ' + this.subscriptKey(t.slice) + ';'); this.ind++; this.emit('$.si(' + o2 + ', ' + k + ', $.' + fname + '($.gi(' + o2 + ', ' + k + '), ' + v + '));'); this.ind--; this.emit('}'); return; }
    throw this.err('SyntaxError: đích của phép gán tăng cường không hợp lệ', n);
  };
  G.forStmt = function (n) {
    this.lineMark(n);
    var ctx = this.loopBegin(); ctx.hasElse = n.orelse.length > 0;
    if (ctx.hasElse) { ctx.flag = this.fresh('brk'); this.emit('let ' + ctx.flag + ' = false;'); }
    if (n.async && !this.scope.isAsync) throw this.err("SyntaxError: 'async for' outside async function", n);
    var it = n.iter, isRange = !n.async && it.type === 'Call' && it.func.type === 'Name' && it.func.id === 'range' && !this.isBound('range') && !it.keywords.length && it.args.length >= 1 && it.args.length <= 3 && !it.args.some(function (a) { return a.type === 'Starred'; }) && n.target.type === 'Name';
    if (isRange) {
      var r = this.fresh('r'), i = this.fresh('i'), args = it.args.map(this.expr, this);
      this.emit('{ const ' + r + ' = $.rng(' + args.join(', ') + ');');
      this.emit('for (let ' + i + ' = ' + r + '[0]; ' + r + '[2] > 0 ? ' + i + ' < ' + r + '[1] : ' + i + ' > ' + r + '[1]; ' + i + ' += ' + r + '[2]) {');
      this.ind++; this.emit('$.tick(); ' + this.targetName(n.target) + ' = ' + i + ';'); this.ind--;
      this.body(n.body); this.emit('} }');
    } else {
      var v = this.fresh('e');
      this.emit(n.async ? 'for await (const ' + v + ' of $.ait(' + this.expr(it) + ')) {' : 'for (const ' + v + ' of $.it(' + this.expr(it) + ')) {');
      this.ind++; this.emit('$.tick();'); this.assignTo(n.target, v, n); this.ind--;
      this.body(n.body); this.emit('}');
    }
    this.loopStack.pop();
    if (ctx.hasElse) { this.emit('if (!' + ctx.flag + ') {'); this.body(n.orelse); this.emit('}'); }
  };
  G.isBound = function (id) {
    for (var sc = this.scope; sc; sc = sc.parent) { if (sc.kind === 'class' && sc !== this.scope) continue; if (sc.vars.has(id) || sc.params.has(id)) return true; if (sc.globals.has(id)) return this.moduleScope.vars.has(id); }
    return false;
  };
  G.tryStmt = function (n) {
    var hasFin = n.finalbody.length > 0, hasHandlers = n.handlers.length > 0;
    if (hasFin) { this.emit('try {'); this.ind++; }
    var ok = null;
    if (hasHandlers) {
      if (n.orelse.length) { ok = this.fresh('ok'); this.emit('let ' + ok + ' = false;'); }
      this.emit('try {'); this.body(n.body.concat([])); 
      if (ok) { this.ind++; this.emit(ok + ' = true;'); this.ind--; }
      var ev = this.fresh('x');
      this.emit('} catch (' + ev + '$raw) {'); this.ind++;
      this.emit('const ' + ev + ' = $.exc(' + ev + '$raw);');
      this.emit('if ($.isHalt(' + ev + ')) throw ' + ev + ';');
      this.excStack.push(ev);
      var first = true, self = this;
      n.handlers.forEach(function (h) {
        var test;
        if (!h.type) test = 'true'; else test = '$.isinst(' + ev + ', ' + self.expr(h.type) + ')';
        self.emit((first ? '' : '} else ') + 'if (' + test + ') {'); first = false;
        self.ind++; if (h.name) self.emit(self.targetName({ id: h.name }) + ' = ' + ev + ';'); self.ind--;
        self.body(h.body);
      });
      this.emit('} else { throw ' + ev + '; }');
      this.excStack.pop(); this.ind--; this.emit('}');
      if (ok) { this.emit('if (' + ok + ') {'); this.body(n.orelse); this.emit('}'); }
    } else { this.emit('{'); this.body(n.body); this.emit('}'); }
    if (hasFin) { this.ind--; this.emit('} finally {'); this.body(n.finalbody); this.emit('}'); }
  };
  G.withStmt = function (n) {
    if (n.async && !this.scope.isAsync) throw this.err("SyntaxError: 'async with' outside async function", n);
    var self = this, depth = 0;
    n.items.forEach(function (it) {
      var w = self.fresh('w'), err = self.fresh('err');
      self.emit('{ const ' + w + ' = ' + self.expr(it.expr) + '; const ' + w + 'v = ' + (n.async ? 'await ' : '') + '$.cm(' + w + ', ' + JSON.stringify(n.async ? '__aenter__' : '__enter__') + '); let ' + err + ' = false;'); self.ind++;
      if (it.vars) self.assignTo(it.vars, w + 'v', n);
      self.emit('try {'); self.ind++; it.$w = w; it.$err = err; depth++;
    });
    n.body.forEach(function (s) { self.stmt(s); });
    for (var i = n.items.length - 1; i >= 0; i--) {
      var it = n.items[i], ev = self.fresh('x');
      if (n.async) {
        self.ind--; self.emit('} catch (' + ev + '$raw) { ' + it.$err + ' = true; const ' + ev + ' = $.exc(' + ev + '$raw); if ($.isHalt(' + ev + ') || !$.t(await $.cm(' + it.$w + ', "__aexit__", ' + ev + '.$cls, ' + ev + ', null))) throw ' + ev + '; } finally { if (!' + it.$err + ') await $.cm(' + it.$w + ', "__aexit__", null, null, null); }');
        self.ind--; self.emit('}'); continue;
      }
      self.ind--; self.emit('} catch (' + ev + '$raw) { ' + it.$err + ' = true; const ' + ev + ' = $.exc(' + ev + '$raw); if ($.isHalt(' + ev + ') || !$.t($.cm(' + it.$w + ', "__exit__", ' + ev + '.$cls, ' + ev + ', null))) throw ' + ev + '; } finally { if (!' + it.$err + ') $.cm(' + it.$w + ', "__exit__", null, null, null); }');
      self.ind--; self.emit('}');
    }
  };
  // ── hàm
  G.paramSig = function (args) {
    var P = args.params.map(function (p) { return p.name; }), nd = args.params.filter(function (p) { return p.def; }).length;
    return '{ P: ' + JSON.stringify(P) + ', nd: ' + nd + ', star: ' + (args.vararg ? 'true' : 'false') + ', ko: ' + JSON.stringify(args.kwonly.map(function (p) { return p.name; })) + ', dstar: ' + (args.kwarg ? 'true' : 'false') + ' }';
  };
  G.funcExpr = function (name, args, bodyStmts, isLambda, node) {
    // trả về biểu thức JS tạo hàm. Mặc định tham số được tính tại thời điểm định nghĩa.
    var scope = new Scope(isLambda ? 'lambda' : 'function', this.scope);
    var self = this, defaults = [], defIdx = {};
    args.params.concat(args.kwonly).forEach(function (p) { if (p.def) { defIdx[p.name] = defaults.length; defaults.push(self.expr(p.def)); } });
    args.params.concat(args.kwonly).forEach(function (p) { scope.params.add(p.name); });
    if (args.vararg) scope.params.add(args.vararg); if (args.kwarg) scope.params.add(args.kwarg);
    var inClass = this.scope.kind === 'class';
    if (!isLambda) { analyze(bodyStmts, scope); } else { var tmpBody = [{ type: 'Expr', value: bodyStmts, line: node.line, col: node.col }]; analyze(tmpBody, scope); }
    if (inClass && args.params.length) { scope.firstParam = args.params[0].name; scope.classRef = this.scope.classRefSelf; }
    else if (this.scope.classRef && this.scope.kind !== 'class') { scope.classRef = this.scope.classRef; scope.firstParam = this.scope.firstParam; }
    var saveScope = this.scope, saveOut = this.out, saveInd = this.ind, saveLoops = this.loopStack, saveExc = this.excStack;
    this.scope = scope; this.out = []; this.ind = 1; this.loopStack = []; this.excStack = [];
    var jsParams = args.params.map(function (p) { return jsName(p.name); });
    var hasVa = !!args.vararg || args.kwonly.length > 0 || !!args.kwarg;
    var pro = [];
    if (hasVa) jsParams.push('...$va');
    var fname = name ? jsName(name) : '';
    // prologue
    if (hasVa) pro.push('const $K = $.takeKw($va);');
    args.params.forEach(function (p) {
      var jn = jsName(p.name);
      if (p.def) pro.push('if (' + jn + ' === undefined) ' + jn + ' = $D[' + defIdx[p.name] + '];');
      else pro.push('if (' + jn + ' === undefined) throw $.mkexc("TypeError", ' + JSON.stringify((name || '<lambda>') + '() missing required argument: ' + "'" + p.name + "'") + ');');
    });
    if (!hasVa) pro.push('if (arguments.length > ' + args.params.length + ') throw $.mkexc("TypeError", ' + JSON.stringify((name || '<lambda>') + '() takes ' + args.params.length + ' positional argument' + (args.params.length === 1 ? '' : 's') + ' but ') + ' + arguments.length + " were given");');
    if (args.vararg) pro.push('let ' + jsName(args.vararg) + ' = $.tup($va);');
    else if (hasVa) pro.push('if ($va.length) throw $.mkexc("TypeError", ' + JSON.stringify((name || '<lambda>') + '() takes ' + args.params.length + ' positional argument' + (args.params.length === 1 ? '' : 's') + ' but more were given') + ');');
    args.kwonly.forEach(function (p) {
      var jn = jsName(p.name);
      if (p.def) pro.push('let ' + jn + ' = ' + JSON.stringify(p.name) + ' in $K ? $K[' + JSON.stringify(p.name) + '] : $D[' + defIdx[p.name] + '];');
      else pro.push('if (!(' + JSON.stringify(p.name) + ' in $K)) throw $.mkexc("TypeError", ' + JSON.stringify((name || '<lambda>') + "() missing required keyword-only argument: '" + p.name + "'") + '); let ' + jn + ' = $K[' + JSON.stringify(p.name) + '];');
    });
    if (args.kwarg) pro.push('let ' + jsName(args.kwarg) + ' = $.kwDict($K, ' + JSON.stringify(args.kwonly.map(function (p) { return p.name; })) + ');');
    scope.isAsync = !!node.async;
    var bodyLines;
    if (isLambda) { this.emit('return ' + this.expr(bodyStmts) + ';'); }
    else { bodyStmts.forEach(function (s) { self.stmt(s); }); }
    bodyLines = this.out;
    var locals = Array.from(scope.vars).filter(function (v) { return !scope.params.has(v); }).map(jsName);
    if (scope.tempList) locals = locals.concat(scope.tempList);
    this.scope = saveScope; this.out = saveOut; this.ind = saveInd; this.loopStack = saveLoops; this.excStack = saveExc;
    var star = scope.isGen ? '*' : '';
    /* Tên nội bộ khác tên biến Python: tránh function-expression che biến ngoài, để gọi đệ quy đi qua decorator (lru_cache, memoize tự viết...) */
    var lines = [(node.async ? 'async ' : '') + 'function' + star + ' ' + (fname ? fname + '$fn' : '') + '(' + jsParams.join(', ') + ') {'];
    pro.forEach(function (l) { lines.push('  ' + l); });
    if (locals.length) lines.push('  let ' + locals.join(', ') + ';');
    bodyLines.forEach(function (l) { lines.push(l); });
    lines.push('}');
    var fnText = lines.join('\n');
    var wrapped = '$.fn(' + fnText + ', ' + this.paramSig(args) + ', ' + JSON.stringify(name || '<lambda>') + ')';
    if (defaults.length) return '(($D) => ' + wrapped + ')([' + defaults.join(', ') + '])';
    return wrapped;
  };
  G.funcDef = function (n) {
    var self = this;
    var fexpr = this.funcExpr(n.name, n.args, n.body, false, n);
    var js = fexpr;
    for (var i = n.decorators.length - 1; i >= 0; i--) js = this.callDecorator(n.decorators[i], js);
    this.emit(this.targetName({ id: n.name }) + ' = ' + js + ';');
  };
  G.callDecorator = function (dec, inner) {
    if (dec.type === 'Name' && dec.id === 'staticmethod' && !this.isBound('staticmethod')) return '$.B.staticmethod(' + inner + ')';
    return this.expr(dec) + '(' + inner + ')';
  };
  G.classDef = function (n) {
    var k = this.fresh('k'), scope = new Scope('class', this.scope), self = this;
    analyze(n.body, scope);
    scope.classRefSelf = k;
    var bases = n.bases.map(this.expr, this);
    this.emit('{ const ' + k + ' = $.newcls(' + JSON.stringify(n.name) + ', [' + bases.join(', ') + ']);');
    this.ind++;
    var locals = Array.from(scope.vars).map(function (v) { return v + '$c'; });
    if (locals.length) this.emit('let ' + locals.join(', ') + ';');
    var saveScope = this.scope; this.scope = scope; scope.classRef = k;
    var saveLoops = this.loopStack; this.loopStack = [];
    n.body.forEach(function (s) { self.stmt(s); });
    this.loopStack = saveLoops; this.scope = saveScope;
    var ns = Array.from(scope.vars).map(function (v) { return JSON.stringify(v) + ': ' + v + '$c'; });
    this.emit('$.endcls(' + k + ', {' + ns.join(', ') + '});');
    var js = k;
    for (var i = n.decorators.length - 1; i >= 0; i--) js = this.expr(n.decorators[i]) + '(' + js + ')';
    this.emit(this.targetName({ id: n.name }) + ' = ' + js + ';');
    this.ind--; this.emit('}');
  };
  // ── biểu thức
  G.exprStmt = function (e) { return this.expr(e); };
  G.cond = function (e) {
    switch (e.type) {
      case 'BoolOp': return '(' + e.values.map(this.cond, this).join(e.op === 'and' ? ' && ' : ' || ') + ')';
      case 'UnaryOp': if (e.op === 'not') return '!' + this.cond(e.operand); break;
      case 'Compare': return this.expr(e);
      case 'Const': if (e.value === 'True') return 'true'; if (e.value === 'False' || e.value === 'None') return 'false'; break;
    }
    return '$.t(' + this.expr(e) + ')';
  };
  var BINMAP = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '//': 'fdiv', '%': 'mod', '**': 'pow', '@': 'matmul', '<<': 'shl', '>>': 'shr', '&': 'band', '|': 'bor', '^': 'bxor' };
  var CMPMAP = { '==': 'eq', '!=': 'ne', '<': 'lt', '<=': 'le', '>': 'gt', '>=': 'ge', 'in': 'in', 'not in': 'nin' };
  G.numLit = function (n) {
    var t = n.text;
    if (n.isFloat) return this.constF(/^\./.test(t) ? '0' + t : t);
    if (/^0[xX]/.test(t) || /^0[oObB]/.test(t)) { var b = BigInt(t); return b <= 9007199254740991n ? String(b) : b + 'n'; }
    if (/^0\d+$/.test(t) && !/^0+$/.test(t)) throw this.err('SyntaxError: số thập phân không được bắt đầu bằng 0', n);
    var bi = BigInt(t); return bi <= 9007199254740991n ? String(bi) : bi + 'n';
  };
  G.expr = function (e) {
    switch (e.type) {
      case 'Await': if (!this.scope.isAsync) throw this.err("SyntaxError: 'await' outside async function", e); return '(await ' + this.expr(e.value) + ')';
      case 'Name': {
        if (e.id === '__name__' && !this.isBoundOther('__name__')) return '__name__';
        return this.resolve(e.id, e);
      }
      case 'Num': return this.numLit(e);
      case 'Bytes': return '$.bytesLit(' + JSON.stringify(e.value) + ')';
      case 'Str': return JSON.stringify(e.value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
      case 'FStr': return this.fstring(e.parts);
      case 'Const': return e.value === 'True' ? 'true' : e.value === 'False' ? 'false' : e.value === 'None' ? 'null' : '$.B.Ellipsis';
      case 'List': return '[' + e.elts.map(this.elt, this).join(', ') + ']';
      case 'Tuple': return '$.tup([' + e.elts.map(this.elt, this).join(', ') + '])';
      case 'Set': return '$.set([' + e.elts.map(this.elt, this).join(', ') + '])';
      case 'Dict': {
        if (e.keys.some(function (k) { return k === null; })) return '$.dictx([' + e.keys.map(function (k, i) { return k === null ? '$.spreadKw(' + this.expr(e.values[i]) + ')' : '[' + this.expr(k) + ', ' + this.expr(e.values[i]) + ']'; }, this).join(', ') + '])';
        return '$.dict([' + e.keys.map(function (k, i) { return '[' + this.expr(k) + ', ' + this.expr(e.values[i]) + ']'; }, this).join(', ') + '])';
      }
      case 'BinOp': {
        if (e.op === '**' && e.right.type === 'Num' && !e.right.isFloat && /^[0-9]+$/.test(e.right.text) && false) return '';
        return '$.' + BINMAP[e.op] + '(' + this.expr(e.left) + ', ' + this.expr(e.right) + ')';
      }
      case 'UnaryOp': {
        if (e.op === 'not') return '!' + this.cond(e.operand);
        if (e.op === '-' && e.operand.type === 'Num') { var lit = this.numLit(e.operand); if (e.operand.isFloat) return this.constF('-' + e.operand.text.replace(/^\./, '0.')); return '(-' + lit + ')'; }
        return '$.' + (e.op === '-' ? 'neg' : e.op === '+' ? 'pos' : 'inv') + '(' + this.expr(e.operand) + ')';
      }
      case 'BoolOp': {
        // giá trị: dùng biến tạm để giữ ngữ nghĩa Python (trả về toán hạng)
        var tmp = this.tmp(), parts = e.values.map(this.expr, this), js = parts[parts.length - 1];
        for (var i = parts.length - 2; i >= 0; i--) js = '(' + tmp + ' = ' + parts[i] + ', $.t(' + tmp + ') ? ' + (e.op === 'or' ? tmp + ' : ' + js : js + ' : ' + tmp) + ')';
        return js;
      }
      case 'Compare': return this.compare(e);
      case 'IfExp': return '(' + this.cond(e.test) + ' ? ' + this.expr(e.body) + ' : ' + this.expr(e.orelse) + ')';
      case 'Call': return this.call(e);
      case 'Attribute': return '$.ga(' + this.expr(e.value) + ', ' + JSON.stringify(e.attr) + ')';
      case 'Subscript': return '$.gi(' + this.expr(e.value) + ', ' + this.expr(e.slice) + ')';
      case 'Slice': return '$.sl(' + [e.lower, e.upper, e.step].map(function (x) { return x ? this.expr(x) : 'null'; }, this).join(', ') + ')';
      case 'Lambda': return this.funcExpr(null, e.args, e.body, true, e);
      case 'ListComp': return this.comprehension(e, 'list');
      case 'SetComp': return this.comprehension(e, 'set');
      case 'DictComp': return this.comprehension(e, 'dict');
      case 'GeneratorExp': return this.comprehension(e, 'gen');
      case 'NamedExpr': return '(' + this.targetName(e.target) + ' = ' + this.expr(e.value) + ')';
      case 'Yield': if (!this.inGenerator()) throw this.err("SyntaxError: 'yield' bên ngoài hàm", e); return '(yield ' + (e.value ? this.expr(e.value) : 'null') + ')';
      case 'YieldFrom': if (!this.inGenerator()) throw this.err("SyntaxError: 'yield' bên ngoài hàm", e); return '(yield* $.it(' + this.expr(e.value) + '))';
      case 'Starred': throw this.err('SyntaxError: không thể dùng biểu thức * ở đây', e);
    }
    throw this.err('Không hỗ trợ biểu thức: ' + e.type, e);
  };
  G.isBoundOther = function (id) { return this.isBound(id); };
  G.inGenerator = function () { var s = this.scope; return s.kind !== 'module' && s.kind !== 'class' && s.isGen; };
  G.elt = function (e) { return e.type === 'Starred' ? '...$.it(' + this.expr(e.value) + ')' : this.expr(e); };
  G.compare = function (e) {
    var self = this;
    function one(op, a, b) {
      if (op === 'is' || op === 'is not') {
        var neg = op === 'is not';
        if (b === 'null' || a === 'null') return '(' + a + (neg ? ' !== ' : ' === ') + b + ')';
        return '(' + a + (neg ? ' !== ' : ' === ') + b + ')';
      }
      return '$.' + CMPMAP[op] + '(' + a + ', ' + b + ')';
    }
    if (e.ops.length === 1) return one(e.ops[0], this.expr(e.left), this.expr(e.comparators[0]));
    var parts = [], prev = this.expr(e.left), temps = [];
    for (var i = 0; i < e.ops.length; i++) {
      var rhs = this.expr(e.comparators[i]);
      if (i < e.ops.length - 1) { var t = this.tmp(); parts.push(one(e.ops[i], prev, '(' + t + ' = ' + rhs + ')')); prev = t; }
      else parts.push(one(e.ops[i], prev, rhs));
    }
    return '(' + parts.join(' && ') + ')';
  };
  G.fstring = function (parts) {
    var self = this;
    var js = parts.map(function (p) {
      if (typeof p === 'string') return JSON.stringify(p);
      var v = self.expr(p.expr);
      if (p.conv) v = '$.conv(' + v + ', ' + JSON.stringify(p.conv) + ')';
      if (p.spec) { var sp = self.fstring(p.spec); return '$.fmt(' + v + ', ' + sp + ')'; }
      return p.conv ? v : '$.str(' + v + ')';
    });
    if (!js.length) return '""';
    if (js.length === 1 && typeof parts[0] !== 'string') return '(' + js[0] + ' + "")';
    return '(' + js.join(' + ') + ')';
  };
  G.call = function (e) {
    var f = e.func, hasStar = e.args.some(function (a) { return a.type === 'Starred'; }) || e.keywords.some(function (k) { return k.arg === null; }), self = this;
    // super()
    if (f.type === 'Name' && f.id === 'super' && !this.isBound('super')) {
      if (e.args.length === 2) return '$.sup(' + this.expr(e.args[0]) + ', ' + this.expr(e.args[1]) + ')';
      var s = this.scope; while (s && !s.classRef) s = s.parent;
      if (!s || !s.firstParam) throw this.err('RuntimeError: super() không có đối số chỉ dùng được trong phương thức của class', e);
      return '$.sup(' + s.classRef + ', ' + jsName(s.firstParam) + ')';
    }
    var posJs = function () { return '[' + e.args.map(self.elt, self).join(', ') + ']'; };
    var kwJs = function () {
      if (!e.keywords.length) return 'null';
      var plain = e.keywords.filter(function (k) { return k.arg !== null; }).map(function (k) { return JSON.stringify(k.arg) + ': ' + self.expr(k.value); });
      var js = '{' + plain.join(', ') + '}';
      e.keywords.filter(function (k) { return k.arg === null; }).forEach(function (k) { js = '$.kwMerge(' + js + ', ' + self.expr(k.value) + ')'; });
      return js;
    };
    var needTopAwait = false;
    if (this.asyncioTopAwait && this.scope.kind === 'module') {
      if (f.type === 'Attribute' && f.attr === 'run' && f.value.type === 'Name' && this.asyncioAliases.has(f.value.id)) needTopAwait = true;
      else if (f.type === 'Attribute' && f.attr === 'run_until_complete') needTopAwait = true;
      else if (f.type === 'Name' && this.asyncioRunAliases.has(f.id)) needTopAwait = true;
    }
    if (f.type === 'Attribute') {
      var o = this.expr(f.value);
      var isRunCall = needTopAwait && f.attr === 'run' && e.args.length === 1 && !hasStar && !e.keywords.length;
      var callExpr = isRunCall ? ('$.asyncioRun(() => ' + this.expr(e.args[0]) + ')')
        : (!hasStar && !e.keywords.length) ? ('$.cm(' + o + ', ' + JSON.stringify(f.attr) + (e.args.length ? ', ' + e.args.map(this.expr, this).join(', ') : '') + ')')
        : ('$.cmx(' + o + ', ' + JSON.stringify(f.attr) + ', ' + posJs() + ', ' + kwJs() + ')');
      return needTopAwait ? '(await ' + callExpr + ')' : callExpr;
    }
    var fj = this.expr(f);
    var isRunCall2 = needTopAwait && f.type === 'Name' && this.asyncioRunAliases.has(f.id) && e.args.length === 1 && !hasStar && !e.keywords.length;
    var callExpr2 = isRunCall2 ? ('$.asyncioRun(() => ' + this.expr(e.args[0]) + ')')
      : (hasStar || e.keywords.length) ? ('$.callx(' + fj + ', ' + posJs() + ', ' + kwJs() + ')')
      : (fj + '(' + e.args.map(this.expr, this).join(', ') + ')');
    return needTopAwait ? '(await ' + callExpr2 + ')' : callExpr2;
  };
  G.comprehension = function (e, kind) {
    var scope = new Scope('comp', this.scope), self = this;
    e.generators.forEach(function (g) { var names = []; targetNames(g.target, names); names.forEach(function (x) { scope.vars.add(x); }); });
    // biến NamedExpr trong comprehension thuộc scope bao ngoài
    var saveScope = this.scope, saveOut = this.out, saveInd = this.ind;
    // iterable đầu tiên được tính trong scope ngoài
    var firstIter = this.expr(e.generators[0].iter);
    this.scope = scope; this.out = []; this.ind = 1;
    var lines = [], acc = '$r';
    var emitLoops = function (gi) {
      var g = e.generators[gi], v = self.fresh('e');
      self.emit('for (const ' + v + ' of $.it(' + (gi === 0 ? '$first' : self.expr(g.iter)) + ')) {'); self.ind++;
      self.assignTo(g.target, v, e);
      var conds = g.ifs.map(function (c) { return self.cond(c); });
      var opened = false;
      if (conds.length) { self.emit('if (' + conds.join(' && ') + ') {'); self.ind++; opened = true; }
      if (gi + 1 < e.generators.length) emitLoops(gi + 1);
      else {
        if (kind === 'list') self.emit('$r.push(' + self.expr(e.elt) + ');');
        else if (kind === 'set') self.emit('$r.add(' + self.expr(e.elt) + ');');
        else if (kind === 'dict') self.emit('$r.set(' + self.expr(e.key) + ', ' + self.expr(e.value) + ');');
        else self.emit('yield ' + self.expr(e.elt) + ';');
      }
      if (opened) { self.ind--; self.emit('}'); }
      self.ind--; self.emit('}');
    };
    emitLoops(0);
    var body = this.out;
    var locals = Array.from(scope.vars).map(jsName); if (scope.tempList) locals = locals.concat(scope.tempList);
    this.scope = saveScope; this.out = saveOut; this.ind = saveInd;
    var decl = locals.length ? 'let ' + locals.join(', ') + '; ' : '';
    var inner = body.join('\n');
    if (kind === 'gen') return '(($first) => (function* () { ' + decl + '\n' + inner + '\n})())(' + firstIter + ')';
    var init = kind === 'list' ? '[]' : kind === 'set' ? 'new $.PySet()' : 'new $.Dict()';
    return '(($first) => { const $r = ' + (kind === 'list' ? '[]' : kind === 'set' ? '$.set([])' : '$.dict([])') + '; ' + decl + '\n' + inner + '\nreturn $r; })(' + firstIter + ')';
  };
  function compile(source) {
    var toks = tokenize(source), body = new Parser(toks).parseModule();
    var names = root.PyRuntime ? root.PyRuntime.BUILTIN_NAMES : [];
    var asyncUsed = false, asyncioAliases = new Set(), asyncioRunAliases = new Set();
    walkAll(body, function(n) {
      if (n.async || n.type === 'Await') asyncUsed = true;
      if (n.type === 'Import' && n.names) n.names.forEach(function (a) {
        if (a.name === 'asyncio') { asyncUsed = true; asyncioAliases.add(a.asname || 'asyncio'); }
      });
      if (n.type === 'ImportFrom' && n.module === 'asyncio' && n.names) {
        asyncUsed = true;
        n.names.forEach(function (a) { if (a.name === 'run') asyncioRunAliases.add(a.asname || 'run'); });
      }
    });
    var g = new Gen(names, { asyncioTopAwait: asyncUsed, asyncioAliases: asyncioAliases, asyncioRunAliases: asyncioRunAliases });
    var js = g.module(body);
    return { js: js, warnings: g.warnings, async: asyncUsed };
  }
  root.PyCompiler = { compile: compile, tokenize: tokenize, Parser: Parser };
})(typeof window !== 'undefined' ? window : globalThis);
