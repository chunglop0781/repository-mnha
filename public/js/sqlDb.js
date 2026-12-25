/* Database SQL ⇄ CSV trên GitHub (codes/sql-db). Trình duyệt KHÔNG giữ bản tạm: trước khi chạy khôi phục từ GitHub, chạy xong ghi lại.
   Mỗi bảng 1 file CSV (chuỗi luôn đặt trong "…", số để trần, NULL = ô trống) + _schema.json giữ cấu trúc/rowid để khôi phục đúng. */
(function (root) {
    'use strict';
    var BOM = '﻿', MAX_BYTES = 4 * 1024 * 1024;

    function fmtNum(v) { return Number.isInteger(v) ? String(v) : String(v); }
    function cellOut(v) {
        if (v === null || v === undefined) return '';
        if (typeof v === 'string') return '"' + v.replace(/"/g, '""') + '"';
        if (typeof v === 'number') return Number.isFinite(v) ? fmtNum(v) : '';
        if (typeof v === 'object' && '$real' in v) { var n = v.$real; return Number.isFinite(n) ? (Number.isInteger(n) ? n + '.0' : String(n)) : ''; }
        return '"' + String(v).replace(/"/g, '""') + '"';
    }
    // CSV → mảng dòng; mỗi ô { s: chuỗi, q: có nằm trong dấu nháy không }
    function parseCsv(text) {
        text = String(text || ''); if (text.charAt(0) === BOM) text = text.slice(1);
        var rows = [], row = [], cur = '', q = false, quoted = false, i = 0, n = text.length, c;
        function endCell() { row.push({ s: cur, q: quoted }); cur = ''; quoted = false; }
        function endRow() { endCell(); rows.push(row); row = []; }
        while (i < n) {
            c = text.charAt(i);
            if (q) {
                if (c === '"') { if (text.charAt(i + 1) === '"') { cur += '"'; i += 2; continue; } q = false; i++; continue; }
                cur += c; i++; continue;
            }
            if (c === '"' && cur === '') { q = true; quoted = true; i++; continue; }
            if (c === ',') { endCell(); i++; continue; }
            if (c === '\r') { i++; continue; }
            if (c === '\n') { endRow(); i++; continue; }
            cur += c; i++;
        }
        if (cur !== '' || quoted || row.length) endRow();
        return rows;
    }
    function cellIn(c) {
        if (!c) return null;
        if (c.q) return c.s;
        var s = c.s; if (s === '') return null;
        if (/^[+-]?\d+$/.test(s)) return Number(s);
        var n = Number(s);
        if (s.trim() !== '' && isFinite(n)) return Number.isInteger(n) ? { $real: n } : n;
        return s;
    }
    function safeFile(name, used) {
        var base = String(name).replace(/[^A-Za-z0-9_\-]/g, '_').slice(0, 70) || 'bang', f = base + '.csv', i = 2;
        while (used[f.toLowerCase()]) f = base + '_' + (i++) + '.csv';
        used[f.toLowerCase()] = 1; return f;
    }

    // Trạng thái engine (SqlJs.exportState) → { schema, csv:{file:text}, empty }
    function toFiles(stateJson) {
        var st = JSON.parse(stateJson), used = {}, csv = {}, tables = {}, keys = Object.keys(st.tables || {});
        keys.forEach(function (k) {
            var t = st.tables[k], file = safeFile(t.name || k, used), cols = (t.columns || []).map(function (c) { return c.name; });
            var lines = [cols.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(',')];
            (t.rows || []).forEach(function (r) { lines.push(r.v.map(cellOut).join(',')); });
            csv[file] = BOM + lines.join('\n') + '\n';
            var copy = {}; Object.keys(t).forEach(function (x) { if (x !== 'rows') copy[x] = t[x]; });
            copy.file = file; copy.rowids = (t.rows || []).map(function (r) { return r.r; });
            tables[k] = copy;
        });
        var schema = { v: 1, db: { v: st.v, tables: tables, indexes: st.indexes || {}, views: st.views || {}, seq: st.seq || {} } };
        var routines = 0;
        ['triggers', 'procs', 'funcs', 'events', 'users', 'dbs', 'tsql'].forEach(function (x) { var n = x === 'tsql' ? Object.keys(st[x] || {}).reduce(function (a, k) { return a + Object.keys(st[x][k]).length; }, 0) : Object.keys(st[x] || {}).length; if (n) { schema.db[x] = st[x]; routines += n; } });
        var ov = Array.isArray(st.overrides) ? st.overrides.filter(function (x) { return typeof x === 'string'; }) : [];   // database mẫu đã được chép nguyên sang database này
        if (ov.length) schema.db.overrides = ov;
        return { schema: schema, csv: csv, empty: !keys.length && !Object.keys(st.views || {}).length && !routines && !ov.length };
    }
    // { schema, csv } (từ GitHub) → chuỗi trạng thái cho SqlJs.importState
    function fromFiles(schema, csv) {
        var d = schema.db, tables = {};
        Object.keys(d.tables || {}).forEach(function (k) {
            var t = Object.assign({}, d.tables[k]), file = t.file, rowids = t.rowids || []; delete t.file; delete t.rowids;
            var rows = parseCsv(csv[file] || '').slice(1), nc = (t.columns || []).length;
            t.rows = rows.filter(function (r) { return !(r.length === 1 && r[0].s === '' && !r[0].q); }).map(function (r, i) {
                var v = []; for (var j = 0; j < nc; j++) v.push(cellIn(r[j]));
                return { r: rowids[i] || i + 1, v: v };
            });
            tables[k] = t;
        });
        var out = { v: d.v, tables: tables, indexes: d.indexes || {}, views: d.views || {}, seq: d.seq || {} };
        ['triggers', 'procs', 'funcs', 'events', 'users', 'dbs', 'tsql'].forEach(function (x) { if (d[x]) out[x] = d[x]; });
        if (Array.isArray(d.overrides) && d.overrides.length) out.overrides = d.overrides;
        return JSON.stringify(out);
    }
    // CSV → { columns, values } để vẽ lưới (dùng cho trang xem database)
    function csvToGrid(text) {
        var rows = parseCsv(text).filter(function (r) { return !(r.length === 1 && r[0].s === '' && !r[0].q); });
        if (!rows.length) return { columns: [], values: [] };
        return { columns: rows[0].map(function (c) { return c.s; }), values: rows.slice(1).map(function (r) { return r.map(cellIn).map(function (x) { return x && typeof x === 'object' ? x.$real : x; }); }) };
    }

    function api(method, url, body) {
        return fetch(url, { method: method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Lỗi'); return j; }); });
    }
    var sigs = {};
    function key(dir, file) { return (dir || '') + '|' + (file || ''); }
    function sigOf(f) { return JSON.stringify([f.schema, f.csv]); }

    // Khôi phục: trả chuỗi trạng thái, hoặc null nếu file .sql này chưa có database
    function load(dir, file) {
        return api('GET', '/code/sql/db/load?dir=' + encodeURIComponent(dir || '') + '&file=' + encodeURIComponent(file || '')).then(function (j) {
            if (!j.exists) { sigs[key(dir, file)] = null; return null; }
            sigs[key(dir, file)] = sigOf({ schema: j.schema, csv: j.csv });
            return fromFiles(j.schema, j.csv);
        });
    }
    // Lưu lại sau khi chạy (bỏ qua nếu không đổi gì). Trả { saved:boolean }
    function isSample(dir) { return String(dir || '').charAt(0) === '@'; }     // '@Example' = database mẫu có sẵn, chỉ đọc
    function save(dir, file, stateJson) {
        if (isSample(dir)) return Promise.resolve({ saved: false, readonly: true });
        var f = toFiles(stateJson), k = key(dir, file), had = sigs[k] !== undefined && sigs[k] !== null;
        if (f.empty) {
            if (!had) return Promise.resolve({ saved: false });
            return api('POST', '/code/sql/db/save', { dir: dir || '', file: file, empty: true }).then(function () { sigs[k] = null; return { saved: true, removed: true }; });
        }
        var sig = sigOf(f);
        if (sig === sigs[k]) return Promise.resolve({ saved: false });
        if (sig.length > MAX_BYTES) return Promise.reject(new Error('Database quá lớn (tối đa 4MB) nên không lưu được'));
        return api('POST', '/code/sql/db/save', { dir: dir || '', file: file, schema: f.schema, csv: f.csv }).then(function (j) { sigs[k] = sig; return { saved: true, folder: j.folder }; });
    }

    root.SqlDb = { toFiles: toFiles, fromFiles: fromFiles, parseCsv: parseCsv, csvToGrid: csvToGrid, load: load, save: save, isSample: isSample };
})(typeof window !== 'undefined' ? window : globalThis);
