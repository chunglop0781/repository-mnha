/* Liên kết nhiều file .java như javac: cùng thư mục (*.java) trước, rồi package đã import / tên đầy đủ.
   Gộp các file CẦN DÙNG thành 1 đơn vị dịch, nhớ lại file + dòng gốc để báo lỗi đúng chỗ. */
(function (root) {
  'use strict';
  var JDK_EXTRA = 'Thread Runnable Callable Scanner File Path Paths Files FileReader FileWriter BufferedReader BufferedWriter PrintWriter InputStream OutputStream InputStreamReader OutputStreamWriter FileInputStream FileOutputStream ObjectInputStream ObjectOutputStream Serializable Cloneable Comparable Comparator Iterable Iterator AutoCloseable Closeable Object String Integer Long Double Float Short Byte Boolean Character Number Math System Override Deprecated FunctionalInterface SafeVarargs SuppressWarnings Calendar Date GregorianCalendar SimpleDateFormat DecimalFormat NumberFormat Locale Timer TimerTask JFrame JPanel JButton JLabel Connection DriverManager Statement PreparedStatement ResultSet SQLException URL Socket ServerSocket Random UUID Objects Arrays Collections'.split(' ');

  function blank(t) {
    return String(t).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, function (m) { return m.replace(/[^\n]/g, ' '); });
  }
  function all(re, t) { var m, out = []; while ((m = re.exec(t))) out.push(m); return out; }
  var parsed = new Map();   // path → kết quả phân tích; dùng lại khi nội dung file không đổi (gõ 1 file không quét lại 99 file kia)
  function parseCached(path, content) {
    var hit = parsed.get(path);
    if (hit && hit.raw === content) return hit.file;
    var file = parse(path, content);
    if (parsed.size > 1000) parsed.clear();
    parsed.set(path, { raw: content, file: file });
    return file;
  }
  function parse(path, content) {
    var text = String(content).replace(/\r/g, ''), b = blank(text), depth = 0, top = [];
    all(/[{}]|\b(class|interface|enum|record)\s+([\p{L}_$][\p{L}\p{N}_$]*)/gu, b).forEach(function (m) {
      if (m[0] === '{') depth++; else if (m[0] === '}') depth--;
      else if (depth === 0) top.push({ name: m[2], isPublic: /\bpublic\s+(?:(?:final|abstract|sealed|static|strictfp)\s+)*@?$/.test(b.slice(0, m.index)) });
    });
    var declared = new Set(all(/\b(?:class|interface|enum|record)\s+([\p{L}_$][\p{L}\p{N}_$]*)/gu, b).map(function (m) { return m[1]; }));
    var slash = path.lastIndexOf('/'), pk = /^[ \t]*package\s+([^;]+?)\s*;/m.exec(b);
    return {
      path: path, dir: slash < 0 ? '' : path.slice(0, slash), base: path.slice(slash + 1).replace(/\.java$/i, ''),
      text: text, blank: b, top: top, declared: declared, pkg: pk ? pk[1].replace(/\s+/g, '') : '',
      imports: all(/^[ \t]*import\s+(static\s+)?([\p{L}\p{N}_$.\s]+?)(\.\*)?\s*;/gmu, b).map(function (m) { return { name: m[2].replace(/\s+/g, ''), star: !!m[3], stat: !!m[1], index: m.index + m[0].indexOf(m[2]) }; })
    };
  }
  var isJdk = function (n) { return /^(java|javax|jdk)(\.|$)/.test(n); };
  function diag(f, index, msg, extra) {
    var before = f.blank.slice(0, index).split('\n'), line = before.length, col = before[line - 1].length;
    return { path: f.path, line: line, text: f.path + ':' + line + ': error: ' + msg + '\n' + f.text.split('\n')[line - 1] + '\n' + new Array(col + 1).join(' ') + '^' + (extra ? '\n' + extra : '') };
  }

  /* Các file cần để dịch `main`; lỗi liên kết gom vào errors. */
  function closure(main, files, loose) {
    var used = [main], errors = [], seen = Object.create(null), owner = Object.create(null), pkgSeen = Object.create(null);
    var dirs = Object.create(null); files.concat(main).forEach(function (f) { var p = f.dir.split('/').filter(Boolean); while (p.length) { dirs[p.join('.')] = 1; p.pop(); } });
    // Chỉ mục thư mục → tên file / tên lớp ngoài cùng: dựng 1 lần, tra O(1) thay vì lọc cả danh sách cho từng tên.
    var index = new Map();
    files.forEach(function (f) {
      if (f.path === main.path) return;
      var d = index.get(f.dir); if (!d) index.set(f.dir, d = { base: new Map(), top: new Map() });
      if (!d.base.has(f.base)) d.base.set(f.base, f);
      f.top.forEach(function (t) { if (!d.top.has(t.name)) d.top.set(t.name, f); });
    });
    function inDir(dir, name) { var d = index.get(dir); return d ? d.base.get(name) || d.top.get(name) || null : null; }
    function declares(f, n) { return f.declared.has(n); }
    function add(dep, name, from, index, pkg) {
      if (!loose && owner[name] && owner[name] !== dep.path) { errors.push(diag(from, index, 'chưa hỗ trợ 2 lớp trùng tên "' + name + '" ở 2 package (' + owner[name] + ' và ' + dep.path + ')')); return; }
      owner[name] = dep.path;
      if (!loose && dep.pkg !== pkg) { errors.push(diag(from, index, 'cannot access ' + name, '  bad source file: ' + dep.path + '\n    file does not contain class ' + (pkg ? pkg + '.' : '') + name + '\n    Please remove or make sure it appears in the correct subdirectory of the sourcepath.')); return; }
      if (seen[dep.path]) return;
      seen[dep.path] = 1; used.push(dep);
    }
    seen[main.path] = 1;
    for (var i = 0; i < used.length; i++) {
      var f = used[i], single = Object.create(null), stars = [];
      f.imports.forEach(function (im) {
        if (isJdk(im.name)) return;
        var parts = im.name.split('.'); if (im.stat && !im.star) parts.pop();
        var whole = parts.join('.');
        if (im.star && !im.stat) {
          if (dirs[whole]) stars.push(whole); else if (!pkgSeen[f.path + whole]) { pkgSeen[f.path + whole] = 1; errors.push(diag(f, im.index, 'package ' + whole + ' does not exist')); }
          return;
        }
        var name = parts.pop(), pkg = parts.join('.'), dep = inDir(parts.join('/'), name);
        if (!pkg || !dirs[pkg]) errors.push(diag(f, im.index, 'package ' + (pkg || name) + ' does not exist'));
        else if (!dep) errors.push(diag(f, im.index, 'cannot find symbol', '  symbol:   class ' + name + '\n  location: package ' + pkg));
        else {
          single[name] = 1; add(dep, name, f, im.index, pkg);
          if (pkg !== f.pkg && dep.top.some(function (t) { return t.name === name && !t.isPublic; })) errors.push(diag(f, im.index, name + ' is not public in ' + pkg + '; cannot be accessed from outside package'));
        }
      });
      all(/(?<![\p{L}\p{N}_$.])[\p{L}_$][\p{L}\p{N}_$]*/gu, f.blank.replace(/^[ \t]*(import|package)\b[^;]*;/gm, function (m) { return m.replace(/[^\n]/g, ' '); })).forEach(function (m) {
        var n = m[0]; if (single[n] || declares(f, n)) return;
        var dep = inDir(f.dir, n), pkg = f.pkg;
        for (var s = 0; !dep && s < stars.length; s++) { dep = inDir(stars[s].split('.').join('/'), n); pkg = stars[s]; }
        // chỉ kéo vào khi tên đứng ở vị trí của KIỂU (new X, X bien, X.f, extends X, <X>, (X) y ...)
        var next = f.blank.slice(m.index + n.length, m.index + n.length + 40), prev = f.blank.slice(Math.max(0, m.index - 30), m.index);
        if (dep && (/\b(new|extends|implements|instanceof|throws|case)\s+$/.test(prev) || /[<]\s*$/.test(prev) || /^\s*(\.|<|::|>|\[|[\p{L}_$])/u.test(next) || /\(\s*$/.test(prev) && !/[\p{L}\p{N}_$]\(\s*$/u.test(prev) && /^\s*\)\s*[\p{L}\p{N}_$("']/u.test(next) || /(implements|throws|extends)\b[^{;]*,\s*$/.test(prev))) add(dep, n, f, m.index, pkg);
      });
      // tên đầy đủ: goi.con.Lop
      all(/(?<![\p{L}\p{N}_$.])((?:[a-z_$][\p{L}\p{N}_$]*\.)+)([A-Z][\p{L}\p{N}_$]*)/gu, f.blank).forEach(function (m) {
        var pkg = m[1].slice(0, -1); if (isJdk(pkg) || !dirs[pkg] || /^[ \t]*(import|package)\b/.test(f.blank.slice(f.blank.lastIndexOf('\n', m.index) + 1, m.index))) return;
        var dep = inDir(pkg.split('.').join('/'), m[2]); if (dep) add(dep, m[2], f, m.index, pkg);
      });
    }
    return { used: used, errors: errors };
  }

  /* Tên kiểu không có ở đâu cả → "cannot find symbol" như javac. */
  function unresolved(used, known) {
    var declared = Object.create(null), errors = [];
    used.forEach(function (f) {
      all(/\b(?:class|interface|enum|record)\s+([\p{L}_$][\p{L}\p{N}_$]*)/gu, f.blank).forEach(function (m) { declared[m[1]] = 1; });
      all(/(?:\b(?:class|interface|record)\s+[\w$]+\s*|\b(?:static|public|private|protected|final|abstract|default)\s+|^\s*)<([^(){};=]*)>/gm, f.blank).forEach(function (m) { all(/[A-Z][\w$]*/g, m[1]).forEach(function (x) { declared[x[0]] = 1; }); });
    });
    used.forEach(function (f) {
      var jdkNames = f.imports.filter(function (i) { return isJdk(i.name) && !i.star; }).map(function (i) { return i.name.split('.').pop(); });
      var body = f.blank.replace(/^[ \t]*(import|package)\b[^;]*;/gm, function (m) { return m.replace(/[^\n]/g, ' '); });
      var missing = Object.create(null), hits = [];
      var res = [/\bnew\s+([A-Z][\p{L}\p{N}_$]*)(?=\s*[(<\[{])/gu, /\b(?:extends|implements)\s+([A-Z][\p{L}\p{N}_$]*)(?![\p{L}\p{N}_$.])/gu, /(?<![\p{L}\p{N}_$.])([A-Z][\p{L}\p{N}_$]+)(?=(?:\[\])*\s+[a-z_$][\p{L}\p{N}_$]*\s*(?:[=;,):]|\[))/gu];
      res.forEach(function (re) {
        all(re, body).forEach(function (m) {
          var n = m[1], at = m.index + m[0].lastIndexOf(n);
          if (n.length < 2 || declared[n] || known(n) || JDK_EXTRA.indexOf(n) >= 0 || jdkNames.indexOf(n) >= 0) return;
          missing[n + '@' + at] = 1; hits.push({ n: n, at: at });
        });
      });
      hits.sort(function (a, b) { return a.at - b.at; }).forEach(function (h) {
        var cls = all(/\bclass\s+([\w$]+)/g, f.blank.slice(0, h.at)).pop();
        errors.push(diag(f, h.at, 'cannot find symbol', '  symbol:   class ' + h.n + '\n  location: class ' + (f.pkg ? f.pkg + '.' : '') + (cls ? cls[1] : f.base)));
      });
    });
    return errors;
  }

  /* import static goi.Lop.ten | goi.Lop.* : thêm "Lop." trước tên gọi trần (trừ khi file tự khai báo tên đó). */
  function staticNames(f, used) {
    var map = Object.create(null);
    function declared(src, n) {
      var e = n.replace(/\$/g, '\\$');
      return new RegExp('(?!(?:return|new|else|throw|case|yield)\\b)(?<![\\p{L}\\p{N}_$])[\\p{L}_$][\\p{L}\\p{N}_$]*(?:<[^;(){}]*>|\\[\\])*\\s+' + e + '(?![\\p{L}\\p{N}_$])\\s*[(=;,:)\\[]', 'u').test(src);
    }
    function add(n, cls) { if (!declared(f.blank, n)) map[n] = cls; }
    f.imports.forEach(function (im) {
      if (!im.stat || isJdk(im.name)) return;
      var parts = im.name.split('.'), member = im.star ? null : parts.pop(), cls = parts.pop();
      var dir = parts.join('/'), dep = used.filter(function (u) { return u.dir === dir && u.top.some(function (t) { return t.name === cls; }); })[0];
      if (!dep) return;
      if (member) return add(member, cls);
      all(/\bstatic\b[^;(){}=]*?(?<![\p{L}\p{N}_$])([\p{L}_$][\p{L}\p{N}_$]*)\s*[(=;]/gu, dep.blank).forEach(function (m) { if (m[1] !== 'main') add(m[1], cls); });
    });
    return map;
  }

  /* Gộp: file đang chạy đứng đầu (giữ nguyên số dòng); file khác xoá package/import; bỏ tiền tố tên đầy đủ (thay bằng dấu cách). */
  function merge(used) {
    var segments = [], chunks = [], start = 0;
    var pkgs = Object.create(null); used.forEach(function (f) { if (f.pkg) pkgs[f.pkg] = 1; });
    var names = Object.keys(pkgs).sort(function (a, b) { return b.length - a.length; });
    used.forEach(function (f, i) {
      var t = f.text, statics = staticNames(f, used), edits = [];
      names.forEach(function (p) {
        var re = new RegExp('(?<![\\p{L}\\p{N}_$.])' + p.replace(/[.$]/g, '\\$&') + '\\.(?=[A-Z])', 'gu'), cuts = all(re, f.blank);
        cuts.forEach(function (m) {
          if (/^[ \t]*(import|package)\b/.test(f.blank.slice(f.blank.lastIndexOf('\n', m.index) + 1, m.index))) return;
          t = t.slice(0, m.index) + new Array(m[0].length + 1).join(' ') + t.slice(m.index + m[0].length);
        });
      });
      // Xoá tiền tố ở trên giữ nguyên độ dài nên vị trí trong f.blank vẫn đúng; chèn từ cuối lên.
      all(/(?<![\p{L}\p{N}_$.])[\p{L}_$][\p{L}\p{N}_$]*/gu, f.blank).forEach(function (m) {
        if (statics[m[0]] && !/^[ \t]*(import|package)\b/.test(f.blank.slice(f.blank.lastIndexOf('\n', m.index) + 1, m.index))) edits.push({ at: m.index, cls: statics[m[0]] });
      });
      edits.reverse().forEach(function (e) { t = t.slice(0, e.at) + e.cls + '.' + t.slice(e.at); });
      if (i) t = t.replace(/^([ \t]*)(?:package|import)\s+[^;\n]*;/gm, '$1');
      var count = t.split('\n').length;
      segments.push({ path: f.path, start: start, count: count, lines: f.text.split('\n') });
      chunks.push(t); start += count;
    });
    return { source: chunks.join('\n'), segments: segments };
  }

  function known() {
    var $ = null;
    try { $ = root.JavaRuntime.create({ write: function () { }, read: function () { return null; } }); } catch (_) { }
    return function (n) { return !!$ && $[n] !== undefined; };
  }

  /* context: { dir: thư mục tính từ Source Root, file, files: [{path, content}] } */
  function plan(source, context) {
    var dir = String(context.dir || '').replace(/^\/+|\/+$/g, ''), file = String(context.file || 'Main.java').split('/').pop();
    var main = parse((dir ? dir + '/' : '') + file, source);
    var files = (context.files || []).filter(function (f) { return /\.java$/i.test(f.path) && f.path !== main.path; }).map(function (f) { return parseCached(f.path, f.content); });
    var c = closure(main, files), errors = c.errors;
    if (!errors.length) errors = unresolved(c.used, known());
    var m = merge(c.used);
    if (!errors.length) {
      var seenCls = Object.create(null);
      c.used.forEach(function (f) {
        f.top.forEach(function (t) {
          var first = seenCls[t.name];
          if (!first) { seenCls[t.name] = f; return; }
          if (first.path === f.path) return;
          var at = f.blank.search(new RegExp('\\b(?:class|interface|enum|record)\\s+' + t.name.replace(/\$/g, '\\$') + '(?![\\p{L}\\p{N}_$])', 'u'));
          errors.push(diag(f, Math.max(at, 0), first.pkg === f.pkg ? 'duplicate class: ' + (f.pkg ? f.pkg + '.' : '') + t.name + ' (đã có ở ' + first.path + ')'
            : 'chưa hỗ trợ 2 lớp trùng tên "' + t.name + '" ở 2 package (' + first.path + ' và ' + f.path + ')'));
        });
      });
    }
    return { main: main, files: files, used: c.used, errors: errors, source: m.source, segments: m.segments };
  }

  /* Chỉ đường dẫn các file mà file đang chạy dùng tới (trực tiếp/gián tiếp) — cho TeaVM: javac thật tự báo lỗi. */
  function deps(source, context) {
    var dir = String(context.dir || '').replace(/^\/+|\/+$/g, ''), file = String(context.file || 'Main.java').split('/').pop();
    var main = parse((dir ? dir + '/' : '') + file, source);
    var files = (context.files || []).filter(function (f) { return /\.java$/i.test(f.path) && f.path !== main.path; }).map(function (f) { return parseCached(f.path, f.content); });
    return closure(main, files, true).used.slice(1).map(function (f) { return f.path; });
  }

  root.JavaLink = { plan: plan, deps: deps };
})(typeof window !== 'undefined' ? window : globalThis);
