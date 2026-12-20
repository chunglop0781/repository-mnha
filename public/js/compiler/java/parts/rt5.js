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
