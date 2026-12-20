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
