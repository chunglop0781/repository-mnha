// controllers/code.controller.js — ỨNG DỤNG "LẬP TRÌNH" (emu8086 + C++)
//   GET  /code                       menu chọn ngôn ngữ
//   GET  /code/:lang                 thư mục & file của tôi  (user_id/codes/:lang/...)
//   GET  /code/:lang/edit?dir=&file= trình soạn code + chạy + kết quả (mở tab mới)
//   POST /code/:lang/folder|file|save|delete
//   POST /code/:lang/run             → {sid}
//   GET  /code/session/:sid          trạng thái/đầu ra (polling)
//   POST /code/session/:sid/input|stop
//   GET  /code/:lang/results[/:ts]   lịch sử kết quả (user_id/result/:lang/timestamp.json)
//   GET  /code/:lang/history         trang xem lịch sử chạy code (chỉ xem code + màn hình)
//   GET  /code/:lang/online[?url=]   "xem code trên mạng": dán link GitHub/GitLab → xem code (không sửa) + chạy xem màn hình
// Không cần duyệt tài khoản: chỉ cần đăng nhập.
'use strict';
const store = require('../services/code/codeStore');
const sqlSamples = require('../services/code/sqlSamples');
const sessions = require('../services/code/sessionManager');
const remote = require('../services/code/remoteRunner');
const remoteSource = require('../services/code/remoteSource');
const includeResolver = require('../services/code/includeResolver');
const { LANGS, CPP_RUN_MODE, EMPTY_TXT_PLACEHOLDER } = require('../config/codeConfig');
const isolation = require('../utils/isolation');

const uidOf = (req) => String(req.user._id);
const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
        const status = e.status || ((e.name !== 'HttpError' && e.code === 'SHA_CONFLICT') ? 409 : 500);
        if (status === 500) console.error('[code]', e);
        if (req.method === 'GET' && !(req.headers.accept || '').includes('json')) {
            return res.status(status).render('error', { title: 'Lỗi', message: e.message, statusCode: status, stack: null, user: req.user });
        }
        res.status(status).json({ error: e.message, wake: e.wake || undefined });
    }
};
const langOf = (req) => { const l = LANGS[req.params.lang]; if (!l || l.disabled) throw Object.assign(new Error('Không có dạng code này'), { status: 404 }); return l; };

exports.ciscoUpload = wrap(async (req, res) => {
    const file = await store.ciscoBinary(uidOf(req), req.query.dir || '', req.query.file, req.body);
    res.json({ ok: true, file });
});
exports.ciscoDownload = wrap(async (req, res) => {
    const file = store.cleanFileName('cisco', req.query.file);
    const data = await store.ciscoBinary(uidOf(req), req.query.dir || '', file);
    if (!data) throw Object.assign(new Error('Không tìm thấy file'), { status: 404 });
    res.attachment(file).type('application/octet-stream').send(data);
});

exports.hub = wrap(async (req, res) => {
    res.render('code/hub', {
        title: 'Lập trình', user: req.user, langs: Object.values(LANGS).filter((l) => !l.disabled),
        tools: [
            { href: '/code/files', name: 'Lưu trữ file', icon: 'folder-archive', description: 'Lưu tài liệu Word, Excel, PowerPoint, PDF và ảnh (mã hoá; file nặng tự chia nhỏ qua các repo).' },
            { href: '/code/er-sql', name: 'Vẽ sơ đồ ER SQL', icon: 'network', description: 'Thiết kế, chỉnh sửa và quản lý các sơ đồ ER SQL theo thư mục. Chỉ lưu file sơ đồ SQL (.ersql.json, .sql).' }
        ]
    });
});

exports.files = wrap(async (req, res) => {
    const lang = langOf(req);
    const data = await store.list(uidOf(req), lang.key, req.query.dir || '');
    res.render('code/files', { title: lang.name, user: req.user, lang, ...data, shareUrl: store.githubFolderUrl(uidOf(req), lang.key, data.dir) });
});

exports.renameFile = wrap(async (req, res) => {      // đổi tên file (cùng thư mục), mọi dạng code kể cả html
    const lang = langOf(req);
    const r = await store.renameFile(uidOf(req), lang.key, req.body.dir || '', req.body.file, req.body.name);
    res.json({ ok: true, ...r });
});

exports.renameFolder = wrap(async (req, res) => {      // đổi tên thư mục (đoạn cuối của dir); dùng chung cho mọi dạng code kể cả html
    const lang = langOf(req);
    const r = await store.renameFolder(uidOf(req), lang.key, req.body.dir || '', req.body.name);
    res.json({ ok: true, ...r });
});

exports.createFolder = wrap(async (req, res) => {
    const lang = langOf(req);
    const dir = await store.mkdir(uidOf(req), lang.key, req.body.dir || '', req.body.name);
    res.json({ ok: true, dir });
});

exports.createFile = wrap(async (req, res) => {
    const lang = langOf(req);
    const name = store.cleanFileName(lang.key, req.body.name);
    if (lang.key === 'cisco' && /\.(pkt|pka)$/i.test(name)) throw Object.assign(new Error('Hãy tải file Packet Tracer lên.'), { status: 400 });
    const content = name.endsWith('.txt') ? '' : lang.template;
    await store.writeFile(uidOf(req), lang.key, req.body.dir || '', name, content);
    res.json({ ok: true, file: name });
});

// R: file .r/.csv/.txt cùng thư mục → nạp sẵn vào thư mục làm việc để read.csv(), source() đọc được (tổng tối đa 2MB)
async function rSiblings(req, lang, dir, file, online) {
    if (online) return [];
    const out = [];
    try {
        const { files } = await store.list(uidOf(req), lang.key, dir);
        let size = 0;
        for (const name of files.filter((f) => f !== file && /\.(r|csv|txt)$/i.test(f)).slice(0, 30)) {
            const content = await store.readFile(uidOf(req), lang.key, dir, name);
            if (content === null || (size += content.length) > 2 * 1024 * 1024) continue;
            out.push({ name, content });
        }
    } catch (e) { console.error('[r] nạp file cùng thư mục:', e.message); }
    return out;
}

// Chạy Java: mọi file .java dưới Source Root (thư mục đang chạy được nạp trước). Tối đa 200 file / 2MB.
async function javaSources(req, lang, base, cur) {
    const uid = uidOf(req), tree = await store.tree(uid, lang.key, base);
    const rank = (f) => (f.dir === cur ? 0 : f.dir.startsWith(cur ? cur + '/' : '') ? 1 : 2);
    const all = tree.files.filter((f) => /\.java$/i.test(f.name)).sort((a, b) => rank(a) - rank(b));
    const list = all.slice(0, 200), files = [];
    let size = 0, truncated = tree.truncated || all.length > list.length;
    for (let i = 0; i < list.length; i += 16) {
        const part = list.slice(i, i + 16);
        const contents = await Promise.all(part.map((f) => store.readFile(uid, lang.key, [base, f.dir].filter(Boolean).join('/'), f.name)));
        contents.forEach((content, k) => {
            if (content === null) return;
            if ((size += content.length) > 2 * 1024 * 1024) { truncated = true; return; }
            files.push({ path: [part[k].dir, part[k].name].filter(Boolean).join('/'), content });
        });
    }
    return { files, truncated };
}

