/* Java runtime cho trình biên dịch Java → JavaScript (chạy trong trình duyệt / iframe sandbox).
 * createJavaRuntime phải tự chứa hoàn toàn vì được serialize bằng toString() vào iframe. */
(function (root) {
  'use strict';
/* Java runtime — phần 1: lõi, ngoại lệ, kiểu bọc, String, định dạng */
function createJavaRuntime(io) {
  'use strict';
  io = io || {};
  var $ = {}, idc = 0, startT = Date.now();
  $.q = 1000000; $.limit = io.timeLimitMs || 60000;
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
  ClassInfo.prototype.isEnum = function () { return !!(this.c && this.c.$V); };
  ClassInfo.prototype.getEnumConstants = function () { return (this.c && this.c.$V) ? this.c.$V.slice() : null; };
  ClassInfo.prototype.getCanonicalName = ClassInfo.prototype.getName;
  ClassInfo.prototype.desiredAssertionStatus = function () { return false; };
  ClassInfo.prototype.isInterface = function () { return false; };
  ClassInfo.prototype.isArray = function () { var n = this.getName(); return n && n.charAt(0) === '['; };
  ClassInfo.prototype.isPrimitive = function () { return /^(boolean|byte|char|short|int|long|float|double|void)$/.test(this.c && this.c.$n); };
  ClassInfo.prototype.newInstance = function () {
    if (typeof this.c !== 'function') throw new $.InstantiationException(this.getName());
    return new this.c();
  };
  ClassInfo.prototype.getDeclaredFields = function () { return []; };
  ClassInfo.prototype.getDeclaredMethods = function () { return []; };
  ClassInfo.prototype.getMethods = function () { return []; };
  ClassInfo.prototype.getFields = function () { return []; };
  ClassInfo.prototype.getConstructors = function () { return []; };

  $.O = JObject;
  class Throwable extends Error {
    constructor() { super(); this.$cx.apply(this, arguments); }
    $cx(m, c) { this.$frames = traceFrames.slice().reverse().map(function (f) { return Object.assign({}, f); }); this.cause = null; if (m instanceof Throwable) { this.cause = m; this.msg = m.toString(); } else { this.msg = m === undefined ? null : m; if (c !== undefined) this.cause = c; } return this; }
    getMessage() { return this.msg === undefined ? null : this.msg; }
    getLocalizedMessage() { return this.getMessage(); }
    getCause() { return this.cause || null; }
    initCause(c) { this.cause = c; return this; }
    toString() { var n = this.constructor.$jn || this.constructor.$n || this.constructor.name, m = this.getLocalizedMessage(); return m == null ? n : n + ': ' + m; }
    printStackTrace() { io.write($.formatTrace(this), 'err'); }
    getStackTrace() { return (this.$frames || []).map(function (f) { return new $.StackTraceElement(f); }); } addSuppressed() { } getSuppressed() { return []; } fillInStackTrace() { return this; }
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
  ['ClassNotFoundException', 'Exception', 'java.lang'], ['NoSuchMethodException', 'Exception', 'java.lang'], ['NoSuchFieldException', 'Exception', 'java.lang'], ['InstantiationException', 'Exception', 'java.lang'], ['ReflectiveOperationException', 'Exception', 'java.lang'],
  ['NoSuchElementException', 'RuntimeException', 'java.util'], ['InputMismatchException', 'NoSuchElementException', 'java.util'],
  ['EmptyStackException', 'RuntimeException', 'java.util'], ['ConcurrentModificationException', 'RuntimeException', 'java.util'],
  ['IllegalFormatException', 'IllegalArgumentException', 'java.util'], ['IllegalFormatConversionException', 'IllegalFormatException', 'java.util'], ['MissingFormatArgumentException', 'IllegalFormatException', 'java.util'],
  ['IOException', 'Exception', 'java.io'], ['FileNotFoundException', 'IOException', 'java.io'], ['UncheckedIOException', 'RuntimeException', 'java.io'],
  ['DateTimeException', 'RuntimeException', 'java.time'], ['DateTimeParseException', 'DateTimeException', 'java.time.format'], ['PatternSyntaxException', 'IllegalArgumentException', 'java.util.regex'],
  ['IllegalMonitorStateException', 'RuntimeException', 'java.lang'], ['IllegalThreadStateException', 'IllegalArgumentException', 'java.lang'],
  ['CompletionException', 'RuntimeException', 'java.util.concurrent'], ['CancellationException', 'IllegalStateException', 'java.util.concurrent'],
  ['TimeoutException', 'Exception', 'java.util.concurrent'], ['ExecutionException', 'Exception', 'java.util.concurrent']].forEach(function (d) {
    var P = $[d[1]] || Throwable, o = {}; o[d[0]] = class extends P { }; var C = o[d[0]];
    C.$n = d[0]; C.$jn = d[2] + '.' + d[0]; $[d[0]] = C;
  });
  var traceFrames = [];
  class StackTraceElement {
    constructor(f) { this.f = Object.assign({}, f); }
    getClassName() { return this.f.cls; }
    getMethodName() { return this.f.method; }
    getFileName() { return this.f.native ? 'Native Method' : (this.f.cls.split('$')[0] + '.java'); }
    getLineNumber() { return this.f.native ? -2 : (this.f.line || -1); }
    isNativeMethod() { return !!this.f.native; }
    toString() {
      if (this.f.native) return this.getClassName() + '.' + this.getMethodName() + '(Native Method)';
      return this.getClassName() + '.' + this.getMethodName() + '(' + this.getFileName() + (this.f.line ? ':' + this.f.line : '') + ')';
    }
  }
  StackTraceElement.$n = 'StackTraceElement'; StackTraceElement.$jn = 'java.lang.StackTraceElement'; $.StackTraceElement = StackTraceElement;
  $.enter = function (cls, method) { traceFrames.push({ cls: cls, method: method, line: 0 }); };
  $.enterNative = function (cls, method) { traceFrames.push({ cls: cls, method: method, line: 0, native: true }); };
  $.line = function (line) { if (traceFrames.length && line) traceFrames[traceFrames.length - 1].line = line; };
  $.leave = function () { traceFrames.pop(); };
  $.trace = function (e) {
    e = $.exc(e);
    if (e instanceof Throwable && !e.$frames) e.$frames = traceFrames.slice().reverse().map(function (f) { return Object.assign({}, f); });
    return e;
  };
  $.formatTrace = function (e) {
    var s = '', seen = new Set(), prefix = '', parent = null;
    while (e && !seen.has(e)) {
      seen.add(e); s += prefix + e.toString() + '\n';
      var frames = e.$frames || [], n = frames.length, common = 0;
      if (parent) while (common < n && common < parent.length) {
        var a = frames[n - 1 - common], b = parent[parent.length - 1 - common];
        if (a.cls !== b.cls || a.method !== b.method || a.line !== b.line) break;
        common++;
      }
      frames.slice(0, n - common).forEach(function (f) { s += '\tat ' + new StackTraceElement(f).toString() + '\n'; });
      if (common) s += '\t... ' + common + ' more\n';
      parent = frames; e = e.cause; prefix = 'Caused by: ';
    }
    return s;
  };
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
    throw new $.ClassCastException('class ' + $.tn(o) + ' cannot be cast to class ' + name + ' (' + $.tn(o) + ' and ' + name + ' are in module java.base of loader \'bootstrap\')');
  };
  $.tn = function (o) { if (typeof o === 'string') return 'java.lang.String'; if (typeof o === 'number') return 'java.lang.Integer'; if (typeof o === 'bigint') return 'java.lang.Long'; if (typeof o === 'boolean') return 'java.lang.Boolean'; if (o instanceof D) return 'java.lang.Double'; if (o instanceof Chr) return 'java.lang.Character'; return (o.constructor && (o.constructor.$jn || o.constructor.$n)) || 'Object'; };
  // ───────── lambda ─────────
  var LAM = ['apply', 'accept', 'test', 'run', 'get', 'call', 'compare', 'applyAsInt', 'applyAsLong', 'applyAsDouble', 'getAsInt', 'getAsDouble', 'getAsLong', 'getAsBoolean', 'compareTo', 'execute'];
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
  // EnumSet: thin wrapper over Set that preserves insertion / ordinal order of enum constants
  $.EnumSet = {
    of: function () {
      var s = new $.HashSet();
      for (var i = 0; i < arguments.length; i++) s.add(arguments[i]);
      return s;
    },
    allOf: function (cls) {
      var s = new $.HashSet();
      var vs = null;
      if (cls) {
        // ClassInfo (from X.class / getClass())
        var c = cls.c || cls.$c || cls;
        if (Array.isArray(c.$V)) vs = c.$V;
        else if (typeof c.$values === 'function') vs = c.$values();
        else if (Array.isArray(c.$values)) vs = c.$values;
        else if (typeof c.values === 'function') vs = c.values();
        else if (Array.isArray(cls.$V)) vs = cls.$V;
        else if (typeof cls.values === 'function') vs = cls.values();
      }
      if (vs) for (var i = 0; i < vs.length; i++) s.add(vs[i]);
      return s;
    },
    noneOf: function (cls) { return new $.HashSet(); },
    copyOf: function (c) {
      var s = new $.HashSet();
      if (c && typeof c.iterator === 'function') { var it = c.iterator(); while (it.hasNext()) s.add(it.next()); }
      else if (Array.isArray(c)) for (var i = 0; i < c.length; i++) s.add(c[i]);
      return s;
    },
    range: function (from, to) {
      var s = new $.HashSet();
      if (!from || !to || from.constructor !== to.constructor) return s;
      var vs = from.constructor.$values || (typeof from.constructor.values === 'function' ? from.constructor.values() : []);
      var a = from.ordinal(), b = to.ordinal();
      if (a > b) { var t = a; a = b; b = t; }
      for (var i = 0; i < vs.length; i++) if (vs[i].ordinal() >= a && vs[i].ordinal() <= b) s.add(vs[i]);
      return s;
    },
    complementOf: function (es) {
      var out = new $.HashSet();
      if (!es) return out;
      var first = null;
      if (typeof es.iterator === 'function') {
        var it = es.iterator();
        if (it.hasNext()) first = it.next();
      }
      if (!first || !first.constructor) return out;
      var all = $.EnumSet.allOf(first.constructor);
      if (typeof all.iterator === 'function') {
        var it2 = all.iterator();
        while (it2.hasNext()) {
          var v = it2.next();
          if (!es.contains(v)) out.add(v);
        }
      }
      return out;
    }
  };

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
    toIntExact: function (a) { if (a !== BigInt.asIntN(32, a)) throw ovf('integer overflow'); return Number(a); },
    negateExact: function (a) { return typeof a === 'bigint' ? -a : -a | 0; },
    incrementExact: function (a) { return $.Math.addExact(a, typeof a === 'bigint' ? 1n : 1); },
    decrementExact: function (a) { return $.Math.subtractExact(a, typeof a === 'bigint' ? 1n : 1); },
    ceilDiv: function (a, b) {
      if (typeof a === 'bigint') {
        if (b === 0n) throw ovf('/ by zero');
        var q = a / b;
        return (a % b !== 0n && ((a > 0n) === (b > 0n))) ? q + 1n : q;
      }
      if (b === 0) throw ovf('/ by zero');
      return Math.ceil(a / b) | 0;
    },
    ceilMod: function (a, b) {
      if (typeof a === 'bigint') {
        if (b === 0n) throw ovf('/ by zero');
        return a - $.Math.ceilDiv(a, b) * b;
      }
      if (b === 0) throw ovf('/ by zero');
      return a - $.Math.ceilDiv(a, b) * b;
    },
    absExact: function (a) {
      if (typeof a === 'bigint') {
        if (a === -9223372036854775808n) throw ovf('long overflow');
        return a < 0n ? -a : a;
      }
      if (a === -2147483648) throw ovf('integer overflow');
      return a < 0 ? -a | 0 : a;
    },
    multiplyHigh: function (x, y) {
      x = BigInt(x); y = BigInt(y);
      // signed 64x64 -> high 64 bits
      var r = x * y;
      return BigInt.asIntN(64, r >> 64n);
    },
    clamp: function (v, lo, hi) {
      if (typeof v === 'bigint' || typeof lo === 'bigint' || typeof hi === 'bigint') {
        v = BigInt(v); lo = BigInt(lo); hi = BigInt(hi);
        if (lo > hi) throw new $.IllegalArgumentException(String(lo) + ' > ' + String(hi));
        return v < lo ? lo : v > hi ? hi : v;
      }
      v = +v; lo = +lo; hi = +hi;
      if (lo > hi) throw new $.IllegalArgumentException(lo + ' > ' + hi);
      return v < lo ? lo : v > hi ? hi : v;
    },
    getExponent: function (d) {
      d = +d;
      if (d !== d || Math.abs(d) === Infinity) return 1024; // Double.MAX_EXPONENT + 1 style for specials approx
      if (d === 0) return -1023;
      return Math.floor(Math.log2(Math.abs(d)));
    },
    ulp: function (x) { return Math.ulp ? Math.ulp(+x) : (function (d) { d = +d; if (d !== d || Math.abs(d) === Infinity) return d; if (d === 0) return Number.MIN_VALUE; var u = Math.pow(2, Math.floor(Math.log2(Math.abs(d))) - 52); return u; })(x); },
    nextUp: function (x) { x = +x; if (x !== x || x === Infinity) return x; if (x === -Infinity) return -Number.MAX_VALUE; var f = new Float64Array(1); f[0] = x; var b = new BigInt64Array(f.buffer); if (x >= 0) b[0]++; else b[0]--; return f[0]; },
    nextDown: function (x) { x = +x; if (x !== x || x === -Infinity) return x; if (x === Infinity) return Number.MAX_VALUE; var f = new Float64Array(1); f[0] = x; var b = new BigInt64Array(f.buffer); if (x > 0) b[0]--; else b[0]++; return f[0]; },
    copySign: function (m, s) { m = +m; s = +s; return (s < 0 || (s === 0 && 1/s < 0)) ? -Math.abs(m) : Math.abs(m); },
    scalb: function (d, scale) { return +d * Math.pow(2, scale | 0); },
    IEEEremainder: function (x, y) { return +x % +y; }, // approximate
    fma: function (a, b, c) { return +a * +b + +c; },
    expm1: Math.expm1, log1p: Math.log1p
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


  // ─── java.math.RoundingMode ───
  $.RoundingMode = {
    UP: { name: function(){return 'UP';}, toString: function(){return 'UP';}, ordinal: function(){return 0;} },
    DOWN: { name: function(){return 'DOWN';}, toString: function(){return 'DOWN';}, ordinal: function(){return 1;} },
    CEILING: { name: function(){return 'CEILING';}, toString: function(){return 'CEILING';}, ordinal: function(){return 2;} },
    FLOOR: { name: function(){return 'FLOOR';}, toString: function(){return 'FLOOR';}, ordinal: function(){return 3;} },
    HALF_UP: { name: function(){return 'HALF_UP';}, toString: function(){return 'HALF_UP';}, ordinal: function(){return 4;} },
    HALF_DOWN: { name: function(){return 'HALF_DOWN';}, toString: function(){return 'HALF_DOWN';}, ordinal: function(){return 5;} },
    HALF_EVEN: { name: function(){return 'HALF_EVEN';}, toString: function(){return 'HALF_EVEN';}, ordinal: function(){return 6;} },
    UNNECESSARY: { name: function(){return 'UNNECESSARY';}, toString: function(){return 'UNNECESSARY';}, ordinal: function(){return 7;} },
    valueOf: function(n) {
      var k = String(n);
      if (this[k]) return this[k];
      throw new $.IllegalArgumentException('No enum constant java.math.RoundingMode.' + k);
    }
  };
  // ─── java.math.BigInteger / BigDecimal (subset) ───
  function BI(v) {
    if (v instanceof BI) return v;
    this.v = typeof v === 'bigint' ? v : BigInt(v == null ? 0 : v);
  }
  BI.prototype = Object.create(JObject.prototype);
  BI.prototype.constructor = BI;
  BI.valueOf = function (x) { return new BI(x); };
  BI.ZERO = new BI(0n); BI.ONE = new BI(1n); BI.TWO = new BI(2n); BI.TEN = new BI(10n);
  BI.prototype.add = function (o) { return new BI(this.v + biV(o)); };
  BI.prototype.subtract = function (o) { return new BI(this.v - biV(o)); };
  BI.prototype.multiply = function (o) { return new BI(this.v * biV(o)); };
  BI.prototype.divide = function (o) { var d = biV(o); if (d === 0n) throw ovf('/ by zero'); return new BI(this.v / d); };
  BI.prototype.remainder = function (o) { var d = biV(o); if (d === 0n) throw ovf('/ by zero'); return new BI(this.v % d); };
  BI.prototype.mod = function (o) { var d = biV(o); if (d <= 0n) throw new $.ArithmeticException('BigInteger: modulus not positive'); var r = this.v % d; return new BI(r < 0n ? r + d : r); };
  BI.prototype.pow = function (e) { e = e | 0; if (e < 0) throw new $.ArithmeticException('Negative exponent'); return new BI(this.v ** BigInt(e)); };
  BI.prototype.gcd = function (o) { var a = this.v < 0n ? -this.v : this.v, b = biV(o); if (b < 0n) b = -b; while (b) { var t = b; b = a % b; a = t; } return new BI(a); };
  BI.prototype.abs = function () { return new BI(this.v < 0n ? -this.v : this.v); };
  BI.prototype.negate = function () { return new BI(-this.v); };
  BI.prototype.signum = function () { return this.v > 0n ? 1 : this.v < 0n ? -1 : 0; };
  BI.prototype.compareTo = function (o) { var a = this.v, b = biV(o); return a < b ? -1 : a > b ? 1 : 0; };
  BI.prototype.equals = function (o) { return o instanceof BI && this.v === o.v; };
  BI.prototype.hashCode = function () { var x = this.v < 0n ? -this.v : this.v; return Number(BigInt.asIntN(32, x ^ (x >> 32n))); };
  BI.prototype.toString = function (r) { return r == null ? this.v.toString() : this.v.toString(r | 0); };
  BI.prototype.intValue = function () { return Number(BigInt.asIntN(32, this.v)); };
  BI.prototype.longValue = function () { return BigInt.asIntN(64, this.v); };
  BI.prototype.doubleValue = function () { return Number(this.v); };
  BI.prototype.floatValue = function () { return Math.fround(Number(this.v)); };
  BI.prototype.bitLength = function () { var x = this.v < 0n ? -this.v : this.v; return x === 0n ? 0 : x.toString(2).length; };
  BI.prototype.testBit = function (n) { n = n | 0; if (n < 0) throw new $.ArithmeticException('Negative bit address'); return ((this.v >> BigInt(n)) & 1n) === 1n; };
  BI.prototype.shiftLeft = function (n) { return new BI(this.v << BigInt(n | 0)); };
  BI.prototype.shiftRight = function (n) { return new BI(this.v >> BigInt(n | 0)); };
  BI.prototype.and = function (o) { return new BI(this.v & biV(o)); };
  BI.prototype.or = function (o) { return new BI(this.v | biV(o)); };
  BI.prototype.xor = function (o) { return new BI(this.v ^ biV(o)); };
  BI.prototype.not = function () { return new BI(~this.v); };
  BI.prototype.min = function (o) { return this.compareTo(o) <= 0 ? this : new BI(biV(o)); };
  BI.prototype.max = function (o) { return this.compareTo(o) >= 0 ? this : new BI(biV(o)); };
  BI.prototype.isProbablePrime = function () { return false; }; // stub
  function biV(o) { if (o instanceof BI) return o.v; if (typeof o === 'bigint') return o; return BigInt(o); }
  $.BigInteger = BI;

  function BD(v, scale) {
    if (v instanceof BD) { this.unscaled = v.unscaled; this._scale = v.scale; return; }
    if (typeof v === 'string' || typeof v === 'number') {
      var s = String(v).trim(), neg = s[0] === '-', body = neg ? s.slice(1) : s;
      var dot = body.indexOf('.'), sc = 0, digits;
      if (dot >= 0) { sc = body.length - dot - 1; digits = body.slice(0, dot) + body.slice(dot + 1); }
      else digits = body;
      digits = digits.replace(/^0+(?=\d)/, '') || '0';
      this.unscaled = BigInt((neg ? '-' : '') + digits);
      this._scale = sc;
    } else if (typeof v === 'bigint') {
      this.unscaled = v; this._scale = scale | 0;
    } else {
      this.unscaled = 0n; this._scale = 0;
    }
  }
  BD.prototype = Object.create(JObject.prototype);
  BD.prototype.constructor = BD;
  BD.valueOf = function (v, scale) { return new BD(typeof v === 'bigint' || typeof v === 'number' ? BigInt(Math.trunc(+v)) : v, scale || 0); };
  BD.ZERO = new BD(0n, 0); BD.ONE = new BD(1n, 0); BD.TEN = new BD(10n, 0);
  function bdAlign(a, b) {
    var sa = a._scale, sb = b._scale, ua = a.unscaled, ub = b.unscaled;
    if (sa < sb) ua = ua * (10n ** BigInt(sb - sa));
    else if (sb < sa) ub = ub * (10n ** BigInt(sa - sb));
    return [ua, ub, Math.max(sa, sb)];
  }
  BD.prototype.add = function (o) { o = o instanceof BD ? o : new BD(o); var x = bdAlign(this, o); return new BD(x[0] + x[1], x[2]); };
  BD.prototype.subtract = function (o) { o = o instanceof BD ? o : new BD(o); var x = bdAlign(this, o); return new BD(x[0] - x[1], x[2]); };
  BD.prototype.multiply = function (o) { o = o instanceof BD ? o : new BD(o); return new BD(this.unscaled * o.unscaled, this._scale + o._scale); };
  function bdModeName(mode) {
    if (mode == null) return 'HALF_UP';
    if (typeof mode === 'string') return mode;
    if (typeof mode === 'number') {
      return ['UP','DOWN','CEILING','FLOOR','HALF_UP','HALF_DOWN','HALF_EVEN','UNNECESSARY'][mode|0] || 'HALF_UP';
    }
    if (mode && typeof mode.name === 'function') return mode.name();
    if (mode && mode.toString) return String(mode.toString());
    return 'HALF_UP';
  }
  function bdRoundQuotient(num, den, modeName) {
    // integer division of num/den with rounding; both BigInt
    if (den < 0n) { num = -num; den = -den; }
    var q = num / den;
    var r = num % den;
    if (r === 0n) return q;
    var neg = num < 0n;
    var ar = r < 0n ? -r : r;
    var twice = ar * 2n;
    var roundUp = false;
    switch (modeName) {
      case 'UP': roundUp = true; break;
      case 'DOWN': roundUp = false; break;
      case 'CEILING': roundUp = !neg; break;
      case 'FLOOR': roundUp = neg; break;
      case 'HALF_UP': roundUp = twice >= den; break;
      case 'HALF_DOWN': roundUp = twice > den; break;
      case 'HALF_EVEN':
        if (twice > den) roundUp = true;
        else if (twice < den) roundUp = false;
        else roundUp = (q % 2n !== 0n); // odd → away to even
        break;
      case 'UNNECESSARY':
        throw new $.ArithmeticException('Rounding necessary');
      default: roundUp = twice >= den; break;
    }
    if (roundUp) q = q + (neg ? -1n : 1n);
    return q;
  }
  BD.prototype.divide = function (o, scale, mode) {
    o = o instanceof BD ? o : new BD(o);
    if (o.unscaled === 0n) throw new $.ArithmeticException('Division by zero');
    var modeName = bdModeName(mode);
    if (scale === undefined) {
      // try exact with a generous precision then strip trailing zeros
      scale = this._scale + 16;
      modeName = mode != null ? modeName : 'UNNECESSARY';
      try {
        var r = this.divide(o, scale, modeName);
        // strip trailing zeros for exact path
        var u = r.unscaled, sc = r._scale;
        while (sc > 0 && u % 10n === 0n) { u /= 10n; sc--; }
        return new BD(u, sc);
      } catch (e) {
        if (mode == null) throw new $.ArithmeticException('Non-terminating decimal expansion; no exact representable decimal result.');
        throw e;
      }
    }
    scale = scale | 0;
    // (this.unscaled / 10^this.scale) / (o.unscaled / 10^o.scale) at target scale
    // = this.unscaled * 10^(scale + o.scale) / (o.unscaled * 10^this.scale)
    var exp = scale + o._scale - this._scale;
    var num, den = o.unscaled;
    if (exp >= 0) { num = this.unscaled * (10n ** BigInt(exp)); }
    else { num = this.unscaled; den = den * (10n ** BigInt(-exp)); }
    var q = bdRoundQuotient(num, den, modeName);
    return new BD(q, scale);
  };
  BD.prototype.setScale = function (newScale, roundingMode) {
    newScale = newScale | 0;
    if (newScale === this._scale) return this;
    if (newScale > this._scale) return new BD(this.unscaled * (10n ** BigInt(newScale - this._scale)), newScale);
    var drop = this._scale - newScale;
    var div = 10n ** BigInt(drop);
    var modeName = bdModeName(roundingMode == null ? 'HALF_UP' : roundingMode);
    var q = bdRoundQuotient(this.unscaled, div, modeName);
    return new BD(q, newScale);
  };
  BD.prototype.round = function (mc) {
    // MathContext-lite: {precision: int, roundingMode: ...} or just precision number
    var prec = 0, mode = 'HALF_UP';
    if (mc != null) {
      if (typeof mc === 'number') prec = mc | 0;
      else { prec = (mc.precision | 0) || 0; mode = bdModeName(mc.roundingMode); }
    }
    if (prec <= 0) return this;
    var digits = (this.unscaled < 0n ? -this.unscaled : this.unscaled).toString().length;
    var drop = digits - prec;
    if (drop <= 0) return this;
    return this.setScale(this._scale - drop, mode);
  };
  BD.prototype.abs = function () { return new BD(this.unscaled < 0n ? -this.unscaled : this.unscaled, this._scale); };
  BD.prototype.negate = function () { return new BD(-this.unscaled, this._scale); };
  BD.prototype.signum = function () { return this.unscaled > 0n ? 1 : this.unscaled < 0n ? -1 : 0; };
  BD.prototype.compareTo = function (o) { o = o instanceof BD ? o : new BD(o); var x = bdAlign(this, o); return x[0] < x[1] ? -1 : x[0] > x[1] ? 1 : 0; };
  BD.prototype.equals = function (o) { return o instanceof BD && this.unscaled === o.unscaled && this._scale === o._scale; };
  BD.prototype.hashCode = function () { return Number(BigInt.asIntN(32, this.unscaled)) * 31 + this._scale; };
  BD.prototype.toString = function () {
    var neg = this.unscaled < 0n, digits = (neg ? -this.unscaled : this.unscaled).toString();
    if (this._scale === 0) return (neg ? '-' : '') + digits;
    if (this._scale > 0) {
      while (digits.length <= this._scale) digits = '0' + digits;
      var ip = digits.slice(0, digits.length - this._scale) || '0';
      var fp = digits.slice(digits.length - this._scale);
      return (neg ? '-' : '') + ip + '.' + fp;
    }
    return (neg ? '-' : '') + digits + 'e' + (-this._scale);
  };
  BD.prototype.doubleValue = function () { return Number(this.unscaled) / Math.pow(10, this._scale); };
  BD.prototype.floatValue = function () { return Math.fround(this.doubleValue()); };
  BD.prototype.intValue = function () { return this.doubleValue() | 0; };
  BD.prototype.longValue = function () { return BigInt(Math.trunc(this.doubleValue())); };
  BD.prototype.scale = function () { return this._scale; }; // careful: method vs field
  BD.prototype.unscaledValue = function () { return new BI(this.unscaled); };
  BD.prototype.precision = function () { var d = (this.unscaled < 0n ? -this.unscaled : this.unscaled).toString(); return d.length; };
  $.BigDecimal = BD;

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
  


  // ─── java.math.MathContext (lite) ───
  $.MathContext = function (precision, roundingMode) {
    this.precision = precision | 0;
    this.roundingMode = roundingMode || $.RoundingMode.HALF_UP;
  };
  $.MathContext.DECIMAL32 = new $.MathContext(7, $.RoundingMode.HALF_EVEN);
  $.MathContext.DECIMAL64 = new $.MathContext(16, $.RoundingMode.HALF_EVEN);
  $.MathContext.DECIMAL128 = new $.MathContext(34, $.RoundingMode.HALF_EVEN);
  $.MathContext.UNLIMITED = new $.MathContext(0, $.RoundingMode.HALF_UP);

  // ─── Minimal serialization (common types) ───
  class ByteArrayOutputStream extends JObject {
    constructor() { super(); this.buf = []; }
    write(b, off, len) {
      if (typeof b === 'number') { this.buf.push(b & 0xff); return; }
      if (b && b.$bt) { // tagged byte array
        off = off || 0; len = len == null ? b.length - off : len;
        for (var i = 0; i < len; i++) this.buf.push(b[off + i] & 0xff);
        return;
      }
      if (Array.isArray(b) || (b && b.length != null)) {
        off = off || 0; len = len == null ? b.length - off : len;
        for (var i = 0; i < len; i++) this.buf.push(b[off + i] & 0xff);
      }
    }
    toByteArray() {
      var a = new Int8Array(this.buf.length);
      for (var i = 0; i < this.buf.length; i++) a[i] = this.buf[i] > 127 ? this.buf[i] - 256 : this.buf[i];
      if (typeof tagB === 'function') tagB(a);
      a.$bt = true; return a;
    }
    size() { return this.buf.length; }
    reset() { this.buf = []; }
    close() { }
    toString() { return String.fromCharCode.apply(null, this.buf); }
  }
  $.ByteArrayOutputStream = ByteArrayOutputStream;

  class ByteArrayInputStream extends JObject {
    constructor(buf) {
      super();
      this.buf = buf || [];
      this.pos = 0;
      this.markPos = 0;
    }
    read() {
      if (this.pos >= this.buf.length) return -1;
      var v = this.buf[this.pos++] & 0xff; return v;
    }
    available() { return Math.max(0, this.buf.length - this.pos); }
    close() { }
    mark() { this.markPos = this.pos; }
    reset() { this.pos = this.markPos; }
  }
  $.ByteArrayInputStream = ByteArrayInputStream;

  function serWriteUTF(out, s) {
    s = s == null ? '' : String(s);
    var bytes = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) { bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f)); }
      else { bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)); }
    }
    out.write((bytes.length >> 8) & 0xff); out.write(bytes.length & 0xff);
    for (var j = 0; j < bytes.length; j++) out.write(bytes[j]);
  }
  function serReadUTF(inp) {
    var len = ((inp.read() & 0xff) << 8) | (inp.read() & 0xff);
    var chars = [];
    var end = inp.pos + len;
    while (inp.pos < end) {
      var b = inp.read() & 0xff;
      if (b < 0x80) chars.push(b);
      else if ((b & 0xe0) === 0xc0) {
        var b2 = inp.read() & 0xff;
        chars.push(((b & 0x1f) << 6) | (b2 & 0x3f));
      } else {
        var b2 = inp.read() & 0xff, b3 = inp.read() & 0xff;
        chars.push(((b & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
      }
    }
    return String.fromCharCode.apply(null, chars);
  }

  class ObjectOutputStream extends JObject {
    constructor(out) {
      super();
      this.out = out || new ByteArrayOutputStream();
    }
    writeObject(o) {
      if (o === null || o === undefined) { this.out.write(0); return; }
      if (typeof o === 'string' || (o && o.$n === 'String')) {
        this.out.write(1); serWriteUTF(this.out, String(o)); return;
      }
      if (typeof o === 'number' || typeof o === 'bigint') {
        this.out.write(2); serWriteUTF(this.out, String(o)); return;
      }
      if (typeof o === 'boolean') { this.out.write(3); this.out.write(o ? 1 : 0); return; }
      if (Array.isArray(o) || (o && o.$bt)) {
        this.out.write(4);
        var n = o.length | 0;
        this.out.write((n >> 24) & 0xff); this.out.write((n >> 16) & 0xff);
        this.out.write((n >> 8) & 0xff); this.out.write(n & 0xff);
        for (var i = 0; i < n; i++) this.out.write(o[i] & 0xff);
        return;
      }
      // generic: type name + toString (best-effort subset)
      this.out.write(5);
      var tn = (o.constructor && (o.constructor.$jn || o.constructor.$n)) || 'Object';
      serWriteUTF(this.out, tn);
      serWriteUTF(this.out, o.toString ? o.toString() : String(o));
    }
    writeInt(v) {
      v = v | 0;
      this.out.write((v >> 24) & 0xff); this.out.write((v >> 16) & 0xff);
      this.out.write((v >> 8) & 0xff); this.out.write(v & 0xff);
    }
    writeUTF(s) { serWriteUTF(this.out, s); }
    write(b) { this.out.write(b); }
    flush() { }
    close() { if (this.out && this.out.close) this.out.close(); }
  }
  $.ObjectOutputStream = ObjectOutputStream;

  class ObjectInputStream extends JObject {
    constructor(inp) {
      super();
      if (inp instanceof ByteArrayInputStream) this.inp = inp;
      else if (inp && inp.buf) this.inp = inp;
      else this.inp = new ByteArrayInputStream(inp || []);
    }
    readObject() {
      var tag = this.inp.read();
      if (tag < 0 || tag === 0) return null;
      if (tag === 1) return serReadUTF(this.inp);
      if (tag === 2) {
        var s = serReadUTF(this.inp);
        if (/^-?\d+$/.test(s)) { try { return BigInt(s); } catch (e) { return Number(s); } }
        return Number(s);
      }
      if (tag === 3) return this.inp.read() !== 0;
      if (tag === 4) {
        var n = ((this.inp.read() & 0xff) << 24) | ((this.inp.read() & 0xff) << 16) | ((this.inp.read() & 0xff) << 8) | (this.inp.read() & 0xff);
        var a = new Int8Array(n);
        for (var i = 0; i < n; i++) a[i] = this.inp.read();
        if (typeof tagB === 'function') tagB(a); a.$bt = true;
        return a;
      }
      if (tag === 5) {
        var tn = serReadUTF(this.inp), val = serReadUTF(this.inp);
        return val;
      }
      return null;
    }
    readInt() {
      return ((this.inp.read() & 0xff) << 24) | ((this.inp.read() & 0xff) << 16) | ((this.inp.read() & 0xff) << 8) | (this.inp.read() & 0xff);
    }
    readUTF() { return serReadUTF(this.inp); }
    read() { return this.inp.read(); }
    close() { if (this.inp && this.inp.close) this.inp.close(); }
  }
  $.ObjectInputStream = ObjectInputStream;

  // ─── Minimal reflection: Method / Field / invoke ───
  class JMethod extends JObject {
    constructor(owner, name, fn, paramTypes, retType, isStatic) {
      super();
      this.owner = owner; this.name = name; this.fn = fn;
      this.paramTypes = paramTypes || []; this.retType = retType;
      this.isStatic = !!isStatic;
    }
    getName() { return this.name; }
    getParameterCount() { return this.paramTypes.length; }
    getParameterTypes() { return this.paramTypes.slice(); }
    getReturnType() { return this.retType; }
    invoke(obj, args) {
      args = args || [];
      if (Array.isArray(args) && args.length === 1 && Array.isArray(args[0])) args = args[0];
      var fn = this.fn;
      if (typeof fn !== 'function') throw new $.NoSuchMethodException(this.name);
      try {
        if (this.isStatic) return fn.apply(this.owner, args);
        if (obj == null) throw new $.NullPointerException();
        return fn.apply(obj, args);
      } catch (e) {
        if (e && e.name === 'NoSuchMethodException') throw e;
        // unwrap
        throw e;
      }
    }
    toString() { return (this.isStatic ? 'static ' : '') + this.name; }
  }
  $.Method = JMethod;

  class JField extends JObject {
    constructor(owner, name, isStatic) {
      super(); this.owner = owner; this.name = name; this.isStatic = !!isStatic;
    }
    getName() { return this.name; }
    get(obj) {
      var t = this.isStatic ? this.owner : obj;
      if (t == null) throw new $.NullPointerException();
      return t[this.name];
    }
    set(obj, val) {
      var t = this.isStatic ? this.owner : obj;
      if (t == null) throw new $.NullPointerException();
      t[this.name] = val;
    }
    toString() { return this.name; }
  }
  $.Field = JField;

  // Enhance ClassInfo reflection hooks if present
  if (typeof ClassInfo !== 'undefined') {
    ClassInfo.prototype.getMethod = function (name) {
      var c = this.c, n = String(name);
      if (typeof c === 'function' && typeof c[n] === 'function')
        return new JMethod(c, n, c[n], [], null, true);
      if (typeof c === 'function' && c.prototype && typeof c.prototype[n] === 'function')
        return new JMethod(c, n, c.prototype[n], [], null, false);
      throw new $.NoSuchMethodException(n);
    };
    ClassInfo.prototype.getDeclaredMethod = ClassInfo.prototype.getMethod;
    ClassInfo.prototype.getField = function (name) {
      var c = this.c, n = String(name);
      if (typeof c === 'function' && n in c) return new JField(c, n, true);
      if (typeof c === 'function' && c.prototype && n in c.prototype) return new JField(c.prototype, n, false);
      throw new $.NoSuchFieldException(n);
    };
    ClassInfo.prototype.getDeclaredField = ClassInfo.prototype.getField;
    ClassInfo.prototype.getMethods = function () {
      var out = [], c = this.c, seen = Object.create(null);
      if (typeof c === 'function') {
        Object.getOwnPropertyNames(c).forEach(function (n) {
          if (typeof c[n] === 'function' && !seen[n]) { seen[n] = 1; out.push(new JMethod(c, n, c[n], [], null, true)); }
        });
        if (c.prototype) Object.getOwnPropertyNames(c.prototype).forEach(function (n) {
          if (n !== 'constructor' && typeof c.prototype[n] === 'function' && !seen[n]) {
            seen[n] = 1; out.push(new JMethod(c, n, c.prototype[n], [], null, false));
          }
        });
      }
      return out;
    };
    ClassInfo.prototype.getDeclaredMethods = ClassInfo.prototype.getMethods;
  }


  // Class.forName → ClassInfo
  $.Class = { forName: function (name) {
    var simple = String(name).replace(/^.*\./, '');
    if ($[simple]) return $.classOf($[simple]);
    throw new $.ClassNotFoundException(name);
  }};
  $.run = function (main) {
    var code = 0;
    try { main(); }
    catch (e0) {
      if (e0 instanceof Halt) { if (e0.message) { flush(); io.write(e0.message + '\n', 'err'); } code = e0.code || 0; }
      else { var e = $.exc(e0); flush(); var s = 'Exception in thread "main" ' + $.formatTrace(e); io.write(s, 'err'); code = 1; }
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
  
  // ─── JVM simulation layer (browser-safe approximations) ───
  // Not a real HotSpot: cooperative threads, accounting GC, annotation retention, serialization stream subset.

  // Memory / GC model (accounting)
  var _memUsed = 0, _memMax = 256 * 1024 * 1024, _gcCount = 0, _allocCount = 0;
  $.gcStats = function () { return { used: _memUsed, max: _memMax, collections: _gcCount, allocations: _allocCount }; };
  $.Runtime.getRuntime = function () {
    return {
      availableProcessors: function () { return 4; },
      totalMemory: function () { return BigInt(_memUsed + 32 * 1024 * 1024); },
      maxMemory: function () { return BigInt(_memMax); },
      freeMemory: function () { return BigInt(32 * 1024 * 1024); },
      gc: function () { _gcCount++; _memUsed = Math.floor(_memUsed * 0.6); },
      toString: function () { return 'java.lang.Runtime@mnha'; }
    };
  };
  $.allocTrack = function (n) {
    _allocCount++; _memUsed += (n | 0) || 64;
    if (_memUsed > _memMax) { $.Runtime.getRuntime().gc(); if (_memUsed > _memMax) throw new $.OutOfMemoryError('Java heap space'); }
  };

  // Cooperative thread scheduler (single JS thread)
  var _tq = [], _tid = 1, _current = null, _parked = Object.create(null);
  class _ThreadX extends JObject {
    constructor(r, name) {
      super();
      this.r = typeof r === 'function' ? { run: r } : r;
      this.nm = typeof r === 'string' ? r : (name || ('Thread-' + _tid++));
      if (typeof r === 'string') this.r = null;
      this.alive = false; this.daemon = false; this.prio = 5; this.id = BigInt(_tid);
      this._interrupted = false; this._joined = [];
    }
  }
  _ThreadX.prototype.start = function () {
    if (this.alive) throw new $.IllegalThreadStateException('Thread already started');
    this.alive = true;
    var self = this;
    _tq.push(function () {
      var prevT = _current; _current = self;
      try { if (self.r && self.r.run) self.r.run(); else if (self.run) self.run(); }
      catch (e) { /* uncaught */ }
      finally {
        self.alive = false; _current = prevT;
        var js = self._joined.splice(0); for (var i = 0; i < js.length; i++) js[i]();
      }
    });
  };
  _ThreadX.prototype.run = function () { if (this.r && this.r.run) this.r.run(); };
  _ThreadX.prototype.join = function () { /* cooperative: drain queue until this finishes */ _drainUntil(this); };
  _ThreadX.prototype.interrupt = function () { this._interrupted = true; };
  _ThreadX.prototype.isInterrupted = function () { return this._interrupted; };
  _ThreadX.prototype.isAlive = function () { return this.alive; };
  _ThreadX.prototype.getName = function () { return this.nm; };
  _ThreadX.prototype.setName = function (n) { this.nm = n; };
  _ThreadX.prototype.setDaemon = function (d) { this.daemon = !!d; };
  _ThreadX.prototype.setPriority = function (p) { this.prio = p | 0; };
  _ThreadX.prototype.getId = function () { return this.id; };
  _ThreadX.prototype.getPriority = function () { return this.prio; };
  function _drainUntil(t) {
    var guard = 10000;
    while (t.alive && guard-- > 0 && _tq.length) {
      var job = _tq.shift(); if (job) job();
    }
  }
  $.drainThreads = function () {
    var guard = 100000;
    while (_tq.length && guard-- > 0) { var job = _tq.shift(); if (job) job(); }
  };
  // Replace Thread class with scheduler-aware version
  $.Thread = _ThreadX;
  _ThreadX.sleep = function (ms) { /* no real sleep in cooperative model */ };
  _ThreadX.yield = function () { /* yield: push current continuation — simplified no-op */ };
  _ThreadX.currentThread = function () { return _current || new _ThreadX(null, 'main'); };
  _ThreadX.$n = 'Thread'; _ThreadX.$jn = 'java.lang.Thread';

  // Monitor / synchronized helpers already sequential; enhance wait/notify with park table
  JObject.prototype.wait = function (ms) {
    // Cooperative: cannot truly wait for another thread without draining
    if (ms !== undefined && ms !== 0 && ms !== 0n) return;
    throw new $.IllegalMonitorStateException('wait() without timeout would hang: JS engine runs threads cooperatively — use wait(ms) or CountDownLatch patterns');
  };
  JObject.prototype.notify = function () { };
  JObject.prototype.notifyAll = function () { };

  // ─── Annotations (runtime retention) ───
  $.RetentionPolicy = { RUNTIME: 'RUNTIME', CLASS: 'CLASS', SOURCE: 'SOURCE' };
  $.ElementType = { TYPE: 'TYPE', FIELD: 'FIELD', METHOD: 'METHOD', PARAMETER: 'PARAMETER', CONSTRUCTOR: 'CONSTRUCTOR', LOCAL_VARIABLE: 'LOCAL_VARIABLE', ANNOTATION_TYPE: 'ANNOTATION_TYPE', PACKAGE: 'PACKAGE' };
  // annotation instances stored on constructors / functions as .$annos = [{type, values}]
  $.defineAnnotation = function (target, typeName, values) {
    if (!target) return;
    target.$annos = target.$annos || [];
    target.$annos.push({ type: typeName, values: values || {} });
  };
  $.getAnnotations = function (target) {
    return (target && target.$annos) ? target.$annos.slice() : [];
  };
  $.getAnnotation = function (target, typeName) {
    var list = $.getAnnotations(target);
    for (var i = 0; i < list.length; i++) if (list[i].type === typeName || list[i].type.endsWith('.' + typeName)) return list[i];
    return null;
  };
  if (typeof ClassInfo !== 'undefined') {
    ClassInfo.prototype.getAnnotations = function () { return $.getAnnotations(this.c); };
    ClassInfo.prototype.getAnnotation = function (t) {
      var n = t && (t.$jn || t.$n || t.name || t); return $.getAnnotation(this.c, String(n));
    };
    ClassInfo.prototype.getDeclaredAnnotations = ClassInfo.prototype.getAnnotations;
    ClassInfo.prototype.isAnnotationPresent = function (t) { return this.getAnnotation(t) != null; };
  }

  // ─── Java SE Object Serialization Stream Protocol (subset) ───
  // Stream header: AC ED 00 05  (STREAM_MAGIC STREAM_VERSION)
  // Supports: null, String (TC_STRING), Integer/Long/Boolean (TC_OBJECT + classdesc lite), arrays of bytes, nested refs lite
  var TC_NULL = 0x70, TC_REFERENCE = 0x71, TC_CLASSDESC = 0x72, TC_OBJECT = 0x73, TC_STRING = 0x74, TC_ARRAY = 0x75, TC_CLASS = 0x76, TC_BLOCKDATA = 0x77, TC_ENDBLOCKDATA = 0x78, TC_RESET = 0x79;
  var STREAM_MAGIC = 0xACED, STREAM_VERSION = 5;

  function SerOut() {
    this.buf = []; this.handles = []; this.nextHandle = 0x7e0000;
    this.writeByte = function (b) { this.buf.push(b & 0xff); };
    this.writeShort = function (v) { this.writeByte(v >> 8); this.writeByte(v); };
    this.writeInt = function (v) { this.writeByte(v >> 24); this.writeByte(v >> 16); this.writeByte(v >> 8); this.writeByte(v); };
    this.writeLong = function (v) {
      var b = BigInt(v);
      for (var i = 7; i >= 0; i--) this.writeByte(Number((b >> BigInt(i * 8)) & 0xffn));
    };
    this.writeUTF = function (s) {
      s = String(s); var bytes = [];
      for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i);
        if (c < 0x80) bytes.push(c);
        else if (c < 0x800) { bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f)); }
        else { bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)); }
      }
      this.writeShort(bytes.length); for (var j = 0; j < bytes.length; j++) this.writeByte(bytes[j]);
    };
    this.toByteArray = function () {
      var a = new Int8Array(this.buf.length);
      for (var i = 0; i < this.buf.length; i++) a[i] = this.buf[i] > 127 ? this.buf[i] - 256 : this.buf[i];
      a.$bt = true; return a;
    };
  }
  function SerIn(bytes) {
    this.buf = []; this.pos = 0; this.handles = Object.create(null);
    if (bytes) for (var i = 0; i < bytes.length; i++) this.buf.push(bytes[i] & 0xff);
    this.readByte = function () { if (this.pos >= this.buf.length) return -1; return this.buf[this.pos++]; };
    this.readShort = function () { return ((this.readByte() & 0xff) << 8) | (this.readByte() & 0xff); };
    this.readInt = function () { return ((this.readByte() & 0xff) << 24) | ((this.readByte() & 0xff) << 16) | ((this.readByte() & 0xff) << 8) | (this.readByte() & 0xff); };
    this.readLong = function () {
      var v = 0n;
      for (var i = 0; i < 8; i++) v = (v << 8n) | BigInt(this.readByte() & 0xff);
      return v;
    };
    this.readUTF = function () {
      var len = this.readShort(), chars = [], end = this.pos + len;
      while (this.pos < end) {
        var b = this.readByte() & 0xff;
        if (b < 0x80) chars.push(b);
        else if ((b & 0xe0) === 0xc0) { var b2 = this.readByte() & 0xff; chars.push(((b & 0x1f) << 6) | (b2 & 0x3f)); }
        else { var b2 = this.readByte() & 0xff, b3 = this.readByte() & 0xff; chars.push(((b & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)); }
      }
      return String.fromCharCode.apply(null, chars);
    };
  }

  // Override ObjectOutputStream with protocol-compatible version
  class JavaObjectOutputStream extends JObject {
    constructor(out) {
      super();
      this._ser = new SerOut();
      this._ser.writeShort(STREAM_MAGIC);
      this._ser.writeShort(STREAM_VERSION);
      this._out = out || null;
    }
    writeObject(o) {
      if (o === null || o === undefined) { this._ser.writeByte(TC_NULL); return; }
      if (typeof o === 'string') {
        this._ser.writeByte(TC_STRING);
        this._ser.writeUTF(o);
        return;
      }
      if (typeof o === 'number' || typeof o === 'bigint') {
        // box as string payload with class name marker block
        this._ser.writeByte(TC_OBJECT);
        this._ser.writeByte(TC_CLASSDESC);
        this._ser.writeUTF(typeof o === 'bigint' ? 'java.lang.Long' : 'java.lang.Integer');
        this._ser.writeLong(0); // serialVersionUID lite
        this._ser.writeByte(0x02); // SC_SERIALIZABLE
        this._ser.writeShort(1); // 1 field
        this._ser.writeByte(typeof o === 'bigint' ? 74 : 73); // J or I
        this._ser.writeUTF('value');
        this._ser.writeByte(TC_ENDBLOCKDATA);
        this._ser.writeByte(TC_NULL); // no superclass
        if (typeof o === 'bigint') this._ser.writeLong(o); else this._ser.writeInt(o | 0);
        return;
      }
      if (typeof o === 'boolean') {
        this._ser.writeByte(TC_OBJECT);
        this._ser.writeByte(TC_CLASSDESC);
        this._ser.writeUTF('java.lang.Boolean');
        this._ser.writeLong(0); this._ser.writeByte(0x02); this._ser.writeShort(1);
        this._ser.writeByte(90); this._ser.writeUTF('value'); // Z
        this._ser.writeByte(TC_ENDBLOCKDATA); this._ser.writeByte(TC_NULL);
        this._ser.writeByte(o ? 1 : 0);
        return;
      }
      if (Array.isArray(o) || (o && o.$bt)) {
        this._ser.writeByte(TC_ARRAY);
        this._ser.writeByte(TC_CLASSDESC);
        this._ser.writeUTF('[B');
        this._ser.writeLong(0); this._ser.writeByte(0x02); this._ser.writeShort(0);
        this._ser.writeByte(TC_ENDBLOCKDATA); this._ser.writeByte(TC_NULL);
        this._ser.writeInt(o.length);
        for (var i = 0; i < o.length; i++) this._ser.writeByte(o[i]);
        return;
      }
      // generic Serializable: store class name + toString
      this._ser.writeByte(TC_OBJECT);
      this._ser.writeByte(TC_CLASSDESC);
      var tn = (o.constructor && (o.constructor.$jn || o.constructor.$n)) || 'java.lang.Object';
      this._ser.writeUTF(tn);
      this._ser.writeLong(1); this._ser.writeByte(0x02); this._ser.writeShort(1);
      this._ser.writeByte(76); this._ser.writeUTF('payload'); // L (object) simplified as string field
      this._ser.writeByte(TC_ENDBLOCKDATA); this._ser.writeByte(TC_NULL);
      this._ser.writeByte(TC_STRING); this._ser.writeUTF(o.toString ? o.toString() : String(o));
    }
    writeInt(v) { this._ser.writeByte(TC_BLOCKDATA); this._ser.writeByte(4); this._ser.writeInt(v | 0); }
    writeUTF(s) { this._ser.writeByte(TC_STRING); this._ser.writeUTF(s); }
    write(b) { if (typeof b === 'number') this._ser.writeByte(b); }
    flush() {
      if (this._out && this._out.write) {
        var a = this._ser.toByteArray();
        this._out.write(a, 0, a.length);
      }
    }
    close() { this.flush(); }
    toByteArray() { return this._ser.toByteArray(); }
  }
  $.ObjectOutputStream = JavaObjectOutputStream;

  class JavaObjectInputStream extends JObject {
    constructor(inp) {
      super();
      var bytes = [];
      if (inp instanceof ByteArrayInputStream) {
        while (true) { var b = inp.read(); if (b < 0) break; bytes.push(b); }
      } else if (inp && inp.buf) {
        bytes = inp.buf.slice(inp.pos || 0);
      } else if (inp && inp.length != null) {
        for (var i = 0; i < inp.length; i++) bytes.push(inp[i] & 0xff);
      }
      this._ser = new SerIn(bytes);
      var magic = this._ser.readShort(), ver = this._ser.readShort();
      if (magic !== STREAM_MAGIC) {
        // allow legacy subset format without header
        this._ser.pos = 0;
        this._legacy = true;
      }
    }
    readObject() {
      if (this._legacy) return this._readLegacy();
      var tc = this._ser.readByte();
      if (tc < 0 || tc === TC_NULL) return null;
      if (tc === TC_STRING) return this._ser.readUTF();
      if (tc === TC_OBJECT) {
        var t2 = this._ser.readByte();
        if (t2 !== TC_CLASSDESC) return null;
        var cn = this._ser.readUTF();
        this._ser.readLong(); // suid
        this._ser.readByte(); // flags
        var nf = this._ser.readShort();
        var fields = [];
        for (var i = 0; i < nf; i++) {
          var typecode = this._ser.readByte(); var fn = this._ser.readUTF();
          fields.push({ t: typecode, n: fn });
        }
        this._ser.readByte(); // TC_ENDBLOCKDATA
        this._ser.readByte(); // super (null)
        if (cn === 'java.lang.Integer') return this._ser.readInt();
        if (cn === 'java.lang.Long') {
          // read long as 8 bytes
          var hi = this._ser.readInt(), lo = this._ser.readInt();
          return (BigInt(hi) << 32n) | BigInt(lo >>> 0);
        }
        if (cn === 'java.lang.Boolean') return this._ser.readByte() !== 0;
        // generic: next is TC_STRING payload
        var ptc = this._ser.readByte();
        if (ptc === TC_STRING) return this._ser.readUTF();
        return null;
      }
      if (tc === TC_ARRAY) {
        this._ser.readByte(); // CLASSDESC
        this._ser.readUTF(); this._ser.readLong(); this._ser.readByte(); this._ser.readShort();
        this._ser.readByte(); this._ser.readByte();
        var n = this._ser.readInt();
        var a = new Int8Array(n);
        for (var j = 0; j < n; j++) a[j] = this._ser.readByte();
        a.$bt = true; return a;
      }
      if (tc === TC_BLOCKDATA) {
        var len = this._ser.readByte();
        if (len === 4) return this._ser.readInt();
        for (var k = 0; k < len; k++) this._ser.readByte();
        return null;
      }
      return null;
    }
    _readLegacy() {
      // fallback to previous tag format
      var tag = this._ser.readByte();
      if (tag < 0 || tag === 0) return null;
      if (tag === 1) return this._ser.readUTF();
      if (tag === 2) { var s = this._ser.readUTF(); return /^-?\d+$/.test(s) ? (s.length > 15 ? BigInt(s) : Number(s)) : Number(s); }
      if (tag === 3) return this._ser.readByte() !== 0;
      return null;
    }
    readInt() {
      var tc = this._ser.buf[this._ser.pos];
      if (tc === TC_BLOCKDATA) { this._ser.readByte(); this._ser.readByte(); return this._ser.readInt(); }
      return this._ser.readInt();
    }
    readUTF() {
      if (this._ser.buf[this._ser.pos] === TC_STRING) this._ser.readByte();
      return this._ser.readUTF();
    }
    read() { return this._ser.readByte(); }
    close() { }
  }
  $.ObjectInputStream = JavaObjectInputStream;

  // ─── Bytecode / classloader facade (for API surface) ───
  $.ClassLoader = {
    getSystemClassLoader: function () {
      return {
        loadClass: function (name) { return $.Class.forName(name); },
        getResource: function () { return null; },
        toString: function () { return 'MNHA-ClassLoader'; }
      };
    }
  };
  // JIT counters (informational)
  $.jitStats = { compilations: 0, deopts: 0 };
  $.noteCompile = function (name) { $.jitStats.compilations++; };

  // IllegalThreadStateException / IllegalMonitorStateException
  // (registered if missing via factory in rt1; define soft if needed)
  if (!$.IllegalThreadStateException) {
    $.IllegalThreadStateException = function (m) { var e = new $.RuntimeException(m); e.name = 'IllegalThreadStateException'; return e; };
  }
  if (!$.IllegalMonitorStateException) {
    $.IllegalMonitorStateException = function (m) { var e = new $.RuntimeException(m); e.name = 'IllegalMonitorStateException'; return e; };
  }
  // ─── Advanced JVM simulation: generational GC, JIT tiers, worker threads ───

  // Generational heap model (accounting)
  var _heap = {
    eden: { used: 0, size: 8 * 1024 * 1024 },
    survivor0: { used: 0, size: 1 * 1024 * 1024 },
    survivor1: { used: 0, size: 1 * 1024 * 1024 },
    old: { used: 0, size: 64 * 1024 * 1024 },
    metaspace: { used: 1024 * 1024, size: 16 * 1024 * 1024 },
    youngCollections: 0,
    fullCollections: 0,
    promoted: 0,
    allocated: 0
  };
  function _youngGC() {
    _heap.youngCollections++;
    // promote 30% of eden to old, clear eden/survivors
    var promote = Math.floor(_heap.eden.used * 0.3);
    _heap.old.used = Math.min(_heap.old.size, _heap.old.used + promote);
    _heap.promoted += promote;
    _heap.eden.used = 0;
    _heap.survivor0.used = 0;
    _heap.survivor1.used = 0;
    _memUsed = _heap.eden.used + _heap.survivor0.used + _heap.survivor1.used + _heap.old.used;
    _gcCount++;
  }
  function _fullGC() {
    _heap.fullCollections++;
    _heap.old.used = Math.floor(_heap.old.used * 0.5);
    _heap.eden.used = 0;
    _heap.survivor0.used = 0;
    _heap.survivor1.used = 0;
    _memUsed = _heap.old.used;
    _gcCount++;
  }
  $.heapStats = function () {
    return {
      eden: { used: _heap.eden.used, size: _heap.eden.size },
      survivor: { used: _heap.survivor0.used + _heap.survivor1.used, size: _heap.survivor0.size + _heap.survivor1.size },
      old: { used: _heap.old.used, size: _heap.old.size },
      metaspace: { used: _heap.metaspace.used, size: _heap.metaspace.size },
      youngGCs: _heap.youngCollections,
      fullGCs: _heap.fullCollections,
      promoted: _heap.promoted,
      allocated: _heap.allocated
    };
  };
  // Override allocTrack with generational behavior
  $.allocTrack = function (n) {
    n = (n | 0) || 64;
    _allocCount++;
    _heap.allocated += n;
    _heap.eden.used += n;
    _memUsed = _heap.eden.used + _heap.survivor0.used + _heap.survivor1.used + _heap.old.used;
    if (_heap.eden.used > _heap.eden.size) {
      _youngGC();
      if (_heap.old.used > _heap.old.size * 0.9) _fullGC();
    }
    if (_memUsed > _memMax) {
      _fullGC();
      if (_memUsed > _memMax) throw new $.OutOfMemoryError('Java heap space');
    }
  };
  // Override Runtime.gc to do full GC
  $.Runtime.getRuntime = function () {
    return {
      availableProcessors: function () { return (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4; },
      totalMemory: function () { return BigInt(_memUsed + 32 * 1024 * 1024); },
      maxMemory: function () { return BigInt(_memMax); },
      freeMemory: function () { return BigInt(32 * 1024 * 1024); },
      gc: function () { _fullGC(); },
      toString: function () { return 'java.lang.Runtime@mnha-gen'; }
    };
  };

  // JIT tiered compilation simulation
  var _jit = {
    invocations: Object.create(null),
    compiled: Object.create(null),
    tier: Object.create(null), // 0=interp, 1=C1, 2=C2, 3=C2-OSR
    compilations: 0,
    deopts: 0,
    inlines: 0,
    thresholdC1: 10,
    thresholdC2: 100
  };
  $.jitStats = function () {
    return {
      compilations: _jit.compilations,
      deopts: _jit.deopts,
      inlines: _jit.inlines,
      methods: Object.keys(_jit.compiled).length,
      tiers: { C1: Object.keys(_jit.tier).filter(function (k) { return _jit.tier[k] === 1; }).length,
               C2: Object.keys(_jit.tier).filter(function (k) { return _jit.tier[k] >= 2; }).length }
    };
  };
  $.noteInvoke = function (name) {
    name = String(name || 'unknown');
    _jit.invocations[name] = (_jit.invocations[name] || 0) + 1;
    var n = _jit.invocations[name];
    if (n >= _jit.thresholdC2 && (_jit.tier[name] || 0) < 2) {
      _jit.tier[name] = 2; _jit.compiled[name] = true; _jit.compilations++;
    } else if (n >= _jit.thresholdC1 && (_jit.tier[name] || 0) < 1) {
      _jit.tier[name] = 1; _jit.compiled[name] = true; _jit.compilations++;
    }
  };
  $.noteCompile = function (name) { $.noteInvoke(name); };
  $.noteDeopt = function (name) {
    name = String(name || 'unknown');
    _jit.deopts++;
    _jit.tier[name] = 0;
    delete _jit.compiled[name];
  };
  $.noteInline = function () { _jit.inlines++; };
  // Bytecode-ish counters
  $.bytecodeStats = { ops: 0, loads: 0, stores: 0, invokes: 0, branches: 0 };
  $.noteBytecode = function (op) {
    $.bytecodeStats.ops++;
    if (op === 'load') $.bytecodeStats.loads++;
    else if (op === 'store') $.bytecodeStats.stores++;
    else if (op === 'invoke') { $.bytecodeStats.invokes++; $.noteInvoke('bc'); }
    else if (op === 'branch') $.bytecodeStats.branches++;
  };

  // Multi-thread via Web Workers when available (true parallelism for pure compute)
  var _workers = [];
  var _workerSupported = (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined');
  $.parallelMap = function (arr, fnSource, cb) {
    // fnSource: string body of function (item, index) => result
    if (!_workerSupported || !arr || arr.length < 4) {
      var out = [];
      for (var i = 0; i < (arr ? arr.length : 0); i++) out.push((new Function('item', 'index', fnSource))(arr[i], i));
      if (cb) cb(out); return out;
    }
    var n = Math.min(4, arr.length);
    var size = Math.ceil(arr.length / n);
    var results = new Array(arr.length), done = 0;
    function finish() { if (cb) cb(results); }
    for (var w = 0; w < n; w++) {
      (function (wi) {
        var start = wi * size, end = Math.min(arr.length, start + size);
        var slice = arr.slice(start, end);
        var src = 'self.onmessage=function(e){var a=e.data.a,s=e.data.s,fn=new Function("item","index",e.data.fn);var r=[];for(var i=0;i<a.length;i++)r.push(fn(a[i],s+i));self.postMessage(r);};';
        var blob = new Blob([src], { type: 'application/javascript' });
        var url = URL.createObjectURL(blob);
        var worker = new Worker(url);
        worker.onmessage = function (e) {
          var r = e.data;
          for (var j = 0; j < r.length; j++) results[start + j] = r[j];
          worker.terminate(); URL.revokeObjectURL(url);
          done++; if (done === n) finish();
        };
        worker.postMessage({ a: slice, s: start, fn: fnSource });
      })(w);
    }
    return results;
  };
  $.threadModel = function () {
    return {
      cooperative: true,
      webWorkers: _workerSupported,
      processors: (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4
    };
  };

  // System properties commonly queried for JVM fingerprint
  if (!$.System) $.System = {};
  var _props = {
    'java.version': '21-mnha',
    'java.vm.name': 'MNHA Simulated JVM',
    'java.vm.version': '21.0-mnha',
    'java.vm.info': 'tiered simulated, generational heap accounting',
    'java.specification.version': '21',
    'os.name': (typeof navigator !== 'undefined' && /Win/.test(navigator.userAgent) ? 'Windows' : 'Linux'),
    'os.arch': 'x86_64',
    'file.separator': '/',
    'path.separator': ':',
    'line.separator': '\n',
    'user.dir': '/',
    'java.io.tmpdir': '/tmp'
  };
  $.System.getProperty = function (k, def) { return _props[k] != null ? _props[k] : (def != null ? def : null); };
  $.System.setProperty = function (k, v) { _props[k] = String(v); return _props[k]; };
  $.System.getenv = function (k) { return null; };
  $.System.currentTimeMillis = function () { return Date.now(); };
  $.System.nanoTime = function () { return BigInt(Math.floor((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 1e6)); };
  $.System.arraycopy = function (src, so, dst, d0, len) {
    so = so | 0; d0 = d0 | 0; len = len | 0;
    if (src === dst && so < d0) {
      for (var i = len - 1; i >= 0; i--) dst[d0 + i] = src[so + i];
    } else {
      for (var j = 0; j < len; j++) dst[d0 + j] = src[so + j];
    }
  };
  $.System.identityHashCode = function (o) { return o == null ? 0 : (o.$id || (o.$id = (++idc))); };

  // ManagementFactory-ish memory MX bean
  $.ManagementFactory = {
    getMemoryMXBean: function () {
      return {
        getHeapMemoryUsage: function () {
          return { getUsed: function () { return BigInt(_memUsed); }, getMax: function () { return BigInt(_memMax); }, getCommitted: function () { return BigInt(_memUsed + 16 * 1024 * 1024); } };
        },
        getNonHeapMemoryUsage: function () {
          return { getUsed: function () { return BigInt(_heap.metaspace.used); }, getMax: function () { return BigInt(_heap.metaspace.size); } };
        }
      };
    },
    getRuntimeMXBean: function () {
      return {
        getVmName: function () { return 'MNHA Simulated JVM'; },
        getVmVersion: function () { return '21.0-mnha'; },
        getName: function () { return '1@mnha'; },
        getInputArguments: function () { return []; },
        getUptime: function () { return BigInt(Date.now() - startT); }
      };
    },
    getGarbageCollectorMXBeans: function () {
      return [
        { getName: function () { return 'MNHA Young Gen'; }, getCollectionCount: function () { return BigInt(_heap.youngCollections); }, getCollectionTime: function () { return 0n; } },
        { getName: function () { return 'MNHA Old Gen'; }, getCollectionCount: function () { return BigInt(_heap.fullCollections); }, getCollectionTime: function () { return 0n; } }
      ];
    }
  };
  // ─── Classfile subset + mini bytecode interpreter + constant pool ───
  // Mô phỏng cấu trúc JVM class file (không load .class binary thật từ disk).

  var OPC = {
    nop: 0x00, iconst_0: 0x03, iconst_1: 0x04, bipush: 0x10, sipush: 0x11,
    ldc: 0x12, iload: 0x15, istore: 0x36, iadd: 0x60, isub: 0x64, imul: 0x68, idiv: 0x6c,
    ifeq: 0x99, ifne: 0x9a, goto: 0xa7, ireturn: 0xac, return: 0xb1,
    getstatic: 0xb2, putstatic: 0xb3, invokevirtual: 0xb6, invokestatic: 0xb8,
    new: 0xbb, athrow: 0xbf
  };

  function ClassFile(name) {
    this.magic = 0xCAFEBABE;
    this.major = 65; // Java 21
    this.minor = 0;
    this.name = name || 'Main';
    this.cp = []; // constant pool (1-based mentally)
    this.methods = Object.create(null);
    this.fields = Object.create(null);
    this.attributes = [];
    this.$n = name; this.$jn = name;
  }
  ClassFile.prototype.addUtf8 = function (s) {
    this.cp.push({ tag: 1, value: String(s) }); return this.cp.length;
  };
  ClassFile.prototype.addMethod = function (name, code) {
    // code: array of {op, a, b} or numbers
    this.methods[name] = { name: name, code: code || [], maxStack: 16, maxLocals: 16 };
  };
  ClassFile.prototype.getMethod = function (name) { return this.methods[name] || null; };

  function Interpreter(cf, runtime) {
    this.cf = cf; this.$ = runtime || $;
  }
  Interpreter.prototype.execute = function (methodName, args) {
    var m = this.cf.getMethod(methodName);
    if (!m) throw new $.NoSuchMethodException(methodName);
    var code = m.code, pc = 0, stack = [], locals = (args || []).slice();
    while (locals.length < (m.maxLocals || 16)) locals.push(0);
    var guard = 100000;
    while (pc < code.length && guard-- > 0) {
      var ins = code[pc];
      var op = typeof ins === 'number' ? ins : ins.op;
      var a = typeof ins === 'object' ? ins.a : undefined;
      var b = typeof ins === 'object' ? ins.b : undefined;
      $.noteBytecode('op');
      switch (op) {
        case OPC.nop: pc++; break;
        case OPC.iconst_0: stack.push(0); pc++; break;
        case OPC.iconst_1: stack.push(1); pc++; break;
        case OPC.bipush: case OPC.sipush: stack.push(a | 0); pc++; break;
        case OPC.ldc: stack.push(a); pc++; break;
        case OPC.iload: stack.push(locals[a | 0] | 0); $.noteBytecode('load'); pc++; break;
        case OPC.istore: locals[a | 0] = stack.pop() | 0; $.noteBytecode('store'); pc++; break;
        case OPC.iadd: { var y = stack.pop() | 0, x = stack.pop() | 0; stack.push((x + y) | 0); pc++; break; }
        case OPC.isub: { var y = stack.pop() | 0, x = stack.pop() | 0; stack.push((x - y) | 0); pc++; break; }
        case OPC.imul: { var y = stack.pop() | 0, x = stack.pop() | 0; stack.push(Math.imul(x, y)); pc++; break; }
        case OPC.idiv: { var y = stack.pop() | 0, x = stack.pop() | 0; if (y === 0) throw new $.ArithmeticException('/ by zero'); stack.push((x / y) | 0); pc++; break; }
        case OPC.ifeq: { var v = stack.pop() | 0; pc = (v === 0) ? (a | 0) : pc + 1; $.noteBytecode('branch'); break; }
        case OPC.ifne: { var v = stack.pop() | 0; pc = (v !== 0) ? (a | 0) : pc + 1; $.noteBytecode('branch'); break; }
        case OPC.goto: pc = a | 0; $.noteBytecode('branch'); break;
        case OPC.ireturn: $.noteInvoke(methodName); return stack.pop() | 0;
        case OPC.return: $.noteInvoke(methodName); return undefined;
        case OPC.invokestatic:
        case OPC.invokevirtual: {
          $.noteBytecode('invoke');
          $.noteInvoke(String(a || 'invoke'));
          // no-op call target in mini interpreter unless a is function
          if (typeof a === 'function') { var n = b | 0; var args2 = []; for (var i = 0; i < n; i++) args2.unshift(stack.pop()); stack.push(a.apply(null, args2)); }
          pc++; break;
        }
        default: pc++; break;
      }
    }
    return stack.length ? stack[stack.length - 1] : undefined;
  };

  $.ClassFile = ClassFile;
  $.Bytecode = { OPC: OPC, Interpreter: Interpreter };
  $.defineClass = function (name, methods) {
    var cf = new ClassFile(name);
    if (methods) Object.keys(methods).forEach(function (k) { cf.addMethod(k, methods[k]); });
    $.allocTrack(1024);
    $.noteCompile(name);
    return cf;
  };
  $.runBytecode = function (cf, method, args) {
    return new Interpreter(cf, $).execute(method, args);
  };

  // Class loading path: source → (existing transpile) OR bytecode mini-exec
  $.ClassLoader.loadBytecode = function (cf) {
    return {
      newInstance: function () { return { $cf: cf }; },
      getName: function () { return cf.name; },
      invoke: function (method, args) { return $.runBytecode(cf, method, args); }
    };
  };
  // ─── Vòng 7: java.util.regex (Pattern/Matcher) + java.time (LocalDate/LocalTime/LocalDateTime/Duration/ChronoUnit/DayOfWeek/DateTimeFormatter) ───
  // Mô phỏng bằng RegExp/Date của JS. long trả về dạng BigInt như phần còn lại của runtime.
  function jre(rx, fl) {
    var s = String(rx), f = 'g', m;
    while ((m = /^\(\?([imsx]+)\)/.exec(s))) { s = s.slice(m[0].length); if (m[1].indexOf('i') >= 0 && f.indexOf('i') < 0) f += 'i'; if (m[1].indexOf('m') >= 0 && f.indexOf('m') < 0) f += 'm'; if (m[1].indexOf('s') >= 0 && f.indexOf('s') < 0) f += 's'; }
    if (fl & 2 && f.indexOf('i') < 0) f += 'i'; if (fl & 8 && f.indexOf('m') < 0) f += 'm'; if (fl & 32 && f.indexOf('s') < 0) f += 's';
    s = s.replace(/\\p\{Alpha\}/g, '[A-Za-z]').replace(/\\p\{Punct\}/g, '[!-\\/:-@\\[-`{-~]').replace(/\\p\{Upper\}/g, '[A-Z]').replace(/\\p\{Lower\}/g, '[a-z]').replace(/\\p\{Digit\}/g, '[0-9]').replace(/\\p\{Alnum\}/g, '[A-Za-z0-9]').replace(/\\h/g, '[ \\t]').replace(/\\Z|\\z/g, '$').replace(/\\A/g, '^').replace(/([*+?}])\+/g, '$1');
    try { return new RegExp(s, f); } catch (e) { throw new $.PatternSyntaxException(String(e.message).replace(/^Invalid regular expression: /, '') + ' near index 0\n' + rx); }
  }
  function jrep(rep, m) { // thay thế kiểu Java: $1, ${name}, \x
    var out = '', r = String(rep);
    for (var i = 0; i < r.length; i++) {
      var c = r[i];
      if (c === '\\') { i++; if (i >= r.length) throw new $.IllegalArgumentException('character to be escaped is missing'); out += r[i]; }
      else if (c === '$') {
        i++; if (i >= r.length) throw new $.IllegalArgumentException('Illegal group reference: group index is missing');
        if (r[i] === '{') { var e = r.indexOf('}', i); var nm = r.slice(i + 1, e); if (!m.groups || !(nm in m.groups)) throw new $.IllegalArgumentException('No group with name {' + nm + '}'); out += m.groups[nm] == null ? '' : m.groups[nm]; i = e; }
        else if (/\d/.test(r[i])) { var n = +r[i]; if (n >= m.length) throw new $.IndexOutOfBoundsException('No group ' + n); while (i + 1 < r.length && /\d/.test(r[i + 1]) && n * 10 + +r[i + 1] < m.length) { n = n * 10 + +r[++i]; } out += m[n] == null ? '' : m[n]; }
        else throw new $.IllegalArgumentException('Illegal group reference');
      } else out += c;
    }
    return out;
  }
  class Pattern extends JObject {
    constructor(p, f) { super(); this.p = p; this.f = f || 0; this.re = jre(p, this.f); }
    pattern() { return this.p; } toString() { return this.p; } flags() { return this.f; }
    matcher(s) { return new Matcher(this, String(s)); }
    split(s, lim) { return $.Str.split(String(s), this.p, lim); }
    asPredicate() { var t = this; return new Lam(function (x) { return t.matcher(x).find(); }); }
    asMatchPredicate() { var t = this; return new Lam(function (x) { return t.matcher(x).matches(); }); }
    splitAsStream(s) { return $.Arrays.stream(this.split(s)); }
  }
  Pattern.$n = 'Pattern'; Pattern.$jn = 'java.util.regex.Pattern';
  Pattern.CASE_INSENSITIVE = 2; Pattern.MULTILINE = 8; Pattern.DOTALL = 32; Pattern.UNICODE_CASE = 64; Pattern.COMMENTS = 4; Pattern.LITERAL = 16;
  Pattern.compile = function (p, f) { if ((f || 0) & 16) p = Pattern.quote(p); return new Pattern(p, f); };
  Pattern.matches = function (p, s) { return Pattern.compile(p).matcher(s).matches(); };
  Pattern.quote = function (s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  class Matcher extends JObject {
    constructor(p, s) { super(); this.pt = p; this.s = s; this.pos = 0; this.m = null; this.app = 0; }
    need() { if (!this.m) throw new $.IllegalStateException('No match found'); return this.m; }
    find(from) {
      if (from !== undefined) { if (from < 0 || from > this.s.length) throw new $.IndexOutOfBoundsException('Illegal start index'); this.pos = from; }
      if (this.pos > this.s.length) { this.m = null; return false; }
      var re = this.pt.re; re.lastIndex = this.pos; var m = re.exec(this.s);
      if (!m) { this.m = null; this.pos = this.s.length + 1; return false; }
      this.m = m; this.pos = m.index + m[0].length + (m[0].length === 0 ? 1 : 0); return true;
    }
    full(sticky) {
      var re = new RegExp('^(?:' + this.pt.re.source + ')' + (sticky ? '' : '$'), this.pt.re.flags.replace('g', '')), m = re.exec(this.s);
      if (m) m.index = 0; this.m = m; return !!m;
    }
    matches() { return this.full(false); } lookingAt() { return this.full(true); }
    group(g) {
      var m = this.need();
      if (g === undefined) g = 0;
      if (typeof g === 'string') { if (!m.groups || !(g in m.groups)) throw new $.IllegalArgumentException('No group with name <' + g + '>'); return m.groups[g] == null ? null : m.groups[g]; }
      if (g < 0 || g >= m.length) throw new $.IndexOutOfBoundsException('No group ' + g);
      return m[g] == null ? null : m[g];
    }
    groupCount() { return new RegExp(this.pt.re.source + '|', this.pt.re.flags.replace('g', '')).exec('').length - 1; }
    start(g) { var m = this.need(); if (!g) return m.index; var t = m[g]; if (t == null) return -1; return this.s.indexOf(t, m.index); }
    end(g) { var m = this.need(); if (!g) return m.index + m[0].length; var t = m[g]; if (t == null) return -1; return this.s.indexOf(t, m.index) + t.length; }
    reset(s) { if (s !== undefined) this.s = String(s); this.pos = 0; this.m = null; this.app = 0; return this; }
    hitEnd() { return this.pos >= this.s.length; }
    pattern() { return this.pt; }
    replaceAll(r) {
      var t = this, re = this.pt.re;
      return this.s.replace(new RegExp(re.source, re.flags), function () { var a = Array.prototype.slice.call(arguments), gi = typeof a[a.length - 1] === 'object' ? a.length - 3 : a.length - 2, m = a.slice(0, gi); m.index = a[gi]; var gr = typeof a[a.length - 1] === 'object' ? a[a.length - 1] : undefined; if (gr) m.groups = gr; return typeof r === 'string' ? jrep(r, m) : r.apply(snap(t, m)); });
    }
    replaceFirst(r) { var re = this.pt.re, m = new RegExp(re.source, re.flags.replace('g', '')).exec(this.s); if (!m) return this.s; return this.s.slice(0, m.index) + (typeof r === 'string' ? jrep(r, m) : r.apply(snap(this, m))) + this.s.slice(m.index + m[0].length); }
    results() { var out = [], t = this.reset(); while (t.find()) out.push(snap(t, t.m)); return $.Stream ? new $.Stream(out, 'o') : out; }
    toMatchResult() { return snap(this, this.need()); }
    static quoteReplacement(s) { return String(s).replace(/[\\$]/g, '\\$&'); }
  }
  function snap(t, m) { var x = new Matcher(t.pt, t.s); x.m = m; return x; }
  Matcher.$n = 'Matcher'; Matcher.$jn = 'java.util.regex.Matcher'; Matcher.quoteReplacement = Matcher.quoteReplacement;
  $.Pattern = Pattern; $.Matcher = Matcher; $.MatchResult = Matcher;

  // ── java.time ──
  var DOW = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'], MON = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
  function mkEnum(name, jn, names) {
    class E extends JObject { constructor(n, i) { super(); this.n = n; this.i = i; } name() { return this.n; } toString() { return this.n; } ordinal() { return this.i; } getValue() { return this.i + 1; } compareTo(o) { return this.i - o.i; } equals(o) { return this === o; } hashCode() { return this.i + 1; }
      plus(k) { return E.of((((this.i + Number(k)) % names.length) + names.length) % names.length + 1); } minus(k) { return this.plus(-Number(k)); } }
    E.$n = name; E.$jn = jn; E.$vals = names.map(function (n, i) { var e = new E(n, i); E[n] = e; return e; });
    E.values = function () { return E.$vals.slice(); }; E.of = function (v) { if (v < 1 || v > names.length) throw new $.DateTimeException('Invalid value for ' + name + ': ' + v); return E.$vals[v - 1]; };
    E.valueOf = function (s) { if (!(s in E) || !(E[s] instanceof E)) throw new $.IllegalArgumentException('No enum constant ' + jn + '.' + s); return E[s]; };
    return E;
  }
  $.DayOfWeek = mkEnum('DayOfWeek', 'java.time.DayOfWeek', DOW); $.Month = mkEnum('Month', 'java.time.Month', MON);
  var UNITS = { NANOS: 1e-6, MICROS: 1e-3, MILLIS: 1, SECONDS: 1000, MINUTES: 60000, HOURS: 3600000, HALF_DAYS: 43200000, DAYS: 86400000, WEEKS: 604800000 };
  var CU = ['NANOS', 'MICROS', 'MILLIS', 'SECONDS', 'MINUTES', 'HOURS', 'HALF_DAYS', 'DAYS', 'WEEKS', 'MONTHS', 'YEARS', 'DECADES', 'CENTURIES'];
  var ChronoUnit = mkEnum('ChronoUnit', 'java.time.temporal.ChronoUnit', CU); $.ChronoUnit = ChronoUnit;
  ChronoUnit.prototype.between = function (a, b) { return a.until(b, this); };
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function dim(y, m) { return [31, (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }
  function isLeap(y) { return dim(y, 2) === 29; }
  function toEpochDay(y, m, d) { return Math.round(Date.UTC(y, m - 1, d) / 86400000) + (y >= 0 && y < 100 ? 0 : 0); }
  function fromEpochDay(n) { var t = new Date(n * 86400000); return new LocalDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
  class LocalDate extends JObject {
    constructor(y, m, d) { super(); this.y = y; this.m = m; this.d = d; }
    getYear() { return this.y; } getMonthValue() { return this.m; } getDayOfMonth() { return this.d; } getMonth() { return $.Month.of(this.m); }
    getDayOfWeek() { return $.DayOfWeek.of(((toEpochDay(this.y, this.m, this.d) + 3) % 7 + 7) % 7 + 1); }
    getDayOfYear() { return toEpochDay(this.y, this.m, this.d) - toEpochDay(this.y, 1, 1) + 1; }
    isLeapYear() { return isLeap(this.y); } lengthOfMonth() { return dim(this.y, this.m); } lengthOfYear() { return isLeap(this.y) ? 366 : 365; }
    toEpochDay() { return BigInt(toEpochDay(this.y, this.m, this.d)); }
    plusDays(n) { return fromEpochDay(toEpochDay(this.y, this.m, this.d) + Number(n)); } minusDays(n) { return this.plusDays(-Number(n)); }
    plusWeeks(n) { return this.plusDays(Number(n) * 7); } minusWeeks(n) { return this.plusWeeks(-Number(n)); }
    plusMonths(n) { var t = this.y * 12 + (this.m - 1) + Number(n), y = Math.floor(t / 12), m = t - y * 12 + 1; return new LocalDate(y, m, Math.min(this.d, dim(y, m))); } minusMonths(n) { return this.plusMonths(-Number(n)); }
    plusYears(n) { return this.plusMonths(Number(n) * 12); } minusYears(n) { return this.plusYears(-Number(n)); }
    plus(n, u) { if (u === undefined) return this.plusDays(n.days); switch (u.n) { case 'DAYS': return this.plusDays(n); case 'WEEKS': return this.plusWeeks(n); case 'MONTHS': return this.plusMonths(n); case 'YEARS': return this.plusYears(n); case 'DECADES': return this.plusYears(Number(n) * 10); default: throw new $.DateTimeException('Unsupported unit: ' + u.n); } }
    minus(n, u) { return u === undefined ? this.plusDays(-n.days) : this.plus(-Number(n), u); }
    withDayOfMonth(d) { if (d < 1 || d > dim(this.y, this.m)) throw new $.DateTimeException('Invalid date'); return new LocalDate(this.y, this.m, d); } withMonth(m) { return new LocalDate(this.y, m, Math.min(this.d, dim(this.y, m))); } withYear(y) { return new LocalDate(y, this.m, Math.min(this.d, dim(y, this.m))); }
    isBefore(o) { return this.compareTo(o) < 0; } isAfter(o) { return this.compareTo(o) > 0; } isEqual(o) { return this.compareTo(o) === 0; }
    compareTo(o) { return this.y !== o.y ? this.y - o.y : this.m !== o.m ? this.m - o.m : this.d - o.d; }
    equals(o) { return o instanceof LocalDate && this.compareTo(o) === 0; } hashCode() { return (this.y & 0xFFFFF800) ^ ((this.y << 11) + (this.m << 6) + this.d); }
    atStartOfDay() { return new LocalDateTime(this, new LocalTime(0, 0, 0, 0)); } atTime(h, mi, s) { return new LocalDateTime(this, h instanceof LocalTime ? h : new LocalTime(h, mi || 0, s || 0, 0)); }
    until(o, u) { if (u === undefined) return Period.between(this, o); var ed = Number(o.toEpochDay() - this.toEpochDay()); switch (u.n) { case 'DAYS': return BigInt(ed); case 'WEEKS': return BigInt(Math.trunc(ed / 7)); case 'MONTHS': return BigInt(monthsBetween(this, o)); case 'YEARS': return BigInt(Math.trunc(monthsBetween(this, o) / 12)); default: throw new $.DateTimeException('Unsupported unit: ' + u.n); } }
    format(f) { return f.format(this); } toString() { var y = this.y; return (y < 0 ? '-' : '') + String(Math.abs(y)).padStart(4, '0') + '-' + p2(this.m) + '-' + p2(this.d); }
  }
  function monthsBetween(a, b) { var t = (b.y * 12 + b.m) - (a.y * 12 + a.m); if (t > 0 && b.d < a.d) t--; else if (t < 0 && b.d > a.d) t++; return t; }
  LocalDate.$n = 'LocalDate'; LocalDate.$jn = 'java.time.LocalDate';
  LocalDate.of = function (y, m, d) { if (m && m.n) m = m.i + 1; if (m < 1 || m > 12) throw new $.DateTimeException('Invalid value for MonthOfYear (valid values 1 - 12): ' + m); if (d < 1 || d > 31) throw new $.DateTimeException('Invalid value for DayOfMonth (valid values 1 - 28/31): ' + d); if (d > dim(y, m)) throw new $.DateTimeException(d === 29 ? "Invalid date 'February 29' as '" + y + "' is not a leap year" : "Invalid date '" + MON[m - 1] + ' ' + d + "'"); return new LocalDate(y, m, d); };
  LocalDate.ofEpochDay = function (n) { return fromEpochDay(Number(n)); };
  LocalDate.ofYearDay = function (y, n) { return fromEpochDay(toEpochDay(y, 1, 1) + n - 1); };
  LocalDate.now = function () { var t = new Date(); return new LocalDate(t.getFullYear(), t.getMonth() + 1, t.getDate()); };
  LocalDate.parse = function (s, f) { if (f) return f.parse(s, 'd'); var m = /^(-?\d{4,})-(\d{2})-(\d{2})$/.exec(s); if (!m) throw new $.DateTimeParseException("Text '" + s + "' could not be parsed at index 0"); try { return LocalDate.of(+m[1], +m[2], +m[3]); } catch (e) { throw new $.DateTimeParseException("Text '" + s + "' could not be parsed: " + e.getMessage()); } };
  LocalDate.MIN = new LocalDate(-999999999, 1, 1); LocalDate.MAX = new LocalDate(999999999, 12, 31); LocalDate.EPOCH = new LocalDate(1970, 1, 1);
  class LocalTime extends JObject {
    constructor(h, m, s, n) { super(); this.h = h; this.mi = m; this.s = s; this.n = n; }
    getHour() { return this.h; } getMinute() { return this.mi; } getSecond() { return this.s; } getNano() { return this.n; }
    toSecondOfDay() { return this.h * 3600 + this.mi * 60 + this.s; } toNanoOfDay() { return BigInt(this.toSecondOfDay()) * 1000000000n + BigInt(this.n); }
    plusSeconds(k) { var t = ((this.toSecondOfDay() + Number(k)) % 86400 + 86400) % 86400; return new LocalTime(Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60, this.n); }
    plusMinutes(k) { return this.plusSeconds(Number(k) * 60); } plusHours(k) { return this.plusSeconds(Number(k) * 3600); } minusSeconds(k) { return this.plusSeconds(-Number(k)); } minusMinutes(k) { return this.plusMinutes(-Number(k)); } minusHours(k) { return this.plusHours(-Number(k)); }
    withHour(h) { return LocalTime.of(h, this.mi, this.s, this.n); } withMinute(m) { return LocalTime.of(this.h, m, this.s, this.n); } withSecond(s) { return LocalTime.of(this.h, this.mi, s, this.n); }
    compareTo(o) { return this.h !== o.h ? this.h - o.h : this.mi !== o.mi ? this.mi - o.mi : this.s !== o.s ? this.s - o.s : this.n - o.n; }
    isBefore(o) { return this.compareTo(o) < 0; } isAfter(o) { return this.compareTo(o) > 0; } equals(o) { return o instanceof LocalTime && this.compareTo(o) === 0; } hashCode() { return Number(this.toNanoOfDay() % 2147483647n); }
    until(o, u) { var d = Number(o.toNanoOfDay() - this.toNanoOfDay()) / 1e6; return BigInt(Math.trunc(d / UNITS[u.n])); }
    format(f) { return f.format(this); }
    toString() { var s = p2(this.h) + ':' + p2(this.mi); if (this.s || this.n) { s += ':' + p2(this.s); if (this.n) { var f = String(this.n).padStart(9, '0'); f = f.slice(0, 3) === f.slice(3, 6) + '' && false ? f : (/^\d{3}000000$/.test(f) ? f.slice(0, 3) : /^\d{6}000$/.test(f) ? f.slice(0, 6) : f); s += '.' + f; } } return s; }
  }
  LocalTime.$n = 'LocalTime'; LocalTime.$jn = 'java.time.LocalTime';
  LocalTime.of = function (h, m, s, n) { if (h < 0 || h > 23) throw new $.DateTimeException('Invalid value for HourOfDay (valid values 0 - 23): ' + h); if (m < 0 || m > 59) throw new $.DateTimeException('Invalid value for MinuteOfHour (valid values 0 - 59): ' + m); s = s || 0; if (s < 0 || s > 59) throw new $.DateTimeException('Invalid value for SecondOfMinute (valid values 0 - 59): ' + s); return new LocalTime(h, m, s, n || 0); };
  LocalTime.ofSecondOfDay = function (k) { k = Number(k); return new LocalTime(Math.floor(k / 3600), Math.floor(k / 60) % 60, k % 60, 0); };
  LocalTime.now = function () { var t = new Date(); return new LocalTime(t.getHours(), t.getMinutes(), t.getSeconds(), t.getMilliseconds() * 1000000); };
  LocalTime.parse = function (s, f) { if (f) return f.parse(s, 't'); var m = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/.exec(s); if (!m) throw new $.DateTimeParseException("Text '" + s + "' could not be parsed at index 0"); return LocalTime.of(+m[1], +m[2], +(m[3] || 0), m[4] ? +m[4].padEnd(9, '0') : 0); };
  LocalTime.MIDNIGHT = LocalTime.MIN = new LocalTime(0, 0, 0, 0); LocalTime.NOON = new LocalTime(12, 0, 0, 0); LocalTime.MAX = new LocalTime(23, 59, 59, 999999999);
  class LocalDateTime extends JObject {
    constructor(d, t) { super(); this.dt = d; this.t = t; }
    toLocalDate() { return this.dt; } toLocalTime() { return this.t; }
    getYear() { return this.dt.y; } getMonthValue() { return this.dt.m; } getMonth() { return this.dt.getMonth(); } getDayOfMonth() { return this.dt.d; } getDayOfWeek() { return this.dt.getDayOfWeek(); } getDayOfYear() { return this.dt.getDayOfYear(); }
    getHour() { return this.t.h; } getMinute() { return this.t.mi; } getSecond() { return this.t.s; } getNano() { return this.t.n; }
    plusSecs(k) { var tot = this.t.toSecondOfDay() + k, dd = Math.floor(tot / 86400), r = tot - dd * 86400; return new LocalDateTime(this.dt.plusDays(dd), new LocalTime(Math.floor(r / 3600), Math.floor(r / 60) % 60, r % 60, this.t.n)); }
    plusSeconds(k) { return this.plusSecs(Number(k)); } plusMinutes(k) { return this.plusSecs(Number(k) * 60); } plusHours(k) { return this.plusSecs(Number(k) * 3600); } minusSeconds(k) { return this.plusSeconds(-Number(k)); } minusMinutes(k) { return this.plusMinutes(-Number(k)); } minusHours(k) { return this.plusHours(-Number(k)); }
    plusDays(k) { return new LocalDateTime(this.dt.plusDays(k), this.t); } minusDays(k) { return this.plusDays(-Number(k)); } plusWeeks(k) { return new LocalDateTime(this.dt.plusWeeks(k), this.t); } plusMonths(k) { return new LocalDateTime(this.dt.plusMonths(k), this.t); } minusMonths(k) { return this.plusMonths(-Number(k)); } plusYears(k) { return new LocalDateTime(this.dt.plusYears(k), this.t); } minusYears(k) { return this.plusYears(-Number(k)); }
    plus(n, u) { if (u === undefined) return this.plusSecs(Math.trunc(Number(n.ms) / 1000)); switch (u.n) { case 'SECONDS': return this.plusSeconds(n); case 'MINUTES': return this.plusMinutes(n); case 'HOURS': return this.plusHours(n); default: return new LocalDateTime(this.dt.plus(n, u), this.t); } }
    minus(n, u) { return u === undefined ? this.plusSecs(-Math.trunc(Number(n.ms) / 1000)) : this.plus(-Number(n), u); }
    withHour(h) { return new LocalDateTime(this.dt, this.t.withHour(h)); } withMinute(m) { return new LocalDateTime(this.dt, this.t.withMinute(m)); } withSecond(s) { return new LocalDateTime(this.dt, this.t.withSecond(s)); }
    compareTo(o) { var c = this.dt.compareTo(o.dt); return c !== 0 ? c : this.t.compareTo(o.t); } isBefore(o) { return this.compareTo(o) < 0; } isAfter(o) { return this.compareTo(o) > 0; } isEqual(o) { return this.compareTo(o) === 0; }
    equals(o) { return o instanceof LocalDateTime && this.compareTo(o) === 0; } hashCode() { return this.dt.hashCode() ^ this.t.hashCode(); }
    ms() { return Number(this.dt.toEpochDay()) * 86400000 + Math.floor(Number(this.t.toNanoOfDay()) / 1e6); }
    until(o, u) { if (u.n === 'MONTHS' || u.n === 'YEARS' || u.n === 'DECADES') { var a = this.dt, b = o.dt; if (b.compareTo(a) > 0 && o.t.compareTo(this.t) < 0) b = b.minusDays(1); else if (b.compareTo(a) < 0 && o.t.compareTo(this.t) > 0) b = b.plusDays(1); return a.until(b, u); } return BigInt(Math.trunc((o.ms() - this.ms()) / UNITS[u.n])); }
    format(f) { return f.format(this); } toString() { return this.dt.toString() + 'T' + this.t.toString(); }
  }
  LocalDateTime.$n = 'LocalDateTime'; LocalDateTime.$jn = 'java.time.LocalDateTime';
  LocalDateTime.of = function (a, b, c, d, e, f) { if (a instanceof LocalDate) return new LocalDateTime(a, b); return new LocalDateTime(LocalDate.of(a, b, c), LocalTime.of(d || 0, e || 0, f || 0, 0)); };
  LocalDateTime.now = function () { return new LocalDateTime(LocalDate.now(), LocalTime.now()); };
  LocalDateTime.parse = function (s, f) { if (f) return f.parse(s, 'dt'); var i = s.indexOf('T'); if (i < 0) throw new $.DateTimeParseException("Text '" + s + "' could not be parsed at index " + Math.min(10, s.length)); return new LocalDateTime(LocalDate.parse(s.slice(0, i)), LocalTime.parse(s.slice(i + 1))); };
  class Duration extends JObject {
    constructor(ms) { super(); this.ms = ms; }
    toMillis() { return BigInt(Math.trunc(this.ms)); } toSeconds() { return BigInt(Math.floor(this.ms / 1000)); } getSeconds() { return this.toSeconds(); } toMinutes() { return BigInt(Math.trunc(this.ms / 60000)); } toHours() { return BigInt(Math.trunc(this.ms / 3600000)); } toDays() { return BigInt(Math.trunc(this.ms / 86400000)); }
    toNanos() { return BigInt(Math.round(this.ms * 1e6)); } getNano() { return Math.round((this.ms - Math.floor(this.ms / 1000) * 1000) * 1e6); }
    toMinutesPart() { return Math.trunc(this.ms / 60000) % 60; } toHoursPart() { return Math.trunc(this.ms / 3600000) % 24; } toSecondsPart() { return Math.trunc(this.ms / 1000) % 60; } toMillisPart() { return Math.trunc(this.ms) % 1000; } toDaysPart() { return BigInt(Math.trunc(this.ms / 86400000)); }
    plus(o) { return new Duration(this.ms + o.ms); } minus(o) { return new Duration(this.ms - o.ms); }
    plusSeconds(k) { return new Duration(this.ms + Number(k) * 1000); } plusMinutes(k) { return new Duration(this.ms + Number(k) * 60000); } plusHours(k) { return new Duration(this.ms + Number(k) * 3600000); } plusMillis(k) { return new Duration(this.ms + Number(k)); } plusDays(k) { return new Duration(this.ms + Number(k) * 86400000); }
    minusSeconds(k) { return this.plusSeconds(-Number(k)); } minusMinutes(k) { return this.plusMinutes(-Number(k)); } minusHours(k) { return this.plusHours(-Number(k)); }
    multipliedBy(k) { return new Duration(this.ms * Number(k)); } dividedBy(k) { return new Duration(Math.trunc(this.ms / Number(k))); } negated() { return new Duration(-this.ms); } abs() { return new Duration(Math.abs(this.ms)); }
    isZero() { return this.ms === 0; } isNegative() { return this.ms < 0; } isPositive() { return this.ms > 0; }
    compareTo(o) { return this.ms < o.ms ? -1 : this.ms > o.ms ? 1 : 0; } equals(o) { return o instanceof Duration && o.ms === this.ms; } hashCode() { return Math.trunc(this.ms) | 0; }
    toString() { if (this.ms === 0) return 'PT0S'; var neg = this.ms < 0, tot = Math.abs(this.ms), h = Math.floor(tot / 3600000), m = Math.floor(tot / 60000) % 60, sec = (tot % 60000) / 1000, s = 'PT'; var sg = neg ? '-' : ''; if (h) s += sg + h + 'H'; if (m) s += sg + m + 'M'; if (sec) s += sg + String(sec).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') + 'S'; return s; }
  }
  Duration.$n = 'Duration'; Duration.$jn = 'java.time.Duration'; Duration.ZERO = new Duration(0);
  Duration.ofMillis = function (k) { return new Duration(Number(k)); }; Duration.ofSeconds = function (k, n) { return new Duration(Number(k) * 1000 + Number(n || 0) / 1e6); }; Duration.ofMinutes = function (k) { return new Duration(Number(k) * 60000); }; Duration.ofHours = function (k) { return new Duration(Number(k) * 3600000); }; Duration.ofDays = function (k) { return new Duration(Number(k) * 86400000); }; Duration.ofNanos = function (k) { return new Duration(Number(k) / 1e6); };
  Duration.of = function (k, u) { return new Duration(Number(k) * UNITS[u.n]); };
  Duration.between = function (a, b) { if (a instanceof LocalTime) return new Duration(Number(b.toNanoOfDay() - a.toNanoOfDay()) / 1e6); return new Duration(b.ms() - a.ms()); };
  Duration.parse = function (s) { var m = /^(-)?PT(?:(-?\d+)H)?(?:(-?\d+)M)?(?:(-?\d+(?:\.\d+)?)S)?$/i.exec(s); if (!m) throw new $.DateTimeParseException("Text cannot be parsed to a Duration"); return new Duration((+(m[2] || 0) * 3600 + +(m[3] || 0) * 60 + +(m[4] || 0)) * 1000 * (m[1] ? -1 : 1)); };
  class Period extends JObject {
    constructor(y, m, d) { super(); this.years = y; this.months = m; this.days = d; }
    getYears() { return this.years; } getMonths() { return this.months; } getDays() { return this.days; } toTotalMonths() { return BigInt(this.years * 12 + this.months); }
    isZero() { return !this.years && !this.months && !this.days; } isNegative() { return this.years < 0 || this.months < 0 || this.days < 0; }
    equals(o) { return o instanceof Period && o.years === this.years && o.months === this.months && o.days === this.days; } hashCode() { return this.years + (this.months << 8) + (this.days << 16); }
    toString() { return this.isZero() ? 'P0D' : 'P' + (this.years ? this.years + 'Y' : '') + (this.months ? this.months + 'M' : '') + (this.days ? this.days + 'D' : ''); }
  }
  Period.$n = 'Period'; Period.$jn = 'java.time.Period'; Period.ZERO = new Period(0, 0, 0);
  Period.of = function (y, m, d) { return new Period(y, m, d); }; Period.ofDays = function (d) { return new Period(0, 0, d); }; Period.ofMonths = function (m) { return new Period(0, m, 0); }; Period.ofYears = function (y) { return new Period(y, 0, 0); }; Period.ofWeeks = function (w) { return new Period(0, 0, w * 7); };
  Period.between = function (a, b) { var tm = (b.y * 12 + b.m - 1) - (a.y * 12 + a.m - 1), dd = b.d - a.d; if (tm > 0 && dd < 0) { tm--; dd = Number(b.toEpochDay() - a.plusMonths(tm).toEpochDay()); } else if (tm < 0 && dd > 0) { tm++; dd -= b.lengthOfMonth(); } return new Period(Math.trunc(tm / 12), tm % 12, dd); };
  // DateTimeFormatter: ký hiệu yyyy yy MM M MMM MMMM dd d HH H hh h mm ss SSS a EEE EEEE, 'literal'
  class DateTimeFormatter extends JObject {
    constructor(p) { super(); this.p = p; }
    tokens() { var t = [], p = this.p, i = 0; while (i < p.length) { var c = p[i]; if (c === "'") { var e = p.indexOf("'", i + 1); if (e === i + 1) { t.push(["'", 1]); i += 2; continue; } if (e < 0) throw new $.IllegalArgumentException('Pattern ends with an incomplete string literal: ' + p); t.push([p.slice(i + 1, e), 0]); i = e + 1; } else if (/[A-Za-z]/.test(c)) { var j = i; while (j < p.length && p[j] === c) j++; t.push([c, j - i]); i = j; } else { t.push([c, 0]); i++; } } return t; }
    format(v) {
      var d = v instanceof LocalDateTime ? v.dt : v instanceof LocalDate ? v : null, t = v instanceof LocalDateTime ? v.t : v instanceof LocalTime ? v : null, out = '';
      this.tokens().forEach(function (k) { var c = k[0], n = k[1]; if (n === 0 || (c === "'" && n === 1)) { out += c; return; }
        var need = 'yuMLdEe'.indexOf(c) >= 0 ? d : t; if (!need) throw new $.DateTimeException('Unsupported field: ' + ({ y: 'YearOfEra', M: 'MonthOfYear', d: 'DayOfMonth', E: 'DayOfWeek', H: 'HourOfDay', h: 'ClockHourOfAmPm', m: 'MinuteOfHour', s: 'SecondOfMinute', S: 'NanoOfSecond', a: 'AmPmOfDay' }[c] || c));
        switch (c) { case 'y': case 'u': out += n === 2 ? p2(d.y % 100) : String(d.y).padStart(n, '0'); break; case 'M': case 'L': out += n >= 4 ? cap(MON[d.m - 1]) : n === 3 ? cap(MON[d.m - 1]).slice(0, 3) : String(d.m).padStart(n, '0'); break;
          case 'd': out += String(d.d).padStart(n, '0'); break; case 'E': out += n >= 4 ? cap(d.getDayOfWeek().n) : cap(d.getDayOfWeek().n).slice(0, 3); break;
          case 'H': out += String(t.h).padStart(n, '0'); break; case 'h': out += String(t.h % 12 === 0 ? 12 : t.h % 12).padStart(n, '0'); break; case 'm': out += String(t.mi).padStart(n, '0'); break; case 's': out += String(t.s).padStart(n, '0'); break;
          case 'S': out += String(t.n).padStart(9, '0').slice(0, n); break; case 'a': out += t.h < 12 ? 'AM' : 'PM'; break; default: throw new $.IllegalArgumentException('Unknown pattern letter: ' + c); } });
      return out;
    }
    parse(s, kind) {
      var re = '', names = [], toks = this.tokens();
      toks.forEach(function (k) { var c = k[0], n = k[1]; if (n === 0 || (c === "'" && n === 1)) { re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return; } if (c === 'M' && n >= 3) { re += '([A-Za-z]+)'; } else if (c === 'a') re += '(AM|PM)'; else re += '(\\d{' + (n === 1 ? '1,9' : n) + '})'; names.push(k); });
      var m = new RegExp('^' + re + '$').exec(s); if (!m) throw new $.DateTimeParseException("Text '" + s + "' could not be parsed at index 0");
      var y = 1970, mo = 1, d = 1, h = 0, mi = 0, se = 0, pm = null, ns = 0;
      names.forEach(function (k, i) { var v = m[i + 1], c = k[0], n = k[1]; switch (c) { case 'y': case 'u': y = n === 2 ? 2000 + +v : +v; break; case 'M': mo = n >= 3 ? MON.findIndex(function (x) { return cap(x).slice(0, n >= 4 ? 99 : 3) === v; }) + 1 : +v; break; case 'd': d = +v; break; case 'H': h = +v; break; case 'h': h = +v % 12; break; case 'm': mi = +v; break; case 's': se = +v; break; case 'S': ns = +v.padEnd(9, '0'); break; case 'a': pm = v === 'PM'; } });
      if (pm !== null && toks.some(function (k) { return k[0] === 'h'; })) h += pm ? 12 : 0;
      try { var D = kind === 't' ? null : LocalDate.of(y, mo, d), T = kind === 'd' ? null : LocalTime.of(h, mi, se, ns); return kind === 'd' ? D : kind === 't' ? T : new LocalDateTime(D, T); } catch (e) { throw new $.DateTimeParseException("Text '" + s + "' could not be parsed: " + e.getMessage()); }
    }
    toString() { return this.p; }
  }
  function cap(s) { return s[0] + s.slice(1).toLowerCase(); }
  DateTimeFormatter.$n = 'DateTimeFormatter'; DateTimeFormatter.$jn = 'java.time.format.DateTimeFormatter';
  DateTimeFormatter.ofPattern = function (p) { var f = new DateTimeFormatter(p); f.tokens(); return f; };
  DateTimeFormatter.ISO_LOCAL_DATE = { format: function (v) { return (v.toLocalDate ? v.toLocalDate() : v).toString(); }, parse: function (s) { return LocalDate.parse(s); } };
  DateTimeFormatter.ISO_LOCAL_TIME = { format: function (v) { return (v.toLocalTime ? v.toLocalTime() : v).toString(); }, parse: function (s) { return LocalTime.parse(s); } };
  DateTimeFormatter.ISO_LOCAL_DATE_TIME = { format: function (v) { return v.toString(); }, parse: function (s) { return LocalDateTime.parse(s); } };
  DateTimeFormatter.ISO_DATE = DateTimeFormatter.ISO_LOCAL_DATE; DateTimeFormatter.ISO_DATE_TIME = DateTimeFormatter.ISO_LOCAL_DATE_TIME;
  $.LocalDate = LocalDate; $.LocalTime = LocalTime; $.LocalDateTime = LocalDateTime; $.Duration = Duration; $.Period = Period; $.DateTimeFormatter = DateTimeFormatter;
  // ─── Vòng 8: java.util.concurrent — CompletableFuture + ReentrantLock/Condition/Semaphore/CountDownLatch + TimeUnit ───
  // Luồng chạy hợp tác (rt4): mỗi luồng là một job chạy-đến-hết trong hàng đợi _tq, không treo giữa chừng được.
  // Lệnh chặn (get/join/await/acquire/lock...) vì thế CHẠY các luồng đang chờ ngay tại chỗ (runUntil) cho tới khi điều kiện thoả.
  // Thời gian là ẢO: khi hết luồng để chạy mà điều kiện chưa thoả thì lệnh có hạn chờ trả false/ném TimeoutException,
  // lệnh không hạn chờ dừng bằng thông báo giới hạn thời gian (JVM thật sẽ treo). Hai luồng đá qua đá lại nhiều lần (ping-pong) cần
  // treo/tiếp tục giữa chừng nên chưa hỗ trợ và rơi vào lỗi nói trên.
  var _MAIN = { nm: 'main' }, _timers = [], _tseq = 0, _vnow = 0, _worker = null, MAXL = 9223372036854775807n, MINL = -9223372036854775808n;
  function curT() { return _current || _MAIN; }
  function chkInt() { if (_current && _current._interrupted) { _current._interrupted = false; throw new $.InterruptedException(); } }
  function nsOf(t, u) { var n = typeof t === 'bigint' ? Number(t) : +t; return u && u.ns ? n * Number(u.ns) : n * 1e6; }
  // JDK thật treo mãi khi bị chặn vĩnh viễn → giống vòng lặp vô hạn: dừng bằng đúng thông báo giới hạn thời gian chạy của dự án (không bịa lỗi Java).
  function blocked() { throw new $.Halt('Vượt quá thời gian chạy cho phép (' + ($.limit / 1000) + 's)', 124); }
  function addTimer(delay, fn) { _timers.push({ at: _vnow + delay, seq: _tseq++, fn: fn }); _timers.sort(function (a, b) { return a.at - b.at || a.seq - b.seq; }); }
  // Chạy các luồng/timer đang chờ cho tới khi pred() đúng; limit = số ns ảo tối đa được chờ (undefined = vô hạn).
  function runUntil(pred, limit) {
    var end = limit === undefined ? Infinity : _vnow + limit, guard = 1000000;
    while (!pred() && guard-- > 0) {
      if (_tq.length) { var job = _tq.shift(); if (job) job(); }
      else if (_timers.length && _timers[0].at <= end) { var t = _timers.shift(); if (t.at > _vnow) _vnow = t.at; t.fn(); }
      else break;
    }
    var ok = pred();
    if (!ok && limit !== undefined && end > _vnow) _vnow = end;
    return ok;
  }
  ['Future', 'CompletionStage', 'Executor', 'Lock', 'Condition'].forEach(function (n) { var o = {}; o[n] = class { }; $[n] = o[n]; $[n].$n = n; });
  function reg(C, n, pkg, ifs) { C.$n = n; C.$jn = pkg + '.' + n; if (ifs) C.$i = ifs; $[n] = C; }

  // ── TimeUnit ──
  class TimeUnit extends JObject {
    constructor(nm, o, ns) { super(); this.nm = nm; this.o = o; this.ns = BigInt(ns); }
    name() { return this.nm; } toString() { return this.nm; } ordinal() { return this.o; } compareTo(x) { return this.o - x.o; }
    cv(d, div) { var r = BigInt(d) * this.ns / div; return r > MAXL ? MAXL : r < MINL ? MINL : r; }
    toNanos(d) { return this.cv(d, 1n); } toMicros(d) { return this.cv(d, 1000n); } toMillis(d) { return this.cv(d, 1000000n); }
    toSeconds(d) { return this.cv(d, 1000000000n); } toMinutes(d) { return this.cv(d, 60000000000n); } toHours(d) { return this.cv(d, 3600000000000n); } toDays(d) { return this.cv(d, 86400000000000n); }
    convert(d, u) { var r = BigInt(d) * u.ns / this.ns; return r > MAXL ? MAXL : r < MINL ? MINL : r; }
    sleep(d) { chkInt(); }
  }
  var TUS = [['NANOSECONDS', 1], ['MICROSECONDS', 1e3], ['MILLISECONDS', 1e6], ['SECONDS', 1e9], ['MINUTES', 6e10], ['HOURS', 3.6e12], ['DAYS', 8.64e13]].map(function (d, i) { return new TimeUnit(d[0], i, BigInt(d[1])); });
  TUS.forEach(function (u) { TimeUnit[u.nm] = u; });
  TimeUnit.values = function () { return $.ta(TUS.slice(), 'TimeUnit[]'); };
  TimeUnit.valueOf = function (s) { for (var i = 0; i < TUS.length; i++) if (TUS[i].nm === s) return TUS[i]; throw new $.IllegalArgumentException('No enum constant java.util.concurrent.TimeUnit.' + s); };
  reg(TimeUnit, 'TimeUnit', 'java.util.concurrent');

  // ── ReentrantLock + Condition ──
  class ReentrantLock extends JObject {
    constructor(fair) { super(); this.fair = !!fair; this.owner = null; this.holds = 0; }
    lock() { lockAcq(this, false); }
    lockInterruptibly() { chkInt(); lockAcq(this, false); }
    tryLock(t, u) {
      var me = curT();
      if (this.owner === null || this.owner === me) { lockAcq(this, false); return true; }
      if (arguments.length >= 2) { chkInt(); return lockAcq(this, true, nsOf(t, u)); }
      return false;
    }
    unlock() { if (this.owner !== curT()) throw new $.IllegalMonitorStateException(); if (--this.holds === 0) this.owner = null; }
    newCondition() { return new Cond(this); }
    isLocked() { return this.owner !== null; }
    isHeldByCurrentThread() { return this.owner === curT(); }
    getHoldCount() { return this.owner === curT() ? this.holds : 0; }
    isFair() { return this.fair; }
    hasQueuedThreads() { return false; } getQueueLength() { return 0; }
    toString() { return 'java.util.concurrent.locks.ReentrantLock@' + hex(this.hashCode()) + (this.owner === null ? '[Unlocked]' : '[Locked by thread ' + (this.owner === _MAIN ? 'main' : this.owner.nm) + ']'); }
  }
  function lockAcq(l, timed, limit) {
    var me = curT();
    if (l.owner === me) { l.holds++; return true; }
    if (l.owner !== null && !runUntil(function () { return l.owner === null; }, timed ? limit : undefined)) { if (timed) return false; blocked(); }
    l.owner = me; l.holds = 1; return true;
  }
  class Cond extends JObject {
    constructor(l) { super(); this.l = l; this.w = []; }
    // await(): chờ không hạn; await(time, unit): trả boolean; awaitNanos(n): trả nanos còn lại (BigInt)
    wait1(timed, limit) {
      var l = this.l, me = curT(), w = { sig: false }, self = this;
      if (l.owner !== me) throw new $.IllegalMonitorStateException();
      chkInt();
      this.w.push(w);
      var saved = l.holds; l.owner = null; l.holds = 0;
      var ok = runUntil(function () { return w.sig; }, timed ? limit : undefined);
      if (!ok) { var i = self.w.indexOf(w); if (i >= 0) self.w.splice(i, 1); }
      if (l.owner !== null) runUntil(function () { return l.owner === null; });
      if (l.owner !== null) blocked();
      l.owner = me; l.holds = saved;
      if (!ok && !timed) blocked();
      return ok;
    }
    signal() { if (this.l.owner !== curT()) throw new $.IllegalMonitorStateException(); var w = this.w.shift(); if (w) w.sig = true; }
    signalAll() { if (this.l.owner !== curT()) throw new $.IllegalMonitorStateException(); var a = this.w.splice(0); for (var i = 0; i < a.length; i++) a[i].sig = true; }
    awaitUninterruptibly() { this.wait1(false); }
    awaitNanos(n) { var b = BigInt(n); return this.wait1(true, Number(b)) ? (b > 1n ? b - 1n : 1n) : 0n; }
    awaitUntil(d) { var ms = d && typeof d.getTime === 'function' ? Number(d.getTime()) - Date.now() : 0; return this.wait1(true, Math.max(0, ms) * 1e6); }
  }
  Cond.prototype.await = function (t, u) { return arguments.length >= 2 ? this.wait1(true, nsOf(t, u)) : void this.wait1(false); };
  Cond.prototype.await$ = Cond.prototype.await;
  reg(ReentrantLock, 'ReentrantLock', 'java.util.concurrent.locks', [$.Lock]);
  Cond.$n = 'ConditionObject'; Cond.$jn = 'java.util.concurrent.locks.AbstractQueuedSynchronizer$ConditionObject'; Cond.$i = [$.Condition]; // $.Condition giữ là interface

  // ── Semaphore ──
  class Semaphore extends JObject {
    constructor(p, fair) { super(); this.p = Number(p); this.fair = !!fair; }
    acq(n, timed, limit) {
      if (n < 0) throw new $.IllegalArgumentException();
      var s = this;
      if (s.p < n && !runUntil(function () { return s.p >= n; }, timed ? limit : undefined)) { if (timed) return false; blocked(); }
      s.p -= n; return true;
    }
    acquire(n) { chkInt(); this.acq(n === undefined ? 1 : Number(n), false); }
    acquireUninterruptibly(n) { this.acq(n === undefined ? 1 : Number(n), false); }
    tryAcquire(a, b, c) {
      var k = arguments.length;
      if (k === 0 || k === 1) { var n = k ? Number(a) : 1; if (n < 0) throw new $.IllegalArgumentException(); if (this.p >= n) { this.p -= n; return true; } return false; }
      chkInt();
      return k === 2 ? this.acq(1, true, nsOf(a, b)) : this.acq(Number(a), true, nsOf(b, c));
    }
    release(n) { n = n === undefined ? 1 : Number(n); if (n < 0) throw new $.IllegalArgumentException(); this.p += n; }
    availablePermits() { return this.p; }
    drainPermits() { var r = this.p; this.p = 0; return r; }
    reducePermits(n) { n = Number(n); if (n < 0) throw new $.IllegalArgumentException(); this.p -= n; }
    isFair() { return this.fair; } hasQueuedThreads() { return false; } getQueueLength() { return 0; }
    toString() { return 'java.util.concurrent.Semaphore@' + hex(this.hashCode()) + '[Permits = ' + this.p + ']'; }
  }
  reg(Semaphore, 'Semaphore', 'java.util.concurrent');

  // ── CountDownLatch ──
  class CountDownLatch extends JObject {
    constructor(c) { super(); c = Number(c); if (c < 0) throw new $.IllegalArgumentException('count < 0'); this.c = c; }
    countDown() { if (this.c > 0) this.c--; }
    getCount() { return BigInt(this.c); }
    toString() { return 'java.util.concurrent.CountDownLatch@' + hex(this.hashCode()) + '[Count = ' + this.c + ']'; }
  }
  CountDownLatch.prototype.await = function (t, u) {
    chkInt();
    var s = this, timed = arguments.length >= 2;
    var ok = s.c === 0 || runUntil(function () { return s.c === 0; }, timed ? nsOf(t, u) : undefined);
    if (!ok && !timed) blocked();
    return timed ? ok : undefined;
  };
  CountDownLatch.prototype.await$ = CountDownLatch.prototype.await;
  reg(CountDownLatch, 'CountDownLatch', 'java.util.concurrent');

  // ── CompletableFuture ──
  // Kết quả lưu ở val (giá trị) / ex (Throwable). Khác biệt "thô" và "bọc": completeExceptionally/failedFuture lưu NGUYÊN ex;
  // lỗi ném trong supplyAsync/thenApply... và lỗi lan sang bước phụ thuộc thì được bọc CompletionException (đúng JDK).
  class CompletableFuture extends JObject {
    constructor() { super(); this.done = false; this.val = null; this.ex = null; this.cbs = []; }
    isDone() { return this.done; }
    isCompletedExceptionally() { return this.done && this.ex !== null; }
    isCancelled() { return this.done && this.ex instanceof $.CancellationException; }
    complete(v) { return cfDone(this, v, null); }
    completeExceptionally(t) { if (t == null) throw new $.NullPointerException(); return cfDone(this, null, t); }
    cancel() { return cfDone(this, null, new $.CancellationException()) || this.isCancelled(); }
    join() {
      var s = this; if (!s.done && !runUntil(function () { return s.done; })) blocked();
      return rpJoin(s);
    }
    get(t, u) {
      chkInt();
      var s = this, timed = arguments.length >= 2;
      if (!s.done && !runUntil(function () { return s.done; }, timed ? nsOf(t, u) : undefined)) { if (timed) throw new $.TimeoutException(); blocked(); }
      var x = s.ex;
      if (x === null) return s.val;
      if (x instanceof $.CancellationException) throw x;
      if (x instanceof $.CompletionException && x.getCause() !== null) x = x.getCause();
      throw new $.ExecutionException(x);
    }
    getNow(d) { return this.done ? rpJoin(this) : d; }
    exceptionally(f) {
      var s = this, d = new CompletableFuture();
      onDone(s, function () { if (s.ex === null) cfDone(d, s.val, null); else { try { cfDone(d, f.apply(s.ex), null); } catch (e) { fail(d, e); } } });
      return d;
    }
    orTimeout(t, u) { var f = this; if (!f.done) addTimer(nsOf(t, u), function () { cfDone(f, null, new $.TimeoutException()); }); return f; }
    completeOnTimeout(v, t, u) { var f = this; if (!f.done) addTimer(nsOf(t, u), function () { cfDone(f, v, null); }); return f; }
    toCompletableFuture() { return this; }
    getNumberOfDependents() { return this.cbs.length; }
    toString() { return 'java.util.concurrent.CompletableFuture@' + hex(this.hashCode()) + '[' + (this.done ? (this.ex === null ? 'Completed normally' : 'Completed exceptionally: ' + this.ex) : (this.cbs.length ? 'Not completed, ' + this.cbs.length + ' dependents' : 'Not completed')) + ']'; }
  }
  var CF = CompletableFuture;
  function cfDone(f, v, ex) {
    if (f.done) return false;
    f.done = true; f.val = v === undefined ? null : v; f.ex = ex || null;
    var cbs = f.cbs; f.cbs = [];
    for (var i = 0; i < cbs.length; i++) cbs[i]();
    return true;
  }
  function onDone(f, cb) { if (f.done) cb(); else f.cbs.push(cb); }
  function wrapEx(t) { return t instanceof $.CompletionException ? t : new $.CompletionException(t); }
  function fail(d, e) { var t = $.exc(e); if (!(t instanceof $.Throwable)) throw t; cfDone(d, null, wrapEx(t)); }
  function rpJoin(f) { var x = f.ex; if (x === null) return f.val; if (x instanceof $.CancellationException || x instanceof $.CompletionException) throw x; throw new $.CompletionException(x); }
  function worker() { if (!_worker) { _worker = new _ThreadX(null, 'ForkJoinPool.commonPool-worker-1'); _worker.daemon = true; } return _worker; }
  function runIn(async, exe, task) {
    if (!async) { task(); return; }
    if (exe) { exe.execute($.L(task)); return; }
    _tq.push(function () { var prev = _current; _current = worker(); try { task(); } finally { _current = prev; } });
  }
  // nguồn s xong → nếu lỗi thì bước phụ thuộc d lỗi theo (bọc), nếu ổn thì chạy ok(giá trị) (có thể ở luồng/executor khác)
  function relay(s, d, ok, async, exe) {
    onDone(s, function () {
      if (s.ex !== null) { cfDone(d, null, wrapEx(s.ex)); return; }
      runIn(async, exe, function () { try { ok(s.val); } catch (e) { fail(d, e); } });
    });
  }
  function both(s, o, d, ok, async, exe) {
    if (o == null) throw new $.NullPointerException();
    onDone(s, function () { onDone(o, function () {
      var x = s.ex !== null ? s.ex : o.ex;
      if (x !== null) { cfDone(d, null, wrapEx(x)); return; }
      runIn(async, exe, function () { try { ok(s.val, o.val); } catch (e) { fail(d, e); } });
    }); });
  }
  function either(s, o, d, ok, async, exe) {
    if (o == null) throw new $.NullPointerException();
    var fired = false;
    function h(x) { return function () {
      if (fired) return; fired = true;
      if (x.ex !== null) { cfDone(d, null, wrapEx(x.ex)); return; }
      runIn(async, exe, function () { try { ok(x.val); } catch (e) { fail(d, e); } });
    }; }
    onDone(s, h(s)); onDone(o, h(o));
  }
  function defStage(name, n, impl) {
    CF.prototype[name] = function () { var d = new CF(); impl(this, arguments, d, false, null); return d; };
    CF.prototype[name + 'Async'] = function () { var d = new CF(), a = arguments; impl(this, a, d, true, a.length > n ? a[n] : null); return d; };
  }
  defStage('thenApply', 1, function (s, a, d, as, e) { relay(s, d, function (v) { cfDone(d, a[0].apply(v), null); }, as, e); });
  defStage('thenAccept', 1, function (s, a, d, as, e) { relay(s, d, function (v) { a[0].accept(v); cfDone(d, null, null); }, as, e); });
  defStage('thenRun', 1, function (s, a, d, as, e) { relay(s, d, function () { a[0].run(); cfDone(d, null, null); }, as, e); });
  defStage('thenCompose', 1, function (s, a, d, as, e) {
    relay(s, d, function (v) {
      var r = a[0].apply(v); if (r == null) throw new $.NullPointerException();
      onDone(r, function () { if (r.ex !== null) cfDone(d, null, wrapEx(r.ex)); else cfDone(d, r.val, null); });
    }, as, e);
  });
  defStage('thenCombine', 2, function (s, a, d, as, e) { both(s, a[0], d, function (x, y) { cfDone(d, a[1].apply(x, y), null); }, as, e); });
  defStage('thenAcceptBoth', 2, function (s, a, d, as, e) { both(s, a[0], d, function (x, y) { a[1].accept(x, y); cfDone(d, null, null); }, as, e); });
  defStage('runAfterBoth', 2, function (s, a, d, as, e) { both(s, a[0], d, function () { a[1].run(); cfDone(d, null, null); }, as, e); });
  defStage('applyToEither', 2, function (s, a, d, as, e) { either(s, a[0], d, function (v) { cfDone(d, a[1].apply(v), null); }, as, e); });
  defStage('acceptEither', 2, function (s, a, d, as, e) { either(s, a[0], d, function (v) { a[1].accept(v); cfDone(d, null, null); }, as, e); });
  defStage('runAfterEither', 2, function (s, a, d, as, e) { either(s, a[0], d, function () { a[1].run(); cfDone(d, null, null); }, as, e); });
  defStage('handle', 1, function (s, a, d, as, e) {
    onDone(s, function () { runIn(as, e, function () { try { cfDone(d, a[0].apply(s.ex === null ? s.val : null, s.ex), null); } catch (x) { fail(d, x); } }); });
  });
  defStage('whenComplete', 1, function (s, a, d, as, e) {
    onDone(s, function () { runIn(as, e, function () {
      var err = null;
      try { a[0].accept(s.ex === null ? s.val : null, s.ex); } catch (x) { err = $.exc(x); if (!(err instanceof $.Throwable)) throw err; }
      if (s.ex !== null) cfDone(d, null, wrapEx(s.ex));
      else if (err !== null) cfDone(d, null, wrapEx(err));
      else cfDone(d, s.val, null);
    }); });
  });
  CF.supplyAsync = function (sup, exe) {
    if (sup == null) throw new $.NullPointerException();
    var d = new CF(); runIn(true, exe, function () { try { cfDone(d, sup.get(), null); } catch (e) { fail(d, e); } }); return d;
  };
  CF.runAsync = function (r, exe) {
    if (r == null) throw new $.NullPointerException();
    var d = new CF(); runIn(true, exe, function () { try { r.run(); cfDone(d, null, null); } catch (e) { fail(d, e); } }); return d;
  };
  CF.completedFuture = function (v) { var d = new CF(); cfDone(d, v, null); return d; };
  CF.failedFuture = function (t) { if (t == null) throw new $.NullPointerException(); var d = new CF(); cfDone(d, null, t); return d; };
  function cfArgs(a) { return a.length === 1 && Array.isArray(a[0]) ? a[0] : Array.prototype.slice.call(a); }
  CF.allOf = function () {
    var fs = cfArgs(arguments), d = new CF(), left = fs.length;
    if (!left) { cfDone(d, null, null); return d; }
    fs.forEach(function (f) { onDone(f, function () {
      if (--left > 0) return;
      for (var i = 0; i < fs.length; i++) if (fs[i].ex !== null) { cfDone(d, null, wrapEx(fs[i].ex)); return; }
      cfDone(d, null, null);
    }); });
    return d;
  };
  CF.anyOf = function () {
    var fs = cfArgs(arguments), d = new CF();
    fs.forEach(function (f) { onDone(f, function () { if (f.ex !== null) cfDone(d, null, wrapEx(f.ex)); else cfDone(d, f.val, null); }); });
    return d;
  };
  reg(CF, 'CompletableFuture', 'java.util.concurrent', [$.Future, $.CompletionStage]);
  return $;
}
  root.JavaRuntime = { create: createJavaRuntime, source: createJavaRuntime.toString() };
})(typeof window !== 'undefined' ? window : globalThis);
