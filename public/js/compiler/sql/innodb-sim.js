/* InnoDB-style simulation for MNHA SQL engine: buffer pool, redo log, multi-connection. */
(function (root) {
  'use strict';
  function createInnoDB(opts) {
    opts = opts || {};
    var pageSize = opts.pageSize || 16384;
    var poolPages = opts.poolPages || 256;
    var bufferPool = []; // { id, dirty, data, table, pin }
    var freeList = [];
    var lru = [];
    var redoLog = []; // { lsn, trx, type, page, payload }
    var lsn = 1;
    var connections = Object.create(null);
    var connSeq = 0;
    var stats = { reads: 0, writes: 0, hits: 0, misses: 0, flushes: 0, redoBytes: 0 };

    for (var i = 0; i < poolPages; i++) freeList.push(i);
    for (var j = 0; j < poolPages; j++) bufferPool[j] = { id: j, dirty: false, data: null, table: null, pin: 0 };

    function allocPage(table) {
      var idx;
      if (freeList.length) idx = freeList.pop();
      else {
        // evict LRU clean or flush dirty
        idx = lru.shift();
        if (idx == null) idx = 0;
        if (bufferPool[idx].dirty) {
          stats.flushes++; stats.writes++;
          bufferPool[idx].dirty = false;
        }
      }
      bufferPool[idx] = { id: idx, dirty: false, data: {}, table: table, pin: 0 };
      lru.push(idx);
      stats.misses++;
      return bufferPool[idx];
    }
    function getPage(table, key) {
      for (var i = 0; i < bufferPool.length; i++) {
        var p = bufferPool[i];
        if (p.table === table && p.data && p.data.key === key) {
          stats.hits++;
          var pos = lru.indexOf(i); if (pos >= 0) { lru.splice(pos, 1); lru.push(i); }
          return p;
        }
      }
      var page = allocPage(table);
      page.data = { key: key, rows: [] };
      stats.reads++;
      return page;
    }
    function markDirty(page, trx, type, payload) {
      page.dirty = true;
      var rec = { lsn: lsn++, trx: trx || 0, type: type || 'M', page: page.id, payload: payload };
      redoLog.push(rec);
      stats.redoBytes += 32 + (payload ? JSON.stringify(payload).length : 0);
      return rec.lsn;
    }
    function checkpoint() {
      var flushed = 0;
      for (var i = 0; i < bufferPool.length; i++) {
        if (bufferPool[i].dirty) {
          bufferPool[i].dirty = false;
          stats.flushes++; stats.writes++; flushed++;
        }
      }
      // truncate redo up to current lsn (simplified)
      var cut = lsn - 1;
      redoLog = redoLog.filter(function (r) { return r.lsn > cut - 1000; });
      return { flushed: flushed, lsn: lsn };
    }
    function openConnection() {
      var id = 'c' + (++connSeq);
      connections[id] = { id: id, trxId: 0, autocommit: true, isolation: 'REPEATABLE READ', open: true };
      return connections[id];
    }
    function closeConnection(id) {
      if (connections[id]) { connections[id].open = false; delete connections[id]; }
    }
    function recovery() {
      // replay redo (no-op data plane; return count)
      var n = redoLog.length;
      return { replayed: n, lsn: lsn };
    }
    return {
      getPage: getPage,
      markDirty: markDirty,
      checkpoint: checkpoint,
      openConnection: openConnection,
      closeConnection: closeConnection,
      recovery: recovery,
      stats: function () {
        return {
          poolPages: poolPages,
          pageSize: pageSize,
          free: freeList.length,
          dirty: bufferPool.filter(function (p) { return p.dirty; }).length,
          hits: stats.hits,
          misses: stats.misses,
          reads: stats.reads,
          writes: stats.writes,
          flushes: stats.flushes,
          redoLen: redoLog.length,
          redoBytes: stats.redoBytes,
          lsn: lsn,
          connections: Object.keys(connections).length
        };
      },
      redoTail: function (n) { return redoLog.slice(-(n || 10)); }
    };
  }
  root.InnoDBSim = { create: createInnoDB };
})(typeof window !== 'undefined' ? window : globalThis);
