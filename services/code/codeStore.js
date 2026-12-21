// services/code/codeStore.js — lưu code & kết quả chạy trên GitHub
//   {user_id}/codes/{dạng-code}/[thư-mục/...]/file      ← code (thư mục chỉ tạo được dưới đây)
//   {user_id}/result/{dạng-code}/{timestamp}.json       ← kết quả mỗi lần chạy (kể cả lỗi)
'use strict';
const gh = require('../githubService');
const ghCfg = require('../../config/github');
const { LANGS, LIMITS, NAME_RE, FILE_STEM_RE, MEDIA, EMPTY_TXT_PLACEHOLDER } = require('../../config/codeConfig');
const mc = require('./mediaCrypto');

const KEEP = '.keep';
const bad = (m) => Object.assign(new Error(m), { status: 400 });

function root(uid, lang) {
    const cfg = LANGS[lang];
    return `${uid}/${cfg && cfg.root ? cfg.root : 'codes/' + lang}`;
}
function assertLang(lang) { if (!LANGS[lang]) throw bad('Dạng code không hợp lệ'); return LANGS[lang]; }

// "a/b/c" → ['a','b','c'] (kiểm tra chặt: không .., không ký tự lạ)
function cleanDir(dir) {
    const segs = String(dir || '').split('/').map((s) => s.trim()).filter(Boolean);
    for (const s of segs) {
        if (!NAME_RE.test(s)) throw bad('Tên thư mục chỉ gồm chữ, số, "-", "_", ".", "," và dấu ngoặc ( ) (không bắt đầu/kết thúc bằng dấu chấm)');
        if (s === MEDIA.HIDDEN_DIR) throw bad('Tên thư mục "' + MEDIA.HIDDEN_DIR + '" dành riêng cho hệ thống (chứa media đã mã hoá).');
    }
    return segs;
}
// allowAssets: dạng 'web' (html) còn có file ảnh/âm thanh/video tải lên (cfg.assetExts) — chỉ để xoá/mở, không phải file sửa được
function cleanFileName(lang, name, allowAssets = false) {
    const cfg = assertLang(lang);
    let n = String(name || '').trim();
    if (!/\.[A-Za-z0-9]+$/.test(n) || /\.[0-9]+$/.test(n)) n += '.' + cfg.runExt;      // "Bai 1.5" → đuôi toàn số là một phần của tên → thêm đuôi mặc định
    const m = /^(.+)\.([A-Za-z0-9]+)$/.exec(n);
    const allowed = allowAssets && cfg.assetExts ? cfg.exts.concat(...Object.values(cfg.assetExts)) : cfg.exts;
    if (!m || !FILE_STEM_RE.test(m[1]) || !allowed.includes(m[2].toLowerCase())) {
        throw bad(`Tên file không hợp lệ (chữ, số, "-", "_", ".", ",", "(", ")" và dấu cách; không bắt đầu/kết thúc tên bằng dấu chấm; đuôi cho phép: ${cfg.exts.map((e) => '.' + e).join(', ')})`);
    }
    const out = m[1] + '.' + m[2].toLowerCase();
    if (out.toLowerCase() === MEDIA.MANIFEST || (cfg.manifest && out.toLowerCase() === String(cfg.manifest).toLowerCase())) throw bad('Tên file "' + (cfg.manifest && out.toLowerCase() === String(cfg.manifest).toLowerCase() ? cfg.manifest : MEDIA.MANIFEST) + '" dành riêng cho hệ thống.');
    return out;
}
function filePath(uid, lang, dir, name, allowAssets = false) {
    const segs = cleanDir(dir);
    return [root(uid, lang), ...segs, cleanFileName(lang, name, allowAssets)].join('/');
}

/** Repo (trong nhóm repo dữ liệu) đang chứa đường dẫn này — theo cây thư mục đã nạp; chưa biết thì repo chính. */
function repoOfSync(p) {
    try { if (gh.repoForSync) return gh.repoForSync(p); } catch (_) { /* dùng repo chính */ }
    return { owner: ghCfg.owner, repo: ghCfg.repo, branch: ghCfg.branch };
}

