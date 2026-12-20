/* Python runtime cho trình biên dịch Python → JavaScript (chạy trong trình duyệt / iframe sandbox).
 * createPyRuntime phải tự chứa hoàn toàn (không tham chiếu biến ngoài) vì được serialize bằng toString() vào iframe. */
(function (root) {
  'use strict';
  function createPyRuntime(io) {
    'use strict';
    var $ = {};
    io = io || {};
    // ───────────────────────── kiểu dữ liệu cơ bản ─────────────────────────
    // Quy ước: số JS (safe integer) = int; BigInt = int lớn; Float = float; boolean = bool; null = None.
    function Float(v) { this.v = v; }
    Float.prototype.valueOf = function () { return this.v; };
    function Tup() { var a = []; Object.setPrototypeOf(a, Tup.prototype); return a; }
    Tup.prototype = Object.create(Array.prototype, { constructor: { value: Tup } });
    function mkTup(arr) { var t = Tup(); for (var i = 0; i < arr.length; i++) t.push(arr[i]); return t; }
    function isTup(x) { return x instanceof Tup; }
    function DictView(kind, arr) { var a = []; Object.setPrototypeOf(a, DictView.prototype); for (var i = 0; i < arr.length; i++) a.push(arr[i]); a.kind = kind; return a; }
    DictView.prototype = Object.create(Array.prototype, { constructor: { value: DictView } });
    function KW(o) { this.o = o; }
    function Slice(a, b, c) { this.start = a; this.stop = b; this.step = c; }
    function Dict() { this.m = new Map(); }
    function PySet(frozen) { this.m = new Map(); this.frozen = !!frozen; }
    function Range(a, b, c) { this.start = a; this.stop = b; this.step = c; this.len = rangeLen(a, b, c); }
    function Halt(msg) { this.message = msg; this.halt = true; }
    function StaticMethod(f) { this.f = f; }
    function ClassMethod(f) { this.f = f; }
    function Property(g, s, d) { this.fget = g; this.fset = s; this.fdel = d; }
    function PyObj(c) { this.$cls = c; this.$d = Object.create(null); }
    function SuperObj(cls, self) { this.cls = cls; this.self = self; }
    var toBig = BigInt;
    function norm(b) { return (b >= -9007199254740991n && b <= 9007199254740991n) ? Number(b) : b; }
    function rangeLen(a, b, c) { if (c > 0) return a < b ? Math.floor((b - a - 1) / c) + 1 : 0; return a > b ? Math.floor((a - b - 1) / -c) + 1 : 0; }
    $.Float = Float; $.KW = KW;
    $.F = function (v) { return new Float(v); };
    $.tup = mkTup;
    $.sl = function (a, b, c) { return new Slice(a, b, c); };
    // ───────────────────────── lỗi / ngoại lệ ─────────────────────────
    var classes = {};
    function newClass(name, bases, ns) {
      var cls = function () { var a = Array.prototype.slice.call(arguments); return construct(cls, a, null); };
      cls.$isclass = true; cls.$name = name; cls.$bases = bases; cls.$ns = ns || Object.create(null);
      cls.$mro = c3(cls, bases);
      return cls;
    }
    function c3(cls, bases) {
      if (!bases.length) return [cls];
      var seqs = bases.map(function (b) { return b.$mro.slice(); }); seqs.push(bases.slice());
      var out = [cls];
      while (true) {
        seqs = seqs.filter(function (s) { return s.length; });
        if (!seqs.length) return out;
        var cand = null;
        for (var i = 0; i < seqs.length; i++) {
          var c = seqs[i][0];
          if (!seqs.some(function (s) { return s.indexOf(c) > 0; })) { cand = c; break; }
        }
        if (!cand) throw mkexc('TypeError', 'Cannot create a consistent method resolution order (MRO)');
        out.push(cand);
        seqs = seqs.map(function (s) { return s[0] === cand ? s.slice(1) : s; });
      }
    }
    var objectCls = newClass('object', [], null);
    function builtinClass(name, base, call) { var c = newClass(name, [base || objectCls], null); c.$call = call || null; c.$builtin = true; classes[name] = c; return c; }
    function findAttr(cls, name) {
      var m = cls.$mro;
      for (var i = 0; i < m.length; i++) { var v = m[i].$ns[name]; if (v !== undefined) return v; }
      return undefined;
    }
    function mkexc(cname, msg) {
      var c = typeof cname === 'string' ? classes[cname] : cname;
      return construct(c, msg === undefined ? [] : [msg], null);
    }
    $.mkexc = mkexc;
    var excDefs = [
      ['BaseException', 'object'], ['Exception', 'BaseException'], ['ArithmeticError', 'Exception'], ['ZeroDivisionError', 'ArithmeticError'],
      ['OverflowError', 'ArithmeticError'], ['AssertionError', 'Exception'], ['AttributeError', 'Exception'], ['EOFError', 'Exception'],
      ['ImportError', 'Exception'], ['ModuleNotFoundError', 'ImportError'], ['LookupError', 'Exception'], ['IndexError', 'LookupError'],
      ['KeyError', 'LookupError'], ['NameError', 'Exception'], ['UnboundLocalError', 'NameError'], ['OSError', 'Exception'],
      ['RuntimeError', 'Exception'], ['RecursionError', 'RuntimeError'], ['NotImplementedError', 'RuntimeError'], ['StopIteration', 'Exception'], ['StopAsyncIteration', 'Exception'],
      ['SyntaxError', 'Exception'], ['TypeError', 'Exception'], ['ValueError', 'Exception'], ['UnicodeError', 'ValueError'],
      ['KeyboardInterrupt', 'BaseException'], ['SystemExit', 'BaseException'], ['GeneratorExit', 'BaseException'], ['MemoryError', 'Exception']
    ];
    classes.object = objectCls;
    excDefs.forEach(function (d) { classes[d[0]] = newClass(d[0], [d[1] === 'object' ? objectCls : classes[d[1]]], null); });
    var BaseExc = classes.BaseException;
    BaseExc.$ns.__init__ = function (self) { self.$d.args = mkTup(Array.prototype.slice.call(arguments, 1).filter(function (x) { return !(x instanceof KW); })); return null; };
    BaseExc.$ns.__str__ = function (self) { var a = self.$d.args || mkTup([]); if (a.length === 0) return ''; if (a.length === 1) return self.$cls.$mro.indexOf(classes.KeyError) >= 0 ? repr(a[0]) : str(a[0]); return str(a); };
    BaseExc.$ns.__repr__ = function (self) { var a = self.$d.args || mkTup([]); return self.$cls.$name + '(' + a.map(repr).join(', ') + (a.length === 1 ? '' : '') + ')'; };
    function isExc(o) { return o !== null && o !== undefined && o.$cls !== undefined && o.$cls.$mro.indexOf(BaseExc) >= 0; }
    // chuyển lỗi JS nội bộ thành ngoại lệ Python
    $.exc = function (e) {
      if (isExc(e) || (e && e.halt)) return e;
      if (e instanceof RangeError && /call stack|recursion/i.test(e.message)) return mkexc('RecursionError', 'maximum recursion depth exceeded');
      if (e instanceof RangeError && /Invalid (array|string) length|Array buffer allocation/i.test(e.message)) return mkexc('MemoryError', 'TRÀN BỘ NHỚ (out of memory)');
      if (e instanceof TypeError) return mkexc('TypeError', pyTypeMsg(e.message));
      if (e instanceof ReferenceError) return mkexc('NameError', e.message);
      if (e instanceof Error) return mkexc('RuntimeError', e.message);
      return mkexc('RuntimeError', String(e));
    };
    function pyTypeMsg(m) { var x = /^(.*) is not a function$/.exec(m); return x ? "object is not callable (" + x[1] + ")" : m; }
    $.raise = function (x, cause) {
      var e;
      if (typeof x === 'function' && x.$isclass) e = construct(x, [], null);
      else e = x;
      if (!isExc(e)) return mkexc('TypeError', 'exceptions must derive from BaseException');
      if (cause !== undefined) e.$d.__cause__ = cause;
      return e;
    };
    $.isinst = function (e, c) { return isinstance(e, c); };
    function excLine(e) {
      var name = e.$cls.$name, msg = str(e);
      return msg ? name + ': ' + msg : name;
    }
    $.excText = function (e) { return excLine(e); };
    // ───────────────────────── định danh / kiểu ─────────────────────────
    function typeOf(x) {
      if (x === null || x === undefined) return classes.NoneType;
      switch (typeof x) {
        case 'boolean': return classes.bool;
        case 'number': case 'bigint': return classes.int;
        case 'string': return classes.str;
        case 'function': return x.$isclass ? classes.type : (x.$cls !== undefined ? x.$cls : classes.function);
      }
      if (x.$cls !== undefined) return x.$cls;
      if (x instanceof Float) return classes.float;
      if (x instanceof Tup) return classes.tuple;
      if (x instanceof DictView) return classes[x.kind] || classes.list;
      if (Array.isArray(x)) return classes.list;
      if (x instanceof Dict) return classes.dict;
      if (x instanceof PySet) return x.frozen ? classes.frozenset : classes.set;
      if (x instanceof Range) return classes.range;
      if (x instanceof StaticMethod) return classes.staticmethod;
      if (x instanceof ClassMethod) return classes.classmethod;
      if (x instanceof Property) return classes.property;
      if (x.$ismod) return classes.module;
      if (typeof x.next === 'function' && typeof x[Symbol.iterator] === 'function') return classes.generator;
      return objectCls;
    }
    function isinstance(x, c) {
      if (c instanceof Tup || (Array.isArray(c))) { for (var i = 0; i < c.length; i++) if (isinstance(x, c[i])) return true; return false; }
      if (typeof c !== 'function' || !c.$isclass) throw mkexc('TypeError', 'isinstance() arg 2 must be a type, a tuple of types, or a union');
      return typeOf(x).$mro.indexOf(c) >= 0;
    }
    function tname(x) { return typeOf(x).$name; }
    // ───────────────────────── băm / khóa ─────────────────────────
    var idCounter = 0x7f3a0000, idMap = new WeakMap();
    function idOf(o) { var v = idMap.get(o); if (!v) { idCounter += 0x30; v = idCounter; idMap.set(o, v); } return v; }
    function hk(x) {
      switch (typeof x) {
        case 'string': return x;
        case 'number': return x;
        case 'bigint': return norm(x);
        case 'boolean': return x ? 1 : 0;
      }
      if (x === null || x === undefined) return '\u0000N';
      if (x instanceof Float) return Number.isInteger(x.v) ? (Number.isSafeInteger(x.v) ? x.v : norm(BigInt(x.v))) : x.v;
      if (x instanceof Tup) return '\u0000T(' + x.map(function (e) { var k = hk(e); return (typeof k) + ':' + String(k); }).join('\u0001') + ')';
      if (x instanceof PySet && x.frozen) return '\u0000S(' + Array.from(x.m.keys()).map(String).sort().join('\u0001') + ')';
      if (x.$cls !== undefined) {
        var h = findAttr(x.$cls, '__hash__');
        if (h !== undefined && h !== null && typeof h === 'function') return '\u0000H' + String(h(x));
        if (findAttr(x.$cls, '__eq__') !== undefined && findAttr(x.$cls, '__hash__') === undefined && x.$cls.$mro.some(function (k) { return k.$ns.__eq__ !== undefined; })) throw mkexc('TypeError', "unhashable type: '" + x.$cls.$name + "'");
      }
      if (Array.isArray(x) || x instanceof Dict || x instanceof PySet) throw mkexc('TypeError', "unhashable type: '" + tname(x) + "'");
      return x;
    }
    Dict.prototype.get = function (k) { var e = this.m.get(hk(k)); return e === undefined ? undefined : e[1]; };
    Dict.prototype.set = function (k, v) { var key = hk(k), e = this.m.get(key); if (e) e[1] = v; else this.m.set(key, [k, v]); };
    Dict.prototype.has = function (k) { return this.m.has(hk(k)); };
    Dict.prototype.del = function (k) { return this.m.delete(hk(k)); };
    PySet.prototype.has = function (k) { return this.m.has(hk(k)); };
    PySet.prototype.add = function (k) { var key = hk(k); if (!this.m.has(key)) this.m.set(key, k); };
    PySet.prototype.del = function (k) { return this.m.delete(hk(k)); };
    PySet.prototype.items = function () { return Array.from(this.m.values()); };
    $.dict = function (pairs) { var d = new Dict(); for (var i = 0; i < pairs.length; i++) d.set(pairs[i][0], pairs[i][1]); return d; };
    $.dictx = function (parts) { // parts: [k,v] hoặc {$spread: mapping}
      var d = new Dict();
      parts.forEach(function (p) { if (p && p.$spread !== undefined) { var s = p.$spread; if (!(s instanceof Dict)) throw mkexc('TypeError', "'" + tname(s) + "' object is not a mapping"); s.m.forEach(function (e) { d.set(e[0], e[1]); }); } else d.set(p[0], p[1]); });
      return d;
    };
    $.spreadKw = function (x) { return { $spread: x }; };
    $.set = function (arr) { var s = new PySet(false); for (var i = 0; i < arr.length; i++) s.add(arr[i]); return s; };
    // ───────────────────────── định dạng chuỗi ─────────────────────────
    function floatRepr(v) {
      if (Number.isNaN(v)) return 'nan'; if (v === Infinity) return 'inf'; if (v === -Infinity) return '-inf';
      if (v === 0) return Object.is(v, -0) ? '-0.0' : '0.0';
      var s = v.toExponential(), p = s.split('e'), m = p[0], e = parseInt(p[1], 10), neg = m[0] === '-';
      if (neg) m = m.slice(1);
      var digits = m.replace('.', ''), out;
      if (e >= -4 && e < 16) {
        if (e >= 0) out = digits.length <= e + 1 ? digits + '0'.repeat(e + 1 - digits.length) + '.0' : digits.slice(0, e + 1) + '.' + digits.slice(e + 1);
        else out = '0.' + '0'.repeat(-e - 1) + digits;
      } else out = digits[0] + (digits.length > 1 ? '.' + digits.slice(1) : '') + 'e' + (e < 0 ? '-' : '+') + String(Math.abs(e)).padStart(2, '0');
      return (neg ? '-' : '') + out;
    }
    function reprStr(s) {
      var q = s.indexOf("'") >= 0 && s.indexOf('"') < 0 ? '"' : "'", out = q;
      for (var i = 0; i < s.length; i++) {
        var ch = s[i], c = s.charCodeAt(i);
        if (ch === q || ch === '\\') out += '\\' + ch;
        else if (ch === '\n') out += '\\n'; else if (ch === '\r') out += '\\r'; else if (ch === '\t') out += '\\t';
        else if (c < 32 || c === 127) out += '\\x' + (c < 16 ? '0' : '') + c.toString(16);
        else out += ch;
      }
      return out + q;
    }
    var reprDepth = 0;
    function repr(x) {
      switch (typeof x) {
        case 'string': return reprStr(x);
        case 'boolean': return x ? 'True' : 'False';
        case 'number': return String(x);
        case 'bigint': return x.toString();
        case 'undefined': return 'None';
      }
      if (x === null) return 'None';
      if (x instanceof Float) return floatRepr(x.v);
      if (x.$cls !== undefined) {
        var r = findAttr(x.$cls, '__repr__');
        if (r !== undefined) return String(r(x));
        return '<__main__.' + x.$cls.$name + ' object at 0x' + idOf(x).toString(16) + '>';
      }
      if (reprDepth > 60) return '...';
      reprDepth++;
      try {
        if (x instanceof Tup) return '(' + x.map(repr).join(', ') + (x.length === 1 ? ',)' : ')');
        if (x instanceof DictView) return 'dict_' + x.kind.replace('dict_', '') + '([' + Array.prototype.map.call(x, repr).join(', ') + '])';
        if (Array.isArray(x)) return '[' + x.map(repr).join(', ') + ']';
        if (x instanceof Dict) { var parts = []; x.m.forEach(function (e) { parts.push(repr(e[0]) + ': ' + repr(e[1])); }); return '{' + parts.join(', ') + '}'; }
        if (x instanceof PySet) { var it = x.items(); if (!it.length) return x.frozen ? 'frozenset()' : 'set()'; return (x.frozen ? 'frozenset({' : '{') + it.map(repr).join(', ') + (x.frozen ? '})' : '}'); }
        if (x instanceof Range) return 'range(' + x.start + ', ' + x.stop + (x.step !== 1 ? ', ' + x.step : '') + ')';
      } finally { reprDepth--; }
      if (typeof x === 'function') {
        if (x.$isclass) return "<class '" + (x.$builtin ? '' : '__main__.') + x.$name + "'>";
        if (x.$bound) return '<bound method ' + (x.$name || '?') + ' of ' + repr(x.$self) + '>';
        return x.$builtinFn ? '<built-in function ' + x.$name + '>' : '<function ' + (x.$name || '<lambda>') + ' at 0x' + idOf(x).toString(16) + '>';
      }
      if (x.$ismod) return "<module '" + x.__name__ + "'>";
      if (typeof x.next === 'function') return '<generator object at 0x' + idOf(x).toString(16) + '>';
      return '<object>';
    }
    function str(x) {
      switch (typeof x) {
        case 'string': return x;
        case 'boolean': return x ? 'True' : 'False';
        case 'number': return String(x);
        case 'bigint': return x.toString();
        case 'undefined': throw mkexc('UnboundLocalError', 'biến được dùng trước khi gán giá trị');
      }
      if (x !== null && x.$cls !== undefined) {
        var s = findAttr(x.$cls, '__str__');
        if (s !== undefined) return String(s(x));
      }
      return repr(x);
    }
    $.str = str; $.repr = repr;
    // ───────────────────────── số học ─────────────────────────
    function toNum(x) { // → số JS (cho thao tác float)
      if (typeof x === 'number') return x;
      if (x instanceof Float) return x.v;
      if (typeof x === 'bigint') return Number(x);
      if (typeof x === 'boolean') return x ? 1 : 0;
      return NaN;
    }
    function isNumeric(x) { return typeof x === 'number' || typeof x === 'bigint' || typeof x === 'boolean' || x instanceof Float; }
    function isIntLike(x) { return typeof x === 'number' || typeof x === 'bigint' || typeof x === 'boolean'; }
    function big(x) { return typeof x === 'bigint' ? x : BigInt(x === true ? 1 : x === false ? 0 : x); }
    function opErr(sym, a, b) { return mkexc('TypeError', "unsupported operand type(s) for " + sym + ": '" + tname(a) + "' and '" + tname(b) + "'"); }
    function dunder(a, b, name, rname, sym) {
      if (a !== null && a !== undefined && a.$cls !== undefined) { var f = findAttr(a.$cls, name); if (f !== undefined) { var r = f(a, b); if (r !== NotImpl) return r; } }
      if (b !== null && b !== undefined && b.$cls !== undefined) { var g = findAttr(b.$cls, rname); if (g !== undefined) { var r2 = g(b, a); if (r2 !== NotImpl) return r2; } }
      throw opErr(sym, a, b);
    }
    var NotImpl = { $notimpl: true };
    $.add = function (a, b) {
      if (typeof a === 'number' && typeof b === 'number') { var r = a + b; return Number.isSafeInteger(r) ? r : norm(BigInt(a) + BigInt(b)); }
      if (typeof a === 'string' && typeof b === 'string') return a + b;
      return addSlow(a, b);
    };
    function addSlow(a, b) {
      if (isNumeric(a) && isNumeric(b)) {
        if (a instanceof Float || b instanceof Float) return new Float(toNum(a) + toNum(b));
        return norm(big(a) + big(b));
      }
      if (Array.isArray(a) && Array.isArray(b) && !(a instanceof DictView) && !(b instanceof DictView)) {
        if ((a instanceof Tup) !== (b instanceof Tup)) throw mkexc('TypeError', 'can only concatenate ' + tname(a) + ' (not "' + tname(b) + '") to ' + tname(a));
        var c = Array.prototype.concat.call([], a, b); return a instanceof Tup ? mkTup(c) : c;
      }
      if (typeof a === 'string' || typeof b === 'string') {
        if (typeof a === 'string' && !(b && b.$cls !== undefined)) throw mkexc('TypeError', 'can only concatenate str (not "' + tname(b) + '") to str');
      }
      return dunder(a, b, '__add__', '__radd__', '+');
    }
    $.sub = function (a, b) {
      if (typeof a === 'number' && typeof b === 'number') { var r = a - b; return Number.isSafeInteger(r) ? r : norm(BigInt(a) - BigInt(b)); }
      if (isNumeric(a) && isNumeric(b)) { if (a instanceof Float || b instanceof Float) return new Float(toNum(a) - toNum(b)); return norm(big(a) - big(b)); }
      if (a instanceof PySet && b instanceof PySet) return setOp(a, b, 'difference');
      return dunder(a, b, '__sub__', '__rsub__', '-');
    };
    $.mul = function (a, b) {
      if (typeof a === 'number' && typeof b === 'number') { var r = a * b; return Number.isSafeInteger(r) ? r : norm(BigInt(a) * BigInt(b)); }
      if (isNumeric(a) && isNumeric(b)) { if (a instanceof Float || b instanceof Float) return new Float(toNum(a) * toNum(b)); return norm(big(a) * big(b)); }
      var seq = null, n = null;
      if ((typeof a === 'string' || (Array.isArray(a) && !(a instanceof DictView))) && isIntLike(b)) { seq = a; n = b; }
      else if ((typeof b === 'string' || (Array.isArray(b) && !(b instanceof DictView))) && isIntLike(a)) { seq = b; n = a; }
      if (seq !== null) {
        n = Math.max(0, Number(n));
        if (typeof seq === 'string') return seq.repeat(n);
        var out = []; for (var i = 0; i < n; i++) for (var j = 0; j < seq.length; j++) out.push(seq[j]);
        return seq instanceof Tup ? mkTup(out) : out;
      }
      return dunder(a, b, '__mul__', '__rmul__', '*');
    };
    $.div = function (a, b) {
      if (isNumeric(a) && isNumeric(b)) { var y = toNum(b); if (y === 0) throw mkexc('ZeroDivisionError', 'division by zero'); return new Float(toNum(a) / y); }
      return dunder(a, b, '__truediv__', '__rtruediv__', '/');
    };
    $.fdiv = function (a, b) {
      if (typeof a === 'number' && typeof b === 'number') {
        if (b === 0) throw mkexc('ZeroDivisionError', 'integer division or modulo by zero');
        var q = Math.floor(a / b);
        if (Math.abs(a) > 4503599627370496) return norm(bigFloorDiv(BigInt(a), BigInt(b)));
        return q === 0 ? 0 : q;
      }
      if (isNumeric(a) && isNumeric(b)) {
        if (a instanceof Float || b instanceof Float) { var y = toNum(b); if (y === 0) throw mkexc('ZeroDivisionError', 'float floor division by zero'); return new Float(Math.floor(toNum(a) / y)); }
        var bb = big(b); if (bb === 0n) throw mkexc('ZeroDivisionError', 'integer division or modulo by zero');
        return norm(bigFloorDiv(big(a), bb));
      }
      return dunder(a, b, '__floordiv__', '__rfloordiv__', '//');
    };
    function bigFloorDiv(a, b) { var q = a / b; if ((a % b !== 0n) && ((a < 0n) !== (b < 0n))) q -= 1n; return q; }
    $.mod = function (a, b) {
      if (typeof a === 'number' && typeof b === 'number') {
        if (b === 0) throw mkexc('ZeroDivisionError', 'integer division or modulo by zero');
        var r = a % b; if (r !== 0 && (r < 0) !== (b < 0)) r += b; return r === 0 ? 0 : r;
      }
      if (typeof a === 'string') return percentFormat(a, b);
      if (isNumeric(a) && isNumeric(b)) {
        if (a instanceof Float || b instanceof Float) { var y = toNum(b); if (y === 0) throw mkexc('ZeroDivisionError', 'float modulo'); var x = toNum(a), m = x % y; if (m !== 0 && (m < 0) !== (y < 0)) m += y; return new Float(m); }
        var bb = big(b); if (bb === 0n) throw mkexc('ZeroDivisionError', 'integer division or modulo by zero');
        var rr = big(a) % bb; if (rr !== 0n && (rr < 0n) !== (bb < 0n)) rr += bb; return norm(rr);
      }
      return dunder(a, b, '__mod__', '__rmod__', '%');
    };
    $.pow = function (a, b, m) {
      if (m !== undefined && m !== null) {
        var base = big(a), e = big(b), mod = big(m), res = 1n; base = ((base % mod) + mod) % mod;
        while (e > 0n) { if (e & 1n) res = (res * base) % mod; base = (base * base) % mod; e >>= 1n; }
        return norm(res);
      }
      if (isNumeric(a) && isNumeric(b)) {
        if (isIntLike(a) && isIntLike(b)) {
          if (b >= 0) { var r = Math.pow(Number(a), Number(b)); if (Number.isSafeInteger(r)) return r; return norm(big(a) ** big(b)); }
          var x = toNum(a); if (x === 0) throw mkexc('ZeroDivisionError', '0.0 cannot be raised to a negative power');
          return new Float(Math.pow(x, toNum(b)));
        }
        var xa = toNum(a), xb = toNum(b);
        if (xa === 0 && xb < 0) throw mkexc('ZeroDivisionError', '0.0 cannot be raised to a negative power');
        return new Float(Math.pow(xa, xb));
      }
      return dunder(a, b, '__pow__', '__rpow__', '** or pow()');
    };
    $.neg = function (a) {
      if (typeof a === 'number') return a === 0 ? 0 : -a;
      if (a instanceof Float) return new Float(-a.v);
      if (typeof a === 'bigint') return norm(-a);
      if (typeof a === 'boolean') return a ? -1 : 0;
      if (a !== null && a.$cls !== undefined) { var f = findAttr(a.$cls, '__neg__'); if (f) return f(a); }
      throw mkexc('TypeError', "bad operand type for unary -: '" + tname(a) + "'");
    };
    $.pos = function (a) { if (isNumeric(a)) return typeof a === 'boolean' ? (a ? 1 : 0) : a; if (a !== null && a.$cls !== undefined) { var f = findAttr(a.$cls, '__pos__'); if (f) return f(a); } throw mkexc('TypeError', "bad operand type for unary +: '" + tname(a) + "'"); };
    $.inv = function (a) { if (isIntLike(a)) return norm(~big(a)); throw mkexc('TypeError', "bad operand type for unary ~: '" + tname(a) + "'"); };
    function bitop(sym, name, fn) {
      return function (a, b) {
        if (isIntLike(a) && isIntLike(b)) {
          if (typeof a === 'boolean' && typeof b === 'boolean' && sym !== '<<' && sym !== '>>') return !!Number(fn(big(a), big(b)));
          return norm(fn(big(a), big(b)));
        }
        if (a instanceof PySet && b instanceof PySet) { if (sym === '&') return setOp(a, b, 'intersection'); if (sym === '|') return setOp(a, b, 'union'); if (sym === '^') return setOp(a, b, 'symmetric_difference'); }
        return dunder(a, b, '__' + name + '__', '__r' + name + '__', sym);
      };
    }
    $.band = bitop('&', 'and', function (x, y) { return x & y; });
    $.bor = bitop('|', 'or', function (x, y) { return x | y; });
    $.bxor = bitop('^', 'xor', function (x, y) { return x ^ y; });
    $.shl = bitop('<<', 'lshift', function (x, y) { if (y < 0n) throw mkexc('ValueError', 'negative shift count'); return x << y; });
    $.shr = bitop('>>', 'rshift', function (x, y) { if (y < 0n) throw mkexc('ValueError', 'negative shift count'); return x >> y; });
    $.matmul = function (a, b) { return dunder(a, b, '__matmul__', '__rmatmul__', '@'); };
    $.iadd = function (a, b) {
      if (Array.isArray(a) && !(a instanceof Tup) && !(a instanceof DictView)) { var it = iterToArray(b); for (var i = 0; i < it.length; i++) a.push(it[i]); return a; }
      if (a !== null && a !== undefined && a.$cls !== undefined) { var f = findAttr(a.$cls, '__iadd__'); if (f) return f(a, b); }
      return $.add(a, b);
    };
    $.imul = function (a, b) { if (Array.isArray(a) && !(a instanceof Tup) && isIntLike(b)) { var c = a.slice(), n = Math.max(0, Number(b)); a.length = 0; for (var i = 0; i < n; i++) for (var j = 0; j < c.length; j++) a.push(c[j]); return a; } return $.mul(a, b); };
    // ───────────────────────── so sánh ─────────────────────────
    function eq(a, b) {
      if (a === b) return !(a instanceof Float && Number.isNaN(a.v));
      var ta = typeof a, tb = typeof b;
      if (ta === 'string' || tb === 'string') return false;
      if (a === null || b === null || a === undefined || b === undefined) return false;
      if (isNumeric(a) && isNumeric(b)) { if (a instanceof Float || b instanceof Float) return toNum(a) === toNum(b); if (ta === 'bigint' || tb === 'bigint') return big(a) === big(b); return toNum(a) === toNum(b); }
      if (a.$cls !== undefined) { var f = findAttr(a.$cls, '__eq__'); if (f !== undefined) { var r = f(a, b); if (r !== NotImpl) return $.t(r); } if (b.$cls !== undefined) { var g = findAttr(b.$cls, '__eq__'); if (g !== undefined) { var r2 = g(b, a); if (r2 !== NotImpl) return $.t(r2); } } return false; }
      if (b.$cls !== undefined) { var g2 = findAttr(b.$cls, '__eq__'); if (g2 !== undefined) { var r3 = g2(b, a); if (r3 !== NotImpl) return $.t(r3); } return false; }
      if (Array.isArray(a) && Array.isArray(b)) {
        if ((a instanceof Tup) !== (b instanceof Tup) || a.length !== b.length) return false;
        for (var i = 0; i < a.length; i++) if (!eq(a[i], b[i])) return false; return true;
      }
      if (a instanceof Dict && b instanceof Dict) {
        if (a.m.size !== b.m.size) return false;
        var ok = true; a.m.forEach(function (e, k) { var o = b.m.get(k); if (o === undefined || !eq(e[1], o[1])) ok = false; }); return ok;
      }
      if (a instanceof PySet && b instanceof PySet) { if (a.m.size !== b.m.size) return false; var ok2 = true; a.m.forEach(function (v, k) { if (!b.m.has(k)) ok2 = false; }); return ok2; }
      if (a instanceof Range && b instanceof Range) return a.len === b.len && (a.len === 0 || (a.start === b.start && a.step === b.step));
      return false;
    }
    // Match into a fresh binding map; failed alternatives never leak captures.
    $.matchPattern = function(subject, alternatives) {
      function match(v, p, out) {
        if (p.kind === 'any') return true;
        if (p.kind === 'literal') return eq(v, p.value);
        if (p.kind === 'capture') { out[p.name] = v; return true; }
        if (p.kind === 'map') {
          if (!(v instanceof Dict)) return false;
          var used = new Set();
          for (var m = 0; m < p.entries.length; m++) {
            var entry = p.entries[m], key = hk(entry.key), pair = v.m.get(key);
            if (!pair || !match(pair[1], entry.pattern, out)) return false;
            used.add(key);
          }
          if (p.rest) { var rest = new Dict(); v.m.forEach(function(pair,k){ if (!used.has(k)) rest.set(pair[0],pair[1]); }); out[p.rest] = rest; }
          return true;
        }
        if (p.kind === 'class') {
          if (!isinstance(v, p.cls)) return false;
          var attrs = [], args = p.positional;
          if (args.length) {
            var ma = findAttr(p.cls, '__match_args__');
            if (ma === undefined) ma = [];
            if (!(ma instanceof Tup)) throw mkexc('TypeError', '__match_args__ must be a tuple');
            if (args.length > ma.length) throw mkexc('TypeError', p.cls.$name + ' accepts ' + ma.length + ' positional sub-patterns');
            for (var j = 0; j < args.length; j++) attrs.push({name:ma[j], pattern:args[j]});
          }
          attrs = attrs.concat(p.keywords);
          var seen = new Set();
          for (var j = 0; j < attrs.length; j++) {
            var a = attrs[j];
            if (typeof a.name !== 'string' || seen.has(a.name)) throw mkexc('TypeError', 'invalid or duplicate class pattern attribute');
            seen.add(a.name);
            var val; try { val = $.ga(v,a.name); } catch(e) { if (isinstance(e, classes.AttributeError)) return false; throw e; }
            if (!match(val,a.pattern,out)) return false;
          }
          return true;
        }
        if (p.kind !== 'seq' || !Array.isArray(v) || v instanceof DictView) return false;
        var parts = p.parts, star = parts.findIndex(function(x) { return x.kind === 'star'; });
        if (star < 0 && v.length !== parts.length || star >= 0 && v.length < parts.length - 1) return false;
        for (var i = 0; i < parts.length; i++) {
          var part = parts[i];
          if (i === star) { if (part.name !== '_') out[part.name] = Array.prototype.slice.call(v, i, v.length - (parts.length - i - 1)); }
          else { var j = star >= 0 && i > star ? v.length - (parts.length - i) : i; if (!match(v[j], part, out)) return false; }
        }
        return true;
      }
      for (var i = 0; i < alternatives.length; i++) { var out = Object.create(null); if (match(subject, alternatives[i], out)) return out; }
      return null;
    };
    $.eq = eq; $.ne = function (a, b) { return !eq(a, b); };
    function cmpErr(sym, a, b) { return mkexc('TypeError', "'" + sym + "' not supported between instances of '" + tname(a) + "' and '" + tname(b) + "'"); }
    function cmp3(a, b, sym, name, rname) { // trả -1/0/1 hoặc ném lỗi
      if (isNumeric(a) && isNumeric(b)) {
        if (typeof a === 'bigint' || typeof b === 'bigint') { if (!(a instanceof Float) && !(b instanceof Float)) { var x = big(a), y = big(b); return x < y ? -1 : x > y ? 1 : 0; } }
        var p = toNum(a), q = toNum(b); if (Number.isNaN(p) || Number.isNaN(q)) return NaN; return p < q ? -1 : p > q ? 1 : 0;
      }
      if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
      if (Array.isArray(a) && Array.isArray(b) && !(a instanceof DictView) && ((a instanceof Tup) === (b instanceof Tup))) {
        var n = Math.min(a.length, b.length);
        for (var i = 0; i < n; i++) { if (!eq(a[i], b[i])) return cmp3(a[i], b[i], sym, name, rname); }
        return a.length < b.length ? -1 : a.length > b.length ? 1 : 0;
      }
      if (a instanceof PySet && b instanceof PySet) { var sub = isSubset(a, b), sup = isSubset(b, a); return sub && sup ? 0 : sub ? -1 : sup ? 1 : NaN; }
      if (a !== null && a !== undefined && a.$cls !== undefined) { var f = findAttr(a.$cls, name); if (f !== undefined) { var r = f(a, b); if (r !== NotImpl) return { v: $.t(r) }; } }
      if (b !== null && b !== undefined && b.$cls !== undefined) { var g = findAttr(b.$cls, rname); if (g !== undefined) { var r2 = g(b, a); if (r2 !== NotImpl) return { v: $.t(r2) }; } }
      throw cmpErr(sym, a, b);
    }
    function mkcmp(sym, name, rname, test) {
      return function (a, b) {
        if (typeof a === 'number' && typeof b === 'number') return test(a < b ? -1 : a > b ? 1 : 0);
        var c = cmp3(a, b, sym, name, rname);
        if (typeof c === 'object') return c.v;
        return c !== c ? false : test(c);
      };
    }
    $.lt = mkcmp('<', '__lt__', '__gt__', function (c) { return c < 0; });
    $.le = mkcmp('<=', '__le__', '__ge__', function (c) { return c <= 0; });
    $.gt = mkcmp('>', '__gt__', '__lt__', function (c) { return c > 0; });
    $.ge = mkcmp('>=', '__ge__', '__le__', function (c) { return c >= 0; });
    function lessThan(a, b) { return $.lt(a, b); }
    // ───────────────────────── truthiness / chứa ─────────────────────────
    $.t = function (x) {
      if (x === true) return true; if (x === false || x === null || x === undefined) return false;
      switch (typeof x) {
        case 'number': return x !== 0; case 'string': return x.length > 0; case 'bigint': return x !== 0n;
      }
      if (x instanceof Float) return x.v !== 0;
      if (x.$cls !== undefined) {
        var b = findAttr(x.$cls, '__bool__'); if (b !== undefined) return $.t(b(x));
        var l = findAttr(x.$cls, '__len__'); if (l !== undefined) return Number(l(x)) !== 0;
        return true;
      }
      if (Array.isArray(x)) return x.length > 0;
      if (x instanceof Dict || x instanceof PySet) return x.m.size > 0;
      if (x instanceof Range) return x.len > 0;
      return true;
    };
    $.in = function (x, c) {
      if (typeof c === 'string') { if (typeof x !== 'string') throw mkexc('TypeError', "'in <string>' requires string as left operand, not " + tname(x)); return c.indexOf(x) >= 0; }
      if (Array.isArray(c)) { for (var i = 0; i < c.length; i++) if (eq(c[i], x)) return true; return false; }
      if (c instanceof Dict || c instanceof PySet) return c.has(x);
      if (c instanceof Range) { if (!isIntLike(x)) return false; var n = Number(x); return c.step > 0 ? (n >= c.start && n < c.stop && (n - c.start) % c.step === 0) : (n <= c.start && n > c.stop && (c.start - n) % -c.step === 0); }
      if (c !== null && c !== undefined && c.$cls !== undefined) {
        var f = findAttr(c.$cls, '__contains__'); if (f !== undefined) return $.t(f(c, x));
        var it = iterToArray(c); for (var j = 0; j < it.length; j++) if (eq(it[j], x)) return true; return false;
      }
      if (c !== null && c !== undefined && typeof c[Symbol.iterator] === 'function') { var arr = iterToArray(c); for (var k = 0; k < arr.length; k++) if (eq(arr[k], x)) return true; return false; }
      throw mkexc('TypeError', "argument of type '" + tname(c) + "' is not iterable");
    };
    $.nin = function (x, c) { return !$.in(x, c); };
    // ───────────────────────── lặp / unpack ─────────────────────────
    function iter(x) {
      if (typeof x === 'string') return x[Symbol.iterator]();
      if (Array.isArray(x)) return x[Symbol.iterator]();
      if (x instanceof Dict) return Array.from(x.m.values()).map(function (e) { return e[0]; })[Symbol.iterator]();
      if (x instanceof PySet) return x.items()[Symbol.iterator]();
      if (x instanceof Range) return rangeIter(x);
      if (x === null || x === undefined) throw mkexc('TypeError', "'NoneType' object is not iterable");
      if (x.$cls !== undefined) {
        var f = findAttr(x.$cls, '__iter__');
        if (f !== undefined) {
          var it = f(x);
          if (it !== null && it !== undefined && typeof it.next === 'function' && typeof it[Symbol.iterator] === 'function') return it;
          return adaptIterator(it);
        }
        var gi = findAttr(x.$cls, '__getitem__');
        if (gi !== undefined) return (function* () { for (var i = 0; ; i++) { try { yield gi(x, i); } catch (e) { if (isinstance(e, classes.IndexError)) return; throw e; } } })();
        throw mkexc('TypeError', "'" + x.$cls.$name + "' object is not iterable");
      }
      if (typeof x[Symbol.iterator] === 'function') return x[Symbol.iterator]();
      throw mkexc('TypeError', "'" + tname(x) + "' object is not iterable");
    }
    function adaptIterator(it) {
      var nx = it.$cls !== undefined ? findAttr(it.$cls, '__next__') : undefined;
      if (nx === undefined) throw mkexc('TypeError', "iter() returned non-iterator of type '" + tname(it) + "'");
      return (function* () { while (true) { var v; try { v = nx(it); } catch (e) { if (isinstance(e, classes.StopIteration)) return; throw e; } yield v; } })();
    }
    function* rangeIter(r) { if (r.step > 0) for (var i = r.start; i < r.stop; i += r.step) yield i; else for (var j = r.start; j > r.stop; j += r.step) yield j; }
    function iterToArray(x) { if (Array.isArray(x)) return x; if (typeof x === 'string') return Array.from(x); var out = [], it = iter(x), s; while (!(s = it.next()).done) out.push(s.value); return out; }
    $.it = function (x) { var it = iter(x); return { [Symbol.iterator]: function () { return it; } }; };
    // tạo đối tượng lặp được cho for-of (nhanh cho mảng)
    $.it = function (x) { if (Array.isArray(x)) return x; if (typeof x === 'string') return x; return { [Symbol.iterator]: function () { return iter(x); } }; };
    $.toArray = iterToArray;
    $.unpack = function (v, n) {
      var a = iterToArray(v);
      if (a.length !== n) throw mkexc('ValueError', a.length > n ? 'too many values to unpack (expected ' + n + ')' : 'not enough values to unpack (expected ' + n + ', got ' + a.length + ')');
      return a;
    };
    $.unpackS = function (v, pre, post) {
      var a = iterToArray(v);
      if (a.length < pre + post) throw mkexc('ValueError', 'not enough values to unpack (expected at least ' + (pre + post) + ', got ' + a.length + ')');
      return a.slice(0, pre).concat([a.slice(pre, a.length - post)], a.slice(a.length - post));
    };
    $.rng = function (a, b, c) {
      if (b === undefined) { b = a; a = 0; } if (c === undefined) c = 1;
      [a, b, c].forEach(function (x) { if (!isIntLike(x)) throw mkexc('TypeError', "'" + tname(x) + "' object cannot be interpreted as an integer"); });
      a = Number(a); b = Number(b); c = Number(c);
      if (c === 0) throw mkexc('ValueError', 'range() arg 3 must not be zero');
      return [a, b, c];
    };
    // bộ đếm bước + giới hạn thời gian
    // Không tính thời gian chờ người dùng nhập (prompt) vào giới hạn; dừng ngay khi bộ nhớ trình duyệt gần cạn → báo tràn bộ nhớ.
    var ticks = 0, t0 = Date.now(), timeLimit = io.timeLimitMs || 60000, rawRead = io.read;
    if (rawRead) io.read = function (q) { var s = Date.now(); try { return rawRead(q); } finally { t0 += Date.now() - s; } };
    function heapNear() { try { var pm = typeof performance !== 'undefined' && performance.memory; return !!(pm && pm.jsHeapSizeLimit && pm.usedJSHeapSize > pm.jsHeapSizeLimit * 0.8); } catch (e) { return false; } }
    $.tick = function () {
      if ((++ticks & 0x3fff) !== 0) return;
      if (heapNear()) throw new Halt('MemoryError: TRÀN BỘ NHỚ — bộ nhớ tăng quá mức (thường do vòng lặp vô hạn append / += / nhân list). Đã dừng chạy code.');
      if (Date.now() - t0 > timeLimit) throw new Halt('Vượt quá giới hạn thời gian chạy (' + Math.round(timeLimit / 1000) + 's) — có thể vòng lặp vô hạn.');
    };
    $.ln = 0;
    // ───────────────────────── truy cập phần tử ─────────────────────────
    function idxNorm(i, n, what) {
      if (typeof i === 'boolean') i = i ? 1 : 0;
      if (typeof i === 'bigint') i = Number(i);
      var k = i < 0 ? i + n : i;
      if (k < 0 || k >= n) throw mkexc('IndexError', what + ' index out of range');
      return k;
    }
    function sliceIdx(s, n) {
      var step = s.step === null || s.step === undefined ? 1 : Number(s.step);
      if (step === 0) throw mkexc('ValueError', 'slice step cannot be zero');
      var lo, hi;
      if (step > 0) { lo = s.start === null || s.start === undefined ? 0 : Number(s.start); hi = s.stop === null || s.stop === undefined ? n : Number(s.stop); if (lo < 0) lo = Math.max(0, lo + n); if (hi < 0) hi = Math.max(0, hi + n); lo = Math.min(lo, n); hi = Math.min(hi, n); }
      else { lo = s.start === null || s.start === undefined ? n - 1 : Number(s.start); hi = s.stop === null || s.stop === undefined ? -1 : Number(s.stop); if (lo < 0) lo += n; if (hi < -1 || (s.stop !== null && s.stop !== undefined && hi < 0)) hi += (s.stop !== null && s.stop !== undefined && Number(s.stop) < 0) ? n : 0; if (lo >= n) lo = n - 1; if (hi < -1) hi = -1; if (s.stop === null || s.stop === undefined) hi = -1; }
      var idx = []; if (step > 0) for (var i = lo; i < hi; i += step) idx.push(i); else for (var j = lo; j > hi; j += step) idx.push(j);
      return idx;
    }
    $.gi = function (o, k) {
      if (typeof k === 'number' && Array.isArray(o)) { var n = o.length; if (k >= 0 && k < n) return o[k]; if (k < 0 && k >= -n) return o[n + k]; throw mkexc('IndexError', (o instanceof Tup ? 'tuple' : 'list') + ' index out of range'); }
      return getitemSlow(o, k);
    };
    function getitemSlow(o, k) {
      if (k instanceof Slice) {
        if (typeof o === 'string') return sliceIdx(k, o.length).map(function (i) { return o[i]; }).join('');
        if (Array.isArray(o)) { var r = sliceIdx(k, o.length).map(function (i) { return o[i]; }); return o instanceof Tup ? mkTup(r) : r; }
        if (o instanceof Range) { var rr = sliceIdx(k, o.len).map(function (i) { return o.start + i * o.step; }); return rr; }
      }
      if (typeof o === 'string') return o[idxNorm(k, o.length, 'string')];
      if (Array.isArray(o)) return o[idxNorm(k, o.length, o instanceof Tup ? 'tuple' : 'list')];
      if (o instanceof Dict) {
        var v = o.get(k);
        if (v === undefined) { if (o.$default !== undefined) { var dv = o.$default(); o.set(k, dv); return dv; } throw construct(classes.KeyError, [k], null); }
        return v;
      }
      if (o instanceof Range) return o.start + idxNorm(k, o.len, 'range object') * o.step;
      if (o !== null && o !== undefined && o.$cls !== undefined) { var f = findAttr(o.$cls, '__getitem__'); if (f !== undefined) return f(o, k); }
      if (o !== null && o !== undefined && o.$ismod === undefined && o instanceof PySet) throw mkexc('TypeError', "'set' object is not subscriptable");
      throw mkexc('TypeError', "'" + tname(o) + "' object is not subscriptable");
    }
    $.si = function (o, k, v) {
      if (Array.isArray(o) && !(o instanceof Tup)) {
        if (k instanceof Slice) {
          var idx = sliceIdx(k, o.length), nv = iterToArray(v).slice(), step = k.step === null || k.step === undefined ? 1 : Number(k.step);
          if (step === 1) { var lo = idx.length ? idx[0] : (k.start === null || k.start === undefined ? 0 : Math.min(o.length, Math.max(0, Number(k.start) < 0 ? Number(k.start) + o.length : Number(k.start)))); Array.prototype.splice.apply(o, [lo, idx.length].concat(nv)); return; }
          if (nv.length !== idx.length) throw mkexc('ValueError', 'attempt to assign sequence of size ' + nv.length + ' to extended slice of size ' + idx.length);
          idx.forEach(function (i, j) { o[i] = nv[j]; }); return;
        }
        o[idxNorm(k, o.length, 'list assignment')] = v; return;
      }
      if (o instanceof Dict) { o.set(k, v); return; }
      if (o !== null && o !== undefined && o.$cls !== undefined) { var f = findAttr(o.$cls, '__setitem__'); if (f !== undefined) { f(o, k, v); return; } }
      throw mkexc('TypeError', "'" + tname(o) + "' object does not support item assignment");
    };
    $.di = function (o, k) {
      if (Array.isArray(o) && !(o instanceof Tup)) { if (k instanceof Slice) { var idx = sliceIdx(k, o.length).sort(function (a, b) { return b - a; }); idx.forEach(function (i) { o.splice(i, 1); }); return; } o.splice(idxNorm(k, o.length, 'list assignment'), 1); return; }
      if (o instanceof Dict) { if (!o.del(k)) throw construct(classes.KeyError, [k], null); return; }
      if (o !== null && o !== undefined && o.$cls !== undefined) { var f = findAttr(o.$cls, '__delitem__'); if (f !== undefined) { f(o, k); return; } }
      throw mkexc('TypeError', "'" + tname(o) + "' object doesn't support item deletion");
    };
    // ───────────────────────── thuộc tính / lớp ─────────────────────────
    function bind(f, self) {
      var b = function () { var a = [self]; for (var i = 0; i < arguments.length; i++) a.push(arguments[i]); return f.apply(null, a); };
      b.$bound = true; b.$self = self; b.$f = f; b.$name = f.$name;
      if (f.$sig) b.$sig = shiftSig(f.$sig);
      return b;
    }
    function shiftSig(s) { return { P: s.P.slice(1), nd: s.nd, star: s.star, ko: s.ko, dstar: s.dstar }; }
    function bindAttr(v, o, cls) {
      if (v instanceof StaticMethod) return v.f;
      if (v instanceof ClassMethod) return bind(v.f, cls);
      if (v instanceof Property) { if (!v.fget) throw mkexc('AttributeError', 'unreadable attribute'); return v.fget(o); }
      if (typeof v === 'function' && !v.$isclass && o !== null) return bind(v, o);
      return v;
    }
    function attrErr(o, name) { return mkexc('AttributeError', (o !== null && o !== undefined && typeof o === 'function' && o.$isclass ? "type object '" + o.$name + "'" : "'" + tname(o) + "' object") + " has no attribute '" + name + "'"); }
    $.ga = function (o, name) {
      if (o === null || o === undefined) throw mkexc('AttributeError', "'NoneType' object has no attribute '" + name + "'");
      var c = o.$cls;
      if (c !== undefined) {
        var v = findAttr(c, name);
        if (v instanceof Property) return v.fget ? v.fget(o) : (function () { throw mkexc('AttributeError', 'unreadable attribute'); })();
        var d = o.$d; if (name in d) return d[name];
        if (v !== undefined) return bindAttr(v, o, c);
        if (name === '__class__') return c;
        if (name === '__dict__') return $.dict(Object.keys(d).map(function (k) { return [k, d[k]]; }));
        var g = findAttr(c, '__getattr__'); if (g !== undefined) return g(o, name);
        throw attrErr(o, name);
      }
      if (typeof o === 'function') {
        if (o.$isclass) {
          var cv = findAttr(o, name);
          if (cv !== undefined) { if (cv instanceof StaticMethod) return cv.f; if (cv instanceof ClassMethod) return bind(cv.f, o); if (cv instanceof Property) return cv; return cv; }
          if (name === '__name__') return o.$name; if (name === '__mro__') return mkTup(o.$mro); if (name === '__bases__') return mkTup(o.$bases); if (name === '__dict__') return $.dict(Object.keys(o.$ns).map(function (k) { return [k, o.$ns[k]]; }));
          if (name === '__doc__') return null;
          throw attrErr(o, name);
        }
        if (name === '__name__') return o.$name || '<lambda>'; if (name === '__doc__') return null;
        if (name in o && name[0] !== '$') return o[name];
        throw attrErr(o, name);
      }
      if (o.$ismod) { if (name in o) return o[name]; throw mkexc('AttributeError', "module '" + o.__name__ + "' has no attribute '" + name + "'"); }
      var m = methodTable(o);
      if (m && m[name] !== undefined) { var f = m[name]; var bf = function () { var a = [o]; for (var i = 0; i < arguments.length; i++) a.push(arguments[i]); return f.apply(null, a); }; bf.$name = name; bf.$bound = true; bf.$self = o; bf.$builtinFn = true; return bf; }
      if (o instanceof Float) { if (name === 'real') return o; if (name === 'imag') return new Float(0); }
      if (typeof o === 'number' || typeof o === 'bigint' || typeof o === 'boolean') { if (name === 'real') return o; if (name === 'imag') return 0; if (name === 'numerator') return o; if (name === 'denominator') return 1; }
      if (o instanceof SuperObj) return superAttr(o, name);
      if (o instanceof Property) { if (name === 'setter') return function (f) { return new Property(o.fget, f, o.fdel); }; if (name === 'getter') return function (f) { return new Property(f, o.fset, o.fdel); }; if (name === 'deleter') return function (f) { return new Property(o.fget, o.fset, f); }; }
      throw attrErr(o, name);
    };
    function superAttr(s, name) {
      var mro = typeOf(s.self).$mro; if (s.self.$cls === undefined && typeof s.self === 'function') mro = s.self.$mro;
      var i = mro.indexOf(s.cls);
      for (var j = i + 1; j < mro.length; j++) {
        var v = mro[j].$ns[name];
        if (v !== undefined) {
          if (v instanceof StaticMethod) return v.f;
          if (v instanceof ClassMethod) return bind(v.f, typeof s.self === 'function' ? s.self : s.self.$cls);
          if (v instanceof Property) return v.fget(s.self);
          return typeof v === 'function' ? bind(v, s.self) : v;
        }
      }
      if (name === '__init__') return function () { return null; };
      throw mkexc('AttributeError', "'super' object has no attribute '" + name + "'");
    }
    $.sup = function (cls, self) { return new SuperObj(cls, self); };
    $.sa = function (o, name, v) {
      if (o === null || o === undefined) throw mkexc('AttributeError', "'NoneType' object has no attribute '" + name + "'");
      if (o.$cls !== undefined) {
        var p = findAttr(o.$cls, name);
        if (p instanceof Property) { if (!p.fset) throw mkexc('AttributeError', "can't set attribute"); p.fset(o, v); return; }
        var sa = findAttr(o.$cls, '__setattr__'); if (sa !== undefined && !sa.$builtinFn) { sa(o, name, v); return; }
        o.$d[name] = v; return;
      }
      if (typeof o === 'function' && o.$isclass) { o.$ns[name] = v; return; }
      if (typeof o === 'function') { o[name] = v; return; }
      throw mkexc('AttributeError', "'" + tname(o) + "' object has no attribute '" + name + "'");
    };
    $.da = function (o, name) { if (o !== null && o !== undefined && o.$cls !== undefined) { if (name in o.$d) { delete o.$d[name]; return; } } throw attrErr(o, name); };
    function methodTable(o) {
      if (typeof o === 'string') return strM;
      if (o instanceof Tup) return tupM;
      if (o instanceof DictView) return viewM;
      if (Array.isArray(o)) return listM;
      if (o instanceof Dict) return dictM;
      if (o instanceof PySet) return setM;
      if (o instanceof Range) return rangeM;
      if (o instanceof Float) return floatM;
      if (typeof o === 'number' || typeof o === 'bigint' || typeof o === 'boolean') return intM;
      if (typeof o === 'object' && o !== null && typeof o.next === 'function') return genM;
      return null;
    }
    // Adapt Python async iterator protocol and native JS async iterables.
    $.ait = async function* (obj) {
      if (obj != null && typeof obj[Symbol.asyncIterator] === 'function') { yield* obj; return; }
      var it = $.cm(obj, '__aiter__');
      while (true) {
        try { yield await $.cm(it, '__anext__'); }
        catch (e) { if (e && e.$cls && e.$cls.$name === 'StopAsyncIteration') return; throw e; }
      }
    };
    $.cm = function (o, name) {
      var n = arguments.length - 2, args = new Array(n + 1), i;
      for (i = 0; i < n; i++) args[i + 1] = arguments[i + 2];
      if (o === null || o === undefined) throw mkexc('AttributeError', "'NoneType' object has no attribute '" + name + "'");
      var c = o.$cls;
      if (c !== undefined) {
        var v = findAttr(c, name);
        if (typeof v === 'function' && !v.$isclass && !(name in o.$d)) { args[0] = o; return v.apply(null, args); }
        var f = $.ga(o, name); return callx(f, args.slice(1), null);
      }
      var m = methodTable(o);
      if (m !== null) { var fn = m[name]; if (fn === undefined) throw attrErr(o, name); args[0] = o; return fn.apply(null, args); }
      var g = $.ga(o, name); args.shift(); return callx(g, args, null);
    };
    $.cmx = function (o, name, pos, kw) { return callx($.ga(o, name), pos, kw); };
    $.fn = function (f, sig, name) { f.$sig = sig; f.$name = name; return f; };
    function bindArgs(f, pos, kw) {
      var s = f.$sig, P = s.P, np = P.length, args = new Array(np), i;
      for (i = 0; i < np && i < pos.length; i++) args[i] = pos[i];
      var extra = pos.length > np ? pos.slice(np) : [];
      if (extra.length && !s.star) throw mkexc('TypeError', (f.$name || 'function') + '() takes ' + np + ' positional argument' + (np === 1 ? '' : 's') + ' but ' + pos.length + ' were given');
      var extraKw = null;
      if (kw) {
        for (var k in kw) {
          var idx = P.indexOf(k);
          if (idx >= 0) { if (args[idx] !== undefined) throw mkexc('TypeError', (f.$name || 'function') + "() got multiple values for argument '" + k + "'"); args[idx] = kw[k]; }
          else if ((s.ko && s.ko.indexOf(k) >= 0) || s.dstar) { (extraKw || (extraKw = {}))[k] = kw[k]; }
          else throw mkexc('TypeError', (f.$name || 'function') + "() got an unexpected keyword argument '" + k + "'");
        }
      }
      var req = np - s.nd, miss = [];
      for (i = 0; i < req; i++) if (args[i] === undefined) miss.push("'" + P[i] + "'");
      if (miss.length) throw mkexc('TypeError', (f.$name || 'function') + '() missing ' + miss.length + ' required positional argument' + (miss.length > 1 ? 's' : '') + ': ' + miss.join(' and '));
      for (i = 0; i < np; i++) if (args[i] === undefined) args[i] = undefined;
      var all = args.concat(extra);
      if (extraKw || (s.ko && s.ko.length)) all.push(new KW(extraKw || {}));
      return all;
    }
    function callx(f, pos, kw) {
      if (typeof f !== 'function') {
        if (f !== null && f !== undefined && f.$cls !== undefined) { var cf = findAttr(f.$cls, '__call__'); if (cf !== undefined) return callx(cf, [f].concat(pos), kw); }
        throw mkexc('TypeError', "'" + tname(f) + "' object is not callable");
      }
      if (f.$isclass) return construct(f, pos, kw);
      if (f.$sig !== undefined) return f.apply(null, bindArgs(f, pos, kw));
      if (kw && Object.keys(kw).length) { var a = pos.slice(); a.push(new KW(kw)); return f.apply(null, a); }
      return f.apply(null, pos);
    }
    $.callx = callx;
    $.takeKw = function (va) { if (va.length && va[va.length - 1] instanceof KW) return va.pop().o; return {}; };
    $.kwDict = function (o, names) { var d = new Dict(); for (var k in o) if (!names || names.indexOf(k) < 0) d.set(k, o[k]); return d; };
    $.kwMerge = function (base, extra) { if (extra) { if (!(extra instanceof Dict)) throw mkexc('TypeError', 'argument after ** must be a mapping'); extra.m.forEach(function (e) { base[e[0]] = e[1]; }); } return base; };
    $.newcls = function (name, bases) {
      bases = bases.length ? bases : [objectCls];
      bases.forEach(function (b) { if (typeof b !== 'function' || !b.$isclass) throw mkexc('TypeError', 'bases must be types'); });
      var cls = newClass(name, bases, null);
      cls.$ann = [];
      return cls;
    };
    $.endcls = function (cls, ns, decorated) { for (var k in ns) cls.$ns[k] = ns[k]; return cls; };
    function construct(cls, pos, kw) {
      if (cls.$call) { var a = pos; if (kw && Object.keys(kw).length) { a = pos.slice(); a.push(new KW(kw)); } return cls.$call.apply(null, a); }
      var abs = null;
      for (var i = cls.$mro.length - 1; i >= 0; i--) { var ns = cls.$mro[i].$ns; for (var k in ns) { if (ns[k] && ns[k].$abstract) abs = abs || {}; } }
      if (abs) { var missing = []; var seen = {}; cls.$mro.forEach(function (c) { for (var k2 in c.$ns) { if (seen[k2]) continue; seen[k2] = true; if (c.$ns[k2] && c.$ns[k2].$abstract) missing.push(k2); } }); if (missing.length) throw mkexc('TypeError', "Can't instantiate abstract class " + cls.$name + ' with abstract method' + (missing.length > 1 ? 's ' : ' ') + missing.join(', ')); }
      var o;
      if (findAttr(cls, '__call__') !== undefined) { o = function () { var a = Array.prototype.slice.call(arguments); return callx(findAttr(cls, '__call__'), [o].concat(a), null); }; o.$cls = cls; o.$d = Object.create(null); }
      else o = new PyObj(cls);
      var init = findAttr(cls, '__init__');
      if (init !== undefined) {
        var r = callx(init, [o].concat(pos), kw);
        if (r !== null && r !== undefined) throw mkexc('TypeError', '__init__() should return None, not ' + "'" + tname(r) + "'");
      } else if ((pos.length || (kw && Object.keys(kw).length))) throw mkexc('TypeError', cls.$name + '() takes no arguments');
      return o;
    }
    $.construct = construct;
    // ───────────────────────── generator ─────────────────────────
    function stopIter() { return mkexc('StopIteration'); }
    var genM = {
      __next__: function (g) { var r = g.next(); if (r.done) throw stopIter(); return r.value; },
      send: function (g, v) { var r = g.next(v); if (r.done) throw stopIter(); return r.value; },
      close: function (g) { if (g.return) g.return(); return null; }
    };
    // ───────────────────────── builtin: str ─────────────────────────
    function needStr(s, what) { if (typeof s !== 'string') throw mkexc('TypeError', what + ' must be str, not ' + tname(s)); return s; }
    function kwOf(args) { return args.length && args[args.length - 1] instanceof KW ? args.pop().o : {}; }
    var WS = /^[\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$/g;
    function stripChars(s, chars, left, right) {
      if (chars === undefined || chars === null) { var re = left && right ? WS : left ? /^[\s\u00a0\ufeff]+/ : /[\s\u00a0\ufeff]+$/; return s.replace(re, ''); }
      var a = 0, b = s.length;
      if (left) while (a < b && chars.indexOf(s[a]) >= 0) a++;
      if (right) while (b > a && chars.indexOf(s[b - 1]) >= 0) b--;
      return s.slice(a, b);
    }
    function pySplit(s, sep, maxsplit) {
      maxsplit = maxsplit === undefined || maxsplit === null ? -1 : Number(maxsplit);
      if (sep === undefined || sep === null) {
        var parts = [], i = 0, n = s.length;
        while (i < n) {
          while (i < n && /\s/.test(s[i])) i++;
          if (i >= n) break;
          if (maxsplit >= 0 && parts.length >= maxsplit) { parts.push(s.slice(i).replace(/\s+$/, '')); return parts; }
          var j = i; while (j < n && !/\s/.test(s[j])) j++;
          parts.push(s.slice(i, j)); i = j;
        }
        return parts;
      }
      if (sep === '') throw mkexc('ValueError', 'empty separator');
      var out = [], start = 0, idx;
      while ((maxsplit < 0 || out.length < maxsplit) && (idx = s.indexOf(sep, start)) >= 0) { out.push(s.slice(start, idx)); start = idx + sep.length; }
      out.push(s.slice(start)); return out;
    }
    var strM = {
      upper: function (s) { return s.toUpperCase(); }, lower: function (s) { return s.toLowerCase(); }, casefold: function (s) { return s.toLowerCase(); },
      strip: function (s, c) { return stripChars(s, c, true, true); }, lstrip: function (s, c) { return stripChars(s, c, true, false); }, rstrip: function (s, c) { return stripChars(s, c, false, true); },
      split: function (s) { var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a); return pySplit(s, a.length ? a[0] : kw.sep, a.length > 1 ? a[1] : kw.maxsplit); },
      rsplit: function (s) { var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a), sep = a.length ? a[0] : kw.sep, mx = a.length > 1 ? a[1] : kw.maxsplit; if (mx === undefined || mx === null || mx < 0) return pySplit(s, sep, -1); var parts = pySplit(s, sep, -1); if (parts.length <= mx + 1) return parts; var head = parts.slice(0, parts.length - mx).join(sep === undefined || sep === null ? ' ' : sep); return [head].concat(parts.slice(parts.length - mx)); },
      splitlines: function (s, keep) { var out = s.split(/\r\n|\r|\n/); if (out.length && out[out.length - 1] === '') out.pop(); return out; },
      join: function (s, it) { var a = iterToArray(it); for (var i = 0; i < a.length; i++) if (typeof a[i] !== 'string') throw mkexc('TypeError', 'sequence item ' + i + ': expected str instance, ' + tname(a[i]) + ' found'); return a.join(s); },
      replace: function (s, a, b, n) { needStr(a, 'replace() argument 1'); needStr(b, 'replace() argument 2'); if (n === undefined || n === null || n < 0) return s.split(a).join(b); var out = '', pos = 0, c = 0, i; if (a === '') return s; while (c < n && (i = s.indexOf(a, pos)) >= 0) { out += s.slice(pos, i) + b; pos = i + a.length; c++; } return out + s.slice(pos); },
      find: function (s, sub, st, en) { var r = s.slice(st === undefined || st === null ? 0 : st, en === undefined || en === null ? undefined : en).indexOf(sub); return r < 0 ? -1 : r + (st === undefined || st === null ? 0 : (st < 0 ? Math.max(0, s.length + st) : st)); },
      rfind: function (s, sub) { return s.lastIndexOf(sub); },
      index: function (s, sub, st, en) { var r = strM.find(s, sub, st, en); if (r < 0) throw mkexc('ValueError', 'substring not found'); return r; },
      rindex: function (s, sub) { var r = s.lastIndexOf(sub); if (r < 0) throw mkexc('ValueError', 'substring not found'); return r; },
      count: function (s, sub, st, en) { if (st !== undefined && st !== null || en !== undefined && en !== null) s = s.slice(st === undefined || st === null ? 0 : st, en === undefined || en === null ? undefined : en); if (sub === '') return s.length + 1; return s.split(sub).length - 1; },
      startswith: function (s, p, st) { if (st) s = s.slice(st); if (Array.isArray(p)) return p.some(function (x) { return s.startsWith(x); }); return s.startsWith(needStr(p, 'startswith first arg')); },
      endswith: function (s, p) { if (Array.isArray(p)) return p.some(function (x) { return s.endsWith(x); }); return s.endsWith(needStr(p, 'endswith first arg')); },
      isdigit: function (s) { return s.length > 0 && /^[0-9\u00b2\u00b3\u00b9\u0660-\u0669]+$/.test(s); }, isdecimal: function (s) { return s.length > 0 && /^\p{Nd}+$/u.test(s); }, isnumeric: function (s) { return s.length > 0 && /^\p{N}+$/u.test(s); },
      isalpha: function (s) { return s.length > 0 && /^\p{L}+$/u.test(s); }, isalnum: function (s) { return s.length > 0 && /^[\p{L}\p{N}]+$/u.test(s); },
      isspace: function (s) { return s.length > 0 && /^\s+$/.test(s); },
      isupper: function (s) { return /\p{L}/u.test(s) && s === s.toUpperCase() && s !== s.toLowerCase(); }, islower: function (s) { return /\p{L}/u.test(s) && s === s.toLowerCase() && s !== s.toUpperCase(); },
      istitle: function (s) { return s.length > 0 && s === strM.title(s) && /\p{L}/u.test(s); },
      title: function (s) { return s.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); },
      capitalize: function (s) { return s.length ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s; }, swapcase: function (s) { return Array.from(s).map(function (c) { return c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase(); }).join(''); },
      zfill: function (s, w) { var sign = s[0] === '-' || s[0] === '+' ? s[0] : ''; var body = sign ? s.slice(1) : s; return sign + body.padStart(Math.max(0, w - sign.length), '0'); },
      center: function (s, w, f) { f = f || ' '; var t = w - s.length; if (t <= 0) return s; var l = Math.floor(t / 2) + (t % 2 && w % 2 ? 1 : 0); l = t % 2 ? Math.floor(t / 2) + (w % 2 === 1 ? 1 : 0) : t / 2; return f.repeat(l) + s + f.repeat(t - l); },
      ljust: function (s, w, f) { return s.padEnd(w, f || ' '); }, rjust: function (s, w, f) { return s.padStart(w, f || ' '); },
      partition: function (s, sep) { var i = s.indexOf(sep); return i < 0 ? mkTup([s, '', '']) : mkTup([s.slice(0, i), sep, s.slice(i + sep.length)]); },
      rpartition: function (s, sep) { var i = s.lastIndexOf(sep); return i < 0 ? mkTup(['', '', s]) : mkTup([s.slice(0, i), sep, s.slice(i + sep.length)]); },
      removeprefix: function (s, p) { return s.startsWith(p) ? s.slice(p.length) : s; }, removesuffix: function (s, p) { return p && s.endsWith(p) ? s.slice(0, s.length - p.length) : s; },
      expandtabs: function (s, n) { return s.replace(/\t/g, ' '.repeat(n === undefined ? 8 : n)); },
      format: function (s) { var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a); return strFormat(s, a, kw); },
      format_map: function (s, d) { var kw = {}; d.m.forEach(function (e) { kw[e[0]] = e[1]; }); return strFormat(s, [], kw); },
      encode: function (s) { return s; }, __len__: function (s) { return s.length; }
    };
    $.strM = strM;
    // ── định dạng
    function fmtNumberCore(x, spec) {
      // spec đã parse: {fill, align, sign, alt, zero, width, grouping, prec, type}
      var type = spec.type, neg = false, body;
      var isF = x instanceof Float;
      if (type === 'c') { return String.fromCodePoint(Number(x)); }
      if (type === 'd' || type === 'x' || type === 'X' || type === 'o' || type === 'b' || type === 'n' || (type === '' && !isF)) {
        if (isF) throw mkexc('ValueError', "Unknown format code '" + type + "' for object of type 'float'");
        var bi = big(x); neg = bi < 0n; if (neg) bi = -bi;
        var base = type === 'x' || type === 'X' ? 16 : type === 'o' ? 8 : type === 'b' ? 2 : 10;
        body = bi.toString(base); if (type === 'X') body = body.toUpperCase();
        if (spec.alt && base !== 10) body = (base === 16 ? (type === 'X' ? '0X' : '0x') : base === 8 ? '0o' : '0b') + body;
        if (spec.grouping && base === 10) body = body.replace(/\B(?=(\d{3})+(?!\d))/g, spec.grouping);
      } else {
        var v = toNum(x); neg = v < 0 || Object.is(v, -0); if (neg) v = -v;
        var t = type === '' ? 'r' : type;
        if (Number.isNaN(v)) body = 'nan'; else if (v === Infinity) body = 'inf';
        else if (t === 'f' || t === 'F') body = v.toFixed(spec.prec === null ? 6 : spec.prec);
        else if (t === 'e' || t === 'E') { body = v.toExponential(spec.prec === null ? 6 : spec.prec).replace(/e([+-])(\d)$/, 'e$10$2'); if (t === 'E') body = body.toUpperCase(); }
        else if (t === 'g' || t === 'G') { var p = spec.prec === null ? 6 : (spec.prec === 0 ? 1 : spec.prec); var exp = v === 0 ? 0 : Math.floor(Math.log10(v)); if (v !== 0) { exp = parseInt(v.toExponential(p - 1).split('e')[1], 10); } if (exp < -4 || exp >= p) { body = v.toExponential(p - 1); if (!spec.alt) body = body.replace(/\.?0+e/, 'e'); body = body.replace(/e([+-])(\d)$/, 'e$10$2'); } else { body = v.toFixed(Math.max(0, p - 1 - exp)); if (!spec.alt && body.indexOf('.') >= 0) body = body.replace(/\.?0+$/, ''); } if (t === 'G') body = body.toUpperCase(); }
        else if (t === '%') body = (v * 100).toFixed(spec.prec === null ? 6 : spec.prec) + '%';
        else { // '' hoặc 'r' với float: repr, có precision thì như g
          if (spec.prec !== null) { var pp = spec.prec === 0 ? 1 : spec.prec; var ex = v === 0 ? 0 : parseInt(v.toExponential(pp - 1).split('e')[1], 10); if (ex < -4 || ex >= pp) { body = v.toExponential(pp - 1).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2'); } else { body = v.toFixed(Math.max(0, pp - 1 - ex)); if (body.indexOf('.') >= 0) body = body.replace(/\.?0+$/, ''); } if (isF && body.indexOf('.') < 0 && body.indexOf('e') < 0 && body.indexOf('n') < 0) body += '.0'; }
          else body = floatRepr(v);
        }
        if (spec.grouping && /^\d/.test(body)) { var pr = body.split('.'); pr[0] = pr[0].replace(/\B(?=(\d{3})+(?!\d))/g, spec.grouping); body = pr.join('.'); }
      }
      var sign = neg ? '-' : spec.sign === '+' ? '+' : spec.sign === ' ' ? ' ' : '';
      return { sign: sign, body: body };
    }
    function parseSpec(s) {
      var m = /^(?:(.)?([<>=^]))?([+\- ])?(#)?(0)?(\d+)?([,_])?(?:\.(\d+))?([a-zA-Z%])?$/s.exec(s);
      if (!m) throw mkexc('ValueError', 'Invalid format specifier');
      return { fill: m[1] === undefined ? null : m[1], align: m[2] || null, sign: m[3] || '', alt: !!m[4], zero: !!m[5], width: m[6] ? parseInt(m[6], 10) : 0, grouping: m[7] || '', prec: m[8] !== undefined ? parseInt(m[8], 10) : null, type: m[9] || '' };
    }
    function pad(text, spec, defAlign) {
      var w = spec.width; if (text.length >= w) return text;
      var fill = spec.fill === null ? ' ' : spec.fill, al = spec.align || defAlign, n = w - text.length;
      if (al === '<') return text + fill.repeat(n); if (al === '>') return fill.repeat(n) + text;
      if (al === '^') { var l = Math.floor(n / 2); return fill.repeat(l) + text + fill.repeat(n - l); }
      return text;
    }
    function format(x, specStr) {
      if (specStr === undefined || specStr === '') return str(x);
      if (x !== null && x !== undefined && x.$cls !== undefined) { var f = findAttr(x.$cls, '__format__'); if (f !== undefined) return f(x, specStr); }
      var spec = parseSpec(specStr);
      if (typeof x === 'string' || x === null || x === undefined || Array.isArray(x) || (x !== null && typeof x === 'object' && !(x instanceof Float))) {
        if (typeof x !== 'string' && spec.type !== '' && spec.type !== 's') throw mkexc('TypeError', 'unsupported format string passed to ' + tname(x) + '.__format__');
        var t = str(x); if (spec.prec !== null) t = t.slice(0, spec.prec); return pad(t, spec, '<');
      }
      if (typeof x === 'boolean') { if (spec.type === '' || spec.type === 's') return pad(str(x), spec, '<'); x = x ? 1 : 0; }
      if (spec.type === 's') throw mkexc('ValueError', "Unknown format code 's' for object of type '" + tname(x) + "'");
      var r = fmtNumberCore(x, spec); if (typeof r === 'string') return pad(r, spec, '<');
      if (spec.zero && spec.align === null) { var padw = Math.max(0, spec.width - r.sign.length - r.body.length); return r.sign + '0'.repeat(padw) + r.body; }
      if (spec.zero && spec.align === '=' && spec.fill === null) { var pw = Math.max(0, spec.width - r.sign.length - r.body.length); return r.sign + '0'.repeat(pw) + r.body; }
      if (spec.align === '=') { var padn = Math.max(0, spec.width - r.sign.length - r.body.length); return r.sign + (spec.fill === null ? ' ' : spec.fill).repeat(padn) + r.body; }
      return pad(r.sign + r.body, spec, '>');
    }
    $.fmt = format;
    $.conv = function (x, c) { return c === 'r' ? repr(x) : c === 'a' ? repr(x).replace(/[^\x00-\x7f]/g, function (ch) { return '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'); }) : str(x); };
    function strFormat(s, args, kw) {
      var auto = 0, out = '', i = 0, n = s.length;
      while (i < n) {
        var ch = s[i];
        if (ch === '{') {
          if (s[i + 1] === '{') { out += '{'; i += 2; continue; }
          var depth = 1, j = i + 1; while (j < n && depth) { if (s[j] === '{') depth++; else if (s[j] === '}') depth--; j++; }
          if (depth) throw mkexc('ValueError', "Single '{' encountered in format string");
          var field = s.slice(i + 1, j - 1), conv = null, spec = '', ci = field.indexOf(':'), bi = field.indexOf('!');
          var name = field;
          if (ci >= 0) { spec = field.slice(ci + 1); name = field.slice(0, ci); }
          if (bi >= 0 && (ci < 0 || bi < ci)) { conv = field.slice(bi + 1, bi + 2); name = field.slice(0, bi); }
          if (spec.indexOf('{') >= 0) spec = strFormat(spec, args, kw);
          var m = /^([^.\[]*)(.*)$/.exec(name), key = m[1], rest = m[2], val;
          if (key === '') { if (auto >= args.length) throw mkexc('IndexError', 'Replacement index ' + auto + ' out of range for positional args tuple'); val = args[auto++]; }
          else if (/^\d+$/.test(key)) { var ix = parseInt(key, 10); if (ix >= args.length) throw mkexc('IndexError', 'Replacement index ' + ix + ' out of range for positional args tuple'); val = args[ix]; }
          else { if (!(key in kw)) throw construct(classes.KeyError, [key], null); val = kw[key]; }
          rest.replace(/\.(\w+)|\[([^\]]+)\]/g, function (mm, at, ix2) { if (at) val = $.ga(val, at); else val = $.gi(val, /^\d+$/.test(ix2) ? parseInt(ix2, 10) : ix2); return mm; });
          if (conv) val = $.conv(val, conv);
          out += format(val, spec); i = j; continue;
        }
        if (ch === '}') { if (s[i + 1] === '}') { out += '}'; i += 2; continue; } throw mkexc('ValueError', "Single '}' encountered in format string"); }
        out += ch; i++;
      }
      return out;
    }
    function percentFormat(s, arg) {
      var args = arg instanceof Tup ? arg.slice() : [arg], k = 0, mapping = arg instanceof Dict ? arg : null;
      var out = s.replace(/%(?:\(([^)]*)\))?([#0\- +]*)(\*|\d+)?(?:\.(\*|\d+))?[hlL]?([diouxXeEfFgGcrsa%])/g, function (m, nm, flags, w, p, t) {
        if (t === '%') return '%';
        var v;
        if (nm !== undefined) { v = mapping.get(nm); if (v === undefined) throw construct(classes.KeyError, [nm], null); }
        else { if (w === '*') w = args[k++]; if (p === '*') p = args[k++]; if (k >= args.length) throw mkexc('TypeError', 'not enough arguments for format string'); v = args[k++]; }
        var width = w === undefined ? 0 : Number(w), prec = p === undefined ? null : Number(p), left = flags.indexOf('-') >= 0, zero = flags.indexOf('0') >= 0, plus = flags.indexOf('+') >= 0, space = flags.indexOf(' ') >= 0, alt = flags.indexOf('#') >= 0;
        var text;
        if (t === 's') { text = str(v); if (prec !== null) text = text.slice(0, prec); }
        else if (t === 'r' || t === 'a') text = repr(v);
        else if (t === 'c') text = typeof v === 'string' ? v : String.fromCodePoint(Number(v));
        else {
          if (!isNumeric(v)) throw mkexc('TypeError', '%' + t + ' format: a real number is required, not ' + tname(v));
          var spec = { fill: null, align: null, sign: plus ? '+' : space ? ' ' : '', alt: alt, zero: false, width: 0, grouping: '', prec: prec, type: t === 'i' || t === 'u' ? 'd' : t };
          if (t === 'd' || t === 'i' || t === 'u') v = typeof v === 'boolean' ? (v ? 1 : 0) : (v instanceof Float ? Math.trunc(v.v) : v);
          if ((t === 'x' || t === 'X' || t === 'o') && v instanceof Float) throw mkexc('TypeError', '%' + t + ' format: an integer is required, not float');
          var r = fmtNumberCore(v instanceof Float || t === 'd' || t === 'i' || t === 'u' || t === 'x' || t === 'X' || t === 'o' ? v : new Float(toNum(v)), spec);
          if (t === 'd' || t === 'i' || t === 'u') { if (prec !== null) r.body = r.body.padStart(prec, '0'); }
          text = r.sign + r.body;
          if (zero && !left && text.length < width) text = r.sign + '0'.repeat(width - text.length) + r.body;
        }
        if (text.length < width) text = left ? text + ' '.repeat(width - text.length) : ' '.repeat(width - text.length) + text;
        return text;
      });
      if (!mapping && k < args.length && !(arg instanceof Dict)) throw mkexc('TypeError', 'not all arguments converted during string formatting');
      return out;
    }
    // ───────────────────────── builtin: list / tuple / dict / set ─────────────────────────
    function sortArr(a, key, reverse) {
      var items = a.map(function (v, i) { return { v: v, k: key ? callx(key, [v], null) : v, i: i }; });
      items.sort(function (x, y) { if ($.lt(x.k, y.k)) return -1; if ($.lt(y.k, x.k)) return 1; return x.i - y.i; });
      if (reverse) { items.reverse(); // giữ ổn định cho phần tử bằng nhau
        var out = [], i = 0; while (i < items.length) { var j = i; while (j + 1 < items.length && !$.lt(items[j].k, items[j + 1].k) && !$.lt(items[j + 1].k, items[j].k)) j++; for (var q = j; q >= i; q--) out.push(items[q]); i = j + 1; } items = out; }
      return items.map(function (x) { return x.v; });
    }
    var listM = {
      append: function (l, x) { l.push(x); return null; },
      extend: function (l, it) { var a = iterToArray(it); for (var i = 0; i < a.length; i++) l.push(a[i]); return null; },
      insert: function (l, i, x) { i = Number(i); if (i < 0) i = Math.max(0, l.length + i); l.splice(Math.min(i, l.length), 0, x); return null; },
      remove: function (l, x) { for (var i = 0; i < l.length; i++) if (eq(l[i], x)) { l.splice(i, 1); return null; } throw mkexc('ValueError', 'list.remove(x): x not in list'); },
      pop: function (l, i) { if (!l.length) throw mkexc('IndexError', 'pop from empty list'); if (i === undefined) return l.pop(); return l.splice(idxNorm(i, l.length, 'pop'), 1)[0]; },
      clear: function (l) { l.length = 0; return null; }, copy: function (l) { return l.slice(); },
      index: function (l, x, st, en) { for (var i = st || 0; i < (en === undefined ? l.length : en); i++) if (eq(l[i], x)) return i; throw mkexc('ValueError', repr(x) + ' is not in list'); },
      count: function (l, x) { var c = 0; for (var i = 0; i < l.length; i++) if (eq(l[i], x)) c++; return c; },
      reverse: function (l) { l.reverse(); return null; },
      sort: function (l) { var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a); var r = sortArr(l.slice(), kw.key === null ? undefined : kw.key, kw.reverse === undefined ? false : $.t(kw.reverse)); for (var i = 0; i < r.length; i++) l[i] = r[i]; return null; },
      __len__: function (l) { return l.length; }
    };
    var tupM = { index: function (t, x) { for (var i = 0; i < t.length; i++) if (eq(t[i], x)) return i; throw mkexc('ValueError', 'tuple.index(x): x not in tuple'); }, count: listM.count, __len__: listM.__len__ };
    var viewM = { __len__: listM.__len__, index: tupM.index, count: listM.count };
    var rangeM = { index: function (r, x) { var a = iterToArray(r); return listM.index(a, x); }, count: function (r, x) { return $.in(x, r) ? 1 : 0; }, __len__: function (r) { return r.len; } };
    var dictM = {
      get: function (d, k, dv) { var v = d.get(k); return v === undefined ? (dv === undefined ? null : dv) : v; },
      keys: function (d) { return DictView('dict_keys', Array.from(d.m.values()).map(function (e) { return e[0]; })); },
      values: function (d) { return DictView('dict_values', Array.from(d.m.values()).map(function (e) { return e[1]; })); },
      items: function (d) { return DictView('dict_items', Array.from(d.m.values()).map(function (e) { return mkTup([e[0], e[1]]); })); },
      pop: function (d, k, dv) { var v = d.get(k); if (v === undefined) { if (dv !== undefined) return dv; throw construct(classes.KeyError, [k], null); } d.del(k); return v; },
      popitem: function (d) { var ks = Array.from(d.m.values()); if (!ks.length) throw construct(classes.KeyError, ['popitem(): dictionary is empty'], null); var e = ks[ks.length - 1]; d.del(e[0]); return mkTup([e[0], e[1]]); },
      setdefault: function (d, k, dv) { var v = d.get(k); if (v === undefined) { v = dv === undefined ? null : dv; d.set(k, v); } return v; },
      update: function (d) { var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a); a.forEach(function (o) { if (o instanceof Dict) o.m.forEach(function (e) { d.set(e[0], e[1]); }); else iterToArray(o).forEach(function (p) { var q = iterToArray(p); d.set(q[0], q[1]); }); }); for (var k in kw) d.set(k, kw[k]); return null; },
      clear: function (d) { d.m.clear(); return null; },
      copy: function (d) { var n = new Dict(); d.m.forEach(function (e) { n.set(e[0], e[1]); }); if (d.$default) n.$default = d.$default; return n; },
      fromkeys: function (d, it, v) { var n = new Dict(); iterToArray(it).forEach(function (k) { n.set(k, v === undefined ? null : v); }); return n; },
      __len__: function (d) { return d.m.size; }
    };
    function setOp(a, b, op) {
      var r = new PySet(a.frozen), bi = b instanceof PySet ? b : $.set(iterToArray(b));
      if (op === 'union') { a.m.forEach(function (v) { r.add(v); }); bi.m.forEach(function (v) { r.add(v); }); }
      else if (op === 'intersection') a.m.forEach(function (v, k) { if (bi.m.has(k)) r.add(v); });
      else if (op === 'difference') a.m.forEach(function (v, k) { if (!bi.m.has(k)) r.add(v); });
      else if (op === 'symmetric_difference') { a.m.forEach(function (v, k) { if (!bi.m.has(k)) r.add(v); }); bi.m.forEach(function (v, k) { if (!a.m.has(k)) r.add(v); }); }
      return r;
    }
    function isSubset(a, b) { var ok = true; a.m.forEach(function (v, k) { if (!b.m.has(k)) ok = false; }); return ok; }
    function setCheck(s) { if (s.frozen) throw mkexc('AttributeError', "'frozenset' object has no attribute"); }
    var setM = {
      add: function (s, x) { setCheck(s); s.add(x); return null; },
      remove: function (s, x) { setCheck(s); if (!s.del(x)) throw construct(classes.KeyError, [x], null); return null; },
      discard: function (s, x) { setCheck(s); s.del(x); return null; },
      pop: function (s) { setCheck(s); var it = s.items(); if (!it.length) throw construct(classes.KeyError, ['pop from an empty set'], null); s.del(it[0]); return it[0]; },
      clear: function (s) { setCheck(s); s.m.clear(); return null; }, copy: function (s) { return setOp(s, new PySet(), 'union'); },
      union: function (s) { var r = s; for (var i = 1; i < arguments.length; i++) r = setOp(r, arguments[i], 'union'); return r === s ? setOp(s, new PySet(), 'union') : r; },
      intersection: function (s) { var r = s; for (var i = 1; i < arguments.length; i++) r = setOp(r, arguments[i], 'intersection'); return r === s ? setOp(s, s, 'intersection') : r; },
      difference: function (s) { var r = s; for (var i = 1; i < arguments.length; i++) r = setOp(r, arguments[i], 'difference'); return r === s ? setOp(s, new PySet(), 'union') : r; },
      symmetric_difference: function (s, o) { return setOp(s, o, 'symmetric_difference'); },
      update: function (s) { setCheck(s); for (var i = 1; i < arguments.length; i++) iterToArray(arguments[i]).forEach(function (x) { s.add(x); }); return null; },
      intersection_update: function (s, o) { setCheck(s); var r = setOp(s, o, 'intersection'); s.m = r.m; return null; },
      difference_update: function (s, o) { setCheck(s); var r = setOp(s, o, 'difference'); s.m = r.m; return null; },
      issubset: function (s, o) { return isSubset(s, o instanceof PySet ? o : $.set(iterToArray(o))); }, issuperset: function (s, o) { return isSubset(o instanceof PySet ? o : $.set(iterToArray(o)), s); },
      isdisjoint: function (s, o) { return setOp(s, o, 'intersection').m.size === 0; }, __len__: function (s) { return s.m.size; }
    };
    var intM = { bit_length: function (x) { var b = big(x); if (b < 0n) b = -b; return b === 0n ? 0 : b.toString(2).length; }, __abs__: function (x) { return $.B.abs(x); }, conjugate: function (x) { return x; }, to_bytes: function () { throw mkexc('NotImplementedError', 'to_bytes'); } };
    var floatM = { is_integer: function (x) { return Number.isInteger(x.v); }, hex: function () { throw mkexc('NotImplementedError', 'float.hex'); }, conjugate: function (x) { return x; } };
    // ───────────────────────── builtin functions ─────────────────────────
    var B = {}; $.B = B;
    function defb(name, fn) { fn.$name = name; fn.$builtinFn = true; B[name] = fn; return fn; }
    defb('print', function () {
      var a = Array.prototype.slice.call(arguments), kw = kwOf(a);
      var sep = kw.sep === undefined || kw.sep === null ? ' ' : kw.sep, end = kw.end === undefined || kw.end === null ? '\n' : kw.end;
      var text = a.map(str).join(sep) + end;
      if (kw.file !== undefined && kw.file !== null) { if (kw.file.$isStderr) io.write(text, 'err'); else $.cm(kw.file, 'write', text); }
      else io.write(text);
      return null;
    });
    defb('input', function (p) {
      var prompt = p === undefined ? '' : str(p);
      var v = io.read(prompt);
      if (v === null || v === undefined) throw mkexc('EOFError', 'EOF when reading a line');
      if (io.echoInput !== false) io.write(prompt + v + '\n'); else io.write(prompt); return v;
    });
    defb('len', function (x) {
      if (typeof x === 'string' || Array.isArray(x)) return x.length;
      if (x instanceof Dict || x instanceof PySet) return x.m.size;
      if (x instanceof Range) return x.len;
      if (x !== null && x !== undefined && x.$cls !== undefined) { var f = findAttr(x.$cls, '__len__'); if (f !== undefined) { var r = f(x); if (!isIntLike(r)) throw mkexc('TypeError', "'" + tname(r) + "' object cannot be interpreted as an integer"); if (r < 0) throw mkexc('ValueError', '__len__() should return >= 0'); return r; } }
      throw mkexc('TypeError', "object of type '" + tname(x) + "' has no len()");
    });
    defb('abs', function (x) { if (typeof x === 'number') return Math.abs(x); if (x instanceof Float) return new Float(Math.abs(x.v)); if (typeof x === 'bigint') return x < 0n ? norm(-x) : x; if (typeof x === 'boolean') return x ? 1 : 0; if (x !== null && x !== undefined && x.$cls !== undefined) { var f = findAttr(x.$cls, '__abs__'); if (f) return f(x); } throw mkexc('TypeError', "bad operand type for abs(): '" + tname(x) + "'"); });
    function minmax(name, pick) {
      return defb(name, function () {
        var a = Array.prototype.slice.call(arguments), kw = kwOf(a), items = a.length === 1 ? iterToArray(a[0]) : a;
        if (!items.length) { if ('default' in kw) return kw.default; throw mkexc('ValueError', name + '() arg is an empty sequence'); }
        var key = kw.key === undefined || kw.key === null ? null : kw.key, best = items[0], bk = key ? callx(key, [best], null) : best;
        for (var i = 1; i < items.length; i++) { var k = key ? callx(key, [items[i]], null) : items[i]; if (pick(k, bk)) { best = items[i]; bk = k; } }
        return best;
      });
    }
    minmax('min', function (k, b) { return $.lt(k, b); }); minmax('max', function (k, b) { return $.gt(k, b); });
    defb('sum', function (it) { var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a), acc = a.length ? a[0] : (kw.start === undefined ? 0 : kw.start), items = iterToArray(it); for (var i = 0; i < items.length; i++) acc = $.add(acc, items[i]); return acc; });
    defb('sorted', function (it) { var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a); return sortArr(iterToArray(it).slice(), kw.key === null ? undefined : kw.key, kw.reverse === undefined ? false : $.t(kw.reverse)); });
    defb('reversed', function (x) { if (x !== null && x !== undefined && x.$cls !== undefined) { var f = findAttr(x.$cls, '__reversed__'); if (f) return f(x); } return iterToArray(x).slice().reverse(); });
    defb('enumerate', function (it) { var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a), start = a.length ? a[0] : (kw.start === undefined ? 0 : kw.start); var src = iter(it), i = Number(start); return (function* () { var s; while (!(s = src.next()).done) yield mkTup([i++, s.value]); })(); });
    defb('zip', function () { var a = Array.prototype.slice.call(arguments), kw = kwOf(a), its = a.map(iter), strict = kw.strict === true; return (function* () { while (true) { var row = []; for (var i = 0; i < its.length; i++) { var s = its[i].next(); if (s.done) { if (strict && i > 0) throw mkexc('ValueError', 'zip() argument ' + (i + 1) + ' is shorter than argument 1'); return; } row.push(s.value); } if (!its.length) return; yield mkTup(row); } })(); });
    defb('map', function (f) { var its = Array.prototype.slice.call(arguments, 1).map(iter); return (function* () { while (true) { var row = []; for (var i = 0; i < its.length; i++) { var s = its[i].next(); if (s.done) return; row.push(s.value); } yield callx(f, row, null); } })(); });
    defb('filter', function (f, it) { var src = iter(it); return (function* () { var s; while (!(s = src.next()).done) { if (f === null ? $.t(s.value) : $.t(callx(f, [s.value], null))) yield s.value; } })(); });
    defb('any', function (it) { var i = iter(it), s; while (!(s = i.next()).done) if ($.t(s.value)) return true; return false; });
    defb('all', function (it) { var i = iter(it), s; while (!(s = i.next()).done) if (!$.t(s.value)) return false; return true; });
    defb('iter', function (x) { if (x !== null && x !== undefined && x.$cls !== undefined && findAttr(x.$cls, '__next__') !== undefined && findAttr(x.$cls, '__iter__') === undefined) return adaptIterator(x); return iter(x); });
    defb('next', function (g, dv) { var r; if (g !== null && g !== undefined && g.$cls !== undefined) { var f = findAttr(g.$cls, '__next__'); if (f !== undefined) { try { return f(g); } catch (e) { if (dv !== undefined && isinstance(e, classes.StopIteration)) return dv; throw e; } } } if (g && typeof g.next === 'function') { r = g.next(); if (r.done) { if (dv !== undefined) return dv; throw stopIter(); } return r.value; } throw mkexc('TypeError', "'" + tname(g) + "' object is not an iterator"); });
    defb('isinstance', isinstance);
    defb('issubclass', function (c, p) { if (Array.isArray(p)) return p.some(function (x) { return c.$mro.indexOf(x) >= 0; }); return c.$mro.indexOf(p) >= 0; });
    defb('callable', function (x) { return typeof x === 'function' || (x !== null && x !== undefined && x.$cls !== undefined && findAttr(x.$cls, '__call__') !== undefined); });
    defb('repr', repr); defb('chr', function (n) { return String.fromCodePoint(Number(n)); });
    defb('ord', function (s) { if (typeof s !== 'string' || Array.from(s).length !== 1) throw mkexc('TypeError', 'ord() expected a character, but string of length ' + (typeof s === 'string' ? Array.from(s).length : 'n/a') + ' found'); return s.codePointAt(0); });
    defb('hex', function (n) { var b = big(n); return (b < 0n ? '-0x' + (-b).toString(16) : '0x' + b.toString(16)); });
    defb('bin', function (n) { var b = big(n); return (b < 0n ? '-0b' + (-b).toString(2) : '0b' + b.toString(2)); });
    defb('oct', function (n) { var b = big(n); return (b < 0n ? '-0o' + (-b).toString(8) : '0o' + b.toString(8)); });
    defb('format', function (x, s) { return format(x, s === undefined ? '' : s); });
    defb('id', function (x) { return typeof x === 'object' || typeof x === 'function' ? idOf(x) : (typeof x === 'number' ? 0x1000 + x * 32 : 0x2000 + str(x).length); });
    defb('hash', function (x) { var k = hk(x); if (typeof k === 'number') return k; var s = String(k), h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; });
    defb('divmod', function (a, b) { return mkTup([$.fdiv(a, b), $.mod(a, b)]); });
    defb('pow', function (a, b, m) { return $.pow(a, b, m); });
    defb('round', function (x, nd) {
      if (nd === undefined || nd === null) {
        if (isIntLike(x)) return typeof x === 'boolean' ? (x ? 1 : 0) : x;
        if (x instanceof Float) { if (!Number.isFinite(x.v)) throw mkexc(Number.isNaN(x.v) ? 'ValueError' : 'OverflowError', Number.isNaN(x.v) ? 'cannot convert float NaN to integer' : 'cannot convert float infinity to integer'); return roundHalfEven(x.v); }
        if (x !== null && x !== undefined && x.$cls !== undefined) { var f = findAttr(x.$cls, '__round__'); if (f) return f(x); }
        throw mkexc('TypeError', "type " + tname(x) + " doesn't define __round__ method");
      }
      if (isIntLike(x)) { if (nd >= 0) return x; var p = 10 ** (-nd); return norm(BigInt(Math.round(Number(x) / p) * p)); }
      if (x instanceof Float) { var v = x.v; if (!Number.isFinite(v)) return x; var s = v.toFixed(Math.min(100, Math.max(0, nd))); if (nd < 0) { var q = 10 ** (-nd); return new Float(roundHalfEven(v / q) * q); } var exact = decimalRound(v, nd); return new Float(exact); }
      throw mkexc('TypeError', 'type ' + tname(x) + " doesn't define __round__ method");
    });
    function roundHalfEven(v) { var r = Math.round(v); if (Math.abs(v % 1) === 0.5 && r % 2 !== 0) r -= 1; var out = r === 0 ? 0 : r; return Number.isSafeInteger(out) ? out : norm(BigInt(out)); }
    function decimalRound(v, nd) { // làm tròn theo giá trị thập phân chính xác của double (như Python)
      var s = v.toFixed(Math.min(100, nd + 25)); // đủ chữ số để xét "đúng một nửa"
      var dot = s.indexOf('.'), tail = s.slice(dot + 1 + nd), head = s.slice(0, dot + 1 + nd);
      var neg = head[0] === '-'; var digits = head.replace('-', '').replace('.', '');
      var up = false, first = tail[0], restNZ = /[1-9]/.test(tail.slice(1));
      if (first > '5' || (first === '5' && restNZ)) up = true;
      else if (first === '5') { up = (parseInt(digits[digits.length - 1], 10) % 2) === 1; }
      var bi = BigInt(digits) + (up ? 1n : 0n), ds = bi.toString().padStart(nd + 1, '0');
      var res = nd > 0 ? ds.slice(0, ds.length - nd) + '.' + ds.slice(ds.length - nd) : ds;
      return parseFloat((neg ? '-' : '') + res);
    }
    defb('vars', function (o) { return $.ga(o, '__dict__'); });
    defb('getattr', function (o, n, d) { try { return $.ga(o, n); } catch (e) { if (d !== undefined && isinstance(e, classes.AttributeError)) return d; throw e; } });
    defb('setattr', function (o, n, v) { $.sa(o, n, v); return null; });
    defb('hasattr', function (o, n) { try { $.ga(o, n); return true; } catch (e) { if (isinstance(e, classes.AttributeError)) return false; throw e; } });
    defb('delattr', function (o, n) { $.da(o, n); return null; });
    defb('dir', function (o) { var names = {}; if (o !== null && o !== undefined && o.$cls !== undefined) { Object.keys(o.$d).forEach(function (k) { names[k] = 1; }); o.$cls.$mro.forEach(function (c) { Object.keys(c.$ns).forEach(function (k) { names[k] = 1; }); }); } return Object.keys(names).sort(); });
    defb('globals', function () { return new Dict(); }); defb('locals', function () { return new Dict(); });
    defb('exit', function (c) { var e = mkexc('SystemExit', c === undefined ? undefined : c); throw e; }); B.quit = B.exit;
    defb('staticmethod', function (f) { return new StaticMethod(f); });
    defb('classmethod', function (f) { return new ClassMethod(f); });
    defb('property', function (g, s, d) { return new Property(g || null, s || null, d || null); });
    defb('super', function () { throw mkexc('RuntimeError', 'super(): không có đối số và không nằm trong phương thức của class'); });
    defb('open', function () { throw mkexc('OSError', 'open(): chưa hỗ trợ truy cập tệp trong trình duyệt'); });
    defb('slice', function (a, b, c) { if (b === undefined) return new Slice(null, a, null); return new Slice(a, b, c === undefined ? null : c); });
    defb('__import__', function (n) { return $.imp(n); });
    defb('object', function () { return construct(objectCls, Array.prototype.slice.call(arguments), null); });
    // ── lớp builtin
    function mkb(name, call, base) { var c = builtinClass(name, base, call); B[name] = c; return c; }
    classes.NoneType = builtinClass('NoneType'); classes.function = builtinClass('function'); classes.module = builtinClass('module'); classes.generator = builtinClass('generator');
    classes.staticmethod = builtinClass('staticmethod'); classes.classmethod = builtinClass('classmethod'); classes.property = builtinClass('property');
    B.object = objectCls; objectCls.$builtin = true; objectCls.$call = null;
    objectCls.$ns.__init__ = function () { return null; };
    delete objectCls.$ns.__init__; // object() không nhận đối số; xử lý trong construct
    classes.type = mkb('type', function (x) { if (arguments.length === 1) return typeOf(x); var name = arguments[0], bases = arguments[1], ns = arguments[2]; var c = $.newcls(name, iterToArray(bases)); ns.m.forEach(function (e) { c.$ns[e[0]] = e[1]; }); return c; });
    var intCls = mkb('int', function (x) {
      var a = Array.prototype.slice.call(arguments), kw = kwOf(a); x = a[0]; var base = a.length > 1 ? a[1] : kw.base;
      if (x === undefined) return 0;
      if (typeof x === 'string') {
        var s = x.trim().replace(/_/g, ''), b = base === undefined ? 10 : Number(base);
        var m = /^([+-]?)(0[xX]|0[oO]|0[bB])?([0-9a-zA-Z]+)$/.exec(s);
        if (m) { var pre = (m[2] || '').toLowerCase(), bb = pre === '0x' ? 16 : pre === ' 0o' ? 8 : pre === '0b' ? 2 : b; if (pre && base !== undefined && b !== bb && b !== 0) m = null; else { if (pre) b = bb; if (b === 0) b = 10; var digs = m[3].toLowerCase(), ok = digs.length > 0; for (var i = 0; i < digs.length; i++) { var dv = parseInt(digs[i], 36); if (Number.isNaN(dv) || dv >= b) { ok = false; break; } } if (ok) { var acc = 0n, B_ = BigInt(b); for (var j = 0; j < digs.length; j++) acc = acc * B_ + BigInt(parseInt(digs[j], 36)); return norm(m[1] === '-' ? -acc : acc); } } }
        throw mkexc('ValueError', 'invalid literal for int() with base ' + b + ': ' + repr(x));
      }
      if (typeof x === 'number' || typeof x === 'bigint') return x;
      if (typeof x === 'boolean') return x ? 1 : 0;
      if (x instanceof Float) { if (Number.isNaN(x.v)) throw mkexc('ValueError', 'cannot convert float NaN to integer'); if (!Number.isFinite(x.v)) throw mkexc('OverflowError', 'cannot convert float infinity to integer'); var t = Math.trunc(x.v); return Number.isSafeInteger(t) ? (t === 0 ? 0 : t) : norm(BigInt(t)); }
      if (x !== null && x !== undefined && x.$cls !== undefined) { var f = findAttr(x.$cls, '__int__'); if (f) return f(x); var g = findAttr(x.$cls, '__index__'); if (g) return g(x); }
      throw mkexc('TypeError', "int() argument must be a string, a bytes-like object or a real number, not '" + tname(x) + "'");
    });
    var floatCls = mkb('float', function (x) {
      if (x === undefined) return new Float(0);
      if (typeof x === 'string') { var s = x.trim().replace(/_/g, '').toLowerCase(); if (/^[+-]?(inf|infinity)$/.test(s)) return new Float(s[0] === '-' ? -Infinity : Infinity); if (/^[+-]?nan$/.test(s)) return new Float(NaN); if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(s)) return new Float(parseFloat(s)); throw mkexc('ValueError', 'could not convert string to float: ' + repr(x)); }
      if (isNumeric(x)) return new Float(toNum(x));
      if (x !== null && x !== undefined && x.$cls !== undefined) { var f = findAttr(x.$cls, '__float__'); if (f) return f(x); }
      throw mkexc('TypeError', "float() argument must be a string or a real number, not '" + tname(x) + "'");
    });
    var boolCls = builtinClass('bool', intCls, function (x) { return x === undefined ? false : $.t(x); }); B.bool = boolCls;
    mkb('str', function (x) { return x === undefined ? '' : str(x); });
    mkb('list', function (x) { return x === undefined ? [] : iterToArray(x).slice(); });
    mkb('tuple', function (x) { return x === undefined ? mkTup([]) : (x instanceof Tup ? x : mkTup(iterToArray(x))); });
    mkb('dict', function () { var a = Array.prototype.slice.call(arguments), kw = kwOf(a), d = new Dict(); if (a.length) dictM.update(d, a[0]); for (var k in kw) d.set(k, kw[k]); return d; });
    mkb('set', function (x) { return x === undefined ? new PySet(false) : $.set(iterToArray(x)); });
    mkb('frozenset', function (x) { var s = new PySet(true); if (x !== undefined) iterToArray(x).forEach(function (v) { s.add(v); }); return s; });
    mkb('range', function (a, b, c) { var r = $.rng(a, b, c); return new Range(r[0], r[1], r[2]); });
    // Immutable bytes: stored separately from list so indexing, repr and type remain distinct.
    function makeBytes(values) {
      var o = new PyObj(classes.bytes); o.$d.data = values.slice(); return o;
    }
    function byteValue(v) {
      if (!isIntLike(v)) throw mkexc('TypeError', "'" + tname(v) + "' object cannot be interpreted as an integer");
      var n = Number(v); if (n < 0 || n > 255) throw mkexc('ValueError', 'bytes must be in range(0, 256)'); return n;
    }
    var bytesCls = mkb('bytes', function (x, encoding, errors) {
      if (x === undefined) return makeBytes([]);
      if (x && x.$cls === bytesCls) return x;
      if (typeof x === 'string') {
        if (encoding === undefined) throw mkexc('TypeError', 'string argument without an encoding');
        return makeBytes(encodeBytes(x, encoding, errors));
      }
      if (isIntLike(x)) { var n = Number(x); if (n < 0) throw mkexc('ValueError', 'negative count'); if (n > 10000000) throw mkexc('MemoryError'); return makeBytes(Array(n).fill(0)); }
      return makeBytes(iterToArray(x).map(byteValue));
    });
    $.bytesLit = function (a) { return makeBytes(a); };
    function encodeBytes(s, encoding, errors) {
      var enc = String(encoding).toLowerCase().replace(/[-_]/g, '');
      if (enc === 'utf8') return Array.from(new TextEncoder().encode(s));
      if (enc === 'ascii' || enc === 'latin1' || enc === 'iso88591') {
        var limit = enc === 'ascii' ? 127 : 255;
        return Array.from(s, function(c) { var n = c.codePointAt(0); if (n > limit) throw mkexc('UnicodeEncodeError', 'character out of range'); return n; });
      }
      throw mkexc('LookupError', 'unknown encoding: ' + encoding);
    }
    function bytesRepr(a) {
      var quote = a.indexOf(39) >= 0 && a.indexOf(34) < 0 ? '"' : "'", out = 'b' + quote;
      a.forEach(function(n) { var c = String.fromCharCode(n); if (c === quote || c === '\\') out += '\\' + c; else if (n === 10) out += '\\n'; else if (n === 13) out += '\\r'; else if (n === 9) out += '\\t'; else if (n < 32 || n >= 127) out += '\\x' + n.toString(16).padStart(2,'0'); else out += c; });
      return out + quote;
    }
    bytesCls.$ns.__repr__ = function(o) { return bytesRepr(o.$d.data); };
    bytesCls.$ns.__len__ = function(o) { return o.$d.data.length; };
    bytesCls.$ns.__iter__ = function(o) { return o.$d.data[Symbol.iterator](); };
    bytesCls.$ns.__getitem__ = function(o,k) { var a=o.$d.data; return k instanceof Slice ? makeBytes(sliceIdx(k,a.length).map(function(i){return a[i];})) : a[idxNorm(k,a.length,'index out of range')]; };
    bytesCls.$ns.__eq__ = function(o,b) { return b && b.$cls === bytesCls && o.$d.data.length === b.$d.data.length && o.$d.data.every(function(v,i){return v===b.$d.data[i];}); };
    bytesCls.$ns.__bool__ = function(o) { return o.$d.data.length !== 0; };
    bytesCls.$ns.__contains__ = function(o,v) { if (isIntLike(v)) return o.$d.data.indexOf(byteValue(v)) >= 0; if (v && v.$cls === bytesCls) { var a=o.$d.data,b=v.$d.data; return a.some(function(_,i){return b.every(function(n,j){return a[i+j]===n;});}) || b.length===0; } throw mkexc('TypeError','a bytes-like object is required'); };
    bytesCls.$ns.__add__ = function(o,b) { if(!b || b.$cls !== bytesCls) return NotImpl; return makeBytes(o.$d.data.concat(b.$d.data)); };
    function bytePattern(v) { if(v && v.$cls === bytesCls) return v.$d.data; if(isIntLike(v)) return [byteValue(v)]; throw mkexc('TypeError','argument should be integer or bytes-like object'); }
    function byteFind(a,b,start,end,reverse) { var n=a.length, lo=start===undefined?0:Number(start), hi=end===undefined?n:Number(end); if(lo<0) lo=Math.max(0,n+lo); if(hi<0) hi=Math.max(0,n+hi); hi=Math.min(n,hi); for(var i=reverse?hi-b.length:lo; reverse?i>=lo:i+b.length<=hi; i+=reverse?-1:1) { if(i>=0 && b.every(function(v,j){return a[i+j]===v;})) return i; } return -1; }
    bytesCls.$ns.find = function(o,v,start,end) { return byteFind(o.$d.data,bytePattern(v),start,end,false); };
    bytesCls.$ns.rfind = function(o,v,start,end) { return byteFind(o.$d.data,bytePattern(v),start,end,true); };
    bytesCls.$ns.index = function(o,v,start,end) { var i=bytesCls.$ns.find(o,v,start,end); if(i<0) throw mkexc('ValueError','subsection not found'); return i; };
    bytesCls.$ns.startswith = function(o,v,start,end) { var a=o.$d.data,b=bytePattern(v), n=a.length, i=start===undefined?0:Number(start), e=end===undefined?n:Number(end); if(i<0)i=Math.max(0,n+i); if(e<0)e=Math.max(0,n+e); return i<=n && i+b.length<=e && b.every(function(x,j){return a[i+j]===x;}); };
    bytesCls.$ns.endswith = function(o,v,start,end) { var a=o.$d.data,b=bytePattern(v),n=a.length,i=start===undefined?0:Number(start),e=end===undefined?n:Number(end); if(i<0)i=Math.max(0,n+i); if(e<0)e=Math.max(0,n+e); e=Math.min(n,e); return i<=n && e-b.length>=i && b.every(function(x,j){return a[e-b.length+j]===x;}); };
    bytesCls.$ns.hex = function(o, sep, group) { var a=o.$d.data.map(function(n){return n.toString(16).padStart(2,'0');}); if(sep===undefined) return a.join(''); if(typeof sep!=='string'||sep.length!==1) throw mkexc('ValueError','sep must be length 1'); var g=group===undefined?1:Number(group); if(!g) return a.join(''); var n=Math.abs(g), out=''; a.forEach(function(v,i){if(i && (g>0?(a.length-i)%n===0:i%n===0)) out+=sep; out+=v;}); return out; };
    bytesCls.$ns.decode = function(o, encoding, errors) { var enc=encoding===undefined?'utf8':String(encoding).toLowerCase().replace(/[-_]/g,''); var a=o.$d.data; if(enc==='utf8') { try { return new TextDecoder('utf-8',{fatal:errors!=='replace'&&errors!=='ignore',ignoreBOM:true}).decode(Uint8Array.from(a)); } catch(e){throw mkexc('UnicodeDecodeError','invalid UTF-8');} } if(enc==='ascii'||enc==='latin1'||enc==='iso88591') { if(enc==='ascii'&&a.some(function(n){return n>127;})&&errors!=='replace'&&errors!=='ignore') throw mkexc('UnicodeDecodeError','ordinal not in range(128)'); return a.map(function(n){return n>127&&enc==='ascii'?(errors==='ignore'?'':'\ufffd'):String.fromCharCode(n);}).join(''); } throw mkexc('LookupError','unknown encoding: '+encoding); };
    bytesCls.$ns.fromhex = new StaticMethod(function(s) { if(typeof s!=='string') throw mkexc('TypeError','fromhex() argument must be str'); var a=[], i=0; while(i<s.length){if(/[ \t\n\r\v\f]/.test(s[i])){i++;continue;} var pair=s.slice(i,i+2); if(!/^[0-9a-fA-F]{2}$/.test(pair)) throw mkexc('ValueError','non-hexadecimal number found in fromhex() arg at position '+i); a.push(parseInt(pair,16)); i+=2;} return makeBytes(a); });
    Object.keys(classes).forEach(function (k) { if (excDefs.some(function (d) { return d[0] === k; })) B[k] = classes[k]; });
    // str.maketrans / dict.fromkeys như thuộc tính lớp
    classes.dict.$ns.fromkeys = new StaticMethod(function (it, v) { return dictM.fromkeys(null, it, v); });
    classes.str.$ns.maketrans = new StaticMethod(function (a, b) { var d = new Dict(); if (typeof a === 'string') for (var i = 0; i < a.length; i++) d.set(a.codePointAt(i), b.codePointAt(i)); return d; });
    strM.translate = function (s, t) { return Array.from(s).map(function (c) { var v = t.get(c.codePointAt(0)); return v === undefined ? c : (v === null ? '' : (typeof v === 'string' ? v : String.fromCodePoint(Number(v)))); }).join(''); };
    classes.int.$ns.from_bytes = new StaticMethod(function () { throw mkexc('NotImplementedError', 'int.from_bytes'); });
    $.B.NotImplemented = NotImpl; $.NotImplemented = NotImpl; B.Ellipsis = null;
    // ───────────────────────── module ─────────────────────────
    var modules = {};
    function mod(name, props) { props.$ismod = true; props.__name__ = name; modules[name] = props; return props; }
    function fnb(name, f) { f.$name = name; f.$builtinFn = true; return f; }
    var rngState = (Date.now() ^ 0x9e3779b9) >>> 0;
    function rnd() { rngState = (rngState + 0x6D2B79F5) >>> 0; var t = rngState; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
    var mathMod = mod('math', {
      pi: new Float(Math.PI), e: new Float(Math.E), tau: new Float(2 * Math.PI), inf: new Float(Infinity), nan: new Float(NaN),
      sqrt: fnb('sqrt', function (x) { var v = toNum(x); if (v < 0) throw mkexc('ValueError', 'math domain error'); return new Float(Math.sqrt(v)); }),
      floor: fnb('floor', function (x) { if (isIntLike(x)) return x; return roundHalfEven.call(null, 0) , (function () { var f = Math.floor(toNum(x)); return Number.isSafeInteger(f) ? f : norm(BigInt(f)); })(); }),
      ceil: fnb('ceil', function (x) { if (isIntLike(x)) return x; var f = Math.ceil(toNum(x)); return Number.isSafeInteger(f) ? (f === 0 ? 0 : f) : norm(BigInt(f)); }),
      trunc: fnb('trunc', function (x) { return intCls.$call(x); }),
      fabs: fnb('fabs', function (x) { return new Float(Math.abs(toNum(x))); }),
      factorial: fnb('factorial', function (n) { if (!isIntLike(n)) throw mkexc('TypeError', "'" + tname(n) + "' object cannot be interpreted as an integer"); if (n < 0) throw mkexc('ValueError', 'factorial() not defined for negative values'); var r = 1n; for (var i = 2n; i <= big(n); i++) r *= i; return norm(r); }),
      gcd: fnb('gcd', function () { var r = 0n; for (var i = 0; i < arguments.length; i++) { var a = big(arguments[i]), b = r; if (a < 0n) a = -a; while (b) { var t = a % b; a = b; b = t; } r = a; } return norm(r); }),
      lcm: fnb('lcm', function () { var r = 1n; for (var i = 0; i < arguments.length; i++) { var a = big(arguments[i]); if (a < 0n) a = -a; if (a === 0n) return 0; var x = r, y = a; while (y) { var t = x % y; x = y; y = t; } r = r / x * a; } return norm(r); }),
      isqrt: fnb('isqrt', function (n) { if (n < 0) throw mkexc('ValueError', 'isqrt() argument must be nonnegative'); var b = big(n); if (b < 2n) return norm(b); var x = BigInt(Math.floor(Math.sqrt(Number(b)))); while (x * x > b) x--; while ((x + 1n) * (x + 1n) <= b) x++; return norm(x); }),
      pow: fnb('pow', function (a, b) { return new Float(Math.pow(toNum(a), toNum(b))); }),
      exp: fnb('exp', function (x) { return new Float(Math.exp(toNum(x))); }),
      log: fnb('log', function (x, b) { var v = toNum(x); if (v <= 0) throw mkexc('ValueError', 'math domain error'); return new Float(b === undefined ? Math.log(v) : Math.log(v) / Math.log(toNum(b))); }),
      log2: fnb('log2', function (x) { var v = toNum(x); if (v <= 0) throw mkexc('ValueError', 'math domain error'); return new Float(Math.log2(v)); }),
      log10: fnb('log10', function (x) { var v = toNum(x); if (v <= 0) throw mkexc('ValueError', 'math domain error'); return new Float(Math.log10(v)); }),
      sin: fnb('sin', function (x) { return new Float(Math.sin(toNum(x))); }), cos: fnb('cos', function (x) { return new Float(Math.cos(toNum(x))); }), tan: fnb('tan', function (x) { return new Float(Math.tan(toNum(x))); }),
      asin: fnb('asin', function (x) { var v = toNum(x); if (v < -1 || v > 1) throw mkexc('ValueError', 'math domain error'); return new Float(Math.asin(v)); }), acos: fnb('acos', function (x) { var v = toNum(x); if (v < -1 || v > 1) throw mkexc('ValueError', 'math domain error'); return new Float(Math.acos(v)); }),
      atan: fnb('atan', function (x) { return new Float(Math.atan(toNum(x))); }), atan2: fnb('atan2', function (y, x) { return new Float(Math.atan2(toNum(y), toNum(x))); }),
      sinh: fnb('sinh', function (x) { return new Float(Math.sinh(toNum(x))); }), cosh: fnb('cosh', function (x) { return new Float(Math.cosh(toNum(x))); }), tanh: fnb('tanh', function (x) { return new Float(Math.tanh(toNum(x))); }),
      hypot: fnb('hypot', function () { return new Float(Math.hypot.apply(null, Array.prototype.map.call(arguments, toNum))); }),
      degrees: fnb('degrees', function (x) { return new Float(toNum(x) * 180 / Math.PI); }), radians: fnb('radians', function (x) { return new Float(toNum(x) * Math.PI / 180); }),
      isnan: fnb('isnan', function (x) { return Number.isNaN(toNum(x)); }), isinf: fnb('isinf', function (x) { var v = toNum(x); return v === Infinity || v === -Infinity; }), isfinite: fnb('isfinite', function (x) { return Number.isFinite(toNum(x)); }),
      isclose: fnb('isclose', function (a, b) { var a2 = Array.prototype.slice.call(arguments, 2), kw = kwOf(a2), rt = kw.rel_tol === undefined ? 1e-9 : toNum(kw.rel_tol), at = kw.abs_tol === undefined ? 0 : toNum(kw.abs_tol), x = toNum(a), y = toNum(b); return Math.abs(x - y) <= Math.max(rt * Math.max(Math.abs(x), Math.abs(y)), at); }),
      copysign: fnb('copysign', function (x, y) { var a = Math.abs(toNum(x)), s = toNum(y); return new Float(s < 0 || Object.is(s, -0) ? -a : a); }),
      fmod: fnb('fmod', function (x, y) { return new Float(toNum(x) % toNum(y)); }),
      comb: fnb('comb', function (n, k) { n = big(n); k = big(k); if (k < 0n || k > n) return 0; var r = 1n; for (var i = 1n; i <= k; i++) r = r * (n - k + i) / i; return norm(r); }),
      perm: fnb('perm', function (n, k) { n = big(n); k = k === undefined ? n : big(k); if (k > n) return 0; var r = 1n; for (var i = 0n; i < k; i++) r *= (n - i); return norm(r); }),
      prod: fnb('prod', function (it) { var r = 1; iterToArray(it).forEach(function (x) { r = $.mul(r, x); }); return r; }),
      fsum: fnb('fsum', function (it) { var s = 0; iterToArray(it).forEach(function (x) { s += toNum(x); }); return new Float(s); }),
      modf: fnb('modf', function (x) { var v = toNum(x), i = Math.trunc(v); return mkTup([new Float(v - i), new Float(i)]); }),
      dist: fnb('dist', function (p, q) { var a = iterToArray(p), b = iterToArray(q), s = 0; for (var i = 0; i < a.length; i++) s += Math.pow(toNum(a[i]) - toNum(b[i]), 2); return new Float(Math.sqrt(s)); })
    });
    mathMod.floor = fnb('floor', function (x) { if (isIntLike(x)) return typeof x === 'boolean' ? (x ? 1 : 0) : x; var f = Math.floor(toNum(x)); if (!Number.isFinite(f)) throw mkexc(Number.isNaN(f) ? 'ValueError' : 'OverflowError', 'cannot convert float to integer'); return Number.isSafeInteger(f) ? (f === 0 ? 0 : f) : norm(BigInt(f)); });
    function randint(a, b) { a = Number(a); b = Number(b); if (a > b) throw mkexc('ValueError', 'empty range for randrange() (' + a + ', ' + (b + 1) + ', ' + (b + 1 - a) + ')'); return a + Math.floor(rnd() * (b - a + 1)); }
    var randomMod = mod('random', {
      random: fnb('random', function () { return new Float(rnd()); }),
      randint: fnb('randint', randint),
      randrange: fnb('randrange', function (a, b, c) { var r = $.rng(a, b, c); var n = rangeLen(r[0], r[1], r[2]); if (n <= 0) throw mkexc('ValueError', 'empty range for randrange()'); return r[0] + Math.floor(rnd() * n) * r[2]; }),
      uniform: fnb('uniform', function (a, b) { return new Float(toNum(a) + (toNum(b) - toNum(a)) * rnd()); }),
      choice: fnb('choice', function (s) { var a = iterToArray(s); if (!a.length) throw mkexc('IndexError', 'Cannot choose from an empty sequence'); return a[Math.floor(rnd() * a.length)]; }),
      choices: fnb('choices', function (s) { var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a), pop = iterToArray(s), k = kw.k === undefined ? 1 : Number(kw.k), out = []; for (var i = 0; i < k; i++) out.push(pop[Math.floor(rnd() * pop.length)]); return out; }),
      shuffle: fnb('shuffle', function (l) { for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), t = l[i]; l[i] = l[j]; l[j] = t; } return null; }),
      sample: fnb('sample', function (s, k) { var a = iterToArray(s).slice(), out = []; k = Number(k); if (k > a.length) throw mkexc('ValueError', 'Sample larger than population or is negative'); for (var i = 0; i < k; i++) out.push(a.splice(Math.floor(rnd() * a.length), 1)[0]); return out; }),
      seed: fnb('seed', function (s) { var h = 0, t = str(s === undefined || s === null ? Date.now() : s); for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; rngState = h >>> 0; return null; }),
      gauss: fnb('gauss', function (mu, sg) { var u = rnd() || 1e-12, v = rnd(); return new Float(toNum(mu) + toNum(sg) * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)); })
    });
    var stderrObj = { $ismod: true, __name__: 'stderr', $isStderr: true, write: fnb('write', function (s) { io.write(String(s), 'err'); return null; }), flush: fnb('flush', function () { return null; }) };
    var stdoutObj = { $ismod: true, __name__: 'stdout', write: fnb('write', function (s) { io.write(String(s)); return null; }), flush: fnb('flush', function () { return null; }) };
    var stdinObj = { $ismod: true, __name__: 'stdin', readline: fnb('readline', function () { var v = io.read(''); if (v === null || v === undefined) return ''; if (io.echoInput !== false) io.write(v + '\n'); return v + '\n'; }), read: fnb('read', function () { var v = io.read(''); return v === null || v === undefined ? '' : v; }), readlines: fnb('readlines', function () { var out = [], v; while ((v = io.read('')) !== null && v !== undefined) out.push(v + '\n'); return out; }) };
    stdinObj[Symbol.iterator] = function () { var done = false; return { next: function () { if (done) return { done: true }; var v = io.read(''); if (v === null || v === undefined) { done = true; return { done: true }; } return { done: false, value: v + '\n' }; } }; };
    mod('sys', { argv: ['main.py'], stdout: stdoutObj, stderr: stderrObj, stdin: stdinObj, maxsize: 9223372036854775807n, version: '3.12 (mnha-compat)', platform: 'browser', exit: fnb('exit', function (c) { throw mkexc('SystemExit', c === undefined ? undefined : c); }), setrecursionlimit: fnb('setrecursionlimit', function () { return null; }), getrecursionlimit: fnb('getrecursionlimit', function () { return 1000; }), modules: new Dict() });
    var tStart = Date.now();
    mod('time', { time: fnb('time', function () { return new Float(Date.now() / 1000); }), perf_counter: fnb('perf_counter', function () { return new Float((typeof performance !== 'undefined' ? performance.now() : Date.now() - tStart) / 1000); }), monotonic: fnb('monotonic', function () { return new Float(Date.now() / 1000); }), sleep: fnb('sleep', function (s) { var end = Date.now() + Math.min(toNum(s), 2) * 1000; while (Date.now() < end) { } return null; }), process_time: fnb('process_time', function () { return new Float((Date.now() - tStart) / 1000); }) });
    // Browser RegExp-backed subset of Python re. Unsupported Python regex syntax
    // is not guaranteed to have CPython semantics (notably Unicode and lookbehind).
    function reMake(pattern, flags) {
      var f = Number(flags || 0), source = String(pattern), opts = 'g';
      if (f & 2) opts += 'i';
      if (f & 8) opts += 'm';
      if (f & 16) opts += 's';
      try { return new RegExp(source, opts); }
      catch (e) { throw mkexc('ValueError', 'invalid regular expression: ' + e.message); }
    }
    function reFind(pattern, text, flags) {
      var rx = reMake(pattern, flags), s = String(text), m, out = [];
      while ((m = rx.exec(s)) !== null) {
        out.push(m.length === 1 ? m[0] : m.length === 2 ? (m[1] || '') : mkTup(m.slice(1).map(function (v) { return v || ''; })));
        if (m[0] === '') rx.lastIndex++;
      }
      return out;
    }
    function reReplace(pattern, repl, text, count, flags) {
      var rx = reMake(pattern, flags), n = 0, limit = Number(count || 0);
      return String(text).replace(rx, function () {
        var a = Array.prototype.slice.call(arguments), match = a[0];
        if (limit && n >= limit) return match;
        n++;
        return String(repl).replace(/\\(?:g<(\d+)>|(\d+))/g, function (_, g, h) { return a[Number(g || h)] || ''; });
      });
    }
    mod('re', {
      IGNORECASE: 2, I: 2, MULTILINE: 8, M: 8, DOTALL: 16, S: 16,
      findall: fnb('findall', reFind),
      sub: fnb('sub', reReplace),
      escape: fnb('escape', function (s) { return String(s).replace(/[\\\^$.*+?()[\]{}|]/g, '\\$&'); }),
      split: fnb('split', function (pattern, text, maxsplit, flags) {
        var rx = reMake(pattern, flags), s = String(text), out = [], last = 0, m, n = 0;
        while ((!maxsplit || n < Number(maxsplit)) && (m = rx.exec(s)) !== null) {
          out.push(s.slice(last, m.index));
          for (var i = 1; i < m.length; i++) out.push(m[i] === undefined ? null : m[i]);
          last = m.index + m[0].length; n++;
          if (!m[0]) rx.lastIndex++;
        }
        out.push(s.slice(last)); return out;
      })
    });
    mod('string', { ascii_lowercase: 'abcdefghijklmnopqrstuvwxyz', ascii_uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ascii_letters: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', digits: '0123456789', hexdigits: '0123456789abcdefABCDEF', octdigits: '01234567', punctuation: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~', whitespace: ' \t\n\r\x0b\x0c', printable: '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~ \t\n\r\x0b\x0c' });
    mod('copy', { copy: fnb('copy', function (x) { return shallowCopy(x); }), deepcopy: fnb('deepcopy', function (x) { return deepCopy(x, new Map()); }) });
    function shallowCopy(x) { if (x instanceof Tup) return x; if (Array.isArray(x)) return x.slice(); if (x instanceof Dict) return dictM.copy(x); if (x instanceof PySet) return setM.copy(x); if (x !== null && x !== undefined && x.$cls !== undefined) { var o = new PyObj(x.$cls); for (var k in x.$d) o.$d[k] = x.$d[k]; return o; } return x; }
    function deepCopy(x, seen) {
      if (x === null || x === undefined || typeof x !== 'object') return x;
      if (seen.has(x)) return seen.get(x);
      var r;
      if (x instanceof Tup) { r = mkTup(x.map(function (e) { return deepCopy(e, seen); })); seen.set(x, r); return r; }
      if (Array.isArray(x)) { r = []; seen.set(x, r); x.forEach(function (e) { r.push(deepCopy(e, seen)); }); return r; }
      if (x instanceof Dict) { r = new Dict(); seen.set(x, r); x.m.forEach(function (e) { r.set(deepCopy(e[0], seen), deepCopy(e[1], seen)); }); if (x.$default) r.$default = x.$default; return r; }
      if (x instanceof PySet) { r = new PySet(x.frozen); seen.set(x, r); x.m.forEach(function (v) { r.add(deepCopy(v, seen)); }); return r; }
      if (x.$cls !== undefined) { r = new PyObj(x.$cls); seen.set(x, r); for (var k in x.$d) r.$d[k] = deepCopy(x.$d[k], seen); return r; }
      return x;
    }
    // collections
    var Counter = $.newcls('Counter', [classes.dict]); Counter.$builtin = true;
    Counter.$call = function (it) { var d = new Dict(); d.$counter = true; if (it !== undefined && it !== null) { if (it instanceof Dict) it.m.forEach(function (e) { d.set(e[0], e[1]); }); else iterToArray(it).forEach(function (x) { var v = d.get(x); d.set(x, v === undefined ? 1 : $.add(v, 1)); }); } d.$default = function () { return 0; }; return d; };
    dictM.most_common = function (d, n) { var items = Array.from(d.m.values()).map(function (e) { return mkTup([e[0], e[1]]); }); var s = sortArr(items, fnb('k', function (p) { return $.neg(p[1]); }), false); return n === undefined || n === null ? s : s.slice(0, Number(n)); };
    dictM.elements = function (d) { var out = []; d.m.forEach(function (e) { for (var i = 0; i < Number(e[1]); i++) out.push(e[0]); }); return out; };
    dictM.total = function (d) { var t = 0; d.m.forEach(function (e) { t = $.add(t, e[1]); }); return t; };
    var Defaultdict = $.newcls('defaultdict', [classes.dict]); Defaultdict.$builtin = true;
    Defaultdict.$call = function (factory, init) { var d = new Dict(); if (factory !== undefined && factory !== null) d.$default = function () { return callx(factory, [], null); }; if (init !== undefined) dictM.update(d, init); return d; };
    var OrderedDict = $.newcls('OrderedDict', [classes.dict]); OrderedDict.$builtin = true; OrderedDict.$call = classes.dict.$call;
    // deque: dùng mảng với kiểu riêng
    var Deque = $.newcls('deque', [objectCls]); Deque.$builtin = true;
    Deque.$call = function (it, ml) { var o = new PyObj(Deque); o.$d.items = it === undefined || it === null ? [] : iterToArray(it).slice(); o.$d.maxlen = ml === undefined ? null : ml; if (o.$d.maxlen !== null) while (o.$d.items.length > o.$d.maxlen) o.$d.items.shift(); return o; };
    var dq = Deque.$ns;
    dq.append = function (s, x) { s.$d.items.push(x); if (s.$d.maxlen !== null && s.$d.items.length > s.$d.maxlen) s.$d.items.shift(); return null; };
    dq.appendleft = function (s, x) { s.$d.items.unshift(x); if (s.$d.maxlen !== null && s.$d.items.length > s.$d.maxlen) s.$d.items.pop(); return null; };
    dq.pop = function (s) { if (!s.$d.items.length) throw mkexc('IndexError', 'pop from an empty deque'); return s.$d.items.pop(); };
    dq.popleft = function (s) { if (!s.$d.items.length) throw mkexc('IndexError', 'pop from an empty deque'); return s.$d.items.shift(); };
    dq.extend = function (s, it) { iterToArray(it).forEach(function (x) { dq.append(s, x); }); return null; };
    dq.extendleft = function (s, it) { iterToArray(it).forEach(function (x) { dq.appendleft(s, x); }); return null; };
    dq.clear = function (s) { s.$d.items.length = 0; return null; }; dq.rotate = function (s, n) { n = n === undefined ? 1 : Number(n); var a = s.$d.items; if (a.length) { n = ((n % a.length) + a.length) % a.length; s.$d.items = a.slice(a.length - n).concat(a.slice(0, a.length - n)); } return null; };
    dq.reverse = function (s) { s.$d.items.reverse(); return null; }; dq.count = function (s, x) { return listM.count(s.$d.items, x); }; dq.index = function (s, x) { return listM.index(s.$d.items, x); }; dq.remove = function (s, x) { return listM.remove(s.$d.items, x); }; dq.copy = function (s) { return Deque.$call(s.$d.items, s.$d.maxlen); };
    dq.__len__ = function (s) { return s.$d.items.length; }; dq.__iter__ = function (s) { return s.$d.items[Symbol.iterator](); }; dq.__getitem__ = function (s, i) { return $.gi(s.$d.items, i); }; dq.__setitem__ = function (s, i, v) { $.si(s.$d.items, i, v); };
    dq.__repr__ = function (s) { return 'deque([' + s.$d.items.map(repr).join(', ') + '])' + ''; }; dq.__contains__ = function (s, x) { return $.in(x, s.$d.items); };
    mod('collections', { Counter: Counter, defaultdict: Defaultdict, OrderedDict: OrderedDict, deque: Deque });
    mod('itertools', {
      count: fnb('count', function (s, st) { s = s === undefined ? 0 : s; st = st === undefined ? 1 : st; return (function* () { var v = s; while (true) { yield v; v = $.add(v, st); } })(); }),
      cycle: fnb('cycle', function (it) { var a = iterToArray(it); return (function* () { if (!a.length) return; while (true) for (var i = 0; i < a.length; i++) yield a[i]; })(); }),
      repeat: fnb('repeat', function (x, n) { return (function* () { if (n === undefined) while (true) yield x; else for (var i = 0; i < n; i++) yield x; })(); }),
      chain: fnb('chain', function () { var its = Array.prototype.slice.call(arguments); return (function* () { for (var i = 0; i < its.length; i++) yield* iter(its[i]); })(); }),
      islice: fnb('islice', function (it, a, b, c) { if (b === undefined) { b = a; a = 0; } if (a === null) a = 0; c = c === undefined || c === null ? 1 : c; var src = iter(it); return (function* () { var i = 0, nextI = a, s; while (b === null || i < b) { s = src.next(); if (s.done) return; if (i === nextI) { yield s.value; nextI += c; } i++; } })(); }),
      product: fnb('product', function () { var a = Array.prototype.slice.call(arguments), kw = kwOf(a), pools = a.map(function (x) { return iterToArray(x); }), rep = kw.repeat === undefined ? 1 : Number(kw.repeat), all = []; for (var r = 0; r < rep; r++) all = all.concat(pools); return (function* () { var idx = all.map(function () { return 0; }); if (all.some(function (p) { return !p.length; })) return; while (true) { yield mkTup(idx.map(function (i, k) { return all[k][i]; })); var k = all.length - 1; while (k >= 0) { idx[k]++; if (idx[k] < all[k].length) break; idx[k] = 0; k--; } if (k < 0) return; } })(); }),
      permutations: fnb('permutations', function (it, r) { var a = iterToArray(it), n = a.length; r = r === undefined || r === null ? n : Number(r); return (function* () { if (r > n) return; function* rec(path, used) { if (path.length === r) { yield mkTup(path.slice()); return; } for (var i = 0; i < n; i++) { if (used[i]) continue; used[i] = true; path.push(a[i]); yield* rec(path, used); path.pop(); used[i] = false; } } yield* rec([], []); })(); }),
      combinations: fnb('combinations', function (it, r) { var a = iterToArray(it), n = a.length; r = Number(r); return (function* () { function* rec(start, path) { if (path.length === r) { yield mkTup(path.slice()); return; } for (var i = start; i < n; i++) { path.push(a[i]); yield* rec(i + 1, path); path.pop(); } } if (r <= n) yield* rec(0, []); })(); }),
      accumulate: fnb('accumulate', function (it, f) { var src = iter(it); return (function* () { var s = src.next(); if (s.done) return; var acc = s.value; yield acc; while (!(s = src.next()).done) { acc = f ? callx(f, [acc, s.value], null) : $.add(acc, s.value); yield acc; } })(); }),
      zip_longest: fnb('zip_longest', function () { var a = Array.prototype.slice.call(arguments), kw = kwOf(a), arrs = a.map(iterToArray), fv = kw.fillvalue === undefined ? null : kw.fillvalue; return (function* () { var n = Math.max.apply(null, arrs.map(function (x) { return x.length; }).concat([0])); for (var i = 0; i < n; i++) yield mkTup(arrs.map(function (x) { return i < x.length ? x[i] : fv; })); })(); }),
      groupby: fnb('groupby', function (it, key) { var a = iterToArray(it); return (function* () { var i = 0; while (i < a.length) { var k = key ? callx(key, [a[i]], null) : a[i], grp = []; while (i < a.length && eq(key ? callx(key, [a[i]], null) : a[i], k)) grp.push(a[i++]); yield mkTup([k, grp]); } })(); })
    });
    mod('functools', {
      reduce: fnb('reduce', function (f, it, init) { var a = iterToArray(it), acc, i = 0; if (init === undefined) { if (!a.length) throw mkexc('TypeError', 'reduce() of empty iterable with no initial value'); acc = a[0]; i = 1; } else acc = init; for (; i < a.length; i++) acc = callx(f, [acc, a[i]], null); return acc; }),
      lru_cache: fnb('lru_cache', function (f) { if (typeof f !== 'function') return function (g) { return modules.functools.lru_cache(g); }; var cache = new Map(), w = function () { var k = JSON.stringify(Array.prototype.map.call(arguments, function (x) { return typeof x === 'object' && x !== null ? repr(x) : [typeof x, String(x)]; })); if (cache.has(k)) return cache.get(k); var r = f.apply(null, arguments); cache.set(k, r); return r; }; w.$name = f.$name; w.$sig = f.$sig; w.cache_clear = function () { cache.clear(); return null; }; return w; }),
      partial: fnb('partial', function (f) { var pre = Array.prototype.slice.call(arguments, 1), kw0 = kwOf(pre); var w = function () { var a = Array.prototype.slice.call(arguments), kw = kwOf(a); var all = Object.assign({}, kw0, kw); return callx(f, pre.concat(a), Object.keys(all).length ? all : null); }; w.$name = 'partial'; return w; }),
      wraps: fnb('wraps', function () { return function (g) { return g; }; }),
      cmp_to_key: fnb('cmp_to_key', function (f) { return function (x) { var o = new PyObj(cmpKey); o.$d.v = x; o.$d.f = f; return o; }; })
    });
    modules.functools.cache = modules.functools.lru_cache;
    var cmpKey = $.newcls('K', [objectCls]); cmpKey.$ns.__lt__ = function (a, b) { return Number(callx(a.$d.f, [a.$d.v, b.$d.v], null)) < 0; };
    mod('heapq', {
      heappush: fnb('heappush', function (h, x) { h.push(x); var i = h.length - 1; while (i > 0) { var p = (i - 1) >> 1; if ($.lt(h[i], h[p])) { var t = h[i]; h[i] = h[p]; h[p] = t; i = p; } else break; } return null; }),
      heappop: fnb('heappop', function (h) { if (!h.length) throw mkexc('IndexError', 'index out of range'); var top = h[0], last = h.pop(); if (h.length) { h[0] = last; var i = 0, n = h.length; while (true) { var l = 2 * i + 1, r = l + 1, m = i; if (l < n && $.lt(h[l], h[m])) m = l; if (r < n && $.lt(h[r], h[m])) m = r; if (m === i) break; var t = h[i]; h[i] = h[m]; h[m] = t; i = m; } } return top; }),
      heapify: fnb('heapify', function (h) { var s = sortArr(h.slice(), undefined, false); for (var i = 0; i < s.length; i++) h[i] = s[i]; return null; }),
      nlargest: fnb('nlargest', function (n, it, key) { return sortArr(iterToArray(it).slice(), key, true).slice(0, Number(n)); }),
      nsmallest: fnb('nsmallest', function (n, it, key) { return sortArr(iterToArray(it).slice(), key, false).slice(0, Number(n)); })
    });
    function bisectL(a, x, lo, hi) { lo = lo || 0; hi = hi === undefined ? a.length : hi; while (lo < hi) { var m = (lo + hi) >> 1; if ($.lt(a[m], x)) lo = m + 1; else hi = m; } return lo; }
    function bisectR(a, x, lo, hi) { lo = lo || 0; hi = hi === undefined ? a.length : hi; while (lo < hi) { var m = (lo + hi) >> 1; if ($.lt(x, a[m])) hi = m; else lo = m + 1; } return lo; }
    mod('bisect', { bisect_left: fnb('bisect_left', bisectL), bisect_right: fnb('bisect_right', bisectR), bisect: fnb('bisect', bisectR), insort: fnb('insort', function (a, x) { a.splice(bisectR(a, x), 0, x); return null; }), insort_left: fnb('insort_left', function (a, x) { a.splice(bisectL(a, x), 0, x); return null; }), insort_right: fnb('insort_right', function (a, x) { a.splice(bisectR(a, x), 0, x); return null; }) });
    function jsonDump(x, indent, level, sortKeys) {
      var nl = indent === null ? '' : '\n' + ' '.repeat(indent * (level + 1)), nl0 = indent === null ? '' : '\n' + ' '.repeat(indent * level), sep = indent === null ? ', ' : ',', kv = ': ';
      if (x === null || x === undefined) return 'null'; if (x === true) return 'true'; if (x === false) return 'false';
      if (typeof x === 'string') return JSON.stringify(x).replace(/[\u007f-\uffff]/g, function (c) { return '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'); });
      if (typeof x === 'number' || typeof x === 'bigint') return String(x);
      if (x instanceof Float) { if (!Number.isFinite(x.v)) return Number.isNaN(x.v) ? 'NaN' : (x.v > 0 ? 'Infinity' : '-Infinity'); return floatRepr(x.v); }
      if (Array.isArray(x)) { if (!x.length) return '[]'; return '[' + nl + x.map(function (e) { return jsonDump(e, indent, level + 1, sortKeys); }).join(sep + nl) + nl0 + ']'; }
      if (x instanceof Dict) { var es = Array.from(x.m.values()); if (!es.length) return '{}'; if (sortKeys) es.sort(function (p, q) { return p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : 0; }); return '{' + nl + es.map(function (e) { return jsonDump(typeof e[0] === 'string' ? e[0] : str(e[0]), indent, level + 1) + kv + jsonDump(e[1], indent, level + 1, sortKeys); }).join(sep + nl) + nl0 + '}'; }
      throw mkexc('TypeError', 'Object of type ' + tname(x) + ' is not JSON serializable');
    }
    function fromJs(v) { if (v === null) return null; if (typeof v === 'number') return Number.isInteger(v) ? v : new Float(v); if (Array.isArray(v)) return v.map(fromJs); if (typeof v === 'object') { var d = new Dict(); Object.keys(v).forEach(function (k) { d.set(k, fromJs(v[k])); }); return d; } return v; }
    mod('json', { dumps: fnb('dumps', function (x) { var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a); return jsonDump(x, kw.indent === undefined || kw.indent === null ? null : Number(kw.indent), 0, $.t(kw.sort_keys)); }), loads: fnb('loads', function (s) { try { return fromJs(JSON.parse(s)); } catch (e) { throw mkexc('ValueError', 'JSONDecodeError: ' + e.message); } }) });
    var ABC = $.newcls('ABC', [objectCls]);
    mod('abc', { ABC: ABC, abstractmethod: fnb('abstractmethod', function (f) { f.$abstract = true; return f; }) });
    function dataclassWrap(cls, kw) {
      var ann = cls.$ann.slice(), fields = [];
      cls.$mro.slice().reverse().forEach(function (c) { (c.$ann || []).forEach(function (n) { if (fields.indexOf(n) < 0) fields.push(n); }); });
      var defaults = {};
      fields.forEach(function (n) { var v = findAttr(cls, n); if (v !== undefined) defaults[n] = v; });
      cls.$ns.__init__ = function (self) {
        var a = Array.prototype.slice.call(arguments, 1), k = kwOf(a);
        if (a.length > fields.length) throw mkexc('TypeError', '__init__() takes ' + (fields.length + 1) + ' positional arguments but ' + (a.length + 1) + ' were given');
        fields.forEach(function (n, i) {
          var v;
          if (i < a.length && a[i] !== undefined) v = a[i]; else if (n in k) v = k[n];
          else if (n in defaults) { var d = defaults[n]; v = d instanceof FieldSpec ? (d.factory ? callx(d.factory, [], null) : d.dflt) : d; }
          else throw mkexc('TypeError', "__init__() missing 1 required positional argument: '" + n + "'");
          self.$d[n] = v;
        });
        var post = findAttr(cls, '__post_init__'); if (post) post(self);
        return null;
      };
      cls.$ns.__init__.$sig = { P: ['self'].concat(fields), nd: Object.keys(defaults).length, star: false, ko: [], dstar: false };
      fields.forEach(function (n) { if (defaults[n] instanceof FieldSpec) delete cls.$ns[n]; });
      if (!cls.$ns.__repr__) cls.$ns.__repr__ = function (self) { return cls.$name + '(' + fields.map(function (n) { return n + '=' + repr(self.$d[n]); }).join(', ') + ')'; };
      if (!cls.$ns.__eq__ && kw.eq !== false) cls.$ns.__eq__ = function (a, b) { if (b === null || b === undefined || b.$cls !== a.$cls) return NotImpl; return fields.every(function (n) { return eq(a.$d[n], b.$d[n]); }); };
      if (kw.order) { var tupOf = function (o) { return mkTup(fields.map(function (n) { return o.$d[n]; })); }; cls.$ns.__lt__ = function (a, b) { return $.lt(tupOf(a), tupOf(b)); }; cls.$ns.__le__ = function (a, b) { return $.le(tupOf(a), tupOf(b)); }; cls.$ns.__gt__ = function (a, b) { return $.gt(tupOf(a), tupOf(b)); }; cls.$ns.__ge__ = function (a, b) { return $.ge(tupOf(a), tupOf(b)); }; }
      if (kw.frozen) { cls.$ns.__setattr__ = function (s, n, v) { throw mkexc('AttributeError', "cannot assign to field '" + n + "'"); }; cls.$ns.__setattr__.$builtinFn = false; }
      return cls;
    }
    function FieldSpec(d, f) { this.dflt = d; this.factory = f; }
    mod('dataclasses', {
      dataclass: fnb('dataclass', function (c) { var a = Array.prototype.slice.call(arguments); var kw = kwOf(a); if (typeof c === 'function' && c.$isclass) return dataclassWrap(c, {}); return function (cls) { return dataclassWrap(cls, kw); }; }),
      field: fnb('field', function () { var a = Array.prototype.slice.call(arguments), kw = kwOf(a); return new FieldSpec('default' in kw ? kw.default : null, kw.default_factory || null); }),
      asdict: fnb('asdict', function (o) { var d = new Dict(); Object.keys(o.$d).forEach(function (k) { d.set(k, o.$d[k]); }); return d; }),
      astuple: fnb('astuple', function (o) { return mkTup(Object.keys(o.$d).map(function (k) { return o.$d[k]; })); })
    });
    $.ann = function (cls, name) { cls.$ann.push(name); };
    // enum (rút gọn)
    var EnumCls = $.newcls('Enum', [objectCls]);
    EnumCls.$ns.__repr__ = function (s) { return '<' + s.$cls.$name + '.' + s.$d.name + ': ' + repr(s.$d.value) + '>'; };
    EnumCls.$ns.__str__ = function (s) { return s.$cls.$name + '.' + s.$d.name; };
    EnumCls.$ns.__hash__ = function (s) { return idOf(s); };
    $.enumFinish = function (cls) { var members = []; Object.keys(cls.$ns).forEach(function (k) { var v = cls.$ns[k]; if (k[0] !== '_' && typeof v !== 'function' && !(v instanceof Property) && !(v instanceof StaticMethod) && !(v instanceof ClassMethod)) { var o = new PyObj(cls); o.$d.name = k; o.$d.value = v; cls.$ns[k] = o; members.push(o); } }); cls.$members = members; cls.$ns.__iter__ = undefined; return cls; };
    mod('enum', { Enum: EnumCls, IntEnum: EnumCls, auto: fnb('auto', function () { return null; }) });
    EnumCls.$ns.name = new Property(function (s) { return s.$d.name; }, null, null); EnumCls.$ns.value = new Property(function (s) { return s.$d.value; }, null, null);
    // ---------- asyncio (mô phỏng đầy đủ trên event loop JS: Promise + setTimeout) ----------
    (function () {
      var CancelledErrorCls = $.newcls('CancelledError', [classes.BaseException]);
      var TimeoutErrorCls = classes.TimeoutError || $.newcls('TimeoutError', [classes.Exception]);
      classes.TimeoutError = TimeoutErrorCls;
      classes.CancelledError = CancelledErrorCls;
      var InvalidStateErrorCls = $.newcls('InvalidStateError', [classes.Exception]);
      var QueueEmptyCls = $.newcls('QueueEmpty', [classes.Exception]);
      var QueueFullCls = $.newcls('QueueFull', [classes.Exception]);
      var LimitOverrunErrorCls = $.newcls('LimitOverrunError', [classes.Exception]);

      function mkAioExc(cls, msg) {
        var e = new PyObj(cls);
        e.$d.args = msg !== undefined && msg !== null ? mkTup([msg]) : mkTup([]);
        e.$d.msg = msg === undefined ? '' : msg;
        return e;
      }

      var _allTasks = [];
      var _currentTask = null;
      var _defaultLoop = null;
      var _runningLoop = null;
      var _taskCounter = 0;

      function _removeTask(t) {
        var i = _allTasks.indexOf(t);
        if (i >= 0) _allTasks.splice(i, 1);
      }

      function _isPromiseLike(x) {
        return x !== null && (typeof x === 'object' || typeof x === 'function') && typeof x.then === 'function';
      }

      var FutureCls = $.newcls('Future', [objectCls]);
      function makeFuture(loop) {
        var f = new PyObj(FutureCls);
        f.$d.loop = loop || _runningLoop || _defaultLoop || makeLoop();
        f.$d.state = 'PENDING'; // PENDING | CANCELLED | FINISHED
        f.$d._result = null;
        f.$d._exception = null;
        f.$d.callbacks = [];
        var _res, _rej;
        f.$promise = new Promise(function (resolve, reject) { _res = resolve; _rej = reject; });
        f.$promise.catch(function () {}); // tránh unhandled rejection khi chưa await
        f.$_resolve = _res;
        f.$_reject = _rej;
        f.then = function (onFulfilled, onRejected) { return f.$promise.then(onFulfilled, onRejected); };
        f.catch = function (onRejected) { return f.$promise.catch(onRejected); };
        return f;
      }
      function _fireCallbacks(f) {
        var cbs = f.$d.callbacks.slice();
        f.$d.callbacks.length = 0;
        if (!cbs.length) return;
        Promise.resolve().then(function () {
          for (var i = 0; i < cbs.length; i++) {
            try { cbs[i](f); } catch (_) {}
          }
        });
      }
      FutureCls.$ns.__init__ = function (s) {
        var kw = kwOf(Array.prototype.slice.call(arguments, 1));
        s.$d.loop = kw.loop || _runningLoop || _defaultLoop || makeLoop();
        s.$d.state = 'PENDING'; s.$d._result = null; s.$d._exception = null; s.$d.callbacks = [];
        var _res, _rej;
        s.$promise = new Promise(function (resolve, reject) { _res = resolve; _rej = reject; });
        s.$promise.catch(function () {});
        s.$_resolve = _res; s.$_reject = _rej;
        s.then = function (a, b) { return s.$promise.then(a, b); };
        s.catch = function (b) { return s.$promise.catch(b); };
      };
      FutureCls.$ns.done = function (s) { return s.$d.state !== 'PENDING'; };
      FutureCls.$ns.cancelled = function (s) { return s.$d.state === 'CANCELLED'; };
      FutureCls.$ns.result = function (s) {
        if (s.$d.state === 'CANCELLED') throw mkAioExc(CancelledErrorCls, 'Future was cancelled');
        if (s.$d.state === 'PENDING') throw mkAioExc(InvalidStateErrorCls, 'Result is not ready.');
        if (s.$d._exception !== null) throw s.$d._exception;
        return s.$d._result;
      };
      FutureCls.$ns.exception = function (s) {
        if (s.$d.state === 'CANCELLED') throw mkAioExc(CancelledErrorCls, 'Future was cancelled');
        if (s.$d.state === 'PENDING') throw mkAioExc(InvalidStateErrorCls, 'Exception is not set.');
        return s.$d._exception;
      };
      FutureCls.$ns.set_result = function (s, val) {
        if (s.$d.state !== 'PENDING') throw mkAioExc(InvalidStateErrorCls, 'invalid state');
        s.$d.state = 'FINISHED'; s.$d._result = val === undefined ? null : val;
        s.$_resolve(s.$d._result);
        _fireCallbacks(s);
        return null;
      };
      FutureCls.$ns.set_exception = function (s, exc) {
        if (s.$d.state !== 'PENDING') throw mkAioExc(InvalidStateErrorCls, 'invalid state');
        s.$d.state = 'FINISHED'; s.$d._exception = exc;
        s.$_reject(exc);
        _fireCallbacks(s);
        return null;
      };
      FutureCls.$ns.cancel = function (s, msg) {
        if (s.$d.state !== 'PENDING') return false;
        s.$d.state = 'CANCELLED';
        var ce = mkAioExc(CancelledErrorCls, msg === undefined || msg === null ? '' : String(msg));
        s.$d._exception = ce;
        s.$_reject(ce);
        _fireCallbacks(s);
        return true;
      };
      FutureCls.$ns.add_done_callback = function (s, cb) {
        if (s.$d.state !== 'PENDING') Promise.resolve().then(function () { try { cb(s); } catch (_) {} });
        else s.$d.callbacks.push(cb);
        return null;
      };
      FutureCls.$ns.remove_done_callback = function (s, cb) {
        var n = 0;
        s.$d.callbacks = s.$d.callbacks.filter(function (c) { if (c === cb) { n++; return false; } return true; });
        return n;
      };
      FutureCls.$ns.get_loop = function (s) { return s.$d.loop; };
      FutureCls.$ns.__repr__ = function (s) { return '<Future ' + s.$d.state.toLowerCase() + '>'; };

      var TaskCls = $.newcls('Task', [FutureCls]);
      function makeTask(coro, name, loop) {
        if (coro instanceof PyObj && coro.$cls && coro.$cls.$mro.indexOf(FutureCls) >= 0) return coro;
        var t = makeFuture(loop);
        t.$cls = TaskCls;
        t.$d.name = name || ('Task-' + (++_taskCounter));
        t.$d.coro = coro;
        t.$d.cancelCount = 0;
        _allTasks.push(t);
        Promise.resolve().then(function () {
          if (t.$d.state !== 'PENDING') { _removeTask(t); return; }
          var prev = _currentTask;
          _currentTask = t;
          var p;
          try {
            p = _isPromiseLike(coro) ? coro : Promise.resolve(coro);
          } catch (err) {
            _currentTask = prev;
            _removeTask(t);
            if (t.$d.state === 'PENDING') { t.$d.state = 'FINISHED'; t.$d._exception = err; t.$_reject(err); _fireCallbacks(t); }
            return;
          }
          _currentTask = prev;
          p.then(function (val) {
            _removeTask(t);
            if (t.$d.state === 'PENDING') {
              t.$d.state = 'FINISHED';
              t.$d._result = val === undefined ? null : val;
              t.$_resolve(t.$d._result);
              _fireCallbacks(t);
            }
          }, function (err) {
            _removeTask(t);
            if (t.$d.state === 'PENDING') {
              t.$d.state = 'FINISHED';
              t.$d._exception = err;
              t.$_reject(err);
              _fireCallbacks(t);
            }
          });
        });
        return t;
      }
      TaskCls.$ns.get_name = function (s) { return s.$d.name; };
      TaskCls.$ns.set_name = function (s, v) { s.$d.name = String(v); return null; };
      TaskCls.$ns.get_coro = function (s) { return s.$d.coro; };
      TaskCls.$ns.uncancel = function (s) { if (s.$d.cancelCount > 0) s.$d.cancelCount--; return s.$d.cancelCount; };
      TaskCls.$ns.cancelling = function (s) { return s.$d.cancelCount; };
      TaskCls.$ns.cancel = function (s, msg) {
        if (s.$d.state !== 'PENDING') return false;
        s.$d.cancelCount++;
        return FutureCls.$ns.cancel(s, msg);
      };
      TaskCls.$ns.__repr__ = function (s) { return '<Task ' + s.$d.state.toLowerCase() + " name='" + s.$d.name + "'>"; };

      var HandleCls = $.newcls('Handle', [objectCls]);
      function makeHandle(cancelFn) {
        var h = new PyObj(HandleCls);
        h.$d.cancelled = false;
        h.$d.cancelFn = cancelFn;
        return h;
      }
      HandleCls.$ns.cancel = function (s) {
        if (s.$d.cancelled) return null;
        s.$d.cancelled = true;
        if (s.$d.cancelFn) s.$d.cancelFn();
        return null;
      };
      HandleCls.$ns.cancelled = function (s) { return s.$d.cancelled; };

      var LoopCls = $.newcls('AbstractEventLoop', [objectCls]);
      function makeLoop() {
        var l = new PyObj(LoopCls);
        l.$d.running = false;
        l.$d.closed = false;
        return l;
      }
      LoopCls.$ns.is_running = function (s) { return s.$d.running; };
      LoopCls.$ns.is_closed = function (s) { return s.$d.closed; };
      LoopCls.$ns.close = function (s) { s.$d.closed = true; return null; };
      LoopCls.$ns.time = function () { return new Float((typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) / 1000); };
      LoopCls.$ns.create_future = function (s) { return makeFuture(s); };
      LoopCls.$ns.create_task = function (s, coro) {
        var kw = kwOf(Array.prototype.slice.call(arguments, 2));
        return makeTask(coro, kw.name, s);
      };
      LoopCls.$ns.call_soon = function (s, cb) {
        var args = Array.prototype.slice.call(arguments, 2);
        var h = makeHandle(null);
        Promise.resolve().then(function () { if (!h.$d.cancelled) cb.apply(null, args); });
        return h;
      };
      LoopCls.$ns.call_later = function (s, delay, cb) {
        var args = Array.prototype.slice.call(arguments, 3);
        var ms = Math.max(0, toNum(delay) * 1000);
        var id = null;
        var h = makeHandle(function () { if (id !== null) clearTimeout(id); });
        id = setTimeout(function () { if (!h.$d.cancelled) cb.apply(null, args); }, ms);
        return h;
      };
      LoopCls.$ns.run_until_complete = async function (s, aw) {
        var prevRun = s.$d.running, prevLoop = _runningLoop;
        s.$d.running = true; _runningLoop = s;
        try {
          var t = makeTask(aw, null, s);
          var res = await t.$promise;
          return res === undefined ? null : res;
        } finally {
          s.$d.running = prevRun; _runningLoop = prevLoop;
        }
      };

      async function aioRun(coro) {
        var loop = makeLoop();
        var prevDefault = _defaultLoop, prevRunning = _runningLoop;
        _defaultLoop = loop; _runningLoop = loop;
        loop.$d.running = true;
        try {
          var t = makeFuture(loop);
          t.$cls = TaskCls; t.$d.name = 'Task-main'; t.$d.cancelCount = 0;
          _allTasks.push(t);
          var prevTask = _currentTask; _currentTask = t;
          var actual;
          try { actual = typeof coro === 'function' ? coro() : coro; }
          catch (err) { _currentTask = prevTask; _removeTask(t); throw err; }
          var p = _isPromiseLike(actual) ? actual : Promise.resolve(actual);
          t.$d.coro = actual;
          try {
            var res = await p;
            t.$d.state = 'FINISHED'; t.$d._result = res === undefined ? null : res;
            t.$_resolve(t.$d._result); _fireCallbacks(t);
            return t.$d._result;
          } catch (err) {
            t.$d.state = 'FINISHED'; t.$d._exception = err;
            t.$_reject(err); _fireCallbacks(t);
            throw err;
          } finally {
            _currentTask = prevTask; _removeTask(t);
          }
        } finally {
          loop.$d.running = false;
          loop.$d.closed = true;
          _runningLoop = prevRunning;
          _defaultLoop = prevDefault;
        }
      }
      $.asyncioRun = aioRun;

      async function aioSleep(delay, result) {
        var sec = toNum(delay);
        if (sec <= 0) {
          await Promise.resolve();
        } else {
          await new Promise(function (resolve) { setTimeout(resolve, Math.max(0, sec * 1000)); });
        }
        return result === undefined ? null : result;
      }

      function aioCreateTask(coro) {
        var a = Array.prototype.slice.call(arguments, 1), kw = kwOf(a);
        return makeTask(coro, kw.name, _runningLoop || _defaultLoop);
      }

      function aioEnsureFuture(aw) {
        if (aw instanceof PyObj && aw.$cls && aw.$cls.$mro.indexOf(FutureCls) >= 0) return aw;
        return makeTask(aw, null, _runningLoop || _defaultLoop);
      }

      async function aioGather() {
        var raw = Array.prototype.slice.call(arguments);
        var kw = kwOf(raw);
        var returnExceptions = $.t(kw.return_exceptions);
        var tasks = raw.map(function (aw) { return makeTask(aw, null, _runningLoop || _defaultLoop); });
        if (!tasks.length) return [];
        if (returnExceptions) {
          var settled = await Promise.allSettled(tasks.map(function (t) { return t.$promise; }));
          return settled.map(function (r) { return r.status === 'fulfilled' ? (r.value === undefined ? null : r.value) : r.reason; });
        }
        try {
          var vals = await Promise.all(tasks.map(function (t) { return t.$promise; }));
          return vals.map(function (v) { return v === undefined ? null : v; });
        } catch (err) {
          throw err;
        }
      }

      async function aioWaitFor(aw, timeout) {
        var task = makeTask(aw, null, _runningLoop || _defaultLoop);
        if (timeout === null || timeout === undefined) {
          var v = await task.$promise;
          return v === undefined ? null : v;
        }
        var ms = Math.max(0, toNum(timeout) * 1000);
        var timer = null;
        try {
          return await new Promise(function (resolve, reject) {
            timer = setTimeout(function () {
              FutureCls.$ns.cancel(task, 'timeout');
              reject(mkAioExc(TimeoutErrorCls, ''));
            }, ms);
            task.$promise.then(function (val) {
              clearTimeout(timer);
              resolve(val === undefined ? null : val);
            }, function (err) {
              clearTimeout(timer);
              reject(err);
            });
          });
        } finally {
          if (timer !== null) clearTimeout(timer);
        }
      }

      async function aioWait(fs) {
        var raw = Array.prototype.slice.call(arguments, 1), kw = kwOf(raw);
        var timeout = raw.length ? raw[0] : (kw.timeout !== undefined ? kw.timeout : null);
        var returnWhen = raw.length > 1 ? raw[1] : (kw.return_when !== undefined ? kw.return_when : 'ALL_COMPLETED');
        var list = Array.from($.it(fs)).map(aioEnsureFuture);
        var doneSet = new PySet(), pendingSet = new PySet();
        if (!list.length) return mkTup([doneSet, pendingSet]);
        await new Promise(function (resolve) {
          var finished = false, timer = null;
          function finish() {
            if (finished) return;
            finished = true;
            if (timer !== null) clearTimeout(timer);
            for (var i = 0; i < list.length; i++) {
              if (list[i].$d.state !== 'PENDING') doneSet.add(list[i]);
              else pendingSet.add(list[i]);
            }
            resolve();
          }
          if (timeout !== null && timeout !== undefined) {
            timer = setTimeout(finish, Math.max(0, toNum(timeout) * 1000));
          }
          var remaining = list.length;
          for (var i = 0; i < list.length; i++) {
            (function (t) {
              t.$promise.then(function () {
                remaining--;
                if (returnWhen === 'FIRST_COMPLETED' || remaining === 0) finish();
              }, function () {
                remaining--;
                if (returnWhen === 'FIRST_COMPLETED' || returnWhen === 'FIRST_EXCEPTION' || remaining === 0) finish();
              });
            })(list[i]);
          }
        });
        return mkTup([doneSet, pendingSet]);
      }

      function aioAsCompleted(fs) {
        var list = Array.from($.it(fs)).map(aioEnsureFuture);
        var slots = [];
        var resolvers = [];
        for (var i = 0; i < list.length; i++) {
          (function () {
            var r;
            var p = new Promise(function (resolve, reject) { r = { resolve: resolve, reject: reject }; });
            slots.push(p);
            resolvers.push(r);
          })();
        }
        var idx = 0;
        for (var j = 0; j < list.length; j++) {
          list[j].$promise.then(function (v) {
            var r = resolvers[idx++];
            if (r) r.resolve(v === undefined ? null : v);
          }, function (e) {
            var r = resolvers[idx++];
            if (r) r.reject(e);
          });
        }
        return slots;
      }

      function aioShield(aw) {
        var inner = makeTask(aw, null, _runningLoop || _defaultLoop);
        var outer = makeFuture(inner.$d.loop);
        inner.$promise.then(function (v) { if (outer.$d.state === 'PENDING') FutureCls.$ns.set_result(outer, v); },
                            function (e) { if (outer.$d.state === 'PENDING') FutureCls.$ns.set_exception(outer, e); });
        return outer;
      }

      async function aioToThread(fn) {
        var args = Array.prototype.slice.call(arguments, 1), kw = kwOf(args);
        await Promise.resolve();
        return callx(fn, args, Object.keys(kw).length ? kw : null);
      }

      // Lock
      var LockCls = $.newcls('Lock', [objectCls]);
      LockCls.$ns.__init__ = function (s) { s.$d.locked = false; s.$d.waiters = []; };
      LockCls.$ns.locked = function (s) { return s.$d.locked; };
      LockCls.$ns.acquire = async function (s) {
        if (!s.$d.locked) { s.$d.locked = true; return true; }
        await new Promise(function (resolve) { s.$d.waiters.push(resolve); });
        s.$d.locked = true;
        return true;
      };
      LockCls.$ns.release = function (s) {
        if (!s.$d.locked) throw mkexc('RuntimeError', 'Lock is not acquired.');
        s.$d.locked = false;
        if (s.$d.waiters.length) {
          var next = s.$d.waiters.shift();
          Promise.resolve().then(next);
        }
        return null;
      };
      LockCls.$ns.__aenter__ = async function (s) { await LockCls.$ns.acquire(s); return null; };
      LockCls.$ns.__aexit__ = async function (s) { LockCls.$ns.release(s); return false; };

      // Event
      var EventCls = $.newcls('Event', [objectCls]);
      EventCls.$ns.__init__ = function (s) { s.$d.val = false; s.$d.waiters = []; };
      EventCls.$ns.is_set = function (s) { return s.$d.val; };
      EventCls.$ns.set = function (s) {
        s.$d.val = true;
        var ws = s.$d.waiters.slice();
        s.$d.waiters.length = 0;
        for (var i = 0; i < ws.length; i++) ws[i]();
        return null;
      };
      EventCls.$ns.clear = function (s) { s.$d.val = false; return null; };
      EventCls.$ns.wait = async function (s) {
        if (s.$d.val) return true;
        await new Promise(function (resolve) { s.$d.waiters.push(resolve); });
        return true;
      };

      // Semaphore & BoundedSemaphore
      var SemaphoreCls = $.newcls('Semaphore', [objectCls]);
      SemaphoreCls.$ns.__init__ = function (s, value) { s.$d.val = value === undefined ? 1 : toNum(value); if (s.$d.val < 0) throw mkexc('ValueError', 'Semaphore initial value must be >= 0'); s.$d.waiters = []; };
      SemaphoreCls.$ns.locked = function (s) { return s.$d.val === 0; };
      SemaphoreCls.$ns.acquire = async function (s) {
        while (s.$d.val <= 0) {
          await new Promise(function (resolve) { s.$d.waiters.push(resolve); });
        }
        s.$d.val--;
        return true;
      };
      SemaphoreCls.$ns.release = function (s) {
        s.$d.val++;
        if (s.$d.waiters.length) {
          var next = s.$d.waiters.shift();
          next();
        }
        return null;
      };
      SemaphoreCls.$ns.__aenter__ = async function (s) { await SemaphoreCls.$ns.acquire(s); return null; };
      SemaphoreCls.$ns.__aexit__ = async function (s) { SemaphoreCls.$ns.release(s); return false; };

      var BoundedSemaphoreCls = $.newcls('BoundedSemaphore', [SemaphoreCls]);
      BoundedSemaphoreCls.$ns.__init__ = function (s, value) {
        var v = value === undefined ? 1 : toNum(value);
        SemaphoreCls.$ns.__init__(s, v);
        s.$d.bound = v;
      };
      BoundedSemaphoreCls.$ns.release = function (s) {
        if (s.$d.val >= s.$d.bound) throw mkexc('ValueError', 'BoundedSemaphore released too many times');
        return SemaphoreCls.$ns.release(s);
      };

      // Condition
      var ConditionCls = $.newcls('Condition', [objectCls]);
      ConditionCls.$ns.__init__ = function (s, lock) { s.$d.lock = lock || (function(){var _l=new PyObj(LockCls);LockCls.$ns.__init__(_l);return _l;})(); s.$d.waiters = []; };
      ConditionCls.$ns.locked = function (s) { return LockCls.$ns.locked(s.$d.lock); };
      ConditionCls.$ns.acquire = async function (s) { return await LockCls.$ns.acquire(s.$d.lock); };
      ConditionCls.$ns.release = function (s) { return LockCls.$ns.release(s.$d.lock); };
      ConditionCls.$ns.wait = async function (s) {
        if (!s.$d.lock.$d.locked) throw mkexc('RuntimeError', 'cannot wait on un-acquired lock');
        var p = new Promise(function (resolve) { s.$d.waiters.push(resolve); });
        LockCls.$ns.release(s.$d.lock);
        try { await p; } finally { await LockCls.$ns.acquire(s.$d.lock); }
        return true;
      };
      ConditionCls.$ns.wait_for = async function (s, predicate) {
        var res = predicate();
        while (!$.t(res)) {
          await ConditionCls.$ns.wait(s);
          res = predicate();
        }
        return res;
      };
      ConditionCls.$ns.notify = function (s, n) {
        var count = n === undefined ? 1 : toNum(n);
        while (count > 0 && s.$d.waiters.length) {
          var w = s.$d.waiters.shift();
          w();
          count--;
        }
        return null;
      };
      ConditionCls.$ns.notify_all = function (s) { return ConditionCls.$ns.notify(s, s.$d.waiters.length); };
      ConditionCls.$ns.__aenter__ = async function (s) { await ConditionCls.$ns.acquire(s); return null; };
      ConditionCls.$ns.__aexit__ = async function (s) { ConditionCls.$ns.release(s); return false; };

      // Queue, LifoQueue, PriorityQueue
      var QueueCls = $.newcls('Queue', [objectCls]);
      QueueCls.$ns.__init__ = function (s, maxsize) {
        s.$d.maxsize = maxsize === undefined ? 0 : toNum(maxsize);
        s.$d.items = [];
        s.$d.getters = [];
        s.$d.putters = [];
        s.$d.unfinished = 0;
        s.$d.joinWaiters = [];
        s.$d.kind = 'fifo';
      };
      function _qPop(s) {
        if (s.$d.kind === 'lifo') return s.$d.items.pop();
        if (s.$d.kind === 'prio') {
          var bi = 0;
          for (var i = 1; i < s.$d.items.length; i++) if ($.lt(s.$d.items[i], s.$d.items[bi])) bi = i;
          return s.$d.items.splice(bi, 1)[0];
        }
        return s.$d.items.shift();
      }
      function _qWakePut(s) {
        while (s.$d.putters.length && (s.$d.maxsize <= 0 || s.$d.items.length < s.$d.maxsize)) s.$d.putters.shift()();
      }
      function _qWakeGet(s) {
        while (s.$d.getters.length && s.$d.items.length > 0) s.$d.getters.shift()();
      }
      QueueCls.$ns.qsize = function (s) { return s.$d.items.length; };
      QueueCls.$ns.empty = function (s) { return s.$d.items.length === 0; };
      QueueCls.$ns.full = function (s) { return s.$d.maxsize > 0 && s.$d.items.length >= s.$d.maxsize; };
      QueueCls.$ns.put_nowait = function (s, item) {
        if (QueueCls.$ns.full(s)) throw mkAioExc(QueueFullCls, '');
        s.$d.items.push(item); s.$d.unfinished++;
        _qWakeGet(s);
        return null;
      };
      QueueCls.$ns.get_nowait = function (s) {
        if (QueueCls.$ns.empty(s)) throw mkAioExc(QueueEmptyCls, '');
        var item = _qPop(s);
        _qWakePut(s);
        return item;
      };
      QueueCls.$ns.put = async function (s, item) {
        while (QueueCls.$ns.full(s)) {
          await new Promise(function (resolve) { s.$d.putters.push(resolve); });
        }
        s.$d.items.push(item); s.$d.unfinished++;
        _qWakeGet(s);
        return null;
      };
      QueueCls.$ns.get = async function (s) {
        while (QueueCls.$ns.empty(s)) {
          await new Promise(function (resolve) { s.$d.getters.push(resolve); });
        }
        var item = _qPop(s);
        _qWakePut(s);
        return item;
      };
      QueueCls.$ns.task_done = function (s) {
        if (s.$d.unfinished <= 0) throw mkexc('ValueError', 'task_done() called too many times');
        s.$d.unfinished--;
        if (s.$d.unfinished === 0) {
          var ws = s.$d.joinWaiters.slice(); s.$d.joinWaiters.length = 0;
          for (var i = 0; i < ws.length; i++) ws[i]();
        }
        return null;
      };
      QueueCls.$ns.join = async function (s) {
        if (s.$d.unfinished === 0) return null;
        await new Promise(function (resolve) { s.$d.joinWaiters.push(resolve); });
        return null;
      };

      var LifoQueueCls = $.newcls('LifoQueue', [QueueCls]);
      LifoQueueCls.$ns.__init__ = function (s, maxsize) { QueueCls.$ns.__init__(s, maxsize); s.$d.kind = 'lifo'; };

      var PriorityQueueCls = $.newcls('PriorityQueue', [QueueCls]);
      PriorityQueueCls.$ns.__init__ = function (s, maxsize) { QueueCls.$ns.__init__(s, maxsize); s.$d.kind = 'prio'; };

      mod('asyncio', {
        run: fnb('run', aioRun),
        sleep: fnb('sleep', aioSleep),
        create_task: fnb('create_task', aioCreateTask),
        ensure_future: fnb('ensure_future', aioEnsureFuture),
        gather: fnb('gather', aioGather),
        wait_for: fnb('wait_for', aioWaitFor),
        wait: fnb('wait', aioWait),
        as_completed: fnb('as_completed', aioAsCompleted),
        shield: fnb('shield', aioShield),
        to_thread: fnb('to_thread', aioToThread),
        get_running_loop: fnb('get_running_loop', function () { if (!_runningLoop) throw mkexc('RuntimeError', 'no running event loop'); return _runningLoop; }),
        get_event_loop: fnb('get_event_loop', function () { if (!_defaultLoop) _defaultLoop = makeLoop(); return _defaultLoop; }),
        new_event_loop: fnb('new_event_loop', makeLoop),
        set_event_loop: fnb('set_event_loop', function (l) { _defaultLoop = l; return null; }),
        current_task: fnb('current_task', function () { return _currentTask; }),
        all_tasks: fnb('all_tasks', function () { var st = new PySet(); for (var i = 0; i < _allTasks.length; i++) st.add(_allTasks[i]); return st; }),
        iscoroutine: fnb('iscoroutine', function (o) { return _isPromiseLike(o) && !(o instanceof PyObj); }),
        iscoroutinefunction: fnb('iscoroutinefunction', function (f) { return typeof f === 'function' && f.constructor && f.constructor.name === 'AsyncFunction'; }),
        isfuture: fnb('isfuture', function (o) { return o instanceof PyObj && o.$cls && o.$cls.$mro.indexOf(FutureCls) >= 0; }),
        isawaitable: fnb('isawaitable', function (o) { return _isPromiseLike(o); }),
        Future: FutureCls,
        Task: TaskCls,
        Handle: HandleCls,
        AbstractEventLoop: LoopCls,
        Lock: LockCls,
        Event: EventCls,
        Semaphore: SemaphoreCls,
        BoundedSemaphore: BoundedSemaphoreCls,
        Condition: ConditionCls,
        Queue: QueueCls,
        LifoQueue: LifoQueueCls,
        PriorityQueue: PriorityQueueCls,
        CancelledError: CancelledErrorCls,
        TimeoutError: TimeoutErrorCls,
        InvalidStateError: InvalidStateErrorCls,
        QueueEmpty: QueueEmptyCls,
        QueueFull: QueueFullCls,
        LimitOverrunError: LimitOverrunErrorCls,
        ALL_COMPLETED: 'ALL_COMPLETED',
        FIRST_COMPLETED: 'FIRST_COMPLETED',
        FIRST_EXCEPTION: 'FIRST_EXCEPTION'
      });
    })();
    var origNewcls = $.newcls;
    $.imp = function (name) {
      var m = modules[name];
      if (!m) throw mkexc('ModuleNotFoundError', "No module named '" + name + "'" + ' (thư viện này chưa được hỗ trợ trong trình duyệt)');
      return m;
    };
    $.impfrom = function (name, attr) {
      var m = $.imp(name);
      if (!(attr in m)) throw mkexc('ImportError', "cannot import name '" + attr + "' from '" + name + "'");
      return m[attr];
    };
    $.ne_name = function (n) { return mkexc('NameError', "name '" + n + "' is not defined"); };
    $.g = function (n) { var v = B[n]; if (v === undefined && !(n in B)) throw $.ne_name(n); return v; };
    $.stop = stopIter;
    $.Halt = Halt; $.isExc = isExc; $.isHalt = function (e) { return !!(e && e.halt); };
    $.typeName = tname;
    $.sysExit = function (e) { if (e && e.$cls && e.$cls.$mro.indexOf(classes.SystemExit) >= 0) { var a = e.$d.args; return a && a.length ? a[0] : null; } return undefined; };
    $.classes = classes;
    return $;
  }
  var BUILTIN_NAMES = ['print', 'input', 'len', 'abs', 'min', 'max', 'sum', 'sorted', 'reversed', 'enumerate', 'zip', 'map', 'filter', 'any', 'all', 'iter', 'next', 'isinstance', 'issubclass', 'callable', 'repr', 'chr', 'ord', 'hex', 'bin', 'oct', 'format', 'id', 'hash', 'divmod', 'pow', 'round', 'vars', 'getattr', 'setattr', 'hasattr', 'delattr', 'dir', 'globals', 'locals', 'exit', 'quit', 'staticmethod', 'classmethod', 'property', 'super', 'open', 'slice', '__import__', 'object', 'type', 'int', 'float', 'bool', 'str', 'list', 'tuple', 'dict', 'set', 'frozenset', 'range', 'bytes', 'NotImplemented', 'Ellipsis',
    'BaseException', 'Exception', 'ArithmeticError', 'ZeroDivisionError', 'OverflowError', 'AssertionError', 'AttributeError', 'EOFError', 'ImportError', 'ModuleNotFoundError', 'LookupError', 'IndexError', 'KeyError', 'NameError', 'UnboundLocalError', 'OSError', 'RuntimeError', 'RecursionError', 'NotImplementedError', 'StopIteration', 'StopAsyncIteration', 'SyntaxError', 'TypeError', 'ValueError', 'UnicodeError', 'KeyboardInterrupt', 'SystemExit', 'GeneratorExit', 'MemoryError'];
  root.PyRuntime = { create: createPyRuntime, source: createPyRuntime.toString(), BUILTIN_NAMES: BUILTIN_NAMES };
})(typeof window !== 'undefined' ? window : globalThis);
