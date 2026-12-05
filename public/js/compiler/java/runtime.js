/* Java runtime cho trình biên dịch Java → JavaScript (chạy trong trình duyệt / iframe sandbox).
 * createJavaRuntime phải tự chứa hoàn toàn vì được serialize bằng toString() vào iframe. */
(function (root) {
  'use strict';
/* Java runtime — phần 1: lõi, ngoại lệ, kiểu bọc, String, định dạng */
function createJavaRuntime(io) {
  'use strict';
  io = io || {};
  var $ = {}, idc = 0, startT = Date.now();
  $.q = 1000000; $.limit = io.timeLimitMs || 20000;
  function Halt(msg, code) { this.message = msg || ''; this.code = code || 0; }
  $.Halt = Halt; $.isHalt = function (e) { return e instanceof Halt; };
  // Không tính thời gian chờ nhập (prompt) vào giới hạn; bộ nhớ trình duyệt gần cạn → dừng ngay, báo tràn bộ nhớ.
  var rawRead = io.read;
  if (rawRead) io = Object.assign({}, io, { read: function (q) { var s = Date.now(); try { return rawRead(q); } finally { startT += Date.now() - s; } } });
  function heapNear() { try { var pm = typeof performance !== 'undefined' && performance.memory; return !!(pm && pm.jsHeapSizeLimit && pm.usedJSHeapSize > pm.jsHeapSizeLimit * 0.8); } catch (e) { return false; } }
  $.tick = function () {
    if (heapNear()) throw new Halt('java.lang.OutOfMemoryError: TRÀN BỘ NHỚ — bộ nhớ tăng quá mức (Java heap space). Đã dừng chạy code.', 137);
    if (Date.now() - startT > $.limit) throw new Halt('Vượt quá thời gian chạy cho phép (' + ($.limit / 1000) + 's)', 124); $.q = 1000000;
  };
  function idHash(o) { if (!o.$h) o.$h = (((++idc) * 2654435761) >>> 0) % 2147483647 + 1; return o.$h; }
  function hex(n) { return (n >>> 0).toString(16); }
  // ───────── lớp gốc & ngoại lệ ─────────
  class JObject {
    toString() { return (this.constructor.$jn || this.constructor.$n || 'Object') + '@' + hex(this.hashCode()); }
    equals(o) { return this === o; }
    hashCode() { return idHash(this); }
    getClass() { return classOf(this.constructor); }
  }
  function ClassInfo(c) { this.c = c; }
  /* Mỗi lớp chỉ có đúng 1 đối tượng Class: getClass() == o.getClass() và getClass() == X.class phải đúng như Java */
  var CI_BY_NAME = Object.create(null);
  function classOf(c) {
    if (typeof c === 'function') { if (!Object.prototype.hasOwnProperty.call(c, '$ci')) Object.defineProperty(c, '$ci', { value: new ClassInfo(c), enumerable: false }); return c.$ci; }
    var k = c.$jn || c.$n; return CI_BY_NAME[k] || (CI_BY_NAME[k] = new ClassInfo(c));
  }
  var PCODE = { int: 'I', long: 'J', double: 'D', float: 'F', short: 'S', byte: 'B', char: 'C', boolean: 'Z' };
  var JLANG = /^(String|Object|Integer|Long|Double|Float|Short|Byte|Character|Boolean|Number|Math|Thread|Runnable|Comparable|Exception|RuntimeException|Error|Throwable|StringBuilder|StringBuffer)$/, JUTIL = /^(List|ArrayList|LinkedList|Map|HashMap|TreeMap|LinkedHashMap|Set|HashSet|TreeSet|Queue|Deque|ArrayDeque|PriorityQueue|Stack|Vector|Scanner|Random|Optional)$/;
  function arrJn(tag) { var d = 0, b = tag; while (b.slice(-2) === '[]') { b = b.slice(0, -2); d++; } return new Array(d + 1).join('[') + (PCODE[b] || 'L' + (JLANG.test(b) ? 'java.lang.' + b : JUTIL.test(b) ? 'java.util.' + b : b) + ';'); }
  $.arrCls = function (tag) { return classOf({ $n: tag, $jn: arrJn(tag) }); };
  $.gc = function (o, fb) { /* o.getClass() an toàn cho cả giá trị nguyên thủy của JS (String/Integer/Long/Boolean) và mảng */
    if (o === null || o === undefined) throw new $.NullPointerException();
    switch (typeof o) {
      case 'string': return classOf({ $n: 'String', $jn: 'java.lang.String' });
      case 'number': return classOf({ $n: 'Integer', $jn: 'java.lang.Integer' });
      case 'bigint': return classOf({ $n: 'Long', $jn: 'java.lang.Long' });
      case 'boolean': return classOf({ $n: 'Boolean', $jn: 'java.lang.Boolean' });
    }
    if (typeof o.getClass === 'function') return o.getClass();
    if (Array.isArray(o)) return $.arrCls(o.$t || fb || 'Object[]');
    return classOf(o.constructor || { $n: 'Object', $jn: 'java.lang.Object' });
  };
  $.classOf = classOf; $.clsLit = function (n, jn) { return classOf({ $n: n, $jn: jn || n }); };
  ClassInfo.prototype.getSimpleName = function () { return this.c.$n || this.c.name || ''; };
  ClassInfo.prototype.getName = function () { return this.c.$jn || this.c.$n || this.c.name || ''; };
  ClassInfo.prototype.toString = function () { return 'class ' + this.getName(); };
  ClassInfo.prototype.equals = function (o) { return o instanceof ClassInfo && o.c === this.c; };
  ClassInfo.prototype.hashCode = function () { return idHash(this.c); };
  ClassInfo.prototype.getSuperclass = function () { var p = typeof this.c === 'function' ? Object.getPrototypeOf(this.c) : null; return typeof p === 'function' && p !== Function.prototype && p.name !== '$Enum' ? classOf(p) : (typeof this.c === 'function' && this.c !== JObject ? classOf(JObject) : null); };
  ClassInfo.prototype.isInstance = function (o) { return typeof this.c === 'function' && o instanceof this.c; };
  ClassInfo.prototype.getTypeName = ClassInfo.prototype.getName;
  $.O = JObject;
  class Throwable extends Error {
    constructor() { super(); this.$cx.apply(this, arguments); }
    $cx(m, c) { this.cause = null; if (m instanceof Throwable) { this.cause = m; this.msg = m.toString(); } else { this.msg = m === undefined ? null : m; if (c !== undefined) this.cause = c; } return this; }
    getMessage() { return this.msg === undefined ? null : this.msg; }
    getLocalizedMessage() { return this.getMessage(); }
    getCause() { return this.cause || null; }
    initCause(c) { this.cause = c; return this; }
    toString() { var n = this.constructor.$jn || this.constructor.$n || this.constructor.name, m = this.getLocalizedMessage(); return m == null ? n : n + ': ' + m; }
    printStackTrace() { io.write(this.toString() + '\n\tat ' + 'Main.main(Main.java)\n', 'err'); }
    getStackTrace() { return []; } addSuppressed() { } getSuppressed() { return []; } fillInStackTrace() { return this; }
    equals(o) { return this === o; } hashCode() { return idHash(this); } getClass() { return classOf(this.constructor); }
  }
  Throwable.$n = 'Throwable'; Throwable.$jn = 'java.lang.Throwable'; $.Throwable = Throwable;
  [['Exception', 'Throwable', 'java.lang'], ['Error', 'Throwable', 'java.lang'], ['RuntimeException', 'Exception', 'java.lang'],
  ['IllegalArgumentException', 'RuntimeException', 'java.lang'], ['IllegalStateException', 'RuntimeException', 'java.lang'],
  ['ArithmeticException', 'RuntimeException', 'java.lang'], ['NullPointerException', 'RuntimeException', 'java.lang'],
  ['ClassCastException', 'RuntimeException', 'java.lang'], ['IndexOutOfBoundsException', 'RuntimeException', 'java.lang'],
  ['ArrayIndexOutOfBoundsException', 'IndexOutOfBoundsException', 'java.lang'], ['StringIndexOutOfBoundsException', 'IndexOutOfBoundsException', 'java.lang'],
  ['NumberFormatException', 'IllegalArgumentException', 'java.lang'], ['UnsupportedOperationException', 'RuntimeException', 'java.lang'],
  ['NegativeArraySizeException', 'RuntimeException', 'java.lang'], ['ArrayStoreException', 'RuntimeException', 'java.lang'],
  ['CloneNotSupportedException', 'Exception', 'java.lang'], ['InterruptedException', 'Exception', 'java.lang'],
  ['StackOverflowError', 'Error', 'java.lang'], ['OutOfMemoryError', 'Error', 'java.lang'], ['AssertionError', 'Error', 'java.lang'],
  ['NoSuchElementException', 'RuntimeException', 'java.util'], ['InputMismatchException', 'NoSuchElementException', 'java.util'],
  ['EmptyStackException', 'RuntimeException', 'java.util'], ['ConcurrentModificationException', 'RuntimeException', 'java.util'],
  ['IllegalFormatException', 'IllegalArgumentException', 'java.util'], ['IllegalFormatConversionException', 'IllegalFormatException', 'java.util'], ['MissingFormatArgumentException', 'IllegalFormatException', 'java.util'],
  ['IOException', 'Exception', 'java.io'], ['FileNotFoundException', 'IOException', 'java.io'], ['UncheckedIOException', 'RuntimeException', 'java.io'],
  ['TimeoutException', 'Exception', 'java.util.concurrent'], ['ExecutionException', 'Exception', 'java.util.concurrent']].forEach(function (d) {
    var P = $[d[1]] || Throwable, o = {}; o[d[0]] = class extends P { }; var C = o[d[0]];
    C.$n = d[0]; C.$jn = d[2] + '.' + d[0]; $[d[0]] = C;
  });
  $.exc = function (e) {
    if (e instanceof Throwable || e instanceof Halt) return e;
    if (e instanceof RangeError) return /call stack/i.test(e.message) ? new $.StackOverflowError() : new $.OutOfMemoryError('TRÀN BỘ NHỚ (Java heap space)');
    if (e instanceof TypeError) return new $.NullPointerException();
    return new $.RuntimeException(String(e && e.message || e));
  };
  // ───────── instanceof / interface ─────────
  function implOf(K, I) {
    for (; K && K !== Function.prototype; K = Object.getPrototypeOf(K)) {
      var l = Object.prototype.hasOwnProperty.call(K, '$i') ? K.$i : null;
      if (l) for (var i = 0; i < l.length; i++) if (l[i] === I || implOf(l[i], I)) return true;
    }
    return false;
  }
  ['List', 'Collection', 'Set', 'Map', 'Queue', 'Deque', 'Iterable', 'Iterator', 'Comparable', 'Runnable', 'Comparator', 'CharSequence', 'SortedMap', 'NavigableMap', 'SortedSet', 'NavigableSet', 'Number', 'Function', 'Supplier', 'Consumer', 'Predicate', 'BiFunction', 'Callable', 'AutoCloseable', 'Closeable', 'Cloneable', 'Serializable'].forEach(function (n) { var o = {}; o[n] = class { }; $[n] = o[n]; $[n].$n = n; });
  $.inst = function (o, C) {
    if (o === null || o === undefined) return false;
    if (typeof C === 'string') {
      switch (C) {
        case 'Object': return true; case 'String': return typeof o === 'string'; case 'Integer': case 'Short': case 'Byte': return typeof o === 'number' && Number.isInteger(o);
        case 'Long': return typeof o === 'bigint'; case 'Double': case 'Float': return o instanceof D; case 'Character': return o instanceof Chr; case 'Boolean': return typeof o === 'boolean';
        case 'Number': return typeof o === 'number' || typeof o === 'bigint' || o instanceof D;
        case 'CharSequence': return typeof o === 'string' || o instanceof StringBuilder;
        case 'Comparable': return typeof o !== 'object' || typeof o.compareTo === 'function';
      }
      return false;
    }
    if (o instanceof C) return true;
    if (C === $.Number) return typeof o === 'number' || typeof o === 'bigint' || o instanceof D;
    if (C === $.Comparable) return typeof o === 'string' || typeof o === 'number' || typeof o === 'bigint' || (typeof o === 'object' && typeof o.compareTo === 'function');
    if (C === $.Runnable || C === $.Function || C === $.Comparator || C === $.Supplier || C === $.Consumer || C === $.Predicate) return o instanceof Lam || implOf(o.constructor, C);
    return typeof o === 'object' ? implOf(o.constructor, C) : false;
  };
  $.mix = function (C, ifs) {
    C.$i = (Object.prototype.hasOwnProperty.call(C, '$i') ? C.$i : []).concat(ifs);
    ifs.forEach(function (I) {
      (function copy(I) {
        if (!I || !I.prototype) return;
        Object.getOwnPropertyNames(I.prototype).forEach(function (k) { if (k === 'constructor') return; var cur = C.prototype[k]; var d = Object.getOwnPropertyDescriptor(I.prototype, k); if (typeof d.value === 'function' && !d.value.$def) d.value.$def = I; if (!(k in C.prototype) || (typeof cur === 'function' && cur.$def && cur.$def !== I && implOf(I, cur.$def))) Object.defineProperty(C.prototype, k, d); });
        (I.$i || []).forEach(copy);
      })(I);
    });
  };
  $.cast = function (o, C, name) {
    if (o === null || o === undefined || $.inst(o, C)) return o;
    throw new $.ClassCastException('class ' + $.tn(o) + ' cannot be cast to class ' + name);
  };
  $.tn = function (o) { if (typeof o === 'string') return 'java.lang.String'; if (typeof o === 'number') return 'java.lang.Integer'; if (typeof o === 'bigint') return 'java.lang.Long'; if (typeof o === 'boolean') return 'java.lang.Boolean'; if (o instanceof D) return 'java.lang.Double'; if (o instanceof Chr) return 'java.lang.Character'; return (o.constructor && (o.constructor.$jn || o.constructor.$n)) || 'Object'; };
  // ───────── lambda ─────────
  var LAM = ['apply', 'accept', 'test', 'run', 'get', 'call', 'compare', 'applyAsInt', 'applyAsLong', 'applyAsDouble', 'getAsInt', 'getAsDouble', 'getAsLong', 'getAsBoolean', 'compareTo'];
  function Lam(f) { this.f = f; }
  LAM.forEach(function (n) { Lam.prototype[n] = function () { return this.f.apply(null, arguments); }; });
  Lam.prototype.andThen = function (g) { var f = this.f; return new Lam(function () { var r = f.apply(null, arguments); return (g.apply ? g.apply(r) : g.accept(r)); }); };
  Lam.prototype.compose = function (g) { var f = this.f; return new Lam(function (x) { return f(g.apply(x)); }); };
  Lam.prototype.negate = function () { var f = this.f; return new Lam(function () { return !f.apply(null, arguments); }); };
  Lam.prototype.and = function (g) { var f = this.f; return new Lam(function (x) { return f(x) && g.test(x); }); };
  Lam.prototype.or = function (g) { var f = this.f; return new Lam(function (x) { return f(x) || g.test(x); }); };
  Lam.prototype.reversed = function () { var f = this.f; return new Lam(function (a, b) { return f(b, a); }); };
  Lam.prototype.thenComparing = function (g, h) { var f = this.f; var k = cmpOf(g, h); return new Lam(function (a, b) { var r = f(a, b); return r !== 0 ? r : k(a, b); }); };
  Lam.prototype.thenComparingInt = Lam.prototype.thenComparingDouble = Lam.prototype.thenComparingLong = Lam.prototype.thenComparing;
  Lam.prototype.toString = function () { return 'Main$$Lambda@' + hex(idHash(this)); };
  Lam.prototype.equals = function (o) { return this === o; }; Lam.prototype.hashCode = function () { return idHash(this); };
  $.L = function (f) { return new Lam(f); };
  $.LI = function (I, f) { // lambda cho interface người dùng: sao chép method default (kể cả interface cha) lên object lambda
    var l = new Lam(f);
    (function copy(I) {
      if (!I || !I.prototype) return;
      Object.getOwnPropertyNames(I.prototype).forEach(function (k) { if (k !== 'constructor' && !Object.prototype.hasOwnProperty.call(l, k)) Object.defineProperty(l, k, Object.getOwnPropertyDescriptor(I.prototype, k)); });
      (I.$i || []).forEach(copy);
    })(I);
    return l;
  };
  $.lamNames = function (names) { names.forEach(function (n) { if (!Lam.prototype[n]) Lam.prototype[n] = function () { return this.f.apply(null, arguments); }; }); };
  function isCmp(g) { return g instanceof Lam ? (g.f.length === 2 || g.f.length === 0) : typeof g.compare === 'function'; }
  function cmpOf(g, h, forceKey) { // Comparator hoặc keyExtractor (forceKey: đối số đầu của Comparator.comparing luôn là key extractor)
    if (!forceKey && g && isCmp(g)) return function (a, b) { return g.compare(a, b); };
    var key = function (x) { return g.apply(x); }, c = h ? function (a, b) { return h.compare(a, b); } : $.cmp;
    return function (a, b) { return c(key(a), key(b)); };
  }
  $.fn = function (c) { return c ? function (a, b) { return c.compare(a, b); } : $.cmp; };
  // ───────── kiểu bọc ─────────
  function D(v, f) { this.v = v; this.f = f; }
  D.prototype.valueOf = function () { return this.v; };
  D.prototype.toString = function () { return this.f ? fstr(this.v) : dstr(this.v); };
  D.prototype.equals = function (o) { return o instanceof D && (this.v === o.v ? (this.v !== 0 || 1 / this.v === 1 / o.v) : (this.v !== this.v && o.v !== o.v)); };
  D.prototype.hashCode = function () { if (this.v !== this.v) return 2146959360; var b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, this.v); return (b.getInt32(0) ^ b.getInt32(4)) | 0; };
  D.prototype.compareTo = function (o) { return dcmp(this.v, o.v); };
  D.prototype.doubleValue = D.prototype.floatValue = function () { return this.v; };
  D.prototype.intValue = function () { return d2i(this.v); }; D.prototype.longValue = function () { return d2l(this.v); };
  D.prototype.isNaN = function () { return this.v !== this.v; }; D.prototype.isInfinite = function () { return Math.abs(this.v) === Infinity; };
  D.prototype.getClass = function () { return classOf({ $n: 'Double', $jn: 'java.lang.Double' }); };
  function Chr(v) { this.v = v; }
  Chr.prototype.valueOf = function () { return this.v; }; Chr.prototype.toString = function () { return String.fromCharCode(this.v); };
  Chr.prototype.equals = function (o) { return o instanceof Chr && o.v === this.v; }; Chr.prototype.hashCode = function () { return this.v; };
  Chr.prototype.compareTo = function (o) { return this.v - o.v; }; Chr.prototype.charValue = function () { return this.v; };
  Chr.prototype.getClass = function () { return classOf({ $n: 'Character', $jn: 'java.lang.Character' }); };
  $.D = function (v, f) { return new D(v, f); }; $.C = function (v) { return new Chr(v); };
  $.nn = function (x) { if (x === null || x === undefined) throw new $.NullPointerException(); return x; };
  $.ub = function (x) { return x instanceof D || x instanceof Chr ? x.v : x; };
  function dcmp(a, b) { return a < b ? -1 : a > b ? 1 : a === b ? (a === 0 ? (1 / a === 1 / b ? 0 : 1 / a < 0 ? -1 : 1) : 0) : (a !== a ? (b !== b ? 0 : 1) : -1); }
  function d2i(d) { return d !== d ? 0 : d >= 2147483647 ? 2147483647 : d <= -2147483648 ? -2147483648 : Math.trunc(d) | 0; }
  function d2l(d) { return d !== d ? 0n : d >= 9223372036854775807 ? 9223372036854775807n : d <= -9223372036854775808 ? -9223372036854775808n : BigInt(Math.trunc(d)); }
  $.d2i = d2i; $.d2l = d2l;
  function dstr(d) {
    if (d !== d) return 'NaN'; if (d === Infinity) return 'Infinity'; if (d === -Infinity) return '-Infinity';
    if (d === 0) return 1 / d < 0 ? '-0.0' : '0.0';
    if (d === 5e-324) return '4.9E-324'; if (d === -5e-324) return '-4.9E-324';
    var a = Math.abs(d), s;
    if (a >= 1e-3 && a < 1e7) { s = String(a); if (s.indexOf('.') < 0) s += '.0'; }
    else { var p = a.toExponential().split('e'), m = p[0]; if (m.indexOf('.') < 0) m += '.0'; s = m + 'E' + parseInt(p[1], 10); }
    return d < 0 ? '-' + s : s;
  }
  function fstr(x) { if (x !== x || Math.abs(x) === Infinity || x === 0) return dstr(x); for (var p = 1; p <= 9; p++) { var s = x.toPrecision(p); if (Math.fround(parseFloat(s)) === x) return dstr(parseFloat(s)); } return dstr(x); }
  $.dstr = dstr; $.fstr = fstr;
  $.S = function (x) { return x === null || x === undefined ? 'null' : x; };
  $.str = function (x) {
    if (x === null || x === undefined) return 'null';
    switch (typeof x) {
      case 'string': return x; case 'number': return Number.isInteger(x) ? String(x) : dstr(x); case 'boolean': case 'bigint': return String(x);
      case 'function': return 'Lambda';
    }
    if (Array.isArray(x)) return (x.$t ? arrJn(x.$t) : '[' + (x.length && typeof x[0] === 'string' ? 'Ljava.lang.String;' : x.length && typeof x[0] === 'number' ? 'I' : 'Ljava.lang.Object;')) + '@' + hex(idHash(x));
    return x.toString();
  };
  $.cstr = function (a) { var s = ''; for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return s; };
  $.ch = function (c) { return String.fromCharCode(typeof c === 'object' ? c.v : c); };
  // ───────── số học ─────────
  $.idiv = function (a, b) { if (b === 0) throw new $.ArithmeticException('/ by zero'); return (a / b) | 0; };
  $.imod = function (a, b) { if (b === 0) throw new $.ArithmeticException('/ by zero'); return (a % b) | 0; };
  $.ldiv = function (a, b) { if (b === 0n) throw new $.ArithmeticException('/ by zero'); return BigInt.asIntN(64, a / b); };
  $.lmod = function (a, b) { if (b === 0n) throw new $.ArithmeticException('/ by zero'); return a % b; };
  $.l = function (x) { return BigInt.asIntN(64, x); };
  $.l2i = function (x) { return Number(BigInt.asIntN(32, x)); };
  $.lshr = function (a, n) { return BigInt.asIntN(64, BigInt.asUintN(64, a) >> BigInt(Number(n) & 63)); };
  $.lshl = function (a, n) { return BigInt.asIntN(64, a << BigInt(Number(n) & 63)); };
  $.lsar = function (a, n) { return a >> BigInt(Number(n) & 63); };
  $.ix = function (a, i) { if (i < 0 || i >= a.length) throw new $.ArrayIndexOutOfBoundsException('Index ' + i + ' out of bounds for length ' + a.length); return i; };
  $.na = function (n, def, tag) { if (n < 0) throw new $.NegativeArraySizeException(String(n)); var a = new Array(n); for (var i = 0; i < n; i++) a[i] = def; if (tag) a.$t = tag; return a; };
  $.ta = function (a, tag) { a.$t = tag; return a; }; $.cl = function (a) { var r = a.slice(); if (a.$t) r.$t = a.$t; return r; };
  $.nd = function (dims, def, k, tag) { k = k || 0; if (k === dims.length - 1) return $.na(dims[k], def, tag); var a = $.na(dims[k], null, tag), st = tag ? tag.slice(0, -2) : tag; for (var i = 0; i < a.length; i++) a[i] = $.nd(dims, def, k + 1, st); return a; };
  /* So sánh == giữa hai ô Integer/Long/Short/Byte/Character: cùng đối tượng khi cùng nguồn hoặc giá trị nằm trong cache -128..127. */
  $.bxeq = function (a, b, same) { if (a === null || a === undefined || b === null || b === undefined) return a == b; if (same) return true; var x = a instanceof Chr ? a.v : a, y = b instanceof Chr ? b.v : b; if (x !== y) return false; var n = Number(x); return n >= -128 && n <= 127; };
  $.add = function (a, b) { // cộng động (kiểu không rõ)
    if (typeof a === 'string' || typeof b === 'string') return $.str(a) + $.str(b);
    if (typeof a === 'bigint' && typeof b === 'bigint') return BigInt.asIntN(64, a + b);
    if (a instanceof D || b instanceof D) return new D(+a + +b);
    return a + b;
  };
  $.dyn = function (op, a, b) {
    var x = $.ub(a), y = $.ub(b), dbl = a instanceof D || b instanceof D;
    if (typeof x === 'bigint' || typeof y === 'bigint') { x = BigInt(x); y = BigInt(y); switch (op) { case '-': return BigInt.asIntN(64, x - y); case '*': return BigInt.asIntN(64, x * y); case '/': return $.ldiv(x, y); case '%': return $.lmod(x, y); } }
    var r; switch (op) { case '-': r = x - y; break; case '*': r = x * y; break; case '/': if (!dbl) return $.idiv(x, y); r = x / y; break; case '%': if (!dbl) return $.imod(x, y); r = x % y; break; }
    return dbl ? new D(r) : (r | 0);
  };
  $.eq = function (a, b) { // Objects.equals
    if (a === b) return true; if (a === null || a === undefined || b === null || b === undefined) return false;
    if (typeof a === 'object') return !!a.equals(b);
    return false;
  };
  $.hash = function (x) {
    if (x === null || x === undefined) return 0;
    switch (typeof x) {
      case 'string': { var h = 0; for (var i = 0; i < x.length; i++) h = (Math.imul(31, h) + x.charCodeAt(i)) | 0; return h; }
      case 'number': return Number.isInteger(x) ? x | 0 : new D(x).hashCode();
      case 'bigint': return Number(BigInt.asIntN(32, x ^ (x >> 32n)));
      case 'boolean': return x ? 1231 : 1237;
    }
    return x.hashCode();
  };
  $.cmp = function (a, b) {
    if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
    if (typeof a === 'string' && typeof b === 'string') return strCmp(a, b);
    if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : a > b ? 1 : 0;
    if (typeof a === 'boolean') return a === b ? 0 : a ? 1 : -1;
    if (a === null || a === undefined || b === null || b === undefined) throw new $.NullPointerException();
    if (typeof a.compareTo !== 'function') throw new $.ClassCastException('class ' + $.tn(a) + ' cannot be cast to class java.lang.Comparable');
    return a.compareTo(b);
  };
  function strCmp(a, b) { var n = Math.min(a.length, b.length); for (var i = 0; i < n; i++) { var d = a.charCodeAt(i) - b.charCodeAt(i); if (d) return d; } return a.length - b.length; }
  // ───────── String ─────────
  function cv(c) { return typeof c === 'object' ? c.v : c; }
  function sioobe(i, n) { return new $.StringIndexOutOfBoundsException('Index ' + i + ' out of bounds for length ' + n); }
  function sRegex(rx, fl) { try { return new RegExp(String(rx).replace(/\(\?<([a-zA-Z])/g, '(?<$1').replace(/\\p\{Alpha\}/g, '[A-Za-z]').replace(/\\p\{Punct\}/g, '[!-\\/:-@\\[-`{-~]').replace(/\\p\{Upper\}/g, '[A-Z]').replace(/\\p\{Lower\}/g, '[a-z]').replace(/\\p\{Digit\}/g, '[0-9]').replace(/\\p\{Alnum\}/g, '[A-Za-z0-9]'), fl || ''); } catch (e) { throw new $.IllegalArgumentException('Invalid regex: ' + rx); } }
  var Str = $.Str = {
    length: function (s) { return s.length; },
    charAt: function (s, i) { if (i < 0 || i >= s.length) throw sioobe(i, s.length); return s.charCodeAt(i); },
    codePointAt: function (s, i) { return s.codePointAt(i); },
    isEmpty: function (s) { return s.length === 0; }, isBlank: function (s) { return s.trim().length === 0; },
    substring: function (s, a, b) { if (b === undefined) b = s.length; if (a < 0 || b > s.length || a > b) throw new $.StringIndexOutOfBoundsException('begin ' + a + ', end ' + b + ', length ' + s.length); return s.substring(a, b); },
    subSequence: function (s, a, b) { return Str.substring(s, a, b); },
    indexOf: function (s, x, from) { return s.indexOf(typeof x === 'string' ? x : String.fromCharCode(cv(x)), from); },
    lastIndexOf: function (s, x, from) { return from === undefined ? s.lastIndexOf(typeof x === 'string' ? x : String.fromCharCode(cv(x))) : s.lastIndexOf(typeof x === 'string' ? x : String.fromCharCode(cv(x)), from); },
    contains: function (s, x) { return s.indexOf($.str(x)) >= 0; },
    startsWith: function (s, p, o) { return s.startsWith(p, o || 0); }, endsWith: function (s, p) { return s.endsWith(p); },
    equals: function (s, o) { return s === o; }, equalsIgnoreCase: function (s, o) { return o !== null && s.toLowerCase() === o.toLowerCase(); },
    contentEquals: function (s, o) { return s === $.str(o); },
    compareTo: function (s, o) { if (o === null) throw new $.NullPointerException(); return strCmp(s, o); },
    compareToIgnoreCase: function (s, o) { return strCmp(s.toLowerCase(), o.toLowerCase()); },
    toUpperCase: function (s) { return s.toUpperCase(); }, toLowerCase: function (s) { return s.toLowerCase(); },
    trim: function (s) { return s.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, ''); }, strip: function (s) { return s.trim(); },
    stripLeading: function (s) { return s.trimStart(); }, stripTrailing: function (s) { return s.trimEnd(); },
    concat: function (s, o) { return s + o; }, repeat: function (s, n) { if (n < 0) throw new $.IllegalArgumentException('count is negative: ' + n); return s.repeat(n); },
    replace: function (s, a, b) { return s.split(typeof a === 'string' ? a : String.fromCharCode(cv(a))).join(typeof b === 'string' ? b : String.fromCharCode(cv(b))); },
    replaceAll: function (s, rx, r) { return s.replace(sRegex(rx, 'g'), r.replace(/\\\$/g, '$$$$')); },
    replaceFirst: function (s, rx, r) { return s.replace(sRegex(rx), r); },
    matches: function (s, rx) { return sRegex('^(?:' + rx + ')$').test(s); },
    split: function (s, rx, lim) {
      var parts; lim = lim || 0;
      if (rx.length === 1 && '.$|()[{^?*+\\'.indexOf(rx) < 0) parts = s.split(rx); else if (rx === '') parts = s.split(''); else parts = s.split(sRegex(rx));
      if (lim > 0 && parts.length > lim) { var re = rx.length === 1 && '.$|()[{^?*+\\'.indexOf(rx) < 0 ? null : sRegex(rx, 'g'), out = [], pos = 0, m; if (re) { while (out.length < lim - 1 && (m = re.exec(s))) { if (m[0] === '') { re.lastIndex++; continue; } out.push(s.slice(pos, m.index)); pos = m.index + m[0].length; } } else { while (out.length < lim - 1) { var k = s.indexOf(rx, pos); if (k < 0) break; out.push(s.slice(pos, k)); pos = k + 1; } } out.push(s.slice(pos)); return out; }
      if (lim === 0) while (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
      if (lim === 0 && parts.length === 1 && parts[0] === '' && s !== '') return [];
      return parts;
    },
    toCharArray: function (s) { var a = new Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; },
    chars: function (s) { return new Stream(Str.toCharArray(s), 'i'); },
    hashCode: function (s) { return $.hash(s); }, toString: function (s) { return s; }, intern: function (s) { return s; },
    lines: function (s) { return new Stream(s.split(/\r?\n/), 'o'); },
    getBytes: function (s) { return Array.prototype.slice.call(unescape(encodeURIComponent(s))).map(function (c) { return c.charCodeAt(0) << 24 >> 24; }); },
    format: function (s, a) { return $.fmt(s, a); }, formatted: function (s) { return $.fmt(s, [].slice.call(arguments, 1)); },
    charValue: function (s) { return s; }, getClass: function () { return classOf({ $n: 'String', $jn: 'java.lang.String' }); }
  };
  $.valueOfChars = function (a, o, n) { var s = ''; o = o || 0; n = n === undefined ? a.length - o : n; for (var i = o; i < o + n; i++) s += String.fromCharCode(a[i]); return s; };
  $.join = function (d, xs) { var a = []; if (!Array.isArray(xs)) { for (var v0 of $.iter(xs)) a.push($.str(v0)); return a.join($.str(d)); } if (xs.length === 1 && typeof xs[0] === 'object' && xs[0] !== null && !(xs[0] instanceof D)) { for (var v of $.iter(xs[0])) a.push($.str(v)); } else for (var i = 0; i < xs.length; i++) a.push($.str(xs[i])); return a.join($.str(d)); };
  // ───────── StringBuilder ─────────
  class StringBuilder extends JObject {
    constructor(x) { super(); this.s = typeof x === 'string' ? x : ''; }
    append(x, a, b) { if (Array.isArray(x)) x = $.valueOfChars(x, a, b - a); this.s += $.str(x); return this; }
    toString() { return this.s; } length() { return this.s.length; } isEmpty() { return this.s.length === 0; }
    charAt(i) { return Str.charAt(this.s, i); }
    reverse() { var r = ''; for (var i = this.s.length - 1; i >= 0; i--) r += this.s[i]; this.s = r; return this; }
    insert(i, x) { if (i < 0 || i > this.s.length) throw new $.StringIndexOutOfBoundsException('offset ' + i + ', length ' + this.s.length); this.s = this.s.slice(0, i) + $.str(x) + this.s.slice(i); return this; }
    deleteCharAt(i) { if (i < 0 || i >= this.s.length) throw sioobe(i, this.s.length); this.s = this.s.slice(0, i) + this.s.slice(i + 1); return this; }
    delete(a, b) { if (b > this.s.length) b = this.s.length; if (a < 0 || a > b) throw new $.StringIndexOutOfBoundsException('start ' + a + ', end ' + b + ', length ' + this.s.length); this.s = this.s.slice(0, a) + this.s.slice(b); return this; }
    replace(a, b, x) { if (b > this.s.length) b = this.s.length; this.s = this.s.slice(0, a) + x + this.s.slice(b); return this; }
    setCharAt(i, c) { if (i < 0 || i >= this.s.length) throw sioobe(i, this.s.length); this.s = this.s.slice(0, i) + String.fromCharCode(cv(c)) + this.s.slice(i + 1); }
    setLength(n) { this.s = n <= this.s.length ? this.s.slice(0, n) : this.s + '\0'.repeat(n - this.s.length); }
    indexOf(x, f) { return Str.indexOf(this.s, x, f); } lastIndexOf(x, f) { return Str.lastIndexOf(this.s, x, f); }
    substring(a, b) { return Str.substring(this.s, a, b); } capacity() { return Math.max(16, this.s.length); }
    chars() { return Str.chars(this.s); } compareTo(o) { return strCmp(this.s, o.s); }
    equals(o) { return this === o; } hashCode() { return idHash(this); } ensureCapacity() { } trimToSize() { }
  }
  StringBuilder.$n = 'StringBuilder'; StringBuilder.$jn = 'java.lang.StringBuilder'; $.StringBuilder = StringBuilder; $.StringBuffer = class StringBuffer extends StringBuilder { }; $.StringBuffer.$n = 'StringBuffer';
  class StringJoiner extends JObject {
    constructor(d, p, s) { super(); this.d = $.str(d); this.p = p === undefined ? '' : p; this.sf = s === undefined ? '' : s; this.a = []; }
    add(x) { this.a.push($.str(x)); return this; } toString() { return this.p + this.a.join(this.d) + this.sf; } length() { return this.toString().length; }
  }
  $.StringJoiner = StringJoiner;
  // ───────── định dạng ─────────
  function incStr(s) { var a = s.split(''), i = a.length - 1; for (; i >= 0; i--) { if (a[i] === '9') a[i] = '0'; else { a[i] = String.fromCharCode(a[i].charCodeAt(0) + 1); return a.join(''); } } return '1' + a.join(''); }
  function fixed(x, p) { // làm tròn HALF_UP theo biểu diễn thập phân ngắn nhất (giống Java Formatter)
    var a = Math.abs(x), digs, pp;
    if (a === 0) { digs = '0'; pp = 1; } else { var e = a.toExponential().split('e'); digs = e[0].replace('.', ''); pp = parseInt(e[1], 10) + 1; }
    var ip, fp;
    if (pp <= 0) { ip = '0'; fp = '0'.repeat(-pp) + digs; } else if (pp >= digs.length) { ip = digs + '0'.repeat(pp - digs.length); fp = ''; } else { ip = digs.slice(0, pp); fp = digs.slice(pp); }
    if (fp.length > p) { var up = fp.charAt(p) >= '5'; var all = ip + fp.slice(0, p); if (up) all = incStr(all); ip = all.slice(0, all.length - p) || '0'; fp = all.slice(all.length - p); if (p === 0) { ip = all; fp = ''; } }
    else fp += '0'.repeat(p - fp.length);
    return ip.replace(/^0+(?=\d)/, '') + (p > 0 ? '.' + fp : '');
  }
  function group(s) { var p = s.split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); return p.join('.'); }
  $.fmt = function (f, args) {
    var ai = 0; f = $.str(f);
    return f.replace(/%(\d+\$)?([-#+ 0,(]*)(\d+)?(\.\d+)?([a-zA-Z%])/g, function (m, idx, flags, w, p, c) {
      if (c === 'n') return '\n'; if (c === '%') return pad('%', flags, w);
      var a; if (idx) a = args[parseInt(idx, 10) - 1]; else { if (ai >= args.length) throw new $.MissingFormatArgumentException("Format specifier '" + m + "'"); a = args[ai++]; }
      var prec = p ? parseInt(p.slice(1), 10) : -1, s, lc = c.toLowerCase(), isD = a instanceof D, v = $.ub(a);
      switch (lc) {
        case 'd': if (typeof v !== 'number' && typeof v !== 'bigint' || isD || (a instanceof Chr)) { if (a === null || a === undefined) { s = 'null'; break; } throw new $.IllegalFormatConversionException('d != ' + $.tn(a)); }
          s = String(v); var neg = s[0] === '-'; if (neg) s = s.slice(1); if (flags.indexOf(',') >= 0) s = group(s);
          s = (neg ? (flags.indexOf('(') >= 0 ? '(' : '-') : flags.indexOf('+') >= 0 ? '+' : flags.indexOf(' ') >= 0 ? ' ' : '') + s + (neg && flags.indexOf('(') >= 0 ? ')' : ''); return pad(s, flags, w, true);
        case 'f': case 'e': case 'g': if (a === null || a === undefined) { s = 'null'; break; } if (typeof v !== 'number' || !isD && Number.isInteger(v) && typeof a === 'number') throw new $.IllegalFormatConversionException(c + ' != ' + $.tn(a));
          if (v !== v) s = 'NaN'; else if (Math.abs(v) === Infinity) s = v < 0 ? '-Infinity' : 'Infinity';
          else if (lc === 'f') { s = fixed(v, prec < 0 ? 6 : prec); if (v < 0 || (v === 0 && 1 / v < 0)) s = '-' + s; if (flags.indexOf(',') >= 0) s = group(s); }
          else if (lc === 'e') { s = v.toExponential(prec < 0 ? 6 : prec).replace(/e([+-])(\d)$/, 'e$10$2'); }
          else { s = prec === 0 ? v.toPrecision(1) : v.toPrecision(prec < 0 ? 6 : prec); }
          if (c === 'E' || c === 'G') s = s.toUpperCase();
          if (flags.indexOf('+') >= 0 && s[0] !== '-') s = '+' + s; else if (flags.indexOf(' ') >= 0 && s[0] !== '-') s = ' ' + s;
          return pad(s, flags, w, true);
        case 's': s = $.str(a); if (prec >= 0) s = s.slice(0, prec); break;
        case 'c': s = a === null ? 'null' : typeof v === 'number' ? String.fromCodePoint(v) : String(v); break;
        case 'b': s = a === null || a === undefined ? 'false' : typeof a === 'boolean' ? String(a) : 'true'; break;
        case 'x': s = typeof v === 'bigint' ? BigInt.asUintN(64, v).toString(16) : (v >>> 0).toString(16); if (flags.indexOf('#') >= 0) s = '0x' + s; if (c !== lc) s = s.toUpperCase(); return pad(s, flags, w, true);
        case 'o': s = typeof v === 'bigint' ? BigInt.asUintN(64, v).toString(8) : (v >>> 0).toString(8); return pad(s, flags, w, true);
        case 'h': s = hex($.hash(a)); break;
        default: throw new $.IllegalFormatException("Conversion = '" + c + "'");
      }
      if (c !== lc) s = s.toUpperCase();
      return pad(s, flags, w);
    });
    function pad(s, flags, w, num) { if (!w || s.length >= +w) return s; var n = +w - s.length; if (flags.indexOf('-') >= 0) return s + ' '.repeat(n); if (num && flags.indexOf('0') >= 0) { var sg = /^[-+ ]/.test(s) ? s[0] : ''; return sg + '0'.repeat(n) + s.slice(sg.length); } return ' '.repeat(n) + s; }
  };
  // ───────── Collections ─────────
  $.iter = function (x) {
    if (x === null || x === undefined) throw new $.NullPointerException();
    if (Array.isArray(x) || x[Symbol.iterator]) return x;
    if (typeof x.iterator === 'function') return (function* (it) { while (it.hasNext()) yield it.next(); })(x.iterator());
    throw new $.ClassCastException('not Iterable');
  };
  function ioobe(i, n) { return new $.IndexOutOfBoundsException('Index ' + i + ' out of bounds for length ' + n); }
  function nm(n) { return typeof n === 'bigint' ? Number(n) : n; }
  function javaIter(it, remover) { // JS iterator -> Java Iterator
    var cur = it.next(), last;
    return { hasNext: function () { return !cur.done; }, next: function () { if (cur.done) throw new $.NoSuchElementException(); last = cur.value; cur = it.next(); return last; }, remove: function () { if (remover) remover(last); else throw new $.UnsupportedOperationException('remove'); }, forEachRemaining: function (f) { while (!cur.done) f.accept(this.next()); } };
  }
  class Coll extends JObject {
    isEmpty() { return this.size() === 0; }
    contains(o) { for (var x of this) if ($.eq(o, x)) return true; return false; }
    containsAll(c) { for (var x of $.iter(c)) if (!this.contains(x)) return false; return true; }
    addAll(c) { var ch = false; for (var x of Array.from($.iter(c))) if (this.add(x)) ch = true; return ch; }
    forEach(f) { for (var x of this) f.accept(x); }
    stream() { return new Stream(Array.from(this), 'o'); } parallelStream() { return this.stream(); }
    toArray() { return Array.from(this); }
    removeIf(p) { var rm = []; for (var x of this) if (p.test(x)) rm.push(x); rm.forEach(function (x) { this.remove(x); }, this); return rm.length > 0; }
    removeAll(c) { return this.removeIf({ test: function (x) { return c.contains(x); } }); }
    retainAll(c) { return this.removeIf({ test: function (x) { return !c.contains(x); } }); }
    iterator() { var self = this; return javaIter(this[Symbol.iterator](), function (x) { self.remove(x); }); }
    toString() { var a = []; for (var x of this) a.push(x === this ? '(this Collection)' : $.str(x)); return '[' + a.join(', ') + ']'; }
    hashCode() { var h = 0; for (var x of this) h = (h + $.hash(x)) | 0; return h; }
  }
  Coll.$i = [$.Collection, $.Iterable];
  class ArrayList extends Coll {
    constructor() { super(); this.a = []; this.mc = 0; this.ro = 0; this.$cx.apply(this, arguments); }
    $cx(x) { if (x !== undefined && typeof x === 'object' && x !== null) this.a = Array.from($.iter(x)); else if (typeof x === 'number' && x < 0) throw new $.IllegalArgumentException('Illegal Capacity: ' + x); return this; }
    chk() { if (this.ro) throw new $.UnsupportedOperationException(); }
    size() { return this.a.length; }
    get(i) { if (i < 0 || i >= this.a.length) throw ioobe(i, this.a.length); return this.a[i]; }
    set(i, v) { if (this.ro === 2) throw new $.UnsupportedOperationException(); if (i < 0 || i >= this.a.length) throw ioobe(i, this.a.length); var o = this.a[i]; this.a[i] = v; return o; }
    add(i, v) { this.chk(); this.mc++; if (arguments.length === 1) { this.a.push(i); return true; } if (i < 0 || i > this.a.length) throw ioobe(i, this.a.length); this.a.splice(i, 0, v); }
    addAll(i, c) { this.chk(); this.mc++; if (arguments.length === 1) { c = i; var xs = Array.from($.iter(c)); for (var k = 0; k < xs.length; k++) this.a.push(xs[k]); return xs.length > 0; } var ys = Array.from($.iter(c)); this.a.splice.apply(this.a, [i, 0].concat(ys)); return ys.length > 0; }
    removeAt(i) { this.chk(); if (i < 0 || i >= this.a.length) throw ioobe(i, this.a.length); this.mc++; return this.a.splice(i, 1)[0]; }
    remove(o) { this.chk(); var i = this.indexOf(o); if (i < 0) return false; this.mc++; this.a.splice(i, 1); return true; }
    indexOf(o) { for (var i = 0; i < this.a.length; i++) if ($.eq(o, this.a[i])) return i; return -1; }
    lastIndexOf(o) { for (var i = this.a.length - 1; i >= 0; i--) if ($.eq(o, this.a[i])) return i; return -1; }
    contains(o) { return this.indexOf(o) >= 0; }
    clear() { this.chk(); this.mc++; this.a.length = 0; }
    removeIf(p) { this.chk(); var n = this.a.length; this.a = this.a.filter(function (x) { return !p.test(x); }); if (this.a.length !== n) this.mc++; return this.a.length !== n; }
    replaceAll(f) { for (var i = 0; i < this.a.length; i++) this.a[i] = f.apply(this.a[i]); }
    sort(c) { this.chk(); stableSort(this.a, c ? $.fn(c) : $.cmp); this.mc++; }
    subList(a, b) { if (a < 0 || b > this.a.length || a > b) throw new $.IndexOutOfBoundsException('fromIndex: ' + a + ', toIndex: ' + b + ', size: ' + this.a.length); return new ArrayList(this.a.slice(a, b)); }
    forEach(f) { var mc = this.mc; for (var i = 0; i < this.a.length; i++) { f.accept(this.a[i]); if (mc !== this.mc) throw new $.ConcurrentModificationException(); } }
    toArray() { return this.a.slice(); } stream() { return new Stream(this.a.slice(), 'o'); }
    equals(o) { if (o === this) return true; if (!(o instanceof ArrayList) || o.a.length !== this.a.length) return false; for (var i = 0; i < this.a.length; i++) if (!$.eq(this.a[i], o.a[i])) return false; return true; }
    hashCode() { var h = 1; for (var i = 0; i < this.a.length; i++) h = (Math.imul(31, h) + $.hash(this.a[i])) | 0; return h; }
    [Symbol.iterator]() { var self = this, cur = 0, last = -1, mc = this.mc; return { next: function () { if (cur === self.a.length) return { done: true, value: undefined }; if (mc !== self.mc) throw new $.ConcurrentModificationException(); last = cur; return { done: false, value: self.a[cur++] }; }, remove: function () { if (last < 0) throw new $.IllegalStateException(); self.a.splice(last, 1); cur = last; last = -1; mc = ++self.mc; }, [Symbol.iterator]: function () { return this; } }; }
    iterator() { var it = this[Symbol.iterator](), nx; return { hasNext: function () { return it.hasNextC ? it.hasNextC() : true; }, _it: it }; }
    ensureCapacity() { } trimToSize() { }
    getFirst() { if (!this.a.length) throw new $.NoSuchElementException(); return this.a[0]; } getLast() { if (!this.a.length) throw new $.NoSuchElementException(); return this.a[this.a.length - 1]; }
    removeFirst() { if (!this.a.length) throw new $.NoSuchElementException(); this.mc++; return this.a.shift(); } removeLast() { if (!this.a.length) throw new $.NoSuchElementException(); this.mc++; return this.a.pop(); }
    reversed() { return new ArrayList(this.a.slice().reverse()); } listIterator() { return this.iterator(); }
  }
  // iterator() Java-style cho ArrayList (có remove)
  ArrayList.prototype.iterator = function () { var self = this, cur = 0, last = -1, mc = this.mc; return { hasNext: function () { return cur !== self.a.length; }, next: function () { if (mc !== self.mc) throw new $.ConcurrentModificationException(); if (cur >= self.a.length) throw new $.NoSuchElementException(); last = cur; return self.a[cur++]; }, remove: function () { if (last < 0) throw new $.IllegalStateException(); self.a.splice(last, 1); cur = last; last = -1; mc = ++self.mc; } }; };
  ArrayList.$n = 'ArrayList'; ArrayList.$jn = 'java.util.ArrayList'; ArrayList.$i = [$.List, $.Collection]; $.ArrayList = ArrayList; $.Vector = ArrayList;
  function stableSort(a, c) { var t = a.map(function (x, i) { return [x, i]; }); t.sort(function (p, q) { return c(p[0], q[0]) || p[1] - q[1]; }); for (var i = 0; i < a.length; i++) a[i] = t[i][0]; }
  $.stableSort = stableSort;
  class LinkedList extends ArrayList {
    addFirst(x) { this.mc++; this.a.unshift(x); } addLast(x) { this.mc++; this.a.push(x); }
    offerFirst(x) { this.addFirst(x); return true; } offerLast(x) { this.addLast(x); return true; } offer(x) { this.a.push(x); this.mc++; return true; }
    push(x) { this.addFirst(x); }
    pop() { return this.removeFirst(); } poll() { return this.a.length ? this.removeFirst() : null; } pollFirst() { return this.poll(); } pollLast() { return this.a.length ? this.removeLast() : null; }
    peek() { return this.a.length ? this.a[0] : null; } peekFirst() { return this.peek(); } peekLast() { return this.a.length ? this.a[this.a.length - 1] : null; }
    element() { return this.getFirst(); } remove(o) { if (arguments.length === 0) return this.removeFirst(); return super.remove(o); }
    descendingIterator() { return javaIter(this.a.slice().reverse()[Symbol.iterator]()); }
    removeFirstOccurrence(o) { return super.remove(o); }
  }
  LinkedList.$n = 'LinkedList'; LinkedList.$jn = 'java.util.LinkedList'; LinkedList.$i = [$.List, $.Deque, $.Queue, $.Collection]; $.LinkedList = LinkedList;
  class ArrayDeque extends LinkedList { add(x) { if (x === null) throw new $.NullPointerException(); this.a.push(x); this.mc++; return true; } }
  ArrayDeque.$n = 'ArrayDeque'; ArrayDeque.$jn = 'java.util.ArrayDeque'; ArrayDeque.$i = [$.Deque, $.Queue, $.Collection]; $.ArrayDeque = ArrayDeque;
  class Stack extends ArrayList {
    push(x) { this.a.push(x); this.mc++; return x; }
    pop() { if (!this.a.length) throw new $.EmptyStackException(); this.mc++; return this.a.pop(); }
    peek() { if (!this.a.length) throw new $.EmptyStackException(); return this.a[this.a.length - 1]; }
    empty() { return this.a.length === 0; } search(o) { var i = this.lastIndexOf(o); return i < 0 ? -1 : this.a.length - i; }
    firstElement() { return this.getFirst(); } lastElement() { return this.getLast(); }
  }
  Stack.$n = 'Stack'; Stack.$jn = 'java.util.Stack'; $.Stack = Stack;
  // PriorityQueue (heap giống Java để toString/iteration trùng thứ tự)
  class PriorityQueue extends Coll {
    constructor(a, b) { super(); this.q = []; this.c = $.cmp; this.mc = 0; var src = null; if (typeof a === 'object' && a !== null) { if (typeof a.compare === 'function') this.c = $.fn(a); else src = a; } if (b && typeof b.compare === 'function') this.c = $.fn(b); if (src) { if (src instanceof PriorityQueue) this.c = src.c; this.q = Array.from($.iter(src)); for (var i = (this.q.length >>> 1) - 1; i >= 0; i--) this.down(i, this.q[i]); } }
    size() { return this.q.length; }
    up(k, x) { while (k > 0) { var p = (k - 1) >>> 1, e = this.q[p]; if (this.c(x, e) >= 0) break; this.q[k] = e; k = p; } this.q[k] = x; }
    down(k, x) { var n = this.q.length, half = n >>> 1; while (k < half) { var ch = 2 * k + 1, c = this.q[ch], r = ch + 1; if (r < n && this.c(c, this.q[r]) > 0) c = this.q[ch = r]; if (this.c(x, c) <= 0) break; this.q[k] = c; k = ch; } this.q[k] = x; }
    offer(x) { if (x === null) throw new $.NullPointerException(); this.mc++; this.q.push(x); this.up(this.q.length - 1, x); return true; } add(x) { return this.offer(x); }
    peek() { return this.q.length ? this.q[0] : null; } element() { if (!this.q.length) throw new $.NoSuchElementException(); return this.q[0]; }
    poll() { if (!this.q.length) return null; this.mc++; var r = this.q[0], x = this.q.pop(); if (this.q.length) this.down(0, x); return r; }
    remove(o) { if (arguments.length === 0) { if (!this.q.length) throw new $.NoSuchElementException(); return this.poll(); } for (var i = 0; i < this.q.length; i++) if ($.eq(o, this.q[i])) { this.mc++; var moved = this.q.pop(); if (i < this.q.length) { this.down(i, moved); if (this.q[i] === moved) this.up(i, moved); } return true; } return false; }
    clear() { this.q.length = 0; this.mc++; } comparator() { return null; }
    [Symbol.iterator]() { var self = this, i = 0, mc = this.mc; return { next: function () { if (i >= self.q.length) return { done: true, value: undefined }; if (mc !== self.mc) throw new $.ConcurrentModificationException(); return { done: false, value: self.q[i++] }; }, [Symbol.iterator]: function () { return this; } }; }
  }
  PriorityQueue.$n = 'PriorityQueue'; PriorityQueue.$jn = 'java.util.PriorityQueue'; PriorityQueue.$i = [$.Queue, $.Collection]; $.PriorityQueue = PriorityQueue;
  // Map
  class Entry extends JObject {
    constructor(k, v) { super(); this.k = k; this.v = v; }
    getKey() { return this.k; } getValue() { return this.v; } setValue(v) { var o = this.v; this.v = v; return o; }
    toString() { return $.str(this.k) + '=' + $.str(this.v); } equals(o) { return o instanceof Entry && $.eq(this.k, o.k) && $.eq(this.v, o.v); } hashCode() { return $.hash(this.k) ^ $.hash(this.v); }
  }
  Entry.$n = 'Entry'; $.Entry = Entry; $.SimpleEntry = Entry;
  function spread(h) { return (h ^ (h >>> 16)); }
  class View extends Coll { // keySet / values / entrySet
    constructor(m, kind) { super(); this.m = m; this.kind = kind; }
    size() { return this.m.size(); }
    [Symbol.iterator]() { var it = this.m.ents(), kind = this.kind, m = this.m, mc = m.mc, i = 0; return { next: function () { if (i >= it.length) return { done: true, value: undefined }; if (mc !== m.mc) throw new $.ConcurrentModificationException(); var e = it[i++]; return { done: false, value: kind === 'k' ? e.k : kind === 'v' ? e.v : e }; }, [Symbol.iterator]: function () { return this; } }; }
    contains(o) { return this.kind === 'k' ? this.m.containsKey(o) : super.contains(o); }
    remove(o) { if (this.kind === 'k') { var had = this.m.containsKey(o); this.m.remove(o); return had; } for (var e of this.m.ents()) if (this.kind === 'v' ? $.eq(o, e.v) : e === o || e.equals(o)) { this.m.remove(e.k); return true; } return false; }
    add() { throw new $.UnsupportedOperationException(); } clear() { this.m.clear(); }
    equals(o) { if (o === this) return true; if (!(o instanceof Coll) || o.size() !== this.size()) return false; for (var x of o) if (!this.contains(x)) return false; return true; }
  }
  View.$i = [$.Set, $.Collection];
  class HashMap extends JObject {
    constructor() { super(); this.$cx.apply(this, arguments); }
    $cx(a, lf, ao) { var cap = 16; this.mc = 0; this.n = 0; this.ro = 0; if (typeof a === 'number') { if (a < 0) throw new $.IllegalArgumentException('Illegal initial capacity: ' + a); cap = 1; while (cap < a) cap <<= 1; } this.cap = cap; this.t = new Array(cap).fill(null); this.ord = null; this.ao = !!ao; if (a instanceof HashMap) { this.cap = 16; this.t = new Array(16).fill(null); for (var e of a.ents()) this.put(e.k, e.v); } return this; }
    find(k) { var h = spread($.hash(k)), b = this.t[h & (this.cap - 1)]; if (b) for (var i = 0; i < b.length; i++) { var e = b[i]; if (e.h === h && (e.k === k || $.eq(k, e.k))) return e; } return null; }
    chk() { if (this.ro) throw new $.UnsupportedOperationException(); }
    get(k) { var e = this.find(k); if (!e) return null; if (this.ao) this.touch(e); return e.v; }
    touch(e) { if (this.ord) { this.ord.delete(e); this.ord.add(e); } }
    getOrDefault(k, d) { var e = this.find(k); return e ? e.v : d; }
    containsKey(k) { return this.find(k) !== null; }
    containsValue(v) { for (var e of this.ents()) if ($.eq(v, e.v)) return true; return false; }
    put(k, v) {
      this.chk(); var e = this.find(k); if (e) { var o = e.v; e.v = v; if (this.ao) this.touch(e); return o; }
      var h = spread($.hash(k)); e = new Entry(k, v); e.h = h; var i = h & (this.cap - 1); (this.t[i] || (this.t[i] = [])).push(e); this.n++; this.mc++; if (this.ord) this.ord.add(e);
      if (this.n > this.cap * 0.75) this.resize();
      if (this.ord && this.removeEldestEntry) { var first = this.ord.values().next().value; if (first && this.removeEldestEntry(first)) this.remove(first.k); }
      return null;
    }
    resize() { var nc = this.cap * 2, nt = new Array(nc).fill(null); for (var i = 0; i < this.cap; i++) { var b = this.t[i]; if (b) for (var j = 0; j < b.length; j++) { var e = b[j], k = e.h & (nc - 1); (nt[k] || (nt[k] = [])).push(e); } } this.t = nt; this.cap = nc; }
    remove(k, v) { this.chk(); var h = spread($.hash(k)), i = h & (this.cap - 1), b = this.t[i]; if (b) for (var j = 0; j < b.length; j++) { var e = b[j]; if (e.h === h && (e.k === k || $.eq(k, e.k))) { if (arguments.length > 1 && !$.eq(v, e.v)) return false; b.splice(j, 1); this.n--; this.mc++; if (this.ord) this.ord.delete(e); return arguments.length > 1 ? true : e.v; } } return arguments.length > 1 ? false : null; }
    ents() { if (this.ord) return Array.from(this.ord); var r = []; for (var i = 0; i < this.cap; i++) { var b = this.t[i]; if (b) for (var j = 0; j < b.length; j++) r.push(b[j]); } return r; }
    size() { return this.n; } isEmpty() { return this.n === 0; }
    clear() { this.chk(); this.t = new Array(this.cap).fill(null); this.n = 0; this.mc++; if (this.ord) this.ord.clear(); }
    keySet() { return new View(this, 'k'); } values() { return new View(this, 'v'); } entrySet() { return new View(this, 'e'); }
    putAll(m) { for (var e of m.ents()) this.put(e.k, e.v); }
    putIfAbsent(k, v) { var e = this.find(k); if (e && e.v !== null) return e.v; this.put(k, v); return null; }
    computeIfAbsent(k, f) { var e = this.find(k); if (e && e.v !== null) return e.v; var mc = this.mc; var v = f.apply(k); if (mc !== this.mc) throw new $.ConcurrentModificationException(); if (v !== null) this.put(k, v); return v; }
    computeIfPresent(k, f) { var e = this.find(k); if (e && e.v !== null) { var v = f.apply(k, e.v); if (v === null) this.remove(k); else e.v = v; return v; } return null; }
    compute(k, f) { var e = this.find(k), v = f.apply(k, e ? e.v : null); if (v === null) { if (e) this.remove(k); return null; } if (e) e.v = v; else this.put(k, v); return v; }
    merge(k, v, f) { var e = this.find(k); if (!e || e.v === null) { this.put(k, v); return v; } var r = f.apply(e.v, v); if (r === null) this.remove(k); else e.v = r; return r; }
    replace(k, v) { var e = this.find(k); if (!e) return null; var o = e.v; e.v = v; return o; }
    replaceAll(f) { for (var e of this.ents()) e.v = f.apply(e.k, e.v); }
    forEach(f) { var mc = this.mc; for (var e of this.ents()) { f.accept(e.k, e.v); if (mc !== this.mc) throw new $.ConcurrentModificationException(); } }
    equals(o) { if (o === this) return true; if (!(o instanceof HashMap) || o.size() !== this.size()) return false; for (var e of this.ents()) { var f = o.find(e.k); if (!f || !$.eq(e.v, f.v)) return false; } return true; }
    hashCode() { var h = 0; for (var e of this.ents()) h = (h + e.hashCode()) | 0; return h; }
    toString() { var a = []; for (var e of this.ents()) a.push((e.k === this ? '(this Map)' : $.str(e.k)) + '=' + (e.v === this ? '(this Map)' : $.str(e.v))); return '{' + a.join(', ') + '}'; }
    firstEntry() { var e = this.ents(); return e.length ? e[0] : null; }
  }
  HashMap.$n = 'HashMap'; HashMap.$jn = 'java.util.HashMap'; HashMap.$i = [$.Map]; $.HashMap = HashMap; $.Hashtable = HashMap; $.ConcurrentHashMap = HashMap;
  class LinkedHashMap extends HashMap { $cx(a, lf, ao) { super.$cx(a, lf, ao); this.ord = new Set(); if (a instanceof HashMap) for (var e of a.ents()) this.put(e.k, e.v); return this; } }
  LinkedHashMap.$n = 'LinkedHashMap'; LinkedHashMap.$jn = 'java.util.LinkedHashMap'; $.LinkedHashMap = LinkedHashMap;
  class TreeMap extends HashMap {
    $cx(a) { this.mc = 0; this.ro = 0; this.ks = []; this.es = []; this.c = $.cmp; if (a && typeof a.compare === 'function') this.c = $.fn(a); else if (a instanceof HashMap) { if (a instanceof TreeMap) this.c = a.c; for (var e of a.ents()) this.put(e.k, e.v); } return this; }
    idx(k) { if (k === null) throw new $.NullPointerException(); var lo = 0, hi = this.ks.length - 1; while (lo <= hi) { var m = (lo + hi) >>> 1, r = this.c(this.ks[m], k); if (r < 0) lo = m + 1; else if (r > 0) hi = m - 1; else return m; } return -(lo + 1); }
    find(k) { var i = this.idx(k); return i >= 0 ? this.es[i] : null; }
    put(k, v) { var i = this.idx(k); if (i >= 0) { var o = this.es[i].v; this.es[i].v = v; return o; } i = -i - 1; var e = new Entry(k, v); this.ks.splice(i, 0, k); this.es.splice(i, 0, e); this.mc++; return null; }
    remove(k) { var i = this.idx(k); if (i < 0) return null; var e = this.es[i]; this.ks.splice(i, 1); this.es.splice(i, 1); this.mc++; return e.v; }
    ents() { return this.es.slice(); } get size_() { return this.es.length; } size() { return this.es.length; } isEmpty() { return this.es.length === 0; }
    clear() { this.ks = []; this.es = []; this.mc++; }
    nav(k, mode) { var i = this.idx(k), n = this.ks.length, j; if (mode === 'floor') j = i >= 0 ? i : -i - 2; else if (mode === 'ceil') j = i >= 0 ? i : -i - 1; else if (mode === 'lower') j = i >= 0 ? i - 1 : -i - 2; else j = i >= 0 ? i + 1 : -i - 1; return j >= 0 && j < n ? this.es[j] : null; }
    floorKey(k) { var e = this.nav(k, 'floor'); return e ? e.k : null; } ceilingKey(k) { var e = this.nav(k, 'ceil'); return e ? e.k : null; } lowerKey(k) { var e = this.nav(k, 'lower'); return e ? e.k : null; } higherKey(k) { var e = this.nav(k, 'higher'); return e ? e.k : null; }
    floorEntry(k) { return this.nav(k, 'floor'); } ceilingEntry(k) { return this.nav(k, 'ceil'); } lowerEntry(k) { return this.nav(k, 'lower'); } higherEntry(k) { return this.nav(k, 'higher'); }
    firstKey() { if (!this.es.length) throw new $.NoSuchElementException(); return this.ks[0]; } lastKey() { if (!this.es.length) throw new $.NoSuchElementException(); return this.ks[this.ks.length - 1]; }
    firstEntry() { return this.es[0] || null; } lastEntry() { return this.es[this.es.length - 1] || null; }
    pollFirstEntry() { var e = this.es[0]; if (!e) return null; this.remove(e.k); return e; } pollLastEntry() { var e = this.es[this.es.length - 1]; if (!e) return null; this.remove(e.k); return e; }
    sub(f) { var m = new TreeMap(); m.c = this.c; this.es.forEach(function (e) { if (f(e.k)) m.put(e.k, e.v); }); return m; }
    headMap(k, inc) { var c = this.c; return this.sub(function (x) { var r = c(x, k); return inc ? r <= 0 : r < 0; }); } tailMap(k, inc) { var c = this.c; return this.sub(function (x) { var r = c(x, k); return inc === false ? r > 0 : r >= 0; }); }
    subMap(a, ai, b, bi) { var c = this.c; if (arguments.length === 2) { b = ai; ai = true; bi = false; } return this.sub(function (x) { var r1 = c(x, a), r2 = c(x, b); return (ai ? r1 >= 0 : r1 > 0) && (bi ? r2 <= 0 : r2 < 0); }); }
    descendingMap() { var m = new LinkedHashMap(); this.es.slice().reverse().forEach(function (e) { m.put(e.k, e.v); }); return m; }
    descendingKeySet() { return this.descendingMap().keySet(); } navigableKeySet() { return this.keySet(); }
    comparator() { return null; }
  }
  TreeMap.$n = 'TreeMap'; TreeMap.$jn = 'java.util.TreeMap'; TreeMap.$i = [$.Map, $.SortedMap, $.NavigableMap]; $.TreeMap = TreeMap;
  // Set
  class HashSet extends Coll {
    constructor() { super(); this.$cx.apply(this, arguments); }
    mk() { return new HashMap(); }
    $cx(a) { this.m = this.mk(); if (typeof a === 'number') { this.m = this.mk(); this.m.$cx(a); } else if (a && typeof a.compare === 'function' && this instanceof TreeSet) this.m.$cx(a); else if (a !== undefined && a !== null && typeof a === 'object') { if (a instanceof TreeSet && this instanceof TreeSet) this.m.c = a.m.c; for (var x of $.iter(a)) this.add(x); } return this; }
    add(x) { if (this.ro) throw new $.UnsupportedOperationException(); if (this.m.find(x)) return false; this.m.put(x, true); return true; }
    remove(x) { if (this.ro) throw new $.UnsupportedOperationException(); if (!this.m.find(x)) return false; this.m.remove(x); return true; }
    contains(x) { return this.m.find(x) !== null; } size() { return this.m.size(); } clear() { if (this.ro) throw new $.UnsupportedOperationException(); this.m.clear(); }
    [Symbol.iterator]() { return new View(this.m, 'k')[Symbol.iterator](); }
    iterator() { var self = this; return javaIter(this[Symbol.iterator](), function (x) { self.remove(x); }); }
    equals(o) { if (o === this) return true; if (!(o instanceof Coll) || o.size() !== this.size()) return false; for (var x of o) if (!this.contains(x)) return false; return true; }
  }
  HashSet.$n = 'HashSet'; HashSet.$jn = 'java.util.HashSet'; HashSet.$i = [$.Set, $.Collection]; $.HashSet = HashSet;
  class LinkedHashSet extends HashSet { mk() { return new LinkedHashMap(); } }
  LinkedHashSet.$n = 'LinkedHashSet'; $.LinkedHashSet = LinkedHashSet;
  class TreeSet extends HashSet {
    mk() { return new TreeMap(); }
    first() { return this.m.firstKey(); } last() { return this.m.lastKey(); }
    floor(k) { return this.m.floorKey(k); } ceiling(k) { return this.m.ceilingKey(k); } lower(k) { return this.m.lowerKey(k); } higher(k) { return this.m.higherKey(k); }
    pollFirst() { var e = this.m.pollFirstEntry(); return e ? e.k : null; } pollLast() { var e = this.m.pollLastEntry(); return e ? e.k : null; }
    wrap(m) { var s = new TreeSet(); s.m = m; return s; }
    headSet(k, i) { return this.wrap(this.m.headMap(k, i)); } tailSet(k, i) { return this.wrap(this.m.tailMap(k, i)); } subSet(a, b, c, d) { return this.wrap(this.m.subMap.apply(this.m, arguments)); }
    descendingSet() { var s = new LinkedHashSet(); this.m.es.slice().reverse().forEach(function (e) { s.add(e.k); }); return s; } descendingIterator() { return javaIter(this.descendingSet()[Symbol.iterator]()); }
    getFirst() { return this.first(); } getLast() { return this.last(); }
  }
  TreeSet.$n = 'TreeSet'; TreeSet.$jn = 'java.util.TreeSet'; TreeSet.$i = [$.Set, $.SortedSet, $.NavigableSet, $.Collection]; $.TreeSet = TreeSet;
  $.EnumMap = TreeMap; // enum so sánh theo ordinal
  // Optional
  class Optional extends JObject {
    constructor(v) { super(); this.v = v === undefined ? null : v; }
    isPresent() { return this.v !== null; } isEmpty() { return this.v === null; }
    get() { if (this.v === null) throw new $.NoSuchElementException('No value present'); return this.v; }
    getAsInt() { return this.get(); } getAsDouble() { return $.ub(this.get()); } getAsLong() { return this.get(); } orElseThrow(f) { if (this.v === null) { if (f) throw f.get(); throw new $.NoSuchElementException('No value present'); } return this.v; }
    orElse(d) { return this.v !== null ? this.v : d; } orElseGet(f) { return this.v !== null ? this.v : f.get(); }
    ifPresent(f) { if (this.v !== null) f.accept(this.v); } ifPresentOrElse(f, g) { if (this.v !== null) f.accept(this.v); else g.run(); }
    map(f) { return this.v === null ? this : new Optional(f.apply(this.v)); } flatMap(f) { return this.v === null ? this : f.apply(this.v); } filter(p) { return this.v !== null && p.test(this.v) ? this : new Optional(null); }
    or(f) { return this.v !== null ? this : f.get(); }
    toString() { var nm = this.kind || 'Optional'; return this.v === null ? nm + '.empty' : nm + '[' + $.str(this.v) + ']'; } equals(o) { return o instanceof Optional && $.eq(this.v, o.v); } hashCode() { return $.hash(this.v); }
  }
  $.Optional = Optional; $.OptionalInt = $.OptionalDouble = $.OptionalLong = Optional;
  Optional.of = function (v) { if (v === null) throw new $.NullPointerException(); return new Optional(v); }; Optional.ofNullable = function (v) { return new Optional(v); }; Optional.empty = function () { return new Optional(null); };
  // ───────── Stream ─────────
  var OPTK = { i: 'OptionalInt', l: 'OptionalLong', d: 'OptionalDouble' };
  function optOf(v, k) { var o = new Optional(v); if (OPTK[k]) o.kind = OPTK[k]; return o; }
  class Stream extends JObject {
    constructor(a, k) { super(); this.a = a; this.k = k || 'o'; }
    mk(a, k) { return new Stream(a, k || this.k); }
    filter(p) { return this.mk(this.a.filter(function (x) { return p.test(x); })); }
    map(f) { var k = this.k; return this.mk(this.a.map(function (x) { var r = f.apply ? f.apply(x) : f.applyAsInt(x); return k === 'd' ? (r instanceof D ? r : new D(r)) : r; })); }
    mapToInt(f) { return this.mk(this.a.map(function (x) { return $.ub(f.applyAsInt(x)); }), 'i'); }
    mapToLong(f) { return this.mk(this.a.map(function (x) { return f.applyAsLong(x); }), 'l'); }
    mapToDouble(f) { return this.mk(this.a.map(function (x) { var r = f.applyAsDouble(x); return r instanceof D ? r : new D(+r); }), 'd'); }
    mapToObj(f) { return this.mk(this.a.map(function (x) { return f.apply(x); }), 'o'); }
    asDoubleStream() { return this.mk(this.a.map(function (x) { return new D(Number(x)); }), 'd'); } asLongStream() { return this.mk(this.a.map(function (x) { return BigInt(x); }), 'l'); }
    boxed() { return this.mk(this.a, 'o'); } parallel() { return this; } sequential() { return this; } unordered() { return this; } onClose() { return this; } close() { }
    forEach(f) { this.a.forEach(function (x) { f.accept(x); }); } forEachOrdered(f) { this.forEach(f); }
    peek(f) { this.a.forEach(function (x) { f.accept(x); }); return this; }
    collect(c) { return c(this.a); } toList() { var l = new ArrayList(this.a); l.ro = 2; return l; }
    toArray() { return this.a.map(function (x) { return $.ub(x); }); }
    count() { return BigInt(this.a.length); }
    sum() { var k = this.k; if (k === 'd') { var s = 0; this.a.forEach(function (x) { s += +x; }); return new D(s); } if (k === 'l') { var t = 0n; this.a.forEach(function (x) { t = BigInt.asIntN(64, t + x); }); return t; } var r = 0; this.a.forEach(function (x) { r = (r + x) | 0; }); return r; }
    average() { var k = this.k === 'o' ? 'd' : this.k; if (!this.a.length) return optOf(null, 'd'); var s = 0; this.a.forEach(function (x) { s += Number(+x); }); return optOf(new D(s / this.a.length), 'd'); }
    max(c) { return this.ext(c, 1); } min(c) { return this.ext(c, -1); }
    ext(c, sg) { if (!this.a.length) return optOf(null, this.k); var f = c ? $.fn(c) : $.cmp, b = this.a[0]; for (var i = 1; i < this.a.length; i++) if (sg * f(this.a[i], b) > 0) b = this.a[i]; return optOf(b, this.k); }
    reduce(id, f) { if (arguments.length === 1) { f = id; if (!this.a.length) return optOf(null, this.k); var r = this.a[0]; for (var i = 1; i < this.a.length; i++) r = f.apply(r, this.a[i]); return optOf(r, this.k); } var acc = id; this.a.forEach(function (x) { acc = f.apply(acc, x); }); return acc; }
    anyMatch(p) { return this.a.some(function (x) { return p.test(x); }); } allMatch(p) { return this.a.every(function (x) { return p.test(x); }); } noneMatch(p) { return !this.anyMatch(p); }
    findFirst() { return optOf(this.a.length ? this.a[0] : null, this.k); } findAny() { return this.findFirst(); }
    distinct() { var s = new LinkedHashSet(); this.a.forEach(function (x) { s.add(x); }); return this.mk(Array.from(s)); }
    sorted(c) { var b = this.a.slice(); stableSort(b, c ? $.fn(c) : $.cmp); return this.mk(b); }
    limit(n) { return this.mk(this.a.slice(0, nm(n))); } skip(n) { return this.mk(this.a.slice(nm(n))); }
    takeWhile(p) { var r = []; for (var x of this.a) { if (!p.test(x)) break; r.push(x); } return this.mk(r); } dropWhile(p) { var i = 0; while (i < this.a.length && p.test(this.a[i])) i++; return this.mk(this.a.slice(i)); }
    flatMap(f) { var r = []; this.a.forEach(function (x) { f.apply(x).a.forEach(function (y) { r.push(y); }); }); return this.mk(r); }
    iterator() { return javaIter(this.a[Symbol.iterator]()); } [Symbol.iterator]() { return this.a[Symbol.iterator](); }
    summaryStatistics() { var a = this.a, k = this.k; return { getMin: function () { return a.length ? a.reduce(function (p, q) { return q < p ? q : p; }) : 2147483647; }, getMax: function () { return a.length ? a.reduce(function (p, q) { return q > p ? q : p; }) : -2147483648; }, getAverage: function () { return new D(a.length ? a.reduce(function (p, q) { return p + Number(+q); }, 0) / a.length : 0); }, getSum: function () { return k === 'd' ? new D(a.reduce(function (p, q) { return p + +q; }, 0)) : a.reduce(function (p, q) { return p + Number(q); }, 0); }, getCount: function () { return BigInt(a.length); } }; }
  }
  $.Stream = Stream; $.IntStream = $.LongStream = $.DoubleStream = Stream;
  Stream.range = function (a, b) { var r = []; for (var i = a; i < b; i++) r.push(i); return new Stream(r, 'i'); };
  Stream.rangeClosed = function (a, b) { return Stream.range(a, b + 1); };
  Stream.of = function () { var a = [].slice.call(arguments); return new Stream(a.length === 1 && Array.isArray(a[0]) ? a[0] : a, 'o'); };
  Stream.empty = function () { return new Stream([], 'o'); };
  Stream.iterate = function (seed, f, g) { var r = [], x = seed; if (g) { while (f.test ? f.test(x) : true) { r.push(x); x = g.apply(x); } return new Stream(r, 'o'); } for (var i = 0; i < 10000; i++) { r.push(x); x = f.apply(x); } return new Stream(r, 'o'); };
  Stream.generate = function (f) { var r = []; for (var i = 0; i < 10000; i++) r.push(f.get()); return new Stream(r, 'o'); };
  Stream.concat = function (a, b) { return new Stream(a.a.concat(b.a), a.k); };
  var Collectors = $.Collectors = {
    toList: function () { return function (a) { return new ArrayList(a); }; }, toUnmodifiableList: function () { return Collectors.toList(); },
    toSet: function () { return function (a) { return new HashSet(a); }; },
    toCollection: function (f) { return function (a) { var c = f.get(); a.forEach(function (x) { c.add(x); }); return c; }; },
    joining: function (d, p, s) { return function (a) { return (p || '') + a.map($.str).join(d === undefined ? '' : d) + (s || ''); }; },
    counting: function () { return function (a) { return BigInt(a.length); }; },
    summingInt: function (f) { return function (a) { var s = 0; a.forEach(function (x) { s = (s + $.ub(f.applyAsInt(x))) | 0; }); return s; }; },
    summingLong: function (f) { return function (a) { var s = 0n; a.forEach(function (x) { s += f.applyAsLong(x); }); return s; }; },
    summingDouble: function (f) { return function (a) { var s = 0; a.forEach(function (x) { s += +f.applyAsDouble(x); }); return new D(s); }; },
    averagingInt: function (f) { return function (a) { var s = 0; a.forEach(function (x) { s += $.ub(f.applyAsInt(x)); }); return new D(a.length ? s / a.length : 0); }; },
    averagingDouble: function (f) { return function (a) { var s = 0; a.forEach(function (x) { s += +f.applyAsDouble(x); }); return new D(a.length ? s / a.length : 0); }; },
    minBy: function (c) { return function (a) { return new Stream(a).min(c); }; }, maxBy: function (c) { return function (a) { return new Stream(a).max(c); }; },
    mapping: function (f, d) { return function (a) { return d(a.map(function (x) { return f.apply(x); })); }; },
    filtering: function (p, d) { return function (a) { return d(a.filter(function (x) { return p.test(x); })); }; },
    reducing: function (id, op) { return function (a) { var r = id; a.forEach(function (x) { r = op.apply(r, x); }); return r; }; },
    collectingAndThen: function (d, f) { return function (a) { return f.apply(d(a)); }; },
    groupingBy: function (f, a2, a3) { var mf = a3 ? a2 : null, d = a3 || a2 || Collectors.toList(); return function (a) { var m = mf ? mf.get() : new HashMap(), g = new LinkedHashMap(); a.forEach(function (x) { var k = f.apply(x), l = g.get(k); if (l === null) { l = []; g.put(k, l); } l.push(x); }); for (var e of g.ents()) m.put(e.k, d(e.v)); return m; }; },
    partitioningBy: function (p, d) { d = d || Collectors.toList(); return function (a) { var m = new LinkedHashMap(); m.put(false, d(a.filter(function (x) { return !p.test(x); }))); m.put(true, d(a.filter(function (x) { return p.test(x); }))); return m; }; },
    toMap: function (kf, vf, mg, sup) { return function (a) { var m = sup ? sup.get() : new HashMap(); a.forEach(function (x) { var k = kf.apply(x), v = vf.apply(x); if (m.containsKey(k)) { if (!mg) throw new $.IllegalStateException('Duplicate key ' + $.str(k) + ' (attempted merging values ' + $.str(m.get(k)) + ' and ' + $.str(v) + ')'); v = mg.apply(m.get(k), v); } m.put(k, v); }); return m; }; }
  };
  // ───────── Collections / Arrays / Objects ─────────
  function ro(l) { l.ro = 1; return l; }
  $.List = Object.assign($.List, { of: function () { var a = [].slice.call(arguments); a.forEach(function (x) { if (x === null) throw new $.NullPointerException(); }); return ro(new ArrayList(a.length === 1 && Array.isArray(a[0]) ? a[0] : a)); }, copyOf: function (c) { return ro(new ArrayList(c)); } });
  $.Set = Object.assign($.Set, { of: function () { var s = new LinkedHashSet(), a = [].slice.call(arguments); a.forEach(function (x) { if (!s.add(x)) throw new $.IllegalArgumentException('duplicate element: ' + $.str(x)); }); s.ro = 1; return s; }, copyOf: function (c) { var s = new LinkedHashSet(c); s.ro = 1; return s; } });
  $.Map = Object.assign($.Map, { of: function () { var m = new LinkedHashMap(), a = [].slice.call(arguments); for (var i = 0; i + 1 < a.length; i += 2) m.put(a[i], a[i + 1]); m.ro = 1; return m; }, entry: function (k, v) { return new Entry(k, v); }, ofEntries: function () { var m = new LinkedHashMap(); [].slice.call(arguments).forEach(function (e) { m.put(e.k, e.v); }); m.ro = 1; return m; }, copyOf: function (o) { var m = new LinkedHashMap(o); m.ro = 1; return m; } });
  $.Collections = {
    sort: function (l, c) { l.sort(c || null); }, reverse: function (l) { l.a.reverse(); l.mc++; }, shuffle: function (l, r) { r = r || new Random(); for (var i = l.a.length; i > 1; i--) { var j = r.nextInt(i), t = l.a[i - 1]; l.a[i - 1] = l.a[j]; l.a[j] = t; } },
    max: function (c, cmp) { var f = cmp ? $.fn(cmp) : $.cmp, b, first = true; for (var x of $.iter(c)) { if (first || f(x, b) > 0) b = x; first = false; } if (first) throw new $.NoSuchElementException(); return b; },
    min: function (c, cmp) { var f = cmp ? $.fn(cmp) : $.cmp, b, first = true; for (var x of $.iter(c)) { if (first || f(x, b) < 0) b = x; first = false; } if (first) throw new $.NoSuchElementException(); return b; },
    swap: function (l, i, j) { var t = l.get(i); l.set(i, l.get(j)); l.set(j, t); }, unmodifiableList: function (l) { var r = new ArrayList(l); r.ro = 1; return r; }, unmodifiableSet: function (s) { var r = new LinkedHashSet(s); r.ro = 1; return r; }, unmodifiableMap: function (m) { var r = new LinkedHashMap(m); r.ro = 1; return r; }, unmodifiableCollection: function (l) { return $.Collections.unmodifiableList(l); },
    synchronizedList: function (l) { return l; }, synchronizedMap: function (m) { return m; },
    emptyList: function () { return ro(new ArrayList()); }, emptyMap: function () { var m = new HashMap(); m.ro = 1; return m; }, emptySet: function () { var s = new HashSet(); s.ro = 1; return s; },
    singletonList: function (x) { return ro(new ArrayList([x])); }, singleton: function (x) { return $.Set.of(x); }, nCopies: function (n, x) { return ro(new ArrayList(new Array(n).fill(x))); },
    frequency: function (c, o) { var n = 0; for (var x of $.iter(c)) if ($.eq(o, x)) n++; return n; }, addAll: function (c) { var a = [].slice.call(arguments, 1); if (a.length === 1 && Array.isArray(a[0])) a = a[0]; a.forEach(function (x) { c.add(x); }); return a.length > 0; },
    reverseOrder: function (c) { var f = c ? $.fn(c) : $.cmp; return new Lam(function (a, b) { return f(b, a); }); }, binarySearch: function (l, k, c) { var f = c ? $.fn(c) : $.cmp, lo = 0, hi = l.size() - 1; while (lo <= hi) { var m = (lo + hi) >>> 1, r = f(l.get(m), k); if (r < 0) lo = m + 1; else if (r > 0) hi = m - 1; else return m; } return -(lo + 1); },
    fill: function (l, x) { for (var i = 0; i < l.a.length; i++) l.a[i] = x; }, disjoint: function (a, b) { for (var x of $.iter(a)) if (b.contains(x)) return false; return true; }, rotate: function (l, d) { var n = l.a.length; if (!n) return; d = ((d % n) + n) % n; l.a.unshift.apply(l.a, l.a.splice(n - d, d)); }
  };
  $.Comparator = Object.assign($.Comparator, {
    naturalOrder: function () { return new Lam($.cmp); }, reverseOrder: function () { return new Lam(function (a, b) { return $.cmp(b, a); }); },
    comparing: function (f, c) { var k = cmpOf(f, c, true); return new Lam(k); }, nullsFirst: function (c) { return new Lam(function (a, b) { return a === null ? (b === null ? 0 : -1) : b === null ? 1 : c.compare(a, b); }); }, nullsLast: function (c) { return new Lam(function (a, b) { return a === null ? (b === null ? 0 : 1) : b === null ? -1 : c.compare(a, b); }); }
  });
  $.Comparator.comparingInt = $.Comparator.comparingDouble = $.Comparator.comparingLong = $.Comparator.comparing;
  $.Function = Object.assign($.Function, { identity: function () { return new Lam(function (x) { return x; }); } });
  function defOf(a) { return null; }
  function arrStr(a, f) { if (a === null) return 'null'; var r = []; for (var i = 0; i < a.length; i++) r.push(f(a[i])); return '[' + r.join(', ') + ']'; }
  function cmpRange(a, from, to, c) { var s = a.slice(from, to); stableSort(s, c); for (var i = 0; i < s.length; i++) a[from + i] = s[i]; }
  $.Arrays = {
    toString: function (a) { return arrStr(a, $.str); }, toStringD: function (a) { return arrStr(a, dstr); }, toStringF: function (a) { return arrStr(a, fstr); }, toStringC: function (a) { return arrStr(a, function (c) { return String.fromCharCode(c); }); },
    deepToString: function (a) { return arrStr(a, function f(x) { return Array.isArray(x) ? arrStr(x, f) : $.str(x); }); },
    sort: function (a, x, y, z) { if (typeof x === 'number') { cmpRange(a, x, y, z ? $.fn(z) : $.cmp); return; } if (x) { stableSort(a, $.fn(x)); return; } var num = a.length && typeof a[0] === 'number'; if (num) { var f = new Float64Array(a); f.sort(); for (var i = 0; i < a.length; i++) a[i] = f[i]; } else stableSort(a, $.cmp); },
    fill: function (a, x, y, z) { if (arguments.length === 2) { for (var i = 0; i < a.length; i++) a[i] = x; } else for (var j = x; j < y; j++) a[j] = z; },
    asList: function () { var a = [].slice.call(arguments); var l = new ArrayList(a.length === 1 && Array.isArray(a[0]) ? a[0] : a); l.ro = 1; return l; },
    copyOf: function (a, n, d) { var r = a.slice(0, n); for (var i = a.length; i < n; i++) r.push(d); if (a.$t) r.$t = a.$t; return r; }, copyOfRange: function (a, f, t, d) { var r = []; for (var i = f; i < t; i++) r.push(i < a.length ? a[i] : d); if (a.$t) r.$t = a.$t; return r; },
    equals: function (a, b) { if (a === b) return true; if (!a || !b || a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (!$.eq(a[i], b[i])) return false; return true; },
    deepEquals: function (a, b) { return JSON.stringify(a) === JSON.stringify(b); },
    hashCode: function (a) { if (a === null) return 0; var h = 1; for (var i = 0; i < a.length; i++) h = (Math.imul(31, h) + $.hash(a[i])) | 0; return h; },
    stream: function (a, kind, f, t) { var x = f === undefined ? a.slice() : a.slice(f, t); return new Stream(x, kind || (x.length && typeof x[0] === 'number' ? 'i' : x.length && typeof x[0] === 'bigint' ? 'l' : 'o')); },
    binarySearch: function (a, k) { var lo = 0, hi = a.length - 1; while (lo <= hi) { var m = (lo + hi) >>> 1, r = $.cmp(a[m], k); if (r < 0) lo = m + 1; else if (r > 0) hi = m - 1; else return m; } return -(lo + 1); },
    setAll: function (a, f) { for (var i = 0; i < a.length; i++) a[i] = f.apply(i); }
  };
  $.Objects = {
    equals: $.eq, hash: function () { var a = [].slice.call(arguments), h = 1; a.forEach(function (x) { h = (Math.imul(31, h) + $.hash(x)) | 0; }); return h; }, hashCode: $.hash,
    toString: function (o, d) { return o === null && d !== undefined ? d : $.str(o); }, isNull: function (o) { return o === null; }, nonNull: function (o) { return o !== null; },
    requireNonNull: function (o, m) { if (o === null || o === undefined) throw new $.NullPointerException(m && m.get ? m.get() : m); return o; }, requireNonNullElse: function (o, d) { return o === null ? d : o; }, compare: function (a, b, c) { return a === b ? 0 : c.compare(a, b); }
  };
  // ───────── Math / số ─────────
  function ovf(msg) { return new $.ArithmeticException(msg); }
  $.Math = {
    PI: Math.PI, E: Math.E, abs: function (x) { return typeof x === 'bigint' ? (x < 0n ? -x : x) : Math.abs(x); },
    max: function (a, b) { return a > b ? a : b !== b ? b : a !== a ? a : b; }, min: function (a, b) { return a < b ? a : b !== b ? b : a !== a ? a : b; },
    pow: function (a, b) { return Math.pow(+a, +b); }, sqrt: function (x) { return Math.sqrt(+x); }, cbrt: function (x) { return Math.cbrt(+x); },
    floor: function (x) { return Math.floor(+x); }, ceil: function (x) { return Math.ceil(+x); }, rint: function (x) { x = +x; var r = Math.round(x); return (Math.abs(x % 1) === 0.5 && r % 2 !== 0) ? r - 1 : r; },
    round: function (x) { x = +x; return d2l(Math.floor(x + 0.5)); }, roundF: function (x) { return d2i(Math.floor(+x + 0.5)); }, random: function () { return Math.random(); },
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2, exp: Math.exp, log: Math.log, log10: Math.log10, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    hypot: function (a, b) { return Math.hypot(+a, +b); }, signum: function (x) { x = +x; return x > 0 ? 1 : x < 0 ? -1 : x; }, toRadians: function (x) { return +x / 180 * Math.PI; }, toDegrees: function (x) { return +x * 180 / Math.PI; },
    floorDiv: function (a, b) { if (typeof a === 'bigint') { if (b === 0n) throw ovf('/ by zero'); var q = a / b; return (a % b !== 0n && ((a < 0n) !== (b < 0n))) ? q - 1n : q; } if (b === 0) throw ovf('/ by zero'); return Math.floor(a / b) | 0; },
    floorMod: function (a, b) { if (typeof a === 'bigint') { if (b === 0n) throw ovf('/ by zero'); return ((a % b) + b) % b; } if (b === 0) throw ovf('/ by zero'); return ((a % b) + b) % b; },
    addExact: function (a, b) { if (typeof a === 'bigint') { var r = a + b; if (r !== BigInt.asIntN(64, r)) throw ovf('long overflow'); return r; } var s = a + b; if (s !== (s | 0)) throw ovf('integer overflow'); return s; },
    subtractExact: function (a, b) { if (typeof a === 'bigint') { var r = a - b; if (r !== BigInt.asIntN(64, r)) throw ovf('long overflow'); return r; } var s = a - b; if (s !== (s | 0)) throw ovf('integer overflow'); return s; },
    multiplyExact: function (a, b) { if (typeof a === 'bigint') { var r = a * b; if (r !== BigInt.asIntN(64, r)) throw ovf('long overflow'); return r; } var s = a * b; if (s !== (s | 0)) throw ovf('integer overflow'); return s; },
    toIntExact: function (a) { if (a !== BigInt.asIntN(32, a)) throw ovf('integer overflow'); return Number(a); }, negateExact: function (a) { return typeof a === 'bigint' ? -a : -a | 0; }, incrementExact: function (a) { return $.Math.addExact(a, typeof a === 'bigint' ? 1n : 1); }
  };
  function nfe(s) { return new $.NumberFormatException(s === null ? 'Cannot parse null string: null' : 'For input string: "' + s + '"'); }
  function parseI(s, r, bits) {
    if (s === null) throw nfe(null); r = r || 10; var t = String(s);
    if (!(r === 10 ? /^[+-]?\d+$/ : /^[+-]?[0-9a-zA-Z]+$/).test(t)) throw nfe(t);
    var neg = t[0] === '-', d = t.replace(/^[+-]/, ''), v = 0n, R = BigInt(r);
    for (var i = 0; i < d.length; i++) { var c = parseInt(d[i], 36); if (isNaN(c) || c >= r) throw nfe(t); v = v * R + BigInt(c); }
    if (neg) v = -v; if (v !== BigInt.asIntN(bits, v)) throw new $.NumberFormatException('For input string: "' + t + '"' + (r !== 10 ? ' under radix ' + r : '')); return v;
  }
  $.Integer = { MAX_VALUE: 2147483647, MIN_VALUE: -2147483648, parseInt: function (s, r) { return Number(parseI(s, r, 32)); }, valueOf: function (x, r) { return typeof x === 'string' ? Number(parseI(x, r, 32)) : $.ub(x); }, toString: function (i, r) { return i.toString(r || 10); },
    toBinaryString: function (i) { return (i >>> 0).toString(2); }, toHexString: function (i) { return (i >>> 0).toString(16); }, toOctalString: function (i) { return (i >>> 0).toString(8); }, compare: function (a, b) { return a < b ? -1 : a > b ? 1 : 0; },
    signum: function (a) { return a > 0 ? 1 : a < 0 ? -1 : 0; }, bitCount: function (i) { i = i | 0; var c = 0; while (i) { c += i & 1; i >>>= 1; } return c; }, sum: function (a, b) { return (a + b) | 0; }, max: Math.max, min: Math.min, hashCode: function (a) { return a; }, parseUnsignedInt: function (s) { return Number(parseI(s, 10, 33)) | 0; }, reverse: function (i) { var r = 0; for (var k = 0; k < 32; k++) { r = (r << 1) | (i & 1); i >>>= 1; } return r; }, highestOneBit: function (i) { return i ? (1 << (31 - Math.clz32(i))) | 0 : 0; }, numberOfTrailingZeros: function (i) { return i === 0 ? 32 : 31 - Math.clz32(i & -i); }, numberOfLeadingZeros: function (i) { return Math.clz32(i); } };
  $.Short = { MAX_VALUE: 32767, MIN_VALUE: -32768, parseShort: function (s) { return Number(parseI(s, 10, 16)); }, valueOf: $.Integer.valueOf, toString: $.Integer.toString, compare: $.Integer.compare }; $.Byte = { MAX_VALUE: 127, MIN_VALUE: -128, parseByte: function (s) { return Number(parseI(s, 10, 8)); }, valueOf: $.Integer.valueOf, toString: $.Integer.toString, compare: $.Integer.compare };
  $.Long = { MAX_VALUE: 9223372036854775807n, MIN_VALUE: -9223372036854775808n, parseLong: function (s, r) { return parseI(s, r, 64); }, valueOf: function (x, r) { return typeof x === 'string' ? parseI(x, r, 64) : BigInt(x); }, toString: function (i, r) { return i.toString(r || 10); },
    compare: function (a, b) { return a < b ? -1 : a > b ? 1 : 0; }, signum: function (a) { return a > 0n ? 1 : a < 0n ? -1 : 0; }, sum: function (a, b) { return BigInt.asIntN(64, a + b); }, max: function (a, b) { return a > b ? a : b; }, min: function (a, b) { return a < b ? a : b; }, hashCode: $.hash, toBinaryString: function (i) { return BigInt.asUintN(64, i).toString(2); }, toHexString: function (i) { return BigInt.asUintN(64, i).toString(16); }, bitCount: function (i) { var c = 0; i = BigInt.asUintN(64, i); while (i) { c += Number(i & 1n); i >>= 1n; } return c; }, numberOfTrailingZeros: function (i) { if (i === 0n) return 64; var c = 0; while (!(i & 1n)) { i >>= 1n; c++; } return c; } };
  function pd(s) { if (s === null) throw new $.NullPointerException(); var t = String(s).trim(); if (t === '') throw new $.NumberFormatException(String(s).length ? 'For input string: "' + s + '"' : 'empty String'); if (/^[+-]?(NaN|Infinity)$/.test(t)) return t === 'NaN' ? NaN : t[0] === '-' ? -Infinity : Infinity; if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?[dDfF]?$/.test(t)) throw nfe(String(s)); return parseFloat(t); }
  $.Double = { MAX_VALUE: Number.MAX_VALUE, MIN_VALUE: 5e-324, POSITIVE_INFINITY: Infinity, NEGATIVE_INFINITY: -Infinity, NaN: NaN, parseDouble: pd, valueOf: function (x) { return new D(typeof x === 'string' ? pd(x) : +x); }, toString: dstr, compare: dcmp, isNaN: function (x) { return x !== x; }, isInfinite: function (x) { return Math.abs(x) === Infinity; }, isFinite: Number.isFinite, sum: function (a, b) { return a + b; }, max: Math.max, min: Math.min, hashCode: function (x) { return new D(x).hashCode(); }, doubleToLongBits: function (x) { var b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, x); return b.getBigInt64(0); } };
  $.Float = { MAX_VALUE: 3.4028234663852886e38, MIN_VALUE: 1.401298464324817e-45, parseFloat: function (s) { return Math.fround(pd(s)); }, valueOf: function (x) { return new D(Math.fround(typeof x === 'string' ? pd(x) : +x), true); }, toString: fstr, compare: dcmp, isNaN: $.Double.isNaN, sum: function (a, b) { return Math.fround(a + b); }, max: Math.max, min: Math.min };
  $.Boolean = { TRUE: true, FALSE: false, parseBoolean: function (s) { return s !== null && String(s).toLowerCase() === 'true'; }, valueOf: function (x) { return typeof x === 'string' ? $.Boolean.parseBoolean(x) : x; }, toString: String, compare: function (a, b) { return a === b ? 0 : a ? 1 : -1; }, logicalAnd: function (a, b) { return a && b; }, logicalOr: function (a, b) { return a || b; }, logicalXor: function (a, b) { return a !== b; } };
  function chs(c) { return String.fromCharCode(cv(c)); }
  $.Character = { MAX_VALUE: 65535, MIN_VALUE: 0, isDigit: function (c) { return /\d/.test(chs(c)); }, isLetter: function (c) { return /\p{L}/u.test(chs(c)); }, isLetterOrDigit: function (c) { return /[\p{L}\d]/u.test(chs(c)); }, isAlphabetic: function (c) { return /\p{L}/u.test(chs(c)); },
    isUpperCase: function (c) { var s = chs(c); return s !== s.toLowerCase() && s === s.toUpperCase(); }, isLowerCase: function (c) { var s = chs(c); return s !== s.toUpperCase() && s === s.toLowerCase(); }, isWhitespace: function (c) { return /\s/.test(chs(c)) && cv(c) !== 160; }, isSpaceChar: function (c) { return /\s/.test(chs(c)); },
    toUpperCase: function (c) { return chs(c).toUpperCase().charCodeAt(0); }, toLowerCase: function (c) { return chs(c).toLowerCase().charCodeAt(0); }, getNumericValue: function (c) { var v = parseInt(chs(c), 36); return isNaN(v) ? -1 : v; }, digit: function (c, r) { var v = parseInt(chs(c), r); return isNaN(v) ? -1 : v; }, forDigit: function (d, r) { return d.toString(r).charCodeAt(0); },
    valueOf: function (c) { return new Chr(cv(c)); }, toString: chs, compare: function (a, b) { return cv(a) - cv(b); }, hashCode: cv, toChars: function (c) { return [cv(c)]; }, isSurrogate: function () { return false; } };
  $.Number = Object.assign($.Number, {});
  // ───────── nhập xuất, hệ thống ─────────
  class Scanner extends JObject {
    constructor(src) { super(); this.buf = ''; this.eof = false; if (typeof src === 'string') { this.buf = src; this.eof = true; } }
    fill() { if (this.eof) return false; var l = io.read ? io.read('') : null; if (l === null || l === undefined) { this.eof = true; return false; } this.buf += l + '\n'; return true; }
    peekTok() { for (; ;) { var m = /^\s*(\S+)/.exec(this.buf); if (m && (m[0].length < this.buf.length || this.eof)) return m; if (!this.fill()) return m; } }
    hasNext() { return !!this.peekTok(); }
    next() { var m = this.peekTok(); if (!m) throw new $.NoSuchElementException(); this.buf = this.buf.slice(m[0].length); return m[1]; }
    tok(re, conv) { var m = this.peekTok(); if (!m) throw new $.NoSuchElementException(); if (!re.test(m[1])) throw new $.InputMismatchException('For input string: "' + m[1] + '"'); this.buf = this.buf.slice(m[0].length); return conv(m[1]); }
    hasTok(re) { var m = this.peekTok(); return !!m && re.test(m[1]); }
    nextInt() { return this.tok(/^[+-]?\d+$/, function (s) { var v = Number(s); if (v !== (v | 0)) throw new $.InputMismatchException('For input string: "' + s + '"'); return v; }); } nextShort() { return this.nextInt(); } nextByte() { return this.nextInt(); }
    nextLong() { return this.tok(/^[+-]?\d+$/, BigInt); } nextDouble() { return this.tok(/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/, parseFloat); } nextFloat() { return this.nextDouble(); }
    nextBoolean() { return this.tok(/^(true|false)$/i, function (s) { return s.toLowerCase() === 'true'; }); }
    hasNextInt() { return this.hasTok(/^[+-]?\d+$/); } hasNextLong() { return this.hasNextInt(); } hasNextDouble() { return this.hasTok(/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/); }
    hasNextLine() { if (this.buf.length) return true; return this.fill(); }
    nextLine() { for (; ;) { var i = this.buf.indexOf('\n'); if (i >= 0) { var l = this.buf.slice(0, i); this.buf = this.buf.slice(i + 1); return l.replace(/\r$/, ''); } if (!this.fill()) { if (this.buf.length) { var r = this.buf; this.buf = ''; return r; } throw new $.NoSuchElementException('No line found'); } } }
    close() { }
  }
  $.Scanner = Scanner; $.in = { $stdin: true };
  $.mkScanner = function (src) { return src && src.$sc ? src.$sc : new Scanner(src && src.$stdin ? undefined : src); };
  var stdinSc = null; function sc() { return stdinSc || (stdinSc = new Scanner()); }
  $.Scanner = function (src) { return src && src.$stdin ? sc() : new Scanner(src); };
  $.InputStreamReader = function (src) { this.$sc = sc(); }; $.BufferedReader = function (r) { this.sc = r && r.$sc || sc(); };
  $.BufferedReader.prototype = { readLine: function () { try { return this.sc.nextLine(); } catch (e) { if (e instanceof $.NoSuchElementException) return null; throw e; } }, read: function () { var s = this.sc; if (!s.buf.length && !s.fill()) return -1; var c = s.buf.charCodeAt(0); s.buf = s.buf.slice(1); return c; }, ready: function () { return this.sc.buf.length > 0; }, close: function () { }, lines: function () { var r = [], l; while ((l = this.readLine()) !== null) r.push(l); return new Stream(r, 'o'); } };
  var outBuf = '';
  function flush() { if (outBuf) { io.write(outBuf); outBuf = ''; } }
  $.flush = flush;
  function mkOut(err) { var w = function (s) { if (err) { flush(); io.write(s, 'err'); } else { outBuf += s; if (outBuf.length > 4096) flush(); } }; return { println: function (s) { w((s === undefined ? '' : s) + '\n'); }, print: function (s) { w(s); }, printf: function (f, a) { w($.fmt(f, a || [])); return this; }, format: function (f, a) { return this.printf(f, a); }, flush: flush, write: function (c) { w(String.fromCharCode(c)); }, close: function () { } }; }
  $.out = mkOut(false); $.err = mkOut(true);
  $.System = { currentTimeMillis: function () { return BigInt(Date.now()); }, nanoTime: function () { return BigInt(Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 1e6)); }, exit: function (n) { throw new Halt('', n); }, lineSeparator: function () { return '\n'; }, getProperty: function () { return null; }, getenv: function () { return null; }, identityHashCode: function (o) { return o === null ? 0 : typeof o === 'object' ? idHash(o) : $.hash(o); }, gc: function () { },
    arraycopy: function (s, sp, d, dp, n) { if (sp < 0 || dp < 0 || n < 0 || sp + n > s.length || dp + n > d.length) throw new $.ArrayIndexOutOfBoundsException('arraycopy: last source index ' + (sp + n) + ' out of bounds for length ' + s.length); var t = s.slice(sp, sp + n); for (var i = 0; i < n; i++) d[dp + i] = t[i]; } };
  class Random extends JObject {
    constructor(seed) { super(); this.hg = false; this.$cx(seed); }
    $cx(seed) { var s = seed === undefined ? BigInt(Date.now()) * 1000003n ^ BigInt(Math.floor(Math.random() * 1e15)) : BigInt(seed); this.s = (s ^ 0x5DEECE66Dn) & ((1n << 48n) - 1n); return this; }
    next(b) { this.s = (this.s * 0x5DEECE66Dn + 0xBn) & ((1n << 48n) - 1n); return Number(BigInt.asIntN(32, this.s >> BigInt(48 - b))); }
    nextInt(a, b) {
      if (a === undefined) return this.next(32);
      if (b !== undefined) { var n = b - a; if (a >= b) throw new $.IllegalArgumentException('bound must be greater than origin'); var r = this.next(32), m = n - 1; if ((n & m) === 0) return (r & m) + a; if (n > 0) { for (var u = r >>> 1; (u + m - (r = u % n)) | 0 < 0 ? (((u + m - (r = u % n)) | 0) < 0) : false; u = this.next(32) >>> 1); return r + a; } while (r < a || r >= b) r = this.next(32); return r; }
      if (a <= 0) throw new $.IllegalArgumentException('bound must be positive');
      var r2 = this.next(31), m2 = a - 1; if ((a & m2) === 0) return Number((BigInt(a) * BigInt(r2)) >> 31n);
      for (var u2 = r2; ((u2 - (r2 = u2 % a) + m2) | 0) < 0; u2 = this.next(31)); return r2;
    }
    nextLong() { return BigInt.asIntN(64, (BigInt(this.next(32)) << 32n) + BigInt(this.next(32))); }
    nextDouble() { return new D((this.next(26) * 134217728 + this.next(27)) / 9007199254740992); } nextFloat() { return new D(this.next(24) / 16777216, true); } nextBoolean() { return this.next(1) !== 0; }
    nextGaussian() { if (this.hg) { this.hg = false; return new D(this.ng); } var v1, v2, s; do { v1 = 2 * (this.next(26) * 134217728 + this.next(27)) / 9007199254740992 - 1; v2 = 2 * (this.next(26) * 134217728 + this.next(27)) / 9007199254740992 - 1; s = v1 * v1 + v2 * v2; } while (s >= 1 || s === 0); var mul = Math.sqrt(-2 * Math.log(s) / s); this.ng = v2 * mul; this.hg = true; return new D(v1 * mul); }
    ints(n, a, b) { var r = []; for (var i = 0; i < n; i++) r.push(this.nextInt(a, b)); return new Stream(r, 'i'); }
  }
  $.Random = Random; $.ThreadLocalRandom = { current: function () { return new Random(); } };
  class Atomic extends JObject {
    constructor(v) { super(); this.v = v === undefined ? (this.big ? 0n : 0) : v; }
    get() { return this.v; } set(v) { this.v = v; } intValue() { return this.v; } longValue() { return this.v; }
    one() { return this.big ? 1n : 1; } add(d) { return this.big ? BigInt.asIntN(64, this.v + d) : (this.v + d) | 0; }
    incrementAndGet() { return this.v = this.add(this.one()); } decrementAndGet() { return this.v = this.add(-this.one()); } getAndIncrement() { var o = this.v; this.v = this.add(this.one()); return o; } getAndDecrement() { var o = this.v; this.v = this.add(-this.one()); return o; }
    addAndGet(d) { return this.v = this.add(d); } getAndAdd(d) { var o = this.v; this.v = this.add(d); return o; } getAndSet(v) { var o = this.v; this.v = v; return o; } compareAndSet(e, v) { if (this.v === e) { this.v = v; return true; } return false; }
    updateAndGet(f) { return this.v = f.apply(this.v); } accumulateAndGet(x, f) { return this.v = f.apply(this.v, x); } toString() { return String(this.v); }
  }
  $.AtomicInteger = Atomic; $.AtomicLong = class AtomicLong extends Atomic { constructor(v) { super(v); } }; $.AtomicLong.prototype.big = true; $.AtomicBoolean = class extends Atomic { constructor(v) { super(v === undefined ? false : v); } };
  class Thread extends JObject {
    constructor(r, n) { super(); this.r = typeof r === 'string' ? null : r || null; this.nm = typeof r === 'string' ? r : n || 'Thread-0'; }
    start() { if (this.r) this.r.run(); else this.run(); } run() { if (this.r) this.r.run(); } join() { } interrupt() { } isAlive() { return false; } setDaemon() { } getName() { return this.nm; } setName(n) { this.nm = n; } getId() { return 1n; } isInterrupted() { return false; } setPriority() { }
  }
  $.Runtime = { getRuntime: function () { return $.Runtime.$i || ($.Runtime.$i = { availableProcessors: function () { return 4; }, totalMemory: function () { return 268435456n; }, maxMemory: function () { return 4294967296n; }, freeMemory: function () { return 201326592n; }, gc: function () { }, toString: function () { return 'java.lang.Runtime@1b6d3586'; } }); } };
  $.Thread = Thread; Thread.sleep = function () { }; Thread.currentThread = function () { return new Thread(null, 'main'); }; Thread.yield = function () { };
  $.TimeUnit = { SECONDS: { sleep: function () { } }, MILLISECONDS: { sleep: function () { } } };
  $.run = function (main) {
    var code = 0;
    try { main(); }
    catch (e0) {
      if (e0 instanceof Halt) { if (e0.message) { flush(); io.write(e0.message + '\n', 'err'); } code = e0.code || 0; }
      else { var e = $.exc(e0); flush(); var s = 'Exception in thread "main" ' + e.toString() + '\n\tat Main.main(Main.java)\n'; for (var c = e.cause; c; c = c.cause) s += 'Caused by: ' + c.toString() + '\n'; io.write(s, 'err'); code = 1; }
    }
    flush(); return code;
  };
  (function () { // hashCode của kiểu bọc (khớp JDK)
    var dv = new DataView(new ArrayBuffer(8));
    function dbits(d) { if (d !== d) return 0x7ff8000000000000n; dv.setFloat64(0, +d); return dv.getBigInt64(0); }
    function lh(b) { return Number(BigInt.asIntN(32, b ^ (b >> 32n))); }
    var dh = function (d) { return lh(dbits($.ub(d))); };
    if ($.Double && !$.Double.hashCode) $.Double.hashCode = dh;
    if ($.Float && !$.Float.hashCode) $.Float.hashCode = function (f) { dv.setFloat32(0, +$.ub(f)); return dv.getInt32(0); };
    if ($.Long && !$.Long.hashCode) $.Long.hashCode = function (l) { return lh(BigInt(l)); };
    if ($.Boolean && !$.Boolean.hashCode) $.Boolean.hashCode = function (b) { return b ? 1231 : 1237; };
    if ($.Character && !$.Character.hashCode) $.Character.hashCode = function (c) { return Number($.ub(c)); };
    if ($.Integer && !$.Integer.hashCode) $.Integer.hashCode = function (i) { return $.ub(i) | 0; };
  })();
  return $;
}
  root.JavaRuntime = { create: createJavaRuntime, source: createJavaRuntime.toString() };
})(typeof window !== 'undefined' ? window : globalThis);