// Gợi ý code: mã nguồn của các file cùng thư mục (lớp/hàm/bảng khai báo ở file khác). Tổng tối đa 600KB.
const HINT_EXTS = { java: /\.java$/i, cpp: /\.(h|hpp|hh|hxx)$/i, python: /\.py$/i, sql: /\.sql$/i };
async function hintSiblings(req, lang, dir, file) {
    const re = HINT_EXTS[lang.key], out = [];
    if (!re) return out;
    try {
        const { files } = await store.list(uidOf(req), lang.key, dir);
        const names = files.filter((f) => f !== file && re.test(f)).slice(0, 20);
        const contents = await Promise.all(names.map((n) => store.readFile(uidOf(req), lang.key, dir, n).catch(() => null)));
        let size = 0;
        contents.forEach((content, i) => { if (content !== null && (size += content.length) <= 600 * 1024) out.push({ name: names[i], content }); });
    } catch (e) { console.error('[hint] nạp file cùng thư mục:', e.message); }
    return out;
}

// Dựng trang trình soạn (dùng chung cho file của tôi và code xem trên mạng)
function renderEditor(req, res, { lang, dir, file, content, results, online, githubUrl, shareLabel, folderUrl, dbDir, contentUrl, javaOnline }) {
    const runnable = (lang.runExts || [lang.runExt]).some((e) => file.toLowerCase().endsWith('.' + e));
    const cppMode = lang.key === 'cpp' ? CPP_RUN_MODE : null;
    let coep = null, sdkUrl = null;
    if (lang.key === 'r' && runnable) {      // R có giao diện riêng kiểu RStudio
        // cô lập origin: cho phép nút Dừng ngắt R và browser()/debug() tạm dừng (Safari dùng require-corp); ?coep=off để tắt
        const coep = req.query.coep === 'off' ? null : isolation.apply(req, res);
        return rSiblings(req, lang, dir, file, online).then((siblings) => res.render('code/rstudio', { title: file, user: req.user, dir, file, online: online || null,
            payloadJson: JSON.stringify({ dir, file, content, online: online || null, siblings, coep }).replace(/</g, '\\u003c') }));
    }
    // OpenJDK 27 (nút "Trình dịch" đặt cookie) cần SharedArrayBuffer
    if (lang.key === 'java' && runnable && !online && /(^|;\s*)mnha_jdk=1/.test((req.headers && req.headers.cookie) || '')) coep = isolation.apply(req, res);
    if (lang.key === 'python' && runnable && !online && /(^|;\s*)mnha_pyodide=1/.test((req.headers && req.headers.cookie) || '')) coep = isolation.apply(req, res);
    // Chế độ JS thuần (public/js/cppJs.js) không cần SharedArrayBuffer hay COOP/COEP → chạy ổn định trên Chrome, Safari, Firefox
    const payload = { lang: lang.key, dir, file, runnable, content, mode: lang.editorMode, results, cppMode, online: online || null, coep, sdkUrl, dbDir, contentUrl, javaOnline };
    res.render('code/editor', { cppMode, coep, sdkUrl, title: file, user: req.user, lang, dir, file, runnable, online: online || null, githubUrl, shareLabel, folderUrl: folderUrl || null, payloadJson: JSON.stringify(payload).replace(/</g, '\\u003c') });
}

exports.edit = wrap(async (req, res) => {
    const lang = langOf(req);
    const dir = store.cleanDir(req.query.dir || '').join('/');
    const file = store.cleanFileName(lang.key, req.query.file);
    if (lang.key === 'cisco' && /\.(pkt|pka)$/i.test(file)) {      // .pkt/.pka mở và lưu thẳng trên chính file đó
        const url = '/code/cisco/binary?dir=' + encodeURIComponent(dir) + '&file=' + encodeURIComponent(file);
        const content = JSON.stringify({ v: 1, devices: [], links: [], annots: { activity: { url, direct: true } } });
        return res.render('code/cisco', { title: file, user: req.user, lang, dir, file, githubUrl: store.githubUrl(uidOf(req), lang.key, dir, file),
            payloadJson: JSON.stringify({ dir, file, content, direct: true }).replace(/</g, '\\u003c') });
    }
    let content = await store.readFile(uidOf(req), lang.key, dir, file);
    if (content === null) throw Object.assign(new Error('Không tìm thấy file'), { status: 404 });
    if (lang.key === 'cisco' && /\.net$/i.test(file)) {      // sơ đồ mạng → trang mô phỏng
        return res.render('code/cisco', { title: file, user: req.user, lang, dir, file, githubUrl: store.githubUrl(uidOf(req), lang.key, dir, file),
            payloadJson: JSON.stringify({ dir, file, content }).replace(/</g, '\\u003c') });
    }
    content = store.displayText(file, content);      // .txt đang trắng → hiện tạm dòng gợi ý (không ghi lên GitHub cho tới khi bấm Lưu)
    const results = await store.listResults(uidOf(req), lang.key, 20).catch(() => []);
    renderEditor(req, res, { lang, dir, file, content, results, githubUrl: store.githubUrl(uidOf(req), lang.key, dir, file) });
});