/** Repo đang chứa phần lớn file của THƯ MỤC (link chia sẻ thư mục); chưa biết thì repo chính. */
function repoOfDirSync(p) {
    try { if (gh.repoForDirSync) return gh.repoForDirSync(p); } catch (_) { /* dùng repo chính */ }
    return repoOfSync(p + '/x');
}

/** Link trang GitHub (blob, KHÔNG phải raw) của 1 file code để chia sẻ: https://github.com/<owner>/<repo>/blob/<branch>/<đường dẫn>. Thiếu cấu hình → null. */
function githubUrl(uid, lang, dir, name) {
    if (!ghCfg.owner || !ghCfg.repo) return null;
    const enc = (p) => String(p).split('/').map(encodeURIComponent).join('/');
    const fp = filePath(uid, lang, dir, name), r = repoOfSync(fp), real = require('../../data-rieng/prefix').pathFor(r, fp);
    return `https://github.com/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}/blob/${enc(r.branch || 'main')}/${enc(real)}`;
}

/** Link trang GitHub (tree) của 1 THƯ MỤC code để chia sẻ — như githubUrl nhưng cho thư mục (dir rỗng = codes/<lang>). */
function githubFolderUrl(uid, lang, dir) {
    if (!ghCfg.owner || !ghCfg.repo) return null;
    const enc = (p) => String(p).split('/').map(encodeURIComponent).join('/');
    const p = [root(uid, lang), ...cleanDir(dir)].join('/'), r = repoOfDirSync(p), real = require('../../data-rieng/prefix').pathFor(r, p);
    return `https://github.com/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}/tree/${enc(r.branch || 'main')}/${enc(real)}`;
}

async function list(uid, lang, dir) {
    const cfg = assertLang(lang);
    const web = cfg.kind === 'web';
    const hidden = web ? MEDIA.MANIFEST : (cfg.manifest || null);
    const segs = cleanDir(dir);
    const prefix = [root(uid, lang), ...segs].join('/') + '/';
    const tree = await gh.getRepoTree();
    const folders = new Set(); const files = [];
    for (const [p] of tree.files) {
        if (!p.startsWith(prefix)) continue;
        const rest = p.slice(prefix.length);
        const i = rest.indexOf('/');
        if (i >= 0) { const f = rest.slice(0, i); if (!(web && f === MEDIA.HIDDEN_DIR)) folders.add(f); }
        else if (rest !== KEEP && !(hidden && rest === hidden)) files.push(rest);
    }
    return { dir: segs.join('/'), folders: [...folders].sort(), files: files.sort() };
}

/** Cả cây thư mục (gồm mọi thư mục con) để tải thư mục mẹ thành .zip: chỉ file văn bản của dạng code này (tải được qua /download).
 *  → { dir, files:[{dir:'thư-mục-con-tương-đối', name}], emptyDirs:[...], truncated } — quét từ 1 lần đọc cây repo, không gọi GitHub theo từng thư mục. */
async function tree(uid, lang, dir) {
    const cfg = assertLang(lang);
    const hidden = cfg.kind === 'web' ? MEDIA.MANIFEST : (cfg.manifest || null);
    const segs = cleanDir(dir);
    const prefix = [root(uid, lang), ...segs].join('/') + '/';
    const t = await gh.getRepoTree();
    const MAX_FILES = 500;
    const files = [], dirs = new Set(), full = new Set(); let truncated = false;
    for (const [p] of t.files) {
        if (!p.startsWith(prefix)) continue;
        const parts = p.slice(prefix.length).split('/'), name = parts.pop();
        if (parts.includes(MEDIA.HIDDEN_DIR)) continue;
        let rel = ''; try { rel = cleanDir(parts.join('/')).join('/'); } catch (_) { continue; }      // tên thư mục lạ → bỏ
        let acc = '';
        for (const s of parts) { acc = acc ? acc + '/' + s : s; dirs.add(acc); }
        if (name === KEEP || (hidden && name === hidden)) continue;
        let ok = false; try { ok = cleanFileName(lang, name) === name; } catch (_) { ok = false; }
        if (!ok) continue;
        if (files.length >= MAX_FILES) { truncated = true; continue; }
        files.push({ dir: rel, name });
        acc = ''; for (const s of parts) { acc = acc ? acc + '/' + s : s; full.add(acc); }
    }
    files.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir.localeCompare(b.dir)));
    const emptyDirs = [...dirs].filter((d) => !full.has(d)).sort();
    return { dir: segs.join('/'), files, emptyDirs, truncated };
}

