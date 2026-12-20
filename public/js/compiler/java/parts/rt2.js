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
