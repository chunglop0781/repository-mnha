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
  
