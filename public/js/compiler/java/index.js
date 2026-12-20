/* Java frontend adapter: JavaCompiler (lexer/parser/kiểu tĩnh/codegen thật) + JavaRuntime (ngữ nghĩa Java). */
(function (root) {
  'use strict';
  function translate(source, context) {
    if (!root.JavaCompiler || !root.JavaRuntime) throw new Error('Java compiler/runtime chưa được nạp');
    var text = String(source), warnings = [];
    /* Kiểm tra kiểu javac: gom HẾT lỗi, in dạng Tên.java:dòng: error: ... + dòng code + dấu ^, cuối cùng "N errors". */
    var errs = [], fname = context && context.file ? String(context.file).split('/').pop() : '', lines = text.split('\n');
    function blankOut(t) { return t.replace(/\/\*[\s\S]*?\*\//g, function (m) { return m.replace(/[^\n]/g, ' '); }).replace(/\/\/[^\n]*/g, function (m) { return m.replace(/./g, ' '); }).replace(/"(?:\\.|[^"\\\n])*"/g, function (m) { return m.replace(/./g, ' '); }); }
    function addErr(index, len, msg, src) { var up = src.slice(0, index), ln = up.split('\n').length, col = index - (up.lastIndexOf('\n') + 1); errs.push({ line: ln, msg: msg, col: col }); }
    function fmt(e) { var code = (lines[e.line - 1] || '').replace(/\r$/, ''); return (fname || 'Main.java') + ':' + e.line + ': error: ' + e.msg + '\n' + code + '\n' + new Array(Math.max(e.col, 0) + 1).join(' ') + '^'; }
    var sawPkg = false;
    if (context && context.dir !== undefined) {
      var dir = String(context.dir || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''), expected = dir.split('/').filter(Boolean).join('.'), blank = blankOut(text), re = /^[ \t]*package\s+([^;\n]*?)\s*;/gm, pm;
      while ((pm = re.exec(blank))) {
        sawPkg = true;
        var declared = pm[1].replace(/\s+/g, ''), at = pm.index + pm[0].indexOf(pm[1]);
        if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(declared)) addErr(at, 0, '<identifier> expected', blank);
        else if (declared !== expected) addErr(at, 0, 'The declared package "' + declared + '" does not match the expected package "' + expected + '"', blank);
      }
    }
    if (context && context.strictPackage && context.dir !== undefined && !sawPkg) {
      var exp2 = String(context.dir || '').replace(/\\/g, '/').split('/').filter(Boolean).join('.');
      if (exp2) addErr(0, 0, 'missing package declaration: file is in Source Root subfolder, expected "package ' + exp2 + ';"', blankOut(text));
    }
    if (/\.java$/i.test(fname)) {
      var base = fname.replace(/\.java$/i, ''), bl = blankOut(text), depth = 0, tre = /[{}]|\bpublic\s+(?:(?:final|abstract|sealed|strictfp|static)\s+)*(class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/g, tm;
      while ((tm = tre.exec(bl))) {
        if (tm[0] === '{') depth++; else if (tm[0] === '}') depth--;
        else if (depth === 0 && tm[2] !== base) addErr(tm.index + tm[0].lastIndexOf(tm[2]), 0, (tm[1] === 'record' ? 'class' : tm[1]) + ' ' + tm[2] + ' is public, should be declared in a file named ' + tm[2] + '.java', bl);
      }
    }
    var r = null;
    try { r = root.JavaCompiler.compile(text); }
    catch (e) { var m = /^Java:\s*dòng\s*(\d+):\s*([\s\S]*)$/.exec(e && e.message || ''); errs.push(m ? { line: +m[1], msg: m[2], col: Math.max(0, ((lines[+m[1] - 1] || '').search(/\S/))) } : { line: 1, msg: (e && e.message) || String(e), col: 0 }); }
    if (errs.length) { errs.sort(function (x, y) { return x.line - y.line; }); throw new Error(errs.map(fmt).join('\n') + '\n' + errs.length + (errs.length === 1 ? ' error' : ' errors')); }
    return { js: r.js, ts: '', warnings: warnings.concat(r.warnings || []), native: 'java', hasMain: r.hasMain };
  }
  /* Chạy trực tiếp (Node/test): trả về { out, error, js }. */
  function runLocal(source, stdin) {
    var out = '', errText = '', inputs = (stdin || []).slice(), r = translate(source), error = null;
    var $ = root.JavaRuntime.create({ write: function (t, k) { if (k === 'err') errText += t; else out += t; }, read: function () { return inputs.length ? inputs.shift() : null; }, timeLimitMs: (root.JAVA_TIME_LIMIT_MS || 60000) });
    try { (new Function('$', r.js))($); } catch (e) { error = (e && e.message) || String(e); }
    return { out: out, error: error, stderr: errText, js: r.js };
  }
  root.JavaJs = { translate: translate, runLocal: runLocal, run: function (o) { return root.SourceJs.run({ lang: 'java', source: o.source, log: o.log, done: o.done }); } };
})(typeof window !== 'undefined' ? window : globalThis);