// Database SQL của code người khác: codes/sql-db/<id người gửi>/<thư mục chạy>/<tên file>/
// Link dạng .../<user_id>/codes/sql/temp/temp1.sql → 'user_id/temp'. Link ngoài app: lấy tên chủ repo làm người gửi.
function onlineDbDir(uid, parsed) {
    const segs = parsed.pathSegs.slice(0, -1);
    const i = segs.findIndex((s, k) => /^[0-9a-f]{24}$/.test(s) && segs[k + 1] === 'codes' && segs[k + 2] === 'sql');
    const sender = i >= 0 ? segs[i] : parsed.base[0];
    const clean = (s) => { try { return store.cleanDir(s).join('/'); } catch (_) { return 'thu-muc'; } };
    const dirs = (i >= 0 ? segs.slice(i + 3) : segs).map(clean);
    return (sender === uid ? dirs : [clean(sender), ...dirs]).join('/');      // link file của chính mình → dùng database cũ
}
// ---- xem code trên mạng (GitHub / GitLab)
function onlineFileName(lang, parsed) {       // tên file hiển thị/lưu lịch sử: lấy từ link, đã làm sạch cho hợp lệ
    const last = String(parsed.last || '');
    const dot = last.lastIndexOf('.');
    const ext = dot > 0 ? last.slice(dot + 1).toLowerCase() : '';
    if (!lang.exts.includes(ext)) throw Object.assign(new Error(`Chỉ xem được file ${lang.exts.map((e) => '.' + e).join(', ')} (link của bạn là file "${last.slice(0, 60)}").`), { status: 400 });
    const base = last.slice(0, dot).replace(/[^A-Za-z0-9_\-.,]/g, '_').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 60).replace(/\.+$/, '') || 'code';
    return store.cleanFileName(lang.key, base + '.' + ext);
}
async function loadOnline(lang, url) {
    const parsed = remoteSource.parseSourceUrl(url);
    const file = onlineFileName(lang, parsed);
    const content = await remoteSource.fetchText(parsed, lang.key === 'sql' ? { maxBytes: remoteSource.MAX_SQL_BYTES } : undefined);
    return { parsed, file, content };
}
// Gom các file C++ cần khi chạy, đọc từ CÙNG THƯ MỤC với file đang chạy:
//   • file dữ liệu .txt (và .cpp dùng làm dữ liệu) — code của tôi: mọi .txt trong thư mục; code trên mạng: các tên code nhắc tới
//   • header/.cpp được #include "..." (đệ quy) + x.cpp đi kèm x.hpp
// online = kết quả remoteSource.parseSourceUrl (code xem trên mạng) hoặc null (code của tôi)
async function cppRunFiles({ uid, lang, dir, file, code, online }) {
    const data = includeResolver.scanDataNames(code, includeResolver.includedNames(code));
    let files = []; let readFile;
    if (online) {
        readFile = async (segs) => {
            try { return await remoteSource.fetchText(remoteSource.siblingOf(online, segs)); }
            catch (e) { if (e.status === 404) return null; throw e; }
        };
        for (const n of [...data.txt, ...data.cpp].slice(0, 10)) {
            const c = await readFile([n]).catch(() => null);
            if (c != null) files.push({ name: n, content: c });
        }
    } else {
        files = await store.siblingTextFiles(uid, lang.key, dir, { cppNames: data.cpp, exclude: file });
        readFile = (segs) => store.readFile(uid, lang.key, [...store.cleanDir(dir), ...segs.slice(0, -1)].join('/'), segs[segs.length - 1]);
    }
    const { files: src, missing } = await includeResolver.collect({ code, readFile });
    return { files: [...files, ...src], missing };
}
const originOf = (u) => { try { return u ? remoteSource.parseSourceUrl(u).web : undefined; } catch (_) { return undefined; } };

// Java xem trên mạng: lấy các .java cùng thư mục (không cần import) + thư mục của các package được import / gọi tên đầy đủ.
// → { dir: package của file đang xem, files: [{ path tính từ Source Root, content }], note }
async function javaOnlineFiles(parsed, content) {
    const strip = (t) => String(t).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, ' ');
    const main = strip(content), pkg = /^[ \t]*package\s+([\w$.\s]+?)\s*;/m.exec(main);
    const pkgSegs = pkg ? pkg[1].replace(/\s+/g, '').split('.') : [];
    const dirSegs = parsed.pathSegs.slice(0, -1), cut = dirSegs.length - pkgSegs.length;
    // Source Root = thư mục của file bỏ phần đuôi trùng package; không khớp thì coi thư mục đang xem là gốc.
    const matched = cut >= 0 && pkgSegs.every((s, i) => dirSegs[cut + i] === s);
    const rootSegs = matched ? dirSegs.slice(0, cut) : dirSegs;
    const dir = pkgSegs.join('/'), files = [], seen = new Set([dir]);
    const queue = [{ rel: pkgSegs, segs: dirSegs }];
    const follow = (code) => {
        for (const m of code.matchAll(/(?<![\w$.])((?:[a-z_$][\w$]*\.)+)(?=[A-Z*])/g)) {
            const rel = m[1].split('.').filter(Boolean);
            if (/^(java|javax|jdk|this|super|System)$/.test(rel[0]) || seen.has(rel.join('/')) || seen.size >= 32) continue;
            seen.add(rel.join('/'));
            queue.push({ rel, segs: [...rootSegs, ...rel] });
        }
    };
    follow(main);
    let size = 0, note = '';
    for (let q = 0; q < queue.length; q++) {
        const { rel, segs } = queue[q];
        let names;
        try {
            const items = await remoteSource.listFolder({ host: parsed.host, base: parsed.base, ref: parsed.ref, dirSegs: segs });
            names = items.filter((x) => x.type === 'file' && /\.java$/i.test(x.name) && !(q === 0 && x.name === parsed.last)).map((x) => x.name);
        } catch (e) {
            if (e.status !== 404) note = 'Không lấy được đủ các file .java khác: ' + e.message;
            continue;
        }
        const room = 200 - files.length;
        if (names.length > room) { names = names.slice(0, room); note = 'Chỉ nạp được một phần file .java (quá nhiều/quá lớn).'; }
        for (let i = 0; i < names.length; i += 16) {
            const part = names.slice(i, i + 16);
            const texts = await Promise.all(part.map((n) => remoteSource.fetchText(remoteSource.fromParts(parsed, [...segs, n]))
                .catch((e) => { note = 'Không tải được ' + n + ': ' + e.message; return null; })));
            texts.forEach((text, k) => {
                if (text === null) return;
                if (size + text.length > 2 * 1024 * 1024) { note = 'Chỉ nạp được một phần file .java (quá nhiều/quá lớn).'; return; }
                size += text.length;
                files.push({ path: [...rel, part[k]].join('/'), content: text });
                follow(strip(text));
            });
        }
    }
    return { dir, files, note };
}
exports.javaOnlineFiles = javaOnlineFiles;

exports.online = wrap(async (req, res) => {
    const lang = langOf(req);
    const url = String(req.query.url || '').trim();
    const form = (error, status = 200) => res.status(status).render('code/online', { title: 'Xem code trên mạng', user: req.user, lang, url, folderUrl: '', error, errorFor: error ? 'file' : null });
    if (!url) return form(null);
    let o;
    try { o = await loadOnline(lang, url); }
    catch (e) { if (e.status && e.status < 500) return form(e.message, e.status === 404 ? 404 : 400); throw e; }
    // file lớn không nhúng vào trang (Vercel giới hạn 4.5MB): trình duyệt tự tải
    const big = lang.key === 'sql' && Buffer.byteLength(o.content) > 1024 * 1024;
    const javaOnline = lang.key === 'java' && /\.java$/i.test(o.parsed.last)
        ? await javaOnlineFiles(o.parsed, o.content).catch((e) => { console.error('[java online]', e.message); return undefined; }) : undefined;
    renderEditor(req, res, {
        javaOnline,
        dbDir: lang.key === 'sql' ? onlineDbDir(uidOf(req), o.parsed) : undefined,
        contentUrl: big ? (o.parsed.host === 'github' ? o.parsed.raw : '/code/sql/online/raw?url=' + encodeURIComponent(url)) : undefined,
        lang, dir: '', file: o.file, content: big ? '' : o.content, results: [], online: o.parsed.web, githubUrl: o.parsed.web, shareLabel: o.parsed.host === 'gitlab' ? 'Nguồn (GitLab):' : 'Nguồn (GitHub):',
        folderUrl: `/code/${lang.key}/online/folder?url=` + encodeURIComponent(remoteSource.treeWeb(o.parsed, o.parsed.pathSegs.slice(0, -1)))      // nút "Đọc thư mục" cạnh file đang xem
    });
});

