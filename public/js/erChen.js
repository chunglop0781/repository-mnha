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
            return mine.length > 1 && !referenced.has(t.id) && pks.length > 0 && pks.every((c) => cols.has(c.name));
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
            const a = node('attr', `a:${owner.key}:${c.name}`, c.name, { pk: c.pk, onRel: owner.kind === 'rel', owner });
            edges.push({ a: owner, b: a });
        });
        const fkCols = (t) => new Set(rels.filter((r) => r.toTable === t.id).map((r) => r.toCol));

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
            fks.filter((g) => g[0].toTable === t.id).forEach((g) => edges.push({ a: entity.get(g[0].fromTable), b: d, card: 'many' }));
        });
        let count = 0;
        fks.forEach((g) => {
            const r = g[0];
            if (junction.has(r.toTable)) return;
            const child = byId.get(r.toTable);
            const key = `r:${byId.get(r.fromTable).name}:${child.name}:${g.map((x) => x.toCol).join('+')}`;
            const d = node('rel', key, (state.relNames || {})[key] || `Thuộc ${++count}`, {});
            edges.push({ a: entity.get(r.fromTable), b: d, card: r.type === 'N:M' ? 'many' : 'one', side: -1 });
            edges.push({ a: entity.get(r.toTable), b: d, card: r.type === '1:1' ? 'one' : 'many', side: 1 });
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

    function toSvg(model) {
        const out = [];
        model.edges.forEach((e) => {
            out.push(`<line x1="${e.a.x}" y1="${e.a.y}" x2="${e.b.x}" y2="${e.b.y}" stroke="${e.card ? '#5b87bd' : '#1f2937'}" stroke-width="1.4"/>`);
        });
        model.edges.filter((e) => e.card).forEach((e) => out.push(mark(e)));
        model.nodes.forEach((n) => {
            const { x, y, w, h } = n;
            let shape, color = '#fff', style = '';
            if (n.kind === 'entity') {
                shape = `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" fill="#4a7ebb" stroke="#2f5a8f" stroke-width="2"/>`;
                style = 'font-weight="700"';
            } else if (n.kind === 'rel') {
                shape = `<path d="M${x - w / 2} ${y}L${x} ${y - h / 2}L${x + w / 2} ${y}L${x} ${y + h / 2}Z" fill="#4a7ebb" stroke="#2f5a8f" stroke-width="2"/>`;
                color = '#8b0000';
                style = 'font-weight="700" stroke="#fff" stroke-width="3" paint-order="stroke"';
            } else {
                const fill = n.onRel ? '#fff' : '#4a7ebb';
                shape = `<ellipse cx="${x}" cy="${y}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${n.onRel ? '#f0932b' : '#2f5a8f'}" stroke-width="2"/>`;
                if (n.onRel) color = '#1f2937';
                if (n.pk) style = 'text-decoration="underline" font-style="italic"';
            }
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