async function mkdir(uid, lang, dir, name) {
    assertLang(lang);
    const segs = [...cleanDir(dir), ...cleanDir(name)];
    const p = [root(uid, lang), ...segs, KEEP].join('/');
    await gh.writeBinaryFile(p, Buffer.from(''), `code: mkdir ${segs.join('/')}`);
    return segs.join('/');
}

async function readFile(uid, lang, dir, name) {
    const p = filePath(uid, lang, dir, name);
    const buf = await (gh.readBinaryFileLarge || gh.readBinaryFile)(p);      // Contents API chỉ trả nội dung file ≤ 1MB; lớn hơn đọc qua Blob API
    return buf === null ? null : buf.toString('utf8');
}
// .txt trắng → hiện/ghi tạm EMPTY_TXT_PLACEHOLDER (chỉ cho .txt)
const isTxt = (name) => /\.txt$/i.test(String(name || ''));
const displayText = (name, content) => (isTxt(name) && !String(content == null ? '' : content).trim() ? EMPTY_TXT_PLACEHOLDER : String(content == null ? '' : content));
// opt.placeholder === false: giữ nguyên nội dung trắng (file chương trình ghi ra như output.txt)
const maxBytesOf = (lang) => (LANGS[lang] && LANGS[lang].maxFileBytes) || LIMITS.MAX_FILE_BYTES;
async function writeFile(uid, lang, dir, name, content, opt = {}) {
    if (lang === 'cisco' && /\.(pkt|pka)$/i.test(name)) throw bad('Không lưu file nhị phân qua trình soạn văn bản');
    let text = String(content == null ? '' : content);
    const p = filePath(uid, lang, dir, name);
    if (opt.placeholder !== false) text = displayText(p, text);
    const max = maxBytesOf(lang), size = Buffer.byteLength(text);
    if (size > max) throw bad('File quá lớn (tối đa ' + (max >= 1048576 ? (max / 1048576) + 'MB' : Math.round(max / 1024) + 'KB') + ')');
    const write = size > 512 * 1024 && gh.writeBinaryFileBig ? gh.writeBinaryFileBig : gh.writeBinaryFile;      // file lớn: timeout dài hơn
    await write(p, Buffer.from(text, 'utf8'), `code: save ${p.split('/').slice(1).join('/')}`);
    return p;
}
// ---- lưu file chữ LỚN theo từng phần (mỗi request ≤ 3.5MB vì Vercel chặn > 4.5MB): PUT part → blob + biên nhận HMAC, rồi finish ghép lại thành 1 file
const TEXT_PART_MAX = 3.5 * 1024 * 1024, TEXT_PARTS_MAX = 64;
const upId = (id) => { if (!/^[a-f0-9]{32}$/.test(String(id || ''))) throw bad('Mã lưu không hợp lệ.'); return String(id); };
async function putTextPart(uid, lang, q, body) {
    assertLang(lang);
    const p = filePath(uid, lang, q.dir, q.file), id = upId(q.uploadId);
    const i = Number(q.i), n = Number(q.n);
    if (!Buffer.isBuffer(body) || !body.length) throw bad('Phần dữ liệu rỗng.');
    if (body.length > TEXT_PART_MAX) throw bad('Phần dữ liệu quá lớn.', 413);
    if (!Number.isInteger(i) || !Number.isInteger(n) || n < 1 || n > TEXT_PARTS_MAX || i < 0 || i >= n) throw bad('Số thứ tự phần không hợp lệ.');
    const sha = await gh.createBlob(body);
    return { ok: true, sha, size: body.length, receipt: mc.receipt(uid, id, `${p}#${i}`, sha, body.length) };
}
async function finishText(uid, lang, b) {
    assertLang(lang);
    const p = filePath(uid, lang, b.dir, b.file), id = upId(b.uploadId);
    const parts = Array.isArray(b.parts) ? b.parts : [];
    if (!parts.length || parts.length > TEXT_PARTS_MAX) throw bad('Số phần không hợp lệ.');
    const max = maxBytesOf(lang);
    let total = 0; const bufs = [];
    for (let i = 0; i < parts.length; i++) {
        const x = parts[i] || {};
        if (Number(x.i) !== i) throw bad('Các phần phải đủ và đúng thứ tự.');
        if (!mc.verifyReceipt(x.receipt, uid, id, `${p}#${i}`, String(x.sha), Number(x.size))) throw bad('Biên nhận phần ' + (i + 1) + ' không hợp lệ.', 403);
        total += Number(x.size);
        if (total > max) throw bad('File quá lớn (tối đa ' + Math.round(max / 1048576) + 'MB)');
        const buf = await gh.getBlobBuffer(String(x.sha));
        if (!buf || buf.length !== Number(x.size)) throw bad('Không đọc lại được phần ' + (i + 1) + ' trên GitHub — hãy lưu lại.');
        bufs.push(buf);
    }
    await writeFile(uid, lang, b.dir || '', b.file, Buffer.concat(bufs).toString('utf8'));
    return { ok: true, size: total };
}
// ---- TẢI FILE VĂN BẢN LÊN (cpp, txt, h, hpp, asm, html, css, js...) từ máy người dùng vào thư mục hiện tại.
// Trùng tên file → GHI ĐÈ bản cũ. Văn bản luôn nằm ở repo chính (githubPool.keepsInMain). Tất cả file của 1 yêu cầu gom vào 1 commit.
// files: [{ name, content }] — trả { saved:[tên], overwritten:[tên], skipped:[{name,reason}] }. File lỗi chỉ bị bỏ qua, không làm hỏng cả lô.
const UPLOAD_MAX_FILES = 40;
async function saveUploads(uid, lang, dir, files) {
    const cfg = assertLang(lang);
    const segs = cleanDir(dir);
    if (!Array.isArray(files) || !files.length) throw bad('Chưa chọn file nào');
    if (files.length > UPLOAD_MAX_FILES) throw bad(`Mỗi lần tải lên tối đa ${UPLOAD_MAX_FILES} file`);
    const max = maxBytesOf(lang);
    const out = { saved: [], overwritten: [], skipped: [] };
    const existing = new Set((await list(uid, lang, segs.join('/'))).files);
    const picked = new Map();                 // tên đã chuẩn hoá → Buffer (trùng tên trong cùng lô: file sau đè file trước)
    for (const f of files) {
        const raw = String((f && f.name) || '').slice(0, 120);
        try {
            if (!/\.[A-Za-z0-9]+$/.test(raw)) throw bad('thiếu đuôi file (' + cfg.exts.map((e) => '.' + e).join(', ') + ')');
            const name = cleanFileName(lang, raw);
            if (lang === 'cisco' && /\.(pkt|pka)$/i.test(name)) throw bad('Dùng nút tải .pkt / .pka lên');
            if (typeof f.content !== 'string') throw bad('nội dung không phải văn bản');
            if (f.content.includes('\u0000')) throw bad('không phải file văn bản');
            const text = displayText(name, f.content);
            const size = Buffer.byteLength(text);
            if (size > max) throw bad('quá lớn (tối đa ' + (max >= 1048576 ? (max / 1048576) + 'MB' : Math.round(max / 1024) + 'KB') + ')');
            picked.set(name, Buffer.from(text, 'utf8'));
        } catch (e) { out.skipped.push({ name: raw, reason: e.message }); }
    }
    if (!picked.size) return out;
    const prefix = [root(uid, lang), ...segs].join('/');
    const changes = [...picked].map(([name, content]) => ({ path: `${prefix}/${name}`, content }));
    if (typeof gh.commitFiles === 'function') await gh.commitFiles(changes, `code: upload ${changes.length} file${segs.length ? ' → ' + segs.join('/') : ''}`);
    else for (const c of changes) await gh.writeBinaryFile(c.path, c.content, `code: upload ${c.path.split('/').pop()}`);
    for (const name of picked.keys()) { out.saved.push(name); if (existing.has(name)) out.overwritten.push(name); }
    return out;
}
async function removeFile(uid, lang, dir, name) {
    return gh.deleteFile(filePath(uid, lang, dir, name, true), 'code: delete file');
}
async function removeFolder(uid, lang, dir) {
    const segs = cleanDir(dir);
    if (!segs.length) throw bad('Không xoá được thư mục gốc');
    const prefix = [root(uid, lang), ...segs].join('/') + '/';
    const tree = await gh.getRepoTree({ force: true });
    const paths = [...tree.files.keys()].filter((p) => p.startsWith(prefix));
    const batch = typeof gh.commitFiles === 'function' && paths.length > 1;       // 1 commit cho cả thư mục (media m3u8 có hàng trăm đoạn)
    const max = batch ? 3000 : 100;
    if (paths.length > max) throw bad(`Thư mục quá nhiều file (>${max})`);
    if (batch) await gh.commitFiles(paths.map((p) => ({ path: p, remove: true })), 'code: delete folder');
    else for (const p of paths) await gh.deleteFile(p, 'code: delete folder');
    return paths.length;
}