// ---- đọc thư mục trên mạng (GitHub / GitLab): chỉ liệt kê file LIÊN QUAN tới dạng code này (vd cpp: .cpp .txt .h .hpp...; emu8086: .asm)
// Thư mục con vẫn hiện để đi sâu vào; file không liên quan (ảnh, .md, .exe...) bị ẩn và chỉ đếm số lượng.
// GitLab không cho trình duyệt tải thẳng (CORS) → máy chủ trả theo từng khúc
exports.onlineSqlRaw = wrap(async (req, res) => {
    const o = await loadOnline(LANGS.sql, String(req.query.url || '').trim());
    res.set('Cache-Control', 'no-store').type('text/plain; charset=utf-8');
    const buf = Buffer.from(o.content, 'utf8');
    for (let i = 0; i < buf.length; i += 256 * 1024) res.write(buf.subarray(i, i + 256 * 1024));
    res.end();
});

// Sơ đồ ER SQL dùng chung "đọc thư mục / tải về" (không phải ngôn ngữ trong LANGS; đuôi kép .ersql.json nên cần accepts riêng)
const ER_ONLINE = { key: 'er-sql', name: 'Sơ đồ ER SQL', exts: ['sql', 'ersql.json'], runExts: [], maxBytes: 4 * 1024 * 1024, accepts: (n) => /.\.(sql|ersql\.json)$/i.test(n) };
const onlineLang = (req) => (req.erOnline ? ER_ONLINE : langOf(req));
const accepts = (lang, n) => {
    if (lang.accepts) return lang.accepts(String(n));
    const i = String(n).lastIndexOf('.');
    return i > 0 && lang.exts.includes(String(n).slice(i + 1).toLowerCase());
};

exports.onlineFolder = wrap(async (req, res) => {
    const lang = onlineLang(req);
    const base = '/code/' + lang.key;
    const url = String(req.query.url || '').trim();
    const form = (error, status = 400) => res.status(status).render(req.erOnline ? 'code/er-sql-online' : 'code/online', { title: 'Xem code trên mạng', user: req.user, lang, url: '', folderUrl: url, error, errorFor: 'folder' });
    if (!url) return form('Hãy dán link thư mục.');
    let f, items;
    try { f = await remoteSource.resolveRef(remoteSource.parseFolderUrl(url)); items = await remoteSource.listFolder(f); }
    catch (e) { if (e.status && e.status < 500) return form(e.message, e.status === 404 ? 404 : e.status === 429 ? 429 : 400); throw e; }
    const extOf = (n) => { const i = String(n).lastIndexOf('.'); return i > 0 ? String(n).slice(i + 1).toLowerCase() : ''; };
    const here = (segs) => base + '/online/folder?url=' + encodeURIComponent(remoteSource.treeWeb(f, segs));
    const list = []; let hidden = 0;
    for (const x of items) {
        const o = remoteSource.otherRepo(f, x), fx = o ? remoteSource.withRepo(f, o) : f, other = o ? o.repo : null;     // mục nằm ở repo khác của app → link repo đó
        if (x.type === 'dir') { list.push({ name: x.name, type: 'dir', href: base + '/online/folder?url=' + encodeURIComponent(remoteSource.treeWeb(fx, [...f.dirSegs, x.name])), other }); continue; }
        if (!accepts(lang, x.name)) { hidden++; continue; }
        const web = remoteSource.fromParts(fx, [...f.dirSegs, x.name]).web;
        list.push({ name: x.name, type: 'file', size: x.size, runnable: (lang.runExts || [lang.runExt]).includes(extOf(x.name)), href: base + '/online?url=' + encodeURIComponent(web), web, other });
    }
    const crumbs = [{ name: f.base.join('/') + ' @ ' + f.ref, href: here([]) }];
    f.dirSegs.forEach((s, i) => crumbs.push({ name: s, href: here(f.dirSegs.slice(0, i + 1)) }));
    res.render('code/online-folder', {
        title: 'Đọc thư mục trên mạng', user: req.user, lang, crumbs, list, hidden, web: remoteSource.treeWeb(f, f.dirSegs),
        host: f.host === 'gitlab' ? 'GitLab' : 'GitHub', truncated: items.length >= 300, extList: lang.exts.map((e) => '.' + e).join(', ')
    });
});

// Cả cây thư mục của tôi (gồm thư mục con) cho nút "Tải tất cả" → zip giữ nguyên cấu trúc thư mục.
exports.tree = wrap(async (req, res) => {
    const lang = langOf(req);
    res.set('Cache-Control', 'no-store').json({ ok: true, ...(await store.tree(uidOf(req), lang.key, req.query.dir || '')) });
});

// Cả cây thư mục trên mạng (GitHub / GitLab, gồm thư mục con) cho nút "Tải tất cả file về": chỉ file thuộc dạng code này.
// Giới hạn: tối đa 60 thư mục, 400 file, sâu 8 cấp (mỗi thư mục = 1 lần gọi API) — vượt thì báo truncated.
exports.onlineTree = wrap(async (req, res) => {
    const lang = onlineLang(req);
    const f = await remoteSource.resolveRef(remoteSource.parseFolderUrl(String(req.query.url || '').trim()));
    const extOf = (n) => { const i = String(n).lastIndexOf('.'); return i > 0 ? String(n).slice(i + 1).toLowerCase() : ''; };
    const MAX_DIRS = 60, MAX_FILES = 400, MAX_DEPTH = 8;
    const files = [], failed = []; let truncated = false, scanned = 0;
    const queue = [{ f, rel: [], depth: 0 }];
    while (queue.length) {
        if (scanned >= MAX_DIRS) { truncated = true; break; }
        const cur = queue.shift(); scanned++;
        let items;
        try { items = await remoteSource.listFolder(cur.f); }
        catch (e) {
            if (!cur.rel.length) throw e;                           // thư mục gốc lỗi → báo lỗi thật
            failed.push(cur.rel.join('/') + ' — ' + e.message); if (e.status === 429) { truncated = true; break; } continue;
        }
        for (const x of items) {
            const o = remoteSource.otherRepo(cur.f, x), fx = o ? remoteSource.withRepo(cur.f, o) : cur.f;
            if (x.type === 'dir') {
                if (cur.depth + 1 > MAX_DEPTH) { truncated = true; continue; }
                queue.push({ f: { ...fx, dirSegs: [...cur.f.dirSegs, x.name] }, rel: [...cur.rel, x.name], depth: cur.depth + 1 });
                continue;
            }
            if (!accepts(lang, x.name)) continue;
            if (files.length >= MAX_FILES) { truncated = true; continue; }
            files.push({ dir: cur.rel.join('/'), name: x.name, web: remoteSource.fromParts(fx, [...cur.f.dirSegs, x.name]).web });
        }
    }
    files.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir.localeCompare(b.dir)));
    res.set('Cache-Control', 'no-store').json({ ok: true, files, failed, truncated });
});

// Tải 1 file văn bản của "Đọc thư mục trên mạng" về máy (link GitHub/GitLab công khai; máy chủ tải hộ, đã qua danh sách host + giới hạn 200KB của remoteSource).
// Nút "Tải tất cả" ở trang đó gọi lần lượt từng file rồi gói zip ở trình duyệt.
exports.onlineDownload = wrap(async (req, res) => {
    const lang = onlineLang(req);
    const parsed = remoteSource.parseSourceUrl(String(req.query.url || '').trim());
    if (!accepts(lang, parsed.last)) throw Object.assign(new Error('File này không thuộc dạng code ' + lang.name), { status: 400 });
    const content = await remoteSource.fetchText(parsed, { maxBytes: lang.maxBytes });
    res.set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${parsed.last.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(parsed.last)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
    });
    res.send(content);
});

