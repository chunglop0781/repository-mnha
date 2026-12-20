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