/**
 * Đổi tên thư mục (đổi đoạn CUỐI của dir; vẫn cùng thư mục cha). 1 commit: chuyển mọi file (cả .keep, _media của HTML) sang đường dẫn mới
 * bằng sha blob có sẵn (không tải nội dung) rồi xoá đường dẫn cũ. Trả { dir: 'đường/dẫn/mới', moved: số file }.
 */
async function renameFolder(uid, lang, dir, newName) {
    assertLang(lang);
    const segs = cleanDir(dir);
    if (!segs.length) throw bad('Không đổi tên được thư mục gốc');
    const name = String(newName == null ? '' : newName).trim();
    if (!NAME_RE.test(name)) throw bad('Tên thư mục chỉ gồm chữ, số, "-", "_", ".", "," và dấu ngoặc ( ) (không bắt đầu/kết thúc bằng dấu chấm) (tối đa 60 ký tự)');
    if (name === MEDIA.HIDDEN_DIR) throw bad('Tên thư mục "' + MEDIA.HIDDEN_DIR + '" dành riêng cho hệ thống.');
    const old = segs[segs.length - 1];
    const next = [...segs.slice(0, -1), name];
    if (name === old) return { dir: segs.join('/'), moved: 0 };
    const from = [root(uid, lang), ...segs].join('/') + '/', to = [root(uid, lang), ...next].join('/') + '/';
    const tree = await gh.getRepoTree({ force: true });
    if (tree.truncated) throw bad('Repo quá lớn để đổi tên thư mục an toàn.');
    const paths = [...tree.files.keys()];
    if (paths.some((p) => p.startsWith(to))) throw bad('Đã có thư mục tên "' + name + '" ở đây — hãy chọn tên khác.');
    const mine = paths.filter((p) => p.startsWith(from));
    if (!mine.length) throw bad('Không tìm thấy thư mục', 404);
    if (mine.length > 3000) throw bad('Thư mục quá nhiều file (>3000)');
    const changes = [];
    for (const p of mine) { changes.push({ path: to + p.slice(from.length), sha: tree.files.get(p) }); changes.push({ path: p, remove: true }); }
    await gh.commitFiles(changes, `code: rename folder ${segs.join('/')} -> ${next.join('/')}`);
    return { dir: next.join('/'), moved: mine.length };
}

