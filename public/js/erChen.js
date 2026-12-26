// public/js/erChen.js — dạng nhìn ER kiểu Chen (thực thể, thuộc tính elip, quan hệ hình thoi), dựng từ cùng dữ liệu bảng.
(function (root) {
    'use strict';
    const textW = (s) => String(s).length * 7.6;

    // Bảng trung gian (khoá chính toàn là khoá ngoại tới ≥2 bảng, không bảng nào tham chiếu nó) vẽ thành hình thoi
    function build(state) {
        const byId = new Map(state.tables.map((t) => [t.id, t]));
        const rels = state.relations.filter((r) => byId.has(r.fromTable) && byId.has(r.toTable));
        const groups = new Map();
        rels.forEach((r) => {
            const k = r.group || r.id;
            if (!groups.has(k)) groups.set(k, []);
            groups.get(k).push(r);
        });
        const fks = [...groups.values()];
        const referenced = new Set(rels.map((r) => r.fromTable));
        const junction = new Set(state.tables.filter((t) => {
            const mine = fks.filter((g) => g[0].toTable === t.id && g[0].fromTable !== t.id);
            const cols = new Set(mine.flatMap((g) => g.map((r) => r.toCol)));
            const pks = t.columns.filter((c) => c.pk);
            return !t.weak && mine.length > 1 && !referenced.has(t.id) && pks.length > 0 && pks.every((c) => cols.has(c.name));
        }).map((t) => t.id));

        const nodes = [], edges = [];
        const node = (kind, key, label, extra) => {
            const n = Object.assign({ kind, key, label }, extra);
            if (kind === 'entity') { n.w = Math.max(110, textW(label) + 36); n.h = 42; }
            else if (kind === 'rel') { n.w = Math.max(96, textW(label) * 1.5 + 30); n.h = 54; }
            else { n.w = Math.max(78, textW(label) + 28); n.h = 36; }
            nodes.push(n);
            return n;
        };
        const attributes = (t, owner, skip) => t.columns.filter((c) => !skip.has(c.name)).forEach((c) => {
            const a = node('attr', `a:${owner.key}:${c.name}`, c.name, { pk: c.pk, mv: !!c.mv, partial: !!(c.pk && owner.kind === 'entity' && t.weak), onRel: owner.kind === 'rel', owner });
            if (a.mv) { a.w += 10; a.h += 4; }
            edges.push({ a: owner, b: a });
        });
        const fkCols = (t) => new Set(rels.filter((r) => r.toTable === t.id && r.type !== 'N:M').map((r) => r.toCol));   // N:M không giấu cột (tránh mất khoá chính)

        const entity = new Map();
        state.tables.forEach((t) => {
            if (junction.has(t.id)) return;
            const n = node('entity', `e:${t.name}`, t.name, { table: t });
            entity.set(t.id, n);
            attributes(t, n, fkCols(t));
        });
        state.tables.forEach((t) => {
            if (!junction.has(t.id)) return;
            const d = node('rel', `j:${t.name}`, (state.relNames || {})[`j:${t.name}`] || t.name, { table: t });
            attributes(t, d, fkCols(t));
            fks.filter((g) => g[0].toTable === t.id).forEach((g, i) => edges.push({ a: entity.get(g[0].fromTable), b: d, card: 'many', letter: 'MNPQ'[i] || 'N' }));
        });
        let count = 0;
        fks.forEach((g) => {
            const r = g[0];
            if (junction.has(r.toTable)) return;
            const child = byId.get(r.toTable);
            const key = `r:${byId.get(r.fromTable).name}:${child.name}:${g.map((x) => x.toCol).join('+')}`;
            // quan hệ xác định (hình thoi viền đôi): nối thực thể yếu với thực thể chủ. Có khoá ngoại nằm trong khoá chính thì chỉ tính quan hệ đó.
            const inPk = (x) => child.columns.some((c) => c.pk && c.name === x.toCol);
            const owners = fks.filter((o) => o[0].toTable === child.id && o[0].fromTable !== child.id);
            const identifying = !!child.weak && r.fromTable !== child.id && (g.some(inPk) || !owners.some((o) => o.some(inPk)));
            const d = node('rel', key, (state.relNames || {})[key] || `Thuộc ${++count}`, { identifying });
            edges.push({ a: entity.get(r.fromTable), b: d, card: r.type === 'N:M' ? 'many' : 'one', letter: r.type === 'N:M' ? 'M' : '1', side: -1 });
            edges.push({ a: entity.get(r.toTable), b: d, card: r.type === '1:1' ? 'one' : 'many', letter: r.type === '1:1' ? '1' : 'N', side: 1, total: identifying });
        });
        layout(nodes, edges, state.chen || {});
        return { nodes, edges };
    }

    // Mô phỏng lực (không ngẫu nhiên) rồi đẩy các hình cho hết chồng nhau
    function layout(nodes, edges, saved) {
        const main = nodes.filter((n) => n.kind !== 'attr');
        nodes.filter((n) => n.kind === 'entity').forEach((n) => { n.x = n.table.x * 1.7; n.y = n.table.y * 1.6; });
        main.filter((n) => n.kind === 'rel').forEach((n, i) => {
            const ends = edges.filter((e) => e.b === n).map((e) => e.a);
            n.x = ends.reduce((s, e) => s + e.x, 0) / ends.length + (i % 3) * 7;
            n.y = ends.reduce((s, e) => s + e.y, 0) / ends.length + (ends[0] === ends[1] ? 130 : (i % 2) * 9);
        });
        nodes.filter((n) => n.kind === 'attr').forEach((n) => {
            const sib = nodes.filter((m) => m.owner === n.owner);
            const angle = (sib.indexOf(n) / sib.length) * Math.PI * 2 - Math.PI * 0.75;
            n.x = n.owner.x + Math.cos(angle) * 135;
            n.y = n.owner.y + Math.sin(angle) * 95;
        });

        const push = (p, q, gap, k) => {
            const ox = (p.w + q.w) / 2 + gap - Math.abs(p.x - q.x);
            const oy = (p.h + q.h) / 2 + gap - Math.abs(p.y - q.y);
            if (ox <= 0 || oy <= 0) return false;
            if (ox < oy) { const s = p.x <= q.x ? ox * k : -ox * k; p.x -= s; q.x += s; }
            else { const s = p.y <= q.y ? oy * k : -oy * k; p.y -= s; q.y += s; }
            return true;
        };
        const separate = (gap, k) => {
            let hit = false;
            for (let i = 0; i < nodes.length; i++) {
                for (let j = i + 1; j < nodes.length; j++) hit = push(nodes[i], nodes[j], gap, k) || hit;
            }
            return hit;
        };
        for (let step = 0; step < 220; step++) {
            edges.forEach(({ a, b }) => {
                const attr = b.kind === 'attr';
                const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
                const f = ((d - (attr ? 125 : 200)) / d) * (attr ? 0.08 : 0.03);
                const share = attr ? 0.85 : 0.5;
                b.x -= dx * f * share; b.y -= dy * f * share;
                a.x += dx * f * (1 - share); a.y += dy * f * (1 - share);
            });
            for (let i = 0; i < main.length; i++) {
                for (let j = i + 1; j < main.length; j++) push(main[i], main[j], 110, 0.12);
            }
            separate(14, 0.3);
        }
        for (let i = 0; i < 300 && separate(8, 0.52); i++);

        const minX = Math.min(...nodes.map((n) => n.x - n.w / 2)), minY = Math.min(...nodes.map((n) => n.y - n.h / 2));
        nodes.forEach((n) => {
            n.x += 50 - minX;
            n.y += 50 - minY;
            if (saved[n.key]) [n.x, n.y] = saved[n.key];
        });
    }

    const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    // Điểm trên viền thực thể theo hướng tới (tx,ty)
    function border(n, tx, ty) {
        const dx = tx - n.x, dy = ty - n.y;
        const k = Math.min(n.w / 2 / (Math.abs(dx) || 1e-9), n.h / 2 / (Math.abs(dy) || 1e-9));
        return [n.x + dx * k, n.y + dy * k];
    }
    function mark(e) {
        const [x, y] = border(e.a, e.b.x, e.b.y);
        const angle = (Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x) * 180) / Math.PI;
        const d = e.card === 'many' ? 'M14 -8V8 M14 0L0 -8 M14 0L0 8' : 'M8 -8V8 M14 -8V8';
        return `<path d="${d}" transform="translate(${x} ${y}) rotate(${angle})" fill="none" stroke="#3f6ea6" stroke-width="1.8"/>`;
    }

    // notation: 'color' (màu, chân chim) | 'classic' (đen trắng, ghi 1 – N – M như sách giáo khoa)
    function toSvg(model, notation) {
        const bw = notation === 'classic';
        const ink = '#111827', fillMain = bw ? '#fff' : '#4a7ebb', strokeMain = bw ? ink : '#2f5a8f', inner = bw ? ink : '#fff';
        const out = [];
        const line = (x1, y1, x2, y2, stroke) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="1.4"/>`;
        model.edges.forEach((e) => {
            const stroke = bw ? ink : e.card ? '#5b87bd' : '#1f2937';
            const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.hypot(dx, dy) || 1;
            // tham gia toàn phần (thực thể yếu ↔ quan hệ xác định): đường đôi
            const offs = e.total ? [-3, 3] : [0];
            offs.forEach((o) => out.push(line(e.a.x - (dy / d) * o, e.a.y + (dx / d) * o, e.b.x - (dy / d) * o, e.b.y + (dx / d) * o, stroke)));
        });
        model.edges.filter((e) => e.card).forEach((e) => {
            if (!bw) return out.push(mark(e));
            const [x, y] = border(e.a, e.b.x, e.b.y);
            const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.hypot(dx, dy) || 1;
            out.push(`<text class="er-card" x="${x + (dx / d) * 14 + (dy / d) * 11}" y="${y + (dy / d) * 14 - (dx / d) * 11}" dy="0.35em" text-anchor="middle" font-size="14" fill="${ink}">${e.letter}</text>`);
        });
        model.nodes.forEach((n) => {
            const { x, y, w, h } = n;
            let shape, color = bw ? ink : '#fff', style = '';
            if (n.kind === 'entity') {
                shape = `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" fill="${fillMain}" stroke="${strokeMain}" stroke-width="${bw ? 1.4 : 2}"/>`;
                if (!bw) style = 'font-weight="700"';
                if (n.table.weak) shape += `<rect x="${x - w / 2 + 4}" y="${y - h / 2 + 4}" width="${w - 8}" height="${h - 8}" fill="none" stroke="${inner}" stroke-width="1.6"/>`;
            } else if (n.kind === 'rel') {
                shape = `<path d="M${x - w / 2} ${y}L${x} ${y - h / 2}L${x + w / 2} ${y}L${x} ${y + h / 2}Z" fill="${fillMain}" stroke="${strokeMain}" stroke-width="${bw ? 1.4 : 2}"/>`;
                if (!bw) color = '#8b0000';
                if (n.identifying) shape += `<path d="M${x - w / 2 + 10} ${y}L${x} ${y - h / 2 + 6}L${x + w / 2 - 10} ${y}L${x} ${y + h / 2 - 6}Z" fill="none" stroke="${inner}" stroke-width="1.6"/>`;
                if (!bw) style = 'font-weight="700" stroke="#fff" stroke-width="3" paint-order="stroke"';
            } else {
                const fill = n.onRel ? '#fff' : fillMain;
                const edge = bw ? ink : n.onRel ? '#f0932b' : '#2f5a8f';
                shape = `<ellipse cx="${x}" cy="${y}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${edge}" stroke-width="${bw ? 1.4 : 2}"/>`;
                if (n.onRel) color = '#1f2937';
                // thuộc tính đa trị: elip viền đôi
                if (n.mv) shape += `<ellipse cx="${x}" cy="${y}" rx="${w / 2 - 4}" ry="${h / 2 - 4}" fill="none" stroke="${bw ? ink : n.onRel ? '#f0932b' : '#fff'}" stroke-width="1.5"/>`;
                // khoá bộ phận của thực thể yếu: gạch chân nét đứt
                if (n.pk && !n.partial) style = bw ? 'text-decoration="underline"' : 'text-decoration="underline" font-style="italic"';
            }
            if (n.partial) shape += `<line x1="${x - textW(n.label) / 2}" y1="${y + 10}" x2="${x + textW(n.label) / 2}" y2="${y + 10}" stroke="${color}" stroke-width="1.2" stroke-dasharray="4 3"/>`;
            out.push(`<g class="er-chen-node" data-key="${esc(n.key)}">${shape}<text x="${x}" y="${y}" dy="0.35em" text-anchor="middle" font-size="13" fill="${color}" ${style}>${esc(n.label)}</text></g>`);
        });
        return out.join('');
    }

    function size(model) {
        return {
            width: Math.max(...model.nodes.map((n) => n.x + n.w / 2), 0) + 50,
            height: Math.max(...model.nodes.map((n) => n.y + n.h / 2), 0) + 50
        };
    }

    const api = { build, toSvg, size };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ErChen = api;
})(typeof window !== 'undefined' ? window : globalThis);