exports.history = wrap(async (req, res) => {
    const lang = langOf(req);
    res.render('code/history', { title: 'Lịch sử chạy code', user: req.user, lang });
});

exports.compile = wrap(async (req, res) => {      // nút Compile của emu8086: chỉ dịch, báo lỗi, không chạy
    const lang = langOf(req);
    if (lang.key !== 'emu8086') throw Object.assign(new Error('Chỉ dùng cho emu8086'), { status: 400 });
    const { assemble, AsmError } = require('../services/emu8086/assembler');
    try {
        const prog = assemble(String(req.body.content == null ? '' : req.body.content));
        res.json({ ok: true, instructions: Array.isArray(prog.code) ? prog.code.length : null });
    } catch (e) {
        if (e instanceof AsmError) return res.json({ ok: false, errors: e.errors });
        throw e;
    }
});

exports.save = wrap(async (req, res) => {
    const lang = langOf(req);
    // .pkt/.pka là nhị phân, chỉ ghi qua PUT /cisco/binary (chặn trang cũ còn cache ghi chữ đè lên)
    if (lang.key === 'cisco' && /\.(pkt|pka)$/i.test(String(req.body.file || '').trim())) throw Object.assign(new Error('Tải lại trang (Ctrl+F5) rồi lưu lại.'), { status: 400 });
    await store.writeFile(uidOf(req), lang.key, req.body.dir || '', req.body.file, req.body.content);
    res.json({ ok: true });
});

exports.savePart = wrap(async (req, res) => res.json(await store.putTextPart(uidOf(req), langOf(req).key, req.query, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0))));
exports.saveFinish = wrap(async (req, res) => res.json(await store.finishText(uidOf(req), langOf(req).key, req.body || {})));

// Tải file văn bản (cpp, txt, h...) từ máy lên thư mục hiện tại — trùng tên thì ghi đè. Body: { dir, files:[{name, content}] }
exports.uploadText = wrap(async (req, res) => {
    const lang = langOf(req);
    const r = await store.saveUploads(uidOf(req), lang.key, req.body.dir || '', req.body.files);
    res.json({ ok: true, ...r });
});

// Tải 1 file văn bản về máy (nút "Tải" từng file; nút "Tải tất cả" gọi lần lượt rồi nén zip ở trình duyệt)
exports.download = wrap(async (req, res) => {
    const lang = langOf(req);
    const dir = store.cleanDir(req.query.dir || '').join('/');
    const file = store.cleanFileName(lang.key, req.query.file);
    let content = await store.readFile(uidOf(req), lang.key, dir, file);
    if (content === null) throw Object.assign(new Error('Không tìm thấy file'), { status: 404 });
    if (content.trim() === EMPTY_TXT_PLACEHOLDER.trim()) content = '';      // .txt chỉ có dòng gợi ý → tải về như file rỗng
    res.set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${file.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(file)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
    });
    const buf = Buffer.from(content, 'utf8');      // gửi theo khúc để vượt giới hạn 4.5MB/response của Vercel
    for (let o = 0; o < buf.length; o += 256 * 1024) {
        if (res.write(buf.subarray(o, o + 256 * 1024)) === false) await new Promise((ok) => res.once('drain', ok));
    }
    res.end();
});

exports.remove = wrap(async (req, res) => {
    const lang = langOf(req);
    if (req.body.type === 'folder') await store.removeFolder(uidOf(req), lang.key, req.body.dir);
    else await store.removeFile(uidOf(req), lang.key, req.body.dir || '', req.body.file);
    res.json({ ok: true });
});

exports.run = wrap(async (req, res) => {
    const lang = langOf(req);
    const uid = uidOf(req);
    let dir, file, code, origin, onlineParsed = null;
    if (req.body.online) {      // chạy code từ link GitHub/GitLab: LUÔN tải lại code từ link (không tin nội dung client gửi) + ghi nguồn vào lịch sử
        const o = await loadOnline(lang, req.body.online);
        dir = ''; file = o.file; code = o.content; origin = o.parsed.web; onlineParsed = o.parsed;
    } else {
        dir = store.cleanDir(req.body.dir || '').join('/');
        file = store.cleanFileName(lang.key, req.body.file);
        code = String(req.body.content == null ? '' : req.body.content);
    }
    if (!(lang.runExts || [lang.runExt]).some((e) => file.toLowerCase().endsWith('.' + e))) throw Object.assign(new Error('File này không chạy được'), { status: 400 });
    if (code.length > 200 * 1024) throw Object.assign(new Error('Code quá dài'), { status: 400 });
    // chạy đúng code đang soạn (kể cả chưa lưu); các .txt cùng thư mục nạp vào thư mục chạy
    // cả file .cpp được nhắc trong code ("input1.cpp") cũng nạp làm dữ liệu (đổi sang .txt khi chạy, in ra thì đổi ngược lại)
    // + header/.cpp được #include cùng thư mục; code xem trên mạng thì đọc cùng thư mục trong repo GitHub/GitLab
    const gathered = lang.key === 'cpp' ? await cppRunFiles({ uid, lang, dir, file, code, online: onlineParsed }) : { files: [], missing: [] };
    const siblingFiles = gathered.files, missing = gathered.missing;
    if (lang.key === 'cpp' && remote.enabled()) {      // chạy ở dịch vụ runner riêng
        if (siblingFiles.some((f) => f.src) && !(await remote.capabilities()).srcFiles) {      // runner bản cũ sẽ lờ header đi → báo rõ thay vì để g++ báo "No such file"
            throw Object.assign(new Error('Máy chạy C++ (runner) đang là BẢN CŨ nên chưa nhận file #include. Hãy deploy lại dịch vụ runner (Render) từ code mới, rồi chạy lại.'), { status: 503 });
        }
        const r = await remote.run(uid, { file, dir, code, files: siblingFiles, origin: origin || '' });
        return res.json({ sid: r.sid, missing });
    }
    const s = await sessions.create({ uid, lang: lang.key, code, file, dir, siblingFiles, origin });
    res.json({ sid: s.id, missing });
});