/** Đổi tên 1 file code (cùng thư mục). Không gõ đuôi thì giữ đuôi cũ. 1 commit, giữ nguyên nội dung (chuyển sha blob). */
async function renameFile(uid, lang, dir, oldName, newName) {
    assertLang(lang);
    const from = filePath(uid, lang, dir, oldName);
    let n = String(newName == null ? '' : newName).trim();
    const oldExt = from.split('.').pop();
    if (n && !/\.[A-Za-z0-9]+$/.test(n)) n += '.' + oldExt;
    const to = filePath(uid, lang, dir, n);
    if (lang === 'cisco' && (/\.(pkt|pka)$/i.test(from) || /\.(pkt|pka)$/i.test(to)) && from.split('.').pop() !== to.split('.').pop()) throw bad('Không đổi đuôi file Packet Tracer');
    if (to === from) return { file: to.split('/').pop(), moved: 0 };
    const tree = await gh.getRepoTree({ force: true });
    if (!tree.files.has(from)) throw bad('Không tìm thấy file', 404);
    if (tree.files.has(to)) throw bad('Đã có file tên "' + to.split('/').pop() + '" ở đây — hãy chọn tên khác.');
    await gh.commitFiles([{ path: to, sha: tree.files.get(from) }, { path: from, remove: true }], `code: rename ${from.split('/').slice(1).join('/')} -> ${to.split('/').pop()}`);
    return { file: to.split('/').pop(), moved: 1 };
}

