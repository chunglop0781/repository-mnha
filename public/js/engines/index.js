/* Public JS integration point for the independent MNHA Java and SQL engines. */
(function (root) {
  'use strict';
  function status() {
    return { java: root.MNHAJavaEngine ? root.MNHAJavaEngine.capabilities : null,
      sql: root.MNHASQLEngine ? root.MNHASQLEngine.capabilities : null };
  }
  root.MNHAEngines = {
    status: status,
    java: root.MNHAJavaEngine,
    sql: root.MNHASQLEngine,
    runJava: function (source, stdin, context) { if (!root.MNHAJavaEngine) throw new Error('MNHA Java engine chưa được nạp.'); return root.MNHAJavaEngine.run(source, stdin, context); },
    runSql: function (source, options) { if (!root.MNHASQLEngine) throw new Error('MNHA SQL engine chưa được nạp.'); return root.MNHASQLEngine.run(source, options); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
