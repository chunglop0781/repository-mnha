// public/js/sqlEngines.js — chọn chương trình chạy SQL:
//   'mysql'  : cú pháp MySQL Workbench, chuyển sang engine MNHA (SqlJs, database được lưu ở codes/sql-db)
//   'sqlite' : SQLite thật (sql.js WebAssembly), mỗi lần chạy bắt đầu từ database trống
(function (root) {
    'use strict';
    var RE = /(\s+|--(?=\s|$)[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\[\s\S]|''|[^'\\])*'|"(?:\\[\s\S]|""|[^"\\])*")|(`(?:``|[^`])*`)|([A-Za-z_\u0080-\uffff@$][\w\u0080-\uffff@$]*|\d+(?:\.\d+)?)|(<=>|<>|<=|>=|!=|\|\||&&|[\s\S])/g;
    var ESC = { n: '\n', t: '\t', r: '\r', '0': '', Z: '' };

    // Tách thành từng câu lệnh (mảng token), bỏ chú thích, đổi chuỗi kiểu MySQL sang kiểu chuẩn
    function statements(src) {
        if (/^\s*DELIMITER\b/im.test(src)) throw new Error('Chưa hỗ trợ DELIMITER / thủ tục lưu sẵn (stored procedure, trigger).');
        var out = [], cur = [], m;
        RE.lastIndex = 0;
        while ((m = RE.exec(src))) {
            if (m[1]) continue;
            if (m[2]) {
                var q = m[2][0], body = m[2].slice(1, -1).replace(/\\([\s\S])|''|""/g, function (x, c) {
                    if (c === undefined) return x[0] === q ? q : x;
                    return c === '%' || c === '_' ? '\\' + c : (ESC.hasOwnProperty(c) ? ESC[c] : c);
                });
                cur.push("'" + body.replace(/'/g, "''") + "'");
            } else if (m[5] === ';') { if (cur.length) out.push(cur); cur = []; }
            else cur.push(m[0]);
        }
        if (cur.length) out.push(cur);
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
            if (t[i + 1] !== '(') { out.push(t[i]); continue; }
            var end = close(t, i + 1), args = split(t.slice(i + 2, end)).map(function (a) { return join(functions(a)); }), r = null;
            if (name === 'CONCAT') r = '( ' + args.join(' || ') + ' )';
            else if (name === 'IF') r = 'IIF ( ' + args.join(' , ') + ' )';
            else if (name === 'NOW') r = "datetime ( 'now' , 'localtime' )";
            else if (name === 'CURDATE') r = "date ( 'now' , 'localtime' )";
            else if (name === 'YEAR' || name === 'MONTH' || name === 'DAY') r = "CAST ( strftime ( '%" + { YEAR: 'Y', MONTH: 'm', DAY: 'd' }[name] + "' , " + args[0] + ' ) AS INTEGER )';
            else if (name === 'LEFT' && args.length === 2) r = 'substr ( ' + args[0] + ' , 1 , ' + args[1] + ' )';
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
            if (w === 'KEY' || w === 'INDEX' || w === 'FULLTEXT' || w === 'SPATIAL' || w === 'FOREIGN') return;   // engine không kiểm tra khoá ngoại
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
        });
        return join(t.slice(0, open)) + ' ( ' + keep.map(function (k) { return join(functions(k.t)); }).join(' , ') + ' )';
    }

    // MySQL → danh sách câu lệnh cho engine ('' = bỏ qua; {show}/{describe} = xử lý riêng)
    function translate(src) {
        var list = statements(src), schemas = {};
        list.forEach(function (t) {
            var a = up(t[0]), b = up(t[1]);
            if (a === 'USE') schemas[bare(t[1]).toLowerCase()] = 1;
            if ((a === 'CREATE' || a === 'DROP') && (b === 'DATABASE' || b === 'SCHEMA')) schemas[bare(t[/^IF$/i.test(t[2]) ? (up(t[3]) === 'NOT' ? 5 : 4) : 2]).toLowerCase()] = 1;
        });
        return list.map(function (all) {
            var t = [];
            for (var i = 0; i < all.length; i++) {      // bỏ tiền tố tên database: nw.bang → bang
                if (all[i + 1] === '.' && schemas[bare(all[i]).toLowerCase()]) { i++; continue; }
                t.push(all[i]);
            }
            var a = up(t[0]), b = up(t[1]);
            if (a === 'SET' || a === 'USE' || a === 'LOCK' || a === 'UNLOCK' || a === 'FLUSH') return '';
            if ((a === 'CREATE' || a === 'DROP') && (b === 'DATABASE' || b === 'SCHEMA')) return '';
            if (a === 'ALTER' && /^(DISABLE|ENABLE)$/.test(up(t[3])) && up(t[4]) === 'KEYS') return '';
            if (a === 'START' && b === 'TRANSACTION') return 'BEGIN';
            if (a === 'TRUNCATE') return 'DELETE FROM ' + join(t.slice(b === 'TABLE' ? 2 : 1));
            if (a === 'SHOW' && b === 'TABLES') return { show: true };
            if (a === 'DESCRIBE' || a === 'DESC') return 'PRAGMA table_info ( ' + t[1] + ' )';
            if (a === 'INSERT' && b === 'IGNORE') t.splice(1, 1, 'OR', 'IGNORE');
            if (a === 'CREATE' && (b === 'TABLE' || b === 'TEMPORARY') && t.indexOf('(') > 0 && !/\b(SELECT|LIKE)\b/i.test(join(t.slice(0, t.indexOf('('))))) return createTable(t);
            return join(functions(t));
        });
    }

    function runMysql(src, emit) {
        var list = translate(src);
        for (var i = 0; i < list.length; i++) {
            var s = list[i];
            if (s === '') continue;
            try {
                if (s.show) {
                    var state = JSON.parse(root.SqlJs.exportState());
                    emit([{ columns: ['Tables'], values: Object.keys(state.tables).map(function (k) { return [state.tables[k].name || k]; }) }]);
                } else emit(root.SqlJs.execute(s));
            } catch (e) { throw new Error('Câu lệnh ' + (i + 1) + ': ' + (e.message || e)); }
        }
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

    root.SqlEngines = { run: run, translate: translate, runSqlite: runSqlite };
})(typeof window !== 'undefined' ? window : globalThis);
