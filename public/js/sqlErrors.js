// public/js/sqlErrors.js — báo lỗi SQL ở chế độ MySQL đầy đủ như MySQL thật:
//   ERROR 1064 (42000) at line 3: You have an error in your SQL syntax; check the manual that corresponds to
//   your MySQL server version for the right syntax to use near 'EXIST ( ... ' at line 3
// Engine (compiler/sql, sqlRoutines) chỉ ném lỗi ngắn kiểu SQLite ("no such table: X"); module này đổi sang
// mã lỗi (errno), SQLSTATE và nội dung của MySQL 8.0. Dùng: SqlErrors.wrap(err, { stmt, sql, db }) → Error mới.
(function (root) {
    'use strict';
    var up = function (t) { return String(t === undefined || t === null ? '' : t).toUpperCase(); };
    var bare = function (t) { return String(t || '').replace(/^[`'"]|[`'"]$/g, ''); };
    var acct = function (t) { var x = bare(t), at = x.lastIndexOf('@'); return at > 0 ? "'" + x.slice(0, at) + "'@'" + x.slice(at + 1) + "'" : "'" + x + "'@'%'"; };     // user@host → 'user'@'host'
    var SYNTAX = 'You have an error in your SQL syntax; check the manual that corresponds to your MySQL server version for the right syntax to use near ';
    var TOK = /'(?:''|[^'])*'|`[^`]*`|"(?:""|[^"])*"|[A-Za-z_\u0080-\uffff$@][\w$\u0080-\uffff@]*|\d+(?:\.\d+)?|<=>|<>|<=|>=|!=|\|\||&&|\S/g;

    // ───── vị trí lỗi cú pháp ─────
    function lines(text, upto) { var n = 1, i; for (i = 0; i < upto && i < text.length; i++) if (text[i] === '\n') n++; return n; }
    function span(stmt) {       // văn bản gốc của câu lệnh (không gồm dấu kết thúc) và vị trí bắt đầu trong script
        if (!stmt || !stmt.pos || !stmt.pos.length || stmt.src === undefined) return null;
        var a = stmt.pos[0][0], b = stmt.pos[stmt.pos.length - 1][1];
        return { text: stmt.src.slice(a, b), base: a, startLine: lines(stmt.src, a) };
    }
    // token thứ k của câu lệnh đã dịch ↔ token tương ứng của câu lệnh gốc (đếm số lần xuất hiện của cùng một từ)
    function locate(stmt, sql, pos) {
        var toks = [], m, re = new RegExp(TOK.source, 'g');
        while ((m = re.exec(String(sql || '')))) toks.push({ w: m[0].toLowerCase(), at: m.index });
        var k = 0;
        while (k < toks.length && toks[k].at < pos) k++;
        if (pos === undefined || pos === null || k >= toks.length) return { eof: true };
        var nth = 0, i, want = toks[k].w;
        for (i = 0; i < k; i++) if (toks[i].w === want) nth++;
        for (i = 0; i < stmt.length; i++) if (String(stmt[i]).toLowerCase() === want && !nth--) return { idx: i };
        for (i = 0; i < stmt.length; i++) if (String(stmt[i]).toLowerCase() === want) return { idx: i };
        return k < stmt.length ? { idx: k } : { eof: true };
    }
    var NOT_OK = { IN: 1, LIKE: 1, BETWEEN: 1, REGEXP: 1, RLIKE: 1, MEMBER: 1 };
    function near(stmt, loc) {
        var sp = span(stmt);
        if (!sp) return { text: '', line: 1 };
        if (loc.eof || loc.idx === undefined || loc.idx >= stmt.length) return { text: '', line: lines(sp.text, sp.text.length) };
        var idx = loc.idx;
        // MySQL đọc "x NOT <gì đó>" rồi mới báo lỗi ở từ đứng sau NOT khi nó không phải IN/LIKE/BETWEEN/REGEXP
        if (up(stmt[idx]) === 'NOT' && idx > 0 && idx + 1 < stmt.length && !NOT_OK[up(stmt[idx + 1])]) idx++;
        var from = stmt.pos[idx][0] - sp.base, rest = sp.text.slice(from);
        return { text: Array.from(rest).slice(0, 80).join(''), line: lines(sp.text, from) };      // MySQL: near '%-.80s'
    }
    function syntax(stmt, loc) {
        var n = near(stmt, loc);
        return { errno: 1064, state: '42000', msg: SYNTAX + "'" + n.text + "' at line " + n.line };
    }

    // ───── tên mệnh đề cho lỗi "Unknown column" / "ambiguous" ─────
    function clauseAt(toks, i) {
        var depth = 0, j, t;
        for (j = i - 1; j >= 0; j--) {
            t = up(toks[j]);
            if (t === ')') depth++;
            else if (t === '(') { if (depth > 0) depth--; }
            else if (!depth) {
                if (t === 'WHERE') return 'where clause';
                if (t === 'HAVING') return 'having clause';
                if (t === 'ON' && up(toks[j + 1]) !== 'DUPLICATE' && up(toks[j + 1]) !== 'DELETE' && up(toks[j + 1]) !== 'UPDATE') return 'on clause';
                if (t === 'USING') return 'from clause';
                if (t === 'BY' && up(toks[j - 1]) === 'GROUP') return 'group statement';
                if (t === 'BY' && up(toks[j - 1]) === 'ORDER') return 'order clause';
                if (t === 'SELECT' || t === 'SET' || t === 'UPDATE') return 'field list';
            }
        }
        return 'field list';
    }
    function findCol(stmt, name) {      // vị trí và tên hiển thị (kèm tiền tố bảng nếu câu lệnh viết như vậy) của cột
        var bareName = String(name).split('.').pop().toLowerCase(), i;
        for (i = 0; i < stmt.length; i++) {
            if (bare(stmt[i]).toLowerCase() === bareName && !/^(SELECT|FROM|WHERE|AS)$/i.test(stmt[i])) {
                var shown = bare(stmt[i]);
                if (stmt[i - 1] === '.' && i >= 2) shown = bare(stmt[i - 2]) + '.' + shown;
                return { idx: i, shown: shown };
            }
        }
        return { idx: -1, shown: String(name) };
    }
    var ORD = { 1: 'st', 2: 'nd', 3: 'rd' };

    // ───── bảng ánh xạ: thông báo của engine → lỗi MySQL ─────
    function E(errno, state, msg) { return { errno: errno, state: state, msg: msg }; }
    var PART = [
        [/^Table has no partition for value/, 1526, 'HY000'], [/^Found a row that does not match the partition/, 1737, 'HY000'],
        [/^Duplicate partition name/, 1517, 'HY000'], [/^Wrong number of partitions defined/, 1504, 'HY000'],
        [/^For (RANGE|LIST|HASH|KEY) partitions each partition must be defined/, 1492, 'HY000'],
        [/^Syntax error: (RANGE|LIST) PARTITIONING requires/, 1479, 'HY000'], [/^Only (RANGE|LIST) PARTITIONING can use/, 1480, 'HY000'],
        [/^MAXVALUE cannot be used in LIST/, 1480, 'HY000'], [/^MAXVALUE can only be used in last partition/, 1481, 'HY000'],
        [/^Inconsistency in usage of column lists for partitioning/, 1490, 'HY000'], [/^VALUES LESS THAN value must be strictly increasing/, 1493, 'HY000'],
        [/^Multiple definition of same constant in list partitioning/, 1495, 'HY000'], [/^A (PRIMARY KEY|UNIQUE INDEX) must include all columns/, 1503, 'HY000'],
        [/^Partition management on a not partitioned table/, 1505, 'HY000'], [/^Cannot remove all partitions/, 1508, 'HY000'],
        [/^COALESCE PARTITION can only be used on HASH/, 1509, 'HY000'], [/^(DROP|REORGANIZE) PARTITION can only be used on RANGE/, 1512, 'HY000'],
        [/^PARTITION \(\) clause on non partitioned table/, 1747, 'HY000'], [/^Field in list of fields for partition function not found/, 1488, 'HY000']
    ];
    var RULES = [
        // ── bảng / cột / khoá
        [/^foreign key: no such table: (.+)$/, function (m) { return E(1824, 'HY000', "Failed to open the referenced table '" + m[1] + "'"); }],
        [/^foreign key mismatch: (.+) -> (.+)$/, function (m) { return E(1822, 'HY000', "Failed to add the foreign key constraint. Missing index for constraint '" + m[1] + "_ibfk_1' in the referenced table '" + m[2] + "'"); }],
        [/^no such table: (.+)$/, function (m, c) { return /^(DROP)$/.test(c.kind[0]) ? E(1051, '42S02', "Unknown table '{db}." + m[1] + "'") : E(1146, '42S02', "Table '{db}." + m[1] + "' doesn't exist"); }],
        [/^no such view: (.+)$/, function (m) { return E(1051, '42S02', "Unknown table '{db}." + m[1] + "'"); }],
        [/^no such index: (.+)$/, function (m) { return E(1091, '42000', "Can't DROP '" + m[1] + "'; check that column/key exists"); }],
        [/^no such column: (.+)$/, function (m, c) {
            var k = c.kind, col = findCol(c.stmt, m[1]);
            if (k[0] === 'ALTER' && c.words.indexOf('DROP') >= 0) return E(1091, '42000', "Can't DROP '" + col.shown + "'; check that column/key exists");
            if (k[0] === 'ALTER') return E(1054, '42S22', "Unknown column '" + col.shown + "' in '" + bare(c.stmt[2]) + "'");
            if (k[0] === 'CREATE' && /^(INDEX|UNIQUE|FULLTEXT)$/.test(k[1])) return E(1072, '42000', "Key column '" + col.shown + "' doesn't exist in table");
            return E(1054, '42S22', "Unknown column '" + col.shown + "' in '" + (col.idx < 0 ? 'field list' : clauseAt(c.stmt, col.idx)) + "'");
        }],
        [/^table (.+) has no column named (.+)$/, function (m) { return E(1054, '42S22', "Unknown column '" + m[2] + "' in 'field list'"); }],
        [/^ambiguous column name: (.+)$/, function (m, c) { var col = findCol(c.stmt, m[1]); return E(1052, '23000', "Column '" + col.shown + "' in " + (col.idx < 0 ? 'field list' : clauseAt(c.stmt, col.idx)) + ' is ambiguous'); }],
        [/^cannot join using column (.+) - column not present in both tables$/, function (m) { return E(1054, '42S22', "Unknown column '" + m[1] + "' in 'from clause'"); }],
        [/^(?:table|view) (.+) already exists$/, function (m) { return E(1050, '42S01', "Table '" + m[1] + "' already exists"); }],
        [/^there is already another table or index with this name: (.+)$/, function (m) { return E(1050, '42S01', "Table '" + m[1] + "' already exists"); }],
        [/^index (.+) already exists$/, function (m) { return E(1061, '42000', "Duplicate key name '" + m[1] + "'"); }],
        [/^duplicate column name: (.+)$/, function (m) { return E(1060, '42S21', "Duplicate column name '" + m[1] + "'"); }],
        [/^table must have at least one column$/, function () { return E(1113, '42000', 'A table must have at least 1 column'); }],
        [/^cannot drop column "(.+)": table must have at least one column$/, function () { return E(1090, '42000', "You can't delete all columns with ALTER TABLE; use DROP TABLE instead"); }],
        [/^Cannot add a NOT NULL column with default value NULL$/, function () { return E(1138, '22004', 'Invalid use of NULL value'); }],
        [/^cannot modify (.+) because it is a view$/, function (m, c) { return E(1288, 'HY000', 'The target table ' + m[1] + ' of the ' + (c.kind[0] === 'INSERT' || c.kind[0] === 'REPLACE' ? 'INSERT' : c.kind[0]) + ' is not updatable'); }],
        [/^no such foreign key: (.+)$/, function (m) { return E(1091, '42000', "Can't DROP '" + m[1] + "'; check that column/key exists"); }],
        // ── ràng buộc (dự phòng khi engine chưa kèm thông tin chi tiết)
        [/^UNIQUE constraint failed: (.+)$/, function (m) { return E(1062, '23000', "Duplicate entry '?' for key '" + m[1].split(',')[0].trim() + "'"); }],
        [/^NOT NULL constraint failed: (.+)\.(.+)$/, function (m) { return E(1048, '23000', "Column '" + m[2] + "' cannot be null"); }],
        [/^CHECK constraint failed: (.+)$/, function (m) { return E(3819, 'HY000', "Check constraint '" + m[1] + "_chk_1' is violated."); }],
        [/^FOREIGN KEY constraint failed/, function () { return E(1451, '23000', 'Cannot delete or update a parent row: a foreign key constraint fails'); }],
        [/^foreign key: cascade quá sâu$/, function () { return E(1451, '23000', 'Foreign key cascade delete/update exceeds max depth of 15.'); }],
        // ── biểu thức / truy vấn
        [/^no such function: (.+)$/, function (m) { return E(1305, '42000', 'FUNCTION {db}.' + m[1] + ' does not exist'); }],
        [/^wrong number of arguments to function (.+)\(\)$/, function (m) { return E(1582, '42000', "Incorrect parameter count in the call to native function '" + m[1] + "'"); }],
        [/^Sai số tham số của hàm (.+)\(\)$/, function (m) { return E(1582, '42000', "Incorrect parameter count in the call to native function '" + m[1] + "'"); }],
        [/^misuse of aggregate/, function () { return E(1111, 'HY000', 'Invalid use of group function'); }],
        [/^sub-select returns \d+ columns - expected 1$/, function () { return E(1241, '21000', 'Operand should contain 1 column(s)'); }],
        [/^row value misused$/, function () { return E(1241, '21000', 'Operand should contain 1 column(s)'); }],
        [/^SELECTs to the left and right of .* do not have the same number of result columns$/, function () { return E(1222, '21000', 'The used SELECT statements have a different number of columns'); }],
        [/^(\d+)(?:st|nd|rd|th) ORDER BY term out of range - should be between 1 and (\d+)$/, function (m, c) {
            var i, lim = +m[2], by = -1, t;
            for (i = 0; i < c.stmt.length; i++) if (up(c.stmt[i]) === 'BY' && up(c.stmt[i - 1]) === 'ORDER') by = i;
            for (i = by + 1; by >= 0 && i < c.stmt.length; i++) { t = c.stmt[i]; if (/^\d+$/.test(t) && +t > lim) return E(1054, '42S22', "Unknown column '" + t + "' in 'order clause'"); }
            return E(1054, '42S22', "Unknown column '" + (lim + 1) + "' in 'order clause'");
        }],
        [/^ESCAPE expression must be a single character$/, function () { return E(1210, 'HY000', 'Incorrect arguments to ESCAPE'); }],
        [/^(Invalid match type|Illegal argument to a regular expression|Biểu thức chính quy không hợp lệ)/, function (m, c, e) { return E(3685, 'HY000', 'Illegal argument to a regular expression.'); }],
        [/^recursive CTE exceeded max iterations$/, function () { return E(3636, 'HY000', 'Recursive query aborted after 1001 iterations. Try increasing @@cte_max_recursion_depth to a larger value.'); }],
        [/^JSON không hợp lệ$/, function () { return E(3141, '22032', 'Invalid JSON text in argument 1 to function json_extract: "Invalid value."'); }],
        [/^Đường dẫn JSON chưa hỗ trợ: (.+)$/, function (m) { return E(3143, '42000', 'Invalid JSON path expression. The error is around character position 1.'); }],
        [/^(unsupported statement|unsupported expression|invalid FROM|unsupported partition operation)$/, function (m, c) { return E(1235, '42000', "This version of MySQL doesn't yet support '" + c.kind.join(' ').trim() + "'"); }],
        [/^(INTERVAL|EXTRACT) .* chưa hỗ trợ$/, function (m) { return E(1235, '42000', "This version of MySQL doesn't yet support '" + m[0].replace(/ chưa hỗ trợ$/, '') + "'"); }],
        // ── giao dịch
        [/^no such savepoint: (.+)$/, function (m) { return E(1305, '42000', 'SAVEPOINT ' + m[1] + ' does not exist'); }],
        // ── procedure / function / trigger / event / user
        [/^PROCEDURE (.+) không tồn tại$/, function (m) { return E(1305, '42000', 'PROCEDURE {db}.' + m[1] + ' does not exist'); }],
        [/^PROCEDURE (.+) cần (\d+) tham số, nhận (\d+)$/, function (m) { return E(1318, '42000', 'Incorrect number of arguments for PROCEDURE {db}.' + m[1] + '; expected ' + m[2] + ', got ' + m[3]); }],
        [/^FUNCTION (.+) cần (\d+) tham số, nhận (\d+)$/, function (m) { return E(1318, '42000', 'Incorrect number of arguments for FUNCTION {db}.' + m[1] + '; expected ' + m[2] + ', got ' + m[3]); }],
        [/^FUNCTION (.+) kết thúc mà không RETURN$/, function (m) { return E(1321, '2F005', 'FUNCTION ' + m[1] + ' ended without RETURN'); }],
        [/^Biến chưa khai báo: (.+)$/, function (m) { return E(1327, '42000', 'Undeclared variable: ' + m[1]); }],
        [/^(PROCEDURE|FUNCTION) (.+) đã tồn tại$/, function (m) { return E(1304, '42000', m[1] + ' ' + m[2] + ' already exists'); }],
        [/^TRIGGER (.+) đã tồn tại$/, function () { return E(1359, 'HY000', 'Trigger already exists'); }],
        [/^EVENT (.+) đã tồn tại$/, function (m) { return E(1537, 'HY000', "Event '" + m[1] + "' already exists"); }],
        [/^Không có (PROCEDURE|FUNCTION) (.+)$/, function (m) { return E(1305, '42000', m[1] + ' {db}.' + m[2] + ' does not exist'); }],
        [/^Không có TRIGGER (.+)$/, function () { return E(1360, 'HY000', 'Trigger does not exist'); }],
        [/^Không có EVENT (.+)$/, function (m) { return E(1539, 'HY000', "Unknown event '" + m[1] + "'"); }],
        [/^Không có người dùng (.+)$/, function (m, c) {
            if (c.kind[0] === 'GRANT') return E(1410, '42000', 'You are not allowed to create a user with GRANT');
            if (c.kind[0] === 'REVOKE' || (c.kind[0] === 'SHOW' && c.kind[1] === 'GRANTS')) { var a = acct(m[1]).split('@'); return E(1141, '42000', 'There is no such grant defined for user ' + a[0] + ' on host ' + a[1]); }
            return E(1396, 'HY000', 'Operation ' + (c.kind[0] === 'DROP' ? 'DROP' : 'ALTER') + ' USER failed for ' + acct(m[1]));
        }],
        [/^Người dùng (.+) đã tồn tại$/, function (m) { return E(1396, 'HY000', 'Operation CREATE USER failed for ' + acct(m[1])); }],
        [/^(LEAVE|ITERATE) with no matching label: (.+)$/, function (m) { return E(1308, '42000', m[1] + ' with no matching label: ' + m[2]); }],
        [/^Redefining label (.+)$/, function (m) { return E(1309, '42000', 'Redefining label ' + m[1]); }],
        [/^RETURN is only allowed in a FUNCTION$/, function () { return E(1313, '42000', 'RETURN is only allowed in a FUNCTION'); }],
        [/^No RETURN found in FUNCTION (.+)$/, function (m) { return E(1320, '42000', 'No RETURN found in FUNCTION ' + m[1]); }],
        [/^Duplicate parameter: (.+)$/, function (m) { return E(1330, '42000', 'Duplicate parameter: ' + m[1]); }],
        [/^Duplicate variable: (.+)$/, function (m) { return E(1331, '42000', 'Duplicate variable: ' + m[1]); }],
        [/^Duplicate cursor: (.+)$/, function (m) { return E(1333, '42000', 'Duplicate cursor: ' + m[1]); }],
        [/^Cursor is already open$/, function () { return E(1325, '24000', 'Cursor is already open'); }],
        [/^Cursor hết dữ liệu$/, function () { return E(1329, '02000', 'No data - zero rows fetched, selected, or processed'); }],
        [/^Unknown system variable '(.+)'$/, function (m) { return E(1193, 'HY000', "Unknown system variable '" + m[1] + "'"); }],
        [/^Division by 0$/, function () { return E(1365, '22012', 'Division by 0'); }],
        [/^secure-file-priv$/, function () { return E(1290, 'HY000', 'The MySQL server is running with the --secure-file-priv option so it cannot execute this statement'); }],
        [/^SELECT INTO trả về nhiều hơn 1 dòng$/, function () { return E(1172, '42000', 'Result consisted of more than one row'); }],
        [/^SELECT INTO: số cột và số biến không khớp$/, function () { return E(1222, '21000', 'The used SELECT statements have a different number of columns'); }],
        [/^Case not found for CASE statement$/, function () { return E(1339, '20000', 'Case not found for CASE statement'); }],
        [/^Vượt quá (\d+) bước/, function (m) { return E(3024, 'HY000', 'Query execution was interrupted, maximum statement execution time exceeded (vượt quá ' + m[1] + ' bước — có thể vòng lặp vô hạn)'); }],
        [/^Cursor chưa mở: (.+)$/, function () { return E(1326, '24000', 'Cursor is not open'); }],
        [/^Không có cursor (.+)$/, function (m) { return E(1324, '42000', 'Undefined CURSOR: ' + m[1]); }],
        [/^FETCH: số cột và số biến không khớp$/, function () { return E(1328, 'HY000', 'Incorrect number of FETCH variables'); }],
        [/^Gọi procedure\/function lồng nhau quá sâu$/, function () { return E(1456, 'HY000', 'Recursive limit 32 (as set by the max_sp_recursion_depth variable) was exceeded for routine'); }],
        [/^Không có prepared statement: (.+)$/, function (m) { return E(1243, 'HY000', 'Unknown prepared statement handler (' + m[1] + ') given to EXECUTE'); }],
        [/^EXECUTE cần (\d+) tham số, nhận (\d+)$/, function () { return E(1210, 'HY000', 'Incorrect arguments to EXECUTE'); }],
        [/^Không PREPARE được lệnh này$/, function () { return E(1295, 'HY000', 'This command is not supported in the prepared statement protocol yet'); }],
        [/^Không dùng được PREPARE\/EXECUTE trong trigger hoặc function$/, function () { return E(1336, '0A000', 'Dynamic SQL is not allowed in stored function or trigger'); }],
        [/^trigger không được sửa chính bảng đang kích hoạt nó: (.+)$/, function (m) { return E(1442, 'HY000', "Can't update table '" + m[1] + "' in stored function/trigger because it is already used by statement which invoked this stored function/trigger."); }],
        [/^trigger không được dùng lệnh giao dịch$/, function () { return E(1422, 'HY000', 'Explicit or implicit commit is not allowed in stored function or trigger.'); }],
        [/^trigger lồng nhau quá sâu$/, function () { return E(1456, 'HY000', 'Recursive limit 32 (as set by the max_sp_recursion_depth variable) was exceeded for routine'); }],
        [/^Trigger\/function không được trả về bảng kết quả$/, function () { return E(1415, '0A000', 'Not allowed to return a result set from a trigger'); }],
        [/^Chỉ được SET NEW\./, function () { return E(1362, 'HY000', 'Updating of NEW row is not allowed in after trigger'); }],
        [/^Không dùng được (OLD|NEW)\.(.+) ở đây$/, function (m) { return E(1363, 'HY000', 'There is no ' + m[1] + ' row in on ' + 'INSERT/DELETE' + ' trigger'); }],
        [/^Thời điểm của EVENT không hợp lệ$/, function () { return E(1543, 'HY000', 'ENDS is either invalid or before STARTS'); }],
        [/^Chu kỳ EVENT không hợp lệ$/, function () { return E(1064, '42000', SYNTAX + "''"); }]
    ];
    // thông báo của engine đã là chữ của MySQL: chỉ cần gắn mã lỗi
    function known(raw) {
        var i, m;
        if ((m = /^Unknown column '(.*)' in '(.*)'$/.exec(raw))) return E(1054, '42S22', raw);
        if (/^Error in list of partitions to /.test(raw)) return E(1735, 'HY000', 'Unknown partition in the list of partitions');
        for (i = 0; i < PART.length; i++) if (PART[i][0].test(raw)) return E(PART[i][1], PART[i][2], raw);
        return null;
    }
    var SYN_VI = /^(Cú pháp|Thiếu dấu|HANDLER chỉ hỗ trợ|Trigger phải là|Trigger thiếu|Function thiếu|PREPARE cần đúng|Cú pháp EVENT|EVENT cần|Chỗ này không dùng được)/;

    // ───── API ─────
    // ctx: { stmt: mảng token gốc (kèm .pos/.src), sql: câu lệnh đã dịch gửi cho engine, db: tên database hiện tại }
    function describe(e, ctx) {
        ctx = ctx || {};
        var raw = String((e && e.message) || e || ''), stmt = ctx.stmt || [], db = ctx.db || 'mnha';
        var c = { stmt: stmt, kind: [up(stmt[0]), up(stmt[1])], words: stmt.map(up) }, r = null, i, m;
        if (e && e.my) r = E(e.my.errno, e.my.state, e.my.msg);
        else if (e && e.syntax) r = syntax(stmt, locate(stmt, ctx.sql, e.pos));
        else if (e && e.at !== undefined) r = syntax(stmt, { idx: e.at });
        else if ((m = /^(?:Cú pháp: cần ".*" nhưng gặp "(.*)"|Cú pháp: thừa "(.*)" sau thân lệnh)$/.exec(raw))) {
            var w = (m[1] !== undefined ? m[1] : m[2]) || '', at = -1;
            if (w && w !== 'hết câu lệnh') for (i = 0; i < stmt.length; i++) if (String(stmt[i]).toLowerCase() === w.toLowerCase()) { at = i; break; }
            r = syntax(stmt, at >= 0 ? { idx: at } : { eof: true });
        } else if (SYN_VI.test(raw) || /^Thiếu dấu/.test(raw)) r = syntax(stmt, { eof: true });
        else {
            r = known(raw);
            for (i = 0; !r && i < RULES.length; i++) if ((m = RULES[i][0].exec(raw))) r = RULES[i][1](m, c, e);
        }
        if (!r && e && e.sqlstate && e.sqlstate !== 'LOOP') {       // SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '...'
            r = E(/^02/.test(e.sqlstate) ? 1643 : 1644, e.sqlstate, /^SIGNAL SQLSTATE /.test(raw) ? 'Unhandled user-defined exception condition' : raw);
        }
        if (!r) r = E(1105, 'HY000', 'Unknown error: ' + raw);
        var sp = span(stmt), line = sp ? sp.startLine : 1, msg = String(r.msg).split('{db}').join(db);
        return { errno: r.errno, state: r.state, message: msg, line: line, text: 'ERROR ' + r.errno + ' (' + r.state + ') at line ' + line + ': ' + msg };
    }
    function wrap(e, ctx) {
        var d = describe(e, ctx), err = new Error(d.text);
        err.errno = d.errno; err.sqlstate = d.state; err.sqlMessage = d.message; err.line = d.line; err.cause = e;
        return err;
    }

    root.SqlErrors = { describe: describe, wrap: wrap };
})(typeof window !== 'undefined' ? window : globalThis);
