// controllers/erSql.controller.js — Quản lý & lưu trữ sơ đồ ER SQL (chỉ lưu sơ đồ SQL)
// Lưu trên GitHub qua codeStore ({user_id}/codes/er-sql/…) như các dạng code khác: ổ đĩa của Vercel chỉ đọc.
const store = require('../services/code/codeStore');

const remoteSource = require('../services/code/remoteSource');

const LANG = 'er-sql';
const ONLINE_MAX_BYTES = 4 * 1024 * 1024;       // Vercel chặn phản hồi > 4.5MB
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
    // link chia sẻ kiểu cũ /code/er-sql?url=… → trang chỉ xem
    if (req.query.url) return res.redirect('/code/er-sql/online?url=' + encodeURIComponent(String(req.query.url)));
    const data = await listDirContents(req);
    res.render('code/er-sql', { title: 'Vẽ sơ đồ ER SQL', user: req.user, ...data, shareUrl: store.githubFolderUrl(uidOf(req), LANG, data.dir) });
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

function parseDiagramUrl(url) {
    const parsed = remoteSource.parseSourceUrl(url);       // chỉ nhận https github.com / gitlab.com
    if (!isDiagram(parsed.last)) throw bad('Chỉ xem được file .sql hoặc .ersql.json');
    return parsed;
}

// Trang "Xem trên mạng": không có url → 2 ô nhập link; có url → sơ đồ chỉ xem
function onlinePage(req, res) {
    const url = String(req.query.url || '').trim();
    const form = (error, status = 200) => res.status(status).render('code/er-sql-online', { title: 'Xem sơ đồ ER SQL trên mạng', user: req.user, url, folderUrl: '', error, errorFor: 'file' });
    if (!url) return form(null);
    let parsed;
    try { parsed = parseDiagramUrl(url); } catch (e) { return form(e.message, e.status || 400); }
    const folder = remoteSource.treeWeb(parsed, parsed.pathSegs.slice(0, -1));
    res.render('code/er-sql', {
        title: `${parsed.last} — xem trên mạng`, user: req.user, dir: '', folders: [], files: [],
        online: { url, web: parsed.web, name: parsed.last, folderHref: '/code/er-sql/online/folder?url=' + encodeURIComponent(folder) }
    });
}

exports.online = wrap(async (req, res) => {
    if (!(req.headers.accept || '').includes('application/json')) return onlinePage(req, res);
    const parsed = parseDiagramUrl(req.query.url);
    const last = String(parsed.last);
    const content = await remoteSource.fetchText(parsed, { maxBytes: ONLINE_MAX_BYTES });
    const [, stem, ext] = /^(.*?)\.(ersql\.json|sql)$/i.exec(last);
    const clean = stem.replace(/[^A-Za-z0-9_\-]+/g, '_').slice(0, 60) || 'so-do';   // tên lưu được nếu bấm Lưu
    res.json({ ok: true, file: `${clean}.${ext.toLowerCase()}`, content });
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
