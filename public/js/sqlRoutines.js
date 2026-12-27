// public/js/sqlRoutines.js — phần "lập trình" của chế độ MySQL: stored procedure, function, trigger,
// biến (@x, DECLARE), IF / CASE / WHILE / REPEAT / LOOP, cursor, handler, SIGNAL, và các hàm riêng của MySQL.
(function (root) {
    'use strict';
    var MAX_STEPS = 100000, MAX_DEPTH = 32;
    var up = function (t) { return String(t || '').toUpperCase(); };
    var bare = function (t) { return String(t || '').replace(/^[`']|[`']$/g, ''); };
    function fail(msg, state) { var e = new Error(msg); e.sqlstate = state; throw e; }
    function join(t) { return t.join(' ').replace(/ \. /g, '.'); }
    function isWord(t) { return /^[A-Za-z_\u0080-\uffff@`]/.test(String(t)); }
    function lit(v, real) {
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'number') {
            var s = String(v); if (real && Number.isInteger(v)) s += '.0';
            return v < 0 ? '( ' + s + ' )' : s;
        }
        return "'" + String(v).replace(/'/g, "''") + "'";
    }
    // Cắt theo dấu phẩy ở ngoài cùng
    function commas(t) {
        var out = [[]], d = 0;
        t.forEach(function (x) { if (x === '(') d++; if (x === ')') d--; if (x === ',' && !d) out.push([]); else out[out.length - 1].push(x); });
        return out;
    }
    function closing(t, i) { for (var d = 0; i < t.length; i++) { if (t[i] === '(') d++; else if (t[i] === ')' && !--d) return i; } fail('Thiếu dấu ")"'); }

    // ───── Phân tích thân procedure/trigger/function thành cây lệnh ─────
    function parseBody(t) {
        var i = 0;
        function peek(k) { return up(t[i + (k || 0)]); }
        function eat(w) { if (peek() !== w) fail('Cú pháp: cần "' + w + '" nhưng gặp "' + (t[i] === undefined ? 'hết câu lệnh' : t[i]) + '"'); i++; }
        function accept(w) { if (peek() === w) { i++; return true; } return false; }
        // gom token tới từ khoá dừng (ở ngoài ngoặc và ngoài CASE ... END)
        function until(stops) {
            var out = [], d = 0;
            while (i < t.length) {
                var w = peek();
                if (!d && stops.indexOf(w) >= 0) break;
                if (w === '(' || w === 'CASE') d++; else if (w === ')' || (w === 'END' && d)) d--;
                out.push(t[i++]);
            }
            return out;
        }
        function list(stops) {
            var out = [];
            while (i < t.length && stops.indexOf(peek()) < 0) { if (accept(';')) continue; out.push(statement()); accept(';'); }
            return out;
        }
        var labels = [];
        function statement() {
            var label = null;
            if (t[i + 1] === ':') { label = up(t[i]); i += 2; if (labels.indexOf(label) >= 0) fail('Redefining label ' + bare(t[i - 2])); }
            if (label) labels.push(label);
            try { return statement2(label); } finally { if (label) labels.pop(); }
        }
        function statement2(label) {
            var w = peek(), n;
            if (w === 'BEGIN' && t[i + 1] !== undefined) {
                i++; n = { k: 'block', label: label, body: list(['END']) }; eat('END');
                if (label && up(t[i]) === label) i++;
                return n;
            }
            if (w === 'IF' && t[i + 1] !== undefined) {
                i++; n = { k: 'if', branches: [], other: [] };
                do { var c = until(['THEN']); eat('THEN'); n.branches.push([c, list(['ELSEIF', 'ELSE', 'END'])]); } while (accept('ELSEIF'));
                if (accept('ELSE')) n.other = list(['END']);
                eat('END'); eat('IF'); return n;
            }
            if (w === 'CASE') {
                i++; var base = until(['WHEN']); n = { k: 'if', branches: [], other: null };
                while (accept('WHEN')) {
                    var v = until(['THEN']); eat('THEN');
                    n.branches.push([base.length ? ['('].concat(base, ')', '=', '(', v, ')') : v, list(['WHEN', 'ELSE', 'END'])]);
                }
                if (accept('ELSE')) n.other = list(['END']);
                eat('END'); eat('CASE'); return n;
            }
            if (w === 'WHILE') { i++; var wc = until(['DO']); eat('DO'); n = { k: 'while', label: label, cond: wc, body: list(['END']) }; eat('END'); eat('WHILE'); }
            else if (w === 'LOOP') { i++; n = { k: 'loop', label: label, body: list(['END']) }; eat('END'); eat('LOOP'); }
            else if (w === 'REPEAT' && t[i + 1] !== '(') { i++; n = { k: 'repeat', label: label, body: list(['UNTIL']) }; eat('UNTIL'); n.cond = until(['END']); eat('END'); eat('REPEAT'); }
            if (n) { if (label && up(t[i]) === label) i++; return n; }
            if (w === 'DECLARE') {
                i++;
                if (/^(CONTINUE|EXIT)$/.test(peek())) {
                    var type = peek(); i++; eat('HANDLER'); eat('FOR');
                    var conds = [];
                    do {
                        if (accept('NOT')) { eat('FOUND'); conds.push('NOTFOUND'); }
                        else if (accept('SQLEXCEPTION')) conds.push('ANY');
                        else if (accept('SQLSTATE')) { accept('VALUE'); conds.push(t[i++].slice(1, -1)); }
                        else fail('HANDLER chỉ hỗ trợ NOT FOUND, SQLEXCEPTION, SQLSTATE');
                    } while (accept(','));
                    return { k: 'handler', exit: type === 'EXIT', conds: conds, body: statement() };
                }
                if (peek(1) === 'CURSOR') { var cn = up(t[i]); i += 2; eat('FOR'); return { k: 'cursor', name: cn, query: until([';']) }; }
                var names = [t[i++]];
                while (accept(',')) names.push(t[i++]);
                var rest = until([';']), d = rest.map(up).indexOf('DEFAULT');
                return { k: 'declare', names: names, type: up(join(d < 0 ? rest : rest.slice(0, d))), dflt: d < 0 ? null : rest.slice(d + 1) };
            }
            if (w === 'LEAVE' || w === 'ITERATE') { i++; var lb = up(t[i++]); if (labels.indexOf(lb) < 0) fail(w + ' with no matching label: ' + bare(t[i - 1])); return { k: w.toLowerCase(), label: lb }; }
            if (w === 'OPEN' || w === 'CLOSE') { i++; return { k: w.toLowerCase(), name: up(t[i++]) }; }
            if (w === 'FETCH') {
                i++; accept('NEXT'); accept('FROM'); var fc = up(t[i++]); eat('INTO');
                return { k: 'fetch', name: fc, into: commas(until([';'])).map(join) };
            }
            if (w === 'RETURN') { i++; return { k: 'return', expr: until([';']) }; }
            return { k: 'sql', tokens: until([';']) };
        }
        var node = statement();
        while (accept(';')) { }
        if (i < t.length) fail('Cú pháp: thừa "' + t[i] + '" sau thân lệnh');
        return node;
    }

    // ───── Một phiên chạy ─────
    function session(opts) {
        var users = {}, depth = 0, steps = 0, fkOn = true, prepared = {}, ticking = false;
        root.SqlJs.setForeignKeys(true);
        function frame(parent) { return { vars: Object.create(null), cursors: {}, parent: parent || null, rows: null }; }
        function find(f, name) { for (; f; f = f.parent) if (name in f.vars) return f.vars[name]; return null; }
        var top = frame();

        // Thay biến / NEW.x / OLD.x bằng giá trị trước khi đưa cho engine
        function bind(t, f) {
            var out = [], head = up(t[0]), inCols = false, inSet = false, d = 0;
            var selectList = head === 'SELECT', added = [];
            for (var i = 0; i < t.length; i++) {
                var x = t[i], w = up(x), name = bare(x).toLowerCase(), v = null;
                if (x === '(') { d++; if ((head === 'INSERT' || head === 'REPLACE') && d === 1 && up(t[i - 2]) === 'INTO') inCols = true; }
                if (x === ')') { d--; inCols = false; }
                if (head === 'UPDATE' && w === 'SET') inSet = true;
                if (w === 'WHERE') inSet = false;
                if (w === 'FROM' && !d) selectList = false;
                if ((name === 'new' || name === 'old') && t[i + 1] === '.' && f.rows) {
                    var row = f.rows[name], col = bare(t[i + 2]).toLowerCase();
                    if (!row || !(col in row)) fail('Không dùng được ' + up(name) + '.' + t[i + 2] + ' ở đây');
                    out.push(lit(row[col])); i += 2; continue;
                }
                var skip = inCols || t[i - 1] === '.' || t[i + 1] === '(' || t[i + 1] === '.' || up(t[i - 1]) === 'AS' ||
                    (inSet && !d && t[i + 1] === '=' && (up(t[i - 1]) === 'SET' || t[i - 1] === ','));
                if (x.charAt(0) === '@') v = users[name] || { value: null };
                else if (!skip && isWord(x)) v = find(f, name);
                if (!v) { out.push(x); continue; }
                out.push(lit(v.value, v.real));
                if (selectList && !d && (up(t[i - 1]) === 'SELECT' || t[i - 1] === ',') && (t[i + 1] === undefined || t[i + 1] === ',' || /^(FROM|INTO)$/i.test(t[i + 1]))) { added.push(i + 1); out.push('AS', '`' + bare(x) + '`'); }
            }
            // bản chưa thay biến (cùng số token) để đặt tên cột như đã gõ: k+1, @a+1
            var raw = t.slice(), pos = t.pos && t.pos.slice();
            added.reverse().forEach(function (k) { raw.splice(k, 0, 'AS', raw[k - 1]); if (pos) pos.splice(k, 0, null, null); });
            if (raw.length === out.length) { raw.pos = pos; raw.src = t.src; out.raw = raw; }
            return out;
        }
        function exec(tokens) {
            var s = opts.translate(tokens, opts.schemas);
            return s === '' ? [] : root.SqlJs.execute(s);
        }
        function query(tokens, f) { var r = exec(bind(tokens, f)); return r[0] || { columns: [], values: [] }; }
        function value(expr, f) { return query(['SELECT'].concat(expr), f).values[0][0]; }
        function truth(expr, f) { return value(['CASE', 'WHEN'].concat(expr, 'THEN', '1', 'ELSE', '0', 'END'), f) === 1; }
        function makeVar(type, v) {
            var real = /^(DECIMAL|NUMERIC|DOUBLE|FLOAT|REAL)/.test(type || '');
            if (v !== null && v !== undefined && /INT/.test(type) && !isNaN(Number(v))) v = Math.round(Number(v));
            else if (v !== null && real) v = Number(v);
            return { value: v === undefined ? null : v, type: type, real: real };
        }
        function assign(name, v, f) {
            var n = bare(name).toLowerCase();
            if (n.charAt(0) === '@') { users[n] = { value: v }; return; }
            var m = /^new\s*\.\s*(\S+)$/.exec(n);
            if (m && f.rows) {
                var col = bare(m[1]);
                if (!f.canSet || !(col in f.rows['new'])) fail('Chỉ được SET NEW.<cột> trong trigger BEFORE INSERT/UPDATE');
                f.rows['new'][col] = v; return;
            }
            var found = find(f, n);
            if (!found) fail('Biến chưa khai báo: ' + name);
            var nv = makeVar(found.type, v); found.value = nv.value;
        }

        // ── lệnh SQL trong thân hoặc ở ngoài cùng
        function sql(t, f) {
            var a = up(t[0]), b = up(t[1]);
            if (a === 'SET') return set(t.slice(1), f);
            if (a === 'CALL') return call(t, f);
            if (a === 'PREPARE' || a === 'EXECUTE' || a === 'DEALLOCATE' || (a === 'DROP' && b === 'PREPARE')) return prepare(t, f);
            if (a === 'GRANT' || a === 'REVOKE' || ((a === 'CREATE' || a === 'DROP') && b === 'USER') || (a === 'SHOW' && b === 'GRANTS')) return account(t, f);
            if (a === 'FLUSH') return;
            if (a === 'ALTER' && b === 'EVENT') return alterEvent(t, f);
            if (a === 'SHOW' && b === 'EVENTS') return show('events');
            if (a === 'SIGNAL') {
                var state = String(t[t.map(up).indexOf('SQLSTATE') + 1] || "'45000'").slice(1, -1);
                var mi = t.map(up).indexOf('MESSAGE_TEXT');
                fail(mi < 0 ? 'SIGNAL SQLSTATE ' + state : String(value(t.slice(mi + 2), f)), state);
            }
            if (a === 'CREATE' || a === 'DROP') {
                if (create(t) || drop(t)) return;
            }
            var d = 0, into = -1;
            if (a === 'SELECT') for (var i = 0; i < t.length; i++) {
                if (t[i] === '(') d++; else if (t[i] === ')') d--; else if (!d && up(t[i]) === 'INTO') { into = i; break; }
            }
            if (into >= 0) {
                var j = into + 1, names = [t[j++]];
                while (t[j] === ',') { names.push(t[j + 1]); j += 2; }
                var r = query(t.slice(0, into).concat(t.slice(j)), f);
                if (r.values.length > 1) fail('SELECT INTO trả về nhiều hơn 1 dòng', '42000');
                if (!r.values.length) return notFound('SELECT INTO không có dòng nào');
                if (r.values[0].length !== names.length) fail('SELECT INTO: số cột và số biến không khớp');
                names.forEach(function (n, k) { assign(n, r.values[0][k], f); });
                return;
            }
            var s = opts.translate(bind(t, f), opts.schemas);
            if (s === '') return;
            if (s.show) return show(s.show);
            if (s.rows) return opts.emit(s.rows);
            var res = root.SqlJs.execute(s);
            if (res.length && f.rows) fail('Trigger/function không được trả về bảng kết quả');
            opts.emit(res);
        }
        function notFound(msg) { fail(msg, '02000'); }
        function show(kind) {
            var values;
            if (kind === 'databases') values = (opts.databases ? opts.databases() : ['mnha']).map(function (n) { return [n]; });
            else if (kind === 'tables') { var st = JSON.parse(root.SqlJs.exportState()); values = Object.keys(st.tables).map(function (k) { return [st.tables[k].name || k]; }); }
            else {
                var all = root.SqlJs.routines(kind);
                values = Object.keys(all).map(function (k) {
                    var x = all[k];
                    return [x.name].concat(kind === 'triggers' ? [x.event, x.table, x.timing] : kind === 'events' ? [x.every ? x.every.n + ' ' + x.every.unit : 'một lần', x.next, x.enabled ? 'ENABLED' : 'DISABLED'] : []);
                });
            }
            opts.emit([{ columns: { databases: ['Database'], tables: ['Tables'], triggers: ['Trigger', 'Event', 'Table', 'Timing'], procs: ['Procedure'], funcs: ['Function'], events: ['Event', 'Chu kỳ', 'Lần chạy kế', 'Trạng thái'] }[kind], values: values }]);
        }
        function set(t, f) {
            if (/^(SESSION|GLOBAL|LOCAL|NAMES|CHARACTER|TRANSACTION|SQL_MODE|AUTOCOMMIT|SQL_SAFE_UPDATES|UNIQUE_CHECKS|TIME_ZONE)$/i.test(t[0])) return;
            commas(t).forEach(function (part) {
                var eq = part.indexOf('='), skip = 1;
                if (part[eq - 1] === ':') { eq--; skip = 2; }
                if (eq < 0) return;
                var target = join(part.slice(0, eq)), rhs = part.slice(eq + skip);
                if (/^(@@)?FOREIGN_KEY_CHECKS$/i.test(target)) {
                    var on = !/^(0|OFF|FALSE)$/i.test(join(rhs));
                    if (rhs.length === 1 && rhs[0].charAt(0) === '@') on = fkOn;
                    fkOn = on; root.SqlJs.setForeignKeys(on); return;
                }
                if (target.indexOf('@@') === 0 || (/^@OLD_/i.test(target))) return;      // biến hệ thống trong script Workbench sinh ra
                if (target.charAt(0) !== '@' && !/^new\s*\./i.test(target) && !find(f, bare(target).toLowerCase())) {
                    if (f === top) return;      // biến hệ thống (SET sql_mode...)
                    fail('Biến chưa khai báo: ' + target);
                }
                assign(target, value(rhs, f), f);
            });
        }

        // ── CREATE / DROP PROCEDURE, FUNCTION, TRIGGER
        function create(t) {
            var i = 1, replace = false;
            if (up(t[0]) !== 'CREATE') return false;
            if (up(t[i]) === 'OR') { i += 2; replace = true; }
            if (up(t[i]) === 'DEFINER') { i += 3; if (t[i] === '@') i += 2; while (t[i] !== undefined && !/^(PROCEDURE|FUNCTION|TRIGGER)$/i.test(t[i])) i++; }
            var what = up(t[i++]);
            if (what === 'EVENT') { createEvent(t, i); return true; }
            if (!/^(PROCEDURE|FUNCTION|TRIGGER)$/.test(what)) return false;
            var ifNot = false;
            if (up(t[i]) === 'IF') { i += 3; ifNot = true; }
            var name = bare(t[i++]);
            if (t[i] === '.') { name = bare(t[i + 1]); i += 2; }
            var def = { name: name }, kind = { PROCEDURE: 'procs', FUNCTION: 'funcs', TRIGGER: 'triggers' }[what];
            if (what === 'TRIGGER') {
                def.timing = up(t[i++]); def.event = up(t[i++]);
                if (!/^(BEFORE|AFTER)$/.test(def.timing) || !/^(INSERT|UPDATE|DELETE)$/.test(def.event)) fail('Trigger phải là BEFORE/AFTER INSERT/UPDATE/DELETE');
                if (up(t[i++]) !== 'ON') fail('Trigger thiếu ON <bảng>');
                def.table = bare(t[i++]);
                if (t[i] === '.') { def.table = bare(t[i + 1]); i += 2; }
                if (!root.SqlJs.hasTable(def.table)) fail('no such table: ' + def.table);
                if (up(t[i]) === 'FOR') i += 3;
            } else {
                var end = closing(t, i);
                def.params = commas(t.slice(i + 1, end)).filter(function (p) { return p.length; }).map(function (p) {
                    var mode = /^(IN|OUT|INOUT)$/i.test(p[0]) ? up(p.shift()) : 'IN';
                    return { mode: mode, name: bare(p[0]).toLowerCase(), type: up(join(p.slice(1))) };
                });
                i = end + 1;
                if (what === 'FUNCTION') { if (up(t[i++]) !== 'RETURNS') fail('Function thiếu RETURNS'); }
                // bỏ kiểu trả về và các đặc tính (DETERMINISTIC, READS SQL DATA, COMMENT ...)
                while (i < t.length && !/^(BEGIN|RETURN|SELECT|INSERT|UPDATE|DELETE|SET|CALL|IF)$/i.test(t[i])) {
                    if (/^(MODIFIES|READS|CONTAINS)$/i.test(t[i])) i += 3; else i++;
                }
                if (what === 'FUNCTION') def.returns = up(join(t.slice(end + 2, i)));
            }
            def.body = t.slice(i);
            var seenP = {};
            (def.params || []).forEach(function (p) { if (seenP[p.name]) fail('Duplicate parameter: ' + p.name); seenP[p.name] = 1; });
            var hasRet = def.body.some(function (x) { return up(x) === 'RETURN'; });
            if (what !== 'FUNCTION' && hasRet) fail('RETURN is only allowed in a FUNCTION');
            if (what === 'FUNCTION' && !hasRet) fail('No RETURN found in FUNCTION ' + name);
            parseBody(def.body);        // báo lỗi cú pháp ngay khi tạo
            var store = root.SqlJs.routines(kind), key = name.toLowerCase();
            if (store[key] && !replace) { if (ifNot) return true; fail(what + ' ' + name + ' đã tồn tại'); }
            store[key] = def;
            return true;
        }
        function drop(t) {
            var what = up(t[1]), kind = { PROCEDURE: 'procs', FUNCTION: 'funcs', TRIGGER: 'triggers', EVENT: 'events' }[what];
            if (up(t[0]) !== 'DROP' || !kind) return false;
            var ifx = up(t[2]) === 'IF', name = bare(t[t.length - 1]), store = root.SqlJs.routines(kind);
            if (!store[name.toLowerCase()]) { if (ifx) return true; fail('Không có ' + what + ' ' + name); }
            delete store[name.toLowerCase()];
            return true;
        }

        // ── PREPARE / EXECUTE / DEALLOCATE
        function prepare(t, f) {
            if (f.rows) fail('Không dùng được PREPARE/EXECUTE trong trigger hoặc function');
            var a = up(t[0]);
            if (a === 'PREPARE') {
                if (up(t[2]) !== 'FROM') fail('Cú pháp: PREPARE tên FROM chuỗi | @biến');
                var text = value(t.slice(3), f);
                var list = text === null ? [] : opts.statements(String(text));
                if (list.length !== 1) fail('PREPARE cần đúng 1 câu lệnh');
                if (/^(PREPARE|EXECUTE|DEALLOCATE)$/i.test(list[0][0])) fail('Không PREPARE được lệnh này');
                prepared[up(t[1])] = list[0]; return;
            }
            var name = up(t[a === 'EXECUTE' ? 1 : 2]), stmt = prepared[name];
            if (!stmt) fail('Không có prepared statement: ' + name);
            if (a !== 'EXECUTE') { delete prepared[name]; return; }
            var args = up(t[2]) === 'USING' ? commas(t.slice(3)) : [];
            var marks = stmt.filter(function (x) { return x === '?'; }).length, k = 0;
            if (args.length !== marks) fail('EXECUTE cần ' + marks + ' tham số, nhận ' + args.length);
            sql(stmt.map(function (x) { return x === '?' ? lit(value(args[k++], f)) : x; }), f);
        }

        // ── CREATE USER / GRANT / REVOKE: chỉ ghi nhận để xem lại (web chỉ có 1 người dùng, không chặn quyền). Không lưu mật khẩu.
        function account(t, f) {
            var store = root.SqlJs.routines('users'), a = up(t[0]), words = t.map(up);
            function who(part) {
                var p = part.map(function (x) { return String(x).replace(/^[`']|[`']$/g, ''); });
                if (/^CURRENT_USER$/i.test(p[0])) return 'root@localhost';
                if (p[1] === '@') return p[0] + '@' + p[2];
                return p[0].indexOf('@') === 0 ? p[0] : p[0] + (p[1] && p[1].charAt(0) === '@' ? p[1] : '@%');
            }
            function need(name) { if (!store[name]) fail('Không có người dùng ' + name); return store[name]; }
            if (a === 'CREATE' || a === 'DROP') {
                var i = 2, soft = false;
                if (words[i] === 'IF') { i += a === 'CREATE' ? 3 : 2; soft = true; }
                commas(t.slice(i)).forEach(function (part) {
                    var n = who(part);
                    if (a === 'DROP') { if (!store[n] && !soft) fail('Không có người dùng ' + n); delete store[n]; return; }
                    if (store[n] && !soft) fail('Người dùng ' + n + ' đã tồn tại');
                    store[n] = store[n] || { name: n, grants: {} };
                });
                return;
            }
            if (a === 'SHOW') {
                var n = words[2] === 'FOR' ? who(t.slice(3)) : 'root@localhost';
                var rows = n === 'root@localhost' && !store[n] ? [['GRANT ALL PRIVILEGES ON *.* TO ' + n]] :
                    Object.keys(need(n).grants).map(function (on) { return ['GRANT ' + store[n].grants[on].join(', ') + ' ON ' + on + ' TO ' + n]; });
                opts.emit([{ columns: ['Grants for ' + n], values: rows.length ? rows : [['GRANT USAGE ON *.* TO ' + n]] }]);
                return;
            }
            var on = words.indexOf('ON'), to = words.indexOf(a === 'GRANT' ? 'TO' : 'FROM');
            if (on < 0 || to < on) fail('Cú pháp: ' + a + ' quyền ON đối_tượng ' + (a === 'GRANT' ? 'TO' : 'FROM') + ' người_dùng');
            var privs = commas(t.slice(1, on)).map(function (p) { var s = up(p.join(' ')); return s === 'ALL' ? 'ALL PRIVILEGES' : s; });
            var target = t.slice(on + 1, to).join('').replace(/`/g, ''), end = words.indexOf('WITH');
            commas(t.slice(to + 1, end > to ? end : t.length)).forEach(function (part) {
                var u = need(who(part)), have = u.grants[target] || [];
                if (a === 'GRANT') privs.forEach(function (p) { if (have.indexOf(p) < 0) have.push(p); });
                else have = privs.indexOf('ALL PRIVILEGES') >= 0 ? [] : have.filter(function (p) { return privs.indexOf(p) < 0; });
                if (have.length) u.grants[target] = have; else delete u.grants[target];
            });
        }

        // ── EVENT: trình duyệt không có tiến trình nền, nên event đến hạn được chạy vào lúc bấm Chạy (giữa các câu lệnh)
        function now() { return value(['NOW', '(', ')'], top); }
        function schedule(t, i, def) {
            function peek() { return up(t[i]); }
            function when() {
                var out = [], d = 0;
                while (i < t.length && (d || !/^(EVERY|STARTS|ENDS|ON|ENABLE|DISABLE|COMMENT|DO|RENAME)$/.test(peek()))) {
                    if (t[i] === '(') d++; if (t[i] === ')') d--;
                    out.push(t[i++]);
                }
                var parts = [[]], signs = [];       // thời điểm +/- INTERVAL n đơn_vị ...
                out.forEach(function (x, j) { if ((x === '+' || x === '-') && up(out[j + 1]) === 'INTERVAL') { parts.push([]); signs.push(x); } else parts[parts.length - 1].push(x); });
                var base = parts[0], v;
                if (/^(CURRENT_TIMESTAMP|NOW)$/.test(up(base[0]))) v = now(); else v = value(base, top);
                parts.slice(1).forEach(function (p, j) {
                    v = value([signs[j] === '-' ? 'DATE_SUB' : 'DATE_ADD', '(', lit(v), ','].concat(p, ')'), top);
                });
                if (v === null) fail('Thời điểm của EVENT không hợp lệ');
                return String(v).length === 10 ? v + ' 00:00:00' : String(v);
            }
            if (peek() === 'AT') { i++; def.every = null; def.ends = null; def.next = when(); }
            else if (peek() === 'EVERY') {
                i++; var n = Number(value([t[i++]], top)), unit = up(t[i++]);
                if (!(n > 0) || !/^(SECOND|MINUTE|HOUR|DAY|WEEK|MONTH|QUARTER|YEAR)$/.test(unit)) fail('Chu kỳ EVENT không hợp lệ');
                def.every = { n: n, unit: unit }; def.next = now(); def.ends = null;
                if (peek() === 'STARTS') { i++; def.next = when(); }
                if (peek() === 'ENDS') { i++; def.ends = when(); }
            } else fail('Cú pháp: ON SCHEDULE AT ... | EVERY ...');
            return i;
        }
        function eventOptions(t, i, def) {
            while (i < t.length) {
                var w = up(t[i]);
                if (w === 'ON' && up(t[i + 1]) === 'SCHEDULE') i = schedule(t, i + 2, def);
                else if (w === 'ON' && up(t[i + 1]) === 'COMPLETION') { def.preserve = up(t[i + 2]) !== 'NOT'; i += def.preserve ? 3 : 4; }
                else if (w === 'ENABLE') { def.enabled = true; i++; }
                else if (w === 'DISABLE') { def.enabled = false; i++; if (up(t[i]) === 'ON') i += 2; }
                else if (w === 'COMMENT') i += 2;
                else if (w === 'RENAME') { def.name = bare(t[i + 2]); i += 3; }
                else if (w === 'DO') { def.body = t.slice(i + 1); parseBody(def.body); break; }
                else fail('Cú pháp EVENT: không hiểu "' + t[i] + '"');
            }
        }
        function createEvent(t, i) {
            var ifNot = false;
            if (up(t[i]) === 'IF') { i += 3; ifNot = true; }
            var def = { name: bare(t[i++]), enabled: true, preserve: false };
            if (t[i] === '.') { def.name = bare(t[i + 1]); i += 2; }
            eventOptions(t, i, def);
            if (!def.next || !def.body) fail('EVENT cần ON SCHEDULE và DO');
            var store = root.SqlJs.routines('events'), key = def.name.toLowerCase();
            if (store[key]) { if (ifNot) return; fail('EVENT ' + def.name + ' đã tồn tại'); }
            store[key] = def;
        }
        function alterEvent(t) {
            var store = root.SqlJs.routines('events'), i = 2, name = bare(t[i++]);
            if (t[i] === '.') { name = bare(t[i + 1]); i += 2; }
            var old = store[name.toLowerCase()];
            if (!old) fail('Không có EVENT ' + name);
            var def = Object.assign({}, old);
            eventOptions(t, i, def);
            delete store[name.toLowerCase()];
            store[def.name.toLowerCase()] = def;
        }
        // Chạy các event đã đến hạn. Bị lỡ nhiều chu kỳ thì chỉ chạy bù 1 lần.
        function tick() {
            var store = root.SqlJs.routines('events'), keys = Object.keys(store);
            if (ticking || !keys.length) return;
            ticking = true;
            try {
                keys.forEach(function (k) {
                    var e = root.SqlJs.routines('events')[k], time = now();
                    if (!e || !e.enabled || e.next > time) return;
                    var expired = e.every && e.ends && e.next > e.ends;
                    var done = !e.every;
                    if (e.every) {      // tính lần kế tiếp trước khi chạy
                        var ms = { SECOND: 1e3, MINUTE: 6e4, HOUR: 36e5, DAY: 864e5, WEEK: 6048e5 }[e.every.unit];
                        var skip = ms ? Math.floor((date(time) - date(e.next)) / (ms * e.every.n)) + 1 : 1;
                        var next = e.next;
                        do { next = dateAdd(next, e.every.n * skip, e.every.unit, 1); if (next.length === 10) next += ' 00:00:00'; skip = 1; } while (next <= time);
                        e.next = next; done = !!(e.ends && next > e.ends);
                    }
                    if (done) { if (e.preserve) e.enabled = false; else delete root.SqlJs.routines('events')[k]; }
                    if (expired) return;
                    try { node(parseBody(e.body), frame()); }
                    catch (err) { opts.emit([{ columns: ['Lỗi EVENT ' + e.name], values: [[err.message]] }]); }
                });
            } finally { ticking = false; }
        }

        // ── chạy cây lệnh. Trả về tín hiệu {leave|iterate|ret} hoặc null
        function node(n, f) {
            if (++steps > MAX_STEPS + (opts.extraSteps || 0)) fail('Vượt quá ' + MAX_STEPS + ' bước — có thể vòng lặp vô hạn', 'LOOP');
            switch (n.k) {
                case 'block': return block(n, f);
                case 'sql': sql(n.tokens, f); return null;
                case 'if':
                    for (var i = 0; i < n.branches.length; i++) if (truth(n.branches[i][0], f)) return seq(n.branches[i][1], f);
                    if (n.other === null) fail('Case not found for CASE statement', '20000');
                    return seq(n.other, f);
                case 'while': case 'loop': case 'repeat':
                    for (;;) {
                        if (++steps > MAX_STEPS + (opts.extraSteps || 0)) fail('Vượt quá ' + MAX_STEPS + ' bước — có thể vòng lặp vô hạn', 'LOOP');
                        if (n.k === 'while' && !truth(n.cond, f)) return null;
                        var s = seq(n.body, f);
                        if (s) {
                            if (s.leave === n.label && n.label) return null;
                            if (!(s.iterate === n.label && n.label)) return s;
                        }
                        if (n.k === 'repeat' && truth(n.cond, f)) return null;
                    }
                case 'declare':
                    var v = n.dflt ? value(n.dflt, f) : null;
                    n.names.forEach(function (x) { if (bare(x).toLowerCase() in f.vars) fail('Duplicate variable: ' + bare(x)); f.vars[bare(x).toLowerCase()] = makeVar(n.type, v); });
                    return null;
                case 'cursor': if (f.cursors[n.name]) fail('Duplicate cursor: ' + n.name); f.cursors[n.name] = { query: n.query, rows: null }; return null;
                case 'open': var c = cursor(n.name, f); if (c.rows) fail('Cursor is already open'); c.rows = query(c.query, f).values; c.at = 0; return null;
                case 'close': cursor(n.name, f).rows = null; return null;
                case 'fetch':
                    var cur = cursor(n.name, f);
                    if (!cur.rows) fail('Cursor chưa mở: ' + n.name);
                    if (cur.at >= cur.rows.length) notFound('Cursor hết dữ liệu');
                    var row = cur.rows[cur.at++];
                    if (row.length !== n.into.length) fail('FETCH: số cột và số biến không khớp');
                    n.into.forEach(function (x, k) { assign(x, row[k], f); });
                    return null;
                case 'leave': return { leave: n.label };
                case 'iterate': return { iterate: n.label };
                case 'return': return { ret: value(n.expr, f) };
            }
            fail('Chỗ này không dùng được lệnh ' + n.k.toUpperCase());
        }
        function cursor(name, f) { for (; f; f = f.parent) if (f.cursors[name]) return f.cursors[name]; fail('Không có cursor ' + name); }
        function seq(list, f) { for (var i = 0; i < list.length; i++) { var s = node(list[i], f); if (s) return s; } return null; }
        function block(n, outer) {
            var f = frame(outer), handlers = [];
            f.rows = outer.rows; f.canSet = outer.canSet;
            for (var i = 0; i < n.body.length; i++) {
                var x = n.body[i], s = null;
                if (x.k === 'handler') { handlers.push(x); continue; }
                try { s = node(x, f); }
                catch (e) {
                    var state = e.sqlstate || 'HY000';
                    var h = state === 'LOOP' ? null : handlers.filter(function (h) { return h.conds.indexOf(state) >= 0; })[0] ||
                        handlers.filter(function (h) { return state === '02000' ? h.conds.indexOf('NOTFOUND') >= 0 : h.conds.indexOf('ANY') >= 0; })[0];
                    if (!h) throw e;
                    s = node(h.body, f);
                    if (!s && h.exit) return null;
                }
                if (s) return n.label && s.leave === n.label ? null : s;
            }
            return null;
        }
        function enter(fn) {
            if (++depth > MAX_DEPTH) fail('Gọi procedure/function lồng nhau quá sâu');
            try { return fn(); } finally { depth--; }
        }
        function call(t, f) {
            var i = 1, name = bare(t[i++]);
            if (t[i] === '.') { name = bare(t[i + 1]); i += 2; }
            var p = root.SqlJs.routines('procs')[name.toLowerCase()];
            if (!p) fail('PROCEDURE ' + name + ' không tồn tại', '42000');
            var args = t[i] === '(' ? commas(t.slice(i + 1, closing(t, i))).filter(function (a) { return a.length; }) : [];
            if (args.length !== p.params.length) fail('PROCEDURE ' + name + ' cần ' + p.params.length + ' tham số, nhận ' + args.length);
            enter(function () {
                var local = frame();
                p.params.forEach(function (prm, k) { local.vars[prm.name] = makeVar(prm.type, prm.mode === 'OUT' ? null : value(args[k], f)); });
                node(parseBody(p.body), local);
                p.params.forEach(function (prm, k) {
                    if (prm.mode === 'IN') return;
                    if (args[k].length !== 1) fail('Tham số OUT/INOUT phải là biến');
                    assign(args[k][0], local.vars[prm.name].value, f);
                });
            });
        }

        root.SqlJs.hooks.trigger = function (def, oldRow, newRow) {
            enter(function () {
                var f = frame();
                f.rows = { 'old': oldRow, 'new': newRow };
                f.canSet = def.timing === 'BEFORE';
                node(parseBody(def.body), f);
            });
        };
        root.SqlJs.hooks.func = function (name, args) {
            var u = root.SqlJs.routines('funcs')[name];
            if (!u) return builtin(name, args);
            if (args.length !== u.params.length) fail('FUNCTION ' + name + ' cần ' + u.params.length + ' tham số, nhận ' + args.length);
            return enter(function () {
                var f = frame(); f.rows = {};
                u.params.forEach(function (p, k) { f.vars[p.name] = makeVar(p.type, args[k]); });
                var s = node(parseBody(u.body), f);
                if (!s || !('ret' in s)) fail('FUNCTION ' + name + ' kết thúc mà không RETURN');
                return { v: makeVar(u.returns, s.ret).value };
            });
        };

        return {
            tick: tick,
            run: function (t) {
                var a = up(t[0]);
                if (a === 'DELIMITER') return;
                var sig = node({ k: 'sql', tokens: t }, top);
                return sig;
            }
        };
    }

    // ───── Hàm MySQL chưa có trong engine ─────
    var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    function date(s) {
        var m = /^(\d{4})-(\d\d?)-(\d\d?)(?:[ T](\d\d?):(\d\d)(?::(\d\d))?)?/.exec(String(s));
        return m ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0))) : null;
    }
    var pad = function (n, w) { return String(n).padStart(w || 2, '0'); };
    function ymd(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
    function hms(d) { return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()); }
    function addMonths(d, n) {
        var r = new Date(d.getTime()), day = r.getUTCDate();
        r.setUTCDate(1); r.setUTCMonth(r.getUTCMonth() + n);
        r.setUTCDate(Math.min(day, new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate()));
        return r;
    }
    var UNIT_MS = { SECOND: 1e3, MINUTE: 6e4, HOUR: 36e5, DAY: 864e5, WEEK: 6048e5 }, UNIT_MONTH = { MONTH: 1, QUARTER: 3, YEAR: 12 };
    function dateAdd(s, n, unit, sign) {
        var d = date(s); if (!d) return null;
        var r = UNIT_MONTH[unit] ? addMonths(d, sign * n * UNIT_MONTH[unit]) : UNIT_MS[unit] ? new Date(d.getTime() + sign * n * UNIT_MS[unit]) : fail('INTERVAL ' + unit + ' chưa hỗ trợ');
        return String(s).length > 10 || UNIT_MS[unit] < 864e5 ? ymd(r) + ' ' + hms(r) : ymd(r);
    }
    // Tuần theo MySQL: Chủ nhật là ngày đầu tuần (%U, %V/%X) hoặc theo ISO 8601 (%v/%x)
    function doy0(d) { return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5); }
    function weekInfo(d) {
        var wd = d.getUTCDay(), wdm = (wd + 6) % 7, day = new Date(d.getTime() - wd * 864e5), thu = new Date(d.getTime() + (3 - wdm) * 864e5), jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1)), jm = (jan1.getUTCDay() + 6) % 7;
        return {
            U: Math.floor((doy0(d) + 7 - wd) / 7),                       // mode 0: 00-53, tuần 1 bắt đầu từ Chủ nhật đầu tiên
            u: Math.floor((doy0(d) + jm) / 7) + (jm < 4 ? 1 : 0),        // mode 1: 00-53, thứ Hai đầu tuần, tuần 1 có từ 4 ngày trở lên
            V: Math.floor(doy0(day) / 7) + 1, X: day.getUTCFullYear(),   // mode 2: 01-53 (đi với %X)
            v: Math.floor(doy0(thu) / 7) + 1, x: thu.getUTCFullYear()    // mode 3 = ISO (đi với %x)
        };
    }
    function ordinal(n) { return n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'); }
    function format(s, f) {
        var d = date(s); if (!d) return null;
        var h = d.getUTCHours(), mi = pad(d.getUTCMinutes()), sec = pad(d.getUTCSeconds()), ap = h < 12 ? 'AM' : 'PM', wk = weekInfo(d);
        var map = {
            Y: d.getUTCFullYear(), y: pad(d.getUTCFullYear() % 100), m: pad(d.getUTCMonth() + 1), c: d.getUTCMonth() + 1,
            d: pad(d.getUTCDate()), e: d.getUTCDate(), D: ordinal(d.getUTCDate()), j: pad(doy0(d) + 1, 3),
            H: pad(h), k: h, h: pad(h % 12 || 12), I: pad(h % 12 || 12), l: h % 12 || 12,
            i: mi, s: sec, S: sec, f: '000000', p: ap,
            r: pad(h % 12 || 12) + ':' + mi + ':' + sec + ' ' + ap, T: pad(h) + ':' + mi + ':' + sec,
            M: MONTHS[d.getUTCMonth()], b: MONTHS[d.getUTCMonth()].slice(0, 3),
            W: DAYS[d.getUTCDay()], a: DAYS[d.getUTCDay()].slice(0, 3), w: d.getUTCDay(),
            U: pad(wk.U), u: pad(wk.u), V: pad(wk.V), v: pad(wk.v), X: pad(wk.X, 4), x: pad(wk.x, 4), '%': '%'
        };
        return String(f).replace(/%(.)/g, function (x, k) { return k in map ? String(map[k]) : k; });
    }
    var str = String, num = Number;
    var list = function (a) { return [].slice.call(a); };
    function dayOfYear(d) { return Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1; }
    function withDate(fn) { return function (s) { var d = date(s); return d ? fn(d) : null; }; }
    function clock(sec) { var a = Math.abs(sec); return (sec < 0 ? '-' : '') + pad(Math.floor(a / 3600)) + ':' + pad(Math.floor(a / 60) % 60) + ':' + pad(a % 60); }
    function seconds(s) { var m = /(-?)(\d+):(\d\d)(?::(\d\d))?$/.exec(str(s)); return m ? (m[1] ? -1 : 1) * (m[2] * 3600 + m[3] * 60 + +(m[4] || 0)) : null; }
    // Dùng bộ dịch REGEXP của engine (lớp POSIX, cờ match_type); nếu engine chưa nạp thì dùng RegExp thường
    function regex(p, flags, mt) {
        if (root.SqlJs && root.SqlJs.regex) return root.SqlJs.regex(str(p), mt, !!flags && flags.indexOf('g') >= 0);
        try { return new RegExp(p, flags); } catch (e) { fail('Biểu thức chính quy không hợp lệ: ' + p); }
    }
    // lần khớp thứ occ (mặc định 1) bắt đầu từ vị trí pos (tính từ 1); trả về kết quả exec với index tính trên cả chuỗi
    function nthMatch(s, p, pos, occ, mt) {
        s = str(s); pos = pos === undefined ? 1 : Math.max(1, num(pos)); occ = occ === undefined ? 1 : Math.max(1, num(occ));
        var re = regex(p, 'g', mt), m, n = 0, tail = s.slice(pos - 1);
        re.lastIndex = 0;
        while ((m = re.exec(tail))) {
            if (m[0] === '') re.lastIndex++;
            if (++n === occ) { m.index += pos - 1; return m; }
        }
        return null;
    }
    function parseJson(s) { try { return JSON.parse(s); } catch (e) { fail('JSON không hợp lệ'); } }
    // ───── Hàm băm MD5 / SHA-1 / SHA-2 / CRC32 (thuần JS, băm theo byte UTF-8 như MySQL utf8mb4) ─────
    var Hash = (function () {
        function bytesOf(s) { return new TextEncoder().encode(String(s)); }
        function hex(words, little) {
            var out = '';
            for (var i = 0; i < words.length; i++) for (var j = 0; j < 4; j++) {
                var b = little ? (words[i] >>> (8 * j)) & 255 : (words[i] >>> (24 - 8 * j)) & 255;
                out += (b < 16 ? '0' : '') + b.toString(16);
            }
            return out;
        }
        // đệm theo chuẩn Merkle–Damgård: 0x80, số 0, độ dài bit (64 bit) → mảng byte có độ dài là bội của 64
        function pad64(b, little) {
            var n = b.length, total = ((n + 8) >> 6 << 6) + 64, p = new Uint8Array(total), bits = n * 8, i;
            p.set(b); p[n] = 0x80;
            var hi = Math.floor(bits / 4294967296), lo = bits >>> 0;
            for (i = 0; i < 4; i++) {
                if (little) { p[total - 8 + i] = (lo >>> (8 * i)) & 255; p[total - 4 + i] = (hi >>> (8 * i)) & 255; }
                else { p[total - 1 - i] = (lo >>> (8 * i)) & 255; p[total - 5 - i] = (hi >>> (8 * i)) & 255; }
            }
            return p;
        }
        var rotl = function (x, c) { return (x << c) | (x >>> (32 - c)); };
        var rotr = function (x, c) { return (x >>> c) | (x << (32 - c)); };

        var MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
        var MD5_K = []; for (var mi = 0; mi < 64; mi++) MD5_K.push(Math.floor(Math.abs(Math.sin(mi + 1)) * 4294967296) >>> 0);
        function md5(s) {
            var p = pad64(bytesOf(s), true), a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476, w = new Array(16);
            for (var off = 0; off < p.length; off += 64) {
                var i, j;
                for (j = 0; j < 16; j++) w[j] = p[off + 4 * j] | (p[off + 4 * j + 1] << 8) | (p[off + 4 * j + 2] << 16) | (p[off + 4 * j + 3] << 24);
                var A = a0, B = b0, C = c0, D = d0, F, g;
                for (i = 0; i < 64; i++) {
                    if (i < 16) { F = (B & C) | (~B & D); g = i; }
                    else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
                    else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
                    else { F = C ^ (B | ~D); g = (7 * i) % 16; }
                    F = (F + A + MD5_K[i] + w[g]) | 0;
                    A = D; D = C; C = B; B = (B + rotl(F, MD5_S[i])) | 0;
                }
                a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
            }
            return hex([a0, b0, c0, d0], true);
        }

        function sha1(s) {
            var p = pad64(bytesOf(s), false), h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476, 0xc3d2e1f0 | 0], w = new Array(80);
            for (var off = 0; off < p.length; off += 64) {
                var i;
                for (i = 0; i < 16; i++) w[i] = (p[off + 4 * i] << 24) | (p[off + 4 * i + 1] << 16) | (p[off + 4 * i + 2] << 8) | p[off + 4 * i + 3];
                for (i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
                var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f, k;
                for (i = 0; i < 80; i++) {
                    if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
                    else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
                    else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc | 0; }
                    else { f = b ^ c ^ d; k = 0xca62c1d6 | 0; }
                    var t = (rotl(a, 5) + f + e + k + w[i]) | 0;
                    e = d; d = c; c = rotl(b, 30); b = a; a = t;
                }
                h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0; h[4] = (h[4] + e) | 0;
            }
            return hex(h, false);
        }

        // hằng số SHA-2: căn bậc hai / bậc ba của các số nguyên tố đầu tiên (BigInt cho SHA-512)
        var PRIMES = []; for (var n = 2; PRIMES.length < 80; n++) { var isP = true; for (var q = 2; q * q <= n; q++) if (n % q === 0) { isP = false; break; } if (isP) PRIMES.push(n); }
        function iroot(x, k) { var lo = BigInt(0), hi = BigInt(1) << BigInt(70); while (lo < hi) { var mid = (lo + hi + BigInt(1)) >> BigInt(1), pw = BigInt(1); for (var z = 0; z < k; z++) pw *= mid; if (pw <= x) lo = mid; else hi = mid - BigInt(1); } return lo; }
        // 64 bit đầu phần thập phân của căn bậc k của p
        function frac64(p, k) { var r = iroot(BigInt(p) << BigInt(64 * k), k); return r & ((BigInt(1) << BigInt(64)) - BigInt(1)); }
        var K512 = null, K256 = null, H512 = null, H384 = null, H256 = null, H224 = null;
        function init() {
            if (K512) return;
            K512 = PRIMES.map(function (p) { return frac64(p, 3); });
            K256 = K512.slice(0, 64).map(function (x) { return Number(x >> BigInt(32)); });
            H512 = PRIMES.slice(0, 8).map(function (p) { return frac64(p, 2); });
            H384 = PRIMES.slice(8, 16).map(function (p) { return frac64(p, 2); });
            H256 = H512.map(function (x) { return Number(x >> BigInt(32)); });
            // SHA-224: 32 bit thấp của H0..H7 của SHA-384
            H224 = H384.map(function (x) { return Number(x & BigInt(0xffffffff)); });
        }
        function sha256core(s, h) {
            init();
            var p = pad64(bytesOf(s), false), w = new Array(64); h = h.slice();
            for (var off = 0; off < p.length; off += 64) {
                var i;
                for (i = 0; i < 16; i++) w[i] = (p[off + 4 * i] << 24) | (p[off + 4 * i + 1] << 16) | (p[off + 4 * i + 2] << 8) | p[off + 4 * i + 3];
                for (i = 16; i < 64; i++) {
                    var s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
                    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
                }
                var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
                for (i = 0; i < 64; i++) {
                    var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25), ch = (e & f) ^ (~e & g), t1 = (hh + S1 + ch + K256[i] + w[i]) | 0;
                    var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) | 0;
                    hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
                }
                h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
                h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
            }
            return h;
        }
        function sha512core(s, h) {
            init();
            var b = bytesOf(s), n = b.length, total = ((n + 16) >> 7 << 7) + 128, p = new Uint8Array(total), M = (BigInt(1) << BigInt(64)) - BigInt(1), bits = BigInt(n) * BigInt(8), i;
            p.set(b); p[n] = 0x80;
            for (i = 0; i < 16; i++) p[total - 1 - i] = Number((bits >> BigInt(8 * i)) & BigInt(255));
            var rr = function (x, c) { return ((x >> BigInt(c)) | (x << BigInt(64 - c))) & M; };
            var w = new Array(80); h = h.slice();
            for (var off = 0; off < total; off += 128) {
                for (i = 0; i < 16; i++) { var v = BigInt(0); for (var j = 0; j < 8; j++) v = (v << BigInt(8)) | BigInt(p[off + 8 * i + j]); w[i] = v; }
                for (i = 16; i < 80; i++) {
                    var s0 = rr(w[i - 15], 1) ^ rr(w[i - 15], 8) ^ (w[i - 15] >> BigInt(7)), s1 = rr(w[i - 2], 19) ^ rr(w[i - 2], 61) ^ (w[i - 2] >> BigInt(6));
                    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & M;
                }
                var a = h[0], bb = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
                for (i = 0; i < 80; i++) {
                    var S1 = rr(e, 14) ^ rr(e, 18) ^ rr(e, 41), ch = (e & f) ^ (~e & M & g), t1 = (hh + S1 + ch + K512[i] + w[i]) & M;
                    var S0 = rr(a, 28) ^ rr(a, 34) ^ rr(a, 39), mj = (a & bb) ^ (a & c) ^ (bb & c), t2 = (S0 + mj) & M;
                    hh = g; g = f; f = e; e = (d + t1) & M; d = c; c = bb; bb = a; a = (t1 + t2) & M;
                }
                var nh = [a, bb, c, d, e, f, g, hh];
                for (i = 0; i < 8; i++) h[i] = (h[i] + nh[i]) & M;
            }
            return h.map(function (x) { return x.toString(16).padStart(16, '0'); }).join('');
        }
        // SHA2(chuỗi, 224|256|384|512|0); độ dài băm khác → NULL (như MySQL)
        function sha2(s, bits) {
            bits = Math.trunc(Number(bits));
            init();
            if (bits === 0 || bits === 256) return hex(sha256core(s, H256), false);
            if (bits === 224) return hex(sha256core(s, H224), false).slice(0, 56);
            if (bits === 512) return sha512core(s, H512);
            if (bits === 384) return sha512core(s, H384).slice(0, 96);
            return null;
        }
        var CRC = null;
        function crc32(s) {
            if (!CRC) { CRC = []; for (var i = 0; i < 256; i++) { var c = i; for (var k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; CRC.push(c >>> 0); } }
            var b = bytesOf(s), crc = 0xffffffff;
            for (var j = 0; j < b.length; j++) crc = CRC[(crc ^ b[j]) & 255] ^ (crc >>> 8);
            return (crc ^ 0xffffffff) >>> 0;
        }
        return { md5: md5, sha1: sha1, sha2: sha2, crc32: crc32 };
    })();
    var MORE = {
        ascii: [1, function (s) { return str(s) ? str(s).charCodeAt(0) : 0; }],
        strcmp: [2, function (a, b) { a = str(a).toLowerCase(); b = str(b).toLowerCase(); return a < b ? -1 : a > b ? 1 : 0; }],
        mysql_hex: [1, function (x) { return typeof x === 'number' ? Math.round(x).toString(16).toUpperCase() : list(new TextEncoder().encode(str(x))).map(function (b) { return pad(b.toString(16)); }).join('').toUpperCase(); }],
        unhex: [1, function (s) { s = str(s); return /^([0-9a-f]{2})*$/i.test(s) ? new TextDecoder().decode(new Uint8Array((s.match(/../g) || []).map(function (h) { return parseInt(h, 16); }))) : null; }],
        bin: [1, function (n) { return Math.trunc(n).toString(2); }],
        oct: [1, function (n) { return Math.trunc(n).toString(8); }],
        conv: [3, function (s, from, to) { var n = parseInt(str(s), from); return isNaN(n) ? null : n.toString(to).toUpperCase(); }],
        bit_count: [1, function (n) { return Math.trunc(n).toString(2).split('1').length - 1; }],
        exp: [1, Math.exp],
        ln: [1, function (x) { return x > 0 ? Math.log(x) : null; }],
        log: [1, function (a, b) { if (b === undefined) return a > 0 ? Math.log(a) : null; return a > 1 && b > 0 ? Math.log(b) / Math.log(a) : null; }],
        log10: [1, function (x) { return x > 0 ? Math.log10(x) : null; }],
        log2: [1, function (x) { return x > 0 ? Math.log2(x) : null; }],
        pi: [0, function () { return Math.PI; }],
        sin: [1, Math.sin], cos: [1, Math.cos], tan: [1, Math.tan], atan: [1, function (a, b) { return b === undefined ? Math.atan(a) : Math.atan2(a, b); }],
        asin: [1, function (x) { return Math.abs(x) > 1 ? null : Math.asin(x); }],
        acos: [1, function (x) { return Math.abs(x) > 1 ? null : Math.acos(x); }],
        radians: [1, function (x) { return x * Math.PI / 180; }],
        degrees: [1, function (x) { return x * 180 / Math.PI; }],
        weekday: [1, withDate(function (d) { return (d.getUTCDay() + 6) % 7; })],
        dayofyear: [1, withDate(dayOfYear)],
        week: [1, withDate(function (d) { return Math.floor((dayOfYear(d) + new Date(Date.UTC(d.getUTCFullYear(), 0, 1)).getUTCDay() - 1) / 7); })],
        to_days: [1, withDate(function (d) { return Math.floor(d / 864e5) + 719528; })],
        from_days: [1, function (n) { return ymd(new Date((n - 719528) * 864e5)); }],
        makedate: [2, function (y, n) { return n > 0 ? ymd(new Date(Date.UTC(y, 0, n))) : null; }],
        unix_timestamp: [0, function (s) { if (s === undefined) return Math.floor(Date.now() / 1000); var d = date(s); return d ? Math.floor((d.getTime() + new Date(d.getTime()).getTimezoneOffset() * 6e4) / 1000) : 0; }],
        from_unixtime: [1, function (n, f) { var d = new Date(n * 1000), local = new Date(d.getTime() - d.getTimezoneOffset() * 6e4), s = ymd(local) + ' ' + hms(local); return f === undefined ? s : format(s, f); }],
        time_to_sec: [1, seconds],
        sec_to_time: [1, function (n) { return clock(Math.trunc(n)); }],
        time_format: [2, function (s, f) { var x = seconds(s); return x === null ? null : format('2000-01-01 ' + clock(x), f); }],
        str_to_date: [2, function (s, f) {
            var keys = [], src = str(f).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%([YmcdeHis])/g, function (x, k) { keys.push(k); return k === 'Y' ? '(\\d{4})' : '(\\d{1,2})'; });
            var m = regex('^' + src, '').exec(str(s)); if (!m) return null;
            var v = {}; keys.forEach(function (k, i) { v[{ c: 'm', e: 'd' }[k] || k] = +m[i + 1]; });
            var day = v.Y + '-' + pad(v.m) + '-' + pad(v.d), d = date(day);
            if (!d || ymd(d) !== day) return null;
            return /%[His]/.test(f) ? day + ' ' + pad(v.H || 0) + ':' + pad(v.i || 0) + ':' + pad(v.s || 0) : day;
        }],
        extract_part: [2, function (u, s) {
            var d = date(s); if (!d) return null;
            var p = { YEAR: d.getUTCFullYear(), MONTH: d.getUTCMonth() + 1, DAY: d.getUTCDate(), HOUR: d.getUTCHours(), MINUTE: d.getUTCMinutes(), SECOND: d.getUTCSeconds(), QUARTER: Math.floor(d.getUTCMonth() / 3) + 1, YEAR_MONTH: d.getUTCFullYear() * 100 + d.getUTCMonth() + 1 };
            return u in p ? p[u] : fail('EXTRACT ' + u + ' chưa hỗ trợ');
        }],
        mysql_format: [2, function (x, d) { return num(x).toLocaleString('en-US', { minimumFractionDigits: num(d), maximumFractionDigits: num(d) }); }],
        sleep: [1, function () { return 0; }],
        version: [0, function () { return '8.0 (mô phỏng MNHA)'; }],
        uuid: [0, function () { return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : r & 3 | 8).toString(16); }); }],
        md5: [1, function (s) { return Hash.md5(s); }],
        sha1: [1, function (s) { return Hash.sha1(s); }],
        sha: [1, function (s) { return Hash.sha1(s); }],
        sha2: [2, function (s, bits) { return Hash.sha2(s, bits); }],
        crc32: [1, function (s) { return Hash.crc32(s); }],
        regexp_like: [2, function (s, p, mt) { return regex(p, '', mt).test(str(s)) ? 1 : 0; }],
        // REGEXP_REPLACE(chuỗi, mẫu, thay_thế [, vị_trí [, lần_khớp (0 = tất cả) [, match_type]]]); $1…$9 là nhóm bắt
        regexp_replace: [3, function (s, p, r, pos, occ, mt) {
            s = str(s); pos = pos === undefined ? 1 : Math.max(1, num(pos)); occ = occ === undefined ? 0 : num(occ);
            var head = s.slice(0, pos - 1), tail = s.slice(pos - 1), re = regex(p, 'g', mt), out = '', last = 0, n = 0, m;
            re.lastIndex = 0;
            while ((m = re.exec(tail))) {
                if (m[0] === '') re.lastIndex++;
                n++;
                if (occ === 0 || n === occ) {
                    out += tail.slice(last, m.index) + str(r).replace(/\$(\d)/g, function (x, d) { return m[+d] === undefined ? '' : m[+d]; });
                    last = m.index + m[0].length;
                    if (occ !== 0) break;
                }
            }
            return head + out + tail.slice(last);
        }],
        regexp_substr: [2, function (s, p, pos, occ, mt) { var m = nthMatch(s, p, pos, occ, mt); return m ? m[0] : null; }],
        // REGEXP_INSTR(chuỗi, mẫu [, vị_trí [, lần_khớp [, return_option (0 = đầu, 1 = sau chỗ khớp) [, match_type]]]]); 0 nếu không khớp
        regexp_instr: [2, function (s, p, pos, occ, ret, mt) { var m = nthMatch(s, p, pos, occ, mt); return m ? m.index + 1 + (num(ret) === 1 ? m[0].length : 0) : 0; }],
        json_valid: [1, function (s) { try { JSON.parse(s); return 1; } catch (e) { return 0; } }],
        json_extract: [2, function (doc, path) {
            if (!/^\$(\.\w+|\[\d+\])*$/.test(path)) fail('Đường dẫn JSON chưa hỗ trợ: ' + path);
            var v = parseJson(doc);
            (str(path).match(/\w+/g) || []).forEach(function (k) { v = v !== null && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, k) ? v[k] : undefined; });
            return v === undefined ? null : typeof v === 'number' ? v : JSON.stringify(v);
        }],
        json_unquote: [1, function (s) { return /^"[\s\S]*"$/.test(s) ? parseJson(s) : s; }]
    };
    // Các hàm tự xử lý NULL
    var NULLABLE = {
        field: function (a) { for (var i = 1; i < a.length; i++) if (a[0] !== null && a[i] !== null && str(a[i]).toLowerCase() === str(a[0]).toLowerCase()) return i; return 0; },
        elt: function (a) { var n = Math.round(a[0]); return n >= 1 && n < a.length ? a[n] : null; },
        find_in_set: function (a) { return a[0] === null || a[1] === null ? null : str(a[1]).toLowerCase().split(',').indexOf(str(a[0]).toLowerCase()) + 1; },
        json_array: function (a) { return JSON.stringify(a); },
        json_object: function (a) { if (a.length % 2) fail('Sai số tham số của hàm json_object()'); var o = {}; for (var i = 0; i < a.length; i += 2) o[a[i]] = a[i + 1]; return JSON.stringify(o); }
    };
    var FN = {       // [số tham số tối thiểu, hàm] — tham số NULL thì kết quả NULL
        char_length: [1, function (s) { return Array.from(str(s)).length; }],
        substring: [2, function (s, p, n) { s = str(s); var a = p < 0 ? s.length + num(p) : p - 1; return p == 0 ? '' : s.substr(a, n === undefined ? s.length : Math.max(0, n)); }],
        mid: [3, function (s, p, n) { return FN.substring[1](s, p, n); }],
        substring_index: [3, function (s, d, n) { var p = str(s).split(str(d)); return (n > 0 ? p.slice(0, n) : n < 0 ? p.slice(n) : []).join(d); }],
        right: [2, function (s, n) { return n <= 0 ? '' : str(s).slice(-n); }],
        left: [2, function (s, n) { return str(s).slice(0, Math.max(0, n)); }],
        reverse: [1, function (s) { return Array.from(str(s)).reverse().join(''); }],
        repeat: [2, function (s, n) { return str(s).repeat(Math.max(0, Math.min(n, 100000))); }],
        space: [1, function (n) { return ' '.repeat(Math.max(0, Math.min(n, 100000))); }],
        lpad: [3, function (s, n, p) { return str(s).padStart(n, str(p)).slice(0, n); }],
        rpad: [3, function (s, n, p) { return str(s).padEnd(n, str(p)).slice(0, n); }],
        locate: [2, function (n, s, p) { return str(s).toLowerCase().indexOf(str(n).toLowerCase(), (p || 1) - 1) + 1; }],
        ucase: [1, function (s) { return str(s).toUpperCase(); }],
        lcase: [1, function (s) { return str(s).toLowerCase(); }],
        floor: [1, function (x) { return Math.floor(x); }],
        pow: [2, function (a, b) { return Math.pow(a, b); }],
        power: [2, function (a, b) { return Math.pow(a, b); }],
        sqrt: [1, function (x) { return x < 0 ? null : Math.sqrt(x); }],
        sign: [1, function (x) { return Math.sign(x); }],
        truncate: [2, function (x, d) { var f = Math.pow(10, d); return Math.trunc(num((x * f).toPrecision(15))) / f; }],
        rand: [0, function () { return Math.random(); }],
        greatest: [2, function () { return [].slice.call(arguments).reduce(function (a, b) { return b > a ? b : a; }); }],
        least: [2, function () { return [].slice.call(arguments).reduce(function (a, b) { return b < a ? b : a; }); }],
        datediff: [2, function (a, b) { var x = date(a), y = date(b); return x && y ? Math.round((date(ymd(x)) - date(ymd(y))) / 864e5) : null; }],
        date_add: [3, function (s, n, u) { return dateAdd(s, num(n), u, 1); }],
        date_sub: [3, function (s, n, u) { return dateAdd(s, num(n), u, -1); }],
        timestampdiff: [3, function (u, a, b) {
            var x = date(a), y = date(b); if (!x || !y) return null;
            if (UNIT_MS[u]) return Math.trunc((y - x) / UNIT_MS[u]);
            var m = (y.getUTCFullYear() - x.getUTCFullYear()) * 12 + y.getUTCMonth() - x.getUTCMonth();
            if (m > 0 && addMonths(x, m) > y) m--; else if (m < 0 && addMonths(x, m) < y) m++;
            return Math.trunc(m / UNIT_MONTH[u]);
        }],
        date_format: [2, format],
        last_day: [1, function (s) { var d = date(s); return d ? ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))) : null; }],
        dayname: [1, function (s) { return format(s, '%W'); }],
        monthname: [1, function (s) { return format(s, '%M'); }],
        dayofweek: [1, function (s) { var d = date(s); return d ? d.getUTCDay() + 1 : null; }],
        dayofmonth: [1, function (s) { var d = date(s); return d ? d.getUTCDate() : null; }],
        quarter: [1, function (s) { var d = date(s); return d ? Math.floor(d.getUTCMonth() / 3) + 1 : null; }],
        hour: [1, function (s) { var d = date(s); return d ? d.getUTCHours() : null; }],
        minute: [1, function (s) { var d = date(s); return d ? d.getUTCMinutes() : null; }],
        second: [1, function (s) { var d = date(s); return d ? d.getUTCSeconds() : null; }],
        format: [2, function (x, d) { return num(x).toLocaleString('en-US', { minimumFractionDigits: num(d), maximumFractionDigits: num(d) }); }]
    };
    Object.keys(MORE).forEach(function (k) { FN[k] = MORE[k]; });
    delete FN.format;
    function builtin(name, a) {
        if (Object.prototype.hasOwnProperty.call(NULLABLE, name)) return { v: NULLABLE[name](a) };
        if (name === 'concat_ws') return { v: a[0] === null ? null : a.slice(1).filter(function (x) { return x !== null; }).join(a[0]) };
        var f = Object.prototype.hasOwnProperty.call(FN, name) ? FN[name] : null;
        if (!f) return null;
        if (a.length < f[0]) fail('Sai số tham số của hàm ' + name + '()');
        return { v: a.some(function (x) { return x === null; }) ? null : f[1].apply(null, a) };
    }

    root.SqlRoutines = { session: session };
})(typeof window !== 'undefined' ? window : globalThis);
