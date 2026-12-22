// public/js/sqliteStore.js — chế độ SQLite dùng CHUNG database với chế độ MySQL (codes/sql-db, CSV + _schema.json):
// trạng thái engine MNHA (đã khôi phục từ GitHub) → dựng database SQLite thật → chạy xong đổi ngược về trạng thái MNHA để lưu như cũ.
// Bảng/view/index không đổi cấu trúc thì giữ nguyên thông tin cũ (kiểu MySQL, CHECK, procedure, trigger MySQL… không bị mất).
(function (root) {
    'use strict';
    function q(n) { return '"' + String(n).replace(/"/g, '""') + '"'; }
    function low(n) { return String(n).toLowerCase(); }
    function lit(v) {
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'object' && '$real' in v) return Number.isInteger(v.$real) ? v.$real + '.0' : String(v.$real);
        return typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
    }
    function rows(db, sql) { var st = db.prepare(sql), out = []; try { while (st.step()) out.push(st.getAsObject()); } finally { st.free(); } return out; }
    // dấu vân tay cấu trúc: MySQL ALTER bảng thì câu CREATE TABLE của SQLite lưu trước đó không còn dùng được
    function sig(t) { return JSON.stringify([t.name, t.columns, t.pk, t.uniques, t.checks, t.fks || []]); }

    function ddl(t, bare) {
        var pk = t.pk || [], parts = (t.columns || []).map(function (c) {
            var type = String(c.type || ''), s = q(c.name);
            if (type) s += ' ' + (/^[A-Za-z_ ]+(\(\s*\d+(\s*,\s*\d+)?\s*\))?[A-Za-z_ ]*$/.test(type) ? type : 'TEXT');
            if (pk.length === 1 && low(pk[0]) === low(c.name)) s += ' PRIMARY KEY' + (c.ai && /^integer$/i.test(type) ? ' AUTOINCREMENT' : '');
            if (c.notNull) s += ' NOT NULL';
            if (c.unique) s += ' UNIQUE';
            if (!bare && c.dflt != null) { var d = String(c.dflt).trim(); s += ' DEFAULT ' + (/^('([^']|'')*'|[+-]?[\d.]+|null|true|false|current_(date|time|timestamp))$/i.test(d) ? d : '(' + d + ')'); }
            return s;
        });
        if (pk.length > 1) parts.push('PRIMARY KEY (' + pk.map(q).join(', ') + ')');
        (t.uniques || []).forEach(function (u) { var c = Array.isArray(u) ? u : (u.cols || u.columns); if (c) parts.push('UNIQUE (' + c.map(q).join(', ') + ')'); });
        (t.fks || []).forEach(function (f) {
            parts.push('FOREIGN KEY (' + f.cols.map(q).join(', ') + ') REFERENCES ' + q(f.ref) + (f.refCols && f.refCols.length ? ' (' + f.refCols.map(q).join(', ') + ')' : '') +
                (f.onDelete ? ' ON DELETE ' + f.onDelete : '') + (f.onUpdate ? ' ON UPDATE ' + f.onUpdate : ''));
        });
        return 'CREATE TABLE ' + q(t.name) + ' (' + parts.join(', ') + ')';
    }
    function master(db) {
        var m = {};
        rows(db, "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").forEach(function (r) { m[r.type + ':' + low(r.name)] = r; });
        return m;
    }

    // Dựng database SQLite từ trạng thái → { prev, before } để đổi ngược sau khi chạy
    function restore(db, stateJson) {
        var st = JSON.parse(stateJson || '{}'), tables = st.tables || {}, later = [];
        Object.keys(tables).forEach(function (k) {
            var t = tables[k];
            if (t.sqliteSql && t.sqliteSig === sig(t)) db.run(t.sqliteSql);
            else try { db.run(ddl(t)); } catch (_) { db.run(ddl(t, true)); }      // DEFAULT kiểu MySQL mà SQLite không hiểu
            var cols = t.columns.map(function (c) { return q(c.name); }), hasRowid = !/\bWITHOUT\s+ROWID\b/i.test(t.sqliteSql || '') && !t.columns.some(function (c) { return low(c.name) === 'rowid'; });
            (t.rows || []).forEach(function (r) {
                db.run('INSERT INTO ' + q(t.name) + ' (' + (hasRowid ? ['rowid'].concat(cols) : cols).join(', ') + ') VALUES (' + (hasRowid ? [r.r].concat(r.v) : r.v).map(lit).join(', ') + ')');
            });
            later = later.concat(t.sqliteTriggers || []);
        });
        Object.keys(st.seq || {}).forEach(function (k) {
            if (!tables[k] || !rows(db, "SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'").length) return;
            db.run('DELETE FROM sqlite_sequence WHERE name = ' + lit(tables[k].name));
            db.run('INSERT INTO sqlite_sequence (name, seq) VALUES (' + lit(tables[k].name) + ', ' + lit(st.seq[k]) + ')');
        });
        var hidden = {};     // index/view cú pháp MySQL mà SQLite không dựng được: giữ nguyên, không coi là đã xoá
        Object.keys(st.indexes || {}).forEach(function (k) {
            var x = st.indexes[k];
            try { db.run(x.sqliteSql || 'CREATE ' + (x.unique ? 'UNIQUE ' : '') + 'INDEX ' + q(x.name) + ' ON ' + q(x.table) + ' (' + x.columns.map(q).join(', ') + ')'); } catch (_) { hidden['index:' + k] = 1; }
        });
        Object.keys(st.views || {}).forEach(function (k) {
            var v = st.views[k];
            try { db.run('CREATE VIEW ' + q(v.name) + (v.cols && v.cols.length ? ' (' + v.cols.map(q).join(', ') + ')' : '') + ' AS ' + v.sql); } catch (_) { hidden['view:' + k] = 1; }
        });
        later.forEach(function (s) { db.run(s); });
        return { prev: st, before: master(db), hidden: hidden };
    }

    // Định nghĩa bảng mới/đã đổi: lấy từ engine MNHA (cùng phương ngữ SQLite); engine không đọc được thì lấy từ PRAGMA
    function probe(sql, name) {
        try {
            root.SqlJs.useDatabase('__sqlite_probe__'); root.SqlJs.execute(sql);
            var t = JSON.parse(root.SqlJs.exportState()).tables[low(name)];
            return t || null;
        } catch (_) { return null; }
    }
    function fromPragma(db, name, sql) {
        var info = rows(db, 'PRAGMA table_info(' + q(name) + ')'), fks = {};
        rows(db, 'PRAGMA foreign_key_list(' + q(name) + ')').forEach(function (f) {
            var k = fks[f.id] || (fks[f.id] = { name: null, cols: [], ref: f.table, refCols: [], onDelete: f.on_delete, onUpdate: f.on_update });
            k.cols.push(f.from); if (f.to != null) k.refCols.push(f.to);
        });
        var t = {
            name: name, checks: [], uniques: [],
            columns: info.map(function (c) { return { name: c.name, type: c.type, notNull: !!c.notnull, primary: false, unique: false, ai: false, dflt: c.dflt_value, collate: 'BINARY', checks: [] }; }),
            pk: info.filter(function (c) { return c.pk; }).sort(function (a, b) { return a.pk - b.pk; }).map(function (c) { return c.name; })
        };
        if (t.pk.length === 1) t.columns.forEach(function (c) { if (c.name === t.pk[0]) { c.primary = true; c.ai = /\bAUTOINCREMENT\b/i.test(sql); } });
        if (Object.keys(fks).length) t.fks = Object.keys(fks).map(function (k) { return fks[k]; });
        return t;
    }
    function readRows(db, t) {
        var cols = t.columns.map(function (c) { return q(c.name); }), sel = cols.concat(cols.map(function (c) { return 'typeof(' + c + ')'; })).join(', '), n = cols.length, st, hasRowid = true;
        try { st = db.prepare('SELECT rowid, ' + sel + ' FROM ' + q(t.name) + ' ORDER BY rowid'); }
        catch (_) { st = db.prepare('SELECT ' + sel + ' FROM ' + q(t.name)); hasRowid = false; }
        var out = [];
        try {
            while (st.step()) {
                var a = st.get(), o = hasRowid ? 1 : 0, v = [];
                for (var i = 0; i < n; i++) {
                    var x = a[o + i], type = a[o + n + i];
                    if (type === 'blob') throw new Error('bảng "' + t.name + '" có dữ liệu BLOB nên không lưu được (CSV chỉ lưu số và chuỗi)');
                    v.push(type === 'real' && Number.isInteger(x) ? { $real: x } : x);
                }
                out.push({ r: hasRowid ? a[0] : out.length + 1, v: v });
            }
        } finally { st.free(); }
        return out;
    }

    // Database SQLite sau khi chạy → chuỗi trạng thái cho SqlJs.importState (lưu y như chế độ MySQL)
    function capture(db, ctx) {
        var prev = ctx.prev, now = master(db), tables = {}, indexes = {}, views = {}, seq = {};
        function same(k) { return ctx.before[k] && now[k] && ctx.before[k].sql === now[k].sql; }
        var base = null;
        try { root.SqlJs.useDatabase('__sqlite_base__'); base = JSON.parse(root.SqlJs.exportState()); } catch (_) { }
        Object.keys(now).forEach(function (key) {
            var m = now[key], k = low(m.name);
            if (m.type === 'table') {
                if (/^CREATE\s+VIRTUAL\b/i.test(m.sql)) throw new Error('bảng ảo "' + m.name + '" không lưu được');
                var old = (prev.tables || {})[k], t;
                if (old && same(key)) t = old;
                else {
                    t = probe(m.sql, m.name) || fromPragma(db, m.name, m.sql);
                    var real = rows(db, 'PRAGMA table_info(' + q(m.name) + ')').map(function (c) { return low(c.name); });      // bỏ cột tự sinh (GENERATED)
                    if (t.columns.map(function (c) { return low(c.name); }).join() !== real.join()) t = fromPragma(db, m.name, m.sql);
                    t.name = m.name; t.sqliteSql = m.sql; t.sqliteSig = sig(t);
                }
                t.rows = readRows(db, t);
                delete t.sqliteTriggers;
                tables[k] = t;
            }
        });
        Object.keys(now).forEach(function (key) {
            var m = now[key], k = low(m.name);
            if (m.type === 'trigger') { var t = tables[low(m.tbl_name)]; if (t) (t.sqliteTriggers || (t.sqliteTriggers = [])).push(m.sql); }
            else if (m.type === 'index') {
                if (!m.sql) return;
                indexes[k] = same(key) && (prev.indexes || {})[k] ? prev.indexes[k]
                    : { name: m.name, table: m.tbl_name, columns: rows(db, 'PRAGMA index_info(' + q(m.name) + ')').map(function (c) { return c.name; }).filter(Boolean), unique: /^CREATE\s+UNIQUE\b/i.test(m.sql), sqliteSql: m.sql };
            } else if (m.type === 'view') {
                var p = /^CREATE\s+VIEW\s+(?:"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|[^\s(]+)\s*(?:\(([^)]*)\))?\s*AS\s+([\s\S]*)$/i.exec(m.sql);
                views[k] = same(key) && (prev.views || {})[k] ? prev.views[k]
                    : { name: m.name, cols: p && p[1] ? p[1].split(',').map(function (c) { return c.trim().replace(/^["`\[]|["`\]]$/g, ''); }) : null, sql: p ? p[2] : m.sql };
            }
        });
        Object.keys(ctx.hidden).forEach(function (h) {
            var i = h.indexOf(':'), type = h.slice(0, i), k = h.slice(i + 1);
            if (type === 'view' && !views[k]) views[k] = prev.views[k];
            if (type === 'index' && tables[low(prev.indexes[k].table)] && !indexes[k]) indexes[k] = prev.indexes[k];
        });
        if (now['table:sqlite_sequence'] || rows(db, "SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'").length)
            rows(db, 'SELECT name, seq FROM sqlite_sequence').forEach(function (r) { if (tables[low(r.name)]) seq[low(r.name)] = r.seq; });
        Object.keys(prev.seq || {}).forEach(function (k) { if (tables[k] && seq[k] === undefined && ctx.before['table:' + k] && same('table:' + k)) seq[k] = prev.seq[k]; });
        var out = Object.assign({}, base || {}, prev, { tables: tables, indexes: indexes, views: views, seq: seq });
        return JSON.stringify(out);
    }
    root.SqliteStore = { restore: restore, capture: capture };
})(typeof window !== 'undefined' ? window : globalThis);
