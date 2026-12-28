// public/js/tsqlEngine.js — chế độ SQL Server (SSMS): thông dịch T-SQL, chạy truy vấn trên SQLite (WASM).
// Database dùng chung với chế độ MySQL/SQLite (qua SqliteStore); procedure/function/trigger/sequence/quyền T-SQL lưu ở routines('tsql').
// Đây là MÔ PHỎNG, không phải SQL Server: view hệ thống chỉ có một phần dữ liệu, DBCC/quyền chỉ mô phỏng.
(function (root) {
    'use strict';
    var RE = /(\s+)|(--[^\n]*|\/\*[\s\S]*?\*\/)|([Nn]?'(?:''|[^'])*')|(\[(?:\]\]|[^\]])*\]|"(?:""|[^"])*")|(@@\w+|[@#$]{1,2}[\w$\u0080-\uffff]+|[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*|0[xX][0-9A-Fa-f]*|\d+(?:\.\d+)?)|(<>|<=|>=|!=|\+=|-=|\*=|\/=|[\s\S])/g;
    function U(x) { return x === undefined ? '' : String(x).toUpperCase(); }
    function bare(x) { x = String(x === undefined ? '' : x); return /^["'\[`]/.test(x) ? x.slice(1, -1) : x; }
    function low(x) { return bare(x).toLowerCase(); }
    function q(n) { return '"' + String(n).replace(/"/g, '""') + '"'; }
    function lit(v) {
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'number') return v < 0 ? '(' + v + ')' : String(v);
        return "'" + String(v).replace(/'/g, "''") + "'";
    }
    function close(t, i) { for (var d = 0, j = i; j < t.length; j++) { if (t[j] === '(') d++; else if (t[j] === ')' && !--d) return j; } throw err(102, "Incorrect syntax: thiếu ')'."); }
    function openOf(t, i) { for (var d = 0, j = i; j >= 0; j--) { if (t[j] === ')') d++; else if (t[j] === '(' && !--d) return j; } throw err(102, "Incorrect syntax near ')'."); }
    function find(t, word, from) { for (var d = 0, i = from || 0; i < t.length; i++) { if (t[i] === '(') d++; else if (t[i] === ')') d--; else if (!d && U(t[i]) === word) return i; } return -1; }
    function split(t, sep) { var out = [], cur = [], d = 0; for (var i = 0; i < t.length; i++) { if (t[i] === '(') d++; else if (t[i] === ')') d--; if (t[i] === (sep || ',') && !d) { out.push(cur); cur = []; } else cur.push(t[i]); } if (cur.length || out.length) out.push(cur); return out; }
    function join(t) { return t.join(' '); }
    function err(num, msg) { var e = new Error(msg); e.num = num; return e; }
    function hash(s) { var h = 7; s = String(s).toLowerCase(); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 2000000000; return h + 1; }

    // ───── tách lô (GO) và token ─────
    function batches(src) {
        var lines = String(src || '').replace(/^\ufeff/, '').split(/\r?\n/), out = [], cur = [], start = 1, inComment = false;
        function push() { if (cur.join('').trim()) out.push({ text: cur.join('\n'), line: start }); cur = []; }
        lines.forEach(function (l, i) {
            var m = !inComment && /^\s*GO(?:\s+(\d+))?\s*(?:--.*)?$/i.exec(l);
            if (m) { push(); var last = out[out.length - 1]; for (var r = 1; last && r < +(m[1] || 1); r++) out.push(last); start = i + 2; return; }
            cur.push(l);
            var s = l.replace(/'(?:''|[^'])*'/g, '').replace(inComment ? /^$/ : /--.*$/, '');
            var a = s.lastIndexOf('/*'), b = s.lastIndexOf('*/'); if (a > b) inComment = true; else if (b >= 0) inComment = false;
        });
        push();
        return out;
    }
    function tokens(b) {
        var out = [], re = new RegExp(RE.source, 'g'), m, line = b.line, nl = true;
        while ((m = re.exec(b.text))) {
            var x = m[0], n = x.split('\n').length - 1;
            if (m[1] || m[2]) { line += n; if (n) nl = true; continue; }
            var v = x;
            // 0x0F → số; chuỗi nhị phân dài (ảnh) giữ dạng chữ '0x…' vì database chỉ lưu được số và chuỗi
            if (m[5] && /^0x/i.test(x)) v = x.length <= 10 ? String(parseInt(x.slice(2) || '0', 16)) : "'" + x + "'";
            if (m[3]) v = x.replace(/^[Nn]/, '');
            else if (m[4]) v = q(x.slice(1, -1).replace(x[0] === '[' ? /\]\]/g : /""/g, x[0] === '[' ? ']' : '"'));
            else if (x[0] === '#') v = 'tmp_' + x.replace(/^#+/, '');
            out.push({ v: v, u: m[5] ? x.toUpperCase() : x, nl: nl, line: line });
            line += n; nl = false;
        }
        return out;
    }

    // ───── phân tích câu lệnh ─────
    var STARTS = /^(SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|PRINT|THROW|BEGIN|ROLLBACK|COMMIT|SET|EXEC|EXECUTE|DECLARE|RETURN|BREAK|CONTINUE|IF|WHILE|GRANT|RAISERROR|TRUNCATE|FETCH|OPEN|CLOSE|DEALLOCATE|USE|MERGE|SAVE|DBCC)$/;
    var JOINERS = /^(UNION|ALL|EXCEPT|INTERSECT|\(|,|=|AS|FOR|THEN|ON|AND|OR|NOT|\+)$/;
    function parser(tk) {
        var i = 0;
        function peek(k) { return tk[i + (k || 0)] || { u: '', v: '' }; }
        function skipSemi() { while (peek().u === ';') i++; }
        function list(stop) {
            var out = [];
            for (;;) {
                skipSemi();
                if (i >= tk.length) { if (stop) throw err(102, "Incorrect syntax: thiếu END."); return out; }
                if (stop && peek().u === 'END') { i++; return out; }
                out.push(statement());
            }
        }
        function statement() {
            skipSemi();
            var first = peek(), u = first.u, n = peek(1).u, line = first.line;
            if (u === 'BEGIN' && !/^(TRAN|TRANSACTION|DISTRIBUTED)$/.test(n)) {
                if (n === 'TRY') {
                    i += 2; var body = list(true); if (peek().u !== 'TRY') throw err(102, 'Thiếu END TRY.'); i++; skipSemi();
                    if (peek().u !== 'BEGIN' || peek(1).u !== 'CATCH') throw err(102, 'Thiếu BEGIN CATCH.');
                    i += 2; var c = list(true); if (peek().u !== 'CATCH') throw err(102, 'Thiếu END CATCH.'); i++;
                    return { k: 'try', body: body, fail: c, line: line };
                }
                i++; return { k: 'block', body: list(true), line: line };
            }
            // SET ROWCOUNT n là một lệnh trọn vẹn (thân procedure bị gộp dòng nên không tách được theo xuống dòng)
            if (u === 'SET' && n === 'ROWCOUNT') { var sr = [tk[i].v, tk[i + 1].v, peek(2).v]; i += 3; return { k: 'sql', t: sr, line: line }; }
            if (u === 'IF' || u === 'WHILE') {
                i++;
                var cond = [], d = 0;
                while (i < tk.length) {
                    var w = peek().u;
                    if (w === '(') d++; else if (w === ')') d--; else if (!d && cond.length && STARTS.test(w)) break;
                    cond.push(tk[i++].v);
                }
                var st = { k: u.toLowerCase(), cond: cond, then: statement(), line: line };
                var save = i; skipSemi();
                if (u === 'IF' && peek().u === 'ELSE') { i++; st.other = statement(); } else i = save;
                return st;
            }
            if (u === 'CREATE' || u === 'ALTER') {
                var k = 1; if (n === 'OR') k = 3;
                var kind = peek(k).u;
                if (/^(PROC|PROCEDURE|FUNCTION|TRIGGER|VIEW)$/.test(kind)) {
                    var rest = tk.slice(i).map(function (x) { return x.v; }); i = tk.length;
                    while (rest[rest.length - 1] === ';') rest.pop();
                    return { k: 'module', kind: kind.slice(0, 4), t: rest, at: k, alter: u === 'ALTER' || k === 3, line: line };
                }
            }
            var t = [], depth = 0, cases = 0;
            while (i < tk.length) {
                var x = tk[i], w2 = x.u;
                if (w2 === '(') depth++; else if (w2 === ')') depth--;
                else if (w2 === 'CASE') cases++;
                else if (w2 === 'END' && cases) cases--;
                else if (!depth && t.length && (w2 === ';' || w2 === 'END' || (w2 === 'ELSE' && !cases))) break;
                else if (!depth && !cases && t.length && x.nl && newStatement(t, w2, tk[i - 1].u)) break;
                t.push(x.v); i++;
            }
            if (!t.length) throw err(102, "Incorrect syntax near '" + first.v + "'.");
            return { k: 'sql', t: t, line: line };
        }
        function newStatement(t, w, prev) {
            var a = U(t[0]);
            if (JOINERS.test(prev)) return false;
            if (/^(DECLARE|PRINT|USE|WHILE|EXEC|THROW)$/.test(w)) return true;
            if (w === 'IF') return peek(1).u !== 'EXISTS';
            // CREATE TABLE (…) / ALTER TABLE … ADD … đã đủ → lệnh ở dòng sau (không có ';') là lệnh mới
            if (ddlDone(t) && /^(SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|SET)$/.test(w)) return !(w === 'SET' && /^(NULL|DEFAULT)$/.test(peek(1).u));
            // INSERT … VALUES (…) đã đủ → SELECT ở dòng sau là lệnh mới
            if (w === 'SELECT' && a === 'INSERT' && prev === ')' && find(t, 'VALUES') >= 0) return true;
            if (w === 'SELECT') return /^(SELECT|PRINT|SET|DECLARE|USE|DELETE|UPDATE)$/.test(a) && !(a === 'DECLARE' && find(t, 'CURSOR') >= 0 && prev === 'FOR');
            if (w === 'SET') return !/^(UPDATE|ALTER|MERGE|WITH)$/.test(a);
            if (/^(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER)$/.test(w)) return !/^(MERGE|GRANT|CREATE|ALTER|WITH|DENY|REVOKE)$/.test(a);
            return false;
        }
        function ddlDone(t) {
            var a = U(t[0]);
            if (a === 'CREATE' && find(t, 'INDEX') > 0) return t.indexOf('(') > 0;
            if (U(t[1]) !== 'TABLE') return false;
            if (a === 'CREATE') return find(t, 'AS') < 0 && t[t.length - 1] !== 'TABLE' && t.indexOf('(') > 0;
            if (a !== 'ALTER') return false;
            for (var i = 3; i < t.length - 1; i++) if (/^(ADD|DROP|ALTER|CHECK|NOCHECK|ENABLE|DISABLE|SWITCH|REBUILD)$/.test(U(t[i]))) return true;
            return false;
        }
        return { list: list };
    }

    // ───── hàm SQL Server viết bằng JS ─────
    var PARTS = { year: 'y', yy: 'y', yyyy: 'y', quarter: 'q', qq: 'q', q: 'q', month: 'm', mm: 'm', m: 'm', dayofyear: 'dy', dy: 'dy', day: 'd', dd: 'd', d: 'd', week: 'w', wk: 'w', ww: 'w', weekday: 'dw', dw: 'dw', hour: 'h', hh: 'h', minute: 'n', mi: 'n', n: 'n', second: 's', ss: 's', s: 's' };
    function dt(v) {
        if (v === null || v === undefined) return null;
        var m = /^(\d{4})-?(\d\d)-?(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?)?/.exec(String(v));
        if (!m) throw err(241, 'Conversion failed when converting date and/or time from character string.');
        var d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)));
        if (d.getUTCMonth() !== m[2] - 1) throw err(242, 'The conversion of a date value resulted in an out-of-range value.');
        d.hasTime = m[4] !== undefined;
        return d;
    }
    function fmt(d, time) { var s = d.toISOString(); return time ? s.slice(0, 10) + ' ' + s.slice(11, 19) : s.slice(0, 10); }
    function part(p, v) {
        var d = dt(v); if (!d) return null; p = PARTS[U(p).toLowerCase()];
        var doy = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1;
        return { y: d.getUTCFullYear(), q: Math.floor(d.getUTCMonth() / 3) + 1, m: d.getUTCMonth() + 1, d: d.getUTCDate(), dy: doy, dw: d.getUTCDay() + 1, w: Math.floor((doy + new Date(Date.UTC(d.getUTCFullYear(), 0, 1)).getUTCDay() - 1) / 7) + 1, h: d.getUTCHours(), n: d.getUTCMinutes(), s: d.getUTCSeconds() }[p];
    }
    var MS = { w: 6048e5, d: 864e5, dy: 864e5, dw: 864e5, h: 36e5, n: 6e4, s: 1e3 };
    function dateadd(p, n, v) {
        var d = dt(v); if (!d || n === null) return null; p = PARTS[U(p).toLowerCase()]; n = Math.trunc(n);
        var time = d.hasTime || /^[hns]$/.test(p);
        if (MS[p]) return fmt(new Date(+d + n * MS[p]), time);
        var months = n * (p === 'y' ? 12 : p === 'q' ? 3 : 1), day = d.getUTCDate();
        var r = new Date(+d); r.setUTCDate(1); r.setUTCMonth(r.getUTCMonth() + months);
        r.setUTCDate(Math.min(day, new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate()));
        return fmt(r, time);
    }
    function datediff(p, a, b) {
        var x = dt(a), y = dt(b); if (!x || !y) return null; p = PARTS[U(p).toLowerCase()];
        function idx(d) {
            if (p === 'y') return d.getUTCFullYear();
            if (p === 'q') return d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3);
            if (p === 'm') return d.getUTCFullYear() * 12 + d.getUTCMonth();
            if (p === 'w') return Math.floor((d / 864e5 + 4) / 7);
            return Math.floor(d / MS[p]);
        }
        return idx(y) - idx(x);
    }
    function datetrunc(p, v) {
        var d = dt(v); if (!d) return null; p = PARTS[U(p).toLowerCase()];
        var y = d.getUTCFullYear(), m = d.getUTCMonth();
        if (p === 'y') return fmt(new Date(Date.UTC(y, 0, 1)), d.hasTime);
        if (p === 'q') return fmt(new Date(Date.UTC(y, m - m % 3, 1)), d.hasTime);
        if (p === 'm') return fmt(new Date(Date.UTC(y, m, 1)), d.hasTime);
        if (p === 'w') return fmt(new Date(Math.floor(d / 864e5) * 864e5 - d.getUTCDay() * 864e5), d.hasTime);
        return fmt(new Date(Math.floor(d / MS[p]) * MS[p]), d.hasTime);
    }
    function dateBucket(p, n, v) {
        var d = dt(v); if (!d) return null; var u = PARTS[U(p).toLowerCase()], origin = Date.UTC(1900, 0, 1);
        if (!(n > 0)) throw err(9834, 'Invalid bucket width value passed to date_bucket function.');
        if (MS[u]) return fmt(new Date(origin + Math.floor((d - origin) / (n * MS[u])) * n * MS[u]), true);
        var step = n * (u === 'y' ? 12 : u === 'q' ? 3 : 1), months = (d.getUTCFullYear() - 1900) * 12 + d.getUTCMonth();
        return fmt(new Date(Date.UTC(1900, Math.floor(months / step) * step, 1)), true);
    }
    function cast(v, type, tryIt, style) {
        if (v === null) return null;
        var ty = U(type).replace(/\(.*$/, '').trim(), size = /\(\s*(\d+)(?:\s*,\s*(\d+))?/.exec(type);
        try {
            if (/^(INT|BIGINT|SMALLINT|TINYINT|BIT)$/.test(ty)) {
                if (typeof v === 'string' && !/^\s*[-+]?\d+\s*$/.test(v)) throw 0;
                return ty === 'BIT' ? (Number(v) ? 1 : 0) : Math.trunc(Number(v));
            }
            if (/^(DECIMAL|NUMERIC|FLOAT|REAL|MONEY|SMALLMONEY)$/.test(ty)) {
                var n = Number(v); if (v === '' || isNaN(n)) throw 0;
                if (/^(DECIMAL|NUMERIC)$/.test(ty)) { var f = Math.pow(10, size && size[2] ? +size[2] : 0); n = Math.round(n * f) / f; }
                return n;
            }
            if (/^(DATE|DATETIME|DATETIME2|SMALLDATETIME)$/.test(ty)) return fmt(dt(v), ty !== 'DATE');
            var s = String(v);
            if ((style === 103 || style === 105 || style === 112) && /^\d{4}-\d\d-\d\d/.test(s)) {
                var p = s.slice(0, 10).split('-');
                s = style === 112 ? p.join('') : p.reverse().join(style === 103 ? '/' : '-');
            }
            return size && /CHAR$/.test(ty) ? s.slice(0, +size[1]) : s;
        } catch (e) { if (tryIt) return null; throw err(245, "Conversion failed when converting the value '" + v + "' to data type " + ty.toLowerCase() + '.'); }
    }
    function percentile(disc) {
        return {
            init: function () { return { a: [], p: 0 }; },
            step: function (s, v, p) { s.p = p; if (v !== null) s.a.push(v); return s; },
            finalize: function (s) {
                var a = s.a.sort(function (x, y) { return x - y; }); if (!a.length) return null;
                if (disc) return a[Math.max(0, Math.ceil(s.p * a.length) - 1)];
                var h = (a.length - 1) * s.p, i = Math.floor(h); return a[i] + (h - i) * ((a[i + 1] === undefined ? a[i] : a[i + 1]) - a[i]);
            }
        };
    }
    function register(db) {
        function fn(name, f, variadic) { if (variadic) Object.defineProperty(f, 'length', { value: -1 }); db.create_function(name, f); }
        function nul(f) { return function (a) { return a === null ? null : f(a); }; }
        fn('fulltextserviceproperty', function () { return 0; }, true);      // script SSMS xuất kèm database có gọi hàm này
        fn('upper', nul(function (a) { return String(a).toUpperCase(); }));
        fn('lower', nul(function (a) { return String(a).toLowerCase(); }));
        fn('ts_len', nul(function (a) { return String(a).replace(/ +$/, '').length; }));
        fn('datalength', nul(function (a) { return String(a).length * 2; }));
        fn('ts_left', function (s, n) { return s === null || n === null ? null : String(s).slice(0, n); });
        fn('ts_right', function (s, n) { return s === null || n === null ? null : n ? String(s).slice(-n) : ''; });
        fn('charindex', function () { var a = arguments; return a[0] === null || a[1] === null ? null : String(a[1]).toLowerCase().indexOf(String(a[0]).toLowerCase(), Math.max(0, (a[2] || 1) - 1)) + 1; }, true);
        fn('replicate', function (s, n) { return s === null || n === null || n < 0 ? null : String(s).repeat(n); });
        fn('space', nul(function (n) { return n < 0 ? null : ' '.repeat(n); }));
        fn('reverse', nul(function (s) { return Array.from(String(s)).reverse().join(''); }));
        fn('stuff', function (s, at, n, r) { return s === null || at < 1 || at > String(s).length || n < 0 ? null : String(s).slice(0, at - 1) + (r === null ? '' : r) + String(s).slice(at - 1 + n); });
        fn('square', nul(function (a) { return a * a; }));
        fn('getdate', function () { return new Date().toLocaleString('sv-SE'); });
        fn('getutcdate', function () { return fmt(new Date(), true); });
        fn('datepart', part);
        fn('datename', function (p, v) { var k = PARTS[U(p).toLowerCase()], x = part(p, v); return x === null ? null : k === 'm' ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][x - 1] : k === 'dw' ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][x - 1] : String(x); });
        fn('year', function (v) { return part('year', v); }); fn('month', function (v) { return part('month', v); }); fn('day', function (v) { return part('day', v); });
        fn('dateadd', dateadd); fn('datediff', datediff); fn('datetrunc', datetrunc); fn('date_bucket', dateBucket);
        fn('eomonth', function () { var d = arguments[0] === null ? null : dt(dateadd('month', arguments[1] || 0, arguments[0])); return d && fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); }, true);
        fn('ts_cast', cast);
        function extreme(sign) { return function () { var r = null; for (var i = 0; i < arguments.length; i++) { var v = arguments[i]; if (v !== null && (r === null || (v > r ? 1 : v < r ? -1 : 0) === sign)) r = v; } return r; }; }
        fn('greatest', extreme(1), true); fn('least', extreme(-1), true);
        fn('choose', function (i) { return arguments[i] === undefined || i < 1 ? null : arguments[i]; }, true);
        fn('bit_count', nul(function (a) { return BigInt.asUintN(32, BigInt(a)).toString(2).split('1').length - 1; }));
        fn('get_bit', function (a, b) { return Number(BigInt(a) >> BigInt(b) & 1n); });
        fn('set_bit', function () { var a = arguments, m = 1n << BigInt(a[1]); return Number(a[2] === 0 ? BigInt(a[0]) & ~m : BigInt(a[0]) | m); }, true);
        fn('left_shift', function (a, b) { return Number(BigInt(a) << BigInt(b)); });
        fn('right_shift', function (a, b) { return Number(BigInt(a) >> BigInt(b)); });
        fn('isjson', nul(function (s) { try { var o = JSON.parse(s); return o && typeof o === 'object' ? 1 : 0; } catch (_) { return 0; } }));
        fn('ts_split', function (s, sep) { return s === null ? '[]' : JSON.stringify(String(s).split(sep)); });
        fn('newid', function () { return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return (Math.random() * 16 | 0).toString(16).toUpperCase(); }); });
        db.create_aggregate('ts_pcont', percentile(false));
        db.create_aggregate('ts_pdisc', percentile(true));
    }

    // ───── view hệ thống (mô phỏng): 'tên': danh sách cột ─────
    var SYS = {
        sys_databases: 'database_id name state_desc recovery_model_desc compatibility_level user_access_desc is_read_only is_auto_close_on is_auto_shrink_on page_verify_option_desc snapshot_isolation_state_desc is_read_committed_snapshot_on is_query_store_on',
        sys_objects: 'object_id name type type_desc is_ms_shipped', sysobjects: 'id name type xtype sysstat', sys_tables: 'object_id name type_desc temporal_type is_tracked_by_cdc', sys_columns: 'object_id column_id name is_nullable', sys_indexes: 'object_id index_id name type_desc is_unique is_disabled',
        sys_configurations: 'configuration_id name value value_in_use description', sys_database_principals: 'principal_id name type type_desc', sys_database_permissions: 'grantee_principal_id permission_name state_desc object_name',
        sys_database_role_members: 'role_principal_id member_principal_id', sys_server_principals: 'principal_id name type_desc is_disabled create_date', sys_server_permissions: 'grantee_principal_id permission_name state_desc',
        sys_servers: 'server_id name product provider data_source is_linked', sys_master_files: 'database_id name type_desc physical_name size max_size growth', sys_database_files: 'file_id name type_desc physical_name size max_size growth', sys_filegroups: 'data_space_id name type_desc',
        sys_database_scoped_configurations: 'configuration_id name value', sys_database_query_store_options: 'desired_state_desc actual_state_desc', sys_query_store_query: 'query_id query_text_id', sys_query_store_query_text: 'query_text_id query_sql_text', sys_query_store_runtime_stats: 'runtime_stats_id plan_id', sys_query_store_plan: 'plan_id query_id',
        sys_dm_exec_requests: 'session_id status command', sys_dm_exec_sessions: 'session_id login_name is_user_process', sys_dm_tran_locks: 'resource_type resource_database_id request_mode', sys_dm_db_missing_index_details: 'index_handle database_id', sys_dm_os_wait_stats: 'wait_type wait_time_ms', sys_dm_os_sys_memory: 'total_physical_memory_kb', sys_dm_os_process_memory: 'physical_memory_in_use_kb',
        sys_dm_io_virtual_file_stats: 'database_id file_id num_of_reads num_of_writes', sys_dm_db_log_space_usage: 'total_log_size_in_bytes used_log_space_in_percent', sys_dm_db_index_usage_stats: 'database_id object_id index_id user_seeks user_scans user_lookups user_updates', sys_dm_db_index_physical_stats: 'object_id index_id avg_fragmentation_in_percent page_count', sys_dm_db_partition_stats: 'object_id index_id row_count',
        msdb_backupset: 'database_name backup_start_date backup_finish_date type backup_size compressed_backup_size', msdb_sysjobs: 'job_id name enabled description', msdb_sysschedules: 'schedule_id name enabled', msdb_sysjobhistory: 'instance_id job_id message',
        sys_database_recovery_status: 'database_id last_log_backup_lsn', sys_database_audit_specifications: 'name is_state_enabled', sys_database_scoped_credentials: 'name credential_identity', sys_symmetric_keys: 'name algorithm_desc', sys_certificates: 'name subject', sys_change_tracking_tables: 'object_id', sys_server_audits: 'name is_state_enabled', sys_server_audit_specifications: 'name is_state_enabled', sys_server_event_sessions: 'name', sys_dm_xe_sessions: 'name',
        sys_dm_hadr_availability_group_states: 'group_id', sys_availability_groups: 'group_id name', sys_availability_replicas: 'replica_id replica_server_name', sys_dm_hadr_database_replica_states: 'database_id', sys_endpoints: 'name type_desc state_desc', sys_credentials: 'name credential_identity', sys_cryptographic_providers: 'name'
    };

    // ───── máy chạy ─────
    function machine(db, io) {
        var meta = root.SqlJs.routines('tsql');
        ['procs', 'funcs', 'trigs', 'seqs', 'roles', 'users', 'members', 'grants'].forEach(function (k) { if (!meta[k]) meta[k] = {}; });
        var dbName = io.db, trancount = 0, saves = [], cursors = {}, fetchStatus = 0, rowcount = 0, identity = null, lastError = null, depth = 0, steps = 0, noted = {}, tableVars = {}, unchecked = {}, dateOrder = '';

        function all(sql) {
            var st = db.prepare(sql), rows = [];
            try { var cols = st.getColumnNames(); while (st.step()) rows.push(st.get()); return { columns: cols, values: rows }; } finally { st.free(); }
        }
        function one(sql) { var r = all(sql).values[0]; return r ? r[0] : null; }
        function show(r) {
            var keep = r.columns.map(function (c, i) { return c === '__r' ? -1 : i; }).filter(function (i) { return i >= 0; });
            io.emit([{ columns: keep.map(function (i) { return r.columns[i]; }), values: r.values.map(function (v) { return keep.map(function (i) { return v[i]; }); }) }]);
        }
        function exists(type, name) { return !!one('SELECT 1 FROM (SELECT type, name FROM sqlite_master UNION ALL SELECT type, name FROM sqlite_temp_master) WHERE type = ' + lit(type) + ' AND lower(name) = lower(' + lit(name) + ')'); }
        function objectId(name, type) {
            var p = String(name).replace(/[\[\]"]/g, '').split('.'), n = p[p.length - 1].replace(/^#+/, p[p.length - 1][0] === '#' ? 'tmp_' : ''), k = n.toLowerCase(); type = type ? U(type) : '';
            var ok = (!type || type === 'U') && exists('table', n) || (!type || type === 'V') && exists('view', n) || (!type || type === 'P') && meta.procs[k] || (!type || type === 'TR') && meta.trigs[k] ||
                (!type || type === 'SO') && meta.seqs[k] || meta.funcs[k] && (!type || type === (meta.funcs[k].table ? 'IF' : 'FN'));
            return ok ? hash(n) : null;
        }
        function principalId(n) { var all_ = Object.keys(meta.roles).concat(Object.keys(meta.users)); return all_.indexOf(low(n)) < 0 ? (low(n) === 'dbo' ? 1 : null) : all_.indexOf(low(n)) + 5; }

        // ── viết lại T-SQL → SQLite ──
        function names(t) {
            var out = [];
            for (var i = 0; i < t.length; i++) {
                var a = low(t[i]);
                if (t[i + 1] === '.') {
                    if (a === 'sys') { out.push('sys_' + low(t[i + 2])); i += 2; continue; }
                    if (a === 'msdb') { var j = t[i + 2] === '.' ? i + 3 : i + 4; out.push('msdb_' + low(t[j])); i = j; continue; }
                    if (a === 'dbo' || a === 'information_schema') { i++; continue; }
                    if (io.hasDb(bare(t[i])) && (low(t[i + 2]) === 'dbo' || t[i + 2] === '.')) { i++; continue; }
                }
                out.push(t[i]);
            }
            return out;
        }
        function literals(t, vars) {
            var out = [];
            for (var i = 0; i < t.length; i++) {
                var x = t[i], u = U(x), call = t[i + 1] === '(';
                if (x[0] === '@' && x[1] !== '@') {
                    var k = x.toLowerCase();
                    if (tableVars[k]) { out.push(tableVars[k]); continue; }
                    if (vars && k in vars) { out.push(lit(vars[k].v)); continue; }
                    throw err(137, 'Must declare the scalar variable "' + x + '".');
                }
                if (x[0] === '@') {
                    var g = { '@@VERSION': 'Microsoft SQL Server 2022 (MNHA mô phỏng) - 16.0', '@@ROWCOUNT': rowcount, '@@TRANCOUNT': trancount, '@@IDENTITY': identity, '@@FETCH_STATUS': fetchStatus, '@@SERVERNAME': 'MNHA-SQLSERVER', '@@SPID': 51, '@@ERROR': lastError ? lastError.num : 0 }[u];
                    if (g === undefined) throw err(137, 'Biến hệ thống chưa hỗ trợ: ' + x);
                    out.push(lit(g)); continue;
                }
                if (u === 'NEXT' && U(t[i + 1]) === 'VALUE' && U(t[i + 2]) === 'FOR') {
                    var j = i + 3; while (t[j + 1] === '.') j += 2;
                    var s = meta.seqs[low(t[j])]; if (!s) throw err(208, "Invalid object name '" + bare(t[j]) + "'.");
                    out.push(lit(s.next)); s.next += s.inc; i = j; continue;
                }
                if (u === 'CURRENT_TIMESTAMP') { out.push('getdate()'); continue; }
                if (call) {
                    var end = close(t, i + 1), args = split(t.slice(i + 2, end)), v = function (n) { return args[n] ? one('SELECT ' + join(rw(args[n], vars))) : null; };
                    var r;
                    if (u === 'OBJECT_ID') r = objectId(v(0), v(1));
                    else if (u === 'DB_ID') r = args.length ? (io.hasDb(v(0)) ? hash(v(0)) : null) : hash(dbName);
                    else if (u === 'DB_NAME') r = dbName;
                    else if (u === 'DATABASE_PRINCIPAL_ID') r = principalId(v(0));
                    else if (u === 'SERVERPROPERTY') r = { productmajorversion: '16', productversion: '16.0.1000.6', edition: 'Developer Edition (mô phỏng)', ishadrenabled: 0, servername: 'MNHA-SQLSERVER' }[String(v(0)).toLowerCase()];
                    else if (u === 'SCOPE_IDENTITY') r = identity;
                    else if (u === 'XACT_STATE') r = trancount ? 1 : 0;
                    else if (u === 'ERROR_NUMBER') r = lastError && lastError.num;
                    else if (u === 'ERROR_MESSAGE') r = lastError && lastError.message;
                    else if (u === 'ERROR_LINE') r = lastError && lastError.line;
                    else if (u === 'SUSER_SNAME' || u === 'SUSER_NAME' || u === 'USER_NAME') r = 'dbo';
                    if (r !== undefined) { out.push(lit(r)); i = end; continue; }
                }
                out.push(x);
            }
            return out;
        }
        // '+' là nối chuỗi khi một vế là chuỗi hoặc cột kiểu chữ
        function isText(x) {
            x = String(x);
            if (x[0] === "'") return true;
            if (!/^["A-Za-z_\u0080-\uffff]/.test(x)) return false;
            return !!one("SELECT 1 FROM (SELECT name FROM sqlite_master WHERE type = 'table' UNION ALL SELECT name FROM sqlite_temp_master WHERE type = 'table') m, pragma_table_info(m.name) c WHERE lower(c.name) = " + lit(low(x)) + " AND (upper(c.type) LIKE '%CHAR%' OR upper(c.type) LIKE '%TEXT%')");
        }
        // duyệt từ trong ra ngoài: hàm, truy vấn con
        function exprs(t, vars) {
            var out = [];
            for (var i = 0; i < t.length; i++) {
                var x = t[i], u = U(x);
                if (x === '(') { var e = close(t, i); out.push('('); out = out.concat(query(t.slice(i + 1, e), vars)); out.push(')'); i = e; continue; }
                if (x === '+' && (isText(out[out.length - 1]) || isText(t[i + 2] === '.' ? t[i + 3] : t[i + 1]))) { out.push('||'); continue; }
                if (t[i + 1] !== '(') { out.push(x); continue; }
                var end = close(t, i + 1), inner = t.slice(i + 2, end), args = split(inner);
                var sub = function (a) { return join(exprs(a, vars)); };
                if (u === 'CAST' || u === 'TRY_CAST') {
                    var as = find(inner, 'AS'); out.push('ts_cast(' + sub(inner.slice(0, as)) + ',' + lit(inner.slice(as + 1).join('')) + ',' + (u === 'CAST' ? 0 : 1) + ',0)'); i = end; continue;
                }
                if (u === 'CONVERT' || u === 'TRY_CONVERT') {
                    out.push('ts_cast(' + sub(args[1]) + ',' + lit(args[0].join('')) + ',' + (u === 'CONVERT' ? 0 : 1) + ',' + (args[2] ? sub(args[2]) : 0) + ')'); i = end; continue;
                }
                if (/^(DATEADD|DATEDIFF|DATEPART|DATENAME|DATETRUNC|DATE_BUCKET)$/.test(u)) { out.push(x + '(' + lit(bare(args[0].join(''))) + ',' + args.slice(1).map(sub).join(',') + ')'); i = end; continue; }
                if (u === 'TRIM' && find(inner, 'FROM') >= 0) { var f = find(inner, 'FROM'); out.push('trim(' + sub(inner.slice(f + 1)) + ',' + sub(inner.slice(0, f)) + ')'); i = end; continue; }
                if ((u === 'LTRIM' || u === 'RTRIM') && find(inner, 'FROM') >= 0) throw err(156, "Incorrect syntax near the keyword 'from'.");
                if (u === 'JSON_OBJECT') { out.push('json_object(' + args.map(function (a) { var p = split(a, ':'); if (p.length !== 2) throw err(102, "json_object cần dạng 'khoá':giá_trị."); return sub(p[0]) + ',' + sub(p[1]); }).join(',') + ')'); i = end; continue; }
                if (u === 'JSON_VALUE' || u === 'JSON_QUERY') { out.push('json_extract(' + args.map(sub).join(',') + ')'); i = end; continue; }
                if (u === 'JSON_PATH_EXISTS') { out.push('(json_type(' + args.map(sub).join(',') + ') IS NOT NULL)'); i = end; continue; }
                if (u === 'GENERATE_SERIES') {
                    var a0 = sub(args[0]), a1 = sub(args[1]), st = args[2] ? sub(args[2]) : '(CASE WHEN ' + a0 + ' <= ' + a1 + ' THEN 1 ELSE -1 END)';
                    out.push('(WITH RECURSIVE gs(value) AS (SELECT ' + a0 + ' WHERE (' + a1 + ' - ' + a0 + ') * ' + st + ' >= 0 UNION ALL SELECT value + ' + st + ' FROM gs WHERE (' + a1 + ' - value - ' + st + ') * ' + st + ' >= 0) SELECT value FROM gs)'); i = end; continue;
                }
                if (u === 'STRING_SPLIT') { out.push('(SELECT value' + (args[2] && sub(args[2]) === '1' ? ', key + 1 AS ordinal' : '') + ' FROM json_each(ts_split(' + sub(args[0]) + ',' + sub(args[1]) + ')))'); i = end; continue; }
                if (u === 'OPENJSON') {
                    var doc = sub(args[0]), path = args[1] ? ',' + sub(args[1]) : '';
                    if (U(t[end + 1]) === 'WITH' && t[end + 2] === '(') {
                        var we = close(t, end + 2);
                        var cols = split(t.slice(end + 3, we)).map(function (c) { var p = c[c.length - 1][0] === "'" ? c[c.length - 1] : lit('$.' + bare(c[0])); return 'json_extract(value,' + p + ') AS ' + c[0]; });
                        out.push('(SELECT ' + cols.join(',') + ' FROM json_each(' + doc + path + '))'); i = we; continue;
                    }
                    out.push('(SELECT key, value, type FROM json_each(' + doc + path + '))'); i = end; continue;
                }
                if (/^SYS_DM_/.test(u)) { out.push(x); i = end; continue; }
                var udf = meta.funcs[low(x)];
                if (udf && udf.table) {
                    var scope = {}; udf.params.forEach(function (p, n) { scope[p] = { v: args[n] ? one('SELECT ' + sub(args[n])) : null }; });
                    out.push('('); out = out.concat(rw(udf.body.slice(), scope)); out.push(')'); i = end; continue;
                }
                var after = end + 1;
                if (U(t[after]) === 'WITHIN' && U(t[after + 1]) === 'GROUP') {
                    var ge = close(t, after + 2), order = t.slice(after + 5, ge), desc = U(order[order.length - 1]) === 'DESC';
                    if (u === 'STRING_AGG') out.push('group_concat(' + sub(args[0]) + ',' + sub(args[1]) + ' ORDER BY ' + sub(order) + ')');
                    else if (/^(APPROX_)?PERCENTILE_(CONT|DISC)$/.test(u)) {
                        var p = sub(args[0]); out.push((/CONT$/.test(u) ? 'ts_pcont(' : 'ts_pdisc(') + sub(/^(ASC|DESC)$/i.test(order[order.length - 1]) ? order.slice(0, -1) : order) + ',' + (desc ? '1-' : '') + p + ')');
                    } else throw err(195, "'" + x + "' WITHIN GROUP chưa được hỗ trợ.");
                    i = ge; continue;
                }
                if (U(t[after]) === 'IGNORE' && U(t[after + 1]) === 'NULLS') {
                    var oe = close(t, after + 3), spec = t.slice(after + 4, oe), at = find(spec, 'ORDER'), rows = find(spec, 'ROWS');
                    if (!/^(FIRST_VALUE|LAST_VALUE)$/.test(u) || at < 0 || rows < 0 || join(spec.slice(rows)).toUpperCase() !== 'ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING') throw err(102, 'IGNORE NULLS mới hỗ trợ FIRST_VALUE/LAST_VALUE với khung toàn bộ phân vùng.');
                    var val = sub(args[0]), pre = spec.slice(0, at), ord = spec.slice(at + 2, rows);
                    out.push(x + '(' + val + ') OVER (' + sub(pre) + ' ORDER BY (' + val + ') IS ' + (u === 'FIRST_VALUE' ? '' : 'NOT ') + 'NULL, ' + sub(ord) + ' ' + join(spec.slice(rows)) + ')'); i = oe; continue;
                }
                out.push({ LEN: 'ts_len', LEFT: 'ts_left', RIGHT: 'ts_right', ISNULL: 'ifnull', SYSDATETIME: 'getdate', SYSUTCDATETIME: 'getutcdate', CEILING: 'ceil', STRING_AGG: 'group_concat', COUNT_BIG: 'count' }[u] || x);
            }
            return out;
        }
        function aliasEquals(t) {      // SELECT Total = SUM(x) → SUM(x) AS Total
            for (var s = t.length - 1; s >= 0; s--) {
                if (U(t[s]) !== 'SELECT') continue;
                var p = s + 1; if (/^(DISTINCT|ALL)$/i.test(t[p])) p++;
                if (U(t[p]) === 'TOP') { p = (t[p + 1] === '(' ? close(t, p + 1) : p + 1) + 1; if (U(t[p]) === 'PERCENT') p++; if (U(t[p]) === 'WITH' && U(t[p + 1]) === 'TIES') p += 2; }
                var e = p, d = 0;
                for (; e < t.length; e++) {
                    if (t[e] === '(') d++; else if (t[e] === ')') { if (!d--) break; }
                    else if (!d && /^(FROM|INTO|WHERE|GROUP|HAVING|ORDER|UNION|EXCEPT|INTERSECT|;)$/.test(U(t[e]))) break;
                }
                var items = split(t.slice(p, e)), changed = false, out = [];
                items.forEach(function (x, n) {
                    if (x[1] === '=' && x.length > 2 && /^("(?:""|[^"])*"|[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*)$/.test(x[0])) { x = x.slice(2).concat(['AS', x[0]]); changed = true; }
                    if (n) out.push(',');
                    out = out.concat(x);
                });
                if (changed) t = t.slice(0, p).concat(out, t.slice(e));
            }
            return t;
        }
        function isoDates(t) {      // cột ngày so với '19970101' → '1997-01-01' (đúng dạng đang lưu)
            var re = /^'((?:19|20)\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])'$/, cols = null;
            function dateCol(j) {
                while (j >= 0 && t[j] === ')') j--;
                if (!cols) { cols = {}; all("SELECT name FROM sqlite_master WHERE type = 'table'").values.forEach(function (x) { all('PRAGMA table_info(' + q(x[0]) + ')').values.forEach(function (c) { if (/date/i.test(c[2])) cols[c[1].toLowerCase()] = 1; }); }); }
                return j >= 0 && cols[low(t[j])] === 1;
            }
            return t.map(function (x, i) {
                var m = re.exec(x); if (!m) return x;
                var j = i - 1;
                while (j >= 0 && /^[<>=!]+$/.test(t[j])) j--;
                if (j === i - 1) {      // không đứng sau phép so sánh → xét BETWEEN a AND b
                    if (U(t[j]) === 'AND') j -= 2;
                    if (U(t[j]) !== 'BETWEEN') return x;
                    j--; if (U(t[j]) === 'NOT') j--;
                }
                return dateCol(j) ? "'" + m[1] + '-' + m[2] + '-' + m[3] + "'" : x;
            });
        }
        function query(t, vars) {
            t = isoDates(aliasEquals(t));
            t = exprs(t, vars);
            var opt = find(t, 'OPTION'); if (opt >= 0 && t[opt + 1] === '(') t.splice(opt, close(t, opt + 1) - opt + 1);
            t = derived(t); t = pivots(t); t = apply(t); t = grouping(t); t = offsetFetch(t); return top(t);
        }
        function derived(t) {      // (VALUES ...) AS s(a, b)
            for (var i = 0; i < t.length; i++) {
                if (t[i] !== '(' || U(t[i + 1]) !== 'VALUES') continue;
                var e = close(t, i), j = e + 1; if (U(t[j]) === 'AS') j++;
                if (!t[j] || t[j + 1] !== '(') continue;
                var ce = close(t, j + 1), cols = split(t.slice(j + 2, ce)).map(function (c, n) { return 'column' + (n + 1) + ' AS ' + c[0]; });
                t = t.slice(0, i).concat(['(', 'SELECT', cols.join(','), 'FROM', '('], t.slice(i + 1, e), [')', ')', 'AS', t[j]], t.slice(ce + 1));
                i += 4;
            }
            return t;
        }
        function pivots(t) {
            for (;;) {
                var p = find(t, 'PIVOT'), un = find(t, 'UNPIVOT'), at = p >= 0 ? p : un;
                if (at < 0) return t;
                var alias = at - 1, srcEnd = U(t[alias - 1]) === 'AS' ? alias - 2 : alias - 1, start = openOf(t, srcEnd);
                var src = join(t.slice(start, srcEnd + 1)), pe = close(t, at + 1), spec = t.slice(at + 2, pe), f = find(spec, 'FOR'), inAt = find(spec, 'IN');
                var st = db.prepare('SELECT * FROM ' + src + ' LIMIT 0'), cols = st.getColumnNames(); st.free();
                var col = spec[f + 1], list = split(spec.slice(inAt + 2, spec.length - 1)).map(function (c) { return c[0]; }), sql;
                var has = function (n) { return cols.filter(function (c) { return c.toLowerCase() === low(n); })[0]; };
                if (p >= 0) {
                    var agg = spec[0], val = spec[2];
                    var group = cols.filter(function (c) { return c.toLowerCase() !== low(col) && c.toLowerCase() !== low(val); }).map(q);
                    sql = '(SELECT ' + group.concat(list.map(function (v) { return agg + '(CASE WHEN ' + col + ' = ' + lit(bare(v)) + ' THEN ' + val + ' END) AS ' + q(bare(v)); })).join(', ') + ' FROM ' + src + (group.length ? ' GROUP BY ' + group.join(', ') : '') + ')';
                } else {
                    var value = spec[0], rest = cols.filter(function (c) { return !list.some(function (v) { return low(v) === c.toLowerCase(); }); }).map(q);
                    sql = '(' + list.map(function (v) { if (!has(v)) throw err(207, "Invalid column name '" + bare(v) + "'."); return 'SELECT ' + rest.concat([lit(bare(v)) + ' AS ' + col, v + ' AS ' + value]).join(', ') + ' FROM ' + src + ' WHERE ' + v + ' IS NOT NULL'; }).join(' UNION ALL ') + ')';
                }
                var after = pe + 1; if (U(t[after]) === 'AS') after++;
                t = t.slice(0, start).concat([sql, 'AS', t[after]], t.slice(after + 1));
            }
        }
        function apply(t) {       // CROSS/OUTER APPLY (SELECT TOP(1) cột ... ) r → truy vấn con tương quan
            for (var i = 0; i < t.length; i++) {
                if (U(t[i + 1]) !== 'APPLY' || !/^(CROSS|OUTER)$/i.test(t[i])) continue;
                var s = i + 2, e = close(t, s), body = t.slice(s + 1, e), alias = U(t[e + 1]) === 'AS' ? e + 2 : e + 1;
                var from = find(body, 'FROM'), lim = find(body, 'LIMIT');
                if (lim < 0 || body[lim + 1] !== '1' || from < 0) throw err(102, 'APPLY mới hỗ trợ dạng (SELECT TOP(1) ... FROM ...).');
                var items = split(body.slice(find(body, 'SELECT') + 1, from)), tail = join(body.slice(from)), name = low(t[alias]), map = {};
                items.forEach(function (c) { var as = find(c, 'AS'), n = as >= 0 ? c[as + 1] : c[c.length - 1]; map[low(n)] = '(SELECT ' + join(as >= 0 ? c.slice(0, as) : c) + ' ' + tail + ')'; });
                var kind = U(t[i]), rest = t.slice(0, i).concat(t.slice(alias + 1)), fromAt = find(rest, 'FROM'), out = [];
                for (var j = 0; j < rest.length; j++) {
                    if (low(rest[j]) === name && rest[j + 1] === '.') {
                        var col = rest[j + 2]; if (!map[low(col)]) throw err(207, "Invalid column name '" + bare(col) + "'.");
                        out.push(map[low(col)]); if (j < fromAt && (rest[j + 3] === ',' || j + 3 === fromAt)) out.push('AS', col); j += 2;
                    } else out.push(rest[j]);
                }
                if (kind === 'CROSS') { var w = find(out, 'WHERE'), test = 'EXISTS (SELECT 1 ' + tail + ')'; if (w >= 0) out.splice(w + 1, 0, test, 'AND'); else { var o = find(out, 'ORDER'); out.splice(o < 0 ? out.length : o, 0, 'WHERE', test); } }
                return apply(out);
            }
            return t;
        }
        function grouping(t) {
            var g = find(t, 'GROUP'); if (g < 0) return t;
            var k = g + 2, kind = U(t[k]);
            if (!(kind === 'ROLLUP' || kind === 'CUBE' || (kind === 'GROUPING' && U(t[k + 1]) === 'SETS'))) return t;
            var open = kind === 'GROUPING' ? k + 2 : k + 1, e = close(t, open), items = split(t.slice(open + 1, e)), sets = [];
            if (kind === 'ROLLUP') for (var n = items.length; n >= 0; n--) sets.push(items.slice(0, n));
            else if (kind === 'CUBE') for (var m = (1 << items.length) - 1; m >= 0; m--) sets.push(items.filter(function (_, i) { return m >> (items.length - 1 - i) & 1; }));
            else sets = items.map(function (s) { return s[0] === '(' ? split(s.slice(1, -1)) : [s]; });
            var key = function (x) { return join(x).toLowerCase(); }, every = {};
            sets.forEach(function (s) { s.forEach(function (c) { every[key(c)] = 1; }); });
            var sel = find(t, 'SELECT'), from = find(t, 'FROM'), list = split(t.slice(sel + 1, from));
            var order = find(t, 'ORDER', e + 1), tail = order >= 0 ? t.slice(order) : [], having = t.slice(e + 1, order >= 0 ? order : t.length);
            var parts = sets.map(function (s) {
                var on = {}; s.forEach(function (c) { on[key(c)] = 1; });
                var cols = list.map(function (c) { return every[key(c)] && !on[key(c)] ? 'NULL AS ' + c[c.length - 1] : join(c); });
                return 'SELECT ' + cols.join(', ') + ' ' + join(t.slice(from, g)) + (s.length ? ' GROUP BY ' + s.map(join).join(', ') : '') + ' ' + join(having);
            });
            return t.slice(0, sel).concat([parts.join(' UNION ALL ')], tail);
        }
        function offsetFetch(t) {
            var o = find(t, 'OFFSET'); if (o < 0 || !/^ROWS?$/i.test(t[o + 2])) return t;
            var f = find(t, 'FETCH', o), lim = f >= 0 ? t[f + 2] : '-1', endAt = f >= 0 ? f + 5 : o + 3;
            return t.slice(0, o).concat(['LIMIT', lim, 'OFFSET', t[o + 1]], t.slice(endAt));
        }
        function top(t) {
            var s = find(t, 'SELECT'); if (s < 0) return t;
            var p = s + 1; if (/^(DISTINCT|ALL)$/i.test(t[p])) p++;
            if (U(t[p]) !== 'TOP') return t;
            var e = t[p + 1] === '(' ? close(t, p + 1) : p + 1, n = t[p + 1] === '(' ? join(t.slice(p + 2, e)) : t[e], next = e + 1;
            if (U(t[next]) === 'PERCENT') throw err(102, 'TOP ... PERCENT chưa được hỗ trợ.');
            var ties = U(t[next]) === 'WITH' && U(t[next + 1]) === 'TIES'; if (ties) next += 2;
            var res = t.slice(0, p).concat(t.slice(next)), o = find(res, 'ORDER');
            if (!ties) return res.concat(['LIMIT', n]);
            if (o < 0) throw err(1062, 'The TOP N WITH TIES clause is not allowed without a corresponding ORDER BY clause.');
            var from = find(res, 'FROM'), order = join(res.slice(o + 2));
            return res.slice(0, s).concat(['SELECT * FROM (', join(res.slice(s, from)), ', rank() OVER (ORDER BY ' + order + ') AS __r', join(res.slice(from, o)), ') WHERE __r <=', n, 'ORDER BY __r']);
        }
        function rw(t, vars) { return query(literals(names(t), vars), vars); }
        function value(t, vars) { return one('SELECT ' + join(rw(t, vars))); }

        // ── view hệ thống ──
        function sysRows(name) {
            var tabs = all("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'").values;
            var dbs = ['master'].concat(io.databases().filter(function (d) { return low(d) !== 'master'; }));
            if (name === 'sys_databases') return dbs.map(function (d) { return [hash(d), d, 'ONLINE', 'SIMPLE', 160, 'MULTI_USER', 0, 0, 0, 'CHECKSUM', 'OFF', 0, 0]; });
            if (name === 'sys_objects') return tabs.map(function (t) { return [hash(t[0]), t[0], t[1] === 'table' ? 'U' : 'V', t[1] === 'table' ? 'USER_TABLE' : 'VIEW', 0]; })
                .concat(Object.keys(meta.procs).map(function (k) { return [hash(k), meta.procs[k].name, 'P', 'SQL_STORED_PROCEDURE', 0]; }), Object.keys(meta.funcs).map(function (k) { var f = meta.funcs[k]; return [hash(k), f.name, f.table ? 'IF' : 'FN', f.table ? 'SQL_INLINE_TABLE_VALUED_FUNCTION' : 'SQL_SCALAR_FUNCTION', 0]; }), Object.keys(meta.trigs).map(function (k) { return [hash(k), meta.trigs[k].name, 'TR', 'SQL_TRIGGER', 0]; }), Object.keys(meta.seqs).map(function (k) { return [hash(k), k, 'SO', 'SEQUENCE_OBJECT', 0]; }));
            if (name === 'sysobjects') return sysRows('sys_objects').map(function (o) { return [o[0], o[1], o[2], o[2], { U: 3, V: 2, P: 4, TR: 8 }[o[2]] || 0]; });
            if (name === 'sys_tables') return tabs.filter(function (t) { return t[1] === 'table'; }).map(function (t) { return [hash(t[0]), t[0], 'USER_TABLE', 0, 0]; });
            if (name === 'sys_columns' || name === 'sys_indexes' || name === 'sys_dm_db_partition_stats') {
                var out = [];
                tabs.filter(function (t) { return t[1] === 'table'; }).forEach(function (t) {
                    var id = hash(t[0]);
                    if (name === 'sys_columns') all('PRAGMA table_info(' + q(t[0]) + ')').values.forEach(function (c) { out.push([id, c[0] + 1, c[1], c[3] ? 0 : 1]); });
                    else if (name === 'sys_indexes') all('PRAGMA index_list(' + q(t[0]) + ')').values.forEach(function (x, n) { out.push([id, n + 1, x[1].split('__@')[0], 'NONCLUSTERED', x[2], 0]); });
                    else out.push([id, 1, one('SELECT count(*) FROM ' + q(t[0]))]);
                });
                return out;
            }
            if (name === 'sys_database_principals') return [[1, 'dbo', 'S', 'SQL_USER']].concat(Object.keys(meta.roles).concat(Object.keys(meta.users)).map(function (k) { return [principalId(k), meta.roles[k] || meta.users[k], meta.roles[k] ? 'R' : 'S', meta.roles[k] ? 'DATABASE_ROLE' : 'SQL_USER']; }));
            if (name === 'sys_database_role_members') return Object.keys(meta.members).map(function (k) { var p = meta.members[k]; return [principalId(p[0]), principalId(p[1])]; });
            if (name === 'sys_database_permissions') return Object.keys(meta.grants).map(function (k) { var g = meta.grants[k]; return [principalId(g[2]), g[0], 'GRANT', g[1]]; });
            if (name === 'sys_database_files') return [[1, dbName, 'ROWS', 'mô phỏng.mdf', 1024, -1, 8192]];
            return [];
        }
        function systemViews(sql) {
            (sql.match(/\b(?:(?:sys|msdb)_\w+|sysobjects\b)/gi) || []).filter(function (n) { return n.toLowerCase() !== 'sysobjects' || !exists('table', 'sysobjects'); }).forEach(function (n) {
                n = n.toLowerCase();
                if (!SYS[n]) throw err(208, "Invalid object name '" + n.replace('_', '.') + "' (view hệ thống chưa được mô phỏng).");
                var cols = SYS[n].split(' '), rows = sysRows(n);
                db.run('DROP TABLE IF EXISTS temp.' + n);
                db.run('CREATE TEMP TABLE ' + n + ' (' + cols.map(q).join(', ') + ')');
                rows.forEach(function (r) { db.run('INSERT INTO temp.' + n + ' VALUES (' + r.map(lit).join(',') + ')'); });
                if (!rows.length && !noted.sys) { noted.sys = 1; io.log('Lưu ý: các view hệ thống/DMV là mô phỏng, view không có dữ liệu sẽ trả về bảng rỗng.\n'); }
            });
        }

        // SQL Server: tên index chỉ cần khác nhau trong cùng một bảng; SQLite: khác nhau trong cả database
        function indexOwner(name) { return one("SELECT tbl_name FROM sqlite_master WHERE type = 'index' AND lower(name) = lower(" + lit(name) + ')'); }
        function freeName(table) {    // bảng sắp tạo trùng tên một index → đổi tên nội bộ của index đó
            var r = all("SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL AND lower(name) = lower(" + lit(table) + ')').values[0];
            if (!r) return;
            db.run('DROP INDEX ' + q(r[0]));
            db.run(r[2].replace(/(INDEX\s+)("(?:""|[^"])*"|\[[^\]]*\]|\S+)/i, function (_, head) { return head + q(r[0] + '__@' + r[1]); }));
        }
        function indexName(w) {
            var at = find(w, 'INDEX'), on = find(w, 'ON');
            if (U(w[1]) === 'TABLE' || at < 0 || on !== at + 2) return w;
            var name = bare(w[at + 1]), table = bare(w[on + 1]), owner = indexOwner(name);
            var taken = owner !== null ? low(owner) !== low(table) : exists('table', name) || exists('view', name);
            if (taken) { w = w.slice(); w[at + 1] = q(name + '__@' + table); }
            return w;
        }

        // ── CREATE TABLE ──
        // Bỏ các tuỳ chọn lưu trữ mà SSMS tự sinh khi "Generate Scripts": WITH (PAD_INDEX = OFF, …), ON [PRIMARY], TEXTIMAGE_ON,
        // FILLFACTOR, NOT FOR REPLICATION, COLLATE <collation của SQL Server>. ON DELETE / ON UPDATE của khoá ngoại được giữ.
        function storage(d) {
            var out = [];
            for (var i = 0; i < d.length; i++) {
                var u = U(d[i]);
                if (u === 'WITH' && d[i + 1] === '(') { i = close(d, i + 1); continue; }
                if ((u === 'ON' && !/^(DELETE|UPDATE)$/.test(U(d[i + 1]))) || u === 'TEXTIMAGE_ON' || u === 'FILESTREAM_ON') { i++; if (d[i + 1] === '(') i = close(d, i + 1); continue; }
                if (u === 'FILLFACTOR' && d[i + 1] === '=') { i += 2; continue; }
                if (u === 'NOT' && U(d[i + 1]) === 'FOR' && U(d[i + 2]) === 'REPLICATION') { i += 2; continue; }
                if (u === 'COLLATE' && /_(CI|CS|AI|AS|BIN2?|UTF8|SC)(_|$)/i.test(bare(d[i + 1]))) { i++; continue; }
                out.push(d[i]);
            }
            return out;
        }
        function keyColumns(d) {      // PRIMARY KEY (a ASC, b) → ['a', 'b']
            var at = d.indexOf('(');
            return at < 0 ? [] : split(d.slice(at + 1, close(d, at))).map(function (x) { return low(x[0]); });
        }
        function columnDefs(defs, vars) {
            var list = split(defs).map(storage);
            var identity = list.filter(function (d) { return d.some(function (x) { return U(x) === 'IDENTITY'; }); }).map(function (d) { return low(d[0]); });
            return list.filter(function (d) {      // cột IDENTITY đã là PRIMARY KEY trong SQLite: bỏ ràng buộc khoá chính trùng
                var k = U(d[0]) === 'CONSTRAINT' ? 2 : 0;
                return !(U(d[k]) === 'PRIMARY' && identity.length && keyColumns(d).join() === identity.join());
            }).map(function (d) {
                var head = U(d[0]) === 'CONSTRAINT' ? U(d[2]) : U(d[0]);
                var clean = d.filter(function (x) { return !/^(CLUSTERED|NONCLUSTERED|ROWGUIDCOL|SPARSE)$/i.test(x); });
                if (/^(PRIMARY|UNIQUE|FOREIGN|CHECK)$/.test(head)) return join(names(clean));
                var type = String(clean[1]), j = 2;
                if (clean[2] === '(') { var e = close(clean, 2); type += U(clean[3]) === 'MAX' ? '' : join(clean.slice(2, e + 1)).replace(/ /g, ''); j = e + 1; }
                if (/^(NVARCHAR|VARCHAR)$/i.test(type)) type = U(clean[3]) === 'MAX' ? 'TEXT' : type;
                if (/^DATETIME2/i.test(type)) type = 'datetime';
                var rest = [], identityCol = false, pk = false;
                for (; j < clean.length; j++) {
                    var u = U(clean[j]);
                    if (u === 'IDENTITY') { identityCol = true; if (clean[j + 1] === '(') j = close(clean, j + 1); continue; }
                    if (u === 'PRIMARY') pk = true;
                    if (u === 'DEFAULT') {
                        var k = j + 1, ex = clean[k] === '(' ? clean.slice(k, close(clean, k) + 1) : clean[k + 1] === '(' ? clean.slice(k, close(clean, k + 1) + 1) : [clean[k]];
                        var f = U(join(ex).replace(/[() ]/g, ''));
                        var dv = /^(GETDATE|SYSDATETIME|CURRENT_TIMESTAMP)$/.test(f) ? (/^date$/i.test(type) ? "(date('now','localtime'))" : "(datetime('now','localtime'))") : '(' + join(rw(ex, vars)) + ')';
                        rest.push('DEFAULT', dv); j = k + ex.length - 1; continue;
                    }
                    rest.push(clean[j]);
                }
                if (identityCol) return clean[0] + ' INTEGER PRIMARY KEY AUTOINCREMENT';
                // SQL Server bỏ qua khoảng trắng cuối khi so sánh chuỗi (=, khoá chính, khoá ngoại, JOIN): 'A' = 'A   '
                if (/^(N?VARCHAR|N?CHAR|TEXT|NTEXT)\b/i.test(type === 'TEXT' ? type : bare(String(clean[1]))) && !rest.some(function (x) { return U(x) === 'COLLATE'; })) rest.unshift('COLLATE', 'RTRIM');
                if (pk && !/\bNOT NULL\b/i.test(join(rest))) rest.push('NOT NULL');
                return clean[0] + ' ' + type + ' ' + join(names(rest));
            }).join(', ');
        }
        function insertable(table) {
            var def = one('SELECT sql FROM (SELECT type, name, sql FROM sqlite_master UNION ALL SELECT type, name, sql FROM sqlite_temp_master) WHERE type = \'table\' AND lower(name) = lower(' + lit(table) + ')');
            if (!/AUTOINCREMENT/i.test(def || '')) return null;
            return all('PRAGMA table_info(' + q(table) + ')').values.filter(function (c) { return !c[5]; }).map(function (c) { return q(c[1]); }).join(', ');
        }
        function dates(table) {       // '20060223' → '2006-02-23' ở cột kiểu ngày
            if (/^(mdy|dmy)$/.test(dateOrder)) all('PRAGMA table_info(' + q(table) + ')').values.forEach(function (c) {      // '7/4/1996' theo SET DATEFORMAT
                if (!/date/i.test(c[2])) return;
                var n = q(c[1]);
                all('SELECT DISTINCT ' + n + ' FROM ' + q(table) + ' WHERE ' + n + " LIKE '%/%/%'").values.forEach(function (v) {
                    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(.*)$/.exec(v[0]); if (!m) return;
                    var two = function (x) { return ('0' + x).slice(-2); }, mo = dateOrder === 'mdy' ? m[1] : m[2], day = dateOrder === 'mdy' ? m[2] : m[1];
                    db.run('UPDATE ' + q(table) + ' SET ' + n + ' = ' + lit(m[3] + '-' + two(mo) + '-' + two(day) + m[4]) + ' WHERE ' + n + ' = ' + lit(v[0]));
                });
            });
            all('PRAGMA table_info(' + q(table) + ')').values.forEach(function (c) {
                if (!/date/i.test(c[2])) return;
                var n = q(c[1]);
                db.run('UPDATE ' + q(table) + ' SET ' + n + ' = substr(' + n + ',1,4) || \'-\' || substr(' + n + ',5,2) || \'-\' || substr(' + n + ',7,2) WHERE length(' + n + ") = 8 AND " + n + " NOT GLOB '*[^0-9]*'");
            });
        }

        // ── ALTER TABLE … ADD / DROP CONSTRAINT ──
        // SQLite không có lệnh này: sửa câu CREATE TABLE đã lưu (CHECK, FOREIGN KEY, DEFAULT), tạo index (UNIQUE) hoặc dựng lại bảng (PRIMARY KEY).
        var SQLTOK = /'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\/|[\w$\u0080-\uffff]+|\S/g;
        function tableInfo(name) {
            var found = null;
            ['sqlite_master', 'sqlite_temp_master'].forEach(function (m) {
                if (found) return;
                var r = all('SELECT name, sql FROM ' + m + " WHERE type = 'table' AND lower(name) = lower(" + lit(bare(name)) + ')').values[0];
                if (r) found = { master: m, name: r[0], sql: r[1] };
            });
            if (!found) throw err(4902, 'Cannot find the object "' + bare(name) + '" because it does not exist or you do not have permissions.');
            return found;
        }
        // tách câu CREATE TABLE thành { head, defs: [văn bản từng cột / ràng buộc], tail }
        function parts(sql) {
            var re = new RegExp(SQLTOK.source, 'g'), m, d = 0, open = -1, from = 0, defs = [];
            while ((m = re.exec(sql))) {
                if (m[0] === '(') { if (!d++ && open < 0) { open = m.index; from = m.index + 1; } }
                else if (m[0] === ')') { if (!--d) { defs.push(sql.slice(from, m.index).trim()); return { head: sql.slice(0, open), defs: defs, tail: sql.slice(m.index + 1) }; } }
                else if (m[0] === ',' && d === 1) { defs.push(sql.slice(from, m.index).trim()); from = m.index + 1; }
            }
            throw err(102, 'Không đọc được định nghĩa bảng.');
        }
        function build(p) { return p.head + '(' + p.defs.join(', ') + ')' + p.tail; }
        function words(text) { return text.match(new RegExp(SQLTOK.source, 'g')) || []; }
        function rewrite(info, sql) {
            db.run('PRAGMA writable_schema = ON');
            try { db.run('UPDATE ' + info.master + " SET sql = ? WHERE type = 'table' AND name = ?", [sql, info.name]); }
            finally { db.run('PRAGMA writable_schema = RESET'); }
        }
        function rebuild(info, sql) {      // đổi khoá chính / UNIQUE: tạo lại bảng rồi chép dữ liệu (giữ index và trigger)
            var extra = all('SELECT sql FROM ' + info.master + " WHERE type IN ('index', 'trigger') AND tbl_name = " + lit(info.name) + ' AND sql IS NOT NULL').values;
            var cols = all('PRAGMA table_info(' + q(info.name) + ')').values.map(function (c) { return q(c[1]); }).join(', ');
            db.run('PRAGMA foreign_keys = OFF'); db.run('PRAGMA legacy_alter_table = ON'); db.run('SAVEPOINT ts_rebuild');
            try {
                db.run('ALTER TABLE ' + q(info.name) + ' RENAME TO ts_old');
                db.run(info.master === 'sqlite_temp_master' ? sql.replace(/^CREATE\s+TABLE/i, 'CREATE TEMP TABLE') : sql);
                db.run('INSERT INTO ' + q(info.name) + ' (' + cols + ') SELECT ' + cols + ' FROM ts_old');
                db.run('DROP TABLE ts_old');
                extra.forEach(function (x) { db.run(x[0]); });
                db.run('RELEASE ts_rebuild');
            } catch (e) { db.run('ROLLBACK TO ts_rebuild'); db.run('RELEASE ts_rebuild'); throw e; }
            finally { db.run('PRAGMA legacy_alter_table = OFF'); db.run('PRAGMA foreign_keys = ON'); }
        }
        function addConstraint(table, name, d, nocheck, vars) {
            var info = tableInfo(table), p = parts(info.sql), head = U(d[0]), label = name ? 'CONSTRAINT ' + q(bare(name)) + ' ' : '';
            var columns = all('PRAGMA table_info(' + q(info.name) + ')').values;
            var shown = name ? bare(name) : head;
            if (name && constraintAt(info, bare(name))) throw err(2714, "There is already an object named '" + bare(name) + "' in the database.");
            function need(cols) { cols.forEach(function (c) { if (!columns.some(function (x) { return low(x[1]) === c; })) throw err(1911, "Column name '" + c + "' does not exist in the target table or view."); }); }
            if (head === 'PRIMARY') {
                var pk = keyColumns(d); need(pk);
                if (columns.some(function (c) { return c[5]; })) throw err(1779, "Table '" + info.name + "' already has a primary key defined on it.");
                pk.forEach(function (c) { columns.forEach(function (x) { if (low(x[1]) === c && !x[3]) throw err(8111, "Cannot define PRIMARY KEY constraint on nullable column in table '" + info.name + "'."); }); });
                p.defs.push(label + 'PRIMARY KEY (' + pk.map(q).join(', ') + ')');
                return rebuild(info, build(p));
            }
            if (head === 'UNIQUE') {
                var un = keyColumns(d); need(un);
                var ix = name ? bare(name) : 'UQ_' + info.name + '_' + un.join('_');
                return db.run('CREATE UNIQUE INDEX ' + (info.master === 'sqlite_temp_master' ? 'temp.' : '') + q(ix) + ' ON ' + q(info.name) + ' (' + un.map(q).join(', ') + ')');
            }
            if (head === 'DEFAULT') {
                var f = find(d, 'FOR'); if (f < 0) throw err(102, "Incorrect syntax near 'DEFAULT'.");
                var col = low(d[f + 1]); need([col]);
                var ex = d.slice(1, f), fnName = U(join(ex).replace(/[() ]/g, ''));
                var value = /^(GETDATE|SYSDATETIME|CURRENT_TIMESTAMP)$/.test(fnName) ? "(datetime('now','localtime'))" : '(' + join(rw(ex, vars)) + ')';
                var at = -1;
                p.defs.forEach(function (def, n) { if (low(words(def)[0]) === col) at = n; });
                if (words(p.defs[at]).some(function (w) { return U(w) === 'DEFAULT'; })) throw err(1781, 'Column already has a DEFAULT bound to it.');
                p.defs[at] += ' ' + label + 'DEFAULT ' + value;
                return rewrite(info, build(p));
            }
            var text;
            if (head === 'FOREIGN') {
                need(keyColumns(d));
                var r = find(d, 'REFERENCES'); if (r < 0) throw err(102, "Incorrect syntax near 'FOREIGN'.");
                var parent = tableInfo(d[r + 1]);
                text = label + join(names(d));
                p.defs.push(text); rewrite(info, build(p));
                var bad;
                try { bad = !nocheck && all('PRAGMA foreign_key_check(' + q(info.name) + ')').values.some(function (v) { return low(v[2]) === low(parent.name); }); }
                catch (e) {
                    rewrite(info, info.sql);
                    throw err(1776, "There are no primary or candidate keys in the referenced table '" + parent.name + "' that match the referencing column list in the foreign key '" + shown + "'.");
                }
                if (bad) { rewrite(info, info.sql); throw err(547, 'The ALTER TABLE statement conflicted with the FOREIGN KEY constraint "' + shown + '".'); }
                return;
            }
            var open = d.indexOf('('), expr = join(rw(d.slice(open, close(d, open) + 1), vars));
            p.defs.push(label + 'CHECK ' + expr);
            if (!nocheck && all('SELECT 1 FROM ' + q(info.name) + ' WHERE NOT ' + expr + ' LIMIT 1').values.length) throw err(547, 'The ALTER TABLE statement conflicted with the CHECK constraint "' + shown + '".');
            rewrite(info, build(p));
        }
        // tìm ràng buộc đặt tên trong câu CREATE TABLE
        function constraintAt(info, name) {
            var p = parts(info.sql), hit = null;
            p.defs.forEach(function (def, n) {
                var w = words(def);
                for (var i = 0; i < w.length - 1; i++) if (U(w[i]) === 'CONSTRAINT' && low(w[i + 1]) === low(name)) hit = { p: p, def: n, word: w[i], name: w[i + 1], whole: i === 0, kind: U(w[i + 2]) };
            });
            return hit;
        }
        function dropConstraint(table, name, ifExists) {
            var info = tableInfo(table), hit = constraintAt(info, name);
            if (!hit) {
                var ix = all('SELECT name FROM ' + info.master + " WHERE type = 'index' AND tbl_name = " + lit(info.name) + ' AND lower(name) = lower(' + lit(name) + ')').values[0];
                if (ix) return db.run('DROP INDEX ' + q(ix[0]));
                if (ifExists) return;
                throw err(3728, "'" + name + "' is not a constraint.");
            }
            if (hit.whole) hit.p.defs.splice(hit.def, 1);
            else {      // ràng buộc nằm trong định nghĩa cột: cắt từ CONSTRAINT đến hết mệnh đề
                var def = hit.p.defs[hit.def], at = def.search(new RegExp('\\bCONSTRAINT\\s+["\\[`]?' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
                var rest = def.slice(at), next = /\s(CONSTRAINT|NOT\s+NULL|NULL|REFERENCES|CHECK|UNIQUE|PRIMARY|DEFAULT)\b/ig, n, cut = rest.length;
                var skip = rest.search(/\b(DEFAULT|CHECK|REFERENCES|UNIQUE|PRIMARY)\b/i);
                next.lastIndex = skip + 7;
                if ((n = next.exec(rest))) cut = n.index;
                hit.p.defs[hit.def] = (def.slice(0, at) + rest.slice(cut)).trim();
            }
            var sql = build(hit.p);
            if (hit.kind === 'PRIMARY' || hit.kind === 'UNIQUE') rebuild(info, sql); else rewrite(info, sql);
        }
        function alterTable(t, vars) {
            var w = names(t), table = w[2], i = 3, nocheck = false;
            if (U(w[i]) === 'WITH') { nocheck = U(w[i + 1]) === 'NOCHECK'; i += 2; }
            var verb = U(w[i]);
            if ((verb === 'CHECK' || verb === 'NOCHECK') && U(w[i + 1]) === 'CONSTRAINT') {
                tableInfo(table);
                // chỉ tạm bỏ kiểm tra khoá ngoại khi INSERT vào bảng này, trong phạm vi lần chạy; CHECK vẫn kiểm tra
                var off = unchecked[low(table)] || (unchecked[low(table)] = {});
                split(w.slice(i + 2)).forEach(function (x) {
                    var c = low(x[0]);
                    if (verb === 'NOCHECK') off[c] = 1; else if (c === 'all') unchecked[low(table)] = {}; else delete off[c];
                });
                return;
            }
            if (verb === 'ADD') {
                split(w.slice(i + 1)).forEach(function (item) {
                    item = storage(item);
                    var name = null;
                    if (U(item[0]) === 'CONSTRAINT') { name = item[1]; item = item.slice(2); }
                    if (/^(PRIMARY|UNIQUE|FOREIGN|CHECK|DEFAULT)$/.test(U(item[0]))) addConstraint(table, name, item.filter(function (x) { return !/^(CLUSTERED|NONCLUSTERED)$/i.test(x); }), nocheck, vars);
                    else db.run('ALTER TABLE ' + q(tableInfo(table).name) + ' ADD ' + columnDefs(item, vars));
                });
                return;
            }
            if (verb === 'DROP') {
                var kind = U(w[i + 1]) === 'COLUMN' ? 'COLUMN' : 'CONSTRAINT', j = i + 1;
                if (U(w[j]) === kind) j++;
                var ifx = U(w[j]) === 'IF'; if (ifx) j += 2;
                split(w.slice(j)).forEach(function (x) {
                    if (kind === 'CONSTRAINT') return dropConstraint(table, bare(x[0]), ifx);
                    var info = tableInfo(table);
                    if (ifx && !all('PRAGMA table_info(' + q(info.name) + ')').values.some(function (c) { return low(c[1]) === low(x[0]); })) return;
                    db.run('ALTER TABLE ' + q(info.name) + ' DROP COLUMN ' + q(bare(x[0])));
                });
                return;
            }
            db.run(join(rw(t, vars)));
        }

        // Cắt khoảng trắng thừa ở CUỐI chuỗi sau khi INSERT/UPDATE (giữ đủ dòng; khoảng trắng đầu và giữa giữ nguyên)
        function trimTail(table) {
            all('PRAGMA table_info(' + q(table) + ')').values.forEach(function (c) {
                if (!/char|text/i.test(c[2])) return;
                var n = q(c[1]);
                db.run('UPDATE ' + q(table) + ' SET ' + n + ' = rtrim(' + n + ", ' ') WHERE " + n + " LIKE '% '");
            });
        }

        // ── DML + trigger AFTER ──
        function dml(sql, table, event, vars) {
            var trigs = Object.keys(meta.trigs).map(function (k) { return meta.trigs[k]; }).filter(function (g) { return low(g.table) === low(table) && (!event || g.events.indexOf(event) >= 0); });
            if (trigs.length && depth > 8) throw err(217, 'Maximum stored procedure, function, trigger, or view nesting level exceeded.');
            var fkOff = event === 'INSERT' && !trancount && Object.keys(unchecked[low(table)] || {}).length > 0;
            if (fkOff) db.run('PRAGMA foreign_keys = OFF');     // phải đặt trước SAVEPOINT
            db.run('SAVEPOINT ts_dml');
            var made = [];
            try {
                if (trigs.length) {
                    var cols = all('PRAGMA table_info(' + q(table) + ')').values.map(function (c) { return q(c[1]); });
                    ['inserted', 'deleted'].forEach(function (n) { db.run('DROP TABLE IF EXISTS temp.' + n); db.run('CREATE TEMP TABLE ' + n + ' AS SELECT * FROM ' + q(table) + ' WHERE 0'); });
                    [['INSERT', 'new'], ['DELETE', 'old'], ['UPDATE', 'new', 'old']].forEach(function (g) {
                        var body = g.slice(1).map(function (w) { return 'INSERT INTO ' + (w === 'new' ? 'inserted' : 'deleted') + ' VALUES (' + cols.map(function (c) { return w + '.' + c; }).join(',') + ');'; }).join(' ');
                        db.run('CREATE TEMP TRIGGER ts_cap_' + g[0] + ' AFTER ' + g[0] + ' ON main.' + q(table) + ' BEGIN ' + body + ' END'); made.push('ts_cap_' + g[0]);
                    });
                }
                db.run(sql);
                var n = db.getRowsModified();
                if (event !== 'DELETE') dates(table);
                made.forEach(function (m) { db.run('DROP TRIGGER ' + m); }); made = [];
                if (event !== 'DELETE') trimTail(table);      // sau khi gỡ trigger ghi inserted/deleted
                if (trigs.length) {
                    depth++;
                    try { trigs.forEach(function (g) { runList(parse(g.body), {}); }); } finally { depth--; }
                    db.run('DROP TABLE IF EXISTS temp.inserted'); db.run('DROP TABLE IF EXISTS temp.deleted');
                }
                db.run('RELEASE ts_dml');
                rowcount = n;
                if (event === 'INSERT') identity = one('SELECT last_insert_rowid()');
            } catch (e) {
                made.forEach(function (m) { db.run('DROP TRIGGER IF EXISTS ' + m); });
                try { db.run('ROLLBACK TO ts_dml'); db.run('RELEASE ts_dml'); } catch (_) { }
                throw e;
            } finally { if (fkOff) db.run('PRAGMA foreign_keys = ON'); }
        }
        function merge(t, vars) {
            var i = 1; if (U(t[i]) === 'INTO') i++;
            var target = names(t.slice(i, find(t, 'USING'))), table = target[0], ta = target.length > 1 ? target[target.length - 1] : table;
            var us = find(t, 'USING'), on = find(t, 'ON', us), src = rw(t.slice(us + 1, on), vars);
            var when = []; for (var w = find(t, 'WHEN', on); w >= 0; w = find(t, 'WHEN', w + 1)) when.push(w);
            var outAt = find(t, 'OUTPUT'), cond = join(rw(t.slice(on + 1, when[0]), vars));
            var srcAlias = src[src.length - 1];
            db.run('DROP TABLE IF EXISTS temp.ts_src'); db.run('CREATE TEMP TABLE ts_src AS SELECT * FROM ' + join(src));
            var from = 'temp.ts_src AS ' + srcAlias, log = [];
            var matched = all('SELECT ' + ta + '.rowid, ' + srcAlias + '.rowid FROM ' + table + ' AS ' + ta + ' JOIN ' + from + ' ON ' + cond).values;
            var fresh = all('SELECT ' + srcAlias + '.rowid FROM ' + from + ' WHERE NOT EXISTS (SELECT 1 FROM ' + table + ' AS ' + ta + ' WHERE ' + cond + ')').values;
            when.forEach(function (at, n) {
                var clause = t.slice(at, when[n + 1] || (outAt >= 0 ? outAt : t.length)), then = find(clause, 'THEN'), head = U(join(clause.slice(0, then))), act = clause.slice(then + 1);
                if (head === 'WHEN MATCHED' && U(act[0]) === 'UPDATE') matched.forEach(function (m) { dml('UPDATE ' + table + ' AS ' + ta + ' SET ' + join(rw(act.slice(2), vars)) + ' FROM ' + from + ' WHERE ' + ta + '.rowid = ' + m[0] + ' AND ' + srcAlias + '.rowid = ' + m[1], bare(table), 'UPDATE', vars); log.push(['UPDATE', m[0]]); });
                else if (head === 'WHEN MATCHED' && U(act[0]) === 'DELETE') matched.forEach(function (m) { dml('DELETE FROM ' + table + ' WHERE rowid = ' + m[0], bare(table), 'DELETE', vars); log.push(['DELETE', null]); });
                else if (/^WHEN NOT MATCHED( BY TARGET)?$/.test(head) && U(act[0]) === 'INSERT') {
                    var v = find(act, 'VALUES');
                    fresh.forEach(function (f) { dml('INSERT INTO ' + table + ' ' + join(act.slice(1, v)) + ' SELECT ' + join(rw(act.slice(v + 2, act.length - 1), vars)) + ' FROM ' + from + ' WHERE ' + srcAlias + '.rowid = ' + f[0], bare(table), 'INSERT', vars); log.push(['INSERT', one('SELECT last_insert_rowid()')]); });
                } else throw err(102, 'MERGE: mệnh đề "' + head + '" chưa được hỗ trợ.');
            });
            rowcount = log.length;
            if (outAt >= 0) {
                var items = split(t.slice(outAt + 1)), columns = items.map(function (c) { return U(c[0]) === '$ACTION' ? '$action' : bare(c[c.length - 1]); });
                show({ columns: columns, values: log.map(function (l) { return items.map(function (c) { if (U(c[0]) === '$ACTION') return l[0]; if (low(c[0]) !== 'inserted') throw err(102, 'MERGE OUTPUT mới hỗ trợ $action và inserted.cột.'); return l[1] === null ? null : one('SELECT ' + c[2] + ' FROM ' + table + ' WHERE rowid = ' + l[1]); }); }) });
            }
        }

        // ── SELECT (kể cả FOR JSON / FOR XML) ──
        function select(t, vars) {
            var f = find(t, 'FOR'), mode = null, tail = [];
            if (f >= 0 && /^(JSON|XML)$/i.test(t[f + 1])) { mode = U(t[f + 1]); tail = t.slice(f + 2); t = t.slice(0, f); }
            var into = find(t, 'INTO');
            if (into >= 0) { var target = names(t.slice(into + 1, find(t, 'FROM', into) < 0 ? t.length : find(t, 'FROM', into))); t = t.slice(0, into).concat(t.slice(into + 1 + (find(t, 'FROM', into) < 0 ? t.length : find(t, 'FROM', into)) - into - 1)); }
            var sql = join(rw(t, vars)); systemViews(sql);
            if (into >= 0) { db.run('CREATE ' + (/^tmp_/.test(target[0]) ? 'TEMP ' : '') + 'TABLE ' + join(target) + ' AS ' + sql); return; }
            var r = all(sql);
            if (vars['#rowcount']) r.values = r.values.slice(0, vars['#rowcount']);
            rowcount = r.values.length;
            if (!mode) return show(r);
            var root_ = null, rowName = 'row', m;
            var text = join(tail);
            if ((m = /ROOT \( '([^']*)' \)/i.exec(text))) root_ = m[1]; else if (/\bROOT\b/i.test(text)) root_ = 'root';
            if ((m = /PATH \( '([^']*)' \)/i.exec(text))) rowName = m[1];
            var objs = r.values.map(function (v) { var o = {}; r.columns.forEach(function (c, i) { if (v[i] !== null) o[c] = v[i]; }); return o; });
            if (mode === 'JSON') { var w = {}; if (root_) w[root_] = objs; return show({ columns: ['JSON'], values: [[JSON.stringify(root_ ? w : objs)]] }); }
            var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
            var xml = objs.map(function (o) { return '<' + rowName + '>' + Object.keys(o).map(function (k) { return '<' + k + '>' + esc(o[k]) + '</' + k + '>'; }).join('') + '</' + rowName + '>'; }).join('');
            show({ columns: ['XML'], values: [[root_ ? '<' + root_ + '>' + xml + '</' + root_ + '>' : xml]] });
        }

        // ── module: view / procedure / function / trigger ──
        function moduleStmt(s) {
            var t = s.t, i = s.at + 1, p = names(t.slice(i, i + 8)), name = p[0], k = low(name), rest = t.slice(i + (t[i + 1] === '.' ? 3 : 1));
            var as = find(rest, 'AS');
            var dup = function (there) { if (there && !s.alter) throw err(2714, "There is already an object named '" + bare(name) + "' in the database."); };
            if (s.kind === 'VIEW') {
                dup(exists('view', bare(name)));
                var sql = join(rw(rest.slice(as + 1), {}));
                db.run('DROP VIEW IF EXISTS ' + name); db.run('CREATE VIEW ' + name + ' AS ' + sql); return;
            }
            if (s.kind === 'TRIG') {
                dup(meta.trigs[k]);
                var on = find(rest, 'ON'), tb = names(rest.slice(on + 1, as))[0], head = U(join(rest.slice(on + 1, as)));
                if (/INSTEAD OF/.test(head)) throw err(102, 'INSTEAD OF trigger chưa được hỗ trợ.');
                meta.trigs[k] = { name: bare(name), table: bare(tb), events: ['INSERT', 'UPDATE', 'DELETE'].filter(function (e) { return head.indexOf(e) >= 0; }), body: join(rest.slice(as + 1)) };
                return;
            }
            if (s.kind === 'PROC') {
                dup(meta.procs[k]);
                meta.procs[k] = { name: bare(name), params: params(rest.slice(0, as)), body: join(rest.slice(as + 1)) }; return;
            }
            dup(meta.funcs[k]);
            var pe = close(rest, 0), ps = params(rest.slice(1, pe)), ret = find(rest, 'RETURNS'), isTable = U(rest[ret + 1]) === 'TABLE';
            var body = rest.slice(find(rest, isTable ? 'RETURN' : 'AS', ret) + 1);
            if (isTable) { while (body[0] === '(' && close(body, 0) === body.length - 1) body = body.slice(1, -1); }
            meta.funcs[k] = { name: bare(name), params: ps.map(function (x) { return x.name; }), table: isTable, body: isTable ? body : join(body) };
            if (!isTable) scalar(k);
        }
        function params(t) {
            if (t[0] === '(' && close(t, 0) === t.length - 1) t = t.slice(1, -1);
            return split(t).filter(function (d) { return d.length; }).map(function (d) { var eq = d.indexOf('='); return { name: d[0].toLowerCase(), dflt: eq < 0 ? null : d.slice(eq + 1), out: /^(OUT|OUTPUT)$/i.test(d[d.length - 1]) }; });
        }
        function scalar(k) {
            var f = meta.funcs[k], call = function () {
                var vars = {}, a = arguments; f.params.forEach(function (p, i) { vars[p] = { v: a[i] === undefined ? null : a[i] }; });
                if (++depth > 32) throw err(217, 'Maximum nesting level exceeded.');
                try { runList(parse(f.body), vars); return null; }
                catch (e) { if (e.ret !== undefined) return e.ret; throw e; }
                finally { depth--; }
            };
            f.isScalar = 1;
            Object.defineProperty(call, 'length', { value: f.params.length });
            db.create_function(k, call);
        }
        function parse(text) { return parser(tokens({ text: text, line: 1 })).list(false); }

        // ── thủ tục gọi bằng EXEC ──
        function exec(t, vars) {
            var i = 1, into = null;
            if (t[i] && t[i][0] === '@' && t[i + 1] === '=') { into = t[i].toLowerCase(); i += 2; }
            var p = names(t.slice(i)), name = low(p[0]).replace(/^sys_/, ''), args = split(p.slice(1));
            if (name === 'sp_executesql') {
                var sql = value(args[0], vars), inner = {};
                if (args[1]) {
                    var decl = params(parser(tokens({ text: String(value(args[1], vars)), line: 1 })).list(false)[0].t);
                    args.slice(2).forEach(function (a, n) { var named = a[1] === '='; inner[named ? a[0].toLowerCase() : decl[n].name] = { v: value(named ? a.slice(2) : a, vars) }; });
                }
                return runList(parse(sql), inner);
            }
            if (name === 'sp_help' && args.length) {
                var tn = String(args[0][0]).replace(/['"]/g, '').replace(/^dbo\./i, '');
                if (!exists('table', tn)) throw err(15009, "The object '" + tn + "' does not exist in database '" + dbName + "'.");
                return show({ columns: ['Column_name', 'Type', 'Nullable', 'PrimaryKey'], values: all('PRAGMA table_info(' + q(tn) + ')').values.map(function (c) { return [c[1], c[2], c[3] ? 'no' : 'yes', c[5] ? 'yes' : 'no']; }) });
            }
            if (name === 'sp_databases') return show({ columns: ['DATABASE_NAME'], values: io.databases().map(function (d) { return [d]; }) });
            if (name === 'sp_tables' || name === 'sp_help') return show(all("SELECT " + lit(dbName) + " AS TABLE_QUALIFIER, 'dbo' AS TABLE_OWNER, name AS TABLE_NAME, upper(type) AS TABLE_TYPE FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'"));
            var proc = meta.procs[name];
            if (!proc) throw err(2812, "Could not find stored procedure '" + bare(p[0]) + "'.");
            var scope = {};
            proc.params.forEach(function (prm, n) {
                var a = args.filter(function (x) { return x[0] && x[0].toLowerCase() === prm.name && x[1] === '='; })[0];
                a = a ? a.slice(2) : args[n] && args[n][1] !== '=' ? args[n] : prm.dflt;
                if (!a) throw err(201, "Procedure '" + proc.name + "' expects parameter '" + prm.name + "', which was not supplied.");
                if (/^(OUT|OUTPUT)$/i.test(a[a.length - 1])) a = a.slice(0, -1);
                scope[prm.name] = { v: value(a, vars), from: a[0] };
            });
            if (++depth > 32) throw err(217, 'Maximum nesting level exceeded.');
            var status = 0;
            try { runList(parse(proc.body), scope); }
            catch (e) { if (e.ret === undefined) throw e; status = e.ret; }
            finally { depth--; }
            proc.params.forEach(function (prm) { if (prm.out && vars[low(scope[prm.name].from)]) vars[low(scope[prm.name].from)].v = scope[prm.name].v; });
            if (into) vars[into].v = status;
        }

        // ── một câu lệnh ──
        function statement(t, vars) {
            var a = U(t[0]), b = U(t[1]), name, sql, m;
            if (a === 'USE') { dbName = bare(t[1]); io.use(dbName); return; }
            if (a === 'PRINT') { var v = value(t.slice(1), vars); io.log((v === null ? '' : v) + '\n'); return; }
            if (a === 'DECLARE') {
                if (find(t, 'CURSOR') >= 0) { cursors[t[1].toLowerCase()] = { sql: t.slice(find(t, 'FOR') + 1), rows: null }; return; }
                split(t.slice(1)).forEach(function (d) {
                    var n = d[0].toLowerCase(), k = U(d[1]) === 'AS' ? 2 : 1;
                    if (U(d[k]) === 'TABLE') { tableVars[n] = 'tv_' + n.slice(1); db.run('DROP TABLE IF EXISTS temp.' + tableVars[n]); db.run('CREATE TEMP TABLE ' + tableVars[n] + ' (' + columnDefs(d.slice(k + 2, -1), vars) + ')'); return; }
                    var eq = d.indexOf('=');
                    vars[n] = { v: eq < 0 ? null : value(d.slice(eq + 1), vars) };
                });
                return;
            }
            if (a === 'SET') {
                if (b === 'DATEFORMAT') dateOrder = low(t[2]);
                if (b === 'ROWCOUNT') vars['#rowcount'] = Number(value(t.slice(2), vars)) || 0;
                if (t[1][0] === '@') {
                    var vn = t[1].toLowerCase(); if (!vars[vn]) throw err(137, 'Must declare the scalar variable "' + t[1] + '".');
                    var op = t[2]; vars[vn].v = value(op === '=' ? t.slice(3) : [t[1], op[0], '('].concat(t.slice(3), [')']), vars);
                }
                return;     // SET NOCOUNT / XACT_ABORT ... : bỏ qua
            }
            if (a === 'BEGIN') { if (!trancount++) { db.run('BEGIN'); saves = []; } return; }
            if (a === 'SAVE') { var sv = t[2]; if (!trancount) throw err(628, 'Cannot issue SAVE TRANSACTION when there is no active transaction.'); saves.push(low(sv)); db.run('SAVEPOINT ' + q('u_' + low(sv))); return; }
            if (a === 'COMMIT') { if (!trancount) throw err(3902, 'The COMMIT TRANSACTION request has no corresponding BEGIN TRANSACTION.'); if (!--trancount) db.run('COMMIT'); return; }
            if (a === 'ROLLBACK') {
                if (!trancount) throw err(3903, 'The ROLLBACK TRANSACTION request has no corresponding BEGIN TRANSACTION.');
                var to = t[2] ? low(t[2][0] === '@' ? vars[t[2].toLowerCase()].v : t[2]) : null;
                if (to && saves.indexOf(to) >= 0) db.run('ROLLBACK TO ' + q('u_' + to)); else { db.run('ROLLBACK'); trancount = 0; }
                return;
            }
            if (a === 'THROW') {
                if (!t[1]) { if (!lastError) throw err(10704, 'To rethrow an error, a THROW statement must be used inside a CATCH block.'); throw lastError; }
                var p = split(t.slice(1)); throw err(value(p[0], vars), value(p[1], vars));
            }
            if (a === 'RAISERROR') { var rp = split(t.slice(2, close(t, 1))); var msg = value(t.slice(2, close(t, 1)).slice(0, rp[0].length), vars); if (value(rp[1], vars) > 10) throw err(50000, msg); io.log(msg + '\n'); return; }
            if (a === 'RETURN') { var e = err(0, 'RETURN'); e.ret = t[1] ? value(t.slice(1), vars) : 0; throw e; }
            if (a === 'BREAK' || a === 'CONTINUE') { var s = err(0, a); s.jump = a; throw s; }
            if (a === 'EXEC' || a === 'EXECUTE') return exec(t, vars);
            if (a === 'OPEN') { var c = cursors[low(t[1])]; if (!c) throw err(16916, "A cursor with the name '" + t[1] + "' does not exist."); c.rows = all(join(rw(c.sql, vars))).values; c.pos = 0; return; }
            if (a === 'FETCH') {
                var at = find(t, 'FROM'), cur = cursors[low(t[at >= 0 ? at + 1 : 1])];
                if (!cur || !cur.rows) throw err(16917, 'Cursor is not open.');
                var row = cur.rows[cur.pos];
                fetchStatus = row ? 0 : -1;
                if (row) { cur.pos++; split(t.slice(find(t, 'INTO') + 1)).forEach(function (x, n) { vars[x[0].toLowerCase()].v = row[n]; }); }
                return;
            }
            if (a === 'CLOSE') { if (cursors[low(t[1])]) cursors[low(t[1])].rows = null; return; }
            if (a === 'DEALLOCATE') { delete cursors[low(t[1])]; return; }
            if (a === 'DBCC') {
                if (b === 'CHECKDB') { var res = all('PRAGMA integrity_check').values; if (res[0][0] !== 'ok') throw err(8990, 'CHECKDB: ' + res[0][0]); io.log('DBCC CHECKDB (mô phỏng bằng integrity_check): không có lỗi.\n'); return; }
                if (b === 'CHECKCONSTRAINTS') { var bad = all('PRAGMA foreign_key_check'); if (bad.values.length) return show(bad); io.log('DBCC CHECKCONSTRAINTS (mô phỏng: chỉ kiểm tra khoá ngoại): không có vi phạm.\n'); return; }
                io.log('DBCC ' + b + ': chế độ mô phỏng không hỗ trợ, đã bỏ qua.\n'); return;
            }
            if (a === 'GRANT' || a === 'DENY' || a === 'REVOKE') {
                if (a !== 'GRANT') { io.log(a + ': chưa mô phỏng, đã bỏ qua.\n'); return; }
                var on = find(t, 'ON'), to2 = find(t, 'TO'), obj = names(t.slice(on + 1, to2)).map(bare).join('');
                meta.grants[U(t[1]) + '|' + obj + '|' + low(t[to2 + 1])] = [U(t[1]), obj, low(t[to2 + 1])]; return;
            }
            if ((a === 'CREATE' || a === 'ALTER' || a === 'DROP') && b === 'DATABASE') {
                var dn = bare(t[U(t[2]) === 'IF' ? 4 : 2]);
                if (a === 'CREATE') io.create(dn); else if (a === 'DROP') io.drop(dn);
                return;
            }
            if ((a === 'CREATE' || a === 'ALTER' || a === 'DROP') && (b === 'ROLE' || b === 'USER')) {
                var pool = b === 'ROLE' ? meta.roles : meta.users, who = low(t[2]);
                if (a === 'CREATE') { if (principalId(who)) throw err(15023, "User, group, or role '" + bare(t[2]) + "' already exists in the current database."); pool[who] = bare(t[2]); }
                else if (a === 'DROP') delete pool[who];
                else { var member = low(t[5]); if (!meta.roles[who] || !principalId(member)) throw err(15151, 'Cannot find the role or member.'); if (U(t[3]) === 'ADD') meta.members[who + '|' + member] = [who, member]; else delete meta.members[who + '|' + member]; }
                return;
            }
            if (a === 'CREATE' && b === 'SEQUENCE') {
                name = low(names(t.slice(2))[0]); if (meta.seqs[name]) throw err(2714, "There is already an object named '" + name + "' in the database.");
                var sw = find(t, 'START'), inc = find(t, 'INCREMENT');
                meta.seqs[name] = { next: sw < 0 ? 1 : Number(t[sw + 2] === '-' ? -t[sw + 3] : t[sw + 2]), inc: inc < 0 ? 1 : Number(t[inc + 2] === '-' ? -t[inc + 3] : t[inc + 2]) }; return;
            }
            if (a === 'CREATE' && b === 'TABLE') {
                var p2 = names(t.slice(2)); name = p2[0];
                if (exists('table', bare(name))) throw err(2714, "There is already an object named '" + bare(name) + "' in the database.");
                freeName(bare(name));
                db.run('CREATE ' + (/^tmp_/.test(name) ? 'TEMP ' : '') + 'TABLE ' + name + ' (' + columnDefs(p2.slice(2, close(p2, 1)), vars) + ')'); return;
            }
            if (a === 'CREATE') {
                var w = names(t).filter(function (x) { return !/^(CLUSTERED|NONCLUSTERED)$/i.test(x); }), inc2 = find(w, 'INCLUDE');
                if (inc2 >= 0) w.splice(inc2, close(w, inc2 + 1) - inc2 + 1);
                var paren = w.indexOf('(');
                if (U(w[1]) !== 'TABLE' && find(w, 'INDEX') >= 0 && paren > 0) { var end = close(w, paren); w = w.slice(0, end + 1).concat(storage(w.slice(end + 1))); }
                db.run(join(indexName(w))); return;
            }
            if (a === 'DROP') {
                var j = 2, ifx = U(t[j]) === 'IF'; if (ifx) j += 2;
                split(names(t.slice(j))).forEach(function (x) {
                    name = bare(x[0]);
                    if (b === 'INDEX' && U(x[1]) === 'ON' && indexOwner(name + '__@' + bare(x[2])) !== null) name += '__@' + bare(x[2]);
                    var k = name.toLowerCase();
                    var store = { PROCEDURE: meta.procs, PROC: meta.procs, FUNCTION: meta.funcs, TRIGGER: meta.trigs, SEQUENCE: meta.seqs }[b];
                    var there = store ? !!store[k] : exists(b.toLowerCase(), name);
                    if (!there) { if (ifx) return; throw err(3701, "Cannot drop the " + b.toLowerCase() + " '" + name + "', because it does not exist or you do not have permission."); }
                    if (store) delete store[k];
                    else db.run('DROP ' + b + ' ' + q(name));
                    if (b === 'TABLE') Object.keys(meta.trigs).forEach(function (g) { if (low(meta.trigs[g].table) === k) delete meta.trigs[g]; });
                });
                return;
            }
            if (a === 'ALTER' && b === 'TABLE') return alterTable(t, vars);
            if (a === 'ALTER' && b === 'INDEX' || a === 'UPDATE' && b === 'STATISTICS') { io.log(a + ' ' + b + ': không cần trong chế độ mô phỏng.\n'); return; }
            if (a === 'SELECT' && t[1] && t[1][0] === '@' && t[2] === '=') {
                var items = split(t.slice(1, find(t, 'FROM') < 0 ? t.length : find(t, 'FROM'))), tail = find(t, 'FROM') < 0 ? [] : t.slice(find(t, 'FROM'));
                var got = all(join(rw(['SELECT'].concat(items.map(function (x) { return x.slice(2).join(' '); }).join(' , ').split(' '), tail), vars))).values;
                if (got.length) items.forEach(function (x, n) { vars[x[0].toLowerCase()].v = got[got.length - 1][n]; });
                rowcount = got.length; return;
            }
            if (a === 'SELECT' || a === '(') return select(t, vars);
            if (a === 'WITH' || a === 'INSERT' || a === 'UPDATE' || a === 'DELETE') {
                var verbAt = a === 'WITH' ? [find(t, 'INSERT'), find(t, 'UPDATE'), find(t, 'DELETE')].filter(function (x) { return x >= 0; })[0] : 0;
                if (verbAt === undefined) return select(t, vars);
                if (find(t, 'OUTPUT') >= 0) throw err(102, 'Mệnh đề OUTPUT mới hỗ trợ trong MERGE.');
                var verb = U(t[verbAt]), head = t.slice(0, verbAt), body = t.slice(verbAt + 1);
                if (U(body[0]) === (verb === 'INSERT' ? 'INTO' : 'FROM')) body = body.slice(1);
                body = names(body);
                var table = body[0];
                // INSERT không ghi danh sách cột: SQL Server tự bỏ qua cột IDENTITY
                if (verb === 'INSERT' && (/^(VALUES|SELECT)$/i.test(body[1]) || body[1] === '(' && U(body[2]) === 'SELECT')) {
                    var cols = insertable(tableVars[String(table).toLowerCase()] || bare(table));
                    if (cols) body = [table, '(', cols, ')'].concat(body.slice(1));
                }
                var full = head.concat(verb === 'INSERT' ? ['INSERT', 'INTO'] : verb === 'DELETE' ? ['DELETE', 'FROM'] : ['UPDATE'], body);
                sql = join(rw(full, vars));
                if (tableVars[String(table).toLowerCase()]) table = tableVars[table.toLowerCase()];
                systemViews(sql);
                return dml(sql, bare(table), verb, vars);
            }
            if (a === 'TRUNCATE') { var tt = bare(names(t.slice(2))[0]); db.run('DELETE FROM ' + q(tt)); return; }
            if (a === 'MERGE') return merge(t, vars);
            throw err(102, "Câu lệnh '" + t[0] + "' chưa được hỗ trợ trong chế độ SQL Server mô phỏng.");
        }
        function wrap(e) {
            if (e.num !== undefined) return e;
            var m = String(e.message || e), x;
            if ((x = /UNIQUE constraint failed: (.*)/.exec(m))) return err(2627, 'Violation of PRIMARY KEY or UNIQUE constraint. Cannot insert duplicate key (' + x[1] + ').');
            if (/FOREIGN KEY constraint/.test(m)) return err(547, 'The statement conflicted with the FOREIGN KEY constraint.');
            if ((x = /CHECK constraint failed: (.*)/.exec(m))) return err(547, 'The statement conflicted with the CHECK constraint (' + x[1] + ').');
            if ((x = /NOT NULL constraint failed: (.*)/.exec(m))) return err(515, "Cannot insert the value NULL into column '" + x[1] + "'; column does not allow nulls.");
            if ((x = /no such table: (?:main\.|temp\.)?(.*)/.exec(m))) return err(208, "Invalid object name '" + x[1] + "'.");
            if ((x = /no such column: (.*)/.exec(m))) return err(207, "Invalid column name '" + x[1] + "'.");
            if ((x = /no such function: (.*)/.exec(m))) return err(195, "'" + x[1] + "' is not a recognized built-in function name.");
            return err(102, m);
        }
        function run(s, vars) {
            if (++steps > 200000) throw err(0, 'Script chạy quá nhiều bước (vòng lặp vô hạn?).');
            if (s.k === 'block') return runList(s.body, vars);
            if (s.k === 'if' || s.k === 'while') {
                var test = function () { return one('SELECT CASE WHEN ' + condition(s.cond, vars) + ' THEN 1 ELSE 0 END') === 1; };
                if (s.k === 'if') return test() ? run(s.then, vars) : s.other && run(s.other, vars);
                while (test()) {
                    if (++steps > 200000) throw err(0, 'Script chạy quá nhiều bước (vòng lặp vô hạn?).');
                    try { run(s.then, vars); } catch (e) { if (e.jump === 'BREAK') break; if (e.jump !== 'CONTINUE') throw e; }
                }
                return;
            }
            if (s.k === 'try') {
                try { runList(s.body, vars); }
                catch (e) {
                    if (e.ret !== undefined || e.jump) throw e;
                    var prev = lastError; lastError = wrap(e);
                    try { runList(s.fail, vars); } finally { lastError = prev; }
                }
                return;
            }
            if (s.k === 'module') return moduleStmt(s);
            statement(s.t, vars);
        }
        function condition(c, vars) { var sql = join(rw(c, vars)); systemViews(sql); return sql; }
        function runList(list, vars) {
            list.forEach(function (s) {
                try { run(s, vars); }
                catch (e) { if (e.ret !== undefined || e.jump) throw e; e = wrap(e); if (!e.line) e.line = s.line; throw e; }
            });
        }
        Object.keys(meta.funcs).forEach(function (k) { if (!meta.funcs[k].table) scalar(k); });
        return {
            batch: function (b) {
                tableVars = {}; cursors = {}; lastError = null;
                var vars = {};
                try { runList(parser(tokens(b)).list(false), vars); }
                catch (e) {
                    if (e.ret !== undefined) return null;
                    e = wrap(e);
                    var line = e.line || b.line;
                    return 'Msg ' + e.num + ', Level 16, State 1, Line ' + line + '\n' + e.message;
                }
                return null;
            },
            finish: function () {
                if (trancount) { db.run('ROLLBACK'); trancount = 0; io.log('Lưu ý: giao dịch chưa COMMIT đã được ROLLBACK khi script kết thúc.\n'); }
                return meta;
            }
        };
    }

    // io: { emit, log, db, use(name), create(name), drop(name), hasDb(name), databases() }
    function run(SQL, src, io) {
        var db = new SQL.Database(), errors = [];
        var outside = io.outside || function (fn) { return fn(); };
        try {
            register(db);
            var ctx = outside(function () { return root.SqliteStore.restore(db, root.SqlJs.exportState()); });
            db.run('PRAGMA foreign_keys = ON');
            var m = machine(db, io);
            batches(src).forEach(function (b) {
                var e = m.batch(b);
                if (e) { errors.push(e); io.log(e + '\n', 'err'); }
            });
            var meta = m.finish();
            db.run('PRAGMA foreign_keys = OFF');
            outside(function () { root.SqlJs.importState(root.SqliteStore.capture(db, ctx)); });
            var saved = root.SqlJs.routines('tsql');
            Object.keys(meta).forEach(function (k) { saved[k] = meta[k]; });
        } finally { db.close(); }
        return errors;
    }
    root.TSql = { run: run };
})(typeof window !== 'undefined' ? window : globalThis);