// các file .txt (hoặc đuôi cho phép khác .runExt) cùng thư mục → nạp vào thư mục chạy để freopen
// opt.cppNames: các file .cpp (làm file dữ liệu, vd freopen("input1.cpp")) mà code có nhắc tới → cũng nạp (runner đổi sang .txt)
async function siblingTextFiles(uid, lang, dir, opt = {}) {
    const cfg = assertLang(lang);
    const { files } = await list(uid, lang, dir);
    const want = new Set((opt.cppNames || []).map((n) => String(n).toLowerCase()));
    const skip = String(opt.exclude || '').toLowerCase();
    const txt = files.filter((f) => { const l = f.toLowerCase(); return l.endsWith('.txt') || (l.endsWith('.cpp') && l !== skip && want.has(l)); })
        .slice(0, LIMITS.MAX_FILES_PER_DIR_SYNC);
    if (!cfg.exts.includes('txt')) return [];
    const out = [];
    for (const f of txt) {
        const c = await readFile(uid, lang, dir, f);
        if (c !== null) out.push({ name: f, content: c.trim() === EMPTY_TXT_PLACEHOLDER.trim() ? '' : c });      // chỉ có dòng gợi ý → coi như file rỗng
    }
    return out;
}

// ---- file do chương trình ghi ra khi chạy code "xem trên mạng" (output.txt ...)
// Tự tạo trong {user_id}/codes/{lang}/tren-mang/ (thư mục tự có khi ghi file đầu tiên). Chỉ lưu file MỚI hoặc ĐÃ ĐỔI;
// trùng tên thì ghi đè bản cũ. Không bao giờ ném lỗi — trả {saved:[đường dẫn tương đối trong codes/lang], skipped:[{name,reason}]}.
async function saveOnlineOutputs(uid, lang, files) {
    const out = { saved: [], skipped: [] };
    const dir = LIMITS.ONLINE_OUT_DIR;
    if (!files || typeof files !== 'object') return out;
    let n = 0;
    for (const name of Object.keys(files)) {
        const f = files[name];
        if (!f || typeof f.content !== 'string' || !(f.isNew || f.changed)) continue;
        if (n >= LIMITS.ONLINE_OUT_MAX_FILES) { out.skipped.push({ name, reason: `quá ${LIMITS.ONLINE_OUT_MAX_FILES} file` }); continue; }
        try {
            const clean = cleanFileName(lang, name);
            await writeFile(uid, lang, dir, clean, f.content, { placeholder: false });
            out.saved.push(`${dir}/${clean}`); n++;
        } catch (e) { out.skipped.push({ name: String(name).slice(0, 80), reason: e.message }); }
    }
    return out;
}


