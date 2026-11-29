/* Java frontend adapter: JavaCompiler (lexer/parser/kiểu tĩnh/codegen thật) + JavaRuntime (ngữ nghĩa Java). */
(function (root) {
  'use strict';
  function translate(source, context) {
    if (!root.JavaCompiler || !root.JavaRuntime) throw new Error('Java compiler/runtime chưa được nạp');
    var text = String(source), warnings = [];
    var dir = context && context.dir ? String(context.dir).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : '';
    var packageMatch = /^\s*package\s+([\w.]+)\s*;/m.exec(text);
    if (dir) { var expected = dir.split('/').filter(Boolean).join('.'); if (!packageMatch) warnings.push('Java package: project đang mở theo thư mục “' + dir + '” nhưng chưa khai báo package ' + expected + '; web vẫn chạy được, nhưng khi mở cả thư mục bằng VS Code cần package khớp cấu trúc thư mục.'); else if (packageMatch[1] !== expected) warnings.push('Java package không khớp thư mục: đang là ' + packageMatch[1] + ', dự kiến ' + expected + '. Web vẫn chạy do bỏ package khi transpile; sửa package trước khi build cả project trong VS Code.'); }
    var r = root.JavaCompiler.compile(text);
    return { js: r.js, ts: '', warnings: warnings.concat(r.warnings || []), native: 'java', hasMain: r.hasMain };
  }
  /* Chạy trực tiếp (Node/test): trả về { out, error, js }. */
  function runLocal(source, stdin) {
    var out = '', errText = '', inputs = (stdin || []).slice(), r = translate(source), error = null;
    var $ = root.JavaRuntime.create({ write: function (t, k) { if (k === 'err') errText += t; else out += t; }, read: function () { return inputs.length ? inputs.shift() : null; }, timeLimitMs: (root.JAVA_TIME_LIMIT_MS || 20000) });
    try { (new Function('$', r.js))($); } catch (e) { error = (e && e.message) || String(e); }
    return { out: out, error: error, stderr: errText, js: r.js };
  }
  root.JavaJs = { translate: translate, runLocal: runLocal, run: function (o) { return root.SourceJs.run({ lang: 'java', source: o.source, log: o.log, done: o.done }); } };
})(typeof window !== 'undefined' ? window : globalThis);
