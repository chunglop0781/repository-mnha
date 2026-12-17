// public/js/sqlEngines.js — chọn chương trình chạy SQL:
//   'mysql'  : cú pháp MySQL Workbench, chuyển sang engine MNHA (SqlJs, database được lưu ở codes/sql-db)
//   'sqlite' : SQLite thật (sql.js WebAssembly), mỗi lần chạy bắt đầu từ database trống
(function (root) {
    'use strict';
    var RE = /(\s+|--(?=\s|$)[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\[\s\S]|''|[^'\\])*'|"(?:\\[\s\S]|""|[^"\\])*")|(`(?:``|[^`])*`)|([A-Za-z_\u0080-\uffff@$][\w\u0080-\uffff@$]*|\d+(?:\.\d+)?)|(<=>|<>|<=|>=|!=|\|\||&&|[\s\S])/g;
    var ESC = { n: '\n', t: '\t', r: '\r', '0': '', Z: '' };

    // Chuỗi kiểu MySQL → kiểu chuẩn
    function normalize(str) {
        var q = str[0], body = str.slice(1, -1).replace(/\\([\s\S])|''|""/g, function (x, c) {
            if (c === undefined) return x[0] === q ? q : x;
            return c === '%' || c === '_' ? '\\' + c : (ESC.hasOwnProperty(c) ? ESC[c] : c);
        });
        return "'" + body.replace(/'/g, "''") + "'";
    }
    // Tách thành từng câu lệnh (mảng token), bỏ chú thích. Hiểu DELIMITER và khối BEGIN ... END của procedure/trigger/function.
    function statements(src) {
        var out = [], cur = [], m, delim = ';', depth = 0, routine = false;
        function flush() { if (cur.length) out.push(cur); cur = []; depth = 0; routine = false; }
        var re = new RegExp(RE.source, 'g');
        while (re.lastIndex < src.length) {
            var at = re.lastIndex;
            var line = /^[ \t]*DELIMITER[ \t]+(\S+)[^\n]*/i;
            if (at === 0 || src[at - 1] === '\n') {
                var d = line.exec(src.slice(at));
                if (d) { flush(); delim = d[1]; re.lastIndex = at + d[0].length; continue; }
            }
            if (delim !== ';' && src.startsWith(delim, at)) { flush(); re.lastIndex = at + delim.length; continue; }
            if (!(m = re.exec(src))) break;
            if (m[1]) {             // khoảng trắng: dừng ở mỗi dòng mới để nhận ra DELIMITER
                var nl = m[0].indexOf('\n');
                if (nl >= 0) re.lastIndex = m.index + nl + 1;
                continue;
            }
            var tok = m[0];
            if (m[4] && delim !== ';' && tok.indexOf(delim) > 0) { tok = tok.slice(0, tok.indexOf(delim)); re.lastIndex = m.index + tok.length; }
            if (m[2]) { cur.push(normalize(m[2])); continue; }
            var u = tok.toUpperCase();
            if (tok === ';' && delim === ';') { if (depth > 0) cur.push(tok); else flush(); continue; }
            if (/^(PROCEDURE|FUNCTION|TRIGGER|EVENT)$/.test(u) && !depth && String(cur[0]).toUpperCase() === 'CREATE') routine = true;
            if (routine) {
                if (u === 'BEGIN' || u === 'CASE') { if (String(cur[cur.length - 1]).toUpperCase() !== 'END') depth++; }
                else if (u === 'END' && !/^\s*(IF|WHILE|LOOP|REPEAT)\b/i.test(src.slice(re.lastIndex, re.lastIndex + 40))) depth--;   // END IF/WHILE/... không đóng BEGIN
            }
            cur.push(tok);
        }
        flush();
        return out;
    }
    var up = function (t) { return String(t || '').toUpperCase(); };
    var bare = function (t) { return String(t || '').replace(/^[`']|[`']$/g, ''); };
    function close(t, i) { for (var d = 0; i < t.length; i++) { if (t[i] === '(') d++; else if (t[i] === ')' && !--d) return i; } throw new Error('Thiếu dấu ")"'); }
    function split(t) {
        var out = [[]], d = 0;
        t.forEach(function (x) { if (x === '(') d++; if (x === ')') d--; if (x === ',' && !d) out.push([]); else out[out.length - 1].push(x); });
        return out;
    }
    function join(t) { return t.join(' ').replace(/ \. /g, '.'); }

    // Hàm MySQL → tương đương
    function functions(t) {
        var out = [];
        for (var i = 0; i < t.length; i++) {
            var name = up(t[i]);
            if (name === 'CURRENT_USER' && t[i + 1] !== '(') { out.push("'root@localhost'"); continue; }
            if (t[i + 1] !== '(') { out.push(t[i]); continue; }
            var end = close(t, i + 1), args = split(t.slice(i + 2, end)).map(function (a) { return join(functions(a)); }), r = null;
            if (name === 'CONCAT') r = '( ' + args.join(' || ') + ' )';
            else if (name === 'IF') r = 'IIF ( ' + args.join(' , ') + ' )';
            else if (name === 'NOW') r = "datetime ( 'now' , 'localtime' )";
            else if (name === 'CURDATE') r = "date ( 'now' , 'localtime' )";
            else if (name === 'YEAR' || name === 'MONTH' || name === 'DAY') r = "CAST ( strftime ( '%" + { YEAR: 'Y', MONTH: 'm', DAY: 'd' }[name] + "' , " + args[0] + ' ) AS INTEGER )';
            else if (name === 'LEFT' && args.length === 2) r = 'substr ( ' + args[0] + ' , 1 , ' + args[1] + ' )';
            else if (/^(DATE_ADD|DATE_SUB|ADDDATE|SUBDATE)$/.test(name) && args.length === 2) {
                var iv = /^INTERVAL ([\s\S]+) (\w+)$/i.exec(args[1]);
                if (iv) r = (/SUB/.test(name) ? 'date_sub' : 'date_add') + ' ( ' + args[0] + ' , ' + iv[1] + " , '" + iv[2].toUpperCase() + "' )";
            }
            else if (name === 'TIMESTAMPDIFF' && args.length === 3) r = "timestampdiff ( '" + args[0].toUpperCase() + "' , " + args[1] + ' , ' + args[2] + ' )';
            else if (name === 'GROUP_CONCAT' && / SEPARATOR /i.test(args[args.length - 1])) {
                var sp = args[args.length - 1].split(/ SEPARATOR /i);
                r = 'group_concat ( ' + args.slice(0, -1).concat(sp[0]).join(' , ') + ' , ' + sp[1] + ' )';
            }
            else if (name === 'FORMAT' || name === 'HEX') r = 'mysql_' + name.toLowerCase() + ' ( ' + args.join(' , ') + ' )';
            else if (name === 'ISNULL' && args.length === 1) r = '( ( ' + args[0] + ' ) IS NULL )';
            else if (name === 'LAST_INSERT_ID') r = 'last_insert_rowid ( )';
            else if (name === 'ROW_COUNT') r = 'changes ( )';
            else if (name === 'DATABASE' || name === 'SCHEMA') r = "'mnha'";
            else if (name === 'CURRENT_USER' || name === 'USER') r = "'root@localhost'";
            else if (name === 'CURTIME') r = "time ( 'now' , 'localtime' )";
            else if (name === 'SYSDATE') r = "datetime ( 'now' , 'localtime' )";
            else if (name === 'CONVERT' && args.length === 2) r = 'CAST ( ' + args[0] + ' AS ' + args[1] + ' )';
            else if (name === 'EXTRACT') {
                var ex = /^(\w+) FROM ([\s\S]+)$/i.exec(args[0] || '');
                if (ex) r = "extract_part ( '" + ex[1].toUpperCase() + "' , " + ex[2] + ' )';
            }
            else if (name === 'MOD' && args.length === 2) r = '( ' + args[0] + ' % ' + args[1] + ' )';
            if (r === null) { out.push(t[i]); continue; }
            out.push(r); i = end;
        }
        return out;
    }

    function createTable(t) {
        var open = t.indexOf('('), end = close(t, open), defs = split(t.slice(open + 1, end)), pk = [], auto = null, keep = [];
        defs.forEach(function (d) {
            var k = up(d[0]) === 'CONSTRAINT' ? d.slice(up(d[1]) === 'PRIMARY' || up(d[1]) === 'FOREIGN' || up(d[1]) === 'UNIQUE' ? 1 : 2) : d;
            var w = up(k[0]);
            if (w === 'KEY' || w === 'INDEX' || w === 'FULLTEXT' || w === 'SPATIAL') return;
            if (w === 'FOREIGN') { keep.push({ t: d }); return; }
            if (w === 'PRIMARY' || w === 'UNIQUE') {
                var p = k.indexOf('('), cols = k.slice(p, close(k, p) + 1).filter(function (x, i, a) { return up(x) !== 'ASC' && up(x) !== 'DESC' && !(x === '(' && i) && !(x === ')' && i < a.length - 1) && !/^\d+$/.test(x); });
                if (w === 'PRIMARY') { pk = cols.slice(1, -1).filter(function (x) { return x !== ','; }).map(bare); keep.push({ pk: true, t: ['PRIMARY', 'KEY'].concat(cols) }); }
                else keep.push({ t: ['UNIQUE'].concat(cols) });
                return;
            }
            var c = [];
            for (var i = 0; i < d.length; i++) {
                var u = up(d[i]);
                if (u === 'UNSIGNED' || u === 'ZEROFILL' || u === 'VISIBLE') continue;
                if (u === 'AUTO_INCREMENT') { auto = bare(d[0]); continue; }
                if (u === 'CHARACTER' && up(d[i + 1]) === 'SET') { i += 2; continue; }
                if (u === 'COLLATE' || u === 'COMMENT') { i++; continue; }
                if (u === 'ON' && up(d[i + 1]) === 'UPDATE' && up(d[i + 2]).indexOf('CURRENT_') === 0) { i += 2; continue; }
                if ((u === 'ENUM' || u === 'SET') && d[i + 1] === '(') { c.push('TEXT'); i = close(d, i + 1); continue; }
                c.push(d[i]);
            }
            keep.push({ name: bare(d[0]), t: c });
        });
        if (auto !== null) keep.forEach(function (k) {
            var inline = /PRIMARY KEY/i.test(k.t.join(' '));
            if (k.name === auto && (inline || (pk.length === 1 && pk[0] === auto))) {
                k.t = [k.t[0], 'INTEGER', 'PRIMARY', 'KEY', 'AUTOINCREMENT'];
                keep = keep.filter(function (x) { return !x.pk; });
            }
            else if (k.name === auto) k.t = k.t.concat(['NOT', 'NULL', 'AUTOINCREMENT']);   // AUTO_INCREMENT trên cột không phải khoá chính đơn (vd. khoá chính ghép)
        });
        var tail = [];      // PARTITION BY … được giữ lại cho engine; các tuỳ chọn bảng khác (ENGINE=…, CHARSET=…) bỏ qua
        for (var q = end + 1; q < t.length; q++) if (up(t[q]) === 'PARTITION') { tail = t.slice(q); break; }
        return join(t.slice(0, open)) + ' ( ' + keep.map(function (k) { return join(functions(k.t)); }).join(' , ') + ' )' + (tail.length ? ' ' + join(functions(tail)) : '');
    }

    // Một câu lệnh MySQL (token) → câu lệnh cho engine ('' = bỏ qua)
    function translateOne(all, schemas) {
        var t = [];
        for (var i = 0; i < all.length; i++) {      // bỏ tiền tố tên database: nw.bang → bang
            if (all[i + 1] === '.' && schemas[bare(all[i]).toLowerCase()]) { i++; continue; }
            var w = up(all[i]);
            if (all[i] === '/') t.push('*', '1.0', '/');            // MySQL: 7/2 = 3.5
            else if (w === 'DIV') t.push('/');
            else t.push(all[i]);
        }
        var a = up(t[0]), b = up(t[1]);
        if (a === 'USE' || a === 'LOCK' || a === 'UNLOCK' || a === 'FLUSH') return '';
        if ((a === 'CREATE' || a === 'DROP') && (b === 'DATABASE' || b === 'SCHEMA')) return '';
        if (a === 'ALTER' && /^(DISABLE|ENABLE)$/.test(up(t[3])) && up(t[4]) === 'KEYS') return '';
        if (a === 'START' && b === 'TRANSACTION') return 'BEGIN';
        if (a === 'TRUNCATE') return 'DELETE FROM ' + join(t.slice(b === 'TABLE' ? 2 : 1));
        if (a === 'SHOW' && b === 'TABLES') return { show: 'tables' };
        if (a === 'SHOW' && b === 'TRIGGERS') return { show: 'triggers' };
        if (a === 'SHOW' && (b === 'PROCEDURE' || b === 'FUNCTION') && up(t[2]) === 'STATUS') return { show: b === 'PROCEDURE' ? 'procs' : 'funcs' };
        if (a === 'DESCRIBE' || a === 'DESC') return 'PRAGMA table_info ( ' + t[1] + ' )';
        if (a === 'INSERT' && b === 'IGNORE') t.splice(1, 1, 'OR', 'IGNORE');
        if (a === 'CREATE' && (b === 'TABLE' || b === 'TEMPORARY') && t.indexOf('(') > 0 && !/\b(SELECT|LIKE)\b/i.test(join(t.slice(0, t.indexOf('('))))) return createTable(t);
        return join(functions(t));
    }
    function schemaNames(list) {
        var schemas = {};
        list.forEach(function (t) {
            var a = up(t[0]), b = up(t[1]);
            if (a === 'USE') schemas[bare(t[1]).toLowerCase()] = 1;
            if ((a === 'CREATE' || a === 'DROP') && (b === 'DATABASE' || b === 'SCHEMA')) schemas[bare(t[/^IF$/i.test(t[2]) ? (up(t[3]) === 'NOT' ? 5 : 4) : 2]).toLowerCase()] = 1;
        });
        return schemas;
    }
    // MySQL → danh sách câu lệnh cho engine (dùng cho câu SQL thường)
    function translate(src) {
        var list = statements(src), schemas = schemaNames(list);
        return list.map(function (t) { return up(t[0]) === 'SET' ? '' : translateOne(t, schemas); });
    }

    function runMysql(src, emit) {
        var list = statements(src);
        var session = root.SqlRoutines.session({ translate: translateOne, statements: statements, schemas: schemaNames(list), emit: emit, extraSteps: list.length });
        for (var i = 0; i < list.length; i++) {
            try { session.tick(); session.run(list[i]); }
            catch (e) { throw new Error('Câu lệnh ' + (i + 1) + ': ' + (e.message || e)); }
        }
        session.tick();
    }

    var sqlite = null;
    function loadSqlite() {
        if (!sqlite) sqlite = new Promise(function (ok, no) {
            var s = document.createElement('script');
            s.src = '/vendor/sqljs/sql-wasm.js';
            s.onload = function () { root.initSqlJs({ locateFile: function (f) { return '/vendor/sqljs/' + f; } }).then(ok, no); };
            s.onerror = function () { no(new Error('Không tải được SQLite, hãy thử lại.')); };
            document.head.appendChild(s);
        }).catch(function (e) { sqlite = null; throw e; });
        return sqlite;
    }
    function runSqlite(SQL, src, emit) {
        var db = new SQL.Database();
        try {
            var it = db.iterateStatements(src), step;
            while (!(step = it.next()).done) {
                var st = step.value, cols = st.getColumnNames(), rows = [];
                while (st.step()) rows.push(st.get());
                if (cols.length) emit([{ columns: cols, values: rows }]);
            }
        } finally { db.close(); }
    }

    // cùng dạng gọi với SourceJs.run
    function run(engine, opts) {
        var start, count = 0;
        function emit(rs) { if (rs.length) { count += rs.length; opts.log(root.SqlJs.format(rs), undefined, { sql: rs }); } }
        function done(err) {
            if (err) opts.log('SQL Error: ' + err + '\n', 'err');
            else if (!count) opts.log('SQL thực thi xong.\n');
            opts.done({ ok: !err, error: err || null, durationMs: performance.now() - start });
        }
        function go(fn) { start = performance.now(); try { fn(); } catch (e) { return done(e.message || String(e)); } done(); }
        if (engine !== 'sqlite') return go(function () { runMysql(opts.source, emit); });
        loadSqlite().then(function (SQL) { go(function () { runSqlite(SQL, opts.source, emit); }); }, function (e) { start = performance.now(); done(e.message); });
    }

    root.SqlEngines = { run: run, translate: translate, statements: statements, runSqlite: runSqlite };
})(typeof window !== 'undefined' ? window : globalThis);