// ---- DATABASE SQL (dạng CSV) — {user_id}/codes/sql-db/[thư-mục/...]/<tên-file-sql>/{_schema.json, <bảng>.csv ...}
// Mỗi file .sql có 1 database riêng; mỗi bảng 1 file CSV (mở được bằng Excel); _schema.json giữ cấu trúc (kiểu cột, khoá, index, view, rowid) để khôi phục đúng.
// Đây là NƠI DUY NHẤT lưu database (trình duyệt không giữ bản tạm). Lịch sử chạy (result/sql) là chuyện riêng, không bị ảnh hưởng.
const DB_ROOT = 'codes/sql-db', DB_SCHEMA = '_schema.json';
const DB_TABLE_FILE_RE = /^[A-Za-z0-9_\-]{1,80}\.csv$/, DB_MAX_TABLES = 100, DB_MAX_BYTES = 4 * 1024 * 1024;
function dbFolder(uid, dir, file) {
    const segs = cleanDir(dir);
    const name = cleanFileName('sql', file), stem = name.slice(0, name.lastIndexOf('.'));
    return { segs, name, stem, path: [uid, DB_ROOT, ...segs, stem].join('/') };
}
function dbChildren(tree, folder) {          // các file nằm TRỰC TIẾP trong thư mục database (không tính database lồng bên trong)
    const prefix = folder + '/', out = [];
    for (const [p] of tree.files) {
        if (!p.startsWith(prefix)) continue;
        const rest = p.slice(prefix.length);
        if (rest.includes('/')) continue;
        if (rest === DB_SCHEMA || DB_TABLE_FILE_RE.test(rest)) out.push(rest);
    }
    return out;
}
/** Link GitHub (tree) tới thư mục database — để biết database nằm ở đâu. */
function dbGithubUrl(uid, dir, file) {
    if (!ghCfg.owner || !ghCfg.repo) return null;
    const enc = (p) => String(p).split('/').map(encodeURIComponent).join('/');
    const f = dbFolder(uid, dir, file), r = repoOfDirSync(f.path);
    return `https://github.com/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}/tree/${enc(r.branch || 'main')}/${enc(f.path)}`;
}
/** Danh sách database của người dùng: [{ dir, file:'x.sql', path:'dir/x.sql', tables:[tên file csv], folder }] */
async function dbList(uid) {
    const prefix = `${uid}/${DB_ROOT}/`;
    const tree = await gh.getRepoTree();
    const out = [];
    for (const [p] of tree.files) {
        if (!p.startsWith(prefix) || !p.endsWith('/' + DB_SCHEMA)) continue;
        const folder = p.slice(0, -(DB_SCHEMA.length + 1));
        const segs = folder.slice(prefix.length).split('/');
        const stem = segs.pop();
        let dir = ''; try { dir = cleanDir(segs.join('/')).join('/'); cleanFileName('sql', stem + '.sql'); } catch (_) { continue; }
        const file = stem + '.sql';
        out.push({ dir, file, path: (dir ? dir + '/' : '') + file, tables: dbChildren(tree, folder).filter((x) => x !== DB_SCHEMA), githubUrl: dbGithubUrl(uid, dir, file) });
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
}
/** Đọc database của 1 file .sql → { exists, schema, csv:{ 'bang.csv': text } } */
async function dbRead(uid, dir, file) {
    const f = dbFolder(uid, dir, file);
    const tree = await gh.getRepoTree({ force: true });
    const names = dbChildren(tree, f.path);
    if (!names.includes(DB_SCHEMA)) return { exists: false, folder: f.path };
    const rd = gh.readBinaryFileLarge || gh.readBinaryFile;
    const bufs = await Promise.all(names.map((n) => rd(`${f.path}/${n}`)));
    let schema = null; const csv = {};
    names.forEach((n, i) => {
        const t = bufs[i] === null ? null : bufs[i].toString('utf8');
        if (n === DB_SCHEMA) { try { schema = JSON.parse(t); } catch (_) { schema = null; } } else if (t !== null) csv[n] = t;
    });
    if (!schema) return { exists: false, folder: f.path };
    return { exists: true, schema, csv, folder: f.path, githubUrl: dbGithubUrl(uid, dir, file) };
}
/** Ghi database (thay toàn bộ nội dung thư mục database bằng bản mới, 1 commit). schema = object, csv = { 'bang.csv': text }. Không có bảng/view nào → xoá thư mục database. */
async function dbWrite(uid, dir, file, schema, csv) {
    const f = dbFolder(uid, dir, file);
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) throw bad('Thiếu cấu trúc database');
    if (!csv || typeof csv !== 'object' || Array.isArray(csv)) throw bad('Thiếu dữ liệu bảng');
    const names = Object.keys(csv);
    if (names.length > DB_MAX_TABLES) throw bad(`Database tối đa ${DB_MAX_TABLES} bảng`);
    const changes = []; let total = 0;
    const schemaBuf = Buffer.from(JSON.stringify(schema), 'utf8'); total += schemaBuf.length;
    changes.push({ path: `${f.path}/${DB_SCHEMA}`, content: schemaBuf });
    for (const n of names) {
        if (!DB_TABLE_FILE_RE.test(n)) throw bad('Tên file bảng không hợp lệ: ' + String(n).slice(0, 40));
        if (typeof csv[n] !== 'string') throw bad('Dữ liệu bảng không hợp lệ');
        const buf = Buffer.from(csv[n], 'utf8'); total += buf.length;
        changes.push({ path: `${f.path}/${n}`, content: buf });
    }
    if (total > DB_MAX_BYTES) throw bad('Database quá lớn (tối đa ' + Math.round(DB_MAX_BYTES / 1048576) + 'MB)');
    const tree = await gh.getRepoTree({ force: true });
    const keep = new Set(changes.map((c) => c.path));
    for (const n of dbChildren(tree, f.path)) if (!keep.has(`${f.path}/${n}`)) changes.push({ path: `${f.path}/${n}`, remove: true });
    await gh.commitFiles(changes, `sql-db: save ${f.segs.concat(f.stem).join('/')}`);
    return { folder: f.path, tables: names.length };
}
/** Xoá database của 1 file .sql (chỉ các file của database, không đụng database khác). */
async function dbRemove(uid, dir, file) {
    const f = dbFolder(uid, dir, file);
    const tree = await gh.getRepoTree({ force: true });
    const names = dbChildren(tree, f.path);
    if (!names.length) throw bad('Không tìm thấy database', 404);
    await gh.commitFiles(names.map((n) => ({ path: `${f.path}/${n}`, remove: true })), `sql-db: delete ${f.segs.concat(f.stem).join('/')}`);
    return names.length;
}

