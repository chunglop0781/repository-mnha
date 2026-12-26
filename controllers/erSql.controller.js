// controllers/erSql.controller.js — Quản lý & lưu trữ sơ đồ ER SQL (chỉ lưu sơ đồ SQL)
// Lưu trên GitHub qua codeStore ({user_id}/codes/er-sql/…) như các dạng code khác: ổ đĩa của Vercel chỉ đọc.
const store = require('../services/code/codeStore');

const LANG = 'er-sql';
const uidOf = (req) => String(req.user._id);
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const isDiagram = (name) => /\.(ersql\.json|sql)$/i.test(String(name || ''));

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((err) => {
    const status = err.status || 500;
    if (req.xhr || (req.headers.accept || '').includes('application/json') || req.method !== 'GET') {
        return res.status(status).json({ ok: false, error: err.message || 'Lỗi máy chủ' });
    }
    return next(err);
});

async function listDirContents(req) {
    const data = await store.list(uidOf(req), LANG, req.query.dir || '');
    const files = data.files.filter(isDiagram).map((name) => ({ name, kind: /\.sql$/i.test(name) ? 'sql' : 'er' }));
    return { dir: data.dir, folders: data.folders, files };
}

function diagramName(raw) {
    const name = String(raw || '').trim();
    if (!name) throw bad('Chưa có tên file');
    return isDiagram(name) ? name : `${name}.ersql.json`;
}

function existingName(raw) {
    if (!isDiagram(raw)) throw bad('Chỉ hỗ trợ file sơ đồ SQL (.ersql.json hoặc .sql)');
    return String(raw).trim();
}

exports.page = wrap(async (req, res) => {
    res.render('code/er-sql', { title: 'Vẽ sơ đồ ER SQL', user: req.user, ...(await listDirContents(req)) });
});

exports.list = wrap(async (req, res) => {
    res.json({ ok: true, ...(await listDirContents(req)) });
});

exports.load = wrap(async (req, res) => {
    const file = existingName(req.query.file);
    const content = await store.readFile(uidOf(req), LANG, req.query.dir || '', file);
    if (content === null) throw bad('Không tìm thấy file sơ đồ', 404);
    res.json({ ok: true, dir: req.query.dir || '', file, content });
});

exports.save = wrap(async (req, res) => {
    const dir = req.body.dir || '';
    const file = store.cleanFileName(LANG, diagramName(req.body.file));
    const content = typeof req.body.content === 'string'
        ? req.body.content
        : JSON.stringify(req.body.content || { tables: [], relations: [] }, null, 2);
    await store.writeFile(uidOf(req), LANG, dir, file, content);
    res.json({ ok: true, dir, file });
});

exports.remove = wrap(async (req, res) => {
    await store.removeFile(uidOf(req), LANG, req.body.dir || '', existingName(req.body.file));
    res.json({ ok: true });
});

exports.rename = wrap(async (req, res) => {
    const file = existingName(req.body.file);
    const r = await store.renameFile(uidOf(req), LANG, req.body.dir || '', file, diagramName(req.body.name));
    res.json({ ok: true, file: r.file });
});

exports.createFolder = wrap(async (req, res) => {
    const dir = await store.mkdir(uidOf(req), LANG, req.body.dir || '', req.body.name);
    res.json({ ok: true, dir });
});

exports.renameFolder = wrap(async (req, res) => {
    const r = await store.renameFolder(uidOf(req), LANG, req.body.dir || '', req.body.name);
    res.json({ ok: true, dir: r.dir });
});

exports.removeFolder = wrap(async (req, res) => {
    const dir = store.cleanDir(req.body.dir);
    await store.removeFolder(uidOf(req), LANG, dir.join('/'));
    res.json({ ok: true, parent: dir.slice(0, -1).join('/') });
});
