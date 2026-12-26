// public/js/erSqlParse.js — đọc/xuất SQL DDL cho sơ đồ ER (MySQL, SQL Server, PostgreSQL, SQLite). Dùng được ở trình duyệt và Node (test).
(function (root) {
    'use strict';
    const TOKEN = /(\s+)|(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|#(?![A-Za-z_])[^\n]*)|(N?'(?:\\[\s\S]|''|[^'\\])*')|(`(?:``|[^`])*`|"(?:""|[^"])*"|\[(?!\])(?:\]\]|[^\]])*\])|([\p{L}\p{M}\p{N}_$@#]+)|([\s\S])/gu;
    let seq = 0;
    const uid = (p) => `${p}_${Date.now().toString(36)}_${(seq++).toString(36)}`;

    function tokenize(sql) {
        const out = [];
        let nl = true;
        for (const m of String(sql || '').matchAll(TOKEN)) {
            const [all, space, comment, str, quoted, word, punct] = m;
            if (space || comment) { if (all.includes('\n')) nl = true; continue; }
            const t = { k: str ? 's' : quoted ? 'q' : word ? 'w' : 'p', v: all, nl };
            if (quoted) { t.v = all.slice(1, -1); t.quote = all[0]; }
            t.u = word ? word.toUpperCase() : (punct || '');
            out.push(t);
            nl = false;
        }
        return out;
    }

    function statements(tokens) {
        const list = [];
        let cur = [], depth = 0;
        const flush = () => { if (cur.length) list.push(cur); cur = []; depth = 0; };
        tokens.forEach((t, i) => {
            const next = tokens[i + 1] || {};
            if (t.u === 'GO' && t.nl && (!next.v || next.nl)) return flush();
            if (t.u === ';' && !depth) return flush();
            // thiếu dấu ; vẫn tách được câu lệnh
            if (!depth && (t.u === 'CREATE' || (t.u === 'ALTER' && next.u === 'TABLE') || (t.u === 'INSERT' && next.u === 'INTO') || (t.u === 'DROP' && next.u === 'TABLE'))) flush();
            if (t.u === '(') depth++;
            if (t.u === ')') depth--;
            cur.push(t);
        });
        flush();
        return list;
    }

    // Vị trí ngay sau dấu ) khớp với dấu ( ở vị trí i
    function closeAt(a, i) {
        let d = 0;
        for (let j = i; j < a.length; j++) {
            if (a[j].u === '(') d++;
            else if (a[j].u === ')' && !--d) return j + 1;
        }
        return a.length;
    }
    function splitComma(a) {
        const parts = [[]];
        let d = 0;
        a.forEach((t) => {
            if (t.u === '(') d++;
            if (t.u === ')') d--;
            if (t.u === ',' && !d) parts.push([]);
            else parts[parts.length - 1].push(t);
        });
        return parts.filter((p) => p.length);
    }
    const raw = (t) => (t.k === 'q' ? t.quote + t.v + (t.quote === '[' ? ']' : t.quote) : t.v);
    function text(a, keepQuotes) {
        let s = '';
        a.forEach((t, i) => {
            const v = keepQuotes ? raw(t) : t.v;
            const p = a[i - 1];
            if (p && !['(', ')', ',', '.'].includes(t.u) && !['(', '.'].includes(p.u)) s += ' ';
            if (p && p.u === ')' && t.u === '(') s += ' ';
            s += v;
        });
        return s;
    }

    // tên có thể dạng db.schema.bang → lấy phần cuối
    function readName(a, i) {
        let name = a[i] ? a[i].v : '';
        i++;
        while (a[i] && a[i].u === '.') {
            if (a[i + 1] && a[i + 1].u === '.') { i++; continue; }
            name = a[i + 1] ? a[i + 1].v : name;
            i += 2;
        }
        return [name, i];
    }
    // (a ASC, b(10)) → ['a','b'], trả kèm vị trí sau dấu )
    function readCols(a, i) {
        while (a[i] && a[i].u !== '(') i++;
        const end = closeAt(a, i);
        return [splitComma(a.slice(i + 1, end - 1)).map((p) => p[0].v), end];
    }
    function readReferences(a, i) {
        const [table, j] = readName(a, i);
        let cols = [], end = j;
        if (a[j] && a[j].u === '(') [cols, end] = readCols(a, j);
        const actions = [];
        while (a[end] && a[end].u === 'ON' && a[end + 1] && /^(DELETE|UPDATE)$/.test(a[end + 1].u)) {
            const n = /^(SET|NO)$/.test((a[end + 2] || {}).u) ? 4 : 3;
            actions.push(text(a.slice(end, end + n)).toUpperCase());
            end += n;
        }
        return { table, cols, actions: actions.join(' '), end };
    }

    // Ràng buộc mức bảng. Trả false nếu đoạn này là định nghĩa cột.
    function tableConstraint(t, a) {
        let i = 0;
        if (a[0].u === 'CONSTRAINT') i = 2;
        const head = a[i];
        if (!head) return true;
        const next = a[i + 1] || {};
        if (head.u === 'PRIMARY' && next.u === 'KEY') {
            t.pkCols.push(...readCols(a, i)[0]);
        } else if (head.u === 'FOREIGN' && next.u === 'KEY') {
            const [cols, end] = readCols(a, i);
            let j = end;
            while (a[j] && a[j].u !== 'REFERENCES') j++;
            if (a[j]) t.fks.push({ cols, ref: readReferences(a, j + 1) });
        } else if (head.u === 'UNIQUE') {
            const cols = readCols(a, i)[0];
            if (cols.length === 1) t.uqCols.push(cols[0]);
            else if (cols.length) t.uqSets.push(cols);
        } else if (head.u === 'CHECK' && next.u === '(') {
            t.extras.push(text(a.slice(i), true));
        } else if (/^(KEY|INDEX|FULLTEXT|SPATIAL|EXCLUDE)$/.test(head.u)) {
            // "key VARCHAR(10)" là cột, "KEY idx (ma)" là chỉ mục
            const open = a.findIndex((x) => x.u === '(');
            if (open < 0 || (a[open + 1] && /^(\d+|MAX)$/i.test(a[open + 1].v))) return false;
        } else {
            return i > 0;
        }
        return true;
    }

    const STOP = /^(CONSTRAINT|PRIMARY|NOT|NULL|UNIQUE|DEFAULT|REFERENCES|CHECK|IDENTITY|AUTO_INCREMENT|AUTOINCREMENT|COLLATE|GENERATED|COMMENT|AS|ON|FOREIGN|CHARSET|KEY)$/;
    function column(t, a) {
        const c = { id: uid('c'), name: a[0].v, type: '', pk: false, fk: false, uq: false, nn: false, extra: '' };
        let i = 1;
        const type = [];
        while (a[i] && !(a[i].k === 'w' && (STOP.test(a[i].u) || (a[i].u === 'CHARACTER' && (a[i + 1] || {}).u === 'SET')))) {
            const end = a[i].u === '(' ? closeAt(a, i) : i + 1;
            type.push(...a.slice(i, end));
            i = end;
        }
        c.type = text(type);
        const extra = [];
        const group = (j) => (a[j] && a[j].u === '(' ? closeAt(a, j) : j);
        while (i < a.length) {
            const u = a[i].u;
            let end = i + 1;
            if (u === 'PRIMARY') { c.pk = true; end = i + 2; while (a[end] && /^(ASC|DESC|CLUSTERED|NONCLUSTERED)$/.test(a[end].u)) end++; }
            else if (u === 'NOT' && (a[i + 1] || {}).u === 'NULL') { c.nn = true; end = i + 2; }
            else if (u === 'UNIQUE') { c.uq = true; if ((a[end] || {}).u === 'KEY') end++; }
            else if (u === 'CONSTRAINT') end = i + 2;
            else if (u === 'COMMENT') end = i + 2;
            else if (u === 'REFERENCES') { const ref = readReferences(a, i + 1); t.fks.push({ cols: [c.name], ref }); end = ref.end; }
            else if (u === 'DEFAULT') {
                let j = i + 1;
                if (/^[-+]$/.test((a[j] || {}).u)) j++;
                end = a[j] && a[j].u === '(' ? closeAt(a, j) : group(j + 1);
                while (a[end] && /^[.:]$/.test(a[end].u)) end = group(end + (a[end].u === ':' ? 3 : 2));
                extra.push(text(a.slice(i, end), true));
            } else if (u === 'IDENTITY' || u === 'CHECK') { end = group(i + 1); extra.push(text(a.slice(i, end), true)); }
            else if (u === 'COLLATE') { end = i + 2; extra.push(text(a.slice(i, end), true)); }
            else if (u === 'AS' || u === 'GENERATED' || u === 'ON') { extra.push(text(a.slice(i), true)); end = a.length; }
            else if (/^AUTO_?INCREMENT$/.test(u)) extra.push(u);
            i = end;
        }
        c.extra = extra.join(' ');
        t.columns.push(c);
    }

    const newTable = (name) => ({ id: uid('t'), name, x: 60, y: 60, columns: [], extras: [], pkCols: [], uqCols: [], uqSets: [], fks: [] });
    const item = (t, a) => { if (!tableConstraint(t, a)) column(t, a); };

    function parse(sql) {
        const tokens = tokenize(sql);
        const tables = [], alters = [], byName = new Map();
        let ignored = 0;
        statements(tokens).forEach((s) => {
            let i = 1;
            if (s[0].u === 'CREATE') {
                while (s[i] && /^(OR|REPLACE|GLOBAL|LOCAL|TEMP|TEMPORARY|UNLOGGED)$/.test(s[i].u)) i++;
                if (s[i] && s[i].u === 'TABLE') {
                    i++;
                    if (s[i] && s[i].u === 'IF') i += 3;
                    const [name, j] = readName(s, i);
                    if (s[j] && s[j].u === '(') {
                        const t = newTable(name);
                        splitComma(s.slice(j + 1, closeAt(s, j) - 1)).forEach((a) => item(t, a));
                        if (!byName.has(name.toLowerCase())) { byName.set(name.toLowerCase(), t); tables.push(t); }
                        return;
                    }
                }
            } else if (s[0].u === 'ALTER' && s[1] && s[1].u === 'TABLE') {
                i = 2;
                while (s[i] && /^(IF|EXISTS|ONLY)$/.test(s[i].u)) i++;
                const [name, j] = readName(s, i);
                const add = s.findIndex((x, k) => k >= j && x.u === 'ADD');
                if (add >= 0) { alters.push({ name, items: splitComma(s.slice(add + 1)) }); return; }
            }
            ignored++;
        });
        alters.forEach(({ name, items }) => {
            const t = byName.get(name.toLowerCase());
            if (!t) { ignored++; return; }
            items.forEach((a) => {
                while (a[0] && /^(ADD|COLUMN)$/.test(a[0].u)) a = a.slice(1);
                if (a.length) item(t, a);
            });
        });

        const find = (t, n) => t.columns.find((c) => c.name.toLowerCase() === String(n).toLowerCase());
        const names = (t, list) => list.map((n) => (find(t, n) || { name: n }).name);
        tables.forEach((t) => {
            t.pkCols.forEach((n) => { const c = find(t, n); if (c) c.pk = true; });
            t.uqCols.forEach((n) => { const c = find(t, n); if (c) c.uq = true; });
            t.uqSets.forEach((set) => t.extras.push({ unique: names(t, set) }));
        });
        const relations = [], seen = new Set(), missing = [];
        tables.forEach((child) => {
            child.fks.forEach(({ cols, ref }) => {
                const parent = byName.get(ref.table.toLowerCase());
                if (!parent) { missing.push(ref.table); return; }
                const refCols = ref.cols.length ? ref.cols : parent.columns.filter((c) => c.pk).map((c) => c.name);
                const from = names(parent, refCols), to = names(child, cols);
                const pk = child.columns.filter((c) => c.pk);
                const one = (to.length === 1 && (find(child, to[0]) || {}).uq)
                    || (pk.length === to.length && pk.every((c) => to.includes(c.name)));
                const group = uid('g');
                to.forEach((toCol, k) => {
                    const key = `${parent.id}|${from[k]}|${child.id}|${toCol}`;
                    if (!from[k] || seen.has(key)) return;
                    seen.add(key);
                    const c = find(child, toCol);
                    if (c) c.fk = true;
                    relations.push({ id: uid('r'), fromTable: parent.id, fromCol: from[k], toTable: child.id, toCol, type: one ? '1:1' : '1:N', group, actions: ref.actions });
                });
            });
        });
        tables.forEach((t) => { delete t.pkCols; delete t.uqCols; delete t.uqSets; delete t.fks; });
        const q = tokens.find((x) => x.quote === '[' || x.quote === '`');
        const state = { tables, relations, quote: q ? q.quote : '"' };
        layout(state);
        return Object.assign(state, { ignored, missing });
    }

    // Bảng cha bên trái, bảng con bên phải; không chồng lên nhau
    function layout(state) {
        const level = new Map(state.tables.map((t) => [t.id, 0]));
        for (let pass = 1; pass < state.tables.length; pass++) {
            let changed = false;
            state.relations.forEach((r) => {
                if (r.fromTable === r.toTable) return;
                const want = level.get(r.fromTable) + 1;
                if (want > level.get(r.toTable) && want < state.tables.length) { level.set(r.toTable, want); changed = true; }
            });
            if (!changed) break;
        }
        const perColumn = Math.max(1400, Math.sqrt(state.tables.reduce((s, t) => s + height(t) + 40, 0) * 320));
        let x = 60, y = 60, last = null;
        // trong cùng một cột, xếp bảng gần các bảng cha của nó để đường nối ít cắt nhau
        const rank = new Map();
        const sorted = [];
        [...new Set(level.values())].sort((a, b) => a - b).forEach((l) => {
            const weight = (t) => {
                const ps = state.relations.filter((r) => r.toTable === t.id && rank.has(r.fromTable)).map((r) => rank.get(r.fromTable));
                return ps.length ? ps.reduce((s, v) => s + v, 0) / ps.length : Infinity;
            };
            state.tables.filter((t) => level.get(t.id) === l).map((t) => [t, weight(t)])
                .sort((a, b) => (a[1] === b[1] ? 0 : a[1] - b[1]))
                .forEach(([t], i) => { rank.set(t.id, i); sorted.push(t); });
        });
        sorted.forEach((t) => {
            const l = level.get(t.id);
            if (last !== null && (l !== last || y + height(t) > perColumn)) { x += 360; y = 60; }
            last = l;
            t.x = x;
            t.y = y;
            y += height(t) + 40;
        });
    }
    const height = (t) => 38 + t.columns.length * 30;

    const PLAIN = /^[\p{L}_][\p{L}\p{M}\p{N}_$]*$/u;
    const RESERVED = /^(user|order|group|table|select|from|where|key|index|check|default|primary|foreign|references|unique|constraint|column|desc|asc|like|join|to)$/i;

    function generate(state) {
        const open = state.quote || '"', close = open === '[' ? ']' : open;
        const q = (n) => (PLAIN.test(n) && !RESERVED.test(n) ? n : open + String(n).split(close).join(close + close) + close);
        const list = (a) => a.map(q).join(', ');
        const byId = new Map(state.tables.map((t) => [t.id, t]));
        const groups = new Map();
        state.relations.forEach((r) => {
            if (!byId.has(r.fromTable) || !byId.has(r.toTable)) return;
            const key = r.group || r.id;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(r);
        });
        const fks = [...groups.values()];
        const fkSql = (g) => `FOREIGN KEY (${list(g.map((r) => r.toCol))}) REFERENCES ${q(byId.get(g[0].fromTable).name)}(${list(g.map((r) => r.fromCol))})${g[0].actions ? ' ' + g[0].actions : ''}`;

        // bảng được tham chiếu phải tạo trước
        const order = [], done = new Set(), visiting = new Set();
        const visit = (t) => {
            if (done.has(t.id) || visiting.has(t.id)) return;
            visiting.add(t.id);
            fks.filter((g) => g[0].toTable === t.id).forEach((g) => visit(byId.get(g[0].fromTable)));
            done.add(t.id);
            order.push(t);
        };
        state.tables.forEach(visit);

        const created = new Set(), later = [];
        const out = order.map((t) => {
            created.add(t.id);
            const pks = t.columns.filter((c) => c.pk).map((c) => c.name);
            const defs = t.columns.map((c) => {
                const type = c.type || (/^(AS|GENERATED)\b/i.test(c.extra || '') ? '' : 'VARCHAR(255)');
                return '    ' + [q(c.name), type, c.extra, c.nn && 'NOT NULL', c.uq && !c.pk && 'UNIQUE'].filter(Boolean).join(' ');
            });
            if (pks.length) defs.push(`    PRIMARY KEY (${list(pks)})`);
            (t.extras || []).forEach((e) => defs.push('    ' + (e.unique ? `UNIQUE (${list(e.unique)})` : e)));
            fks.filter((g) => g[0].toTable === t.id).forEach((g) => {
                if (created.has(g[0].fromTable)) defs.push('    ' + fkSql(g));
                else later.push(`ALTER TABLE ${q(t.name)} ADD ${fkSql(g)};`);
            });
            return `CREATE TABLE ${q(t.name)} (\n${defs.join(',\n')}\n);\n`;
        });
        return out.concat(later).join('\n').trim() + '\n';
    }

    const api = { parse, generate, layout };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ErSqlDdl = api;
})(typeof window !== 'undefined' ? window : globalThis);
