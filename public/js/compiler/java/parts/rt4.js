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
