/* MNHA SQL engine adapter — independent SQL parser/evaluator implemented in JavaScript. */
(function (root) {
  'use strict';
  function available() { return !!(root.SqlJs && root.SqlEngines); }
  function run(source, options) {
    options = options || {};
    if (!available()) throw new Error('SQL engine chưa được nạp đủ SqlJs/SqlEngines.');
    var started = Date.now(), result = { engine: 'mnha-sql-js', ok: true, error: null, durationMs: 0 };
    var d = String(options.dialect || 'mysql').toLowerCase(); var eng = d === 'sqlite' ? 'sqlite' : (d === 'mssql' || d === 'ssms' || d === 'sqlserver' ? 'mssql' : 'mysql'); root.SqlEngines.run(eng, {
      source: String(source || ''),
      log: function (value, kind, meta) { if (typeof options.log === 'function') options.log(value, kind, meta); },
      done: function (r) { result.ok = !!(r && r.ok); result.error = r && r.error || null; result.durationMs = r && r.durationMs || Date.now() - started; if (typeof options.done === 'function') options.done(result); }
    });
    return result;
  }
  root.MNHASQLEngine = { name: 'MNHA SQL JavaScript Engine', kind: 'custom-sql-js', available: available, run: run,
    capabilities: { browserNative: true, mysqlServer: false, sqliteWasm: true, sqlServerEmulated: true, mysqlDialectCompatibility: 'emulated-on-custom-engine', mssqlDialectCompatibility: 'emulated-on-custom-engine', acidDurability: false, transactions: 'engine-level' } };
})(typeof window !== 'undefined' ? window : globalThis);
