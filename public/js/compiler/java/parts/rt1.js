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
