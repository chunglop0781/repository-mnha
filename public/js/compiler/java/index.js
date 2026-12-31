/* Java frontend adapter: JavaCompiler (lexer/parser/kiểu tĩnh/codegen thật) + JavaRuntime (ngữ nghĩa Java). */
(function (root) {
  'use strict';
  /* Cho phép tên lớp/tên file mà Java thật cấm (00_lythuyet01, bai-1, Bai (2)): đổi tạm sang tên hợp lệ trước khi biên dịch,
     rồi trả lại tên gốc trong thông báo lỗi và chuỗi in ra. Không đụng tới nội dung chuỗi/ký tự/chú thích của người viết. */
  var VALID_ID = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;
  var SKIP = '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/|"""[\\s\\S]*?"""|"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'';
  function escRe(t) { return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function aliasNames(text, fname) {
    var names = [], base = /\.java$/i.test(fname) ? fname.slice(0, -5) : '';
    if (base && !VALID_ID.test(base)) names.push(base);
    var bare = text.replace(new RegExp(SKIP, 'g'), ' '), re = /\b(?:class|interface|enum|record)\s+(\d[\p{L}\p{N}_$]*)/gu, m;
    while ((m = re.exec(bare))) if (names.indexOf(m[1]) < 0) names.push(m[1]);
    var list = [];
    names.sort(function (a, b) { return b.length - a.length; }).forEach(function (name, i) {
      var alias = 'Jx' + i + '_' + name.replace(/[^\p{L}\p{N}_$]/gu, '_');
      var find = '(?<![\\p{L}\\p{N}_$.])' + escRe(name) + '(?![\\p{L}\\p{N}_$])';
      // Tên toàn chữ số (01.java) trùng với hằng số → chỉ đổi ở chỗ chắc chắn là tên lớp/hàm tạo.
      if (/^\d[\d_]*[lLfFdD]?$/.test(name)) find = '(?<=\\b(?:class|interface|enum|record|new|public|private|protected)\\s+)' + escRe(name) + '(?![\\p{L}\\p{N}_$])';
      text = text.replace(new RegExp('(' + SKIP + ')|' + find, 'gu'), function (all, skip) { return skip !== undefined ? all : alias; });
      list.push({ name: name, alias: alias });
    });
    return { text: text, list: list, base: list.reduce(function (r, a) { return a.name === base ? a.alias : r; }, base) };
  }
  function restore(t, list) { list.forEach(function (a) { t = t.split(a.alias).join(a.name); }); return t; }
  function restoreInStrings(js, list) {
    if (!list.length) return js;
    return js.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, function (lit) {
      list.forEach(function (a) { lit = lit.split(a.alias).join(JSON.stringify(a.name).slice(1, -1).replace(/'/g, "\\'")); });
      return lit;
    });
  }
  function errorCount(n) { return n + (n === 1 ? ' error' : ' errors'); }
  /* Lỗi ở file liên kết được tô rõ tên file; dòng lỗi vẫn đúng dạng javac. */
  function linkFail(list, mainPath) {
    var short = mainPath.split('/').pop();
    list.forEach(function (e) { if (e.path === mainPath && short !== mainPath) { e.text = e.text.replace(mainPath + ':', short + ':'); e.path = short; } });
    var files = [];
    list.forEach(function (e) { if (files.indexOf(e.path) < 0) files.push(e.path); });
    throw new Error('[LỖI FILE/PACKAGE] ' + files.join(', ') + '\n' + list.map(function (e) { return e.text; }).join('\n') + '\n' + errorCount(list.length));
  }
  /* File khác trong cùng thư mục KHÔNG được gọi tới mà bị lỗi: vẫn chạy, nhưng in lỗi của file đó (javac *.java sẽ báo). */
  function otherFileReports(plan, context) {
    var used = plan.used.map(function (f) { return f.path; }), out = [];
    plan.files.forEach(function (f) {
      if (f.dir !== plan.main.dir || used.indexOf(f.path) >= 0) return;
      try { translate(f.text, { dir: f.dir, file: f.base + '.java', files: context.files, linkedOnly: true }); }
      catch (e) { out.push('[LỖI FILE ' + f.path + '] (không được gọi tới nên package vẫn chạy)\n' + String(e.message).replace(/^\[LỖI[^\n]*\n/, '').replace(new RegExp('^' + escRe(f.base) + '\\.java:', 'gm'), f.path + ':')); }
    });
    return out;
  }
  var last = null;   // lần dịch gần nhất: code và các file không đổi → chạy lại không dịch lại
  function translate(source, context) {
    if (!context || !context.files || context.linkedOnly) return translateNow(source, context);
    var key = [String(source), context.dir, context.file, !!context.strictPackage];
    context.files.forEach(function (f) { key.push(f.path, f.content); });
    if (!last || last.key.length !== key.length || !key.every(function (v, i) { return v === last.key[i]; })) last = { key: key, result: translateNow(source, context) };
    var r = Object.assign({}, last.result); r.warnings = r.warnings.slice(); return r;
  }
  function translateNow(source, context) {
    if (!root.JavaCompiler || !root.JavaRuntime) throw new Error('Java compiler/runtime chưa được nạp');
    var text = String(source), warnings = [], plan = null, segs = null;
    if (context && context.files && root.JavaLink) {
      plan = root.JavaLink.plan(text, context);
      if (plan.errors.length) linkFail(plan.errors, plan.main.path);
      text = plan.source; segs = plan.segments;
    }
    function segOf(line) { if (segs) for (var i = segs.length - 1; i > 0; i--) if (line > segs[i].start) return segs[i]; return null; }
    /* Kiểm tra kiểu javac: gom HẾT lỗi, in dạng Tên.java:dòng: error: ... + dòng code + dấu ^, cuối cùng "N errors". */
    var errs = [], fname = context && context.file ? String(context.file).split('/').pop() : '', lines = text.split('\n');
    function blankOut(t) { return t.replace(/\/\*[\s\S]*?\*\//g, function (m) { return m.replace(/[^\n]/g, ' '); }).replace(/\/\/[^\n]*/g, function (m) { return m.replace(/./g, ' '); }).replace(/"(?:\\.|[^"\\\n])*"/g, function (m) { return m.replace(/./g, ' '); }); }
    function addErr(index, len, msg, src) { var up = src.slice(0, index), ln = up.split('\n').length, col = index - (up.lastIndexOf('\n') + 1); errs.push({ line: ln, msg: msg, col: col }); }
    function fmt(e) { var g = segOf(e.line), n = g ? e.line - g.start : e.line, code = ((g ? g.lines[n - 1] : lines[e.line - 1]) || '').replace(/\r$/, ''); return (g ? g.path : (fname || 'Main.java')) + ':' + n + ': error: ' + e.msg + '\n' + code + '\n' + new Array(Math.max(e.col, 0) + 1).join(' ') + '^'; }
    var sawPkg = false;
    if (context && context.dir !== undefined) {
      var dir = String(context.dir || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''), expected = dir.split('/').filter(Boolean).join('.').replace(/\s+/g, ''), blank = blankOut(text), re = /^[ \t]*package\s+([^;\n]*?)\s*;/gm, pm;
      while ((pm = re.exec(blank))) {
        sawPkg = true;
        var declared = pm[1].replace(/\s+/g, ''), at = pm.index + pm[0].indexOf(pm[1]);
        // Tên thư mục kiểu 28tech, buoi-04, (N04)… đều được nhận, chỉ cần khớp đường dẫn.
        if (declared !== expected) addErr(at, 0, 'The declared package "' + declared + '" does not match the expected package "' + expected + '"', blank);
      }
    }
    if (context && context.strictPackage && context.dir !== undefined && !sawPkg) {
      var exp2 = String(context.dir || '').replace(/\\/g, '/').split('/').filter(Boolean).join('.');
      if (exp2) addErr(0, 0, 'missing package declaration: file is in Source Root subfolder, expected "package ' + exp2 + ';"', blankOut(text));
    }
    var al = aliasNames(text, fname);
    // Xoá dòng package (giữ nguyên số dòng) để bộ biên dịch không phải đọc tên thư mục đặc biệt.
    var code = al.text.replace(new RegExp('(' + SKIP + ')|^([ \\t]*)package\\s+[^;\\n]*;', 'gm'), function (all, skip, indent) { return skip !== undefined ? all : indent; });
    if (/\.java$/i.test(fname)) {
      var base = al.base, bl = blankOut(code), depth = 0, tre = /[{}]|\bpublic\s+(?:(?:final|abstract|sealed|strictfp|static)\s+)*(class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/g, tm;
      while ((tm = tre.exec(bl))) {
        if (tm[0] === '{') depth++; else if (tm[0] === '}') depth--;
        else if (depth === 0 && (!segs || bl.slice(0, tm.index).split('\n').length <= segs[0].count) && tm[2] !== base) addErr(tm.index + tm[0].lastIndexOf(tm[2]), 0, (tm[1] === 'record' ? 'class' : tm[1]) + ' ' + tm[2] + ' is public, should be declared in a file named ' + tm[2] + '.java', bl);
      }
    }
    var r = null;
    try { r = root.JavaCompiler.compile(code); }
    catch (e) { var m = /^Java:\s*dòng\s*(\d+):\s*([\s\S]*)$/.exec(e && e.message || ''); errs.push(m ? { line: +m[1], msg: m[2], col: Math.max(0, ((lines[+m[1] - 1] || '').search(/\S/))) } : { line: 1, msg: (e && e.message) || String(e), col: 0 }); }
    if (errs.length) { errs.sort(function (x, y) { return x.line - y.line; }); throw new Error(errs.map(function (e) { e.msg = restore(e.msg, al.list); return fmt(e); }).join('\n') + '\n' + errs.length + (errs.length === 1 ? ' error' : ' errors')); }
    var js = restoreInStrings(r.js, al.list);
    // Số dòng trong stack trace lúc chạy: đổi về dòng của file gốc.
    if (segs && segs.length > 1) js = js.replace(/\$\.line\((\d+)\)/g, function (all, n) { var g = segOf(+n); return g ? '$.line(' + (+n - g.start) + ')' : all; });
    var reports = plan && !context.linkedOnly ? otherFileReports(plan, context) : [];
    return { fileReports: reports, linked: plan ? plan.used.slice(1).map(function (f) { return f.path; }) : [], js: js, ts: '', warnings: warnings.concat(r.warnings || []).map(function (w) { return typeof w === 'string' ? restore(w, al.list) : w; }), native: 'java', hasMain: r.hasMain };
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