function view(s, since) {
    const v = s.impl.view(since);
    return { ...v, lang: s.lang, saved: s.savedPath, saveError: s.saveError, autoSaved: s.autoSaved };
}
exports.poll = wrap(async (req, res) => {
    const s = sessions.get(req.params.sid, uidOf(req));
    if (!s && remote.enabled()) {
        const v = await remote.poll(uidOf(req), req.params.sid, req.query.since);
        if (v.status === 'finished' && !v.saved && v.result && v.meta) {      // lưu kết quả lên GitHub (runner không giữ secret GitHub)
            try {
                const origin = originOf(v.meta.origin);
                if (origin) { v.autoSaved = await store.saveOnlineOutputs(uidOf(req), 'cpp', v.result.outputFiles); v.result.autoSaved = v.autoSaved; }      // code xem trên mạng: output.txt... → codes/cpp/tren-mang/
                v.saved = await store.saveResult(uidOf(req), 'cpp', { lang: 'cpp', file: v.meta.file, dir: v.meta.dir, ...(origin ? { origin } : {}), source: v.meta.source, ...v.result });
                await remote.markSaved(uidOf(req), req.params.sid, v.saved);
            } catch (e) { v.saveError = e.message; console.error('[code] lưu kết quả lỗi:', e.message); }
        }
        delete v.result; delete v.meta;
        return res.json({ ...v, lang: 'cpp' });
    }
    if (!s) return res.status(404).json({ error: 'Phiên chạy không còn (có thể máy chủ đã khởi động lại).' });
    res.json(view(s, Number(req.query.since) || 0));
});
exports.input = wrap(async (req, res) => {
    const s = sessions.get(req.params.sid, uidOf(req));
    if (!s && remote.enabled()) return res.json(await remote.input(uidOf(req), req.params.sid, req.body.text));
    if (!s) return res.status(404).json({ error: 'Phiên chạy không còn' });
    const ok = s.impl.sendInput(req.body.text);
    res.json({ ok });
});
exports.stop = wrap(async (req, res) => {
    const s = sessions.get(req.params.sid, uidOf(req));
    if (!s && remote.enabled()) return res.json(await remote.stop(uidOf(req), req.params.sid));
    if (!s) return res.status(404).json({ error: 'Phiên chạy không còn' });
    s.impl.stop(); res.json({ ok: true });
});
exports.saveOutputFile = wrap(async (req, res) => {   // lưu output.txt do chương trình ghi vào thư mục code
    const lang = langOf(req);
    if (lang.key !== 'cpp') throw Object.assign(new Error('Không hỗ trợ'), { status: 400 });
    await store.writeFile(uidOf(req), lang.key, req.body.dir || '', req.body.name, req.body.content, { placeholder: false });
    res.json({ ok: true });
});

exports.warmup = wrap(async (req, res) => {      // đánh thức runner (Render ngủ) khi mở trang code; client gọi thưa, mỗi lần 1 yêu cầu
    res.json({ ready: remote.enabled() ? await remote.health(5000) : true });
});
exports.siblings = wrap(async (req, res) => {     // các .txt cùng thư mục (để trình duyệt nạp vào thư mục ảo khi chạy C++)
    const lang = langOf(req);
    const dir = store.cleanDir(req.query.dir || '').join('/');
    if (req.query.java && lang.key === 'java') return res.json(await javaSources(req, lang, dir, String(req.query.cur || '')));
    if (req.query.hint) return res.json({ files: await hintSiblings(req, lang, dir, String(req.query.file || '')) });
    res.json({ files: lang.key === 'cpp' ? await store.siblingTextFiles(uidOf(req), lang.key, dir) : [] });
});
exports.siblingsPost = wrap(async (req, res) => {    // như siblings nhưng theo code đang soạn (kể cả chưa lưu) + header #include; hỗ trợ code xem trên mạng
    const lang = langOf(req);
    if (lang.key !== 'cpp') return res.json({ files: [] });
    const b = req.body || {};
    let code = String(b.code == null ? '' : b.code).slice(0, 200 * 1024), dir = '', file = String(b.file || ''), online = null;
    if (b.online) { const o = await loadOnline(lang, b.online); code = o.content; file = o.file; online = o.parsed; }
    else dir = store.cleanDir(b.dir || '').join('/');
    res.json(await cppRunFiles({ uid: uidOf(req), lang, dir, file, code, online }));
});
// ---- DATABASE SQL (CSV) lưu ở {user_id}/codes/sql-db/... — xem services/code/codeStore.js
exports.sqlDbPage = wrap(async (req, res) => {          // trang "Xem database": danh sách database + bảng dạng lưới
    const lang = LANGS.sql;
    res.render('code/sql-db', { title: 'Database SQL', user: req.user, lang });
});
exports.sqlDbList = wrap(async (req, res) => {          // database của người dùng + database mẫu có sẵn (thư mục Example, chỉ đọc)
    res.json({ dbs: [...sqlSamples.list(), ...(await store.dbList(uidOf(req)))] });
});
exports.sqlDbLoad = wrap(async (req, res) => {          // trình soạn nạp database trước khi chạy; trang xem dùng để vẽ bảng
    res.set('Cache-Control', 'no-store');
    if (sqlSamples.isSampleDir(req.query.dir)) return res.json(sqlSamples.read(req.query.file));
    res.json(await store.dbRead(uidOf(req), req.query.dir || '', req.query.file || ''));
});
const sampleReadOnly = () => Object.assign(new Error('Database mẫu (Example) chỉ đọc. Hãy "Sao chép về database của tôi" rồi sửa bản sao.'), { status: 403 });
exports.sqlDbSave = wrap(async (req, res) => {
    const b = req.body || {};
    if (sqlSamples.isSampleDir(b.dir)) throw sampleReadOnly();
    if (b.empty) { await store.dbRemove(uidOf(req), b.dir || '', b.file || '').catch((e) => { if (e.status !== 404) throw e; }); return res.json({ ok: true, removed: true }); }
    res.json({ ok: true, ...(await store.dbWrite(uidOf(req), b.dir || '', b.file || '', b.schema, b.csv)) });
});
exports.sqlDbDelete = wrap(async (req, res) => {        // người dùng xoá database thủ công
    if (sqlSamples.isSampleDir((req.body || {}).dir)) throw sampleReadOnly();
    const n = await store.dbRemove(uidOf(req), (req.body || {}).dir || '', (req.body || {}).file || '');
    res.json({ ok: true, removed: n });
});
exports.sqlDbClone = wrap(async (req, res) => {         // chép database mẫu thành database của người dùng (không ghi đè database đã có)
    const b = req.body || {};
    if (!sqlSamples.isSampleDir(b.from)) throw Object.assign(new Error('Chỉ sao chép được database mẫu'), { status: 400 });
    const src = sqlSamples.read(b.file);
    if (!src.exists) throw Object.assign(new Error('Không tìm thấy database mẫu'), { status: 404 });
    const dir = store.cleanDir(b.dir || '').join('/'), name = store.cleanFileName('sql', b.name || b.file);
    if ((await store.dbRead(uidOf(req), dir, name)).exists) throw Object.assign(new Error('Đã có database "' + (dir ? dir + '/' : '') + name + '". Hãy chọn tên khác.'), { status: 409 });
    await store.dbWrite(uidOf(req), dir, name, src.schema, src.csv);
    res.json({ ok: true, dir, file: name });
});

