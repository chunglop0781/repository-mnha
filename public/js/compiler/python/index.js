/* Python frontend adapter: PyCompiler (lexer/parser/scope/codegen thật) + PyRuntime (ngữ nghĩa Python). */
(function (root) {
  'use strict';
  function translate(source) {
    if (!root.PyCompiler || !root.PyRuntime) throw new Error('Python compiler/runtime chưa được nạp');
    var r = root.PyCompiler.compile(String(source));
    return { js: r.js, ts: '', warnings: r.warnings || [], native: 'python' };
  }
  /* Chạy trực tiếp (Node/test): trả về { out, error }. */
  function runLocal(source, stdin) {
    var out = '', inputs = (stdin || []).slice(), r = translate(source), error = null;
    var $ = root.PyRuntime.create({ write: function (t) { out += t; }, read: function () { return inputs.length ? inputs.shift() : null; }, timeLimitMs: (root.PY_TIME_LIMIT_MS || 20000) });
    try { (new Function('$', r.js))($); } catch (e) { error = $.isHalt(e) ? e.message : $.isExc(e) ? $.excText(e) : (e && e.message) || String(e); }
    return { out: out, error: error, js: r.js };
  }
  root.PythonJs = { translate: translate, runLocal: runLocal, run: function (o) { return root.SourceJs.run({ lang: 'python', source: o.source, log: o.log, done: o.done }); } };
})(typeof window !== 'undefined' ? window : globalThis);
