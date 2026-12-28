// public/js/sqlEngines.js — chọn chương trình chạy SQL:
//   'mysql'  : cú pháp MySQL Workbench, chuyển sang engine MNHA (SqlJs, database được lưu ở codes/sql-db)
//   'sqlite' : SQLite thật (sql.js WebAssembly), dùng và lưu chung database codes/sql-db (xem sqliteStore.js)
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
        var out = [], cur = [], curPos = [], m, delim = ';', depth = 0, routine = false;
        // cur.pos = [bắt đầu, kết thúc] của từng token trong script gốc, cur.src = script gốc (để báo lỗi MySQL "near '...' at line N")
        function flush() { if (cur.length) { cur.pos = curPos; cur.src = src; out.push(cur); } cur = []; curPos = []; depth = 0; routine = false; }
        function add(tok, at, len) { cur.push(tok); curPos.push([at, at + len]); }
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
            if (m[2]) { add(normalize(m[2]), m.index, m[0].length); continue; }
            var u = tok.toUpperCase();
            if (tok === ';' && delim === ';') { if (depth > 0) add(tok, m.index, 1); else flush(); continue; }
            if (/^(PROCEDURE|FUNCTION|TRIGGER|EVENT)$/.test(u) && !depth && String(cur[0]).toUpperCase() === 'CREATE') routine = true;
            if (routine) {
                if (u === 'BEGIN' || u === 'CASE') { if (String(cur[cur.length - 1]).toUpperCase() !== 'END') depth++; }
                else if (u === 'END' && !/^\s*(IF|WHILE|LOOP|REPEAT)\b/i.test(src.slice(re.lastIndex, re.lastIndex + 40))) depth--;   // END IF/WHILE/... không đóng BEGIN
            }
            add(tok, m.index, tok.length);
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
            else if (name === 'YEAR' || name === 'MONTH' || name === 'DAY') r = "CAST ( strftime ( '%" + { YEAR: 'Y', MONTH: 'm', DAY: 'd' }[name] + "' , " + args[0] + ' ) AS SIGNED )';   // SIGNED (không phải INTEGER): kiểm tra CAST kiểu MySQL của engine chỉ nhận kiểu của MySQL
            else if (name === 'LEFT' && args.length === 2) r = 'substr ( ' + args[0] + ' , 1 , ' + args[1] + ' )';
            else if (/^(DATE_ADD|DATE_SUB|ADDDATE|SUBDATE)$/.test(name) && args.length === 2) {
                var iv = /^INTERVAL ([\s\S]+) (\w+)$/i.exec(args[1]);
                if (iv) r = (/SUB/.test(name) ? 'date_sub' : 'date_add') + ' ( ' + args[0] + ' , ' + iv[1] + " , '" + iv[2].toUpperCase() + "' )";
            }
            else if (name === 'TIMESTAMPDIFF' && args.length === 3) r = "timestampdiff ( '" + args[0].toUpperCase() + "' , " + args[1] + ' , ' + args[2] + ' )';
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

    // ENUM('a','b') / SET(...) → một từ ENUM__<hex> mang danh sách giá trị (engine kiểm tra → 1265)
    function encEnum(kind, toks) {
        var vals = toks.filter(function (x) { return x !== ','; }).map(function (x) { return String(x).replace(/^'|'$/g, '').replace(/''/g, "'"); });
        return kind + '__' + encodeURIComponent(JSON.stringify(vals)).replace(/%([0-9A-F]{2})|(.)/g, function (m, h, ch) { return h ? h.toLowerCase() : ch.charCodeAt(0).toString(16).padStart(2, '0'); });
    }
    function decEnum(ty) { var m = /^(ENUM|SET)__([0-9a-f]*)$/i.exec(String(ty || '')); if (!m) return null; return m[1].toLowerCase() + '(' + JSON.parse(decodeURIComponent(m[2].replace(/(..)/g, '%$1'))).map(function (x) { return "'" + x.replace(/'/g, "''") + "'"; }).join(',') + ')'; }
    // trong ALTER: ENUM ( ... ) → ENUM__hex, bỏ UNSIGNED
    function alterTypes(t) {
        var out = [];
        for (var i = 0; i < t.length; i++) {
            var u = up(t[i]);
            if ((u === 'ENUM' || u === 'SET') && t[i + 1] === '(' && up(t[0]) === 'ALTER') { var e = close(t, i + 1); out.push(encEnum(u, t.slice(i + 2, e))); i = e; continue; }
            out.push(t[i]);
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
                if ((u === 'ENUM' || u === 'SET') && d[i + 1] === '(') { c.push(encEnum(u, d.slice(i + 2, close(d, i + 1)))); i = close(d, i + 1); continue; }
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

    // INSERT ... ON DUPLICATE KEY UPDATE a = VALUES(a), b = b + 1  →  ON CONFLICT DO UPDATE SET a = excluded.a, b = b + 1
    // (cũng hiểu dạng MySQL 8: INSERT ... VALUES (...) AS new ON DUPLICATE KEY UPDATE a = new.a)
    function onDuplicate(t) {
        var d = 0, at = -1, i;
        for (i = 0; i < t.length - 3; i++) {
            if (t[i] === '(') d++; else if (t[i] === ')') d--;
            else if (!d && up(t[i]) === 'ON' && up(t[i + 1]) === 'DUPLICATE' && up(t[i + 2]) === 'KEY' && up(t[i + 3]) === 'UPDATE') { at = i; break; }
        }
        if (at < 0) return t;
        var head = t.slice(0, at), alias = null, tail = t.slice(at + 4), out = [];
        if (up(head[head.length - 2]) === 'AS' && head[head.length - 3] === ')') { alias = bare(head[head.length - 1]).toLowerCase(); head = head.slice(0, -2); }
        for (i = 0; i < tail.length; i++) {
            if (up(tail[i]) === 'VALUES' && tail[i + 1] === '(' && tail[i + 3] === ')') { out.push('excluded', '.', tail[i + 2]); i += 3; continue; }
            if (alias && bare(tail[i]).toLowerCase() === alias && tail[i + 1] === '.') { out.push('excluded'); continue; }
            out.push(tail[i]);
        }
        return head.concat(['ON', 'CONFLICT', 'DO', 'UPDATE', 'SET'], out);
    }
    // Tên cột kết quả như MySQL: đúng đoạn người dùng gõ (count(e.id) không thành "count ( e . id )").
    // Engine chỉ thấy các token đã ghép lại, nên đặt chú thích /*@n:tên*/ trước mỗi mục của danh sách SELECT.
    var SEL_MOD = /^(DISTINCT|DISTINCTROW|ALL|HIGH_PRIORITY|SQL_SMALL_RESULT|SQL_BIG_RESULT|SQL_BUFFER_RESULT|SQL_NO_CACHE|SQL_CALC_FOUND_ROWS)$/;
    var SEL_END = /^(FROM|WHERE|GROUP|HAVING|ORDER|LIMIT|UNION|INTERSECT|EXCEPT|INTO|WINDOW|FOR)$/;
    // không còn vị trí gốc (thân procedure/trigger): ghép token gọn, không chèn dấu cách quanh ngoặc và dấu chấm
    function compact(t) {
        return t.reduce(function (s, x, i) {
            var p = t[i - 1], tight = !i || x === ')' || x === ',' || x === '.' || p === '(' || p === '.' || p === '@' ||
                (x === '(' && /^[\w@]+$/.test(p) && !/^(IN|AND|OR|NOT|EXISTS|SELECT|THEN|ELSE|WHEN|ON)$/i.test(p));
            return s + (tight ? '' : ' ') + x;
        }, '');
    }
    function columnNames(t) {
        var marks = {};
        if (t.indexOf("'") >= 0 || t.indexOf('"') >= 0 || t.indexOf('`') >= 0) return marks;   // thiếu dấu đóng chuỗi: giữ nguyên để báo lỗi 1064
        for (var i = 0; i < t.length; i++) {
            if (up(t[i]) !== 'SELECT') continue;
            var j = i + 1;
            while (SEL_MOD.test(up(t[j]))) j++;
            for (var start = j, d = 0; j <= t.length; j++) {
                var x = t[j];
                if (x === '(') d++;
                var end = x === undefined || (!d && (x === ')' || x === ';' || SEL_END.test(up(x))));
                if (x === ')') d--;
                if (!end && !(x === ',' && d === 0)) continue;
                if (j > start && !/^\/\*@n:/.test(t[start - 1])) {
                    var name = t.pos && t.pos[start] && t.pos[j - 1] ? t.src.slice(t.pos[start][0], t.pos[j - 1][1]) : compact(t.slice(start, j));
                    if (j === start + 1 && t[start].charAt(0) === "'") name = t[start].slice(1, -1).replace(/''/g, "'");   // SELECT 'abc' → cột abc
                    marks[start] = '/*@n:' + encodeURIComponent(name).replace(/\*/g, '%2A').replace(/'/g, '%27') + '*/';
                }
                if (end) break;
                start = j + 1;
            }
        }
        return marks;
    }
    // Một câu lệnh MySQL (token) → câu lệnh cho engine ('' = bỏ qua)
    function translateOne(all, schemas) {
        var t = [], marks = columnNames(all.raw || all);
        for (var i = 0; i < all.length; i++) {      // bỏ tiền tố tên database: nw.bang → bang
            if (marks[i]) t.push(marks[i]);
            if (all[i + 1] === '.' && all[i + 2] !== undefined && schemas[bare(all[i]).toLowerCase()]) { i++; continue; }
            var w = up(all[i]);
            if (all[i] === '/') t.push('*', '1.0', '/');            // MySQL: 7/2 = 3.5
            else if (w === 'DIV') t.push('/');
            else t.push(all[i]);
        }
        var a = up(t[0]), b = up(t[1]);
        if (a === 'SHOW' && (b === 'DATABASES' || b === 'SCHEMAS')) return { show: 'databases' };
        if (a === 'SHOW' && b === 'CREATE' && up(t[2]) === 'TABLE') return { rows: [{ columns: ['Table', 'Create Table'], values: [showCreate(t[3])] }] };
        if (a === 'SHOW' && /^(COLUMNS|FIELDS)$/.test(b)) return { rows: [{ columns: ['Field', 'Type', 'Null', 'Key', 'Default', 'Extra'], values: showColumns(t[3]) }] };
        if (a === 'SHOW' && /^(INDEX|INDEXES|KEYS)$/.test(b)) { tableOf(t[3]); return { rows: [{ columns: ['Table', 'Non_unique', 'Key_name', 'Seq_in_index', 'Column_name'], values: [] }] }; }
        if (a === 'CREATE' && b === 'TABLE' && /^LIKE$/i.test(t[t.length - 2])) return createLike(t);
        if (a === 'DROP' && b === 'INDEX' && up(t[3]) === 'ON') t = t.slice(0, 3);
        if (a === 'RENAME' && b === 'TABLE') {      // RENAME TABLE a TO b [, c TO d] → ALTER TABLE a RENAME TO b ; ...
            return split(t.slice(2)).map(function (p) { if (p.length !== 3 || up(p[1]) !== 'TO') throw new Error('Cú pháp: RENAME TABLE a TO b'); return 'ALTER TABLE ' + p[0] + ' RENAME TO ' + p[2]; }).join(' ; ');
        }
        if (a === 'USE' || a === 'LOCK' || a === 'UNLOCK' || a === 'FLUSH') return '';
        if ((a === 'CREATE' || a === 'DROP') && (b === 'DATABASE' || b === 'SCHEMA')) return '';
        if (a === 'ALTER' && /^(DISABLE|ENABLE)$/.test(up(t[3])) && up(t[4]) === 'KEYS') return '';
        if (a === 'START' && b === 'TRANSACTION') return 'BEGIN';
        if (a === 'TRUNCATE') return 'DELETE FROM ' + join(t.slice(b === 'TABLE' ? 2 : 1));
        if (a === 'SHOW' && b === 'TABLES') return { show: 'tables' };
        if (a === 'SHOW' && b === 'TRIGGERS') return { show: 'triggers' };
        if (a === 'SHOW' && (b === 'PROCEDURE' || b === 'FUNCTION') && up(t[2]) === 'STATUS') return { show: b === 'PROCEDURE' ? 'procs' : 'funcs' };
        if (a === 'EXPLAIN' || a === 'DESCRIBE' || a === 'DESC') {
            // EXPLAIN <câu lệnh> → kế hoạch thực thi (không chạy câu lệnh); EXPLAIN <bảng> = DESCRIBE
            if (!/^(SELECT|WITH|INSERT|REPLACE|UPDATE|DELETE|FORMAT|ANALYZE|\()$/.test(b)) return 'PRAGMA table_info ( ' + t[1] + ' )';
            var k = 1;
            if (b === 'FORMAT' && t[2] === '=') k = 4;
            if (b === 'ANALYZE') return 'EXPLAIN ' + join(t.slice(1));
            return join(['EXPLAIN'].concat(t.slice(1, k), [translateOne(t.slice(k), schemas)]));
        }
        if (a === 'ALTER') t = alterTypes(t);
        if (a === 'INSERT' && b === 'IGNORE') t.splice(1, 1, 'OR', 'IGNORE');
        if (a === 'INSERT' || a === 'REPLACE') t = onDuplicate(t);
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

    // ───── danh sách database (USE / CREATE DATABASE / DROP DATABASE / SHOW DATABASES) ─────
    // Tên database lưu cùng state (SqlJs.routines('dbs'): tên thường → tên gốc | 0 = đã DROP). "mnha" và 4 database hệ thống luôn có.
    // State cũ (đã có bảng nhưng chưa ghi danh sách) → "legacy": USE tên lạ không báo 1049 mà ghi danh luôn.
    var DEFAULT_DB = 'mnha', SYS_DB = ['information_schema', 'mysql', 'performance_schema', 'sys'];
    function myErr(errno, state, msg) { var e = new Error(msg); e.my = { errno: errno, state: state, msg: msg }; return e; }
    function dbRegistry() {
        var legacy = !!(root.SqlJs.legacyDbs && root.SqlJs.legacyDbs()), store = root.SqlJs.routines('dbs');
        function has(n, strict) {
            var k = String(n).toLowerCase();
            if (SYS_DB.indexOf(k) >= 0) return true;
            if (k in store) return !!store[k];
            if (k === DEFAULT_DB) return true;
            if (legacy && !strict) { store[k] = String(n); return true; }
            return false;
        }
        function names() {
            var all = {};
            SYS_DB.forEach(function (n) { all[n] = n; });
            if (store[DEFAULT_DB] !== 0) all[DEFAULT_DB] = DEFAULT_DB;
            Object.keys(store).forEach(function (k) { if (store[k]) all[k] = String(store[k]); else delete all[k]; });
            return Object.keys(all).sort().map(function (k) { return all[k]; });
        }
        return { has: has, names: names, store: store };
    }
    var FROM_FN = /^(EXTRACT|TRIM|SUBSTRING|SUBSTR)$/;
    // db.bang đứng sau FROM / JOIN / INTO / UPDATE / TABLE mà db không có → 1049
    function unknownQualified(t, reg) {
        var stack = [], i;
        for (i = 0; i < t.length; i++) {
            if (t[i] === '(') stack.push(up(t[i - 1]));
            else if (t[i] === ')') stack.pop();
            else if (/^(FROM|JOIN|INTO|UPDATE|TABLE)$/.test(up(t[i])) && t[i + 2] === '.' && t[i + 3] !== undefined && t[i + 3] !== '*') {
                if (up(t[i]) === 'FROM' && FROM_FN.test(stack[stack.length - 1] || '')) continue;       // EXTRACT(YEAR FROM d.ngay) là cột
                if (!/^[`\w]/.test(String(t[i + 1]))) continue;
                if (!reg.has(bare(t[i + 1]))) return bare(t[i + 1]);
            }
        }
        return null;
    }
    // câu lệnh cần một database đang được chọn?
    function needsDb(t) {
        var a = up(t[0]), b = up(t[1]), i;
        if (a === 'EXPLAIN') { var k = b === 'FORMAT' ? 4 : 1; return needsDb(t.slice(k)); }
        if (a === 'SELECT' || a === 'WITH') { for (i = 0; i < t.length; i++) if (up(t[i]) === 'FROM' && t[i + 2] !== '.') return true; return false; }
        if (/^(INSERT|REPLACE|UPDATE|DELETE|TRUNCATE|DESCRIBE|DESC|RENAME)$/.test(a)) return t.indexOf('.') < 0;
        if (a === 'SHOW' && /^(TABLES|COLUMNS|INDEX|CREATE|TRIGGERS)$/.test(b)) return true;
        if (a === 'CREATE' || a === 'ALTER' || a === 'DROP') return /^(TABLE|TEMPORARY|VIEW|INDEX|UNIQUE|PROCEDURE|FUNCTION|TRIGGER|EVENT|OR)$/.test(b) && t.indexOf('.') < 0;
        return false;
    }
    // trả về true nếu là lệnh database và đã xử lý xong
    function dbStatement(t, reg, cur) {
        var a = up(t[0]), b = up(t[1]), k;
        function name(i) { var n = t[i]; if (n === undefined || /^[;,()]$/.test(n)) throw syntaxAt(i); return bare(n); }
        if (a === 'USE') {
            var n = name(1);
            if (!reg.has(n)) throw myErr(1049, '42000', "Unknown database '" + n + "'");
            cur.name = (n.toLowerCase() === DEFAULT_DB ? DEFAULT_DB : (reg.store[n.toLowerCase()] ? String(reg.store[n.toLowerCase()]) : n));
            return true;
        }
        if ((a === 'CREATE' || a === 'DROP') && (b === 'DATABASE' || b === 'SCHEMA')) {
            var i = 2, ifx = false;
            if (up(t[i]) === 'IF') { if (a === 'CREATE') { if (up(t[i + 1]) !== 'NOT' || up(t[i + 2]) !== 'EXISTS') throw syntaxAt(i + 1); i += 3; } else { if (up(t[i + 1]) !== 'EXISTS') throw syntaxAt(i + 1); i += 2; } ifx = true; }
            var nm = name(i); k = nm.toLowerCase();
            if (nm.length > 64) throw myErr(1102, '42000', "Incorrect database name '" + nm + "'");
            if (a === 'CREATE') {
                if (reg.has(nm, true)) { if (ifx) return true; throw myErr(1007, 'HY000', "Can't create database '" + nm + "'; database exists"); }
                reg.store[k] = nm;
            } else {
                if (SYS_DB.indexOf(k) >= 0) throw myErr(1044, '42000', "Access denied for user 'root'@'%' to database '" + nm + "'");
                if (!reg.has(nm)) { if (ifx) return true; throw myErr(1008, 'HY000', "Can't drop database '" + nm + "'; database doesn't exist"); }
                reg.store[k] = 0;
                if (cur.name && cur.name.toLowerCase() === k) cur.name = null;       // MySQL: xoá database đang dùng → "No database selected"
            }
            return true;
        }
        return false;
    }

    // ───── kiểm tra tĩnh theo chữ MySQL (trước khi gửi cho engine) ─────
    function syntaxAt(i) { var e = new Error('Cú pháp'); e.at = i; return e; }
    var INT_T = /^(TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT)$/, NUM_T = /^(DECIMAL|NUMERIC|DEC|FIXED|FLOAT|DOUBLE|REAL)$/, TXT_T = /^(TINYTEXT|TEXT|MEDIUMTEXT|LONGTEXT|TINYBLOB|BLOB|MEDIUMBLOB|LONGBLOB|JSON|GEOMETRY)$/, DT_T = /^(DATE|DATETIME|TIMESTAMP)$/;
    function tooLong(n) { return bare(n).length > 64; }
    var CHK_SKIP = /^(AND|OR|NOT|IN|IS|NULL|LIKE|BETWEEN|TRUE|FALSE|REGEXP|RLIKE|XOR|DIV|MOD|CASE|WHEN|THEN|ELSE|END|AS|CAST|INTERVAL|ASC|DESC|CURRENT_DATE|CURRENT_TIMESTAMP|SIGNED|UNSIGNED|CHAR|DATE|DECIMAL|BINARY)$/;
    // CREATE TABLE: 1059 · 1064 (VARCHAR không độ dài) · 1074 · 1067 · 1101 · 1068 · 1075 · 1063 · 1171 · 1072 · 3820 · FK: 1824/1822/3780/1239
    function ddlCheck(t, reg) {
        if (up(t[0]) !== 'CREATE') return;
        var kt = -1, i;
        for (i = 1; i < 4 && i < t.length; i++) if (up(t[i]) === 'TABLE') { kt = i; break; }
        if (kt < 0) return;
        var open = -1;
        for (i = kt + 1; i < t.length && i < kt + 8; i++) { if (t[i] === '(') { open = i; break; } if (/^(AS|LIKE|SELECT)$/.test(up(t[i]))) return; }
        if (open < 0) return;
        var tname = bare(t[open - 1]);
        if (tooLong(t[open - 1])) throw myErr(1059, '42000', "Identifier name '" + tname + "' is too long");
        var end = close(t, open), defs = [], st = open + 1, d = 0;
        for (i = open + 1; i <= end; i++) {
            if (t[i] === '(') d++; else if (t[i] === ')' && d) d--;
            else if ((t[i] === ',' && !d) || (i === end && t[i] === ')')) { if (i > st) defs.push({ s: st, t: t.slice(st, i) }); st = i + 1; }
        }
        var cols = {}, colList = [], pkCount = 0, autos = [], keyed = {}, tableChecks = 0, fks = [], pkCols = [];
        defs.forEach(function (df) {
            var k = df.t, w = up(k[0]);
            if (w === 'CONSTRAINT') k = k.slice(up(k[1]) === 'PRIMARY' || up(k[1]) === 'FOREIGN' || up(k[1]) === 'UNIQUE' || up(k[1]) === 'CHECK' ? 1 : 2), w = up(k[0]);
            if (/^(PRIMARY|UNIQUE|KEY|INDEX|FULLTEXT|SPATIAL|FOREIGN|CHECK)$/.test(w)) return;
            var cn = bare(k[0]);
            if (tooLong(k[0])) throw myErr(1059, '42000', "Identifier name '" + cn + "' is too long");
            cols[cn.toLowerCase()] = { name: cn, type: up(k[1]), rest: k };
            colList.push(cn);
        });
        defs.forEach(function (df) {
            var k = df.t, w = up(k[0]), cname = null;
            if (w === 'CONSTRAINT') { cname = bare(k[1]); k = k.slice(up(k[1]) === 'PRIMARY' || up(k[1]) === 'FOREIGN' || up(k[1]) === 'UNIQUE' || up(k[1]) === 'CHECK' ? 1 : 2); w = up(k[0]); }
            var absAt = df.s + (df.t.length - k.length);
            if (w === 'PRIMARY' || w === 'UNIQUE' || w === 'KEY' || w === 'INDEX' || w === 'FOREIGN') {
                var p = k.indexOf('('); if (p < 0) return;
                var kc = k.slice(p + 1, close(k, p)).filter(function (x) { return x !== ',' && !/^(ASC|DESC)$/i.test(x) && !/^\d+$/.test(x) && x !== '(' && x !== ')'; }).map(bare);
                kc.forEach(function (c) { if (!cols[c.toLowerCase()]) throw myErr(1072, '42000', "Key column '" + c + "' doesn't exist in table"); });
                if (w === 'PRIMARY') { pkCount++; kc.forEach(function (c) { pkCols.push(c.toLowerCase()); }); }
                if (w === 'PRIMARY' || w === 'UNIQUE' || w === 'KEY' || w === 'INDEX') { if (kc[0]) keyed[kc[0].toLowerCase()] = 1; }
                if (w === 'FOREIGN') fks.push({ name: cname, cols: kc, k: k });
                return;
            }
            if (w === 'CHECK') {
                tableChecks++;
                for (var x = 1; x < k.length; x++) {
                    var tx = String(k[x]);
                    if (!/^[A-Za-z_`]/.test(tx) || k[x + 1] === '(' || CHK_SKIP.test(tx.toUpperCase()) || k[x - 1] === '.') continue;
                    if (!cols[bare(tx).toLowerCase()]) throw myErr(3820, 'HY000', "Check constraint '" + (cname || tname + '_chk_' + tableChecks) + "' refers to non-existing column '" + bare(tx) + "'.");
                }
                return;
            }
            var c = cols[bare(k[0]).toLowerCase()], up_ = k.map(up), ty = c.type, j;
            // độ dài kiểu
            if (/^(VARCHAR|VARBINARY)$/.test(ty) && k[2] !== '(') throw syntaxAt(absAt + 2);
            if (/^(VARCHAR|CHAR)$/.test(ty) && k[2] === '(' && /^\d+$/.test(k[3])) {
                var maxLen = ty === 'CHAR' ? 255 : 16383;
                if (+k[3] > maxLen) throw myErr(1074, '42000', "Column length too big for column '" + c.name + "' (max = " + maxLen + '); use BLOB or TEXT instead');
            }
            var inlinePk = false, nullable = false, auto = up_.indexOf('AUTO_INCREMENT') >= 0;
            for (j = 2; j < k.length; j++) {
                if (up_[j] === 'PRIMARY' && up_[j + 1] === 'KEY') { inlinePk = true; pkCount++; pkCols.push(c.name.toLowerCase()); }
                if (up_[j] === 'NULL' && up_[j - 1] !== 'NOT') nullable = true;
                if (up_[j] === 'UNIQUE') keyed[c.name.toLowerCase()] = 1;
                if (up_[j] === 'CHECK' && k[j + 1] === '(') {
                    tableChecks++;
                    var ce = close(k, j + 1);
                    for (var x = j + 2; x < ce; x++) {
                        var tx = String(k[x]);
                        if (!/^[A-Za-z_`]/.test(tx) || k[x + 1] === '(' || CHK_SKIP.test(tx.toUpperCase()) || k[x - 1] === '.') continue;
                        if (!cols[bare(tx).toLowerCase()]) throw myErr(3820, 'HY000', "Check constraint '" + (up_[j - 2] === 'CONSTRAINT' ? bare(k[j - 1]) : tname + '_chk_' + tableChecks) + "' refers to non-existing column '" + bare(tx) + "'.");
                    }
                    j = ce;
                }
                if (up_[j] === 'DEFAULT') {
                    var dv = String(k[j + 1]);
                    if (TXT_T.test(ty) && dv !== '(') throw myErr(1101, '42000', "BLOB, TEXT, GEOMETRY or JSON column '" + c.name + "' can't have a default value");
                    if (dv[0] === "'") {
                        var body = dv.slice(1, -1);
                        if ((INT_T.test(ty) || NUM_T.test(ty)) && !/^\s*[-+]?(\d+(\.\d*)?|\.\d+)\s*$/.test(body)) throw myErr(1067, '42000', "Invalid default value for '" + c.name + "'");
                        var dm = /^(\d{4})-(\d\d)-(\d\d)( \d\d:\d\d:\d\d(\.\d+)?)?$/.exec(body);
                        if (DT_T.test(ty) && (!dm || +dm[2] < 1 || +dm[2] > 12 || +dm[3] < 1 || +dm[3] > 31)) throw myErr(1067, '42000', "Invalid default value for '" + c.name + "'");
                    }
                    if (INT_T.test(ty) && /^[A-Za-z]/.test(dv) && !/^(NULL|TRUE|FALSE)$/i.test(dv)) throw myErr(1067, '42000', "Invalid default value for '" + c.name + "'");
                }
            }
            if (auto) {
                if (!INT_T.test(ty) && !NUM_T.test(ty)) throw myErr(1063, '42000', "Incorrect column specifier for column '" + c.name + "'");
                autos.push(c.name.toLowerCase());
                if (inlinePk) keyed[c.name.toLowerCase()] = 1;
            }
            if (inlinePk && nullable) throw myErr(1171, '42000', 'All parts of a PRIMARY KEY must be NOT NULL; if you need NULL in a key, use UNIQUE instead');
        });
        if (pkCount > 1) throw myErr(1068, '42000', 'Multiple primary key defined');
        pkCols.forEach(function (c) { if (pkCount === 1 && cols[c] && cols[c].rest.map(up).indexOf('NULL') > 0 && up(cols[c].rest[cols[c].rest.map(up).indexOf('NULL') - 1]) !== 'NOT' && cols[c].rest.map(up).indexOf('PRIMARY') < 0) throw myErr(1171, '42000', 'All parts of a PRIMARY KEY must be NOT NULL; if you need NULL in a key, use UNIQUE instead'); });
        if (autos.length > 1 || (autos.length === 1 && !keyed[autos[0]] && pkCols.indexOf(autos[0]) !== 0)) throw myErr(1075, '42000', 'Incorrect table definition; there can be only one auto column and it must be defined as a key');
        // khoá ngoại: kiểm tra với các bảng đã có
        var st2 = null, ibfk = 0;
        fks.forEach(function (f) {
            ibfk++;
            var k = f.k, r = k.map(up).indexOf('REFERENCES'); if (r < 0) return;
            var pn = bare(k[r + 1]), pcols = [];
            if (k[r + 2] === '.') pn = bare(k[r + 3]), r += 2;
            if (k[r + 2] === '(') pcols = k.slice(r + 3, close(k, r + 2)).filter(function (x) { return x !== ','; }).map(bare);
            var fname = f.name || tname + '_ibfk_' + ibfk;
            f.cols.forEach(function (c) { if (!cols[c.toLowerCase()]) throw myErr(1072, '42000', "Key column '" + c + "' doesn't exist in table"); });
            var tabs = root.SqlJs.tableDefs ? root.SqlJs.tableDefs() : {}, par = pn.toLowerCase() === tname.toLowerCase() ? null : tabs[pn.toLowerCase()];
            if (pn.toLowerCase() !== tname.toLowerCase() && !par) throw myErr(1824, 'HY000', "Failed to open the referenced table '" + pn + "'");
            if (pcols.length && pcols.length !== f.cols.length) throw myErr(1239, 'HY000', "Incorrect foreign key definition for '" + fname + "': Key reference and table reference don't match");
            if (par) {
                var refs = pcols.length ? pcols : (par.pk || []);
                refs.forEach(function (rc, x) {
                    var pc = par.columns.filter(function (cc) { return cc.name.toLowerCase() === String(rc).toLowerCase(); })[0];
                    if (!pc) throw myErr(1822, 'HY000', "Failed to add the foreign key constraint. Missing column '" + rc + "' for constraint '" + fname + "' in the referenced table '" + par.name + "'");
                    var cc = cols[(f.cols[x] || '').toLowerCase()], fam = function (ty) { ty = up(ty).replace(/\(.*$/, '').split(' ')[0]; return INT_T.test(ty) || /^(INTEGER|BOOL|BOOLEAN)$/.test(ty) ? 'N' : NUM_T.test(ty) ? 'D' : /^(CHAR|VARCHAR|TEXT)$/.test(ty) ? 'S' : /^(DATE|DATETIME|TIMESTAMP|TIME)$/.test(ty) ? 'T' : ty; };
                    if (cc && fam(cc.type) !== fam(pc.type)) throw myErr(3780, 'HY000', "Referencing column '" + cc.name + "' and referenced column '" + pc.name + "' in foreign key constraint '" + fname + "' are incompatible.");
                });
            }
        });
    }
    // TRUNCATE bảng đang được bảng khác tham chiếu: 1701; TRUNCATE view: 1288 (engine báo)
    function truncCheck(t) {
        if (up(t[0]) !== 'TRUNCATE') return;
        var n = bare(t[up(t[1]) === 'TABLE' ? 2 : 1]).toLowerCase(), tabs = root.SqlJs.tableDefs ? root.SqlJs.tableDefs() : {}, k, f, i;
        for (k in tabs) for (i = 0, f = tabs[k].fks || []; i < f.length; i++) if (String(f[i].ref).toLowerCase() === n && k !== n) {
            var ch = tabs[k], fl = f[i], pn = tabs[n] ? tabs[n].name : n, refs = fl.refCols || (tabs[n] && tabs[n].pk) || [];
            throw myErr(1701, '42000', 'Cannot truncate a table referenced in a foreign key constraint (`{db}`.`' + ch.name + '`, CONSTRAINT `' + (fl.name || ch.name + '_ibfk_' + (i + 1)) + '` FOREIGN KEY (' + fl.cols.map(function (c) { return '`' + c + '`'; }).join(', ') + ') REFERENCES `' + pn + '` (' + refs.map(function (c) { return '`' + c + '`'; }).join(', ') + '))');
        }
    }

    // ───── biến hệ thống, ALTER, SHOW CREATE TABLE, CREATE TABLE LIKE ─────
    var SYSVAR = /^(version|version_comment|version_compile_os|version_compile_machine|hostname|port|datadir|basedir|socket|server_id|server_uuid|autocommit|sql_mode|sql_safe_updates|sql_select_limit|sql_big_selects|sql_warnings|sql_notes|sql_auto_is_null|sql_quote_show_create|sql_log_bin|foreign_key_checks|unique_checks|time_zone|system_time_zone|event_scheduler|read_only|super_read_only|lower_case_table_names|lc_time_names|lc_messages|default_storage_engine|default_tmp_storage_engine|default_week_format|div_precision_increment|group_concat_max_len|explicit_defaults_for_timestamp|transaction_isolation|tx_isolation|transaction_read_only|tx_read_only|identity|last_insert_id|insert_id|auto_increment_increment|auto_increment_offset|general_log|slow_query_log|long_query_time|local_infile|secure_file_priv|interactive_timeout|wait_timeout|init_connect|license|protocol_version|pseudo_thread_id|rand_seed1|rand_seed2|timestamp|profiling|big_tables|bulk_insert_buffer_size|join_buffer_size|sort_buffer_size|read_buffer_size|key_buffer_size|tmp_table_size|have_ssl|have_openssl|log_bin|collation_[a-z_]+|character_set_[a-z_]+|character_sets_dir|innodb_[a-z_]+|optimizer_[a-z_]+|net_[a-z_]+|max_[a-z_]+|min_[a-z_]+|binlog_[a-z_]+|cte_max_recursion_depth|performance_schema[a-z_]*|ssl_[a-z_]+|tls_[a-z_]+|sync_[a-z_]+|thread_[a-z_]+|table_[a-z_]+|query_[a-z_]+|log_[a-z_]+|slow_[a-z_]+|open_files_limit|connect_timeout|skip_[a-z_]+|session_track_[a-z_]+|updatable_views_with_limit|completion_type|concurrent_insert|delay_key_write|flush|flush_time|ft_[a-z_]+|keep_files_on_create|lock_wait_timeout|low_priority_updates|old_alter_table|preload_buffer_size|range_alloc_block_size|rbr_[a-z_]+|show_create_table_verbosity|use_secondary_engine|windowing_use_high_precision|information_schema_stats_expiry|regexp_[a-z_]+|histogram_generation_max_mem_size|default_collation_for_utf8mb4|resultset_metadata|require_row_format|admin_[a-z_]+|authentication_[a-z_]+|default_authentication_plugin|activate_all_roles_on_login|mandatory_roles|offline_mode|validate_password[a-z_.]*|gtid_[a-z_]+|enforce_gtid_consistency|expire_logs_days|binlog_expire_logs_seconds|disabled_storage_engines|external_user|proxy_user|warning_count|error_count|rand|unique_checks)$/i;
    function sysVarCheck(t) {
        var i, a = up(t[0]);
        for (i = 0; i < t.length; i++) {
            if (t[i] === '@' && t[i + 1] === '@' ) { var j = i + 2, n = bare(t[j]); if (/^(GLOBAL|SESSION|LOCAL|PERSIST|PERSIST_ONLY)$/i.test(n) && t[j + 1] === '.') n = bare(t[j + 2]); if (!SYSVAR.test(n)) throw myErr(1193, 'HY000', "Unknown system variable '" + n + "'"); }
            else if (/^@@/.test(String(t[i]))) { var m = String(t[i]).replace(/^@@(global\.|session\.|local\.|persist\.)?/i, ''); if (t[i + 1] === '.') m = bare(t[i + 2]); if (m && !SYSVAR.test(m)) throw myErr(1193, 'HY000', "Unknown system variable '" + m + "'"); }
        }
        if (a === 'SET') {
            var k = 1;
            if (/^(GLOBAL|SESSION|LOCAL|PERSIST|PERSIST_ONLY)$/i.test(t[1])) k = 2;
            else if (/^@@/.test(String(t[1]))) return;
            var nm = bare(t[k]);
            if (k === 2 && t[k + 1] === '=' && !SYSVAR.test(nm)) throw myErr(1193, 'HY000', "Unknown system variable '" + nm + "'");
        }
    }
    function tableOf(n, miss) { var tabs = root.SqlJs.tableDefs ? root.SqlJs.tableDefs() : {}, tb = tabs[bare(n).toLowerCase()]; if (!tb && miss !== false) throw myErr(1146, '42S02', "Table '{db}." + bare(n) + "' doesn't exist"); return tb; }
    // ALTER TABLE: 1068 · 1072 · 1054 · 1091 (các lỗi MySQL báo trước khi engine chạy)
    function alterCheck(t) {
        if (up(t[0]) !== 'ALTER' || up(t[1]) !== 'TABLE') return;
        var tb = tableOf(t[2], false); if (!tb) return;
        var cols = {}; tb.columns.forEach(function (c) { cols[c.name.toLowerCase()] = 1; });
        var w = up(t[3]), w2 = up(t[4]), i, kc;
        function list(at) { return t.slice(at + 1, close(t, at)).filter(function (x) { return x !== ',' && !/^(ASC|DESC)$/i.test(x) && !/^\d+$/.test(x) && x !== '(' && x !== ')'; }).map(bare); }
        if (w === 'ADD') {
            var k = 4, cn = null;
            if (w2 === 'CONSTRAINT') { k = up(t[5]) === 'PRIMARY' || up(t[5]) === 'UNIQUE' || up(t[5]) === 'FOREIGN' || up(t[5]) === 'CHECK' ? 5 : 6; }
            var kw = up(t[k]);
            if (kw === 'PRIMARY') {
                if (tb.pk && tb.pk.length) throw myErr(1068, '42000', 'Multiple primary key defined');
                kc = list(t.indexOf('(', k)); kc.forEach(function (c) { if (!cols[c.toLowerCase()]) throw myErr(1072, '42000', "Key column '" + c + "' doesn't exist in table"); });
            } else if (/^(UNIQUE|INDEX|KEY|FOREIGN)$/.test(kw)) {
                var p = t.indexOf('(', k); if (p > 0) list(p).forEach(function (c) { if (!cols[c.toLowerCase()]) throw myErr(1072, '42000', "Key column '" + c + "' doesn't exist in table"); });
            }
        } else if (w === 'DROP' && w2 === 'PRIMARY') {
            if (!tb.pk || !tb.pk.length) throw myErr(1091, '42000', "Can't DROP 'PRIMARY'; check that column/key exists");
        } else if ((w === 'MODIFY' || w === 'CHANGE') ) {
            var cc = bare(t[w2 === 'COLUMN' ? 5 : 4]);
            if (!cols[cc.toLowerCase()]) throw myErr(1054, '42S22', "Unknown column '" + cc + "' in '" + tb.name + "'");
        }
    }
    function myType(ty) {
        var x = String(ty || '').trim(), u = x.toUpperCase();
        if (decEnum(x)) return decEnum(x);
        if (!x || u === 'INTEGER') return 'int';
        return x.toLowerCase().replace(/\s*\(\s*/g, '(').replace(/\s*,\s*/g, ',').replace(/\s*\)/g, ')');
    }
    function colLine(c, tb) {
        c = Object.assign({}, c, { dflt: c.dflt === null || c.dflt === undefined ? c.dflt : String(c.dflt).trim() });
        var x = '  `' + c.name + '` ' + myType(c.type);
        var isPkAuto = c.ai || c.auto;
        if (c.notNull || c.primary || (tb.pk || []).some(function (p) { return String(p).toLowerCase() === c.name.toLowerCase(); })) x += ' NOT NULL';
        if (isPkAuto) x += ' AUTO_INCREMENT';
        else if (c.dflt !== null && c.dflt !== undefined) x += ' DEFAULT ' + (/^'.*'$|^-?\d/.test(String(c.dflt)) || /^\(/.test(String(c.dflt)) || /^(CURRENT_|NULL)/i.test(String(c.dflt)) ? c.dflt : "'" + c.dflt + "'");
        else if (!(c.notNull || c.primary)) x += ' DEFAULT NULL';
        return x;
    }
    function showCreate(n) {
        var tb = tableOf(n), lines = tb.columns.map(function (c) { return colLine(c, tb); });
        if (tb.pk && tb.pk.length) lines.push('  PRIMARY KEY (' + tb.pk.map(function (c) { return '`' + c + '`'; }).join(',') + ')');
        (tb.uniques || []).forEach(function (u) { lines.push('  UNIQUE KEY `' + u[0] + '` (' + u.map(function (c) { return '`' + c + '`'; }).join(',') + ')'); });
        tb.columns.forEach(function (c) { if (c.unique) lines.push('  UNIQUE KEY `' + c.name + '` (`' + c.name + '`)'); });
        (tb.fks || []).forEach(function (f, i) { lines.push('  CONSTRAINT `' + (f.name || tb.name + '_ibfk_' + (i + 1)) + '` FOREIGN KEY (' + f.cols.map(function (c) { return '`' + c + '`'; }).join(',') + ') REFERENCES `' + f.ref + '` (' + (f.refCols || (tableOf(f.ref, false) || {}).pk || []).map(function (c) { return '`' + c + '`'; }).join(',') + ')' + (f.onDelete && f.onDelete !== 'RESTRICT' ? ' ON DELETE ' + f.onDelete : '') + (f.onUpdate && f.onUpdate !== 'RESTRICT' ? ' ON UPDATE ' + f.onUpdate : '')); });
        return [tb.name, 'CREATE TABLE `' + tb.name + '` (\n' + lines.join(',\n') + '\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci'];
    }
    function showColumns(n) {
        var tb = tableOf(n), pk = (tb.pk || []).map(function (x) { return String(x).toLowerCase(); });
        return tb.columns.map(function (c) {
            var isPk = pk.indexOf(c.name.toLowerCase()) >= 0;
            return [c.name, myType(c.type), c.notNull || isPk ? 'NO' : 'YES', isPk ? 'PRI' : c.unique ? 'UNI' : '', c.dflt === null || c.dflt === undefined ? null : String(c.dflt).replace(/^'|'$/g, ''), c.ai || c.auto ? 'auto_increment' : ''];
        });
    }
    // CREATE TABLE a LIKE b → câu CREATE TABLE cho engine (sao chép cột, khoá chính, UNIQUE; không sao chép khoá ngoại như MySQL)
    function createLike(t) {
        var src = tableOf(t[t.length - 1]), parts = [];
        src.columns.forEach(function (c) {
            var x = c.name + (c.type ? ' ' + c.type : '');
            if (c.notNull && !(src.pk || []).some(function (p) { return String(p).toLowerCase() === c.name.toLowerCase(); })) x += ' NOT NULL';
            if (c.dflt !== null && c.dflt !== undefined) x += ' DEFAULT ' + c.dflt;
            if (c.unique) x += ' UNIQUE';
            parts.push(x);
        });
        if (src.pk && src.pk.length) parts.push('PRIMARY KEY ( ' + src.pk.join(' , ') + ' )');
        (src.uniques || []).forEach(function (u) { parts.push('UNIQUE ( ' + u.join(' , ') + ' )'); });
        var nm = t[up(t[2]) === 'IF' ? 5 : 2];
        return 'CREATE TABLE ' + (up(t[2]) === 'IF' ? 'IF NOT EXISTS ' : '') + nm + ' ( ' + parts.join(' , ') + ' )';
    }
    function extraCheck(t) {
        var a = up(t[0]), b = up(t[1]), i;
        sysVarCheck(t);
        if (a === 'LOAD' && b === 'DATA') throw myErr(1290, 'HY000', 'The MySQL server is running with the --secure-file-priv option so it cannot execute this statement');
        if (a === 'SELECT') for (i = 0; i < t.length - 1; i++) if (up(t[i]) === 'INTO' && /^(OUTFILE|DUMPFILE)$/.test(up(t[i + 1]))) throw myErr(1290, 'HY000', 'The MySQL server is running with the --secure-file-priv option so it cannot execute this statement');
        alterCheck(t);
    }

    // Lỗi được đổi sang dạng MySQL đầy đủ: ERROR 1064 (42000) at line 3: You have an error in your SQL syntax; ... (xem sqlErrors.js)
    function runMysql(src, emit) {
        var list = statements(src), sent = '', cur = { name: DEFAULT_DB }, reg = dbRegistry();
        var schemas = schemaNames(list);
        reg.names().forEach(function (n) { schemas[n.toLowerCase()] = 1; });
        var session = root.SqlRoutines.session({ translate: function (t, sc) { var r = translateOne(t, sc); if (typeof r === 'string') sent = r; return r; }, statements: statements, schemas: schemas, emit: emit, extraSteps: list.length, databases: function () { return reg.names(); } });
        if (root.SqlJs.setFullGroupBy) root.SqlJs.setFullGroupBy(true);
        try {
            for (var i = 0; i < list.length; i++) {
                try {
                    sent = '';
                    var t = list[i];
                    if (dbStatement(t, reg, cur)) { schemas[bare(t[/^IF$/i.test(t[2]) ? (up(t[3]) === 'NOT' ? 5 : 4) : (up(t[0]) === 'USE' ? 1 : 2)] || '').toLowerCase()] = 1; session.tick(); continue; }
                    var bad = unknownQualified(t, reg);
                    if (bad) throw myErr(1049, '42000', "Unknown database '" + bad + "'");
                    if (!cur.name && needsDb(t)) throw myErr(1046, '3D000', 'No database selected');
                    extraCheck(t); ddlCheck(t, reg); truncCheck(t);
                    session.tick(); session.run(t);
                }
                catch (e) {
                    if (/^cannot (commit|rollback) - no transaction is active$/.test(e && e.message)) continue;     // MySQL không báo lỗi khi COMMIT/ROLLBACK ngoài giao dịch
                    if (!root.SqlErrors) throw new Error('Câu lệnh ' + (i + 1) + ': ' + (e.message || e));
                    throw root.SqlErrors.wrap(e, { stmt: list[i], sql: sent, db: cur.name || '' });
                }
            }
            session.tick();
        } finally { if (root.SqlJs.setFullGroupBy) root.SqlJs.setFullGroupBy(false); }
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
    function runSqlite(SQL, src, emit, outside) {
        outside = outside || function (fn) { return fn(); };
        var db = new SQL.Database(), store = root.SqliteStore, ctx;
        try {
            if (store) ctx = outside(function () { return store.restore(db, root.SqlJs.exportState()); });      // database đã khôi phục (codes/sql-db), giống chế độ MySQL
            var it = db.iterateStatements(src), step;
            while (!(step = it.next()).done) {
                var st = step.value, cols = st.getColumnNames(), rows = [];
                while (st.step()) rows.push(st.get());
                if (cols.length) emit([{ columns: cols, values: rows }]);
            }
            if (store) outside(function () { root.SqlJs.importState(store.capture(db, ctx)); });          // chạy không lỗi mới ghi lại; trình soạn lưu như MySQL
        } finally { db.close(); }
    }


    // ───── SQL Server (SSMS / T-SQL): thông dịch ở tsqlEngine.js, truy vấn chạy trên SQLite (WASM) ─────
    function runMssql(SQL, src, emit, log, outside) {
        var reg = dbRegistry();
        var errors = root.TSql.run(SQL, src, {
            emit: emit,
            outside: outside,
            log: function (t, kind) { if (log) log(t, kind); },
            db: DEFAULT_DB,
            use: function (n) { if (!reg.has(n)) reg.store[n.toLowerCase()] = n; },
            create: function (n) { reg.store[n.toLowerCase()] = n; },
            drop: function (n) { reg.store[n.toLowerCase()] = 0; },
            hasDb: function (n) { n = String(n); return n.toLowerCase() === 'master' || !!reg.has(n); },
            databases: function () { return reg.names(); }
        });
        return errors;
    }

    // cùng dạng gọi với SourceJs.run
    function run(engine, opts) {
        // Thời gian chạy CHỈ tính phần xử lý câu lệnh: trừ phần nạp/ghi database và phần vẽ kết quả ra màn hình.
        var start, count = 0, skipped = 0;
        function outside(fn) { var t = performance.now(); try { return fn(); } finally { skipped += performance.now() - t; } }
        function elapsed() { return performance.now() - start - skipped; }
        function emit(rs) { if (rs.length) { count += rs.length; outside(function () { opts.log(root.SqlJs.format(rs), undefined, { sql: rs }); }); } }
        function done(err) {
            if (err) opts.log((engine === 'sqlite' ? 'SQL Error: ' : '') + err + '\n', 'err');
            else if (!count) opts.log('SQL thực thi xong.\n');
            opts.done({ ok: !err, error: err || null, durationMs: elapsed() });
        }
        function go(fn) { start = performance.now(); try { fn(); } catch (e) { return done(e.message || String(e)); } done(); }
        if (engine === 'mssql') return loadSqlite().then(function (SQL) {
            // lỗi của từng lô đã được in ra; các lô sau GO vẫn chạy như SSMS
            start = performance.now();
            var errors;
            try { errors = runMssql(SQL, opts.source, emit, function (t, k) { outside(function () { opts.log(t, k); }); }, outside); } catch (e) { return done(e.message || String(e)); }
            if (!errors.length) return done();
            opts.done({ ok: false, error: errors[0], durationMs: elapsed() });
        }, function (e) { start = performance.now(); done(e.message); });
        if (engine !== 'sqlite') return go(function () { runMysql(opts.source, emit); });
        loadSqlite().then(function (SQL) { go(function () { runSqlite(SQL, opts.source, emit, outside); }); }, function (e) { start = performance.now(); done(e.message); });
    }

    root.SqlEngines = { run: run, translate: translate, statements: statements, runSqlite: runSqlite, runMssql: runMssql };
})(typeof window !== 'undefined' ? window : globalThis);
