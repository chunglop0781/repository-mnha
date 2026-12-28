/* Offline SQL engine — phương ngữ SQLite: tokenizer → parser → evaluator (không dùng regex để "đoán" câu lệnh).
   API giữ nguyên: SqlJs.execute / format / useDatabase / reset / exportState / importState / capabilities. */
(function (root) {
  'use strict';
  // Inlined InnoDB simulation (buffer pool, redo, multi-connection)
  if (typeof root.InnoDBSim === 'undefined') {
    root.InnoDBSim = { create: function (opts) {
      opts = opts || {};
      var pageSize = opts.pageSize || 16384, poolPages = opts.poolPages || 128;
      var bufferPool = [], freeList = [], lru = [], redoLog = [], lsn = 1, connections = Object.create(null), connSeq = 0;
      var stats = { reads: 0, writes: 0, hits: 0, misses: 0, flushes: 0, redoBytes: 0 };
      for (var i = 0; i < poolPages; i++) { freeList.push(i); bufferPool[i] = { id: i, dirty: false, data: null, table: null }; }
      function allocPage(table) {
        var idx = freeList.length ? freeList.pop() : (lru.shift() || 0);
        if (bufferPool[idx] && bufferPool[idx].dirty) { stats.flushes++; stats.writes++; }
        bufferPool[idx] = { id: idx, dirty: false, data: null, table: table };
        lru.push(idx); stats.misses++; return bufferPool[idx];
      }
      return {
        getPage: function (table, key) {
          for (var i = 0; i < bufferPool.length; i++) {
            var p = bufferPool[i];
            if (p.table === table && p.data && p.data.key === key) {
              stats.hits++; var pos = lru.indexOf(i); if (pos >= 0) { lru.splice(pos, 1); lru.push(i); } return p;
            }
          }
          var page = allocPage(table); page.data = { key: key, rows: [] }; stats.reads++; return page;
        },
        markDirty: function (page, trx, type, payload) {
          page.dirty = true;
          redoLog.push({ lsn: lsn++, trx: trx || 0, type: type || 'M', page: page.id, payload: payload });
          stats.redoBytes += 64; return lsn - 1;
        },
        checkpoint: function () {
          var flushed = 0;
          for (var i = 0; i < bufferPool.length; i++) if (bufferPool[i].dirty) { bufferPool[i].dirty = false; stats.flushes++; stats.writes++; flushed++; }
          return { flushed: flushed, lsn: lsn };
        },
        openConnection: function () { var id = 'c' + (++connSeq); connections[id] = { id: id, trxId: 0, open: true }; return connections[id]; },
        closeConnection: function (id) { delete connections[id]; },
        recovery: function () { return { replayed: redoLog.length, lsn: lsn }; },
        stats: function () {
          return { poolPages: poolPages, pageSize: pageSize, free: freeList.length,
            dirty: bufferPool.filter(function (p) { return p.dirty; }).length,
            hits: stats.hits, misses: stats.misses, reads: stats.reads, writes: stats.writes,
            flushes: stats.flushes, redoLen: redoLog.length, redoBytes: stats.redoBytes, lsn: lsn,
            connections: Object.keys(connections).length };
        },
        redoTail: function (n) { return redoLog.slice(-(n || 10)); }
      };
    }};
  }

  var STORAGE = 'mnha-sql-db-v2', storageKey = STORAGE, db = emptyDb();
  var tx = null, autoTx = false, savepoints = [], lastRowid = 0, lastChanges = 0, totalChanges = 0;
  var isolationLevel = 'REPEATABLE READ'; // MySQL 8 default
  var innodb = (typeof root !== 'undefined' && root.InnoDBSim) ? root.InnoDBSim.create({ poolPages: 128 }) :
               (typeof globalThis !== 'undefined' && globalThis.InnoDBSim) ? globalThis.InnoDBSim.create({ poolPages: 128 }) : null;

  var sessions = Object.create(null), sessionId = 0, currentSession = null;
  var lockTable = Object.create(null);
  var waitForGraph = Object.create(null);
  function ensureSession() {
    if (!currentSession) {
      var id = 's' + (++sessionId);
      currentSession = sessions[id] = { id: id, isolation: isolationLevel, trxId: 0, readView: null, locks: [], status: 'idle' };
    }
    return currentSession;
  }
  function openReadView(sess) {
    sess.readView = { trxId: (db && db.trxCounter) || 1 };
  }
  function releaseSessionLocks(sess) {
    if (!sess) return;
    (sess.locks || []).forEach(function (k) {
      if (lockTable[k] && lockTable[k].sid === sess.id) delete lockTable[k];
    });
    sess.locks = [];
    delete waitForGraph[sess.id];
  }
  function acquireLock(key, mode) {
    var sess = ensureSession();
    var L = lockTable[key];
    if (!L) { lockTable[key] = { sid: sess.id, mode: mode, waiters: [] }; sess.locks.push(key); return true; }
    if (L.sid === sess.id) { if (mode === 'X') L.mode = 'X'; return true; }
    if (L.mode === 'S' && mode === 'S') return true;
    waitForGraph[sess.id] = L.sid;
    var seen = Object.create(null), x = L.sid;
    while (x) {
      if (x === sess.id) { delete waitForGraph[sess.id]; fail('Deadlock found when trying to get lock; try restarting transaction', myErr(1213, '40001', 'Deadlock found when trying to get lock; try restarting transaction')); }
      if (seen[x]) break; seen[x] = 1; x = waitForGraph[x];
    }
    delete waitForGraph[sess.id];
    fail('Lock wait timeout exceeded; try restarting transaction', myErr(1205, 'HY000', 'Lock wait timeout exceeded; try restarting transaction'));
  }
  var corrFlag = false, noCache = 0;
  function undoPush(sess, action, table, rowId, before) {
    if (!sess || !sess.trxId) return;
    db.undoLog = db.undoLog || [];
    db.undoLog.push({ trx: sess.trxId, action: action, table: table, rowId: rowId, before: before, ts: Date.now() });
  }
  function undoRollback(sess) {
    if (!sess || !sess.trxId) return;
    var log = db.undoLog || [];
    for (var i = log.length - 1; i >= 0; i--) {
      var e = log[i];
      if (e.trx !== sess.trxId) continue;
      var t = db.tables[e.table];
      if (!t) continue;
      if (e.action === 'insert') {
        t.rows = (t.rows || []).filter(function (r) { return r.id !== e.rowId; });
      } else if (e.action === 'delete' || e.action === 'update') {
        var found = false;
        for (var j = 0; j < (t.rows || []).length; j++) {
          if (t.rows[j].id === e.rowId) { t.rows[j] = e.before; found = true; break; }
        }
        if (!found && e.before) t.rows.push(e.before);
      }
      log.splice(i, 1);
    }
  }
  function undoCommit(sess) {
    if (!sess || !sess.trxId) return;
    db.undoLog = (db.undoLog || []).filter(function (e) { return e.trx !== sess.trxId; });
    if (db.activeTrx) delete db.activeTrx[sess.trxId];
  }
  function visibleRow(sess, row) {
    // READ UNCOMMITTED: all; others: hide rows from concurrent uncommitted trx (simplified)
    if (!sess || isolationLevel === 'READ UNCOMMITTED') return true;
    if (row && row._trx && row._trx !== sess.trxId && db.activeTrx && db.activeTrx[row._trx]) return false;
    return true;
  }

  function emptyDb() { return { v: 5, tables: {}, indexes: {}, views: {}, seq: {}, procedures: {}, trxCounter: 1, rowVersions: {}, undoLog: [], activeTrx: {} }; }

  // ───── Giá trị & ép kiểu SQLite ─────
  function Real(v) { this.v = v; }
  Real.prototype.toJSON = function () { return { $real: this.v }; };
  Real.prototype.valueOf = function () { return this.v; };
  Real.prototype.toString = function () { return fmtReal(this.v); };
  function reviver(k, v) { return v && typeof v === 'object' && !Array.isArray(v) && '$real' in v ? new Real(v.$real) : v; }
  function clone(x) { return copy(x); }
  // Chép sâu trực tiếp (cùng kết quả với JSON.parse(JSON.stringify(x), reviver) nhưng không phải dựng chuỗi): UPDATE/DELETE chép database trước mỗi câu lệnh
  function copy(v) {
    if (v === null || typeof v !== 'object') return typeof v === 'number' && !isFinite(v) ? null : v;
    if (v instanceof Real) return new Real(v.v);
    if (typeof v.toJSON === 'function') return JSON.parse(JSON.stringify(v), reviver);
    var i, out;
    if (Array.isArray(v)) { out = new Array(v.length); for (i = 0; i < v.length; i++) out[i] = v[i] === undefined || typeof v[i] === 'function' ? null : copy(v[i]); return out; }
    if ('$real' in v) return new Real(v.$real);
    var keys = Object.keys(v); out = {};
    for (i = 0; i < keys.length; i++) { var x = v[keys[i]]; if (x !== undefined && typeof x !== 'function') out[keys[i]] = copy(x); }
    return out;
  }
  function mkReal(x) { return (x !== x) ? null : (Number.isInteger(x) ? new Real(x) : x); }
  function isNum(v) { return typeof v === 'number' || v instanceof Real; }
  function isRealV(v) { return v instanceof Real || (typeof v === 'number' && !Number.isInteger(v)); }
  function nv(v) { return v instanceof Real ? v.v : v; }
  function unwrap(v) { return v instanceof Real ? v.v : v; }
  function tclass(v) { return v === null || v === undefined ? 0 : isNum(v) ? 1 : 2; }
  function fail(s, my) { var e = new Error(s); e.name = 'SQLError'; if (my) e.my = my; throw e; }
  // lỗi cú pháp kèm vị trí (chỉ số ký tự trong câu lệnh đã dịch) để lớp báo lỗi MySQL (sqlErrors.js) dựng đoạn "near '...' at line N"
  function synFail(s, pos) { var e = new Error(s); e.name = 'SQLError'; e.syntax = true; e.pos = pos; throw e; }
  function myErr(errno, state, msg) { return { errno: errno, state: state, msg: msg }; }

  function fmtReal(x) {
    if (x === Infinity) return 'Inf';
    if (x === -Infinity) return '-Inf';
    if (x !== 0 && (Math.abs(x) >= 1e15 || Math.abs(x) < 1e-4)) {
      return x.toExponential(14).replace(/\.?0+e/, 'e').replace(/^(-?\d+)e/, '$1.0e').replace(/e([+-])(\d)$/, 'e$10$2');
    }
    var s = String(Number(x.toPrecision(15)));
    return s.indexOf('.') < 0 ? s + '.0' : s;
  }
  function toText(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string') return v;
    if (v instanceof Real) return fmtReal(v.v);
    return Number.isInteger(v) ? String(v) : fmtReal(v);
  }
  var NUM_RE = /^\s*[+-]?(\d+\.?\d*(e[+-]?\d+)?|\.\d+(e[+-]?\d+)?)/i;
  function looksNum(s) {
    var m = NUM_RE.exec(s);
    return !!m && m[0].length === s.replace(/\s+$/, '').length;
  }
  function parseNum(s) {
    var m = NUM_RE.exec(s);
    if (!m) return 0;
    var t = m[0].trim();
    var n = Number.parseFloat(t);
    return /^[+-]?\d+$/.test(t) && Math.abs(n) < 9.3e18 ? n : mkReal(n);
  }
  function toNum(v) { return v === null || v === undefined ? null : typeof v === 'string' ? parseNum(v) : v; }
  function toBool(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string') v = parseNum(v);
    return nv(v) !== 0;
  }
  function nocase(s) { return s.replace(/[A-Z]/g, function (c) { return c.toLowerCase(); }); }
  function cmp(a, b, coll) {
    var ta = tclass(a), tb = tclass(b);
    if (ta !== tb) return ta < tb ? -1 : 1;
    if (ta === 0) return 0;
    if (ta === 1) { var x = nv(a), y = nv(b); return x < y ? -1 : x > y ? 1 : 0; }
    if (coll === 'NOCASE') { a = nocase(a); b = nocase(b); }
    else if (coll === 'RTRIM') { a = a.replace(/ +$/, ''); b = b.replace(/ +$/, ''); }
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function keyOf(v, coll) {
    var c = tclass(v);
    if (c === 0) return 'n';
    if (c === 1) return 'd' + nv(v);
    if (coll === 'NOCASE') return 's' + nocase(v);
    if (coll === 'RTRIM') return 's' + v.replace(/ +$/, '');
    return 's' + v;
  }
  function rowKey(vs) { return vs.map(keyOf).join('\u0001'); }

  function affinity(t) {
    t = String(t || '').toUpperCase();
    if (/INT/.test(t)) return 'I';
    if (/CHAR|CLOB|TEXT|^ENUM__|^SET__/.test(t)) return 'T';
    if (!t || /BLOB/.test(t)) return 'B';
    if (/REAL|FLOA|DOUB/.test(t)) return 'R';
    return 'N';
  }
  function applyAff(v, aff) {
    if (v === null || v === undefined || aff === 'B' || !aff) return v === undefined ? null : v;
    if (aff === 'T') return isNum(v) ? toText(v) : v;
    if (typeof v === 'string') { if (!looksNum(v)) return v; v = parseNum(v); }
    if (aff === 'R') return mkReal(nv(v));
    if (aff === 'I') {
      var x = nv(v);
      return isRealV(v) && Number.isInteger(x) && Math.abs(x) < 9.3e18 ? x : v;
    }
    if (aff === 'N' && isRealV(v)) {
      var xn = nv(v);
      if (Number.isInteger(xn) && Math.abs(xn) < 9.3e18) return xn;
    }
    return v;
  }
  function cmpPair(a, b, affA, affB, coll) {
    if (a === null || b === null) return null;
    if (fullGroupBy) {      // MySQL: số so với chuỗi → so sánh theo số (YEAR(d) != '2006', id = '5'); SQLite thì coi 2 loại khác nhau
      if (isNum(a) && typeof b === 'string') return cmp(a, parseNum(b), coll);
      if (typeof a === 'string' && isNum(b)) return cmp(parseNum(a), b, coll);
    }
    if (affA === 'I' || affA === 'R' || affA === 'N') {
      if ((!affB || affB === 'B') && typeof b === 'string' && looksNum(b)) b = applyAff(b, affA);
    } else if (affB === 'I' || affB === 'R' || affB === 'N') {
      if ((!affA || affA === 'B') && typeof a === 'string' && looksNum(a)) a = applyAff(a, affB);
    } else if (affA === 'T' && (!affB || affB === 'B') && isNum(b)) {
      b = toText(b);
    } else if (affB === 'T' && (!affA || affA === 'B') && isNum(a)) {
      a = toText(a);
    }
    return cmp(a, b, coll);
  }

  // ───── Tokenizer ─────
  var KW = {};
  ('ABORT,ACTION,ADD,AFTER,ALL,ALTER,ALWAYS,AND,AS,ASC,AUTOINCREMENT,BEFORE,BEGIN,BETWEEN,BY,CASCADE,CASE,CAST,CHECK,COLLATE,COLUMN,COMMIT,CONFLICT,CONSTRAINT,CREATE,CROSS,CURRENT_DATE,CURRENT_TIME,CURRENT_TIMESTAMP,DEFAULT,DEFERRABLE,DEFERRED,DELETE,DESC,DISTINCT,DO,DROP,ELSE,END,ESCAPE,EXCEPT,EXCLUSIVE,EXISTS,FAIL,FALSE,FILTER,FIRST,FOLLOWING,FOR,FOREIGN,FROM,FULL,GENERATED,GLOB,GROUP,HAVING,IF,IGNORE,IMMEDIATE,IN,INDEX,INNER,INSERT,INSTEAD,INTERSECT,INTO,IS,ISNULL,JOIN,KEY,LAST,LEFT,LIKE,LIMIT,MATCH,NATURAL,NO,NOT,NOTHING,NOTNULL,NULL,NULLS,OF,OFFSET,ON,OR,ORDER,OTHERS,OUTER,OVER,PARTITION,PRAGMA,PRECEDING,PRIMARY,RAISE,RANGE,RECURSIVE,REFERENCES,REGEXP,REINDEX,RELEASE,RENAME,REPLACE,RESTRICT,RETURNING,RIGHT,RLIKE,ROLLBACK,ROW,ROWS,SAVEPOINT,SELECT,SEPARATOR,SET,TABLE,TEMP,TEMPORARY,THEN,TIES,TO,TRANSACTION,TRIGGER,TRUE,UNBOUNDED,UNION,UNIQUE,UPDATE,USING,VACUUM,VALUES,VIEW,WHEN,WHERE,WINDOW,WITH,WITHOUT').split(',').forEach(function (k) { KW[k] = 1; });

  function tokenize(src) {
    var toks = [];
    try { tokenizeInto(src, toks); }
    catch (e) {
      if (e.name !== 'SQLError') throw e;
      toks.push({ t: 'err', msg: e.message, v: '', p: src.length, e: src.length, ep: e.pos });
      toks.push({ t: 'eof', v: '', p: src.length, e: src.length });
    }
    return toks;
  }
  function tokenizeInto(src, toks) {
    var i = 0, n = src.length, c, st, s;
    while (i < n) {
      c = src[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\v') { i++; continue; }
      if (c === '-' && src[i + 1] === '-') { i += 2; while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') {
        st = i; i += 2;
        while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
        if (i >= n) synFail('unterminated comment', st);
        i += 2; continue;
      }
      st = i;
      if (c === "'") {
        i++; s = '';
        while (i < n) {
          if (src[i] === "'") { if (src[i + 1] === "'") { s += "'"; i += 2; } else break; }
          else { s += src[i++]; }
        }
        if (i >= n) synFail('unrecognized token: "\'"', st);
        i++; toks.push({ t: 'str', v: s, p: st, e: i }); continue;
      }
      if ((c === 'x' || c === 'X') && src[i + 1] === "'") {
        i += 2; s = '';
        while (i < n && src[i] !== "'") s += src[i++];
        if (i >= n) synFail('unterminated blob literal', st);
        i++; toks.push({ t: 'str', v: s, p: st, e: i }); continue;
      }
      if (c === '"' || c === '`') {
        var q = c; i++; s = '';
        while (i < n) {
          if (src[i] === q) { if (src[i + 1] === q) { s += q; i += 2; } else break; }
          else { s += src[i++]; }
        }
        if (i >= n) synFail('unrecognized token: "' + q + '"', st);
        i++; toks.push({ t: 'id', v: s, q: true, dbl: q === '"', p: st, e: i }); continue;
      }
      if (c === '[') {
        i++; s = '';
        while (i < n && src[i] !== ']') s += src[i++];
        if (i >= n) synFail('unrecognized token: "["', st);
        i++; toks.push({ t: 'id', v: s, q: true, dbl: q === '"', p: st, e: i }); continue;
      }
      if (c === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X') && /[0-9a-fA-F]/.test(src[i + 2] || '')) {
        i += 2;
        while (i < n && /[0-9a-fA-F]/.test(src[i])) i++;
        toks.push({ t: 'num', v: parseInt(src.slice(st + 2, i), 16), p: st, e: i }); continue;
      }
      if ((c >= '0' && c <= '9') || (c === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
        var isF = false;
        while (i < n && src[i] >= '0' && src[i] <= '9') i++;
        if (src[i] === '.') { isF = true; i++; while (i < n && src[i] >= '0' && src[i] <= '9') i++; }
        if ((src[i] === 'e' || src[i] === 'E') && ((src[i + 1] >= '0' && src[i + 1] <= '9') || ((src[i + 1] === '+' || src[i + 1] === '-') && src[i + 2] >= '0' && src[i + 2] <= '9'))) {
          isF = true; i++; if (src[i] === '+' || src[i] === '-') i++;
          while (i < n && src[i] >= '0' && src[i] <= '9') i++;
        }
        var raw = src.slice(st, i), num = isF ? mkReal(Number(raw)) : (Math.abs(Number(raw)) < 9.3e18 ? Number(raw) : mkReal(Number(raw)));
        toks.push({ t: 'num', v: num, p: st, e: i }); continue;
      }
      if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c.charCodeAt(0) > 127) {
        while (i < n && ((src[i] >= 'a' && src[i] <= 'z') || (src[i] >= 'A' && src[i] <= 'Z') || (src[i] >= '0' && src[i] <= '9') || src[i] === '_' || src[i] === '$' || src.charCodeAt(i) > 127)) i++;
        var w = src.slice(st, i), u = w.toUpperCase();
        toks.push({ t: KW[u] ? 'kw' : 'id', v: KW[u] ? u : w, raw: w, p: st, e: i }); continue;
      }
      var two = src.slice(i, i + 2);
      if (two === '||' || two === '<=' || two === '>=' || two === '<>' || two === '!=' || two === '==' || two === '<<' || two === '>>') {
        i += 2; toks.push({ t: 'op', v: two, p: st, e: i }); continue;
      }
      if ('().,;+-*/%<>=&|~'.indexOf(c) >= 0) {
        i++; toks.push({ t: 'op', v: c, p: st, e: i }); continue;
      }
      synFail('unrecognized token: "' + c + '"', i);
    }
    toks.push({ t: 'eof', v: '', p: n, e: n });
  }

  // ───── Parser ─────
  function makeParser(src) {
    var toks = tokenize(src), i = 0;
    function peek(k) { return toks[Math.min(i + (k || 0), toks.length - 1)]; }
    function nextTok() { var t = toks[i]; if (t.t === 'err') synFail(t.msg, t.ep); if (i < toks.length - 1) i++; return t; }
    function synErr(t) { t = t || peek(); if (t.t === 'err') synFail(t.msg, t.ep); if (t.t === 'eof') synFail('incomplete input', t.p); synFail('near "' + (t.raw || t.v) + '": syntax error', t.p); }
    function isKw(w, k) { var t = peek(k); return t.t === 'kw' && t.v === w; }
    function isOp(o, k) { var t = peek(k); return t.t === 'op' && t.v === o; }
    function accKw(w) { if (isKw(w)) { nextTok(); return true; } return false; }
    function accOp(o) { if (isOp(o)) { nextTok(); return true; } return false; }
    function expKw(w) { if (!accKw(w)) synErr(); }
    function expOp(o) { if (!accOp(o)) synErr(); }
    function isWord(w, k) { var t = peek(k); return (t.t === 'id' || t.t === 'kw') && !t.q && String(t.raw || t.v).toUpperCase() === w; }
    function accWord(w) { if (isWord(w)) { nextTok(); return true; } return false; }
    function expWord(w) { if (!accWord(w)) synErr(); }
    function pInt() { var t = peek(); if (t.t !== 'num') synErr(); nextTok(); return Math.trunc(Number(t.v)); }
    function skipParens() { var d = 0; do { if (isOp('(')) d++; else if (isOp(')')) d--; nextTok(); } while (d > 0 && peek().t !== 'eof'); }
    function pPartNames() { var r = []; do { r.push(pName()); } while (accOp(',')); return r; }
    // một giá trị trong VALUES LESS THAN / VALUES IN: MAXVALUE hoặc biểu thức (lưu dạng văn bản)
    function pPartItem() {
      if (isWord('MAXVALUE')) { nextTok(); return 'MAXVALUE'; }
      var s0 = peek().p; pExpr();
      return src.slice(s0, peek().p).trim();
    }
    function pPartTuple() {
      if (isOp('(')) { nextTok(); var r = []; do { r.push(pPartItem()); } while (accOp(',')); expOp(')'); return r; }
      return [pPartItem()];
    }
    function pParenExprText() { expOp('('); var s0 = peek().p; pExpr(); var s1 = peek().p; expOp(')'); return src.slice(s0, s1).trim(); }
    function pPartDef() {
      expKw('PARTITION');
      var d = { name: pName() };
      if (accKw('VALUES')) {
        if (accWord('LESS')) {
          expWord('THAN');
          if (isWord('MAXVALUE')) { nextTok(); d.lt = ['MAXVALUE']; }
          else { expOp('('); d.lt = []; do { d.lt.push(pPartItem()); } while (accOp(',')); expOp(')'); }
        } else if (accKw('IN')) {
          expOp('('); d.inn = []; do { d.inn.push(pPartTuple()); } while (accOp(',')); expOp(')');
        } else synErr();
      }
      // ENGINE / COMMENT / DATA DIRECTORY … và danh sách SUBPARTITION: bỏ qua
      while (peek().t !== 'eof' && !isOp(',') && !isOp(')') && !isOp(';')) { if (isOp('(')) skipParens(); else nextTok(); }
      return d;
    }
    function pPartitionSpec() {
      expKw('PARTITION'); expKw('BY');
      var sp = { type: '', linear: false, expr: null, cols: null, parts: [], n: 0 };
      if (accWord('LINEAR')) sp.linear = true;
      if (accKw('RANGE')) sp.type = 'RANGE';
      else if (accWord('LIST')) sp.type = 'LIST';
      else if (accWord('HASH')) sp.type = 'HASH';
      else if (accKw('KEY')) sp.type = 'KEY';
      else synErr();
      if (sp.type === 'HASH') sp.expr = pParenExprText();
      else if (sp.type === 'KEY') {
        if (accWord('ALGORITHM')) { expOp('='); nextTok(); }
        expOp('('); sp.cols = [];
        if (!isOp(')')) { do { sp.cols.push(pName()); } while (accOp(',')); }
        expOp(')');
      } else if (accWord('COLUMNS')) { expOp('('); sp.cols = []; do { sp.cols.push(pName()); } while (accOp(',')); expOp(')'); }
      else sp.expr = pParenExprText();
      if (accWord('PARTITIONS')) sp.n = pInt();
      if (accWord('SUBPARTITION')) { expKw('BY'); accWord('LINEAR'); nextTok(); if (isOp('(')) skipParens(); if (accWord('SUBPARTITIONS')) nextTok(); }
      if (accOp('(')) { do { sp.parts.push(pPartDef()); } while (accOp(',')); expOp(')'); }
      return sp;
    }
    function pName() {
      var t = peek();
      if (t.t === 'id' || t.t === 'kw') { nextTok(); return t.raw || t.v; }
      if (t.t === 'str') { nextTok(); return t.v; }
      synErr();
    }
    function pIdent() {
      var t = peek();
      if (t.t === 'id' || (t.t === 'kw' && !/^(SELECT|FROM|WHERE|GROUP|HAVING|ORDER|LIMIT|OFFSET|UNION|INTERSECT|EXCEPT|JOIN|ON|USING|SET|VALUES|INTO|AND|OR|NOT|IS|IN|BETWEEN|LIKE|CASE|WHEN|THEN|ELSE|END|AS|NULL|TRUE|FALSE|DEFAULT|PRIMARY|UNIQUE|CHECK|FOREIGN|REFERENCES|COLLATE|CAST|EXISTS|RETURNING|CONFLICT|DO|NOTHING)$/.test(t.v))) {
        nextTok(); return t.raw || t.v;
      }
      synErr();
    }
    function pSignedNum() {
      var s = 1;
      if (accOp('-')) s = -1; else accOp('+');
      var t = peek(); if (t.t !== 'num') synErr();
      nextTok();
      return s < 0 ? (t.v instanceof Real ? mkReal(-t.v.v) : -t.v) : t.v;
    }

    function pExpr() { return pOr(); }
    function pOr() {
      var e = pAnd();
      while (accKw('OR')) e = { k: 'or', l: e, r: pAnd() };
      return e;
    }
    function pAnd() {
      var e = pNot();
      while (accKw('AND')) e = { k: 'and', l: e, r: pNot() };
      return e;
    }
    function pNot() {
      if (accKw('NOT')) return { k: 'not', e: pNot() };
      return pEq();
    }
    function pEq() {
      var e = pRel();
      for (;;) {
        if (accOp('=') || accOp('==')) { e = { k: 'cmp', op: '=', l: e, r: pRel() }; continue; }
        if (accOp('!=') || accOp('<>')) { e = { k: 'cmp', op: '!=', l: e, r: pRel() }; continue; }
        if (accKw('ISNULL')) { e = { k: 'isnull', not: false, e: e }; continue; }
        if (accKw('NOTNULL')) { e = { k: 'isnull', not: true, e: e }; continue; }
        if (isKw('NOT') && isKw('NULL', 1)) { nextTok(); nextTok(); e = { k: 'isnull', not: true, e: e }; continue; }
        if (accKw('IS')) {
          var neg = accKw('NOT');
          if (accKw('DISTINCT')) { expKw('FROM'); e = { k: 'is', not: !neg, l: e, r: pRel() }; continue; }
          if (accKw('NULL')) { e = { k: 'isnull', not: neg, e: e }; continue; }
          e = { k: 'is', not: neg, l: e, r: pRel() }; continue;
        }
        var neg2 = false;
        if (isKw('NOT') && (isKw('IN', 1) || isKw('BETWEEN', 1) || isKw('LIKE', 1) || isKw('GLOB', 1) || isKw('REGEXP', 1) || isKw('RLIKE', 1))) { nextTok(); neg2 = true; }
        if (accKw('IN')) {
          if (isOp('(')) {
            nextTok();
            if (isKw('SELECT') || isKw('WITH') || isKw('VALUES')) { var sel = pSelect(); expOp(')'); e = { k: 'in', not: neg2, e: e, sel: sel }; }
            else {
              var list = [];
              if (isOp(')') && fullGroupBy) synErr();       // MySQL: IN () là lỗi cú pháp
              if (!isOp(')')) { do { list.push(pExpr()); } while (accOp(',')); }
              expOp(')'); e = { k: 'in', not: neg2, e: e, list: list };
            }
          } else {
            var tn = pName();
            e = { k: 'in', not: neg2, e: e, sel: { k: 'core', distinct: false, cols: [{ star: true }], from: { k: 'tbl', name: tn } } };
          }
          continue;
        }
        if (accKw('BETWEEN')) {
          var lo = pRel(); expKw('AND'); var hi = pRel();
          e = { k: 'between', not: neg2, e: e, lo: lo, hi: hi }; continue;
        }
        if (accKw('REGEXP') || accKw('RLIKE')) { e = { k: 'like', regex: true, not: neg2, e: e, pat: pRel(), esc: null }; continue; }
        if (accKw('LIKE') || accKw('GLOB')) {
          var isGlob = toks[i - 1].v === 'GLOB';
          var pat = pRel(), esc = accKw('ESCAPE') ? pRel() : null;
          e = { k: 'like', glob: isGlob, not: neg2, e: e, pat: pat, esc: esc }; continue;
        }
        break;
      }
      return e;
    }
    function pRel() {
      var e = pBit();
      while (isOp('<') || isOp('<=') || isOp('>') || isOp('>=')) {
        var op = nextTok().v;
        e = { k: 'cmp', op: op, l: e, r: pBit() };
      }
      return e;
    }
    function pBit() {
      var e = pAdd();
      while (isOp('<<') || isOp('>>') || isOp('&') || isOp('|')) {
        var op = nextTok().v;
        e = { k: 'bin', op: op, l: e, r: pAdd() };
      }
      return e;
    }
    function pAdd() {
      var e = pMul();
      while (isOp('+') || isOp('-')) {
        var op = nextTok().v;
        e = { k: 'bin', op: op, l: e, r: pMul() };
      }
      return e;
    }
    function pMul() {
      var e = pConcat();
      while (isOp('*') || isOp('/') || isOp('%')) {
        var op = nextTok().v;
        e = { k: 'bin', op: op, l: e, r: pConcat() };
      }
      return e;
    }
    function pConcat() {
      var e = pCollate();
      while (accOp('||')) e = { k: 'bin', op: '||', l: e, r: pCollate() };
      return e;
    }
    function pCollate() {
      var e = pUnary();
      while (accKw('COLLATE')) e = { k: 'collate', e: e, c: pName().toUpperCase() };
      return e;
    }
    function pUnary() {
      if (accOp('-')) return { k: 'un', op: '-', e: pUnary() };
      if (accOp('+')) return { k: 'un', op: '+', e: pUnary() };
      if (accOp('~')) return { k: 'un', op: '~', e: pUnary() };
      return pPrim();
    }
    function pPrim() {
      var t = peek();
      if (t.t === 'err') synFail(t.msg, t.ep);
      if (t.t === 'num') { nextTok(); return { k: 'lit', v: t.v }; }
      if (t.t === 'str') { nextTok(); return { k: 'lit', v: t.v }; }
      if (accKw('NULL')) return { k: 'lit', v: null };
      if (accKw('TRUE')) return { k: 'lit', v: 1 };
      if (accKw('FALSE')) return { k: 'lit', v: 0 };
      if (accKw('CURRENT_DATE')) return { k: 'fn', name: 'date', args: [{ k: 'lit', v: 'now' }], distinct: false };
      if (accKw('CURRENT_TIME')) return { k: 'fn', name: 'time', args: [{ k: 'lit', v: 'now' }], distinct: false };
      if (accKw('CURRENT_TIMESTAMP')) return { k: 'fn', name: 'datetime', args: [{ k: 'lit', v: 'now' }], distinct: false };
      if (accKw('CASE')) {
        var base = isKw('WHEN') ? null : pExpr(), whens = [];
        while (accKw('WHEN')) { var w = pExpr(); expKw('THEN'); whens.push([w, pExpr()]); }
        if (!whens.length) synErr();
        var els = accKw('ELSE') ? pExpr() : null;
        expKw('END');
        return { k: 'case', base: base, whens: whens, els: els };
      }
      if (accKw('CAST')) {
        expOp('('); var ce = pExpr(); expKw('AS');
        if (fullGroupBy && !/^(BINARY|CHAR|NCHAR|DATE|DATETIME|DECIMAL|DEC|DOUBLE|FLOAT|JSON|REAL|SIGNED|TIME|UNSIGNED|YEAR)$/i.test(String(peek().raw || peek().v))) synErr();       // MySQL chỉ cho các kiểu này trong CAST
        var tn = ''; while (!isOp(')') && peek().t !== 'eof') tn += (tn ? ' ' : '') + nextTok().v;
        expOp(')'); return { k: 'cast', e: ce, type: tn };
      }
      if (accKw('EXISTS')) {
        expOp('('); var es = pSelect(); expOp(')');
        return { k: 'exists', sel: es };
      }
      if (accOp('(')) {
        if (isKw('SELECT') || isKw('WITH') || isKw('VALUES')) {
          var sub = pSelect(); expOp(')'); return { k: 'sub', sel: sub };
        }
        var e = pExpr();
        if (accOp(',')) {
          var items = [e]; do { items.push(pExpr()); } while (accOp(','));
          expOp(')'); return { k: 'row', items: items };
        }
        expOp(')'); return e;
      }
      if (t.t === 'id' || t.t === 'kw') {
        if ((t.t === 'id' || /^(REPLACE|LEFT|RIGHT|CHAR|DATE|TIME|VALUES)$/i.test(t.v)) && isOp('(', 1)) {
          var fn = (t.raw || t.v).toLowerCase(); nextTok(); nextTok();
          if (fn === 'trim' && fullGroupBy) return pTrim();
          var dist = false, args = [];
          if (accOp('*')) args.push({ k: 'star' });
          else if (!isOp(')')) {
            dist = accKw('DISTINCT');
            do { args.push(pExpr()); } while (accOp(','));
          }
          var order = null, separator = null;
          if (fn === 'group_concat' && fullGroupBy) {
            if (accKw('ORDER')) {
              expKw('BY'); order = [];
              do {
                var oe = pExpr(), dir = accKw('DESC') ? 'DESC' : (accKw('ASC'), 'ASC');
                order.push({ e: oe, dir: dir });
              } while (accOp(','));
            }
            if (accKw('SEPARATOR')) separator = pExpr();
          }
          expOp(')');
          if (isWord('OVER') && (isOp('(', 1) || peek(1).t === 'id')) return pOver(fn, args, dist);
          if (fullGroupBy && WIN_ONLY[fn] === 1) synErr();       // ROW_NUMBER() … bắt buộc có OVER
          return { k: 'fn', name: fn, args: args, distinct: dist, order: order, separator: separator };
        }
        var p1 = pIdent();
        if (accOp('.')) {
          if (accOp('*')) return { k: 'tstar', tbl: p1.toLowerCase() };
          var p2 = pName();
          if (accOp('.')) {
            if (accOp('*')) return { k: 'tstar', tbl: p2.toLowerCase() };
            var p3 = pName();
            return { k: 'col', tbl: p2.toLowerCase(), name: p3.toLowerCase(), orig: p3 };
          }
          return { k: 'col', tbl: p1.toLowerCase(), name: p2.toLowerCase(), orig: p2 };
        }
        return { k: 'col', tbl: null, name: p1.toLowerCase(), orig: p1, dbl: !!t.dbl };
      }
      synErr();
    }

    // TRIM([[BOTH|LEADING|TRAILING] [chuỗi] FROM] s) — dấu '(' đã đọc
    function pTrim() {
      var mode = null, rem = null, e = null;
      if ((isWord('BOTH') || isWord('LEADING') || isWord('TRAILING')) && !isOp(')', 1) && !isOp('.', 1)) mode = nextTok().v.toLowerCase();
      if (!mode || !isKw('FROM')) e = pExpr();
      if (accKw('FROM')) { rem = e; e = pExpr(); }
      else if (mode) synErr();
      else if (accOp(',')) {       // trim(s, chars) kiểu SQLite, giữ như cũ
        var chs = pExpr(); expOp(')'); return { k: 'fn', name: 'trim', args: [e, chs], distinct: false };
      }
      expOp(')');
      if (!mode && !rem) return { k: 'fn', name: 'trim', args: [e], distinct: false };
      return { k: 'fn', name: 'trim_from', args: [e, rem || { k: 'lit', v: ' ' }, { k: 'lit', v: mode || 'both' }], distinct: false };
    }
    function pOver(fn, args, dist) {
      nextTok();                   // OVER
      if (!WIN_ONLY[fn] && !WIN_AGG[fn]) {
        if (AGG[fn]) fail('window agg', myErr(1235, '42000', "This version of MySQL doesn't yet support '" + fn + " as window function'"));
        synErr();
      }
      if (dist) fail('window distinct', myErr(1235, '42000', "This version of MySQL doesn't yet support '<window function>(DISTINCT ..)'"));
      var spec = accOp('(') ? pWindowSpec() : { name: pName().toLowerCase() };
      return { k: 'win', fn: fn, args: args, spec: spec };
    }
    function pOrderList() {
      var out = [];
      do { var oe = pExpr(), dir = accKw('DESC') ? 'DESC' : (accKw('ASC'), 'ASC'); out.push({ e: oe, dir: dir }); } while (accOp(','));
      return out;
    }
    // phần trong ngoặc của OVER (...) / WINDOW w AS (...); dấu '(' đã đọc
    function pWindowSpec() {
      var spec = { ref: null, partition: null, order: null, frame: null };
      if (!isOp(')') && !isWord('PARTITION') && !isWord('ORDER') && !isWord('ROWS') && !isWord('RANGE') && !isWord('GROUPS')) spec.ref = pName().toLowerCase();
      if (accWord('PARTITION')) { expWord('BY'); spec.partition = []; do { spec.partition.push(pExpr()); } while (accOp(',')); }
      if (accWord('ORDER')) { expWord('BY'); spec.order = pOrderList(); }
      if (isWord('GROUPS')) fail('groups', myErr(1235, '42000', "This version of MySQL doesn't yet support 'GROUPS'"));
      var unit = accWord('ROWS') ? 'ROWS' : accWord('RANGE') ? 'RANGE' : null;
      if (unit) {
        var bound = function () {
          if (accWord('CURRENT')) { expWord('ROW'); return { t: 'cur' }; }
          if (isWord('INTERVAL')) fail('interval frame', myErr(1235, '42000', "This version of MySQL doesn't yet support 'RANGE INTERVAL frame'"));
          var x = accWord('UNBOUNDED') ? null : pUnary();
          var dir = accWord('PRECEDING') ? 'pre' : (expWord('FOLLOWING'), 'fol');
          return { t: dir, n: x };
        };
        if (accKw('BETWEEN')) { var lo = bound(); expKw('AND'); spec.frame = { unit: unit, lo: lo, hi: bound() }; }
        else spec.frame = { unit: unit, lo: bound(), hi: { t: 'cur' } };
      }
      expOp(')');
      return spec;
    }
    // bí danh sau bảng: "FROM t window w AS (…)" thì 'window' là mệnh đề, không phải bí danh
    function atWindowClause() { return isWord('WINDOW') && (peek(1).t === 'id' || peek(1).t === 'kw') && isKw('AS', 2) && isOp('(', 3); }
    function pSelect() {
      var ctes = null, rec = false;
      if (accKw('WITH')) {
        rec = accKw('RECURSIVE'); ctes = [];
        do {
          var cn = pName(), cols = null;
          if (accOp('(')) { cols = []; do { cols.push(pName()); } while (accOp(',')); expOp(')'); }
          expKw('AS'); expOp('('); var cs = pSelect(); expOp(')');
          ctes.push({ name: cn.toLowerCase(), cols: cols, sel: cs });
        } while (accOp(','));
      }
      var core = pCompound();
      var ob = null, lim = null, off = null;
      if (accKw('ORDER')) {
        expKw('BY'); ob = [];
        do {
          var oe = pExpr(), dir = accKw('DESC') ? 'DESC' : (accKw('ASC'), 'ASC'), nulls = null;
          if (accKw('NULLS')) { nulls = accKw('FIRST') ? 'FIRST' : (expKw('LAST'), 'LAST'); }
          ob.push({ e: oe, dir: dir, nulls: nulls });
        } while (accOp(','));
      }
      if (accKw('LIMIT')) {
        if (fullGroupBy && peek().t !== 'num' && !isOp('?')) synErr();       // MySQL: LIMIT chỉ nhận số nguyên không âm
        lim = pExpr();
        if (accKw('OFFSET')) off = pExpr();
        else if (accOp(',')) { off = lim; lim = pExpr(); }
      }
      if (!ctes && !ob && !lim) return core;
      // MySQL: FOR UPDATE / LOCK IN SHARE MODE (no-op locking in single-threaded engine)
      if (accKw('FOR')) {
        if (accKw('UPDATE')) { /* FOR UPDATE [NOWAIT|SKIP LOCKED] */ while (accKw('NOWAIT') || accKw('SKIP') || accKw('LOCKED')) {} }
        else if (accKw('SHARE')) { accKw('MODE'); }
      } else if (accKw('LOCK')) { expKw('IN'); expKw('SHARE'); expKw('MODE'); }
      return { k: 'select', ctes: ctes, rec: rec, body: core, order: ob, limit: lim, offset: off };
    }
    // UNION / EXCEPT / INTERSECT, mỗi toán tử nhận thêm ALL (giữ trùng, đếm theo số lần) hoặc DISTINCT (mặc định).
    // MySQL 8.0.31+: INTERSECT ưu tiên cao hơn UNION/EXCEPT (a UNION b INTERSECT c = a UNION (b INTERSECT c)); SQLite: tính tuần tự trái → phải.
    function setOp() {
      var op = nextTok().v;
      if (accKw('ALL')) op += ' ALL'; else accKw('DISTINCT');
      return op;
    }
    function pCompound() {
      var term = fullGroupBy ? pIntersect : pCore, cur = term();
      while (isKw('UNION') || isKw('EXCEPT') || (!fullGroupBy && isKw('INTERSECT'))) {
        var op = setOp();
        cur = { k: 'comp', op: op, l: cur, r: term() };
      }
      return cur;
    }
    function pIntersect() {
      var cur = pCore();
      while (isKw('INTERSECT')) { var op = setOp(); cur = { k: 'comp', op: op, l: cur, r: pCore() }; }
      return cur;
    }
    function pCore() {
      if (isOp('(') && (isKw('SELECT', 1) || isKw('WITH', 1) || isKw('VALUES', 1) || isOp('(', 1))) {      // (SELECT ...) EXCEPT (SELECT ...): MySQL cho bọc từng vế trong ngoặc
        nextTok(); var pin = pSelect(); expOp(')'); return pin;
      }
      if (accKw('VALUES')) {
        var rows = [];
        var isRow = false;
        do { if (isWord('ROW') && isOp('(', 1)) { nextTok(); isRow = true; } expOp('('); var r = []; do { r.push(pExpr()); } while (accOp(',')); expOp(')'); rows.push(r); } while (accOp(','));
        if (rows.some(function (x) { return x.length !== rows[0].length; })) {
          var bad = 1; while (rows[bad].length === rows[0].length) bad++;
          fail('all VALUES must have the same number of terms', myErr(1136, '21S01', "Column count doesn't match value count at row " + (bad + 1)));
        }
        return { k: 'values', rows: rows, row: isRow };
      }
      expKw('SELECT');
      var dist = accKw('DISTINCT'); if (!dist) accKw('ALL');
      var cols = [];
      do {
        var st = peek();
        if (accOp('*')) cols.push({ star: true });
        else {
          var e = pExpr();
          if (e.k === 'tstar') cols.push({ star: true, tbl: e.tbl });
          else {
            var endP = peek().p, alias = null;
            if (accKw('AS')) alias = pName();
            else if ((peek().t === 'id' && !atWindowClause()) || peek().t === 'str') alias = pName();
            var mk = /\/\*@n:([^*]*)\*\/\s*$/.exec(src.slice(Math.max(0, src.lastIndexOf('/*', st.p)), st.p));   // tên cột gốc do lớp MySQL gửi kèm
            cols.push({ star: false, e: e, alias: alias, text: src.slice(st.p, endP).trim(), name: mk ? decodeURIComponent(mk[1]) : undefined });
          }
        }
      } while (accOp(','));
      var from = accKw('FROM') ? pFrom() : null;
      var where = accKw('WHERE') ? pExpr() : null;
      var gb = null, having = null;
      if (accKw('GROUP')) {
        expKw('BY'); gb = [];
        do { gb.push(pExpr()); } while (accOp(','));
      }
      var rollup = false;
      if (gb && isKw('WITH') && isWord('ROLLUP', 1)) { nextTok(); nextTok(); rollup = true; }
      if (accKw('HAVING')) having = pExpr();
      var wins = null;
      if (atWindowClause()) {
        nextTok(); wins = Object.create(null);
        do {
          var wn = pName().toLowerCase(); expKw('AS'); expOp('(');
          if (wins[wn]) fail('duplicate window', myErr(3591, 'HY000', "Window '" + wn + "' is defined twice."));
          wins[wn] = pWindowSpec();
        } while (accOp(','));
      }
      return { k: 'core', distinct: dist, cols: cols, from: from, where: where, group: gb, having: having, rollup: rollup, windows: wins };
    }
    function firstTable(f) { while (f && f.k === 'join') f = f.l; return f && f.name; }
    // DELETE t1[.*][, t2] FROM <bảng nối> …   hoặc   DELETE FROM t1[.*][, t2] USING <bảng nối> …
    function pMultiDelete() {
      var start = i, hasFrom = !!accKw('FROM'), names = [];
      do {
        if (peek().t !== 'id') { i = start; return null; }
        var n = pName(); if (accOp('.') && !accOp('*')) { n = pName(); if (accOp('.')) expOp('*'); }
        names.push(n);
      } while (accOp(','));
      if (hasFrom ? !accKw('USING') : !accKw('FROM')) { i = start; return null; }
      var refs = pFrom();
      return { k: 'delete', multi: true, targets: names, from: refs, where: accKw('WHERE') ? pExpr() : null, table: firstTable(refs) };
    }
    function pFrom() {
      var cur = pJoins(pFactor());
      // MySQL: JOIN ưu tiên cao hơn dấu phẩy (a, b JOIN c ON … → ON không thấy cột của a)
      while (accOp(',')) { cur = { k: 'join', kind: 'CROSS', l: cur, r: fullGroupBy ? pJoins(pFactor()) : pFactor(), on: null, using: null }; if (!fullGroupBy) cur = pJoins(cur); }
      return cur;
    }
    function pJoins(cur) {
      for (;;) {
        if (fullGroupBy && isWord('STRAIGHT_JOIN')) {
          nextTok(); var sr = pFactor(), son = accKw('ON') ? pExpr() : null, su = null;
          if (!son && accKw('USING')) { expOp('('); su = []; do { su.push(pName().toLowerCase()); } while (accOp(',')); expOp(')'); }
          cur = { k: 'join', kind: 'INNER', nat: false, l: cur, r: sr, on: son, using: su };
          continue;
        }
        var nat = accKw('NATURAL'), kind = null;
        if (accKw('LEFT')) { accKw('OUTER'); kind = 'LEFT'; }
        else if (accKw('RIGHT')) { accKw('OUTER'); kind = 'RIGHT'; }
        else if (!fullGroupBy && accKw('FULL')) { accKw('OUTER'); kind = 'FULL'; }      // MySQL không có FULL [OUTER] JOIN
        else if (accKw('INNER')) kind = 'INNER';
        else if (accKw('CROSS')) kind = 'CROSS';
        if (kind || nat || isKw('JOIN')) {
          expKw('JOIN');
          var r = pFactor(), on = null, using = null;
          if (!nat) {
            if (accKw('ON')) on = pExpr();
            else if (accKw('USING')) { expOp('('); using = []; do { using.push(pName().toLowerCase()); } while (accOp(',')); expOp(')'); }
            else if (fullGroupBy && (kind === 'LEFT' || kind === 'RIGHT')) synErr();       // MySQL: LEFT/RIGHT JOIN bắt buộc ON hoặc USING
          }
          cur = { k: 'join', kind: kind || 'INNER', nat: nat, l: cur, r: r, on: on, using: using };
          continue;
        }
        break;
      }
      return cur;
    }
    function pFactor() {
      var node;
      var lateral = isWord('LATERAL') && isOp('(', 1);
      if (lateral) { nextTok(); if (!(isKw('SELECT', 1) || isKw('WITH', 1) || isKw('VALUES', 1) || isOp('(', 1))) synErr(); }
      if (accOp('(')) {
        if (isKw('SELECT') || isKw('WITH') || isKw('VALUES')) { var sel = pSelect(); expOp(')'); node = { k: 'subtbl', sel: sel, alias: null, lateral: lateral }; }
        else { node = pFrom(); expOp(')'); return node; }
      } else {
        var name = pName(), schemaName = null;
        if (accOp('.')) { schemaName = name; name = pName(); }
        node = { k: 'tbl', name: name, alias: null, schema: schemaName };
        if (isKw('PARTITION') && isOp('(', 1)) { nextTok(); nextTok(); node.parts = pPartNames(); expOp(')'); }
      }
      if (accKw('AS')) node.alias = pName();
      else if (fullGroupBy && isKw('FULL')) node.alias = String(nextTok().v);        // MySQL: FULL chỉ là bí danh (a FULL JOIN b = INNER JOIN)
      else if (peek().t === 'id' && !atWindowClause() && !(fullGroupBy && isWord('STRAIGHT_JOIN'))) node.alias = pName();
      if (node.k === 'subtbl' && node.alias && accOp('(')) { node.colNames = []; do { node.colNames.push(pName()); } while (accOp(',')); expOp(')'); }
      if (node.k === 'subtbl' && !node.alias) fail('every derived table must have its own alias', myErr(1248, '42000', 'Every derived table must have its own alias'));
      return node;
    }

    function pOnConflict() {
      if (accKw('OR')) {
        if (accKw('ABORT')) return 'ABORT'; if (accKw('FAIL')) return 'FAIL';
        if (accKw('IGNORE')) return 'IGNORE'; if (accKw('REPLACE')) return 'REPLACE';
        if (accKw('ROLLBACK')) return 'ROLLBACK'; synErr();
      }
      return 'ABORT';
    }
    function pReturning() {
      if (!accKw('RETURNING')) return null;
      var out = [];
      do {
        var st = peek();
        if (accOp('*')) out.push({ star: true });
        else {
          var e = pExpr(), endP = peek().p, alias = null;
          if (accKw('AS')) alias = pName();
          else if (peek().t === 'id' || peek().t === 'str') alias = pName();
          out.push({ star: false, e: e, alias: alias, text: src.slice(st.p, endP).trim() });
        }
      } while (accOp(','));
      return out;
    }
    function pStatement() {
      if (accWord('EXPLAIN')) {
        if (isWord('ANALYZE')) fail('explain analyze', myErr(1235, '42000', "This version of MySQL doesn't yet support 'EXPLAIN ANALYZE'"));
        if (isWord('FORMAT') && isOp('=', 1)) { nextTok(); nextTok(); if (!/^traditional$/i.test(pName())) fail('explain format', myErr(1235, '42000', "This version of MySQL doesn't yet support 'EXPLAIN FORMAT other than TRADITIONAL'")); }
        if (!(isKw('SELECT') || isKw('WITH') || isOp('(') || isKw('INSERT') || isKw('REPLACE') || isKw('UPDATE') || isKw('DELETE'))) synErr();
        return { k: 'explain', stmt: pStatement() };
      }
      if (isKw('SELECT') || isKw('WITH') || isKw('VALUES') || (isOp('(') && (isKw('SELECT', 1) || isKw('WITH', 1) || isOp('(', 1)))) return pSelect();
      if (accKw('CREATE')) {
        var temp = accKw('TEMP') || accKw('TEMPORARY');
        if (accKw('TABLE')) {
          var ifn = false; if (accKw('IF')) { expKw('NOT'); expKw('EXISTS'); ifn = true; }
          var tn = pName(); if (accOp('.')) tn = pName();
          if (accKw('AS')) return { k: 'createTableAs', name: tn, ifNot: ifn, sel: pSelect() };
          expOp('(');
          var cols = [], pk = [], uniques = [], checks = [], fks = [];
          do {
            var cname = accKw('CONSTRAINT') && !isKw('FOREIGN') && !isKw('PRIMARY') && !isKw('UNIQUE') && !isKw('CHECK') ? pName() : null;
            if (accKw('PRIMARY')) {
              expKw('KEY'); expOp('(');
              do { pk.push(pName()); accKw('ASC') || accKw('DESC'); } while (accOp(','));
              expOp(')'); skipConflict();
            } else if (accKw('UNIQUE')) {
              expOp('('); var u = []; do { u.push(pName()); accKw('ASC') || accKw('DESC'); } while (accOp(','));
              expOp(')'); uniques.push(u); skipConflict();
            } else if (accKw('CHECK')) {
              expOp('('); checks.push(pExpr()); expOp(')');
            } else if (accKw('FOREIGN')) {
              expKw('KEY'); if (!isOp('(')) pName();
              var fcols = pNameList(); expKw('REFERENCES');
              fks.push(pRef(cname, fcols));
            } else {
              var cn = pName(), ctype = '';
              while (peek().t !== 'eof' && !isOp(',') && !isOp(')') && !/^(CONSTRAINT|PRIMARY|NOT|NULL|UNIQUE|CHECK|DEFAULT|COLLATE|REFERENCES|GENERATED)$/i.test(peek().v)) {
                if (accOp('(')) { ctype += '('; while (!isOp(')') && peek().t !== 'eof') ctype += nextTok().v; expOp(')'); ctype += ')'; }
                else ctype += (ctype ? ' ' : '') + nextTok().v;
              }
              var col = { name: cn, type: ctype || '', notNull: false, primary: false, unique: false, ai: false, dflt: null, collate: 'BINARY', checks: [] };
              for (;;) {
                if (accKw('CONSTRAINT')) { pName(); continue; }
                if (accKw('PRIMARY')) { expKw('KEY'); accKw('ASC') || accKw('DESC'); skipConflict(); col.primary = true; if (accKw('AUTOINCREMENT')) col.ai = true; pk.push(cn); continue; }
                if (accKw('AUTOINCREMENT')) { col.auto = true; continue; }
                if (accKw('NOT')) { expKw('NULL'); skipConflict(); col.notNull = true; continue; }
                if (accKw('NULL')) { continue; }
                if (accKw('UNIQUE')) { skipConflict(); col.unique = true; continue; }
                if (accKw('CHECK')) { expOp('('); col.checks.push(pExpr()); expOp(')'); continue; }
                if (accKw('COLLATE')) { col.collate = pName().toUpperCase(); continue; }
                if (accKw('DEFAULT')) {
                  var dst = peek();
                  if (accOp('(')) { var d = 1, de = -1; nextTok(); while (d > 0 && peek().t !== 'eof') { if (isOp('(')) d++; else if (isOp(')')) { d--; de = peek().p; } nextTok(); } col.dflt = src.slice(dst.p + 1, de >= 0 ? de : peek().p - 1).trim(); }
                  else { var de = pPrimOrSigned(); col.dflt = src.slice(dst.p, peek().p); }
                  continue;
                }
                if (accKw('REFERENCES')) { fks.push(pRef(null, [cn])); continue; }
                break;
              }
              cols.push(col);
            }
          } while (accOp(','));
          expOp(')');
          if (accKw('WITHOUT')) expKw('ROWID');
          var part = isKw('PARTITION') ? pPartitionSpec() : null;
          return { k: 'createTable', name: tn, ifNot: ifn, cols: cols, pk: pk, uniques: uniques, checks: checks, fks: fks, part: part };
        }
        var uniq = accKw('UNIQUE');
        if (accKw('INDEX')) {
          var ifn2 = false; if (accKw('IF')) { expKw('NOT'); expKw('EXISTS'); ifn2 = true; }
          var ix = pName(); if (accOp('.')) ix = pName();
          expKw('ON'); var itbl = pName(); expOp('(');
          var icols = []; do { icols.push(pName()); accKw('ASC') || accKw('DESC'); } while (accOp(','));
          expOp(')');
          return { k: 'createIndex', name: ix, table: itbl, cols: icols, unique: uniq, ifNot: ifn2 };
        }
        if (accKw('VIEW')) {
          var ifn3 = false; if (accKw('IF')) { expKw('NOT'); expKw('EXISTS'); ifn3 = true; }
          var vn = pName(), vcols = null;
          if (accOp('(')) { vcols = []; do { vcols.push(pName()); } while (accOp(',')); expOp(')'); }
          expKw('AS'); var vst = peek(), vsel = pSelect();
          return { k: 'createView', name: vn, cols: vcols, ifNot: ifn3, sel: vsel, selText: src.slice(vst.p, peek().p).trim() };
        }
        if (accKw('PROCEDURE') || accKw('FUNCTION')) {
          var isFunc = true; // last matched — re-check: FUNCTION vs PROCEDURE
          // actually accKw consumed one; detect by checking we need isFunc flag differently
          var ifnP = false; if (accKw('IF')) { expKw('NOT'); expKw('EXISTS'); ifnP = true; }
          var pn = pName();
          var params = [];
          expOp('(');
          if (!isOp(')')) {
            do {
              var mode = 'IN';
              if (accKw('IN')) mode = 'IN'; else if (accKw('OUT')) mode = 'OUT'; else if (accKw('INOUT')) mode = 'INOUT';
              var pnm = pName();
              var pty = '';
              while (peek().t !== 'eof' && !isOp(',') && !isOp(')')) pty += (pty ? ' ' : '') + nextTok().v;
              params.push({ mode: mode, name: pnm, type: pty });
            } while (accOp(','));
          }
          expOp(')');
          var retType = null;
          if (accKw('RETURNS')) {
            retType = '';
            while (peek().t !== 'eof' && !isKw('BEGIN') && !isKw('DETERMINISTIC') && !isKw('COMMENT') && !isOp(';'))
              retType += (retType ? ' ' : '') + nextTok().v;
          }
          while (accKw('DETERMINISTIC') || accKw('COMMENT') || accKw('LANGUAGE') || accKw('SQL')) {
            if (isOp('=')) nextTok();
            else if (peek().t === 'str' || peek().t === 'id') nextTok();
          }
          // body: BEGIN ... END or single statement
          var bodyStart = peek(), bodyText = '', depth = 0;
          if (accKw('BEGIN')) {
            depth = 1; bodyText = 'BEGIN ';
            while (depth > 0 && peek().t !== 'eof') {
              var t = nextTok();
              var v = String(t.v || t.raw || '').toUpperCase();
              if (v === 'BEGIN') depth++;
              else if (v === 'END') depth--;
              bodyText += (t.raw != null ? t.raw : t.v) + ' ';
            }
          } else {
            // read until semicolon handled by outer
            while (peek().t !== 'eof' && !isOp(';')) bodyText += nextTok().v + ' ';
          }
          return { k: 'createProc', name: pn, params: params, body: bodyText.trim(), ifNot: ifnP, returns: retType };
        }
        synErr();
      }
      if (accKw('CALL')) {
        var cpn = pName();
        var cargs = [];
        if (accOp('(')) {
          if (!isOp(')')) { do { cargs.push(pExpr()); } while (accOp(',')); }
          expOp(')');
        }
        return { k: 'callProc', name: cpn, args: cargs };
      }
      if (accKw('DROP')) {
        var kind = accKw('TABLE') ? 'table' : accKw('INDEX') ? 'index' : accKw('VIEW') ? 'view' : synErr();
        var ife = false; if (accKw('IF')) { expKw('EXISTS'); ife = true; }
        var dn = pName(); if (accOp('.')) dn = pName();
        var also = [];
        while (kind === 'table' && accOp(',')) { var dn2 = pName(); if (accOp('.')) dn2 = pName(); also.push(dn2); }   // DROP TABLE a, b, c
        return { k: 'drop', kind: kind, name: dn, ifExists: ife, also: also };
      }
      if (accKw('ALTER')) {
        expKw('TABLE'); var at = pName();
        if (isKw('PARTITION') && isKw('BY', 1)) return { k: 'alterPart', table: at, op: 'repartition', spec: pPartitionSpec() };
        if (isKw('ADD') && isKw('PARTITION', 1)) {
          nextTok(); nextTok();
          var pa = { k: 'alterPart', table: at, op: 'add', defs: [], n: 0 };
          if (accWord('PARTITIONS')) pa.n = pInt(); else { expOp('('); do { pa.defs.push(pPartDef()); } while (accOp(',')); expOp(')'); }
          return pa;
        }
        if (isKw('DROP') && isKw('PARTITION', 1)) { nextTok(); nextTok(); return { k: 'alterPart', table: at, op: 'drop', names: pPartNames() }; }
        if (isWord('TRUNCATE') && isKw('PARTITION', 1)) {
          nextTok(); nextTok();
          var tr = { k: 'alterPart', table: at, op: 'truncate', names: [], all: false };
          if (accKw('ALL')) tr.all = true; else tr.names = pPartNames();
          return tr;
        }
        if (isWord('COALESCE') && isKw('PARTITION', 1)) { nextTok(); nextTok(); return { k: 'alterPart', table: at, op: 'coalesce', n: pInt() }; }
        if (isWord('REORGANIZE') && isKw('PARTITION', 1)) {
          nextTok(); nextTok();
          var ro = { k: 'alterPart', table: at, op: 'reorganize', names: pPartNames(), defs: [] };
          expKw('INTO'); expOp('('); do { ro.defs.push(pPartDef()); } while (accOp(',')); expOp(')');
          return ro;
        }
        if (isWord('REMOVE') && isWord('PARTITIONING', 1)) { nextTok(); nextTok(); return { k: 'alterPart', table: at, op: 'remove' }; }
        if (isWord('EXCHANGE') && isKw('PARTITION', 1)) {
          nextTok(); nextTok();
          var ex = { k: 'alterPart', table: at, op: 'exchange', name: pName(), validate: true };
          expKw('WITH'); expKw('TABLE'); ex.table2 = pName(); if (accOp('.')) ex.table2 = pName();
          if (accKw('WITHOUT')) { expWord('VALIDATION'); ex.validate = false; } else if (accKw('WITH')) expWord('VALIDATION');
          return ex;
        }
        if ((isWord('ANALYZE') || isKw('CHECK') || isWord('OPTIMIZE') || isWord('REBUILD') || isWord('REPAIR')) && isKw('PARTITION', 1)) {
          nextTok(); nextTok();
          var no = { k: 'alterPart', table: at, op: 'noop', names: null };
          if (!accKw('ALL')) no.names = pPartNames();
          return no;
        }
        if (accKw('RENAME')) {
          if (accKw('TO')) return { k: 'alterRename', table: at, to: pName() };
          accKw('COLUMN'); var oc = pName(); expKw('TO'); return { k: 'alterRenameCol', table: at, old: oc, to: pName() };
        }
        if (accKw('ADD')) {
          var an = accKw('CONSTRAINT') && !isKw('FOREIGN') ? pName() : null;
          if (accKw('FOREIGN')) {
            expKw('KEY'); if (!isOp('(')) pName();
            var acols = pNameList(); expKw('REFERENCES');
            return { k: 'alterAddFk', table: at, fk: pRef(an, acols) };
          }
          accKw('COLUMN');
          var cn2 = pName(), ctype2 = '';
          while (peek().t !== 'eof' && !isOp(';') && !/^(PRIMARY|NOT|NULL|UNIQUE|CHECK|DEFAULT|COLLATE|REFERENCES)$/i.test(peek().v)) {
            if (accOp('(')) { ctype2 += '('; while (!isOp(')') && peek().t !== 'eof') ctype2 += nextTok().v; expOp(')'); ctype2 += ')'; }
            else ctype2 += (ctype2 ? ' ' : '') + nextTok().v;
          }
          var col2 = { name: cn2, type: ctype2 || '', notNull: false, primary: false, unique: false, ai: false, dflt: null, collate: 'BINARY', checks: [] };
          for (;;) {
            if (accKw('AUTOINCREMENT')) { col2.auto = true; continue; }
            if (accKw('NOT')) { expKw('NULL'); skipConflict(); col2.notNull = true; continue; }
            if (accKw('NULL')) continue;
            if (accKw('DEFAULT')) { var dst2 = peek(); if (accOp('(')) { var d2 = 1, d2e = -1; nextTok(); while (d2 > 0 && peek().t !== 'eof') { if (isOp('(')) d2++; else if (isOp(')')) { d2--; d2e = peek().p; } nextTok(); } col2.dflt = src.slice(dst2.p + 1, d2e >= 0 ? d2e : peek().p - 1).trim(); } else { pPrimOrSigned(); col2.dflt = src.slice(dst2.p, peek().p); } continue; }
            if (accKw('COLLATE')) { col2.collate = pName().toUpperCase(); continue; }
            if (accKw('CHECK')) { expOp('('); col2.checks.push(pExpr()); expOp(')'); continue; }
            break;
          }
          return { k: 'alterAddCol', table: at, col: col2 };
        }
        if (isWord('MODIFY') || isWord('CHANGE')) {
          var isChange = isWord('CHANGE'); nextTok(); accKw('COLUMN');
          var oldName = pName(), newName = isChange ? pName() : oldName, mt = '';
          while (peek().t !== 'eof' && !isOp(';') && !/^(PRIMARY|NOT|NULL|UNIQUE|CHECK|DEFAULT|COLLATE|REFERENCES|AFTER|FIRST|COMMENT)$/i.test(String(peek().raw || peek().v)) && !isWord('AUTO_INCREMENT') && !isWord('AUTOINCREMENT') && !isWord('UNSIGNED') && !isWord('ZEROFILL')) {
            if (accOp('(')) { mt += '('; while (!isOp(')') && peek().t !== 'eof') mt += nextTok().v; expOp(')'); mt += ')'; }
            else mt += (mt ? ' ' : '') + nextTok().v;
          }
          var mc = { name: newName, type: mt, notNull: false, primary: false, unique: false, ai: false, dflt: null, collate: 'BINARY', checks: [] };
          for (;;) {
            if (accWord('AUTO_INCREMENT') || accKw('AUTOINCREMENT')) { mc.auto = true; continue; }
            if (accWord('UNSIGNED') || accWord('ZEROFILL')) continue;
            if (accKw('NOT')) { expKw('NULL'); mc.notNull = true; continue; }
            if (accKw('NULL')) continue;
            if (accKw('DEFAULT')) { var mds = peek(); if (accOp('(')) { var md = 1, mde = -1; nextTok(); while (md > 0 && peek().t !== 'eof') { if (isOp('(')) md++; else if (isOp(')')) { md--; mde = peek().p; } nextTok(); } mc.dflt = src.slice(mds.p + 1, mde >= 0 ? mde : peek().p - 1).trim(); } else { pPrimOrSigned(); mc.dflt = src.slice(mds.p, peek().p); } continue; }
            if (accKw('COLLATE')) { mc.collate = pName().toUpperCase(); continue; }
            if (accKw('CHECK')) { expOp('('); mc.checks.push(pExpr()); expOp(')'); continue; }
            if (accWord('COMMENT')) { nextTok(); continue; }
            if (accWord('FIRST')) continue;
            if (accWord('AFTER')) { pName(); continue; }
            break;
          }
          return { k: 'alterModify', table: at, old: oldName, col: mc };
        }
        if (accKw('DROP')) {
          if (accKw('FOREIGN')) { expKw('KEY'); return { k: 'alterDropFk', table: at, name: pName() }; }
          accKw('COLUMN'); return { k: 'alterDropCol', table: at, col: pName() };
        }
        synErr();
      }
      if (accKw('INSERT') || accKw('REPLACE')) {
        var act = toks[i - 1].v === 'REPLACE' ? 'REPLACE' : pOnConflict();
        accKw('INTO'); var it = pName(); if (accOp('.')) it = pName();   // MySQL cho phép bỏ INTO: INSERT Product (...) VALUES (...)
        var icols = null;
        if (accOp('(')) { icols = []; do { icols.push(pName()); } while (accOp(',')); expOp(')'); }
        var rows = null, sel = null, defVals = false;
        if (accKw('DEFAULT')) { expKw('VALUES'); defVals = true; }
        else if (accKw('VALUES')) {
          rows = [];
          do { if (isWord('ROW') && isOp('(', 1)) nextTok(); expOp('('); var r = []; do { r.push(pExpr()); } while (accOp(',')); expOp(')'); rows.push(r); } while (accOp(','));
        } else if (accKw('SET')) {      // MySQL: INSERT t SET a = 1, b = 2
          icols = []; var one = [];
          do { icols.push(pName()); expOp('='); one.push(pExpr()); } while (accOp(','));
          rows = [one];
        } else { sel = pSelect(); }
        var upserts = [];
        while (accKw('ON')) {
          expKw('CONFLICT');
          var target = null;
          if (accOp('(')) { target = []; do { target.push(pName().toLowerCase()); } while (accOp(',')); expOp(')'); }
          expKw('DO');
          if (accKw('NOTHING')) upserts.push({ target: target, act: 'NOTHING' });
          else {
            expKw('UPDATE'); expKw('SET'); var sets = [];
            do { var sc = pName(); expOp('='); sets.push({ col: sc, e: pExpr() }); } while (accOp(','));
            var uw = accKw('WHERE') ? pExpr() : null;
            upserts.push({ target: target, act: 'UPDATE', sets: sets, where: uw });
          }
        }
        return { k: 'insert', act: act, table: it, cols: icols, rows: rows, sel: sel, defVals: defVals, upserts: upserts, ret: pReturning() };
      }
      if (accKw('UPDATE')) {
        var uact = pOnConflict();
        if (fullGroupBy) {
          var um = i, urefs = pFrom();
          if (urefs.k !== 'tbl') {
            expKw('SET'); var msets = [];
            do { var mc = pName(), mt = null; if (accOp('.')) { mt = mc; mc = pName(); } expOp('='); msets.push({ tbl: mt, col: mc, e: pExpr() }); } while (accOp(','));
            return { k: 'update', multi: true, act: uact, from: urefs, sets: msets, where: accKw('WHERE') ? pExpr() : null, table: firstTable(urefs) };
          }
          i = um;
        }
        var ut = pName(); if (accOp('.')) ut = pName();
        var ual = accKw('AS') ? pName() : (peek().t === 'id' && !isKw('SET') ? pName() : null);
        expKw('SET'); var sets2 = [];
        do {
          var sc2 = pName();
          if (fullGroupBy && accOp('.')) {       // MySQL: SET bảng.cột / bí_danh.cột
            var sq = sc2; sc2 = pName();
            if (sq.toLowerCase() !== (ual || ut).toLowerCase()) fail('Unknown column', myErr(1054, '42S22', "Unknown column '" + sq + '.' + sc2 + "' in 'field list'"));
          }
          expOp('='); sets2.push({ col: sc2, e: pExpr() });
        } while (accOp(','));
        var ufrom = accKw('FROM') ? pFrom() : null;
        var uw2 = accKw('WHERE') ? pExpr() : null;
        return { k: 'update', act: uact, table: ut, alias: ual, sets: sets2, from: ufrom, where: uw2, ret: pReturning() };
      }
      if (accKw('DELETE')) {
        if (fullGroupBy) { var md = pMultiDelete(); if (md) return md; }
        expKw('FROM'); var dt = pName(); if (accOp('.')) dt = pName();
        var dal = accKw('AS') ? pName() : (peek().t === 'id' ? pName() : null);
        var dw = accKw('WHERE') ? pExpr() : null;
        return { k: 'delete', table: dt, alias: dal, where: dw, ret: pReturning() };
      }
      if (accKw('BEGIN')) { accKw('DEFERRED') || accKw('IMMEDIATE') || accKw('EXCLUSIVE'); accKw('TRANSACTION'); return { k: 'begin' }; }
      if (accKw('COMMIT') || accKw('END')) { accKw('TRANSACTION'); return { k: 'commit' }; }
      if (accKw('ROLLBACK')) {
        accKw('TRANSACTION');
        if (accKw('TO')) { accKw('SAVEPOINT'); return { k: 'rollbackTo', name: pName() }; }
        return { k: 'rollback' };
      }
      if (accKw('SAVEPOINT')) return { k: 'savepoint', name: pName() };
      if (accKw('RELEASE')) { accKw('SAVEPOINT'); return { k: 'release', name: pName() }; }
      if (accKw('SET')) {
        if (accKw('SESSION') || accKw('GLOBAL') || accKw('LOCAL')) { /* scope */ }
        if (accKw('TRANSACTION')) {
          if (accKw('ISOLATION')) {
            expKw('LEVEL');
            var lvl;
            if (accKw('REPEATABLE')) { expKw('READ'); lvl = 'REPEATABLE READ'; }
            else if (accKw('READ')) {
              if (accKw('COMMITTED')) lvl = 'READ COMMITTED';
              else if (accKw('UNCOMMITTED')) lvl = 'READ UNCOMMITTED';
              else synErr();
            } else if (accKw('SERIALIZABLE')) lvl = 'SERIALIZABLE';
            else synErr();
            return { k: 'setIsolation', level: lvl };
          }
          if (accKw('READ')) { accKw('ONLY') || accKw('WRITE'); return { k: 'noop' }; }
          return { k: 'noop' };
        }
        var left = pName();
        if (accOp('=')) {
          var val = pExpr();
          return { k: 'setVar', name: left, value: val };
        }
        return { k: 'noop' };
      }
      if (accKw('START')) {
        expKw('TRANSACTION');
        while (accKw('READ') || accKw('WITH') || accKw('CONSISTENT') || accKw('SNAPSHOT') || accKw('ONLY') || accKw('WRITE')) { }
        return { k: 'begin' };
      }
      if (accKw('LOCK')) {
        while (peek().t !== 'eof' && !isOp(';')) nextTok();
        return { k: 'noop' };
      }
      if (accKw('UNLOCK')) {
        accKw('TABLES');
        return { k: 'noop' };
      }
      if (accKw('PRAGMA')) {
        var pn = pName().toLowerCase(), parg = null;
        if (accOp('(')) { parg = pName(); expOp(')'); }
        else if (accOp('=')) { parg = pName(); }
        return { k: 'pragma', name: pn, arg: parg };
      }
      synErr();
    }
    function skipConflict() { if (accKw('ON')) { expKw('CONFLICT'); nextTok(); } }
    function pNameList() { var l = []; expOp('('); do { l.push(pName()); } while (accOp(',')); expOp(')'); return l; }
    function pRef(name, cols) {
      var fk = { name: name, cols: cols, ref: pName(), refCols: null, onDelete: 'RESTRICT', onUpdate: 'RESTRICT' };
      if (accOp('.')) fk.ref = pName();
      if (isOp('(')) fk.refCols = pNameList();
      while (accKw('ON')) {
        var ev2 = String(nextTok().v).toUpperCase() === 'DELETE' ? 'onDelete' : 'onUpdate';
        var w = String(nextTok().v).toUpperCase();
        if (w === 'SET' || w === 'NO') w += ' ' + String(nextTok().v).toUpperCase();
        fk[ev2] = w;
      }
      return fk;
    }
    function pPrimOrSigned() { if (isOp('-') || isOp('+')) return pSignedNum(); return pPrim(); }
    function next() {
      while (accOp(';')) { }
      if (peek().t === 'eof') return null;
      var st = peek(), node = pStatement();
      node.src = src.slice(st.p, peek().p).trim();
      if (!isOp(';') && peek().t !== 'eof') synErr();
      return node;
    }
    return { next: next, expr: function () { var e = pExpr(); if (peek().t !== 'eof') synErr(); return e; } };
  }
  function parseExprText(s) { return makeParser(s).expr(); }

  // ───── Evaluator ─────
  var AGG = { count: 1, sum: 1, total: 1, avg: 1, min: 1, max: 1, group_concat: 1 }, lastCol = null;
  function isAggCall(n) { return n && n.k === 'fn' && AGG[n.name] === 1 && !((n.name === 'min' || n.name === 'max') && n.args.length > 1); }
  function kids(n) {
    switch (n.k) {
      case 'or': case 'and': case 'cmp': case 'bin': case 'is': return [n.l, n.r];
      case 'not': case 'isnull': case 'un': case 'collate': case 'cast': return [n.e];
      case 'between': return [n.e, n.lo, n.hi];
      case 'in': return [n.e].concat(n.list || []);
      case 'like': return n.esc ? [n.e, n.pat, n.esc] : [n.e, n.pat];
      case 'case': var a = n.base ? [n.base] : []; n.whens.forEach(function (w) { a.push(w[0], w[1]); }); if (n.els) a.push(n.els); return a;
      case 'fn': return n.args;
      case 'row': return n.items;
      case 'win': return n.args.concat(n.spec.partition || [], (n.spec.order || []).map(function (o) { return o.e; }));
    }
    return [];
  }
  function hasAgg(n) { if (!n) return false; if (isAggCall(n)) return true; return kids(n).some(hasAgg); }
  function inner(n) { while (n && n.k === 'collate') n = n.e; return n; }
  function collOf(n) { return n && n.k === 'collate' ? n.c : null; }

  function lookupCol(node, env) {
    if (node._ce === env.cols) { lastCol = env.cols[node._ci]; return env.vals[node._ci]; }
    var name = node.name, tbl = node.tbl;
    for (var e = env, d = 0; e; e = e.parent, d++) {
      var cols = e.cols, found = -1, i, cc;
      for (i = 0; i < cols.length; i++) {
        cc = cols[i];
        if (cc.n !== name) continue;
        if (tbl && cc.t !== tbl) continue;
        if (!tbl && cc.hu) continue;
        if (found >= 0) fail('ambiguous column name: ' + (tbl ? tbl + '.' : '') + node.orig);
        found = i;
      }
      if (found < 0 && !tbl && (name === 'oid' || name === '_rowid_')) {
        for (i = 0; i < cols.length; i++) if (cols[i].n === 'rowid') { found = i; break; }
      }
      if (found >= 0) {
        if (d > 0) corrFlag = true; else { node._ce = e.cols; node._ci = found; }
        lastCol = cols[found];
        return e.vals[found];
      }
    }
    return undefined;
  }
  // ───── Tối ưu: hash join, chỉ mục cho truy vấn con tương quan / EXISTS ─────
  // Chỉ áp dụng cho điều kiện gồm cột / hằng / + - * / so sánh / AND / OR và khoá cùng kiểu (toàn số hoặc toàn chuỗi); trường hợp khác chạy vòng lặp như cũ.
  var readOnly = false, dataVersion = 0;
  function simpleExpr(n, ok) {
    if (!n) return false;
    if (n.k === 'lit') return true;
    if (n.k === 'col') return ok(n);
    if (n.k === 'bin') return (n.op === '+' || n.op === '-' || n.op === '*') && simpleExpr(n.l, ok) && simpleExpr(n.r, ok);
    if (n.k === 'cmp' || n.k === 'and' || n.k === 'or') return simpleExpr(n.l, ok) && simpleExpr(n.r, ok);
    return false;
  }
  function splitBy(n, k, out) { if (n.k === k) { splitBy(n.l, k, out); splitBy(n.r, k, out); } else out.push(n); return out; }
  function colOf(e, cols) { return e.k === 'col' ? cols[resolveSrc(e, cols)] || null : null; }
  // Thông tin để tạo khoá của phép so sánh a = b (cùng quy tắc so sánh chuỗi với cmpPair). ca / cb = cột nếu vế đó là một cột.
  function keySpec(ca, cb) {
    function num(c) { return !!c && (c.aff === 'I' || c.aff === 'R' || c.aff === 'N'); }
    return { cls: 0, coll: (ca && ca.collate) || (cb && cb.collate) || 'BINARY', str: !!(ca && cb) && num(ca) === num(cb) };
  }
  // undefined = không dùng khoá được (lẫn số với chuỗi…); null = giá trị NULL, không khớp dòng nào
  function hashKey(spec, v) {
    if (v === null) return null;
    var t = tclass(v);
    if (!t || (spec.cls && spec.cls !== t) || (t === 2 && !spec.str)) return undefined;
    spec.cls = t;
    return keyOf(v, spec.coll);
  }
  function addTo(map, k, i) { var list = map.get(k); if (list) list.push(i); else map.set(k, [i]); }
  // Trả về với mỗi dòng trái danh sách chỉ số dòng phải cần xét (giữ nguyên thứ tự), hoặc null nếu không dùng được hash.
  // fromWhere: điều kiện lấy từ WHERE của phép nối bằng dấu phẩy, cột của bảng chưa nối tới đã được kiểm tra ở commaHint.
  function hashCandidates(on, cols, L, R, outerEnv, scope, fromWhere) {
    if (!fromWhere && !simpleExpr(on, function (c) { return resolveSrc(c, cols) >= 0; })) return null;
    var nl = L.cols.length, eq = splitBy(on, 'and', []);
    function side(e) {           // 1 = chỉ dùng cột bên trái, 2 = chỉ bên phải, 0 = lẫn, ngoài phép nối hoặc không có cột
      var s = 0;
      simpleExpr(e, function (c) { var i = resolveSrc(c, cols); s |= i < 0 ? 4 : i < nl ? 1 : 2; return true; });
      return s === 1 || s === 2 ? s : 0;
    }
    for (var i = 0; i < eq.length; i++) {
      var e = eq[i]; if (e.k !== 'cmp' || e.op !== '=') continue;
      var a = side(e.l), b = side(e.r); if (!a || !b || a === b) continue;
      var le = a === 1 ? e.l : e.r, re = a === 1 ? e.r : e.l;
      var spec = keySpec(colOf(e.l, cols), colOf(e.r, cols));
      var key = function (expr, vals) { return hashKey(spec, ev(expr, { env: { cols: cols, vals: vals, parent: outerEnv || null }, group: null, ali: null, scope: scope })); };
      var map = new Map(), lNull = L.cols.map(function () { return null; }), rNull = R.cols.map(function () { return null; });
      for (var j = 0; j < R.rows.length; j++) {
        var k = key(re, lNull.concat(R.rows[j]));
        if (k === undefined) return null;
        if (k !== null) addTo(map, k, j);
      }
      var res = [], none = [];
      for (var x = 0; x < L.rows.length; x++) {
        var w = key(le, L.rows[x].concat(rNull));
        if (w === undefined) return null;
        res.push((w !== null && map.get(w)) || none);
      }
      return res;
    }
    return null;
  }
  // FROM a, b, c WHERE a.x = b.y …: trả về WHERE nếu có thể lọc sớm ngay lúc nối, tránh dựng cả tích Descartes
  function commaHint(node, scope) {
    var cols = [];
    function walk(f) {
      if (f.k === 'join') return (f.kind === 'CROSS' || f.kind === 'INNER') && !f.on && !f.using && !f.nat && walk(f.l) && walk(f.r);
      if (f.k !== 'tbl' || f.parts || f.track || f.schema) return false;
      var low = f.name.toLowerCase(), al = (f.alias || f.name).toLowerCase();
      if ((scope && scope[low]) || db.views[low] || !db.tables[low]) return false;
      db.tables[low].columns.forEach(function (c) { cols.push({ t: al, n: c.name.toLowerCase() }); });
      return true;
    }
    if (!node.where || !node.from || node.from.k !== 'join' || !walk(node.from)) return null;
    return simpleExpr(node.where, function (c) { return resolveSrc(c, cols) >= 0; }) ? node.where : null;     // cột mơ hồ / không tồn tại → chạy thường để báo lỗi
  }
  // Chỉ mục cho SELECT ... FROM 1_bảng WHERE ... cột = biểu_thức_bên_ngoài [OR ...]; dựng một lần cho mỗi câu SELECT
  function indexPlan(core, outerEnv, scope) {
    var from = core.from;
    if (!core.where || !from || from.k !== 'tbl' || from.parts || from.track || from.schema) return null;
    var low = from.name.toLowerCase();
    if ((scope && scope[low]) || db.views[low] || !db.tables[low]) return null;
    if (core._planVersion === dataVersion) return core._plan;
    core._planVersion = dataVersion; core._plan = null;
    var src = loadSource(from, outerEnv, scope), cols = src.cols;
    function isInner(n) { return resolveSrc(n, cols) >= 0; }
    function isOuter(n) {
      if (cols.some(function (k) { return k.n === n.name && (!n.tbl || k.t === n.tbl); })) return false;
      for (var e = outerEnv; e; e = e.parent) if (resolveSrc(n, e.cols) >= 0) return true;
      return false;
    }
    if (!simpleExpr(core.where, function (n) { return isInner(n) || isOuter(n); })) return null;
    function usesColumn(x) { var yes = false; simpleExpr(x, function () { yes = true; return true; }); return yes; }
    function outerCol(n) { for (var e = outerEnv; e; e = e.parent) { var c = colOf(n, e.cols); if (c) return c; } return null; }
    var conj = splitBy(core.where, 'and', []);
    for (var i = 0; i < conj.length; i++) {
      var probes = [], ok = splitBy(conj[i], 'or', []).every(function (e) {
        if (e.k !== 'cmp' || e.op !== '=') return false;
        var sides = [[e.l, e.r], [e.r, e.l]];
        for (var s = 0; s < 2; s++) {
          var col = sides[s][0], out = sides[s][1];
          if (col.k === 'col' && isInner(col) && simpleExpr(out, isOuter) && usesColumn(out)) {
            var mine = cols[resolveSrc(col, cols)], theirs = out.k === 'col' ? outerCol(out) : null;
            probes.push({ ci: resolveSrc(col, cols), e: out, spec: s ? keySpec(theirs, mine) : keySpec(mine, theirs), map: new Map() });
            return true;
          }
        }
        return false;
      });
      if (!ok || !probes.every(function (p) {
        for (var r = 0; r < src.rows.length; r++) {
          var k = hashKey(p.spec, src.rows[r][p.ci]);
          if (k === undefined) return false;
          if (k !== null) addTo(p.map, k, r);
        }
        return true;
      })) continue;
      return (core._plan = { src: src, probes: probes });
    }
    return null;
  }
  // Chỉ số các dòng cần xét cho dòng ngoài hiện tại (đúng thứ tự trong bảng), hoặc null nếu phải quét cả bảng
  function lookupRows(plan, outerEnv, scope) {
    var cols = plan.src.cols, nulls = cols.map(function () { return null; }), found = [];
    for (var p = 0; p < plan.probes.length; p++) {
      var probe = plan.probes[p];
      var key = hashKey(probe.spec, ev(probe.e, { env: { cols: cols, vals: nulls, parent: outerEnv }, group: null, ali: null, scope: scope }));
      if (key === undefined) return null;
      var list = key !== null && probe.map.get(key);
      if (list) found.push(list);
    }
    if (found.length < 2) return found[0] || [];
    var all = [].concat.apply([], found).sort(function (a, b) { return a - b; });
    return all.filter(function (v, i) { return !i || all[i - 1] !== v; });
  }
  function fastExists(node, c) {       // trả về null nếu phải chạy theo cách thường
    if (!readOnly || noCache) return null;
    var sel = node.sel || node.sub;
    if (sel && sel.k === 'select' && !sel.ctes && !sel.limit) sel = sel.body;
    if (!sel || sel.k !== 'core' || sel.group || sel.having) return null;
    var plan = indexPlan(sel, c.env, c.scope); if (!plan) return null;
    var cols = plan.src.cols;
    if (!sel.cols.every(function (k) { return (k.star && !k.tbl) || (k.e && (k.e.k === 'lit' || (k.e.k === 'col' && resolveSrc(k.e, cols) >= 0))); })) return null;
    var pick = lookupRows(plan, c.env, c.scope); if (!pick) return null;
    for (var i = 0; i < pick.length; i++) {
      var env = { cols: cols, vals: plan.src.rows[pick[i]], parent: c.env };
      if (toBool(ev(sel.where, { env: env, group: null, ali: null, scope: c.scope })) === true) return 1;     // gặp dòng đầu tiên là dừng
    }
    return 0;
  }
  function runSub(node, c) {
    if (node._res && !noCache) return node._res;
    var saved = corrFlag, res; corrFlag = false;
    res = runSelect(node.sel || node.sub, c.env, c.scope);
    var corr = corrFlag; corrFlag = saved || corr;
    if (!corr && !noCache) node._res = res;
    return res;
  }
  function arith(op, a, b) {
    if (a === null || a === undefined || b === null || b === undefined) return null;
    if (op === '||') return toText(a) + toText(b);
    var na = typeof a === 'string' ? (Number.parseFloat(a.trim()) || 0) : toNum(a);
    var nb = typeof b === 'string' ? (Number.parseFloat(b.trim()) || 0) : toNum(b);
    var x = nv(na), y = nv(nb), real = isRealV(na) || isRealV(nb), r;
    switch (op) {
      case '+': r = x + y; break;
      case '-': r = x - y; break;
      case '*': r = x * y; break;
      case '/': if (y === 0) { divZero = true; return null; } r = real ? x / y : Math.trunc(x / y); break;
      case '%':
        if (!real) { if (y === 0) { divZero = true; return null; } r = x % y; if (r === 0) r = 0; break; }
        var xi = Math.trunc(x), yi = Math.trunc(y); if (yi === 0) { divZero = true; return null; } return mkReal(xi % yi);
      default:
        var bx = BigInt(Math.trunc(x)), by = BigInt(Math.trunc(y)), br;
        if (op === '&') br = bx & by;
        else if (op === '|') br = bx | by;
        else if (op === '<<') br = bx << by;
        else br = bx >> by;
        return Number(BigInt.asIntN(64, br));
    }
    return real ? mkReal(r) : r;
  }

  function matchLike(str, pat, esc, glob) {
    if (str === null || pat === null || (esc !== undefined && esc === null)) return null;
    var s = toText(str), p = toText(pat), e = esc !== undefined ? toText(esc) : null;
    if (e !== null && e.length !== 1) fail('ESCAPE expression must be a single character');
    var re = '^', i = 0;
    while (i < p.length) {
      var ch = p[i];
      if (!glob && e !== null && ch === e) {
        if (i + 1 < p.length) { re += p[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i += 2; continue; }
        re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i++; continue;
      }
      if (!glob) {
        if (ch === '%') { re += '[\\s\\S]*'; i++; continue; }
        if (ch === '_') { re += '[\\s\\S]'; i++; continue; }
      } else {
        if (ch === '*') { re += '[\\s\\S]*'; i++; continue; }
        if (ch === '?') { re += '[\\s\\S]'; i++; continue; }
        if (ch === '[') {
          var j = i + 1;
          if (j < p.length && p[j] === '^') j++;
          if (j < p.length && p[j] === ']') j++;
          while (j < p.length && p[j] !== ']') j++;
          if (j < p.length) {
            var cls = p.slice(i + 1, j);
            if (cls[0] === '^') cls = '^' + cls.slice(1);
            re += '[' + cls.replace(/\\/g, '\\\\') + ']'; i = j + 1; continue;
          }
        }
      }
      re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i++;
    }
    re += '$';
    return new RegExp(re, glob ? '' : 'i').test(s) ? 1 : 0;
  }

  // ───── Phân vùng bảng: PARTITION BY RANGE / LIST / HASH / KEY ─────
  // Metadata nằm ở t.part = { type, linear, expr, cols, parts: [{ name, lt: […], inn: [[…], …] }] } (được lưu cùng database).
  // Dòng KHÔNG lưu số phân vùng: phân vùng của một dòng được tính lại từ giá trị cột mỗi khi cần.
  var MAXV = { maxvalue: true }, exprCache = {};
  function partAst(text) { return exprCache[text] || (exprCache[text] = parseExprText(text)); }
  function partEnv(t, vals) {
    return { env: { cols: t.columns.map(function (c) { return { t: t.name.toLowerCase(), n: c.name.toLowerCase(), orig: c.name, aff: affinity(c.type), collate: c.collate || 'BINARY' }; }), vals: vals, parent: null }, group: null, ali: null, scope: null };
  }
  function partValue(text) { return text === 'MAXVALUE' ? MAXV : ev(partAst(text), emptyEnv()); }
  function partError(msg) { var e = new Error(msg); e.name = 'SQLError'; e.partition = true; throw e; }
  function partNum(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string') v = parseNum(v);
    var x = Math.trunc(nv(v));
    return isFinite(x) ? x : null;
  }
  // So sánh hai bộ giá trị (MAXVALUE lớn hơn mọi giá trị, NULL nhỏ hơn mọi giá trị)
  function cmpTuple(a, b) {
    for (var j = 0; j < a.length; j++) {
      var x = a[j], y = b[j];
      if (x === MAXV || y === MAXV) { if (x === y) continue; return x === MAXV ? 1 : -1; }
      var c = cmp(x === undefined ? null : x, y === undefined ? null : y, 'BINARY');
      if (c) return c;
    }
    return 0;
  }
  function partColumns(t, sp) {
    if (sp.cols) return sp.cols.map(function (c) { return c.toLowerCase(); });
    var out = [];
    (function walk(n) { if (!n) return; if (n.k === 'col') out.push(String(n.name).toLowerCase()); kids(n).forEach(walk); })(partAst(sp.expr));
    return out;
  }
  // KEY: MySQL băm các cột bằng thuật toán nr1/nr2 của my_hash_sort_bin; số nguyên được băm theo byte little-endian.
  // Với cột chuỗi, bản mô phỏng băm byte UTF-8 (gần đúng, không phải collation thật).
  var INT_BYTES = [[/TINYINT/, 1], [/SMALLINT/, 2], [/MEDIUMINT/, 3], [/BIGINT/, 8], [/INT/, 4]];
  function keyHash(t, sp, vals) {
    var cols = sp.cols && sp.cols.length ? sp.cols : t.pk, M = (BigInt(1) << BigInt(64)) - BigInt(1), nr1 = BigInt(1), nr2 = BigInt(4);
    cols.forEach(function (name) {
      var ci = colIdx(t, name), v = ci < 0 ? null : vals[ci];
      if (v === null || v === undefined) { nr1 = (nr1 ^ ((nr1 << BigInt(1)) | BigInt(1))) & M; return; }
      var bytes = [], type = String(t.columns[ci].type).toUpperCase(), w = 0, k;
      for (k = 0; k < INT_BYTES.length; k++) if (INT_BYTES[k][0].test(type)) { w = INT_BYTES[k][1]; break; }
      if (w && isNum(v)) {
        var u = BigInt.asUintN(w * 8, BigInt(Math.trunc(nv(v))));
        for (k = 0; k < w; k++) bytes.push(Number((u >> BigInt(8 * k)) & BigInt(255)));
      } else bytes = Array.from(new TextEncoder().encode(toText(v)));
      bytes.forEach(function (b) { nr1 = (nr1 ^ ((((nr1 & BigInt(63)) + nr2) * BigInt(b) + (nr1 << BigInt(8))) & M)) & M; nr2 += BigInt(3); });
    });
    return Number(BigInt.asUintN(32, nr1));
  }
  // Số thứ tự (từ 0) của phân vùng chứa dòng; ném lỗi "Table has no partition for value …" nếu không có
  function partitionIndex(t, vals) {
    var sp = t.part, n = sp.parts.length, i, key;
    if (sp.type === 'HASH' || sp.type === 'KEY') {
      var h = sp.type === 'HASH' ? partNum(ev(partAst(sp.expr), partEnv(t, vals))) : keyHash(t, sp, vals);
      if (h === null) return 0;
      if (sp.linear) {
        var mask = 1; while (mask < n) mask *= 2; mask -= 1;
        var id = h & mask;
        return id >= n ? h & (((mask + 1) >> 1) - 1) : id;
      }
      return Math.abs(h % n);
    }
    key = sp.cols ? sp.cols.map(function (c) { return vals[colIdx(t, c)]; }) : [ev(partAst(sp.expr), partEnv(t, vals))];
    for (i = 0; i < n; i++) {
      var d = sp.parts[i];
      if (sp.type === 'RANGE') { if (cmpTuple(key, d.lt.map(partValue)) < 0) return i; }
      else if (d.inn.some(function (tuple) { return cmpTuple(key, tuple.map(partValue)) === 0; })) return i;
    }
    return partError('Table has no partition for value ' + (sp.cols ? 'from column_list' : key[0] === null ? 'NULL' : toText(key[0])));
  }
  function partFit(t) { t.rows.forEach(function (r) { partitionIndex(t, r.v); }); }

  // Kiểm tra và chuẩn hoá định nghĩa phân vùng (dùng cho CREATE TABLE và ALTER TABLE … PARTITION)
  function partNormalize(t, sp) {
    var type = sp.type, seen = {}, width = sp.cols ? sp.cols.length : 1, i;
    partColumns(t, sp).forEach(function (c) {
      if (colIdx(t, c) < 0) fail(sp.cols ? 'Field in list of fields for partition function not found in table' : "Unknown column '" + c + "' in 'partition function'");
    });
    if (type === 'HASH' || type === 'KEY') {
      if (sp.parts.length && sp.n && sp.n !== sp.parts.length) fail('Wrong number of partitions defined, mismatch with previous setting');
      if (!sp.parts.length) { var cnt = Math.max(1, sp.n || 1); for (i = 0; i < cnt; i++) sp.parts.push({ name: 'p' + i }); }
    }
    delete sp.n;
    if (!sp.parts.length) fail('For ' + type + ' partitions each partition must be defined');
    sp.parts.forEach(function (d) {
      var low = d.name.toLowerCase();
      if (seen[low]) fail('Duplicate partition name ' + d.name);
      seen[low] = 1;
      if (type === 'RANGE' && !d.lt) fail('Syntax error: RANGE PARTITIONING requires definition of VALUES LESS THAN for each partition');
      if (type === 'LIST' && !d.inn) fail('Syntax error: LIST PARTITIONING requires definition of VALUES IN for each partition');
      if (type !== 'RANGE' && d.lt) fail('Only RANGE PARTITIONING can use VALUES LESS THAN in partition definition');
      if (type !== 'LIST' && d.inn) fail('Only LIST PARTITIONING can use VALUES IN in partition definition');
    });
    if (type === 'RANGE') {
      var prev = null;
      sp.parts.forEach(function (d, k) {
        if (d.lt.length !== width) fail('Inconsistency in usage of column lists for partitioning');
        var cur = d.lt.map(partValue);
        if (k < sp.parts.length - 1 && cur.every(function (x) { return x === MAXV; })) fail('MAXVALUE can only be used in last partition definition');
        if (prev && cmpTuple(prev, cur) >= 0) fail('VALUES LESS THAN value must be strictly increasing for each partition');
        prev = cur;
      });
    }
    if (type === 'LIST') {
      var seenV = {};
      sp.parts.forEach(function (d) {
        d.inn.forEach(function (tuple) {
          if (tuple.length !== width) fail('Inconsistency in usage of column lists for partitioning');
          var vs = tuple.map(partValue), k = rowKey(vs);
          if (vs.indexOf(MAXV) >= 0) fail('MAXVALUE cannot be used in LIST partitioning');
          if (seenV[k]) fail('Multiple definition of same constant in list partitioning');
          seenV[k] = 1;
        });
      });
    }
    // Mọi khoá chính / khoá duy nhất phải chứa tất cả cột dùng để phân vùng
    var pc = type === 'KEY' && !sp.cols.length ? [] : partColumns(t, sp);
    if (pc.length) {
      var sets = [];
      if (t.pk.length) sets.push({ pk: true, cols: t.pk });
      t.columns.forEach(function (c) { if (c.unique) sets.push({ cols: [c.name] }); });
      (t.uniques || []).forEach(function (u) { sets.push({ cols: u }); });
      Object.keys(db.indexes).forEach(function (k) { var x = db.indexes[k]; if (x.unique && x.table.toLowerCase() === t.name.toLowerCase()) sets.push({ cols: x.columns }); });
      sets.forEach(function (s) {
        var have = s.cols.map(function (c) { return String(c).toLowerCase(); });
        if (!pc.every(function (c) { return have.indexOf(c) >= 0; })) fail('A ' + (s.pk ? 'PRIMARY KEY' : 'UNIQUE INDEX') + " must include all columns in the table's partitioning function (prefixed columns are not considered)");
      });
    }
  }
  function partSet(t, sp) { partNormalize(t, sp); t.part = sp; partFit(t); }
  function partNames(t, names, msg) {
    var idx = [];
    names.forEach(function (nm) {
      var k = -1;
      t.part.parts.forEach(function (d, i) { if (d.name.toLowerCase() === String(nm).toLowerCase()) k = i; });
      if (k < 0) fail(msg(nm));
      if (idx.indexOf(k) < 0) idx.push(k);
    });
    return idx.sort(function (a, b) { return a - b; });
  }
  function unknownPart(t) { return function (nm) { return "Unknown partition '" + nm + "' in table '" + t.name + "'"; }; }
  // Các dòng của bảng theo thứ tự phân vùng (như MySQL quét lần lượt p0, p1, …); names = PARTITION (p0, p1) trong FROM
  function partRows(t, names) {
    if (!t.part) { if (names) fail('PARTITION () clause on non partitioned table'); return t.rows; }
    var want = names ? partNames(t, names, unknownPart(t)) : null;
    var tagged = t.rows.map(function (r, pos) { var i; try { i = partitionIndex(t, r.v); } catch (e) { i = t.part.parts.length; } return { r: r, i: i, pos: pos }; });
    if (want) tagged = tagged.filter(function (x) { return want.indexOf(x.i) >= 0; });
    tagged.sort(function (a, b) { return a.i - b.i || a.pos - b.pos; });
    return tagged.map(function (x) { return x.r; });
  }
  function moveRows(t, rows) {
    var ri = ridIdx(t);
    rows.forEach(function (r) { insertSorted(t, { r: ri >= 0 ? Math.trunc(nv(r.v[ri])) : nextRid(t), v: r.v }); });
  }
  function execAlterPart(st) {
    var t = table(st.table), sp = t.part, idx, i;
    if (st.op === 'repartition') { partSet(t, st.spec); return null; }
    if (!sp) fail('Partition management on a not partitioned table is not possible');
    var rl = sp.type === 'RANGE' || sp.type === 'LIST';
    var inSet = function (list) { return function (r) { return list.indexOf(partitionIndex(t, r.v)) >= 0; }; };
    switch (st.op) {
      case 'remove': delete t.part; return null;
      case 'noop': if (st.names) partNames(t, st.names, unknownPart(t)); return null;
      case 'add':
        if (st.defs.length) sp.parts = sp.parts.concat(st.defs);
        else if (!rl) { for (i = 0; i < st.n; i++) sp.parts.push({ name: 'p' + sp.parts.length }); }
        else fail('For ' + sp.type + ' partitions each partition must be defined');
        partNormalize(t, sp); return null;
      case 'drop':
        if (!rl) fail('DROP PARTITION can only be used on RANGE/LIST partitions');
        idx = partNames(t, st.names, function () { return 'Error in list of partitions to DROP'; });
        if (idx.length >= sp.parts.length) fail('Cannot remove all partitions, use DROP TABLE instead');
        t.rows = t.rows.filter(function (r) { return idx.indexOf(partitionIndex(t, r.v)) < 0; });
        sp.parts = sp.parts.filter(function (d, k) { return idx.indexOf(k) < 0; });
        return null;
      case 'truncate':
        idx = st.all ? sp.parts.map(function (d, k) { return k; }) : partNames(t, st.names, unknownPart(t));
        t.rows = t.rows.filter(function (r) { return !inSet(idx)(r); });
        return null;
      case 'coalesce':
        if (rl) fail('COALESCE PARTITION can only be used on HASH/KEY partitions');
        if (st.n < 1) fail('At least one partition must be coalesced');
        if (st.n >= sp.parts.length) fail('Cannot remove all partitions, use DROP TABLE instead');
        sp.parts.length -= st.n; return null;
      case 'reorganize':
        if (!rl) fail('REORGANIZE PARTITION can only be used on RANGE/LIST partitions');
        idx = partNames(t, st.names, function () { return 'Error in list of partitions to REORGANIZE'; });
        if (sp.type === 'RANGE') for (i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1] + 1) fail('Error in list of partitions to REORGANIZE');
        var wasLast = idx[idx.length - 1] === sp.parts.length - 1;
        var oldBound = sp.type === 'RANGE' ? sp.parts[idx[idx.length - 1]].lt.map(partValue) : null;
        var keep = sp.parts.filter(function (d, k) { return idx.indexOf(k) < 0; });
        Array.prototype.splice.apply(keep, [idx[0], 0].concat(st.defs));
        sp.parts = keep;
        partNormalize(t, sp);
        if (oldBound) {
          var c = cmpTuple(st.defs[st.defs.length - 1].lt.map(partValue), oldBound);
          if (wasLast ? c < 0 : c !== 0) fail('Reorganize of range partitions cannot change total ranges except for last partition where it can extend the range');
        }
        partFit(t); return null;
      case 'exchange':
        var t2 = table(st.table2);
        if (t2 === t) fail('Cannot exchange a table with itself');
        if (t2.part) fail("Table to exchange with partition is partitioned: '" + t2.name + "'");
        if (t.columns.length !== t2.columns.length || t.columns.some(function (c2, k) { return c2.name.toLowerCase() !== t2.columns[k].name.toLowerCase(); })) fail('Tables have different definitions');
        idx = partNames(t, [st.name], unknownPart(t));
        if (st.validate) t2.rows.forEach(function (r) { var k; try { k = partitionIndex(t, r.v); } catch (e) { k = -1; } if (k !== idx[0]) fail('Found a row that does not match the partition'); });
        var mine = t.rows.filter(inSet(idx)), theirs = t2.rows;
        t.rows = t.rows.filter(function (r) { return !inSet(idx)(r); });
        t2.rows = [];
        moveRows(t2, mine); moveRows(t, theirs);
        return null;
    }
    fail('unsupported partition operation');
  }
  function renamePartColumn(sp, from, to) {
    var low = String(from).toLowerCase();
    if (sp.cols) sp.cols = sp.cols.map(function (c) { return c.toLowerCase() === low ? to : c; });
    if (sp.expr) sp.expr = sp.expr.replace(new RegExp('`?\\b' + String(from).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b`?', 'gi'), to);
  }

  // information_schema.PARTITIONS (mô phỏng các cột chính)
  var PART_COLS = ['TABLE_CATALOG', 'TABLE_SCHEMA', 'TABLE_NAME', 'PARTITION_NAME', 'SUBPARTITION_NAME', 'PARTITION_ORDINAL_POSITION', 'SUBPARTITION_ORDINAL_POSITION', 'PARTITION_METHOD', 'SUBPARTITION_METHOD', 'PARTITION_EXPRESSION', 'SUBPARTITION_EXPRESSION', 'PARTITION_DESCRIPTION', 'TABLE_ROWS', 'AVG_ROW_LENGTH', 'DATA_LENGTH', 'MAX_DATA_LENGTH', 'INDEX_LENGTH', 'DATA_FREE', 'CREATE_TIME', 'UPDATE_TIME', 'CHECK_TIME', 'CHECKSUM', 'PARTITION_COMMENT', 'NODEGROUP', 'TABLESPACE_NAME'];
  function infoPartitions(alias) {
    var rows = [], tick = function (c) { return '`' + c + '`'; };
    function row(t, d, pos, n) {
      var sp = t.part, method = null, expr = null, desc = null;
      if (d) {
        method = (sp.linear ? 'LINEAR ' : '') + sp.type + (sp.cols && (sp.type === 'RANGE' || sp.type === 'LIST') ? ' COLUMNS' : '');
        expr = sp.cols ? sp.cols.map(tick).join(',') : sp.expr;
        if (d.lt) desc = d.lt.join(',');
        if (d.inn) desc = d.inn.map(function (tp) { return tp.length > 1 ? '(' + tp.join(',') + ')' : tp[0]; }).join(',');
      }
      var vals = ['def', 'mnha', t.name, d ? d.name : null, null, d ? pos : null, null, method, null, expr, null, desc, n, 0, 0, 0, 0, 0, null, null, null, null, '', null, null];
      return vals;
    }
    Object.keys(db.tables).sort().forEach(function (k) {
      var t = db.tables[k], sp = t.part;
      if (!sp) { rows.push(row(t, null, 0, t.rows.length)); return; }
      var counts = sp.parts.map(function () { return 0; });
      t.rows.forEach(function (r) { var i; try { i = partitionIndex(t, r.v); } catch (e) { return; } counts[i]++; });
      sp.parts.forEach(function (d, i) { rows.push(row(t, d, i + 1, counts[i])); });
    });
    return { cols: PART_COLS.map(function (c) { return { t: alias, n: c.toLowerCase(), orig: c, aff: 'B', collate: 'BINARY', star: true }; }), rows: rows };
  }

  // ───── REGEXP / RLIKE kiểu MySQL: không phân biệt hoa thường, hiểu lớp ký tự POSIX ([[:alpha:]], [[:<:]] …) ─────
  var POSIX_CLASS = { alpha: 'a-zA-Z', digit: '0-9', alnum: 'a-zA-Z0-9', upper: 'A-Z', lower: 'a-z', space: '\\s', blank: ' \\t', punct: '!-\\/:-@\\[-`{-~', cntrl: '\\x00-\\x1f\\x7f', xdigit: '0-9A-Fa-f', print: '\\x20-\\x7e', graph: '\\x21-\\x7e', word: '\\w' };
  var regexCache = {}, regexCount = 0;
  // matchType: chuỗi cờ của MySQL — c (phân biệt hoa thường), i (không phân biệt), m (nhiều dòng), n ('.' khớp cả xuống dòng), u (bỏ qua)
  function mysqlRegex(pattern, matchType, global) {
    var flags = 'i', mt = String(matchType || ''), i;
    for (i = 0; i < mt.length; i++) {
      switch (mt.charAt(i)) {
        case 'c': flags = flags.replace('i', ''); break;
        case 'i': if (flags.indexOf('i') < 0) flags += 'i'; break;
        case 'm': if (flags.indexOf('m') < 0) flags += 'm'; break;
        case 'n': if (flags.indexOf('s') < 0) flags += 's'; break;
        case 'u': break;
        default: fail('Invalid match type: ' + mt);
      }
    }
    if (global) flags += 'g';
    var key = flags + '/' + pattern;
    if (regexCache[key]) return regexCache[key];
    var src = String(pattern).replace(/\[\[:[<>]:\]\]/g, '\\b').replace(/\[:([a-z]+):\]/g, function (x, name) { return Object.prototype.hasOwnProperty.call(POSIX_CLASS, name) ? POSIX_CLASS[name] : x; });
    var re;
    try { re = new RegExp(src, flags); } catch (e) { fail('Illegal argument to a regular expression: ' + pattern); }
    if (regexCount++ > 500) { regexCache = {}; regexCount = 0; }
    return (regexCache[key] = re);
  }
  function matchRegexp(s, p) {
    if (s === null || p === null) return null;
    return mysqlRegex(toText(p)).test(toText(s)) ? 1 : 0;
  }

  // Chỉ CỘT mới mang kiểu (affinity) khi so sánh. Kết quả hàm / phép tính không được "thừa hưởng" kiểu của cột nằm bên trong,
  // nếu không CHAR_LENGTH(cột_chữ) > 15 sẽ bị so kiểu số với chữ. Vẫn giữ collation của cột (LOWER(ten) = 'an').
  function ev(n, c) {
    var v = evNode(n, c);
    if (n.k !== 'col' && n.k !== 'collate' && lastCol) lastCol = { collate: lastCol.collate };
    return v;
  }

  function evNode(n, c) {
    var l, r, la, ra, d, v;
    switch (n.k) {
      case 'lit': return n.v;
      case 'col':
        v = lookupCol(n, c.env);
        if (v !== undefined) return v;
        if (!n.tbl && c.ali && Object.prototype.hasOwnProperty.call(c.ali, n.name)) {
          lastCol = null; return ev(c.ali[n.name], c);
        }
        if (n.dbl) { lastCol = null; return n.orig; }
        fail('no such column: ' + (n.tbl ? n.tbl + '.' : '') + n.orig);
      case 'collate': return ev(n.e, c);
      case 'un':
        v = ev(n.e, c); if (v === null) return null;
        if (n.op === '+') return toNum(v);
        if (n.op === '-') { v = toNum(v); return isRealV(v) ? mkReal(-nv(v)) : -nv(v); }
        return ~Math.trunc(nv(toNum(v)));
      case 'not': v = toBool(ev(n.e, c)); return v === null ? null : (v ? 0 : 1);
      case 'isnull': v = ev(n.e, c); return n.not ? (v !== null ? 1 : 0) : (v === null ? 1 : 0);
      case 'and':
        l = toBool(ev(n.l, c)); if (l === false) return 0;
        r = toBool(ev(n.r, c)); if (r === false) return 0;
        return (l === true && r === true) ? 1 : null;
      case 'or':
        l = toBool(ev(n.l, c)); if (l === true) return 1;
        r = toBool(ev(n.r, c)); if (r === true) return 1;
        return (l === false && r === false) ? 0 : null;
      case 'bin': return arith(n.op, ev(n.l, c), ev(n.r, c));
      case 'cmp':
        lastCol = null; l = ev(n.l, c); var lc1 = lastCol; la = lc1 && lc1.aff;
        lastCol = null; r = ev(n.r, c); var rc1 = lastCol; ra = rc1 && rc1.aff;
        var col1 = collOf(n.l) || collOf(n.r) || (lc1 && lc1.collate) || (rc1 && rc1.collate) || 'BINARY';
        d = cmpPair(l, r, la, ra, col1);
        if (d === null) return null;
        if (n.op === '=') return d === 0 ? 1 : 0;
        if (n.op === '!=') return d !== 0 ? 1 : 0;
        if (n.op === '<') return d < 0 ? 1 : 0;
        if (n.op === '<=') return d <= 0 ? 1 : 0;
        if (n.op === '>') return d > 0 ? 1 : 0;
        return d >= 0 ? 1 : 0;
      case 'is':
        lastCol = null; l = ev(n.l, c); la = lastCol && lastCol.aff;
        lastCol = null; r = ev(n.r, c); ra = lastCol && lastCol.aff;
        if (l === null && r === null) d = 0;
        else if (l === null || r === null) d = 1;
        else d = cmpPair(l, r, la, ra, collOf(n.l) || collOf(n.r) || 'BINARY');
        return n.not ? (d !== 0 ? 1 : 0) : (d === 0 ? 1 : 0);
      case 'between':
        lastCol = null; v = ev(n.e, c); var va = lastCol && lastCol.aff;
        lastCol = null; var lo = ev(n.lo, c), loa = lastCol && lastCol.aff;
        lastCol = null; var hi = ev(n.hi, c), hia = lastCol && lastCol.aff;
        var c1 = cmpPair(v, lo, va, loa, 'BINARY'), c2 = cmpPair(v, hi, va, hia, 'BINARY');
        var res;
        if (c1 !== null && c1 < 0) res = 0;
        else if (c2 !== null && c2 > 0) res = 0;
        else if (c1 === null || c2 === null) return null;
        else res = 1;
        return n.not ? (res ? 0 : 1) : res;
      case 'in':
        if (n.e.k === 'row') return inRow(n, c);          // (a, b) [NOT] IN (SELECT x, y ...) hoặc IN ((1,2), (3,4))
        lastCol = null; v = ev(n.e, c); var eva = lastCol && lastCol.aff;
        var vs = n.sel ? runSub(n, c).rows.map(function (rw) { if (rw.length !== 1) fail('sub-select returns ' + rw.length + ' columns - expected 1'); return rw[0]; }) : n.list.map(function (x) { return ev(x, c); });
        if (vs.length === 0) return n.not ? 1 : 0;
        if (v === null) return null;
        var hasNull = false;
        for (var k = 0; k < vs.length; k++) {
          if (vs[k] === null) { hasNull = true; continue; }
          if (cmpPair(v, vs[k], eva, null, 'BINARY') === 0) return n.not ? 0 : 1;
        }
        return hasNull ? null : (n.not ? 1 : 0);
      case 'like':
        v = n.regex ? matchRegexp(ev(n.e, c), ev(n.pat, c)) : matchLike(ev(n.e, c), ev(n.pat, c), n.esc ? ev(n.esc, c) : undefined, n.glob);
        return v === null ? null : (n.not ? (v ? 0 : 1) : v);
      case 'case':
        if (n.base) {
          lastCol = null; var bv = ev(n.base, c), ba = lastCol && lastCol.aff;
          for (var w = 0; w < n.whens.length; w++) {
            lastCol = null; var wv = ev(n.whens[w][0], c), wa = lastCol && lastCol.aff;
            if (bv !== null && wv !== null && cmpPair(bv, wv, ba, wa, 'BINARY') === 0) return ev(n.whens[w][1], c);
          }
        } else {
          for (var w2 = 0; w2 < n.whens.length; w2++) {
            if (toBool(ev(n.whens[w2][0], c)) === true) return ev(n.whens[w2][1], c);
          }
        }
        return n.els ? ev(n.els, c) : null;
      case 'cast':
        v = ev(n.e, c); if (v === null) return null;
        var af = /^(UN)?SIGNED( INTEGER)?$/i.test(n.type) ? 'I' : affinity(n.type);       // CAST(x AS SIGNED/UNSIGNED) của MySQL = số nguyên
        if (af === 'T') return toText(v);
        if (af === 'R') { v = toNum(v); return mkReal(nv(v)); }
        if (af === 'I') { v = typeof v === 'string' ? (Number.parseInt(v.trim(), 10) || 0) : Math.trunc(nv(v)); return v; }
        return v;
      case 'exists': var fast = fastExists(n, c); return fast !== null ? fast : (runSub(n, c).rows.length > 0 ? 1 : 0);
      case 'sub':
        var sr = runSub(n, c);
        if (sr.cols.length !== 1) fail('sub-select returns ' + sr.cols.length + ' columns - expected 1');
        if (sr.rows.length > 1) fail('subquery returns more than 1 row', myErr(1242, '21000', 'Subquery returns more than 1 row'));
        return sr.rows.length ? sr.rows[0][0] : null;
      case 'fn':
        if (isAggCall(n)) {
          if (!c.group) fail('misuse of aggregate: ' + n.name + '()');
          return evalAgg(n, c.group, c);
        }
        return evalFn(n, c);
      case 'row': fail('row value misused');
      case 'win':
        if (!c.win || !c.win.has(n)) winMisuse(n.fn);
        return c.win.get(n);
    }
    fail('unsupported expression');
  }

  // So sánh bộ nhiều cột với IN, theo luật NULL của MySQL.
  function inRow(n, c) {
    var width = n.e.items.length, affs = [];
    var left = n.e.items.map(function (x, i) { lastCol = null; var val = ev(x, c); affs[i] = lastCol && lastCol.aff; return val; });
    function sameWidth(len) { if (len !== width) fail('sub-select returns ' + len + ' columns - expected ' + width, myErr(1241, '21000', 'Operand should contain ' + width + ' column(s)')); }
    var rows;
    if (n.sel) { var sr = runSub(n, c); sameWidth(sr.cols.length); rows = sr.rows; }
    else rows = n.list.map(function (x) { if (x.k !== 'row') sameWidth(1); sameWidth(x.items.length); return x.items.map(function (y) { return ev(y, c); }); });
    var unknown = false;
    for (var k = 0; k < rows.length; k++) {
      var differs = false, hasNull = false;
      for (var i = 0; i < width; i++) {
        if (left[i] === null || rows[k][i] === null) hasNull = true;
        else if (cmpPair(left[i], rows[k][i], affs[i], null, collOf(n.e.items[i]) || 'BINARY') !== 0) { differs = true; break; }
      }
      if (differs) continue;
      if (!hasNull) return n.not ? 0 : 1;
      unknown = true;
    }
    return unknown ? null : (n.not ? 1 : 0);
  }

  function evalAgg(n, rows, c) {
    var name = n.name;
    if (name === 'count') {
      if (n.args.length === 1 && n.args[0].k === 'star') return rows.length;
      if (n.args.length !== 1) fail('wrong number of arguments to function count()');
      var vs = [], seen = {};
      for (var i = 0; i < rows.length; i++) {
        var v = ev(n.args[0], { env: rows[i], group: null, ali: null, scope: c.scope });
        if (v === null) continue;
        if (n.distinct) { var k = keyOf(v); if (seen[k]) continue; seen[k] = 1; }
        vs.push(v);
      }
      return vs.length;
    }
    if (n.args.length < 1 || (name !== 'group_concat' && n.args.length !== 1) || (name === 'group_concat' && !fullGroupBy && n.args.length > 2)) {
      fail('wrong number of arguments to function ' + name + '()');
    }
    if (name === 'group_concat' && fullGroupBy) {
      var entries = [], seenGC = Object.create(null);
      for (var gi = 0; gi < rows.length; gi++) {
        var gc = { env: rows[gi], group: null, ali: null, scope: c.scope };
        var parts = n.args.map(function (arg) { return ev(arg, gc); });
        if (parts.some(function (v) { return v === null || v === undefined; })) continue;
        var value = parts.map(toText).join('');
        if (n.distinct) { var key = keyOf(value); if (seenGC[key]) continue; seenGC[key] = true; }
        entries.push({ value: value, keys: (n.order || []).map(function (o) { return ev(o.e, gc); }), idx: gi });
      }
      if (!entries.length) return null;
      if (n.order) entries.sort(function (a, b) {
        for (var k = 0; k < n.order.length; k++) {
          var x = a.keys[k], y = b.keys[k], d = cmp(x, y, collOf(n.order[k].e) || 'BINARY');
          if (d) return n.order[k].dir === 'DESC' ? -d : d;
        }
        return a.idx - b.idx;
      });
      var sep = n.separator ? toText(ev(n.separator, { env: rows[0], group: null, ali: null, scope: c.scope })) : ',';
      return sep === null ? null : entries.map(function (e) { return e.value; }).join(sep);
    }
    var vals = [], seen2 = {};
    for (var j = 0; j < rows.length; j++) {
      var val = ev(n.args[0], { env: rows[j], group: null, ali: null, scope: c.scope });
      if (val === null) continue;
      if (n.distinct) { var k2 = keyOf(val); if (seen2[k2]) continue; seen2[k2] = 1; }
      vals.push(val);
    }
    if (name === 'group_concat') {
      if (!vals.length) return null;
      var sep = n.args[1] ? toText(ev(n.args[1], { env: rows[0], group: null, ali: null, scope: c.scope })) : ',';
      if (sep === null) return null;
      return vals.map(toText).join(sep);
    }
    if (name === 'total') {
      var tot = 0;
      for (var t = 0; t < vals.length; t++) tot += nv(toNum(vals[t]));
      return mkReal(tot);
    }
    if (!vals.length) return null;
    if (name === 'sum') {
      var s = 0, real = false;
      for (var u = 0; u < vals.length; u++) { var nu = toNum(vals[u]); if (isRealV(nu)) real = true; s += nv(nu); }
      return real ? mkReal(s) : s;
    }
    if (name === 'avg') {
      var sa = 0;
      for (var a = 0; a < vals.length; a++) sa += nv(toNum(vals[a]));
      return mkReal(sa / vals.length);
    }
    if (name === 'min') {
      var mn = vals[0];
      for (var x = 1; x < vals.length; x++) if (cmp(vals[x], mn) < 0) mn = vals[x];
      return mn;
    }
    if (name === 'max') {
      var mx = vals[0];
      for (var y = 1; y < vals.length; y++) if (cmp(vals[y], mx) > 0) mx = vals[y];
      return mx;
    }
    return null;
  }

  function parseDt(args) {
    if (!args.length) return new Date();
    var s = toText(args[0]), d;
    if (s === null) return null;
    if (s === 'now') d = new Date();
    else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) d = new Date(s + 'T00:00:00Z');
    else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) d = new Date(s.replace(' ', 'T') + 'Z');
    else if (/^\d{2}:\d{2}(:\d{2})?$/.test(s)) d = new Date('2000-01-01T' + (s.length === 5 ? s + ':00' : s) + 'Z');
    else if (looksNum(s)) d = new Date((nv(parseNum(s)) - 2440587.5) * 86400000);
    else { d = new Date(s); if (isNaN(d.getTime())) return null; }
    for (var i = 1; i < args.length; i++) {
      var m = toText(args[i]); if (m === null) return null;
      if (m === 'unixepoch') { d = new Date(nv(toNum(args[0])) * 1000); continue; }
      if (m === 'start of month') { d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0); continue; }
      if (m === 'start of year') { d.setUTCMonth(0, 1); d.setUTCHours(0, 0, 0, 0); continue; }
      if (m === 'start of day') { d.setUTCHours(0, 0, 0, 0); continue; }
      var mm = /^([+-]?\d+(?:\.\d+)?)\s+(second|minute|hour|day|month|year)s?$/i.exec(m);
      if (mm) {
        var val = Number(mm[1]), unit = mm[2].toLowerCase();
        if (unit === 'second') d = new Date(d.getTime() + val * 1000);
        else if (unit === 'minute') d = new Date(d.getTime() + val * 60000);
        else if (unit === 'hour') d = new Date(d.getTime() + val * 3600000);
        else if (unit === 'day') d = new Date(d.getTime() + val * 86400000);
        else if (unit === 'month') d.setUTCMonth(d.getUTCMonth() + Math.trunc(val));
        else if (unit === 'year') d.setUTCFullYear(d.getUTCFullYear() + Math.trunc(val));
      }
    }
    return d;
  }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function pad4(n) { return String(n).padStart(4, '0'); }

  function evalFn(n, c) {
    var name = n.name;
    if (name === 'grouping') fail('misuse of aggregate: grouping()');       // trong WITH ROLLUP đã được thay bằng hằng số
    if (name === 'coalesce' || name === 'ifnull') {
      if (name === 'ifnull' && n.args.length !== 2) fail('wrong number of arguments to function ifnull()');
      if (name === 'coalesce' && n.args.length < 2) fail('wrong number of arguments to function coalesce()');
      for (var i = 0; i < n.args.length; i++) { var v = ev(n.args[i], c); if (v !== null) return v; }
      return null;
    }
    if (name === 'iif') {
      if (n.args.length !== 3 && n.args.length !== 2) fail('wrong number of arguments to function iif()');
      return toBool(ev(n.args[0], c)) === true ? ev(n.args[1], c) : (n.args[2] ? ev(n.args[2], c) : null);
    }
    var a = n.args.map(function (x) { return x.k === 'star' ? '*' : ev(x, c); });
    function chk(min, max) { if (a.length < min || a.length > (max === undefined ? min : max)) fail('wrong number of arguments to function ' + name + '()'); }
    switch (name) {
      case 'abs': chk(1); if (a[0] === null) return null; var av = toNum(a[0]); return isRealV(av) ? mkReal(Math.abs(nv(av))) : Math.abs(nv(av));
      case 'round':
        chk(1, 2); if (a[0] === null || (a.length === 2 && a[1] === null)) return null;
        var rv = nv(toNum(a[0])), dec = a.length === 2 ? Math.trunc(nv(toNum(a[1]))) : 0;
        var f = Math.pow(10, dec);
        return mkReal((rv >= 0 ? Math.round(rv * f) : -Math.round(-rv * f)) / f);
      case 'ceil': case 'ceiling': chk(1); return a[0] === null ? null : mkReal(Math.ceil(nv(toNum(a[0]))));
      case 'floor': chk(1); return a[0] === null ? null : mkReal(Math.floor(nv(toNum(a[0]))));
      case 'sign': chk(1); if (a[0] === null) return null; var sv = nv(toNum(a[0])); return sv > 0 ? 1 : sv < 0 ? -1 : 0;
      case 'power': case 'pow': chk(2); return (a[0] === null || a[1] === null) ? null : mkReal(Math.pow(nv(toNum(a[0])), nv(toNum(a[1]))));
      case 'sqrt': chk(1); if (a[0] === null || nv(toNum(a[0])) < 0) return null; return mkReal(Math.sqrt(nv(toNum(a[0]))));
      case 'mod': chk(2); if (a[0] === null || a[1] === null) return null; return arith('%', a[0], a[1]);
      case 'min': case 'max':
        chk(2, 999); var isMax = name === 'max', best = a[0];
        for (var m = 1; m < a.length; m++) {
          if (a[m] === null) return null;
          if (best === null) return null;
          if (isMax ? cmp(a[m], best) > 0 : cmp(a[m], best) < 0) best = a[m];
        }
        return best;
      case 'lower': chk(1); return a[0] === null ? null : nocase(toText(a[0]));
      case 'upper': chk(1); return a[0] === null ? null : toText(a[0]).replace(/[a-z]/g, function (ch) { return ch.toUpperCase(); });
      case 'length': chk(1); return a[0] === null ? null : toText(a[0]).length;
      case 'substr': case 'substring':
        chk(2, 3); if (a[0] === null || a[1] === null || (a.length === 3 && a[2] === null)) return null;
        var str = toText(a[0]), pos = Math.trunc(nv(toNum(a[1]))), len = a.length === 3 ? Math.trunc(nv(toNum(a[2]))) : str.length;
        if (pos === 0) { if (len < 0) { pos = str.length + len; len = -len; } else { len = Math.max(0, len - 1); pos = 0; } }
        else if (pos > 0) { pos = pos - 1; if (len < 0) { var e0 = pos; pos = Math.max(0, pos + len); len = e0 - pos; } }
        else { pos = str.length + pos; if (len < 0) { var e1 = pos; pos = Math.max(0, pos + len); len = e1 - pos; } else if (pos < 0) { len = Math.max(0, len + pos); pos = 0; } }
        return len <= 0 ? '' : str.slice(pos, pos + len);
      case 'trim_from':       // TRIM(BOTH|LEADING|TRAILING x FROM s): bỏ nguyên chuỗi x, lặp lại
        if (a[0] === null || a[1] === null) return null;
        var tsrc = toText(a[0]), trm = toText(a[1]), tmode = a[2];
        if (trm) {
          if (tmode !== 'trailing') while (tsrc.startsWith(trm)) tsrc = tsrc.slice(trm.length);
          if (tmode !== 'leading') while (tsrc.endsWith(trm)) tsrc = tsrc.slice(0, -trm.length);
        }
        return tsrc;
      case 'trim': case 'ltrim': case 'rtrim':
        chk(1, 2); if (a[0] === null || (a.length === 2 && a[1] === null)) return null;
        var ts = toText(a[0]), chs = a.length === 2 ? toText(a[1]) : ' ';
        var set = {}; for (var ti = 0; ti < chs.length; ti++) set[chs[ti]] = 1;
        var l0 = 0, r0 = ts.length;
        if (name !== 'rtrim') while (l0 < r0 && set[ts[l0]]) l0++;
        if (name !== 'ltrim') while (r0 > l0 && set[ts[r0 - 1]]) r0--;
        return ts.slice(l0, r0);
      case 'replace':
        chk(3); if (a[0] === null || a[1] === null || a[2] === null) return null;
        var rs = toText(a[0]), r1 = toText(a[1]), r2 = toText(a[2]);
        return r1 === '' ? rs : rs.split(r1).join(r2);
      case 'instr':
        chk(2); if (a[0] === null || a[1] === null) return null;
        var ix = toText(a[0]).indexOf(toText(a[1])); return ix < 0 ? 0 : ix + 1;
      case 'printf': case 'format':
        chk(1, 999); if (a[0] === null) return null;
        var fmt = toText(a[0]), ai = 1;
        return fmt.replace(/%([+-]?\d*(?:\.\d+)?)([dfs%])/g, function (_, sp, tp) {
          if (tp === '%') return '%';
          var v = a[ai++]; if (v === undefined || v === null) return tp === 's' ? '' : '0';
          if (tp === 'd') return String(Math.trunc(nv(toNum(v))));
          if (tp === 'f') { var pr = sp.indexOf('.') >= 0 ? Number(sp.split('.')[1]) : 6; return nv(toNum(v)).toFixed(pr); }
          return toText(v);
        });
      case 'nullif': chk(2); if (a[0] === null) return null; return (a[1] !== null && cmp(a[0], a[1]) === 0) ? null : a[0];
      case 'typeof': chk(1); if (a[0] === null) return 'null'; if (isRealV(a[0])) return 'real'; if (typeof a[0] === 'number') return 'integer'; return 'text';
      case 'unicode': chk(1); if (a[0] === null) return null; var us = toText(a[0]); return us.length ? us.charCodeAt(0) : null;
      case 'char': var chOut = ''; for (var ci = 0; ci < a.length; ci++) if (a[ci] !== null) chOut += String.fromCharCode(Math.trunc(nv(toNum(a[ci])))); return chOut;
      case 'hex': chk(1); if (a[0] === null) return null; var hs = toText(a[0]), hx = ''; for (var hi = 0; hi < hs.length; hi++) hx += hs.charCodeAt(hi).toString(16).toUpperCase().padStart(2, '0'); return hx;
      case 'last_insert_rowid': chk(0); return lastRowid;
      case 'changes': chk(0); return lastChanges;
      case 'total_changes': chk(0); return totalChanges;
      case 'random': chk(0); return Math.floor((Math.random() - 0.5) * 9007199254740990);
      case 'date': var d0 = parseDt(a); return d0 ? pad4(d0.getUTCFullYear()) + '-' + pad2(d0.getUTCMonth() + 1) + '-' + pad2(d0.getUTCDate()) : null;
      case 'time': var d1 = parseDt(a); return d1 ? pad2(d1.getUTCHours()) + ':' + pad2(d1.getUTCMinutes()) + ':' + pad2(d1.getUTCSeconds()) : null;
      case 'datetime': var d2 = parseDt(a); return d2 ? pad4(d2.getUTCFullYear()) + '-' + pad2(d2.getUTCMonth() + 1) + '-' + pad2(d2.getUTCDate()) + ' ' + pad2(d2.getUTCHours()) + ':' + pad2(d2.getUTCMinutes()) + ':' + pad2(d2.getUTCSeconds()) : null;
      case 'unixepoch': var d3 = parseDt(a); return d3 ? Math.floor(d3.getTime() / 1000) : null;
      case 'julianday': var d4 = parseDt(a); return d4 ? mkReal(d4.getTime() / 86400000 + 2440587.5) : null;
      case 'strftime':
        chk(1, 999); if (a[0] === null) return null;
        var f0 = toText(a[0]), d5 = parseDt(a.slice(1)); if (!d5) return null;
        return f0.replace(/%([YmdHMSwj%])/g, function (_, k) {
          if (k === 'Y') return pad4(d5.getUTCFullYear());
          if (k === 'm') return pad2(d5.getUTCMonth() + 1);
          if (k === 'd') return pad2(d5.getUTCDate());
          if (k === 'H') return pad2(d5.getUTCHours());
          if (k === 'M') return pad2(d5.getUTCMinutes());
          if (k === 'S') return pad2(d5.getUTCSeconds());
          if (k === 'w') return String(d5.getUTCDay());
          if (k === 's') return String(Math.floor(d5.getTime() / 1000));
          return '%';
        });
    }
    var ext = hooks.func && hooks.func(name, a.map(unwrap));
    if (ext) return typeof ext.v === 'number' && !Number.isInteger(ext.v) ? mkReal(ext.v) : ext.v;
    fail('no such function: ' + name);
  }

  // ───── Engine SELECT ─────
  function runSelect(node, outerEnv, scope) {
    if (!node) return { cols: [], rows: [] };
    if (node.k === 'select') {
      var sc = Object.create(scope || null);
      if (node.ctes) {
        node.ctes.forEach(function (cte) {
          if (node.rec && cte.sel.k === 'comp' && (cte.sel.op === 'UNION' || cte.sel.op === 'UNION ALL')) {
            sc[cte.name] = makeCteTable(cte.name, cte.cols, evalRecCte(cte, outerEnv, sc));
          } else {
            var res = runSelect(cte.sel, outerEnv, sc);
            sc[cte.name] = makeCteTable(cte.name, cte.cols, res);
          }
        });
      }
      if (node.order && node.body.k === 'core') { var ow = []; node.order.forEach(function (o) { findWins(o.e, ow); }); node.body._orderWins = ow; }
      var res2 = runSelect(node.body, outerEnv, sc);
      if (node.order) res2 = applyOrder(res2, node.order, outerEnv, sc);
      if (node.limit) res2 = applyLimit(res2, node.limit, node.offset, outerEnv, sc);
      return res2;
    }
    if (node.k === 'comp') {
      var L = runSelect(node.l, outerEnv, scope), R = runSelect(node.r, outerEnv, scope);
      if (L.cols.length !== R.cols.length) fail('SELECTs to the left and right of ' + node.op + ' do not have the same number of result columns');
      var out = [], seen = {}, i, k;
      if (node.op === 'UNION ALL') out = L.rows.concat(R.rows);
      else if (node.op === 'UNION') {
        for (i = 0; i < L.rows.length; i++) { k = rowKey(L.rows[i]); if (!seen[k]) { seen[k] = 1; out.push(L.rows[i]); } }
        for (i = 0; i < R.rows.length; i++) { k = rowKey(R.rows[i]); if (!seen[k]) { seen[k] = 1; out.push(R.rows[i]); } }
      } else if (node.op === 'INTERSECT ALL' || node.op === 'EXCEPT ALL') {       // theo số lần xuất hiện: INTERSECT ALL = min(m,n), EXCEPT ALL = max(m-n,0)
        var cnt = {}; for (i = 0; i < R.rows.length; i++) { k = rowKey(R.rows[i]); cnt[k] = (cnt[k] || 0) + 1; }
        var keep = node.op === 'INTERSECT ALL';
        for (i = 0; i < L.rows.length; i++) {
          k = rowKey(L.rows[i]);
          if (cnt[k] > 0) { cnt[k]--; if (keep) out.push(L.rows[i]); } else if (!keep) out.push(L.rows[i]);
        }
      } else if (node.op === 'INTERSECT') {
        var rset = {}; for (i = 0; i < R.rows.length; i++) rset[rowKey(R.rows[i])] = 1;
        for (i = 0; i < L.rows.length; i++) { k = rowKey(L.rows[i]); if (rset[k] && !seen[k]) { seen[k] = 1; out.push(L.rows[i]); } }
      } else { // EXCEPT
        var rset2 = {}; for (i = 0; i < R.rows.length; i++) rset2[rowKey(R.rows[i])] = 1;
        for (i = 0; i < L.rows.length; i++) { k = rowKey(L.rows[i]); if (!rset2[k] && !seen[k]) { seen[k] = 1; out.push(L.rows[i]); } }
      }
      return { cols: L.cols, rows: out };
    }
    if (node.k === 'values') {
      var vcols = node.rows[0].map(function (_, idx) { return node.row && fullGroupBy ? 'column_' + idx : 'column' + (idx + 1); });
      var vrows = node.rows.map(function (r) { return r.map(function (e) { return ev(e, { env: outerEnv || { cols: [], vals: [], parent: null }, group: null, ali: null, scope: scope }); }); });
      return { cols: vcols, rows: vrows };
    }
    return runCore(node, outerEnv, scope);
  }

  function makeCteTable(name, colNames, res) {
    var cols = res.cols.map(function (c, i) { return { name: (colNames && colNames[i]) || c, type: '', aff: 'B', collate: 'BINARY' }; });
    return { cols: cols, rows: res.rows.map(function (r, idx) { return { r: idx + 1, v: r }; }) };
  }
  function evalRecCte(cte, outerEnv, scope) {
    var base = runSelect(cte.sel.l, outerEnv, scope);
    var dist = cte.sel.op === 'UNION';
    var rows = [], seen = {};
    function pushRow(r) {
      if (dist) { var k = rowKey(r); if (seen[k]) return false; seen[k] = 1; }
      rows.push(r); return true;
    }
    var cur = [];
    base.rows.forEach(function (r) { if (pushRow(r)) cur.push(r); });
    var iter = 0;
    noCache++;
    try {
      while (cur.length) {
        if (++iter > 2000) fail('recursive CTE exceeded max iterations');
        scope[cte.name] = makeCteTable(cte.name, cte.cols, { cols: base.cols, rows: cur });
        var nxt = runSelect(cte.sel.r, outerEnv, scope);
        if (nxt.cols.length !== base.cols.length) fail('SELECTs to the left and right of UNION do not have the same number of result columns');
        cur = [];
        nxt.rows.forEach(function (r) { if (pushRow(r)) cur.push(r); });
      }
    } finally { noCache--; }
    return { cols: (cte.cols && cte.cols.length === base.cols.length) ? cte.cols : base.cols, rows: rows };
  }

  function loadSource(node, outerEnv, scope, hint) {
    if (node.k === 'tbl') {
      var low = node.name.toLowerCase(), al = (node.alias || node.name).toLowerCase();
      if (node.schema && /^information_schema$/i.test(node.schema) && low === 'partitions' && !db.tables[low]) return infoPartitions(al);
      if (scope && scope[low]) {
        var ct = scope[low];
        var cols = ct.cols.map(function (c) { return { t: al, n: c.name.toLowerCase(), orig: c.name, aff: c.aff || 'B', collate: c.collate || 'BINARY', star: true }; });
        return { cols: cols, rows: ct.rows.map(function (r) { return r.v.slice(); }) };
      }
      if (db.views[low]) {
        var vw = db.views[low];
        var vr = runSelect(makeParser(vw.sql).next(), outerEnv, scope);
        var vcols = vr.cols.map(function (c, idx) { var nm = (vw.cols && vw.cols[idx]) || c; return { t: al, n: nm.toLowerCase(), orig: nm, aff: 'B', collate: 'BINARY', star: true }; });
        return { cols: vcols, rows: vr.rows };
      }
      var t = table(node.name), ri = ridIdx(t);
      var tcols = t.columns.map(function (c) { return { t: al, n: c.name.toLowerCase(), orig: c.name, aff: affinity(c.type), collate: c.collate || 'BINARY', star: true, tn: t.name, ta: node.alias || node.name }; });
      if (ri < 0) tcols.push({ t: al, n: 'rowid', orig: 'rowid', aff: 'I', collate: 'BINARY', star: false });
      if (node.track) tcols.push({ t: al, n: '\u0000row', orig: '', aff: 'B', collate: 'BINARY', star: false, leaf: node });
      return {
        cols: tcols,
        rows: partRows(t, node.parts).map(function (r) { var v = ri < 0 ? r.v.concat([r.r]) : r.v.slice(); if (node.track) v.push(r); return v; })
      };
    }
    if (node.k === 'subtbl') {
      var sr = runSelect(node.sel, outerEnv, scope);
      return { cols: derivedCols(node, sr), rows: sr.rows };
    }
    if (node.k === 'join') {
      // MySQL: RIGHT JOIN … USING / NATURAL RIGHT JOIN = LEFT JOIN đảo hai vế (cột chung lấy theo bảng phải)
      if (fullGroupBy && node.kind === 'RIGHT' && (node.using || node.nat)) node = { k: 'join', kind: 'LEFT', nat: node.nat, l: node.r, r: node.l, on: null, using: node.using };
      var L = loadSource(node.l, outerEnv, scope, hint), R, latRows = null;
      if (node.r.k === 'subtbl' && node.r.lateral && node.kind !== 'RIGHT' && node.kind !== 'FULL') {       // LATERAL: chạy lại bảng dẫn xuất cho từng dòng bên trái
        var latCols = null;
        var latRun = function (vals) {
          var res = runSelect(node.r.sel, { cols: L.cols, vals: vals, parent: outerEnv || null }, scope);
          if (!latCols) latCols = derivedCols(node.r, res);
          return res.rows;
        };
        noCache++;
        try {
          latRows = L.rows.map(latRun);
          if (!latCols) latRun(L.cols.map(function () { return null; }));
        } finally { noCache--; }
        R = { cols: latCols, rows: [] };
      } else R = loadSource(node.r, outerEnv, scope, hint);
      (function () {
        var seen = {}; L.cols.forEach(function (c) { if (c.t) seen[c.t] = 1; });
        for (var ci = 0; ci < R.cols.length; ci++) if (R.cols[ci].t && seen[R.cols[ci].t] && R.cols[ci].star) {
          var shown = R.cols[ci].t; fail('Not unique table/alias: ' + shown, myErr(1066, '42000', "Not unique table/alias: '" + shown + "'"));
        }
      })();
      var cols = L.cols.concat(R.cols);
      var isLeft = node.kind === 'LEFT' || node.kind === 'FULL', isRight = node.kind === 'RIGHT' || node.kind === 'FULL';
      var using = node.using ? node.using.slice() : null;
      if (node.nat) {
        using = []; var lns = {};
        L.cols.forEach(function (c) { if (c.star) lns[c.n] = 1; });
        R.cols.forEach(function (c) { if (c.star && lns[c.n] && using.indexOf(c.n) < 0) using.push(c.n); });
      }
      var uPairs = null;
      if (using) {
        uPairs = using.map(function (un) {
          var li = -1, ri2 = -1;
          for (var a = 0; a < L.cols.length; a++) if (L.cols[a].star && L.cols[a].n === un) { li = a; break; }
          for (var b = 0; b < R.cols.length; b++) if (R.cols[b].star && R.cols[b].n === un) { ri2 = b; break; }
          if (li < 0 || ri2 < 0) fail('cannot join using column ' + un + ' - column not present in both tables');
          R.cols[L.cols.length ? ri2 : ri2].hu = true;
          cols[L.cols.length + ri2] = Object.assign({}, R.cols[ri2], { hu: true, star: false });
          return [li, ri2];
        });
      }
      var out = [], rMatched = isRight ? new Array(R.rows.length) : null;
      var lNull = L.cols.map(function () { return null; }), rNull = R.cols.map(function () { return null; });
      var cand = node.on && !uPairs && !latRows ? hashCandidates(node.on, cols, L, R, outerEnv, scope)
        : hint ? hashCandidates(hint, cols, L, R, outerEnv, scope, true) : null;
      for (var i = 0; i < L.rows.length; i++) {
        var matched = false, lr = L.rows[i];
        if (latRows) R.rows = latRows[i];
        var pick = cand && cand[i], count = pick ? pick.length : R.rows.length;
        for (var q = 0; q < count; q++) {
          var j = pick ? pick[q] : q, rr = R.rows[j], ok = true;
          if (uPairs) {
            for (var u = 0; u < uPairs.length; u++) {
              var lv = lr[uPairs[u][0]], rv = rr[uPairs[u][1]];
              if (lv === null || rv === null || cmpPair(lv, rv, L.cols[uPairs[u][0]].aff, R.cols[uPairs[u][1]].aff, 'BINARY') !== 0) { ok = false; break; }
            }
          } else if (node.on) {
            ok = toBool(ev(node.on, { env: { cols: cols, vals: lr.concat(rr), parent: outerEnv || null }, group: null, ali: null, scope: scope })) === true;
          }
          if (ok) { out.push(lr.concat(rr)); matched = true; if (rMatched) rMatched[j] = 1; }
        }
        if (!matched && isLeft) out.push(lr.concat(rNull));
      }
      if (isRight) {
        for (var j2 = 0; j2 < R.rows.length; j2++) if (!rMatched[j2]) {
          var combined = lNull.concat(R.rows[j2]);
          if (uPairs) uPairs.forEach(function (p) { combined[p[0]] = R.rows[j2][p[1]]; });
          out.push(combined);
        }
      }
      if (fullGroupBy && uPairs) {       // SELECT *: cột chung đứng đầu (theo thứ tự của bảng trái)
        var head = uPairs.map(function (p) { return p[0]; }).sort(function (a, b) { return a - b; });
        var order = head.concat(cols.map(function (_, k) { return k; }).filter(function (k) { return head.indexOf(k) < 0; }));
        cols = order.map(function (k) { return cols[k]; });
        out = out.map(function (r) { return order.map(function (k) { return r[k]; }); });
      }
      return { cols: cols, rows: out };
    }
    fail('invalid FROM');
  }

  function derivedCols(node, res) {
    var al = node.alias ? node.alias.toLowerCase() : '', names = node.colNames || res.cols;
    if (names.length !== res.cols.length) fail('column list mismatch', myErr(1353, 'HY000', 'In definition of view, derived table or common table expression, SELECT list and column names list have different column counts'));
    return names.map(function (c) { return { t: al, n: c.toLowerCase(), orig: c, aff: 'B', collate: 'BINARY', star: true }; });
  }

  // ───── sql_mode=ONLY_FULL_GROUP_BY (mặc định MySQL 8): 1055 / 1140 ─────
  var fullGroupBy = false, divZero = false;      // fullGroupBy = chế độ MySQL strict (sql_mode mặc định của MySQL 8)
  function skey(n) { return JSON.stringify(n, function (k, v) { return k.charAt(0) === '_' || k === 'text' ? undefined : v; }); }
  function resolveSrc(n, cols) {
    var found = -1, i, c;
    for (i = 0; i < cols.length; i++) {
      c = cols[i];
      if (c.n !== n.name || (n.tbl && c.t !== n.tbl)) continue;
      if (found >= 0) return -1;
      found = i;
    }
    return found;
  }
  function plainCols(n, out) {
    if (!n || isAggCall(n) || n.k === 'sub' || n.k === 'exists' || (n.k === 'fn' && (n.name === 'any_value' || n.name === 'grouping'))) return;
    if (n.k === 'col') { out.push(n); return; }
    kids(n).forEach(function (x) { plainCols(x, out); });
  }
  function eqPairs(n, out) {       // điều kiện a = b nối bằng AND
    if (!n) return;
    if (n.k === 'and') { eqPairs(n.l, out); eqPairs(n.r, out); }
    else if (n.k === 'cmp' && n.op === '=') out.push([inner(n.l), inner(n.r)]);
  }
  function joinEq(f, out) {         // ON của INNER / CROSS JOIN
    if (!f || f.k !== 'join') return;
    if (f.kind === 'INNER' || f.kind === 'CROSS') eqPairs(f.on, out);
    if (f.kind === 'INNER' || f.kind === 'CROSS' || f.kind === 'LEFT') joinEq(f.l, out);
    if (f.kind === 'INNER' || f.kind === 'CROSS') joinEq(f.r, out);
  }
  function checkFullGroupBy(node, cols, gali) {
    var covered = {}, exprs = {}, pairs = [], unresolved = false;
    (node.group || []).forEach(function (g) {
      g = inner(g);
      if (g.k === 'lit' && typeof g.v === 'number' && node.cols[g.v - 1] && !node.cols[g.v - 1].star) g = inner(node.cols[g.v - 1].e);
      else if (g.k === 'col' && !g.tbl && gali[g.name] && resolveSrc(g, cols) < 0) g = inner(gali[g.name]);
      if (g.k === 'col') { var i = resolveSrc(g, cols); if (i >= 0) covered[i] = 1; else unresolved = true; } else exprs[skey(g)] = 1;
    });
    if (node.having) { var hc = []; plainCols(node.having, hc); hc.forEach(function (x) { if (resolveSrc(x, cols) < 0 && !(!x.tbl && gali[x.name])) unresolved = true; }); }
    if (unresolved) return;        // cột GROUP BY / HAVING không có → để lỗi 1054 báo trước
    eqPairs(node.where, pairs); joinEq(node.from, pairs);
    var changed = true;
    while (changed) {
      changed = false;
      pairs.forEach(function (p) {
        var a = p[0], b = p[1];
        function st(x) { if (x.k === 'lit') return 'c'; if (x.k === 'col') { var i = resolveSrc(x, cols); return i >= 0 ? (covered[i] ? 'y' : i) : null; } return null; }
        var sa = st(a), sb = st(b);
        if (sa === null || sb === null) return;
        if ((sa === 'y' || sa === 'c') && typeof sb === 'number') { covered[sb] = 1; changed = true; }
        else if ((sb === 'y' || sb === 'c') && typeof sa === 'number') { covered[sa] = 1; changed = true; }
      });
      // khoá chính của một bảng đã được phủ hết → mọi cột của bảng đó phụ thuộc hàm
      var byAlias = {};
      cols.forEach(function (c, i) { if (c.tn) (byAlias[c.t] = byAlias[c.t] || []).push(i); });
      Object.keys(byAlias).forEach(function (al) {
        var idxs = byAlias[al], tb = db.tables[String(cols[idxs[0]].tn).toLowerCase()];
        if (!tb || !tb.pk || !tb.pk.length) return;
        var all = tb.pk.every(function (pn) { return idxs.some(function (i) { return covered[i] && cols[i].n === String(pn).toLowerCase(); }); });
        if (all) idxs.forEach(function (i) { if (!covered[i]) { covered[i] = 1; changed = true; } });
      });
    }
    function bad(n) {       // trả về cột không được phủ
      var arr = [], k, i;
      if (exprs[skey(n)]) return null;
      plainCols(n, arr);
      for (k = 0; k < arr.length; k++) {
        i = resolveSrc(arr[k], cols);
        if (i < 0 || !cols[i].tn) continue;            // cột của bảng cha (subquery) / bảng dẫn xuất: bỏ qua
        if (!covered[i]) return cols[i];
      }
      return null;
    }
    var pos = 0, c, b, k;
    for (k = 0; k < node.cols.length; k++) {
      c = node.cols[k];
      if (c.star) {
        for (var si = 0; si < cols.length; si++) if (cols[si].star && cols[si].tn && (!c.tbl || cols[si].t === c.tbl)) { pos++; if (!covered[si]) { b = cols[si]; break; } }
        if (b) break;
        continue;
      }
      pos++; b = bad(c.e);
      if (b) break;
    }
    if (!b) return;
    var nm = "'{db}." + (b.ta || b.tn) + '.' + b.orig + "'";
    if (!node.group) fail('In aggregated query without GROUP BY', myErr(1140, '42000', 'In aggregated query without GROUP BY, expression #' + pos + ' of SELECT list contains nonaggregated column ' + nm + '; this is incompatible with sql_mode=only_full_group_by'));
    fail('Expression #' + pos + ' of SELECT list is not in GROUP BY clause', myErr(1055, '42000', 'Expression #' + pos + ' of SELECT list is not in GROUP BY clause and contains nonaggregated column ' + nm + ' which is not functionally dependent on columns in GROUP BY clause; this is incompatible with sql_mode=only_full_group_by'));
  }

  // GROUP BY 1: số nguyên là số thứ tự cột trong SELECT
  function groupExprs(node) {
    if (!node.group) return null;
    return node.group.map(function (g) {
      var x = inner(g);
      if (x.k !== 'lit' || !Number.isInteger(x.v)) return g;
      var col = node.cols[x.v - 1];
      if (!col || col.star) fail('Unknown column in group statement', myErr(1054, '42S22', "Unknown column '" + x.v + "' in 'group statement'"));
      return col.e;
    });
  }

  function runCore(node, outerEnv, scope) {
    var groupBy = groupExprs(node);
    var orderWins = node._orderWins || [];
    if (hasWin(node.where)) winMisuse(firstWin(node.where).fn);
    (groupBy || []).concat(node.having ? [node.having] : []).forEach(function (x) { if (hasWin(x)) winMisuse(firstWin(x).fn); });
    // truy vấn con tương quan: tra chỉ mục thay vì chép và quét cả bảng cho từng dòng bên ngoài
    var plan = readOnly && !noCache && outerEnv ? indexPlan(node, outerEnv, scope) : null;
    var pick = plan ? lookupRows(plan, outerEnv, scope) : null;
    var hint = readOnly && !pick ? commaHint(node, scope) : null;
    var src = pick ? { cols: plan.src.cols, rows: pick.map(function (i) { return plan.src.rows[i]; }) }
      : node.from ? loadSource(node.from, outerEnv, scope, hint) : { cols: [], rows: [[]] };
    var filtered = [];
    if (node.where) {
      if (hasAgg(node.where)) fail('misuse of aggregate in WHERE');
      for (var i = 0; i < src.rows.length; i++) {
        var env = { cols: src.cols, vals: src.rows[i], parent: outerEnv || null };
        if (toBool(ev(node.where, { env: env, group: null, ali: null, scope: scope })) === true) filtered.push(env);
      }
    } else {
      for (var j = 0; j < src.rows.length; j++) filtered.push({ cols: src.cols, vals: src.rows[j], parent: outerEnv || null });
    }

    var needAgg = node.group || node.having || node.cols.some(function (c) { return !c.star && hasAgg(c.e); }) || orderWins.some(hasAgg);
    var gali = Object.create(null);      // bí danh cột SELECT dùng được trong GROUP BY / HAVING như MySQL
    node.cols.forEach(function (c) { if (!c.star && c.alias) gali[c.alias.toLowerCase()] = c.e; });
    if (fullGroupBy && needAgg) checkFullGroupBy(node, src.cols, gali);
    var groups;
    var rolls = null;       // WITH ROLLUP: mỗi phần tử = số cột GROUP BY còn giữ lại của dòng kết quả
    if (node.group) {
      var map = Object.create(null); groups = [];
      for (var g = 0; g < filtered.length; g++) {
        var gk = groupBy.map(function (ge) { lastCol = null; var kv = ev(ge, { env: filtered[g], group: null, ali: gali, scope: scope }); return keyOf(kv, collOf(ge) || (lastCol && lastCol.collate)); }).join('\u0001');
        if (!map[gk]) { map[gk] = []; groups.push(map[gk]); }
        map[gk].push(filtered[g]);
      }
      if (node.rollup) {
        var ru = rollupGroups(filtered, groupBy, gali, scope);
        groups = ru.groups; rolls = ru.kept;
      }
      if (node.having && !rolls) {
        groups = groups.filter(function (gr) {
          return toBool(ev(node.having, { env: gr[0], group: gr, ali: gali, scope: scope })) === true;
        });
      }
    } else if (needAgg) {
      groups = [filtered];
      if (node.having) {
        groups = groups.filter(function (gr) {
          return toBool(ev(node.having, { env: gr[0] || { cols: src.cols, vals: src.cols.map(function () { return null; }), parent: outerEnv || null }, group: gr, ali: gali, scope: scope })) === true;
        });
      }
    } else {
      groups = filtered.map(function (e) { return [e]; });
    }

    var outCols = [], outExprs = [], ali = Object.create(null);
    node.cols.forEach(function (c) {
      if (c.star) {
        var matched = false;
        src.cols.forEach(function (sc, idx) {
          if (!sc.star) return;
          if (c.tbl && sc.t !== c.tbl) return;
          matched = true;
          outCols.push(sc.orig);
          outExprs.push({ k: 'sidx', idx: idx });
        });
        if (c.tbl && !matched) fail('no such table: ' + c.tbl, myErr(1109, '42S02', "Unknown table '" + c.tbl + "' in field list"));
      } else {
        var name = c.alias || resultColName(c.e, c.text, src.cols, c.name);
        outCols.push(name);
        outExprs.push(c.e);
        if (c.alias) ali[c.alias.toLowerCase()] = c.e;
      }
    });

    var emptyRow = { cols: src.cols, vals: src.cols.map(function () { return null; }), parent: outerEnv || null };
    // ngữ cảnh tính từng dòng kết quả; ROLLUP: thay cột đã gộp bằng NULL và GROUPING() bằng hằng số
    var rowCtx = [], subs = [];
    groups.forEach(function (gr, gi) {
      var sub = rolls ? rollupRewriter(groupBy, rolls[gi], src.cols, gali) : null, al = ali;
      if (sub) { al = Object.create(null); for (var a in ali) al[a] = sub(ali[a]); }
      var cx = { env: gr[0] || emptyRow, group: needAgg ? gr : null, ali: al, scope: scope };
      if (sub && node.having) {
        var hal = Object.create(null); for (var h in gali) hal[h] = sub(gali[h]);
        if (toBool(ev(sub(node.having), { env: cx.env, group: gr, ali: hal, scope: scope })) !== true) return;
      }
      rowCtx.push(cx); subs.push(sub);
    });
    if (!rolls) node.cols.forEach(function (c) { if (!c.star && hasGrouping(c.e)) fail('misuse of aggregate: grouping()'); });
    var wins = [];
    outExprs.forEach(function (ex) { if (ex.k !== 'sidx') findWins(ex, wins); });
    wins = wins.concat(orderWins);
    var sorted = wins.length ? computeWindows(wins, rowCtx, subs, node.windows) : null;
    var rows = rowCtx.map(function (cx, i) {
      return outExprs.map(function (ex) {
        if (ex.k === 'sidx') return subs[i] && subs[i].nullCols[ex.idx] ? null : cx.env.vals[ex.idx];
        return ev(subs[i] ? subs[i](ex) : ex, cx);
      });
    });
    var keep = rows.map(function (_, i) { return i; });
    // MySQL: không có ORDER BY thì kết quả ra theo thứ tự sắp xếp của cửa sổ sau cùng
    if (sorted && fullGroupBy) keep = sorted;
    if (node.distinct) {
      var seen = {};
      keep = keep.filter(function (i) { var k = rowKey(rows[i]); if (seen[k]) return false; seen[k] = 1; return true; });
    }
    return {
      cols: outCols, rows: keep.map(function (i) { return rows[i]; }), _src: src, _needAgg: needAgg,
      _ctx: keep.map(function (i) { return rowCtx[i]; }), _subs: keep.map(function (i) { return subs[i]; })
    };
  }

  function resultColName(e, rawText, srcCols, orig) {
    if (e.k === 'col') {
      for (var i = 0; i < srcCols.length; i++) {
        if (srcCols[i].n === e.name && (!e.tbl || srcCols[i].t === e.tbl)) return srcCols[i].orig;
      }
      return e.orig;
    }
    return orig !== undefined ? orig : rawText || '?';
  }

  function applyOrder(res, order, outerEnv, scope) {
    if (!order || !order.length) return res;
    var indexed = res.rows.map(function (rw, idx) {
      var keys = order.map(function (o) {
        var e = inner(o.e);
        if (e.k === 'lit' && typeof e.v === 'number' && Number.isInteger(e.v)) {
          if (e.v < 1 || e.v > res.cols.length) fail('1st ORDER BY term out of range - should be between 1 and ' + res.cols.length);
          return rw[e.v - 1];
        }
        if (e.k === 'col' && !e.tbl) {
          for (var c = 0; c < res.cols.length; c++) if (res.cols[c].toLowerCase() === e.name) return rw[c];
        }
        if (res._ctx) return ev(res._subs[idx] ? res._subs[idx](o.e) : o.e, res._ctx[idx]);
        fail('no such column: ' + (e.orig || '?'));
      });
      return { rw: rw, keys: keys, idx: idx };
    });
    indexed.sort(function (a, b) {
      for (var k = 0; k < order.length; k++) {
        var va = a.keys[k], vb = b.keys[k], dir = order[k].dir, nulls = order[k].nulls;
        if (va === null && vb === null) continue;
        if (va === null || vb === null) {
          if (nulls === 'FIRST') return va === null ? -1 : 1;
          if (nulls === 'LAST') return va === null ? 1 : -1;
          return dir === 'DESC' ? (va === null ? 1 : -1) : (va === null ? -1 : 1);
        }
        var d = cmp(va, vb, collOf(order[k].e) || 'BINARY');
        if (d !== 0) return dir === 'DESC' ? -d : d;
      }
      return a.idx - b.idx;
    });
    return { cols: res.cols, rows: indexed.map(function (x) { return x.rw; }) };
  }

  function applyLimit(res, lim, off, outerEnv, scope) {
    var env = outerEnv || { cols: [], vals: [], parent: null };
    var l = Math.trunc(nv(toNum(ev(lim, { env: env, group: null, ali: null, scope: scope }))));
    var o = off ? Math.max(0, Math.trunc(nv(toNum(ev(off, { env: env, group: null, ali: null, scope: scope }))))) : 0;
    var rows = l < 0 ? res.rows.slice(o) : res.rows.slice(o, o + l);
    return { cols: res.cols, rows: rows };
  }

  // ───── Hàm cửa sổ: f(...) OVER (PARTITION BY … ORDER BY … ROWS|RANGE …) ─────
  var WIN_ONLY = { row_number: 1, rank: 1, dense_rank: 1, percent_rank: 1, cume_dist: 1, ntile: 1, lag: 1, lead: 1, first_value: 1, last_value: 1, nth_value: 1 };
  var WIN_AGG = { count: 1, sum: 1, avg: 1, min: 1, max: 1, total: 1 };
  var WIN_ARGS = { row_number: [0, 0], rank: [0, 0], dense_rank: [0, 0], percent_rank: [0, 0], cume_dist: [0, 0], ntile: [1, 1], lag: [1, 3], lead: [1, 3], first_value: [1, 1], last_value: [1, 1], nth_value: [2, 2] };
  function winMisuse(fn) { fail('misuse of window function ' + fn + '()', myErr(3593, 'HY000', "You cannot use the window function '" + fn + "' in this context.")); }
  function findWins(n, out) {
    if (!n) return out;
    if (n.k === 'win') {
      kids(n).forEach(function (x) { if (firstWin(x)) winMisuse(firstWin(x).fn); });
      out.push(n); return out;
    }
    kids(n).forEach(function (x) { findWins(x, out); });
    return out;
  }
  function firstWin(n) { if (!n) return null; if (n.k === 'win') return n; var k = kids(n); for (var i = 0; i < k.length; i++) { var w = firstWin(k[i]); if (w) return w; } return null; }
  function hasWin(n) { return !!firstWin(n); }
  function winErr(code, msg) { fail('window error ' + code, myErr(code, 'HY000', msg)); }
  // gộp đặc tả OVER với cửa sổ đặt tên (mệnh đề WINDOW)
  function resolveWindow(spec, named, seen) {
    function get(name) { var w = named && named[name]; if (!w) winErr(3579, "Window name '" + name + "' is not defined."); return w; }
    if (spec.name) return resolveWindow(get(spec.name), named, seen);
    if (!spec.ref) return spec;
    seen = seen || {};
    if (seen[spec.ref]) winErr(3580, 'There is a circularity in the window dependency graph.');
    seen[spec.ref] = 1;
    var base = resolveWindow(get(spec.ref), named, seen);
    if (spec.partition) winErr(3581, 'A window which depends on another cannot define partitioning.');
    if (base.frame) winErr(3582, "Window '" + spec.ref + "' has a frame definition, so cannot be referenced by another window.");
    if (spec.order && base.order) winErr(3583, "Window '<unnamed window>' cannot inherit '" + spec.ref + "' since both contain an ORDER BY clause.");
    return { partition: base.partition, order: spec.order || base.order, frame: spec.frame };
  }
  function checkFrame(w, label) {
    var f = w.frame; if (!f) return;
    var rank = function (b) { return b.t === 'pre' ? 0 : b.t === 'cur' ? 1 : 2; };
    if (f.lo.t === 'fol' && !f.lo.n) winErr(3584, "Window '" + label + "': frame start cannot be UNBOUNDED FOLLOWING.");
    if (f.hi.t === 'pre' && !f.hi.n) winErr(3585, "Window '" + label + "': frame end cannot be UNBOUNDED PRECEDING.");
    if (rank(f.lo) > rank(f.hi)) winErr(3586, "Window '" + label + "': frame start or end is negative, NULL or of non-integral type");
    [f.lo, f.hi].forEach(function (b) {
      if (!b.n) return;
      var x = b.n.k === 'lit' ? b.n.v : null;
      if (x === null || typeof x === 'string' || nv(x) < 0 || (f.unit === 'ROWS' && !Number.isInteger(nv(x)))) winErr(3586, "Window '" + label + "': frame start or end is negative, NULL or of non-integral type");
      if (f.unit === 'RANGE' && (!w.order || w.order.length !== 1)) winErr(3587, "Window '" + label + "' with RANGE N PRECEDING/FOLLOWING frame requires exactly one ORDER BY expression, of numeric or temporal type");
    });
  }
  // Tính mọi hàm cửa sổ cho các dòng rowCtx; gắn giá trị vào rowCtx[i].win. Trả về thứ tự dòng sau cửa sổ cuối cùng.
  function computeWindows(wins, rowCtx, subs, named) {
    var n = rowCtx.length, lastOrder = null, i;
    for (i = 0; i < n; i++) rowCtx[i].win = new Map();
    Object.keys(named || {}).forEach(function (k) { checkFrame(resolveWindow(named[k], named), k); });
    wins.forEach(function (node) {
      var w = resolveWindow(node.spec, named), label = node.spec.name || '<unnamed window>', fn = node.fn, args = node.args;
      checkFrame(w, label);
      var need = WIN_ARGS[fn] || [1, 1];
      if (args.length < need[0] || args.length > need[1]) fail('wrong number of arguments to function ' + fn + '()');
      (w.partition || []).concat((w.order || []).map(function (o) { return o.e; })).forEach(function (e) {
        if (hasWin(e)) winErr(3595, "You cannot nest a window function in the specification of window '" + label + "'.");
      });
      function at(e, i) { return ev(subs[i] ? subs[i](e) : e, rowCtx[i]); }
      var parts = [], byKey = Object.create(null), keys = [], colls = [];
      for (i = 0; i < n; i++) {
        var pk = (w.partition || []).map(function (e) { lastCol = null; var v = at(e, i); return keyOf(v, collOf(e) || (lastCol && lastCol.collate)); }).join('\u0001');
        if (!byKey[pk]) { byKey[pk] = []; parts.push(byKey[pk]); }
        byKey[pk].push(i);
        keys.push((w.order || []).map(function (o, j) { lastCol = null; var v = at(o.e, i); if (v !== null) colls[j] = collOf(o.e) || (lastCol && lastCol.collate) || 'BINARY'; return v; }));
      }
      function compare(a, b) {       // NULL nhỏ nhất (ASC đứng đầu, DESC đứng cuối) như MySQL
        for (var j = 0; j < (w.order || []).length; j++) {
          var d = cmp(keys[a][j], keys[b][j], colls[j] || 'BINARY');
          if (d) return w.order[j].dir === 'DESC' ? -d : d;
        }
        return 0;
      }
      parts.forEach(function (p) { p.sort(function (a, b) { return compare(a, b) || a - b; }); });
      parts.sort(function (a, b) {
        for (var j = 0; j < (w.partition || []).length; j++) {
          var d = cmp(at(w.partition[j], a[0]), at(w.partition[j], b[0]), 'BINARY');
          if (d) return d;
        }
        return 0;
      });
      lastOrder = [].concat.apply([], parts);
      parts.forEach(function (p) { windowPartition(node, w, p, compare, keys, at, rowCtx); });
    });
    return lastOrder;
  }
  function windowPartition(node, w, p, compare, keys, at, rowCtx) {
    var fn = node.fn, args = node.args, m = p.length, i, j;
    var from = new Array(m), to = new Array(m);      // nhóm peers của từng vị trí: [from, to]
    for (i = 0; i < m; i = j) {
      for (j = i + 1; j < m && !compare(p[i], p[j]); j++);
      for (var x = i; x < j; x++) { from[x] = i; to[x] = j - 1; }
    }
    function set(i, v) { rowCtx[p[i]].win.set(node, v); }
    function intArg(e, row, min) {
      var v = e ? at(e, row) : null;
      if (v === null || typeof v === 'string' || !Number.isInteger(nv(v)) || nv(v) < min) fail('bad window argument', myErr(1210, 'HY000', 'Incorrect arguments to ' + fn));
      return nv(v);
    }
    var dense = 0, buckets = fn === 'ntile' && m ? intArg(args[0], p[0], 1) : 0;
    // khung [lo, hi] (chỉ số trong partition) của dòng i
    function frame(i) {
      var f = w.frame;
      if (!f) return [0, w.order ? to[i] : m - 1];
      function edge(b, isLo) {
        if (b.t === 'cur') return f.unit === 'ROWS' ? i : (isLo ? from[i] : to[i]);
        if (!b.n) return b.t === 'pre' ? 0 : m - 1;
        var off = nv(b.n.v), sign = b.t === 'pre' ? -1 : 1;
        if (f.unit === 'ROWS') return i + sign * off;
        var cur = keys[p[i]][0];
        if (cur === null) return isLo ? from[i] : to[i];
        if (typeof cur === 'string') winErr(3587, "Window '<unnamed window>' with RANGE N PRECEDING/FOLLOWING frame requires exactly one ORDER BY expression, of numeric or temporal type");
        var dir = w.order[0].dir === 'DESC' ? -1 : 1, limit = dir * nv(cur) + sign * off, k;
        // NULL đứng đầu khi ASC (coi như -∞), đứng cuối khi DESC (+∞) → khung UNBOUNDED vẫn gồm dòng NULL
        var pos = function (k) { var v = keys[p[k]][0]; return v === null ? dir * -Infinity : dir * nv(v); };
        if (isLo) { for (k = 0; k < m; k++) if (pos(k) >= limit) return k; return m; }
        for (k = m - 1; k >= 0; k--) if (pos(k) <= limit) return k;
        return -1;
      }
      return [Math.max(0, edge(f.lo, true)), Math.min(m - 1, edge(f.hi, false))];
    }
    var vals = null;
    if (WIN_AGG[fn] || fn === 'first_value' || fn === 'last_value' || fn === 'nth_value') {
      if (fn !== 'count' && args.length === 1 && args[0].k === 'star') fail('wrong number of arguments to function ' + fn + '()');
      vals = p.map(function (row) { return args[0] && args[0].k !== 'star' ? at(args[0], row) : 1; });
    }
    var prevKey = null, prevVal = null;
    var run = { n: 0, sum: 0, real: false, best: null, upto: -1 };      // cộng dồn khi khung luôn bắt đầu ở dòng đầu
    function aggregate(lo, hi) {
      if (lo > 0) { run = { n: 0, sum: 0, real: false, best: null, upto: -1 }; }
      var st = lo > 0 ? { n: 0, sum: 0, real: false, best: null, upto: lo - 1 } : run;
      for (var k = st.upto + 1; k <= hi; k++) {
        var v = vals[k];
        if (v === null) continue;
        st.n++;
        if (fn === 'min' || fn === 'max') { var d = st.best === null ? 0 : cmp(v, st.best, 'BINARY'); if (st.best === null || (fn === 'min' ? d < 0 : d > 0)) st.best = v; }
        else if (fn !== 'count') { var num = toNum(v); if (isRealV(num)) st.real = true; st.sum += nv(num); }
      }
      st.upto = Math.max(st.upto, hi);
      if (fn === 'count') return st.n;
      if (fn === 'total') return mkReal(st.sum);
      if (!st.n) return null;
      if (fn === 'min' || fn === 'max') return st.best;
      if (fn === 'avg') return mkReal(st.sum / st.n);
      return st.real ? mkReal(st.sum) : st.sum;
    }
    for (i = 0; i < m; i++) {
      var row = p[i];
      if (from[i] === i) dense++;
      if (fn === 'row_number') set(i, i + 1);
      else if (fn === 'rank') set(i, from[i] + 1);
      else if (fn === 'dense_rank') set(i, dense);
      else if (fn === 'percent_rank') set(i, mkReal(m > 1 ? from[i] / (m - 1) : 0));
      else if (fn === 'cume_dist') set(i, mkReal((to[i] + 1) / m));
      else if (fn === 'ntile') {
        var size = Math.floor(m / buckets), big = m % buckets;
        set(i, i < big * (size + 1) ? Math.floor(i / (size + 1)) + 1 : big + Math.floor((i - big * (size + 1)) / size) + 1);
      } else if (fn === 'lag' || fn === 'lead') {
        var off = args[1] ? intArg(args[1], row, 0) : 1, t = fn === 'lag' ? i - off : i + off;
        set(i, t >= 0 && t < m ? at(args[0], p[t]) : (args[2] ? at(args[2], row) : null));
      } else {
        var f = frame(i), lo = f[0], hi = f[1];
        if (fn === 'first_value') set(i, lo <= hi ? vals[lo] : null);
        else if (fn === 'last_value') set(i, lo <= hi ? vals[hi] : null);
        else if (fn === 'nth_value') { var nth = intArg(args[1], row, 1); set(i, lo + nth - 1 <= hi ? vals[lo + nth - 1] : null); }
        else {
          var key = lo + ':' + hi;
          if (key !== prevKey) { prevKey = key; prevVal = lo <= hi ? aggregate(lo, hi) : (fn === 'count' ? 0 : fn === 'total' ? mkReal(0) : null); }
          set(i, prevVal);
        }
      }
    }
  }

  // ───── GROUP BY … WITH ROLLUP ─────
  // Sắp theo từng cột nhóm, sau mỗi cụm thêm dòng tổng (kept = số cột nhóm còn giữ).
  function rollupGroups(filtered, groupBy, gali, scope) {
    var groups = [], kept = [];
    if (!filtered.length) return { groups: groups, kept: kept };
    var items = filtered.map(function (env) {
      var vals = [], keys = [], colls = [];
      groupBy.forEach(function (ge) { lastCol = null; var v = ev(ge, { env: env, group: null, ali: gali, scope: scope }); var coll = collOf(ge) || (lastCol && lastCol.collate) || 'BINARY'; vals.push(v); colls.push(coll); keys.push(keyOf(v, coll)); });
      return { env: env, vals: vals, keys: keys, colls: colls };
    });
    (function walk(list, level) {
      if (level < groupBy.length) {
        var map = Object.create(null), subs = [];
        list.forEach(function (it) { var k = it.keys[level]; if (!map[k]) { map[k] = []; subs.push(map[k]); } map[k].push(it); });
        subs.sort(function (a, b) { return cmp(a[0].vals[level], b[0].vals[level], a[0].colls[level]); });
        subs.forEach(function (s) { walk(s, level + 1); });
      }
      groups.push(list.map(function (it) { return it.env; })); kept.push(level);
    })(items, 0);
    return { groups: groups, kept: kept };
  }
  function hasGrouping(n) { if (!n) return false; if (n.k === 'fn' && n.name === 'grouping') return true; return kids(n).some(hasGrouping); }
  // Hàm viết lại biểu thức cho một dòng ROLLUP có `kept` cột nhóm còn giữ
  function rollupRewriter(groupBy, kept, cols, gali) {
    function ident(e) {
      e = inner(e);
      if (e.k === 'col') {
        var i = resolveSrc(e, cols);
        if (i >= 0) return '#' + i;
        if (!e.tbl && gali[e.name] && gali[e.name] !== e) return ident(gali[e.name]);
      }
      return skey(e);
    }
    var ids = groupBy.map(ident), gone = {}, nullCols = {};
    ids.forEach(function (id, i) { if (i >= kept && ids.indexOf(id) >= kept) { gone[id] = 1; if (id.charAt(0) === '#') nullCols[id.slice(1)] = 1; } });
    var cache = new Map();
    function sub(n) {
      if (!n || typeof n !== 'object') return n;
      if (cache.has(n)) return cache.get(n);
      var out = walk(n); cache.set(n, out); return out;
    }
    function walk(n) {
      if (n.k === 'fn' && n.name === 'grouping') {
        var bits = 0;
        if (!n.args.length) fail('wrong number of arguments to function grouping()');
        n.args.forEach(function (a, i) {
          var id = ident(a);
          if (ids.indexOf(id) < 0) fail('grouping argument', myErr(3602, 'HY000', 'Argument #' + i + ' of GROUPING function is not in GROUP BY'));
          bits = bits * 2 + (gone[id] ? 1 : 0);
        });
        return { k: 'lit', v: bits };
      }
      if (isAggCall(n) || n.k === 'sub' || n.k === 'exists' || n.k === 'lit') return n;
      if (gone[ident(n)]) return { k: 'lit', v: null };
      if (n.k === 'col') return n;
      var copy = {}, changed = false;
      for (var key in n) {
        var v = n[key], nvl = v;
        if (key === 'sel' || key.charAt(0) === '_') { copy[key] = v; continue; }
        if (Array.isArray(v)) {
          nvl = v.map(function (x) { if (Array.isArray(x)) return x.map(sub); return x && x.k ? sub(x) : x && x.e ? { e: sub(x.e), dir: x.dir } : x; });
          changed = changed || JSON.stringify(nvl) !== JSON.stringify(v);
        } else if (v && typeof v === 'object' && v.k) { nvl = sub(v); changed = changed || nvl !== v; }
        else if (key === 'spec') {
          nvl = { name: v.name, ref: v.ref, frame: v.frame, partition: v.partition && v.partition.map(sub), order: v.order && v.order.map(function (o) { return { e: sub(o.e), dir: o.dir }; }) };
          changed = true;
        }
        copy[key] = nvl;
      }
      return changed && n.k !== 'win' ? copy : n;       // hàm cửa sổ giữ nguyên nút (giá trị tra theo nút), tham số được viết lại lúc tính
    }
    sub.nullCols = nullCols;
    return sub;
  }

  // ───── EXPLAIN: kế hoạch mô phỏng theo cách chọn chỉ mục của MySQL (ước lượng, không có bộ tối ưu thật) ─────
  var EXPLAIN_COLS = ['id', 'select_type', 'table', 'partitions', 'type', 'possible_keys', 'key', 'key_len', 'ref', 'rows', 'filtered', 'Extra'];
  function indexList(t) {
    var out = [], seen = {};
    function add(name, cols, unique) { var k = name.toLowerCase(); while (seen[k]) k += '_2'; seen[k] = 1; out.push({ name: k === name.toLowerCase() ? name : k, cols: cols.map(function (c) { return String(c).toLowerCase(); }), unique: unique }); }
    if (t.pk && t.pk.length) add('PRIMARY', t.pk, true);
    t.columns.forEach(function (c) { if (c.unique) add(c.name, [c.name], true); });
    (t.uniques || []).forEach(function (u) { add(u[0], u, true); });
    Object.keys(db.indexes).forEach(function (k) { var x = db.indexes[k]; if (x.table.toLowerCase() === t.name.toLowerCase()) add(x.name, x.columns, x.unique); });
    (t.fks || []).forEach(function (f) { if (f.cols && !out.some(function (i) { return i.cols[0] === String(f.cols[0]).toLowerCase(); })) add(f.name || String(f.cols[0]), f.cols, false); });
    return out;
  }
  function keyLen(t, names) {
    return names.reduce(function (sum, nm) {
      var c = t.columns[colIdx(t, nm)], ty = String(c.type).toUpperCase(), m = /\((\d+)(?:\s*,\s*(\d+))?\)/.exec(ty), len;
      if (/TINYINT|BOOL/.test(ty)) len = 1; else if (/SMALLINT/.test(ty)) len = 2; else if (/MEDIUMINT/.test(ty)) len = 3; else if (/BIGINT/.test(ty)) len = 8;
      else if (/INT/.test(ty)) len = 4; else if (/VARCHAR/.test(ty)) len = 4 * (m ? +m[1] : 255) + 2; else if (/CHAR/.test(ty)) len = 4 * (m ? +m[1] : 1);
      else if (/DATETIME|TIMESTAMP/.test(ty)) len = 5; else if (/DATE|TIME/.test(ty)) len = 3; else if (/FLOAT/.test(ty)) len = 4; else if (/DOUBLE|REAL/.test(ty)) len = 8;
      else if (/DECIMAL|NUMERIC/.test(ty)) len = Math.ceil((m ? +m[1] : 10) / 2) + 1; else len = 767;
      var nullable = !c.notNull && !(t.pk || []).some(function (p) { return String(p).toLowerCase() === c.name.toLowerCase(); });
      return sum + len + (nullable ? 1 : 0);
    }, 0);
  }
  function explain(st) {
    var rows = [], nextId = 1, dbName = 'mnha';
    if (st.multi) st = { k: 'core', cols: [{ star: true }], from: st.from, where: st.where, group: null };      // EXPLAIN UPDATE/DELETE nhiều bảng
    if (st.k === 'insert' || st.k === 'update' || st.k === 'delete') {
      var t = table(st.table), al = st.alias || t.name;
      (st.cols || []).concat((st.sets || []).map(function (s) { return s.col; })).forEach(function (c) { if (colIdx(t, c) < 0) fail('no such column: ' + c, myErr(1054, '42S22', "Unknown column '" + c + "' in 'field list'")); });
      if (st.k === 'insert') {
        rows.push([1, st.act === 'REPLACE' ? 'REPLACE' : 'INSERT', t.name, null, 'ALL', indexList(t).map(function (i) { return i.name; }).join(',') || null, null, null, null, null, null, null]);
        if (st.sel) walkSelect(st.sel, 'PRIMARY', 1);
      } else {
        var body = { k: 'core', cols: [{ star: true }], from: { k: 'tbl', name: t.name, alias: al }, where: st.where, group: null };
        runSelect(body, null, null);                        // kiểm tra cột trong WHERE (chỉ đọc)
        walkSelect(body, 'SIMPLE', 1);
        rows[0][1] = st.k.toUpperCase();
        if (rows[0][4] === 'const') { rows[0][4] = 'range'; }
      }
      return { cols: EXPLAIN_COLS, rows: rows };
    }
    try { runSelect(st, null, null); }                      // chạy thử để báo lỗi bảng / cột sai như MySQL
    catch (e) { if (!(e.my && e.my.errno === 1242)) throw e; }
    var simple = !multiBlock(st);
    walkSelect(st, simple ? 'SIMPLE' : 'PRIMARY', nextId++);
    rows.sort(function (a, b) { return (a[0] === null) - (b[0] === null) || a[0] - b[0]; });
    return { cols: EXPLAIN_COLS, rows: rows };

    function subSelects(n, out) {
      if (!n) return out;
      if (n.k === 'sub' || n.k === 'exists' || (n.k === 'in' && n.sel)) out.push(n.sel || n.sub);
      kids(n).forEach(function (x) { subSelects(x, out); });
      return out;
    }
    function coreSubs(c) {
      var out = [];
      (c.cols || []).forEach(function (x) { if (!x.star) subSelects(x.e, out); });
      subSelects(c.where, out); subSelects(c.having, out);
      return out;
    }
    function multiBlock(s) {
      if (s.k === 'select') return !!s.ctes || multiBlock(s.body);
      if (s.k === 'comp') return true;
      if (s.k !== 'core') return false;
      return coreSubs(s).length > 0 || (function has(f) { return !!f && (f.k === 'subtbl' || (f.k === 'join' && (has(f.l) || has(f.r)))); })(s.from);
    }
    function walkSelect(s, type, id, order, limit, ctes) {
      if (s.k === 'select') {
        var cm = Object.create(ctes || null);
        (s.ctes || []).forEach(function (c) { cm[c.name] = c; });
        return walkSelect(s.body, type, id, s.order, s.limit, cm);
      }
      if (s.k === 'comp') {
        walkSelect(s.l, type, id, null, null, ctes);
        var rid = nextId++;
        walkSelect(s.r, /^UNION/.test(s.op) ? 'UNION' : s.op.split(' ')[0], rid, null, null, ctes);
        if (s.op !== 'UNION ALL') rows.push([null, s.op.split(' ')[0] + ' RESULT', '<' + s.op.split(' ')[0].toLowerCase() + id + ',' + rid + '>', null, 'ALL', null, null, null, null, null, null, 'Using temporary' + (order ? '; Using filesort' : '')]);
        return;
      }
      if (s.k === 'values') { rows.push([id, type, null, null, null, null, null, null, null, null, null, 'No tables used']); return; }
      var tables = [], conds = [], pending = [];
      (function flat(f) {
        if (!f) return;
        if (f.k === 'join') { flat(f.l); flat(f.r); if (f.on) splitAnd(f.on, conds); if (f.using && tables.length > 1) { var rt = tables[tables.length - 1], lt = tables[tables.length - 2]; f.using.forEach(function (u) { conds.push({ k: 'cmp', op: '=', l: { k: 'col', tbl: lt.alias, name: u }, r: { k: 'col', tbl: rt.alias, name: u } }); }); } return; }
        var low = f.k === 'tbl' ? f.name.toLowerCase() : null;
        if (f.k === 'subtbl' || (ctes && ctes[low]) || db.views[low]) {
          var sel = f.k === 'subtbl' ? f.sel : (ctes && ctes[low]) ? ctes[low].sel : makeParser(db.views[low].sql).next();
          var did = nextId++;
          tables.push({ alias: String(f.alias || f.name).toLowerCase(), show: '<derived' + did + '>', t: null, n: runSelect(f.k === 'subtbl' && f.lateral ? { k: 'values', rows: [[{ k: 'lit', v: 1 }]] } : sel, null, ctes ? cteScope(ctes) : null).rows.length });
          pending.push({ sel: sel, type: f.lateral ? 'DEPENDENT DERIVED' : 'DERIVED', id: did });
          return;
        }
        if (!db.tables[low]) { tables.push({ alias: String(f.alias || f.name).toLowerCase(), show: f.alias || f.name, t: null, n: null }); return; }
        var t = db.tables[low];
        tables.push({ alias: String(f.alias || f.name).toLowerCase(), show: f.alias || t.name, t: t, n: t.rows.length });
      })(s.from);
      splitAnd(s.where, conds);
      if (!tables.length) rows.push([id, type, null, null, null, null, null, null, null, null, null, 'No tables used']);
      tables.forEach(function (tb, ti) { rows.push(planTable(tb, ti, tables, conds, s, id, type, order)); });
      pending.forEach(function (p) { walkSelect(p.sel, p.type, p.id, null, null, ctes); });
      coreSubs(s).forEach(function (q) {
        var sid = nextId++, saved = corrFlag, dep;
        corrFlag = false; noCache++;
        try { runSelect(q, null, ctes ? cteScope(ctes) : null); dep = false; } catch (e) { dep = true; }       // tham chiếu cột ngoài → không tự chạy được
        finally { noCache--; corrFlag = saved; }
        walkSelect(q, dep ? 'DEPENDENT SUBQUERY' : 'SUBQUERY', sid, null, null, ctes);
      });
    }
    function cteScope(ctes) {
      var sc = Object.create(null), names = [];
      for (var k in ctes) names.unshift(k);
      names.forEach(function (k) { var c = ctes[k]; sc[k] = makeCteTable(k, c.cols, runSelect({ k: 'select', ctes: [c], rec: true, body: { k: 'core', cols: [{ star: true }], from: { k: 'tbl', name: k } } }, null, sc)); });
      return sc;
    }
    function splitAnd(n, out) { if (!n) return; if (n.k === 'and') { splitAnd(n.l, out); splitAnd(n.r, out); } else out.push(n); }
    function planTable(tb, ti, tables, conds, s, id, type, order) {
      var t = tb.t;
      function mine(e) {
        e = inner(e);
        if (!t || !e || e.k !== 'col' || (e.tbl && e.tbl !== tb.alias) || colIdx(t, e.name) < 0) return null;
        if (!e.tbl && tables.some(function (o) { return o !== tb && o.t && colIdx(o.t, e.name) >= 0; })) return null;
        return e.name;
      }
      // toán hạng phía kia dùng tra chỉ mục được: hằng số, hoặc cột của bảng đứng trước
      function refOf(e) {
        e = inner(e);
        if (!e) return null;
        if (e.k === 'lit') return { c: 'const', v: e.v };
        if (e.k === 'col') for (var i = 0; i < tables.length; i++) {
          var o = tables[i];
          if (o === tb || !o.t || (e.tbl && e.tbl !== o.alias) || colIdx(o.t, e.name) < 0) continue;
          return i < ti ? { c: dbName + '.' + o.alias + '.' + o.t.columns[colIdx(o.t, e.name)].name } : null;
        }
        return null;
      }
      var eqs = {}, ranges = {}, filters = 0, hasRange = false;
      conds.forEach(function (c) {
        var used = false, col, ref;
        if (c.k === 'cmp' && c.op === '=') {
          if ((col = mine(c.l)) && (ref = refOf(c.r))) { eqs[col] = ref; used = true; }
          else if ((col = mine(c.r)) && (ref = refOf(c.l))) { eqs[col] = ref; used = true; }
        } else if (c.k === 'cmp' && c.op !== '!=') {
          if ((col = mine(c.l)) && refOf(c.r)) { ranges[col] = 1; used = true; } else if ((col = mine(c.r)) && refOf(c.l)) { ranges[col] = 1; used = true; }
        } else if ((c.k === 'between' && !c.not) || (c.k === 'in' && !c.not && c.list) || (c.k === 'like' && !c.not && !c.regex && c.pat.k === 'lit' && !/^[%_]/.test(String(c.pat.v)))) {
          if ((col = mine(c.e))) { ranges[col] = 1; used = true; }
        }
        var refsMe = (function any(n) { return !!n && (!!mine(n) || kids(n).some(any)); })(c);
        if (refsMe) { filters++; if (used && c.op !== '=') hasRange = true; }
      });
      var idx = t ? indexList(t) : [], possible = [], pick = null, access = 'ALL', ref = null, est = tb.n, keyCols = [];
      idx.forEach(function (ix) {
        var lead = 0; while (lead < ix.cols.length && eqs[ix.cols[lead]]) lead++;
        if (!lead && !ranges[ix.cols[0]]) return;
        possible.push(ix.name);
        var kind, score;
        if (ix.unique && lead === ix.cols.length) {
          var allConst = ix.cols.every(function (c) { return eqs[c].c === 'const'; });
          kind = allConst ? 'const' : 'eq_ref'; score = allConst ? 4 : 3;
        } else if (lead) { kind = 'ref'; score = 2; }
        else { kind = 'range'; score = 1; }
        if (!pick || score > pick.score) pick = { ix: ix, kind: kind, score: score, lead: lead };
      });
      if (pick) {
        access = pick.kind;
        keyCols = pick.ix.cols.slice(0, pick.lead || 1);
        if (pick.lead) ref = keyCols.map(function (c) { return eqs[c].c; }).join(',');
        if (access === 'const' || access === 'eq_ref') est = 1;
        else if (access === 'ref') {
          var pos = keyCols.map(function (c) { return colIdx(t, c); });
          if (keyCols.every(function (c) { return eqs[c].c === 'const'; })) est = t.rows.filter(function (r) { return keyCols.every(function (c, i) { return r.v[pos[i]] !== null && cmpPair(r.v[pos[i]], eqs[c].v, affinity(t.columns[pos[i]].type), null, 'NOCASE') === 0; }); }).length || 1;
          else { var d = {}; t.rows.forEach(function (r) { d[rowKey(pos.map(function (i) { return r.v[i]; }))] = 1; }); est = Math.max(1, Math.round(t.rows.length / (Object.keys(d).length || 1))); }
        } else est = Math.max(1, Math.round(tb.n / 3));
      }
      var extra = [], covering = false;
      if (t && !s.cols.some(function (c) { return c.star; })) {
        var used = [];
        var collect = function (n) { if (!n) return; var m = mine(n); if (m) used.push(m); kids(n).forEach(collect); };
        s.cols.forEach(function (c) { collect(c.e); }); conds.forEach(collect); (s.group || []).forEach(collect); (order || []).forEach(function (o) { collect(o.e); });
        var cover = (pick ? [pick.ix] : idx).filter(function (ix) { return used.length && used.every(function (u) { return ix.cols.indexOf(u) >= 0 || (t.pk || []).some(function (p) { return String(p).toLowerCase() === u; }); }); })[0];
        if (cover) { covering = true; if (!pick) { access = 'index'; pick = { ix: cover }; keyCols = cover.cols; } }
      }
      var exact = access === 'const' || access === 'eq_ref';
      if (filters && !exact && !(access === 'ref' && filters === Object.keys(eqs).length)) extra.push('Using where');
      if (covering && access !== 'const') extra.push('Using index');
      if (ti > 0 && access === 'ALL') extra.push('Using join buffer (hash join)');
      var sortsByKey = order && pick && order.every(function (o, i) { return o.dir === 'ASC' && mine(o.e) === pick.ix.cols[i]; });
      if (ti === 0) {
        if (s.group || s.distinct) extra.push('Using temporary');
        if (order && !sortsByKey && access !== 'const') extra.push('Using filesort');
      }
      var filtered = !filters ? 100 : pick ? 100 : Object.keys(eqs).length ? 10 : hasRange ? 33.33 : 50;
      var parts = t && t.part ? t.part.parts.map(function (p) { return p.name; }).join(',') : null;
      return [id, type, tb.show, parts, access, possible.join(',') || null, pick ? pick.ix.name : null, pick ? String(keyLen(t, keyCols)) : null, ref, est, filtered === 100 ? mkReal(100) : filtered, extra.join('; ') || null];
    }
  }

  // ───── Bảng, ràng buộc, DML & DDL ─────
  function table(n) {
    var k = String(n).toLowerCase(), t = db.tables[k];
    if (!t) {
      if (db.views[k]) fail('cannot modify ' + n + ' because it is a view');
      fail('no such table: ' + n);
    }
    return t;
  }
  function colIdx(t, name) {
    var l = String(name).toLowerCase();
    for (var i = 0; i < t.columns.length; i++) if (t.columns[i].name.toLowerCase() === l) return i;
    return -1;
  }
  function ridIdx(t) {
    if (t.pk.length !== 1) return -1;
    var i = colIdx(t, t.pk[0]);
    return i >= 0 && /^INTEGER$/i.test(String(t.columns[i].type).trim()) ? i : -1;
  }
  function uniqueSets(t) {
    var sets = [];
    if (t.pk.length && ridIdx(t) < 0) sets.push(t.pk.map(function (n) { return colIdx(t, n); }));
    t.columns.forEach(function (c, i) { if (c.unique) sets.push([i]); });
    t.uniques.forEach(function (u) { sets.push(u.map(function (n) { return colIdx(t, n); })); });
    Object.keys(db.indexes).forEach(function (k) {
      var x = db.indexes[k];
      if (x.unique && x.table.toLowerCase() === t.name.toLowerCase()) sets.push(x.columns.map(function (n) { return colIdx(t, n); }));
    });
    return sets;
  }
  function emptyEnv() { return { env: { cols: [], vals: [], parent: null }, group: null, ali: null, scope: null }; }
  function defaultOf(col) { return col.dflt === null || col.dflt === undefined ? null : ev(parseExprText(col.dflt), emptyEnv()); }
  function findRowByRid(t, rid) {
    var lo = 0, hi = t.rows.length - 1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1, r = t.rows[mid].r;
      if (r === rid) return mid;
      if (r < rid) lo = mid + 1; else hi = mid - 1;
    }
    return -1;
  }
  function findRowPos(t, row) {
    var pos = findRowByRid(t, row.r);
    if (pos >= 0 && t.rows[pos] === row) return pos;
    return t.rows.indexOf(row);
  }
  function insertSorted(t, row) {
    var rows = t.rows, n = rows.length;
    if (!n || rows[n - 1].r < row.r) { rows.push(row); return; }
    var lo = 0, hi = n;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (rows[mid].r < row.r) lo = mid + 1; else hi = mid; }
    rows.splice(lo, 0, row);
  }
  function nextRid(t) {
    var last = t.rows.length ? t.rows[t.rows.length - 1].r : 0, k = t.name.toLowerCase();
    var ai = t.columns.some(function (c) { return c.ai; });
    return Math.max(last, ai ? (db.seq[k] || 0) : 0) + 1;
  }
  // MySQL: Duplicate entry '1' for key 'Customer.PRIMARY' (khoá ghép nối bằng '-')
  function dupErr(t, set, key) {
    var low = t.columns.map(function (c) { return c.name.toLowerCase(); }), pk = (t.pk || []).map(function (x) { return String(x).toLowerCase(); });
    var isPk = pk.length === set.length && set.every(function (x) { return pk.indexOf(low[x]) >= 0; });
    return myErr(1062, '23000', "Duplicate entry '" + key.map(function (v) { return toText(nv(v)); }).join('-') + "' for key '" + t.name + '.' + (isPk ? 'PRIMARY' : t.columns[set[0]].name) + "'");
  }
  function findConflicts(t, vals, rid, exclude) {
    var out = [], ri = ridIdx(t), i, j;
    if (ri >= 0) {
      var pos = findRowByRid(t, rid);
      if (pos >= 0 && t.rows[pos] !== exclude) out.push({ row: t.rows[pos], msg: 'UNIQUE constraint failed: ' + t.name + '.' + t.columns[ri].name, cols: [t.columns[ri].name.toLowerCase()], my: dupErr(t, [ri], [vals[ri]]) });
    }
    uniqueSets(t).forEach(function (set) {
      var key = [];
      for (i = 0; i < set.length; i++) { if (vals[set[i]] === null) return; key.push(vals[set[i]]); }
      var kk = rowKey(key);
      for (j = 0; j < t.rows.length; j++) {
        var r = t.rows[j]; if (r === exclude) continue;
        var rk = []; for (i = 0; i < set.length; i++) rk.push(r.v[set[i]]);
        if (rowKey(rk) === kk) {
          out.push({ row: r, msg: 'UNIQUE constraint failed: ' + set.map(function (x) { return t.name + '.' + t.columns[x].name; }).join(', '), cols: set.map(function (x) { return t.columns[x].name.toLowerCase(); }), my: dupErr(t, set, key) });
          break;
        }
      }
    });
    return out;
  }
  function chkNo(t, ck) {      // số thứ tự ràng buộc CHECK (MySQL tự đặt tên bảng_chk_N)
    var n = 0, i, j;
    for (i = 0; i < t.columns.length; i++) for (j = 0; j < (t.columns[i].checks || []).length; j++) { n++; if (t.columns[i].checks[j] === ck) return n; }
    for (j = 0; j < (t.checks || []).length; j++) { n++; if (t.checks[j] === ck) return n; }
    return n || 1;
  }
  function checkConstraints(t, vals) {
    var env = { cols: t.columns.map(function (c) { return { t: t.name.toLowerCase(), n: c.name.toLowerCase(), orig: c.name, aff: affinity(c.type), collate: c.collate || 'BINARY' }; }), vals: vals, parent: null };
    for (var i = 0; i < t.columns.length; i++) {
      var c = t.columns[i];
      if (c.checks) for (var j = 0; j < c.checks.length; j++) {
        var r = ev(typeof c.checks[j] === 'string' ? parseExprText(c.checks[j]) : c.checks[j], { env: env, group: null, ali: null, scope: null });
        if (r !== null && !toBool(r)) fail('CHECK constraint failed: ' + t.name, myErr(3819, 'HY000', "Check constraint '" + t.name + '_chk_' + (chkNo(t, c.checks[j])) + "' is violated."));
      }
    }
    if (t.checks) for (var k = 0; k < t.checks.length; k++) {
      var r2 = ev(typeof t.checks[k] === 'string' ? parseExprText(t.checks[k]) : t.checks[k], { env: env, group: null, ali: null, scope: null });
      if (r2 !== null && !toBool(r2)) fail('CHECK constraint failed: ' + t.name, myErr(3819, 'HY000', "Check constraint '" + t.name + '_chk_' + chkNo(t, t.checks[k]) + "' is violated."));
    }
  }
  // Khoá ngoại và trigger: chỉ hoạt động khi chế độ MySQL bật (fkOn / db.triggers)
  var fkOn = false, hooks = {}, firing = [];
  function fkList() {
    var out = [];
    Object.keys(db.tables).forEach(function (k) { (db.tables[k].fks || []).forEach(function (f) { out.push({ child: db.tables[k], fk: f }); }); });
    return out;
  }
  function fkIdx(child, fk) {
    var parent = db.tables[fk.ref.toLowerCase()];
    if (!parent) fail('foreign key: no such table: ' + fk.ref);
    var refs = fk.refCols || parent.pk;
    var c = fk.cols.map(function (n) { return colIdx(child, n); }), p = refs.map(function (n) { return colIdx(parent, n); });
    if (!c.length || c.length !== p.length || c.indexOf(-1) >= 0 || p.indexOf(-1) >= 0) fail('foreign key mismatch: ' + child.name + ' -> ' + parent.name);
    return { parent: parent, c: c, p: p };
  }
  function keyAt(vals, idx) {
    var k = [];
    for (var i = 0; i < idx.length; i++) { var v = vals[idx[i]]; if (v === null) return null; k.push(typeof v === 'string' ? nocase(v) : v); }
    return rowKey(k);
  }
  function fkName(t, f) { var i = (t.fks || []).indexOf(f); return f.name || t.name + '_ibfk_' + (i + 1); }
  function fkText(child, f, parent) {
    var refs = f.refCols || parent.pk || [];
    return '`{db}`.`' + child.name + '`, CONSTRAINT `' + fkName(child, f) + '` FOREIGN KEY (' + f.cols.map(function (c) { return '`' + c + '`'; }).join(', ') + ') REFERENCES `' + parent.name + '` (' + refs.map(function (c) { return '`' + c + '`'; }).join(', ') + ')';
  }
  function fkCheckRows(t, rows) {
    if (!fkOn) return;
    (t.fks || []).forEach(function (f) {
      var x = fkIdx(t, f), have = {};
      x.parent.rows.forEach(function (r) { var k = keyAt(r.v, x.p); if (k !== null) have[k] = 1; });
      rows.forEach(function (row) {
        if (t.rows.indexOf(row) < 0) return;
        var k = keyAt(row.v, x.c);
        if (k !== null && !have[k]) fail('FOREIGN KEY constraint failed: ' + t.name + '(' + f.cols.join(',') + ') -> ' + x.parent.name, myErr(1452, '23000', 'Cannot add or update a child row: a foreign key constraint fails (' + fkText(t, f, x.parent) + ')'));
      });
    });
  }
  // changes: [{ old: [giá trị cũ], now: [giá trị mới] | null nếu bị xoá }] của bảng cha
  function fkPropagate(parent, changes, depth) {
    if (!fkOn || !changes.length) return;
    if (depth > 15) fail('foreign key: cascade quá sâu');
    fkList().forEach(function (e) {
      if (e.fk.ref.toLowerCase() !== parent.name.toLowerCase()) return;
      var child = e.child, x = fkIdx(child, e.fk), map = {}, have = {}, any = false;
      parent.rows.forEach(function (r) { var k = keyAt(r.v, x.p); if (k !== null) have[k] = 1; });
      changes.forEach(function (ch) {
        var k = keyAt(ch.old, x.p);
        if (k === null || have[k] || (ch.now && keyAt(ch.now, x.p) === k)) return;
        map[k] = ch; any = true;
      });
      if (!any) return;
      var down = [], kept = [];
      child.rows.forEach(function (row) {
        var k = keyAt(row.v, x.c), ch = k === null ? null : map[k];
        if (!ch) { kept.push(row); return; }
        var rule = ch.now ? e.fk.onUpdate : e.fk.onDelete;
        if (rule === 'CASCADE' && !ch.now) { down.push({ old: row.v, now: null }); return; }
        if (rule !== 'CASCADE' && rule !== 'SET NULL') fail('FOREIGN KEY constraint failed: ' + child.name + ' đang tham chiếu ' + parent.name, myErr(1451, '23000', 'Cannot delete or update a parent row: a foreign key constraint fails (' + fkText(child, e.fk, parent) + ')'));
        var old = row.v.slice();
        x.c.forEach(function (ci, i) {
          if (rule === 'SET NULL' && child.columns[ci].notNull) fail('NOT NULL constraint failed: ' + child.name + '.' + child.columns[ci].name);
          row.v[ci] = rule === 'SET NULL' ? null : ch.now[x.p[i]];
        });
        down.push({ old: old, now: row.v }); kept.push(row);
      });
      child.rows = kept;
      fkPropagate(child, down, depth + 1);
    });
  }
  function triggersFor(t, timing, event) {
    var all = db.triggers || {};
    return Object.keys(all).map(function (k) { return all[k]; }).filter(function (g) {
      return g.table.toLowerCase() === t.name.toLowerCase() && g.timing === timing && g.event === event;
    });
  }
  // Chạy trigger; BEFORE INSERT/UPDATE được phép sửa NEW (ghi ngược vào vals)
  function fire(list, t, oldVals, newVals, canSet) {
    if (!list.length || !hooks.trigger) return;
    function obj(v) { if (!v) return null; var o = {}; t.columns.forEach(function (c, i) { o[c.name.toLowerCase()] = unwrap(v[i]); }); return o; }
    var k = t.name.toLowerCase();
    if (firing.length > 15) fail('trigger lồng nhau quá sâu');
    firing.push(k);
    try {
      list.forEach(function (g) {
        var o = obj(oldVals), n = obj(newVals), before = obj(newVals);
        hooks.trigger(g, o, n);
        if (canSet) t.columns.forEach(function (c, i) { var l = c.name.toLowerCase(); if (n[l] !== before[l]) newVals[i] = applyAff(n[l], affinity(c.type)); });
      });
    } finally { firing.pop(); }
  }
  function guardMutation(name) {
    if (firing.indexOf(String(name).toLowerCase()) >= 0) fail('trigger không được sửa chính bảng đang kích hoạt nó: ' + name);
  }

  var omitCols = null;   // cột bị bỏ khỏi INSERT (để phân biệt lỗi 1364 và 1048)
  function putRow(t, vals, rid, act, exclude, upsertFn, removed) {
    var i;
    for (i = 0; i < t.columns.length; i++) {
      if (t.columns[i].notNull && vals[i] === null) {
        if (act === 'REPLACE' && t.columns[i].dflt !== null && t.columns[i].dflt !== undefined && defaultOf(t.columns[i]) !== null) {
          vals[i] = applyAff(defaultOf(t.columns[i]), affinity(t.columns[i].type));
        } else {
          if (act === 'IGNORE') return null;
          fail('NOT NULL constraint failed: ' + t.name + '.' + t.columns[i].name, omitCols && omitCols[i] ? myErr(1364, 'HY000', "Field '" + t.columns[i].name + "' doesn't have a default value") : myErr(1048, '23000', "Column '" + t.columns[i].name + "' cannot be null"));
        }
      }
    }
    if (t.part) { try { partitionIndex(t, vals); } catch (e) { if (act === 'IGNORE' && e.partition) return null; throw e; } }
    checkConstraints(t, vals);
    var confs = findConflicts(t, vals, rid, exclude);
    if (confs.length) {
      if (upsertFn) return upsertFn(confs[0], vals, rid);
      if (act === 'IGNORE') return null;
      if (act === 'REPLACE') {
        for (i = 0; i < confs.length; i++) {
          var p = findRowPos(t, confs[i].row);
          if (p >= 0) { var gone = t.rows.splice(p, 1)[0]; if (removed) removed.push({ old: gone.v, now: null }); }
        }
      } else {
        fail(confs[0].msg, confs[0].my);
      }
    }
    var row = { r: rid, v: vals };
    if (exclude) {
      var ep = findRowPos(t, exclude);
      if (ep >= 0) t.rows.splice(ep, 1);
    }
    insertSorted(t, row);
    return row;
  }

  function matchUpsert(upserts, conf) {
    for (var i = 0; i < upserts.length; i++) {
      var u = upserts[i];
      if (!u.target) return u;
      if (u.target.length === conf.cols.length && u.target.every(function (c, idx) { return c === conf.cols[idx]; })) return u;
    }
    return null;
  }

  // Kiểm tra giá trị theo kiểu cột như MySQL strict mode: 1366 / 1264 / 1406 / 1292
  var INT_RANGE = { TINYINT: [-128, 255], SMALLINT: [-32768, 65535], MEDIUMINT: [-8388608, 16777215], INT: [-2147483648, 4294967295], INTEGER: [-2147483648, 4294967295], BIGINT: [-9223372036854775808, 18446744073709551615] };
  var NUM_RE = /^\s*[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?\s*$/;
  function strictVal(c, v, row) {
    if (v === null || v === undefined) return;
    var em = /^(ENUM|SET)__([0-9a-f]*)$/i.exec(String(c.type || ''));
    if (em) {
      var vals = JSON.parse(decodeURIComponent(em[2].replace(/(..)/g, '%$1'))), sv = String(toText(nv(v))), ok;
      if (em[1].toUpperCase() === 'ENUM') ok = vals.some(function (x) { return x.toLowerCase() === sv.toLowerCase(); }) || (/^\d+$/.test(sv) && +sv >= 1 && +sv <= vals.length);
      else ok = sv === '' || sv.split(',').every(function (x) { return vals.some(function (y) { return y.toLowerCase() === x.toLowerCase(); }); });
      if (!ok) { var me = "Data truncated for column '" + c.name + "' at row " + row; fail(me, myErr(1265, '01000', me)); }
      return;
    }
    var m = /^(\w+)\s*(?:\(\s*(\d+)\s*(?:,\s*(\d+))?\s*\))?/.exec(String(c.type || '').toUpperCase());
    if (!m) return;
    var base = m[1], a = m[2] ? +m[2] : null, b = m[3] ? +m[3] : 0, at = " at row " + row, raw = nv(v), n, txt;
    function bad(errno, state, msg) { fail(msg, myErr(errno, state, msg)); }
    if (INT_RANGE[base] || base === 'DECIMAL' || base === 'NUMERIC' || base === 'DEC' || base === 'FLOAT' || base === 'DOUBLE') {
      if (typeof raw === 'string' && !NUM_RE.test(raw)) {
        var kind = INT_RANGE[base] ? 'integer' : base === 'FLOAT' || base === 'DOUBLE' ? 'double' : 'decimal';
        bad(1366, 'HY000', 'Incorrect ' + kind + " value: '" + raw + "' for column '" + c.name + "'" + at);
      }
      n = Number(raw);
      if (INT_RANGE[base]) { var r = INT_RANGE[base]; if (n < r[0] || n > r[1]) bad(1264, '22003', "Out of range value for column '" + c.name + "'" + at); }
      else if (base !== 'FLOAT' && base !== 'DOUBLE') {
        var p = a === null ? 10 : a, lim = Math.pow(10, p - b);
        if (Math.abs(Math.round(n * Math.pow(10, b)) / Math.pow(10, b)) >= lim) bad(1264, '22003', "Out of range value for column '" + c.name + "'" + at);
      }
    } else if ((base === 'VARCHAR' || base === 'CHAR') && a !== null) {
      txt = typeof raw === 'string' ? raw : toText(raw);
      if (Array.from(txt).length > a) bad(1406, '22001', "Data too long for column '" + c.name + "'" + at);
    } else if (base === 'DATE' || base === 'DATETIME' || base === 'TIMESTAMP') {
      if (typeof raw !== 'string') return;
      var dm = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*$/.exec(raw);
      var okd = dm && +dm[2] >= 1 && +dm[2] <= 12 && +dm[3] >= 1 && +dm[3] <= new Date(Date.UTC(+dm[1], +dm[2], 0)).getUTCDate() && (!dm[4] || (+dm[4] < 24 && +dm[5] < 60 && (!dm[6] || +dm[6] < 60)));
      if (!okd) bad(1292, '22007', 'Incorrect ' + (base === 'DATE' ? 'date' : 'datetime') + " value: '" + raw + "' for column '" + c.name + "'" + at);
    }
  }
  function execInsert(st) { divZero = false; var r = execInsert0(st); if (fullGroupBy && divZero) { divZero = false; fail('Division by 0', myErr(1365, '22012', 'Division by 0')); } return r; }
  function execInsert0(st) {
    var _sessIns = currentSession;
    if (innodb) { try { var _pg = innodb.getPage(String(st.table||'t').toLowerCase(), 'data'); innodb.markDirty(_pg, _sessIns && _sessIns.trxId, 'INSERT', { table: st.table }); } catch (_e) {} }

    guardMutation(st.table);
    var updatedRows = [];
    var t = table(st.table), ri = ridIdx(t), colNames = st.cols || t.columns.map(function (c) { return c.name; });
    var cIdx = colNames.map(function (n) { var idx = colIdx(t, n); if (idx < 0) fail('table ' + t.name + ' has no column named ' + n, myErr(1054, '42S22', "Unknown column '" + n + "' in 'field list'")); return idx; });
    var rawRows;
    if (st.defVals) rawRows = [{}];
    else if (st.rows) {
      rawRows = st.rows.map(function (exprs, rowNo) {
        if (exprs.length !== cIdx.length) fail(exprs.length + ' values for ' + cIdx.length + ' columns', myErr(1136, '21S01', "Column count doesn't match value count at row " + (rowNo + 1)));
        return exprs.map(function (e) { return ev(e, emptyEnv()); });
      });
    } else {
      var sr = runSelect(st.sel, null, null);
      if (sr.cols.length !== cIdx.length) fail('table ' + t.name + ' has ' + cIdx.length + ' columns but ' + sr.cols.length + ' values were supplied', myErr(1136, '21S01', "Column count doesn't match value count at row 1"));
      rawRows = sr.rows;
    }
    var retRows = [], inserted = 0, written_ = [], changes = [];
    var bi = triggersFor(t, 'BEFORE', 'INSERT'), ai = triggersFor(t, 'AFTER', 'INSERT');
    var autoCols = []; t.columns.forEach(function (c, ci) { if (c.auto) autoCols.push(ci); });
    var omit = {}; t.columns.forEach(function (c, ci) { if (cIdx.indexOf(ci) < 0) omit[ci] = true; });
    rawRows.forEach(function (valsIn, rowNo2) {
      var autoVal = null;
      var vals = t.columns.map(function (c) { return applyAff(defaultOf(c), affinity(c.type)); });
      if (!st.defVals) {
        for (var i = 0; i < cIdx.length; i++) { strictVal(t.columns[cIdx[i]], valsIn[i], rowNo2 + 1); vals[cIdx[i]] = applyAff(valsIn[i], affinity(t.columns[cIdx[i]].type)); }
      }
      omitCols = omit;
      fire(bi, t, null, vals, true);
      autoCols.forEach(function (ci) {
        var seq = t.autoSeq || (t.autoSeq = {}), nm = t.columns[ci].name, cur = vals[ci] === null ? 0 : Math.trunc(nv(toNum(vals[ci])));
        if (cur === 0) { vals[ci] = (seq[nm] || 0) + 1; seq[nm] = vals[ci]; autoVal = vals[ci]; }
        else if (cur > (seq[nm] || 0)) seq[nm] = cur;
      });
      var rid = ri >= 0 && vals[ri] !== null ? Math.trunc(nv(toNum(vals[ri]))) : nextRid(t);
      if (ri >= 0) vals[ri] = rid;
      var upsertFn = st.upserts && st.upserts.length ? function (conf, newVals) {
        var u = matchUpsert(st.upserts, conf);
        if (!u) fail(conf.msg, conf.my);
        if (u.act === 'NOTHING') return null;
        var targetRow = conf.row, tblLow = t.name.toLowerCase();
        var oldCols = t.columns.map(function (c) { return { t: tblLow, n: c.name.toLowerCase(), orig: c.name, aff: affinity(c.type), collate: c.collate || 'BINARY' }; });
        var exCols = t.columns.map(function (c) { return { t: 'excluded', n: c.name.toLowerCase(), orig: c.name, aff: affinity(c.type), collate: c.collate || 'BINARY', hu: true }; });
        var uenv = { cols: oldCols.concat(exCols), vals: targetRow.v.concat(newVals), parent: null };
        if (u.where && toBool(ev(u.where, { env: uenv, group: null, ali: null, scope: null })) !== true) return null;
        var upd = targetRow.v.slice(), newRid = targetRow.r;
        u.sets.forEach(function (s) {
          var si = colIdx(t, s.col); if (si < 0) fail('no such column: ' + s.col);
          var nv2 = applyAff(ev(s.e, { env: uenv, group: null, ali: null, scope: null }), affinity(t.columns[si].type));
          upd[si] = nv2;
          if (si === ri) newRid = nv2 === null ? targetRow.r : Math.trunc(nv(toNum(nv2)));
        });
        var oldV = targetRow.v;
        fire(triggersFor(t, 'BEFORE', 'UPDATE'), t, oldV, upd, true);
        var done = putRow(t, upd, newRid, 'ABORT', targetRow, null);
        if (done) { changes.push({ old: oldV, now: done.v }); fire(triggersFor(t, 'AFTER', 'UPDATE'), t, oldV, done.v, false); }
        updatedRows.push(done); return done;
      } : null;
      var upsertsBefore = updatedRows.length;
      var written = putRow(t, vals, rid, st.act, null, upsertFn, changes);
      if (written) {
        written_.push(written);
        if (updatedRows.length === upsertsBefore) fire(ai, t, null, written.v, false);
        inserted++; lastRowid = autoVal !== null ? autoVal : written.r;
        var k = t.name.toLowerCase();
        if (t.columns.some(function (c) { return c.ai; })) db.seq[k] = Math.max(db.seq[k] || 0, written.r);
        if (st.ret) retRows.push(evalReturning(t, written, st.ret));
      }
    });
    fkPropagate(t, changes, 0);
    fkCheckRows(t, written_);
    lastChanges = inserted; totalChanges += inserted;
    return st.ret ? { cols: retColNames(t, st.ret), rows: retRows } : null;
  }

  // Nối bảng như SELECT, mỗi dòng kết quả nhớ các dòng gốc tạo ra nó
  function multiRows(st) {
    var leaves = [];
    (function walk(f) {
      if (f.k === 'join') { walk(f.l); walk(f.r); }
      else { if (f.k === 'tbl' && !db.views[f.name.toLowerCase()]) f.track = true; leaves.push({ node: f, al: String(f.alias || f.name).toLowerCase() }); }
    })(st.from);
    var src = loadSource(st.from, null, null);
    var envs = src.rows.map(function (v) { return { cols: src.cols, vals: v, parent: null }; });
    if (st.where) envs = envs.filter(function (env) { return toBool(ev(st.where, { env: env, group: null, ali: null, scope: null })) === true; });
    return { leaves: leaves, cols: src.cols, envs: envs };
  }
  function rowCol(cols, leaf) { for (var k = 0; k < cols.length; k++) if (cols[k].leaf === leaf.node) return k; return -1; }
  function pickRows(m, leaf) {
    var k = rowCol(m.cols, leaf), picked = new Map();
    m.envs.forEach(function (env) { var row = env.vals[k]; if (row && !picked.has(row)) picked.set(row, env); });
    return picked;
  }
  function execMultiUpdate(st) {
    var m = multiRows(st), byLeaf = new Map(), total = 0;
    st.sets.forEach(function (s) {
      var col = s.col.toLowerCase(), want = s.tbl && s.tbl.toLowerCase(), shown = (s.tbl ? s.tbl + '.' : '') + s.col;
      var hit = m.leaves.filter(function (l) { return (!want || l.al === want) && m.cols.some(function (c) { return c.t === l.al && c.n === col; }); });
      if (!hit.length) fail('no such column: ' + shown, myErr(1054, '42S22', "Unknown column '" + shown + "' in 'field list'"));
      if (hit.length > 1) fail('ambiguous column: ' + shown, myErr(1052, '23000', "Column '" + shown + "' in field list is ambiguous"));
      if (!hit[0].node.track) fail('not updatable', myErr(1288, 'HY000', 'The target table ' + (hit[0].node.alias || hit[0].node.name) + ' of the UPDATE is not updatable'));
      if (!byLeaf.has(hit[0])) byLeaf.set(hit[0], []);
      byLeaf.get(hit[0]).push({ col: s.col, e: s.e });
    });
    byLeaf.forEach(function (sets, leaf) {
      execUpdate({ k: 'update', act: st.act, table: leaf.node.name, sets: sets, picked: pickRows(m, leaf) });
      total += lastChanges;
    });
    lastChanges = total;
    return null;
  }
  function execMultiDelete(st) {
    var m = multiRows(st), total = 0;
    var jobs = st.targets.map(function (name) {
      var low = name.toLowerCase(), leaf = m.leaves.filter(function (l) { return l.al === low; })[0];
      if (!leaf) fail('unknown table', myErr(1109, '42S02', "Unknown table '" + name + "' in MULTI DELETE"));
      if (!leaf.node.track) fail('not updatable', myErr(1288, 'HY000', 'The target table ' + name + ' of the DELETE is not updatable'));
      return { table: leaf.node.name, rows: pickRows(m, leaf) };
    });
    jobs.forEach(function (j) { execDelete({ k: 'delete', table: j.table, picked: j.rows }); total += lastChanges; });
    lastChanges = total;
    return null;
  }

  function execUpdate(st) { if (st.multi) return execMultiUpdate(st); divZero = false; var r = execUpdate0(st); if (fullGroupBy && divZero) { divZero = false; fail('Division by 0', myErr(1365, '22012', 'Division by 0')); } return r; }
  function execUpdate0(st) {
    var _sessUpd = currentSession;
    if (innodb) { try { var _pgU = innodb.getPage(String(st.table||'t').toLowerCase(), 'data'); innodb.markDirty(_pgU, _sessUpd && _sessUpd.trxId, 'UPDATE', { table: st.table }); } catch (_e) {} }

    guardMutation(st.table);
    var t = table(st.table), ri = ridIdx(t), al = (st.alias || t.name).toLowerCase();
    var tcols = t.columns.map(function (c) { return { t: al, n: c.name.toLowerCase(), orig: c.name, aff: affinity(c.type), collate: c.collate || 'BINARY', star: true }; });
    if (ri < 0) tcols.push({ t: al, n: 'rowid', orig: 'rowid', aff: 'I', collate: 'BINARY', star: false });
    omitCols = null;
    st.sets.forEach(function (s) { if (colIdx(t, s.col) < 0) fail('no such column: ' + s.col, myErr(1054, '42S22', "Unknown column '" + s.col + "' in 'field list'")); });
    var targets = [];
    t.rows.forEach(function (row) {
      if (st.picked) { if (st.picked.has(row)) targets.push({ row: row, env: st.picked.get(row) }); return; }
      var vals = ri < 0 ? row.v.concat([row.r]) : row.v.slice();
      var env = { cols: tcols, vals: vals, parent: null };
      if (!st.where || toBool(ev(st.where, { env: env, group: null, ali: null, scope: null })) === true) targets.push({ row: row, env: env });
    });
    var updated = 0, retRows = [], changes = [], done_ = [];
    var bu = triggersFor(t, 'BEFORE', 'UPDATE'), au = triggersFor(t, 'AFTER', 'UPDATE');
    targets.forEach(function (item) {
      var row = item.row, vals = row.v.slice(), newRid = row.r;
      st.sets.forEach(function (s) {
        var si = colIdx(t, s.col); if (si < 0) fail('no such column: ' + s.col);
        var v = ev(s.e, { env: item.env, group: null, ali: null, scope: null });
        strictVal(t.columns[si], v, updated + 1);
        v = applyAff(v, affinity(t.columns[si].type));
        vals[si] = v;
        if (si === ri) newRid = v === null ? nextRid(t) : Math.trunc(nv(toNum(v)));
      });
      if (ri >= 0) vals[ri] = newRid;
      fire(bu, t, row.v, vals, true);
      if (ri >= 0) newRid = vals[ri] === null ? row.r : Math.trunc(nv(toNum(vals[ri])));
      var w = putRow(t, vals, newRid, st.act, row, null, changes);
      if (w) { changes.push({ old: row.v, now: w.v }); done_.push(w); fire(au, t, row.v, w.v, false); }
      if (w) { updated++; if (st.ret) retRows.push(evalReturning(t, w, st.ret)); }
    });
    fkPropagate(t, changes, 0);
    fkCheckRows(t, done_);
    lastChanges = updated; totalChanges += updated;
    return st.ret ? { cols: retColNames(t, st.ret), rows: retRows } : null;
  }

  function execDelete(st) {
    if (st.multi) return execMultiDelete(st);
    guardMutation(st.table);
    var t = table(st.table), ri = ridIdx(t), al = (st.alias || t.name).toLowerCase();
    var _sessDel = currentSession;
    if (innodb) { try { var _pgD = innodb.getPage(String(st.table||t.name).toLowerCase(), 'data'); innodb.markDirty(_pgD, _sessDel && _sessDel.trxId, 'DELETE', { table: st.table }); } catch (_e) {} }

    var tcols = t.columns.map(function (c) { return { t: al, n: c.name.toLowerCase(), orig: c.name, aff: affinity(c.type), collate: c.collate || 'BINARY', star: true }; });
    if (ri < 0) tcols.push({ t: al, n: 'rowid', orig: 'rowid', aff: 'I', collate: 'BINARY', star: false });
    var kept = [], deleted = 0, retRows = [], gone = [];
    var bd = triggersFor(t, 'BEFORE', 'DELETE'), ad = triggersFor(t, 'AFTER', 'DELETE');
    t.rows.forEach(function (row) {
      var vals = ri < 0 ? row.v.concat([row.r]) : row.v.slice();
      var env = { cols: tcols, vals: vals, parent: null };
      if (st.picked ? st.picked.has(row) : (!st.where || toBool(ev(st.where, { env: env, group: null, ali: null, scope: null })) === true)) {
        deleted++; if (st.ret) retRows.push(evalReturning(t, row, st.ret));
        fire(bd, t, row.v, null, false); gone.push({ old: row.v, now: null });
      } else kept.push(row);
    });
    if (_sessDel && _sessDel.trxId && gone.length) {
      for (var gi = 0; gi < gone.length; gi++) undoPush(_sessDel, 'delete', t.name.toLowerCase(), gone[gi].id, gone[gi]);
    }
    t.rows = kept;
    gone.forEach(function (g) { fire(ad, t, g.old, null, false); });
    fkPropagate(t, gone, 0);
    lastChanges = deleted; totalChanges += deleted;
    return st.ret ? { cols: retColNames(t, st.ret), rows: retRows } : null;
  }

  function retColNames(t, ret) {
    var out = [];
    ret.forEach(function (c) {
      if (c.star) t.columns.forEach(function (tc) { out.push(tc.name); });
      else out.push(c.alias || (c.e.k === 'col' ? c.e.orig : c.text));
    });
    return out;
  }
  function evalReturning(t, row, ret) {
    var al = t.name.toLowerCase();
    var tcols = t.columns.map(function (c) { return { t: al, n: c.name.toLowerCase(), orig: c.name, aff: affinity(c.type), collate: c.collate || 'BINARY', star: true }; });
    var env = { cols: tcols, vals: row.v, parent: null }, out = [];
    ret.forEach(function (c) {
      if (c.star) row.v.forEach(function (v) { out.push(v); });
      else out.push(ev(c.e, { env: env, group: null, ali: null, scope: null }));
    });
    return out;
  }

  function execStmt(st) {
    if (st.k !== 'select') dataVersion++;     // dữ liệu có thể đổi (kể cả lệnh trong hàm/thủ tục) → chỉ mục cũ hết dùng
    switch (st.k) {
      case 'select': case 'core': case 'comp': case 'values':
        return runSelect(st, null, null);
      case 'explain':
        return explain(st.stmt);
      case 'createTable':
        var tk = st.name.toLowerCase();
        if (db.tables[tk] || db.views[tk]) { if (st.ifNot) return null; fail('table ' + st.name + ' already exists'); }
        if (!st.cols.length) fail('table must have at least one column');
        var seenC = {};
        st.cols.forEach(function (c) { var l = c.name.toLowerCase(); if (seenC[l]) fail('duplicate column name: ' + c.name); seenC[l] = 1; });
        db.tables[tk] = { name: st.name, columns: st.cols, pk: st.pk, uniques: st.uniques, checks: st.checks, rows: [] };
        if (st.fks.length) db.tables[tk].fks = st.fks;
        if (fkOn) st.fks.forEach(function (f) { fkIdx(db.tables[tk], f); });
        if (st.part) { try { partSet(db.tables[tk], st.part); } catch (e) { delete db.tables[tk]; throw e; } }
        return null;
      case 'alterPart': return execAlterPart(st);
      case 'alterAddFk':
        var ft = table(st.table);
        ft.fks = (ft.fks || []).concat([st.fk]);
        if (fkOn) { fkIdx(ft, st.fk); fkCheckRows(ft, ft.rows.slice()); }
        return null;
      case 'alterDropFk':
        var dt_ = table(st.table), left = (dt_.fks || []).filter(function (f) { return String(f.name).toLowerCase() !== st.name.toLowerCase(); });
        if (left.length === (dt_.fks || []).length) fail('no such foreign key: ' + st.name);
        dt_.fks = left; return null;
      case 'createTableAs':
        var tk2 = st.name.toLowerCase();
        if (db.tables[tk2]) { if (st.ifNot) return null; fail('table ' + st.name + ' already exists'); }
        var resAs = runSelect(st.sel, null, null);
        db.tables[tk2] = {
          name: st.name,
          columns: resAs.cols.map(function (c) { return { name: c, type: '', notNull: false, primary: false, unique: false, ai: false, dflt: null, collate: 'BINARY', checks: [] }; }),
          pk: [], uniques: [], checks: [],
          rows: resAs.rows.map(function (r, i) { return { r: i + 1, v: r }; })
        };
        return null;
      case 'createIndex':
        var ik = st.name.toLowerCase(), it = table(st.table);
        if (db.indexes[ik]) { if (st.ifNot) return null; fail('index ' + st.name + ' already exists'); }
        var idxs = st.cols.map(function (c) { var ci = colIdx(it, c); if (ci < 0) fail('no such column: ' + c); return ci; });
        if (st.unique) {
          var seenI = {};
          it.rows.forEach(function (r) {
            var ks = []; for (var j = 0; j < idxs.length; j++) { if (r.v[idxs[j]] === null) return; ks.push(r.v[idxs[j]]); }
            var kk = rowKey(ks); if (seenI[kk]) fail('UNIQUE constraint failed: ' + st.name); seenI[kk] = 1;
          });
        }
        db.indexes[ik] = { name: st.name, table: it.name, columns: st.cols, unique: st.unique };
        return null;
      case 'createView':
        var vk = st.name.toLowerCase();
        if (db.views[vk] || db.tables[vk]) { if (st.ifNot) return null; fail('view ' + st.name + ' already exists'); }
        try { runSelect(st.sel, null, null); }       // MySQL kiểm tra bảng/cột của view ngay lúc tạo (1146, 1054...)
        catch (ve) { if (/^(no such (table|column|view|function)|ambiguous column|Unknown column|Not unique table|every derived table|Sai số tham số|wrong number of arguments)/i.test(String(ve && ve.message))) throw ve; }
        db.views[vk] = { name: st.name, cols: st.cols, sql: st.selText };
        return null;
      case 'drop':
        var dk = st.name.toLowerCase();
        if (st.kind === 'table') {
          var names = [st.name].concat(st.also || []), gone = {};
          names.forEach(function (n) { gone[n.toLowerCase()] = 1; });
          // kiểm tra tất cả trước (bảng bị bảng NGOÀI danh sách tham chiếu thì không xoá được), rồi mới xoá
          var todo = [];
          for (var di = 0; di < names.length; di++) {
            var nk2 = names[di].toLowerCase();
            if (!db.tables[nk2]) {
              if (st.ifExists) continue;
              var miss = names.filter(function (n) { return !db.tables[n.toLowerCase()]; });
              if (miss.length > 1) fail('no such table: ' + names[di], myErr(1051, '42S02', "Unknown table '" + miss.map(function (n) { return '{db}.' + n; }).join(',') + "'"));
              fail('no such table: ' + names[di]);
            }
            if (fkOn && fkList().some(function (e) { return e.fk.ref.toLowerCase() === nk2 && e.child !== db.tables[nk2] && !gone[e.child.name.toLowerCase()]; })) { var ref = fkList().filter(function (e) { return e.fk.ref.toLowerCase() === nk2 && e.child !== db.tables[nk2] && !gone[e.child.name.toLowerCase()]; })[0]; fail('FOREIGN KEY constraint failed: bảng ' + names[di] + ' đang được bảng khác tham chiếu', myErr(3730, 'HY000', "Cannot drop table '" + names[di] + "' referenced by a foreign key constraint '" + fkName(ref.child, ref.fk) + "' on table '" + ref.child.name + "'.")); }
            todo.push(nk2);
          }
          todo.forEach(function (nk2) {
            delete db.tables[nk2];
            Object.keys(db.triggers || {}).forEach(function (x) { if (db.triggers[x].table.toLowerCase() === nk2) delete db.triggers[x]; });
            Object.keys(db.indexes).forEach(function (x) { if (db.indexes[x].table.toLowerCase() === nk2) delete db.indexes[x]; });
          });
        } else if (st.kind === 'index') {
          if (!db.indexes[dk]) { if (st.ifExists) return null; fail('no such index: ' + st.name); }
          delete db.indexes[dk];
        } else if (st.kind === 'procedure') {
          db.procedures = db.procedures || {};
          if (!db.procedures[dk]) { if (st.ifExists) return null; fail('PROCEDURE ' + st.name + ' does not exist', myErr(1305, '42000', 'PROCEDURE ' + st.name + ' does not exist')); }
          delete db.procedures[dk];
        } else {
          if (!db.views[dk]) { if (st.ifExists) return null; fail('no such view: ' + st.name); }
          delete db.views[dk];
        }
        return null;
      case 'alterRename':
        var atk = st.table.toLowerCase(), at = table(st.table), nk = st.to.toLowerCase();
        if (db.tables[nk]) fail('there is already another table or index with this name: ' + st.to);
        fkList().forEach(function (e) { if (e.fk.ref.toLowerCase() === atk) e.fk.ref = st.to; });
        Object.keys(db.triggers || {}).forEach(function (x) { if (db.triggers[x].table.toLowerCase() === atk) db.triggers[x].table = st.to; });
        delete db.tables[atk]; at.name = st.to; db.tables[nk] = at;
        Object.keys(db.indexes).forEach(function (x) { if (db.indexes[x].table.toLowerCase() === atk) db.indexes[x].table = st.to; });
        return null;
      case 'alterRenameCol':
        var at2 = table(st.table), ci2 = colIdx(at2, st.old);
        if (ci2 < 0) fail('no such column: ' + st.old);
        var was = st.old.toLowerCase(), ren = function (n) { return String(n).toLowerCase() === was ? st.to : n; };
        at2.pk = at2.pk.map(ren); at2.uniques = at2.uniques.map(function (u) { return u.map(ren); });
        (at2.fks || []).forEach(function (f) { f.cols = f.cols.map(ren); });
        fkList().forEach(function (e) { if (e.fk.ref.toLowerCase() === at2.name.toLowerCase() && e.fk.refCols) e.fk.refCols = e.fk.refCols.map(ren); });
        if (at2.part) renamePartColumn(at2.part, st.old, st.to);
        at2.columns[ci2].name = st.to;
        return null;
      case 'alterAddCol':
        var at3 = table(st.table);
        if (colIdx(at3, st.col.name) >= 0) fail('duplicate column name: ' + st.col.name);
        var dv = applyAff(defaultOf(st.col), affinity(st.col.type));
        if (st.col.notNull && dv === null) fail('Cannot add a NOT NULL column with default value NULL');
        at3.columns.push(st.col);
        at3.rows.forEach(function (r) { r.v.push(dv); });
        return null;
      case 'alterModify':
        var am = table(st.table), ami = colIdx(am, st.old);
        if (ami < 0) fail('no such column: ' + st.old);
        var oldc = am.columns[ami], newc = st.col, aff2 = affinity(newc.type);
        if (newc.notNull && am.rows.some(function (r) { return r.v[ami] === null; })) fail('Cannot add a NOT NULL column with default value NULL');
        am.rows.forEach(function (r, rn) {
          try { strictVal({ name: oldc.name, type: newc.type }, r.v[ami], rn + 1); }
          catch (se) { if (se.my && se.my.errno === 1406) { var m1 = "Data truncated for column '" + oldc.name + "' at row " + (rn + 1); fail(m1, myErr(1265, '01000', m1)); } throw se; }
        });
        am.rows.forEach(function (r) { r.v[ami] = applyAff(r.v[ami], aff2); });
        oldc.type = newc.type; oldc.notNull = newc.notNull || oldc.primary; oldc.dflt = newc.dflt; oldc.collate = newc.collate; oldc.checks = newc.checks;
        if (newc.auto) oldc.ai = true; else if (!oldc.primary) oldc.ai = false;
        if (newc.name !== oldc.name) execStmt({ k: 'alterRenameCol', table: st.table, old: oldc.name, to: newc.name });
        return null;
      case 'alterDropCol':
        var at4 = table(st.table), ci4 = colIdx(at4, st.col);
        if (ci4 < 0) fail('no such column: ' + st.col);
        if (at4.part && partColumns(at4, at4.part).indexOf(st.col.toLowerCase()) >= 0) fail('Field in list of fields for partition function not found in table');
        if (at4.columns.length <= 1) fail('cannot drop column "' + st.col + '": table must have at least one column');
        at4.columns.splice(ci4, 1);
        at4.rows.forEach(function (r) { r.v.splice(ci4, 1); });
        return null;
      case 'insert': return execInsert(st);
      case 'update': return execUpdate(st);
      case 'delete': return execDelete(st);
      case 'begin':
        if (tx) fail('cannot start a transaction within a transaction');
        tx = clone(db); autoTx = false; savepoints = [];
        var sess = ensureSession();
        sess.status = 'active';
        db.trxCounter = (db.trxCounter || 1) + 1;
        sess.trxId = db.trxCounter;
        openReadView(sess);
        db.activeTrx = db.activeTrx || {};
        db.activeTrx[sess.trxId] = 1;
        return null;
      case 'commit':
        if (!tx) fail('cannot commit - no transaction is active');
        tx = null; autoTx = false; savepoints = [];
        releaseSessionLocks(currentSession);
        undoCommit(currentSession);
        if (currentSession) { currentSession.status = 'idle'; currentSession.trxId = 0; currentSession.readView = null; }
        return null;
      case 'rollback':
        if (!tx) fail('cannot rollback - no transaction is active');
        db = tx; tx = null; autoTx = false; savepoints = [];
        releaseSessionLocks(currentSession);
        undoRollback(currentSession);
        if (currentSession) { currentSession.status = 'idle'; currentSession.trxId = 0; currentSession.readView = null; }
        return null;
      case 'createProc': {
        var pk = String(st.name).toLowerCase();
        db.procedures = db.procedures || {};
        if (db.procedures[pk] && !st.ifNot) fail('PROCEDURE ' + st.name + ' already exists', myErr(1304, '42000', 'PROCEDURE ' + st.name + ' already exists'));
        if (!db.procedures[pk]) db.procedures[pk] = { name: st.name, params: st.params || [], body: st.body || '', returns: st.returns };
        persist(); return null;
      }
      case 'callProc': {
        db.procedures = db.procedures || {};
        var ck = String(st.name).toLowerCase();
        var proc = db.procedures[ck];
        if (!proc) fail('PROCEDURE ' + st.name + ' does not exist', myErr(1305, '42000', 'PROCEDURE ' + st.name + ' does not exist'));
        return runProcedure(proc, st.args || []);
      }
      case 'setIsolation':
        isolationLevel = node.level || isolationLevel; return null;
      case 'setVar':
        // session vars: sql_mode, names, etc. — apply known ones
        if (String(node.name).toLowerCase() === 'sql_mode') {
          var v = node.value;
          // best-effort: if literal contains ONLY_FULL_GROUP_BY toggle
          try {
            var sv = (v && v.k === 'lit') ? String(v.v) : '';
            fullGroupBy = /ONLY_FULL_GROUP_BY/i.test(sv);
          } catch (e) {}
        }
        return null;
      case 'noop':
        return null;
      case 'savepoint':
        if (!tx) { tx = clone(db); autoTx = true; }
        savepoints.push({ name: st.name.toLowerCase(), db: clone(db) }); return null;
      case 'rollbackTo':
        var si = -1, sn = st.name.toLowerCase();
        for (var z = savepoints.length - 1; z >= 0; z--) if (savepoints[z].name === sn) { si = z; break; }
        if (si < 0) fail('no such savepoint: ' + st.name);
        db = clone(savepoints[si].db); savepoints = savepoints.slice(0, si + 1); return null;
      case 'release':
        var ri2 = -1, sn2 = st.name.toLowerCase();
        for (var z2 = savepoints.length - 1; z2 >= 0; z2--) if (savepoints[z2].name === sn2) { ri2 = z2; break; }
        if (ri2 < 0) fail('no such savepoint: ' + st.name);
        savepoints = savepoints.slice(0, ri2);
        if (!savepoints.length && autoTx) { tx = null; autoTx = false; }
        return null;
      case 'pragma':
        if (st.name === 'table_info' && st.arg) {
          var pt = table(st.arg);
          return {
            cols: ['cid', 'name', 'type', 'notnull', 'dflt_value', 'pk'],
            rows: pt.columns.map(function (c, i) { return [i, c.name, c.type, c.notNull ? 1 : 0, c.dflt, c.primary ? 1 : 0]; })
          };
        }
        return null;
    }
    fail('unsupported statement');
  }

  // ───── Persistence & API ─────
  function migrateDb(raw) {
    var d = raw && typeof raw === 'object' ? raw : emptyDb();
    d.tables = d.tables || {}; d.indexes = d.indexes || {}; d.views = d.views || {}; d.seq = d.seq || {};
    // Trạng thái giao dịch/thủ tục: database khôi phục từ CSV (sqlDb.fromFiles) không mang theo → đặt mặc định như emptyDb()
    d.procedures = d.procedures || {}; d.trxCounter = d.trxCounter || 1; d.rowVersions = d.rowVersions || {}; d.undoLog = d.undoLog || []; d.activeTrx = d.activeTrx || {};
    Object.keys(d.tables).forEach(function (k) {
      var t = d.tables[k];
      t.name = t.name || k; t.pk = t.pk || []; t.uniques = t.uniques || []; t.checks = t.checks || [];
      t.columns = (t.columns || []).map(function (c) {
        if (c.primary && t.pk.indexOf(c.name) < 0) t.pk.push(c.name);
        var col = { name: c.name, type: c.type || '', notNull: !!c.notNull, primary: !!c.primary, unique: !!c.unique, ai: !!c.ai, dflt: c.dflt !== undefined ? c.dflt : (c.defaultValue !== undefined ? c.defaultValue : null), collate: c.collate || 'BINARY', checks: c.checks || [] };
        if (c.auto) col.auto = true;
        return col;
      });
      if (t.rows && t.rows.length && !Array.isArray(t.rows[0].v)) {
        t.rows = t.rows.map(function (r, idx) { return { r: idx + 1, v: t.columns.map(function (c) { return r[c.name] !== undefined ? r[c.name] : null; }) }; });
      }
    });
    return d;
  }
  // Database KHÔNG còn lưu ở trình duyệt (localStorage): chỉ giữ trong bộ nhớ lúc chạy; nơi lưu duy nhất là GitHub codes/sql-db (CSV).
  // Dọn tàn dư của bản cũ (khoá "mnha-sql-db-v2:*" trong localStorage).
  function purgeLegacy() {
    try {
      var ls = root.localStorage; if (!ls) return;
      var del = [];
      for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (k && k.indexOf(STORAGE) === 0) del.push(k); }
      del.forEach(function (k) { ls.removeItem(k); });
    } catch (_) { }
  }
  purgeLegacy();
  function load() { return emptyDb(); }
  db = load();
  function persist() { /* không ghi ra localStorage — xem SqlDb (public/js/sqlDb.js) lưu CSV lên GitHub */ }

  // Câu lệnh lồng (trigger/function) bị lỗi: khôi phục NGAY TRÊN đối tượng cũ, để câu lệnh bên ngoài (và HANDLER) không giữ tham chiếu chết
  var level = 0;
  function restore(snap) {
    if (!level) { db = snap; return; }
    Object.keys(db.tables).forEach(function (k) { if (!snap.tables[k]) delete db.tables[k]; });
    Object.keys(snap.tables).forEach(function (k) {
      var cur = db.tables[k];
      if (!cur) db.tables[k] = snap.tables[k];
      else if (JSON.stringify(cur) !== JSON.stringify(snap.tables[k])) Object.assign(cur, snap.tables[k]);
    });
    Object.keys(snap).forEach(function (k) { if (k !== 'tables') db[k] = snap[k]; });
  }

  function insertUndo(st) {
    var k = String(st.table).toLowerCase(), t = db.tables[k];
    if (!t || st.act === 'REPLACE' || (st.upserts && st.upserts.length) || Object.keys(db.triggers || {}).length) return null;
    var rows = t.rows.slice(), auto = t.autoSeq && clone(t.autoSeq), had = k in db.seq, seq = db.seq[k];
    return function () {
      t.rows = rows;
      if (auto) t.autoSeq = auto; else delete t.autoSeq;
      if (had) db.seq[k] = seq; else delete db.seq[k];
    };
  }

  function execute(src) {
    if (firing.length && /^\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(src)) fail('trigger không được dùng lệnh giao dịch');
    var p = makeParser(String(src)), results = [], st;
    while ((st = p.next())) {
      var isMut = st.k === 'insert' || st.k === 'update' || st.k === 'delete' || st.k === 'createTable' || st.k === 'createTableAs' || st.k === 'createIndex' || st.k === 'createView' || st.k === 'drop' || st.k === 'alterRename' || st.k === 'alterRenameCol' || st.k === 'alterAddCol' || st.k === 'alterDropCol' || st.k === 'alterAddFk' || st.k === 'alterDropFk' || st.k === 'alterPart' || st.k === 'alterModify';
      // INSERT thường chỉ thêm dòng vào 1 bảng → chỉ cần giữ lại bảng đó (chép cả database mỗi câu lệnh làm file lớn chạy rất chậm)
      var undo = st.k === 'insert' ? insertUndo(st) : null;
      var snap = isMut && !undo ? clone(db) : null;
      var res;
      var outer = level;
      try {
        level = outer + 1;
        dataVersion++;
        var wasReadOnly = readOnly;
        readOnly = st.k === 'select' || st.k === 'core' || st.k === 'comp';
        try { res = execStmt(st); } finally { readOnly = wasReadOnly; }
      } catch (e) {
        level = outer;
        if (snap) restore(snap);
        if (undo) undo();
        throw e;
      }
      level = outer;
      if (res) {
        results.push({
          columns: res.cols,
          values: res.rows.map(function (r) { return r.map(unwrap); })
        });
      }
    }
    persist();
    return results;
  }

  function format(rs) {
    if (!rs.length) return 'SQL thực thi xong.\n';
    return rs.map(function (r) {
      var a = [r.columns.join(' | ')];
      r.values.forEach(function (v) {
        a.push(v.map(function (x) { return x == null ? 'NULL' : String(x); }).join(' | '));
      });
      return a.join('\n');
    }).join('\n\n') + '\n';
  }


  // ─── Stored procedure PL subset: DECLARE, CURSOR, HANDLER, IF, WHILE ───
  function runProcedure(proc, args) {
    var vars = Object.create(null);
    var handlers = []; // { cond: 'SQLEXCEPTION'|'NOT FOUND'|sqlstate, type: 'CONTINUE'|'EXIT', body: fn }
    var cursors = Object.create(null);
    var params = proc.params || [];
    for (var i = 0; i < params.length; i++) {
      vars[params[i].name.toLowerCase()] = args[i] != null ? args[i] : null;
    }
    function applyHandlers(err) {
      for (var h = 0; h < handlers.length; h++) {
        var H = handlers[h];
        var match = false;
        if (H.cond === 'SQLEXCEPTION') match = true;
        else if (H.cond === 'NOT FOUND' && err && /no such|not found|NOT FOUND/i.test(String(err.message || err))) match = true;
        else if (H.cond && err && String(err.message || '').indexOf(H.cond) >= 0) match = true;
        if (match) {
          if (H.body) H.body();
          if (H.type === 'EXIT') return 'EXIT';
          return 'CONTINUE';
        }
      }
      return null;
    }
    function execPl(sql) {
      sql = String(sql || '').trim();
      if (!sql) return null;
      // variable assignment: SET @a = 1 / SET a = 1
      var mSet = /^SET\s+(?:@)?(\w+)\s*=\s*(.+)$/i.exec(sql);
      if (mSet) {
        try {
          var val = exec('SELECT (' + mSet[2] + ') AS v');
          vars[mSet[1].toLowerCase()] = val && val.rows && val.rows[0] ? val.rows[0][0] : null;
        } catch (e1) {
          vars[mSet[1].toLowerCase()] = null;
        }
        return null;
      }
      // DECLARE var type [DEFAULT x]
      var mDec = /^DECLARE\s+(\w+)\s+(\w+(?:\s*\([^)]*\))?)\s*(?:DEFAULT\s+(.+))?$/i.exec(sql);
      if (mDec) {
        vars[mDec[1].toLowerCase()] = mDec[3] != null ? mDec[3].replace(/^'|'$/g, '') : null;
        return null;
      }
      // DECLARE name CURSOR FOR select...
      var mCur = /^DECLARE\s+(\w+)\s+CURSOR\s+FOR\s+(.+)$/i.exec(sql);
      if (mCur) {
        cursors[mCur[1].toLowerCase()] = { sql: mCur[2], rows: null, pos: 0 };
        return null;
      }
      // DECLARE CONTINUE|EXIT HANDLER FOR SQLEXCEPTION|NOT FOUND|SQLSTATE '...'
      var mHan = /^DECLARE\s+(CONTINUE|EXIT)\s+HANDLER\s+FOR\s+(SQLEXCEPTION|NOT\s+FOUND|SQLSTATE\s+'([^']+)')\s*(.*)$/i.exec(sql);
      if (mHan) {
        var cond = mHan[2].toUpperCase().replace(/\s+/g, ' ');
        if (cond.indexOf('SQLSTATE') === 0) cond = mHan[3] || cond;
        if (cond === 'NOT FOUND') cond = 'NOT FOUND';
        handlers.push({ type: mHan[1].toUpperCase(), cond: cond, body: mHan[4] ? function () { execPl(mHan[4]); } : null });
        return null;
      }
      // OPEN cursor
      var mOpen = /^OPEN\s+(\w+)$/i.exec(sql);
      if (mOpen) {
        var c = cursors[mOpen[1].toLowerCase()];
        if (!c) fail('Cursor not declared: ' + mOpen[1]);
        var rs = exec(c.sql);
        c.rows = (rs && rs.rows) ? rs.rows.slice() : [];
        c.pos = 0;
        return null;
      }
      // FETCH cursor INTO var
      var mFetch = /^FETCH\s+(\w+)\s+INTO\s+(.+)$/i.exec(sql);
      if (mFetch) {
        var c2 = cursors[mFetch[1].toLowerCase()];
        if (!c2 || !c2.rows) fail('Cursor not open: ' + mFetch[1]);
        if (c2.pos >= c2.rows.length) {
          var nf = new Error('No more rows'); nf.code = 'NOT FOUND';
          var hr = applyHandlers(nf);
          if (hr === 'EXIT') return 'EXIT';
          if (hr === 'CONTINUE') return null;
          fail('No data - zero rows fetched', myErr(1329, '02000', 'No data - zero rows fetched, selected, or processed'));
        }
        var row = c2.rows[c2.pos++];
        var names = mFetch[2].split(',').map(function (x) { return x.trim().replace(/^@/, '').toLowerCase(); });
        for (var ni = 0; ni < names.length; ni++) vars[names[ni]] = row[ni];
        return null;
      }
      // CLOSE cursor
      var mClose = /^CLOSE\s+(\w+)$/i.exec(sql);
      if (mClose) {
        var c3 = cursors[mClose[1].toLowerCase()];
        if (c3) { c3.rows = null; c3.pos = 0; }
        return null;
      }
      // IF ... THEN ... END IF (single-line simplified)
      var mIf = /^IF\s+(.+?)\s+THEN\s+(.+?)\s+END\s+IF$/i.exec(sql);
      if (mIf) {
        var condSql = 'SELECT CASE WHEN (' + mIf[1] + ') THEN 1 ELSE 0 END AS c';
        try {
          var cr = exec(condSql);
          if (cr && cr.rows && cr.rows[0] && (cr.rows[0][0] === 1 || cr.rows[0][0] === '1')) {
            return execPl(mIf[2]);
          }
        } catch (eIf) { /* ignore */ }
        return null;
      }
      // WHILE ... DO ... END WHILE
      var mWhile = /^WHILE\s+(.+?)\s+DO\s+([\s\S]+?)\s+END\s+WHILE$/i.exec(sql);
      if (mWhile) {
        var guard = 10000;
        while (guard-- > 0) {
          var wr = exec('SELECT CASE WHEN (' + mWhile[1] + ') THEN 1 ELSE 0 END AS c');
          if (!(wr && wr.rows && wr.rows[0] && (wr.rows[0][0] === 1 || wr.rows[0][0] === '1'))) break;
          var sub = mWhile[2].split(';').map(function (x) { return x.trim(); }).filter(Boolean);
          for (var si = 0; si < sub.length; si++) {
            var sr = execPl(sub[si]);
            if (sr === 'EXIT') return 'EXIT';
          }
        }
        return null;
      }
      // LEAVE / ITERATE
      if (/^LEAVE\b/i.test(sql)) return 'EXIT';
      if (/^ITERATE\b/i.test(sql)) return 'CONTINUE';
      // substitute variables into SQL: :name or @name
      var q = sql.replace(/@(\w+)/g, function (_, n) {
        var v = vars[n.toLowerCase()];
        if (v == null) return 'NULL';
        if (typeof v === 'number') return String(v);
        return "'" + String(v).replace(/'/g, "''") + "'";
      });
      try {
        return exec(q);
      } catch (err) {
        var hres = applyHandlers(err);
        if (hres === 'EXIT') return 'EXIT';
        if (hres === 'CONTINUE') return null;
        throw err;
      }
    }
    var body = String(proc.body || '').replace(/^\s*BEGIN\s*/i, '').replace(/\s*END\s*$/i, '');
    // split keeping awareness of simple blocks is hard; split on ';' for subset
    var parts = body.split(';').map(function (x) { return x.trim(); }).filter(Boolean);
    var last = null;
    for (var pi = 0; pi < parts.length; pi++) {
      var r = execPl(parts[pi]);
      if (r === 'EXIT') break;
      if (r && r !== 'CONTINUE') last = r;
    }
    return last;
  }

  root.SqlJs = {
    execute: execute,
    hooks: hooks,
    setForeignKeys: function (on) { fkOn = !!on; },
    setFullGroupBy: function (on) { fullGroupBy = !!on; },
    // trigger, procedure, function, event, user lưu cùng database (kind: 'triggers' | 'procs' | 'funcs' | 'events' | 'users')
    routines: function (kind) { return db[kind] || (db[kind] = {}); },
    // state cũ: đã có bảng nhưng chưa ghi danh sách database ('dbs') — USE tên lạ không báo 1049 để khỏi hỏng database đã lưu từ trước
    legacyDbs: function () { return !db.dbs && Object.keys(db.tables).length > 0; },
    tableDefs: function () { return db.tables; },
    hasTable: function (n) { return !!db.tables[String(n).toLowerCase()]; },
    columns: function (n) { return table(n).columns.map(function (c) { return c.name; }); },
    format: format,
    regex: mysqlRegex,
    useDatabase: function (k) { storageKey = STORAGE + ':' + String(k || 'default'); db = load(); tx = null; autoTx = false; savepoints = []; lastRowid = 0; lastChanges = 0; totalChanges = 0; },
    openSession: function () { currentSession = null; return ensureSession(); },
    getIsolationLevel: function () { return isolationLevel; },
    getLockTable: function () { return Object.keys(lockTable); },
    getUndoLogSize: function () { return (db.undoLog || []).length; },
    innodbStats: function () { return innodb ? innodb.stats() : null; },
    innodbCheckpoint: function () { return innodb ? innodb.checkpoint() : null; },
    innodbRecovery: function () { return innodb ? innodb.recovery() : null; },
    openConnection: function () { return innodb ? innodb.openConnection() : ensureSession(); },
    closeConnection: function (id) { if (innodb) innodb.closeConnection(id); },

    getHeapLikeStats: function () { return { activeTrx: Object.keys(db.activeTrx || {}).length, isolation: isolationLevel }; },


    reset: function () { db = emptyDb(); tx = null; autoTx = false; savepoints = []; lastRowid = 0; lastChanges = 0; totalChanges = 0; persist(); },
    exportState: function () { return JSON.stringify(db); },
    importState: function (s) { db = migrateDb(JSON.parse(s, reviver)); tx = null; autoTx = false; savepoints = []; },
    capabilities: [
      'CREATE TABLE', 'DROP TABLE', 'ALTER TABLE', 'CREATE/DROP VIEW',
      'INSERT VALUES/SELECT/UPSERT/RETURNING', 'UPDATE/RETURNING', 'DELETE/RETURNING',
      'SELECT', 'INNER/LEFT/CROSS JOIN', 'RIGHT/FULL/NATURAL JOIN', 'WHERE',
      'IN/EXISTS/scalar subquery', 'GROUP BY', 'HAVING', 'aggregate functions',
      'ORDER BY', 'LIMIT/OFFSET', 'DISTINCT', 'UNION/INTERSECT/EXCEPT',
      'CTE & WITH RECURSIVE', 'CASE/CAST/BETWEEN/LIKE/GLOB/REGEXP',
      'PARTITION BY RANGE/LIST/HASH/KEY', 'ALTER TABLE … PARTITION', 'SELECT … PARTITION (p0)', 'information_schema.PARTITIONS',
      'CREATE/DROP INDEX', 'BEGIN/COMMIT/ROLLBACK', 'SAVEPOINT', 'START TRANSACTION', 'CREATE/DROP/CALL PROCEDURE (subset)', 'MVCC session locks / deadlock detection (simulated)', 'SET TRANSACTION ISOLATION LEVEL', 'LOCK/UNLOCK TABLES (no-op)'
    ]
  };
})(typeof window !== 'undefined' ? window : globalThis);
