// services/githubMigrateCode.js — chuyển file CODE (java, py, sql, asm/inc của emu8086…) đang nằm ở repo phụ (-1, -2…) về repo CHÍNH.
// Lý do: file chữ luôn ở repo chính (githubPool.isText). Các file .java/.py/.sql lưu TRƯỚC khi quy tắc này có đuôi java/py/sql
// đã bị ghi sang repo phụ; hàm này chép chúng về repo chính rồi mới xoá bản ở repo phụ (chép lỗi thì KHÔNG xoá).
//
//   const { migrate } = require('./githubMigrateCode');
//   await migrate(pool, { exts: ['java', 'py', 'sql', 'asm'], apply: false });   // apply=false → chỉ xem trước
//   await migrate(pool, { all: true, apply: true });                              // mọi đuôi thuộc "file chữ" (cả cpp, html, css, js…)
//
// Trả về { scanned, moved: [{path, from}], skipped: [{path, reason}], errors: [{path, error}], truncated, apply }.
'use strict';

const DEFAULT_EXTS = ['java', 'py', 'sql', 'asm', 'inc', 'r', 'rmd', 'net'];      // java/python/sql + emu8086 (asm, inc) + R + sơ đồ Cisco (net)
const BATCH_FILES = 25;
const BATCH_BYTES = 12 * 1024 * 1024;

async function migrate(pool, opts = {}) {
    const allText = Boolean(opts.all);
    const exts = new Set((opts.exts && opts.exts.length ? opts.exts : DEFAULT_EXTS).map((e) => String(e).replace(/^\./, '').toLowerCase()));
    const apply = Boolean(opts.apply);
    const log = typeof opts.log === 'function' ? opts.log : () => {};
    const extOf = (p) => { const m = /\.([A-Za-z0-9]+)$/.exec(p); return m ? m[1].toLowerCase() : ''; };

    const recs = await pool.allRecs();
    const main = pool.mainRec();
    const tree = await pool.mergedTree({ force: true });
    const out = { apply, scanned: 0, moved: [], skipped: [], errors: [], truncated: Boolean(tree.truncated) };

    // file có đuôi cần chuyển, đang ở repo phụ (owner = repo "thắng" khi đọc) hoặc còn bản sót ở repo phụ
    const todo = [];
    for (const [p] of tree.files) {
        if (!pool.isText(p) || (!allText && !exts.has(extOf(p)))) continue;
        out.scanned++;
        const owner = tree.owner.get(p);
        const dups = tree.dups.get(p) || [];
        const all = [owner, ...dups].filter(Boolean);
        const inMain = all.some((r) => r.repo === main.repo);
        const others = all.filter((r) => r.repo !== main.repo);
        if (!others.length) continue;                                 // đã ở repo chính, không có bản phụ
        todo.push({ path: p, inMain, others, source: others[0] });
    }
    log(`Quét ${out.scanned} file (${allText ? 'mọi file chữ' : [...exts].join(', ')}); cần chuyển ${todo.length}.`);
    if (!apply) {
        for (const t of todo) out.moved.push({ path: t.path, from: t.others.map((r) => r.repo).join(','), alreadyInMain: t.inMain });
        return out;
    }

    const mainClient = pool.clientFor(main);
    let batch = [], bytes = 0;
    const flush = async () => {
        if (!batch.length) return;
        const items = batch; batch = []; bytes = 0;
        const toWrite = items.filter((i) => !i.inMain);
        try {
            if (toWrite.length) await mainClient.commitFiles(toWrite.map((i) => ({ path: i.path, content: i.buf })), 'migrate: chuyển code về repo chính');
        } catch (e) {
            for (const i of items) out.errors.push({ path: i.path, error: 'ghi repo chính lỗi: ' + (e.message || e) });
            return;                                                   // không xoá gì ở repo phụ
        }
        // xoá bản ở repo phụ, mỗi repo 1 commit
        const byRepo = new Map();
        for (const i of items) for (const r of i.others) { if (!byRepo.has(r.repo)) byRepo.set(r.repo, { rec: r, list: [] }); byRepo.get(r.repo).list.push({ path: i.path, remove: true }); }
        const failed = new Set();
        for (const g of byRepo.values()) {
            try { await pool.clientFor(g.rec).commitFiles(g.list, 'migrate: bỏ bản code ở repo phụ'); }
            catch (e) { for (const c of g.list) { failed.add(c.path); out.errors.push({ path: c.path, error: 'xoá ở ' + g.rec.repo + ' lỗi (đã có bản ở repo chính): ' + (e.message || e) }); } }
        }
        for (const i of items) if (!failed.has(i.path)) { out.moved.push({ path: i.path, from: i.others.map((r) => r.repo).join(','), alreadyInMain: i.inMain }); log('✔ ' + i.path); }
    };

    for (const t of todo) {
        let buf = null;
        if (!t.inMain) {
            try { buf = await pool.clientFor(t.source).readBinaryFileLarge(t.path); } catch (e) { out.errors.push({ path: t.path, error: 'đọc lỗi: ' + (e.message || e) }); continue; }
            if (!buf) { out.skipped.push({ path: t.path, reason: 'không đọc được nội dung' }); continue; }
        }
        batch.push({ ...t, buf });
        bytes += buf ? buf.length : 0;
        if (batch.length >= BATCH_FILES || bytes >= BATCH_BYTES) await flush();
    }
    await flush();
    pool.invalidateTree();
    return out;
}

module.exports = { migrate, DEFAULT_EXTS };