exports.saveClientResult = wrap(async (req, res) => {   // kết quả chạy trong trình duyệt → lưu lên GitHub như lần chạy ở server
    const lang = langOf(req);
    const b = req.body || {};
    if (lang.key === 'emu8086') {      // emu8086 chạy ngay trong trình duyệt (không có phiên trên máy chủ) → chỉ nhận kết quả để lưu lịch sử
        const num = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
        const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? JSON.parse(JSON.stringify(v).slice(0, 4000)) : null);
        const errs = Array.isArray(b.asmErrors) ? b.asmErrors.slice(0, 50).map((e) => ({ line: num(e && e.line), message: String((e && e.message) || '').slice(0, 300) })) : [];
        const e8 = {
            lang: 'emu8086', file: String(b.file || ''), dir: String(b.dir || ''), ...(originOf(b.origin) ? { origin: originOf(b.origin) } : {}), source: String(b.source || '').slice(0, 200 * 1024),
            kind: 'emu8086', status: b.error ? 'error' : 'ok', assemble: { ok: !errs.length, errors: errs },
            console: String(b.console || '').slice(0, 1024 * 1024),
            screen: Array.isArray(b.screen) ? b.screen.slice(0, 200).map((l) => String(l).slice(0, 400)) : [],
            inputs: Array.isArray(b.inputs) ? b.inputs.slice(0, 500).map((x) => String(x).slice(0, 2000)) : [],
            regs: obj(b.regs), flags: obj(b.flags), steps: num(b.steps), exitCode: num(b.exitCode), error: b.error ? String(b.error).slice(0, 2000) : null,
            startedAt: b.startedAt ? String(b.startedAt).slice(0, 40) : null, finishedAt: new Date().toISOString(), durationMs: num(b.durationMs), runIn: 'browser'
        };
        return res.json({ ok: true, saved: await store.saveResult(uidOf(req), 'emu8086', e8) });
    }
    if (!['cpp', 'java', 'python', 'sql', 'r'].includes(lang.key)) throw Object.assign(new Error('Ngôn ngữ này không hỗ trợ lưu kết quả trên trình duyệt'), { status: 400 });
    const r = {
        lang: lang.key, file: String(b.file || '').slice(0, 200), dir: String(b.dir || '').slice(0, 500), ...(originOf(b.origin) ? { origin: originOf(b.origin) } : {}), source: String(b.source || '').slice(0, 200 * 1024),
        kind: lang.key + '-browser', status: b.error ? 'error' : 'ok', console: String(b.console || '').slice(0, 1024 * 1024),
        inputs: Array.isArray(b.inputs) ? b.inputs.slice(0, 500).map((x) => String(x).slice(0, 2000)) : [],
        exitCode: b.exitCode == null ? null : Number(b.exitCode), error: b.error ? String(b.error).slice(0, 2000) : null,
        files: b.files && typeof b.files === 'object' ? b.files : {}, finishedAt: new Date().toISOString()
    };
    if (lang.key === 'sql' && Array.isArray(b.tables)) {   // bảng kết quả có cấu trúc → mở lại từ lịch sử vẫn vẽ thành bảng
        const cell = (v) => (v === null || v === undefined ? null : typeof v === 'number' ? v : String(v).slice(0, 2000));
        const tables = b.tables.slice(0, 50).map((t) => ({
            columns: Array.isArray(t && t.columns) ? t.columns.slice(0, 100).map((c) => String(c).slice(0, 200)) : [],
            values: Array.isArray(t && t.values) ? t.values.slice(0, 5000).map((row) => (Array.isArray(row) ? row.slice(0, 100).map(cell) : [])) : []
        }));
        // giữ nguyên ô ảnh '0x…' (cắt 2000 ký tự thì ảnh hỏng) nếu tổng vẫn trong giới hạn
        const full = tables.map((t, i) => ({ columns: t.columns, values: t.values.map((row, j) => row.map((v, k) => {
            const raw = b.tables[i].values[j][k];
            return typeof raw === 'string' && raw.length > 2000 && /^0x[0-9a-f]+$/i.test(raw) ? raw : v;
        })) }));
        if (JSON.stringify(full).length <= 1024 * 1024) r.tables = full;
        else if (JSON.stringify(tables).length <= 1024 * 1024) r.tables = tables;
    }
    if (lang.key === 'r' && Array.isArray(b.images)) {   // đồ thị (JPEG thu nhỏ) để mở lại từ lịch sử
        let size = 0;
        r.images = b.images.slice(0, 30).filter((s) => typeof s === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s) && (size += s.length) <= 1.5 * 1024 * 1024);
    }
    // Environment sau lần chạy (mỗi dòng "tên\tmô tả"): có trường này thì trang lịch sử hiện dạng bốn khung như RStudio
    if (lang.key === 'r' && Array.isArray(b.env)) r.env = b.env.slice(0, 500).map((x) => String(x).slice(0, 300));
    if ((lang.key === 'java' || lang.key === 'python' || lang.key === 'sql') && b.compiler) r.compiler = String(b.compiler).slice(0, 60);   // trang lịch sử hiện trình dịch đã chạy
    // Số đo tốc độ (chỉ lưu khi trình duyệt gửi số hợp lệ; các lần chạy cũ không có các trường này → không lưu null)
    const m = (v) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined; };
    for (const [k, v] of [['durationMs', m(b.durationMs)], ['runMs', m(b.runMs)], ['waitMs', m(b.waitMs)], ['steps', m(b.steps)]]) if (v !== undefined) r[k] = v;
    // code xem trên mạng (có origin hợp lệ): file chương trình ghi ra → codes/cpp/tren-mang/ (tên/kích thước được kiểm lại ở saveOnlineOutputs)
    if (r.origin && lang.key === 'cpp') { r.autoSaved = await store.saveOnlineOutputs(uidOf(req), lang.key, r.files); }
    res.json({ ok: true, saved: await store.saveResult(uidOf(req), lang.key, r), autoSaved: r.autoSaved });
});