// ---- kết quả chạy
async function saveResult(uid, lang, result) {
    assertLang(lang);
    let ts = Date.now();
    const tree = await gh.getRepoTree().catch(() => null);
    while (tree && tree.files.has(`${uid}/result/${lang}/${ts}.json`)) ts++;
    const p = `${uid}/result/${lang}/${ts}.json`;
    await gh.writeJsonFile(p, { timestamp: ts, ...result }, `code: result ${lang}`);
    return p;
}
async function listResults(uid, lang, limit = 30) {
    assertLang(lang);
    const prefix = `${uid}/result/${lang}/`;
    const tree = await gh.getRepoTree();
    return [...tree.files.keys()].filter((p) => p.startsWith(prefix) && p.endsWith('.json'))
        .map((p) => Number(p.slice(prefix.length, -5))).filter(Number.isFinite).sort((a, b) => b - a).slice(0, limit);
}
async function readResult(uid, lang, ts) {
    assertLang(lang);
    if (!/^\d{10,16}$/.test(String(ts))) throw bad('Mã kết quả không hợp lệ');
    return gh.readJsonFile(`${uid}/result/${lang}/${ts}.json`);
}

// Packet Tracer: giữ nguyên byte nhị phân, không chuyển UTF-8.
async function ciscoBinary(uid, dir, name, data) {
    const file = cleanFileName('cisco', name);
    if (!/\.(pkt|pka)$/i.test(file)) throw bad('Chỉ nhận .pkt hoặc .pka');
    const path = filePath(uid, 'cisco', dir, file);
    if (data === undefined) return (gh.readBinaryFileLarge || gh.readBinaryFile)(path);
    if (!Buffer.isBuffer(data) || !data.length || data.length > 3 * 1024 * 1024) throw bad('File phải từ 1 byte đến 3 MB');
    await gh.writeBinaryFile(path, data, 'cisco: upload ' + file);
    return file;
}

module.exports = {
    ciscoBinary,
    dbList, dbRead, dbWrite, dbRemove, dbGithubUrl,
    putTextPart, finishText, saveUploads, githubUrl, githubFolderUrl, displayText, renameFolder, renameFile, list, mkdir, readFile, writeFile, removeFile, removeFolder, siblingTextFiles, saveOnlineOutputs, saveResult, listResults, readResult, cleanDir, cleanFileName, tree };