// Bộ máy emu8086 (assembler + machine) gửi cho trình duyệt: dùng lại ĐÚNG mã trong services/emu8086 (không nhân đôi) → window.Emu8086 = { Machine, AsmError, assemble }
let _emuBundle = null;
// GET /code/cpp/iso-check — trang tự kiểm tra C++ WASM ngay trên Chrome / Safari (cô lập origin, SharedArrayBuffer, dịch thử 3 lần: lạnh → trúng cache → code khác)
exports.isoCheck = (req, res) => {
    const coep = isolation.apply(req, res);
    const cfg = JSON.stringify({ coep, sdkUrl: isolation.sdkUrl(), wasmerRegistryUrl: '/api/wasmer/registry', cppMode: CPP_RUN_MODE, ua: req.get('user-agent') || '' }).replace(/</g, '\\u003c');
    const cors = coep === 'require-corp' ? ' crossorigin="anonymous"' : '';
    res.set('Cache-Control', 'no-store').type('html').send(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kiểm tra C++ WASM</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 14px;color:#0f172a}table{border-collapse:collapse;width:100%}td{border:1px solid #e2e8f0;padding:4px 8px;vertical-align:top}.ok{color:#15803d;font-weight:600}.bad{color:#b91c1c;font-weight:600}button{padding:8px 14px;border-radius:8px;border:0;background:#4f46e5;color:#fff;font-size:14px}pre{background:#0f172a;color:#e2e8f0;padding:10px;border-radius:8px;white-space:pre-wrap}</style></head><body>
<h2>Kiểm tra C++ trong trình duyệt (WASM)</h2><p>Mở trang này trên <b>Chrome</b>, <b>Safari</b> (cả iPhone) và Firefox Android nếu có, bấm nút rồi gửi lại báo cáo ở cuối trang.</p>
<table id="env"></table><p><button id="go">Chạy thử biên dịch (tải vài chục MB lần đầu)</button> <span id="st"></span></p><pre id="rep">(chưa chạy)</pre>
<script>window.__CFG=${cfg};window.WASMER_SDK_URL=__CFG.sdkUrl;window.WASMER_REGISTRY_URL=__CFG.wasmerRegistryUrl;window.MNHA_COEP=__CFG.coep;</script>
<script src="/js/perfKit.js"${cors}></script><script src="/js/cppShims.js"${cors}></script><script src="/js/cppWasm.js"${cors}></script>
<script>
(function(){var C=window.__CFG,$=function(i){return document.getElementById(i)},rep=[];
function log(l){rep.push(l);$('rep').textContent=rep.join('\\n')}
var env=[['User-Agent',C.ua],['Trang gửi COEP',C.coep+(location.search?'  (URL: '+location.search+')':'')],['Chế độ C++ của máy chủ',C.cppMode+(C.cppMode==='browser'?'':'  ⚠ không phải "browser" nên trang C++ thật sẽ dùng runner, không dùng WASM')],['Nguồn SDK',C.sdkUrl],
['Secure context (https/localhost)',window.isSecureContext],['crossOriginIsolated',window.crossOriginIsolated],['SharedArrayBuffer',typeof SharedArrayBuffer!=='undefined'],['Atomics',typeof Atomics!=='undefined'],['WebAssembly',typeof WebAssembly!=='undefined'],['Worker',typeof Worker!=='undefined'],['Cache Storage',!!window.caches],['MessageChannel',typeof MessageChannel!=='undefined']];
$('env').innerHTML=env.map(function(r){var v=r[1],c=v===true?'ok':v===false?'bad':'';return '<tr><td>'+r[0]+'</td><td class="'+c+'">'+String(v).replace(/</g,'&lt;')+'</td></tr>'}).join('');
env.forEach(function(r){log(r[0]+': '+r[1])});
fetch(location.pathname+location.search,{method:'HEAD',cache:'no-store'}).then(function(r){log('Header máy chủ thực gửi: COOP='+r.headers.get('cross-origin-opener-policy')+' · COEP='+r.headers.get('cross-origin-embedder-policy'))},function(){});
function netReport(){try{var hosts={},px=0;performance.getEntriesByType('resource').forEach(function(e){try{var u=new URL(e.name);if(u.pathname.indexOf('/api/wasmer/registry')===0)px++;if(u.origin!==location.origin)hosts[u.host]=(hosts[u.host]||0)+1}catch(_){}});
log((px?'✔ ':'✘ ')+'Truy vấn registry đi qua proxy cùng origin: '+px+' lần'+(px?'':' — SDK đang gọi thẳng registry (tuỳ chọn registry không có tác dụng); khi đó cần registry/CDN gửi CORS dưới COEP '+C.coep));
log('Host ngoài đã tải (luồng chính): '+(Object.keys(hosts).join(', ')||'(không có)')+' — request do Worker của SDK phát ra không hiện ở đây; nếu clang không tải được, xem Console/Network.')}catch(e){log('Không đọc được Resource Timing: '+e.message)}}
$('go').onclick=function(){
  if(!window.crossOriginIsolated){log('✘ Chưa cô lập origin → clang WASM sẽ không chạy. (Nếu trang vừa tự tải lại với ?coep=rc mà vẫn thế: trình duyệt/CDN đang chặn tài nguyên — xem Console.)');return}
  $('go').disabled=true;
  var T=[['1) dịch lạnh','#include <bits/stdc++.h>\\nusing namespace std;\\nint main(){string s;cin>>s;cout<<"hello "<<s<<endl;return 0;}'],['2) cùng code → phải trúng cache (không dịch lại)',null],['3) code khác → dịch lại','#include <iostream>\\nint main(){std::cout<<"v2"<<std::endl;}']],last;
  function next(i){
    if(i>=T.length){netReport();$('go').disabled=false;$('st').textContent='xong';return}
    var code=T[i][1]||last;last=code;var t0=performance.now(),tc=null,hit=null,out='';
    var h=CppWasm.start({code:code,files:[],onStatus:function(m){$('st').textContent=m},onOut:function(t){out+=t},onCache:function(x){hit=x},onCompiled:function(){tc=performance.now()-t0}});
    setTimeout(function(){try{h.send('MNHA\\n')}catch(e){}},50);
    h.done.then(function(r){var ms=Math.round(performance.now()-t0);var ok=r.status==='finished'&&(i===2?/v2/.test(out):/hello MNHA/.test(out));
      var cacheOk=i===1?hit===true:hit===false;
      log((ok&&cacheOk?'✔ ':'✘ ')+T[i][0]+': '+ms+' ms (tới lúc chạy: '+(tc==null?'-':Math.round(tc))+' ms), cache='+hit+', trạng thái='+r.status+', đầu ra='+JSON.stringify(out.trim().slice(0,80)));
      next(i+1)});
  }
  $('st').textContent='thăm dò clang...';
  CppWasm.probe(function(m){$('st').textContent=m},log).then(function(p){log((p.versionCode===0?'✔ ':'✘ ')+'clang --version: '+JSON.stringify(p.version)+' ('+p.versionMs+' ms, mã '+p.versionCode+')');log((p.cOk?'✔ ':'✘ ')+'dịch C rỗng (không libc++): '+p.cMs+' ms'+(p.cOk?'':' — '+JSON.stringify(p.cErr)))},function(e){log('✘ thăm dò clang: '+e.message)}).then(function(){next(0)});
};})();
</script></body></html>`);
};

exports.emuEngine = (req, res) => {
    if (!_emuBundle) {
        const fs = require('fs'), path = require('path');
        const rd = (f) => fs.readFileSync(path.join(__dirname, '..', 'services', 'emu8086', f), 'utf8');
        _emuBundle = '(function (g) {\n"use strict";\nvar A = { exports: {} };\n(function (module, exports, require) {\n' + rd('assembler.js') + '\n})(A, A.exports, function () { throw new Error("require"); });\n'
            + 'var M = { exports: {} };\n(function (module, exports, require) {\n' + rd('machine.js') + '\n})(M, M.exports, function () { return A.exports; });\n'
            + 'g.Emu8086 = { Machine: M.exports.Machine, AsmError: M.exports.AsmError, assemble: A.exports.assemble };\n})(window);\n';
    }
    res.set({ 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }).send(_emuBundle);
};

exports.results = wrap(async (req, res) => {
    const lang = langOf(req);
    res.json({ results: await store.listResults(uidOf(req), lang.key, 50) });
});
exports.resultOne = wrap(async (req, res) => {
    const lang = langOf(req);
    const r = await store.readResult(uidOf(req), lang.key, req.params.ts);
    if (!r) throw Object.assign(new Error('Không tìm thấy'), { status: 404 });
    res.json(r);
});
