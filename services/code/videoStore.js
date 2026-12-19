// services/code/videoStore.js — VIDEO NHÚNG (link) trong thư mục "Lưu trữ file" + giới hạn xem: mật khẩu, nhóm, email.
// ⛔ Như fileStore.js: CẤM tự ghép 'data-rieng/' vào đường dẫn (hook data-rieng/prefix.js lo việc đó).
//
//   {uid}/codes/files/[thư-mục/...]/mnha-files.json   ← CÙNG sổ với file của thư mục, thêm 2 khoá:
//       videos: { <id>: { id, title, kind:'yt'|'embed', enc, ratio, pass?, acl?, createdAt, updatedAt, order } }
//       acl:    { emails:[…], groups:[<mã nhóm>…] }     ← giới hạn xem của CẢ THƯ MỤC (và thư mục con, lấy cái gần nhất)
//   {uid}/video-groups/index.json                      ← nhóm chia sẻ riêng của người dùng: { groups:[{ id, name, emails:[…] }] }
//
//   • `enc` = mc.wrapBytes(JSON {src, youtubeId, start}) — link video MÃ HOÁ 2 CHIỀU (cùng khoá chủ với file), mở json trên GitHub không thấy link.
//   • Mật khẩu thư mục = `pass` sẵn có của fileStore (đặt ở nút "Đặt mật khẩu chia sẻ") → áp luôn cho video. Mật khẩu RIÊNG của 1 video = `pass` trong mục video.
//   • THỨ TỰ KIỂM TRA (đúng yêu cầu): (1) mật khẩu thư mục → mật khẩu video  →  (2) quyền truy cập: thư mục/video KHÔNG đặt nhóm/email thì bỏ qua;
//     CÓ thì bắt đăng nhập ngay tại trang đó, đúng email (hoặc email nằm trong nhóm được chọn) mới xem, sai thì từ chối  →  (3) xem video.
//     Chủ thư mục luôn xem được. Nhóm: thêm email thoải mái (không cần email đã có tài khoản; đăng nhập rồi so khớp email).
'use strict';
const crypto = require('crypto');
const gh = require('../githubService');
const mc = require('./mediaCrypto');
const fs = require('./fileStore');
const embed = require('./videoEmbed');

const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const UID_RE = /^[A-Za-z0-9_\-]{1,64}$/;
const LIM = { VIDEOS: 200, TITLE: 150, EMAILS: 500, GROUPS: 100, GROUP_NAME: 80 };
const newId = () => crypto.randomBytes(6).toString('hex');
const normEmail = (e) => String(e || '').trim().toLowerCase();
const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,255}\.[^\s@<>"',;]{2,}$/;
const dirKey = (segs) => segs.join('/');
const secretOf = (b64) => JSON.parse(mc.unwrapBytes(b64).toString('utf8'));

// ---------------------------------------------------------------- email / nhóm
/** "a@x.com, b@y.com\nc@z.com" (hoặc mảng) → mảng email hợp lệ, chữ thường, không trùng. Báo lỗi nếu có mục không phải email. */
function parseEmails(input) {
    const list = Array.isArray(input) ? input : String(input == null ? '' : input).split(/[\s,;]+/);
    const out = [], seen = new Set(), badOnes = [];
    for (const raw of list) {
        const e = normEmail(raw);
        if (!e) continue;
        if (!EMAIL_RE.test(e) || e.length > 254) { badOnes.push(String(raw).slice(0, 60)); continue; }
        if (!seen.has(e)) { seen.add(e); out.push(e); }
    }
    if (badOnes.length) throw bad('Email không hợp lệ: ' + badOnes.slice(0, 5).join(', ') + (badOnes.length > 5 ? '…' : ''));
    if (out.length > LIM.EMAILS) throw bad(`Tối đa ${LIM.EMAILS} email mỗi lần.`);
    return out;
}
const groupsPath = (uid) => `${uid}/video-groups/index.json`;
const grpCache = new Map();                     // uid → { at, v } (giữ ngắn; mọi lần ghi nhóm xoá hết)
const GRP_TTL_MS = 15 * 1000;
async function readGroups(uid) {
    const hit = grpCache.get(uid);
    if (hit && Date.now() - hit.at < GRP_TTL_MS) return hit.v;
    const j = await gh.readJsonFile(groupsPath(uid)).catch(() => null);
    const v = j && Array.isArray(j.groups) ? j.groups.filter((g) => g && g.id) : [];
    grpCache.set(uid, { at: Date.now(), v });
    if (grpCache.size > 200) grpCache.delete(grpCache.keys().next().value);
    return v;
}
async function mutateGroups(uid, fn, message) {
    const p = groupsPath(uid);
    let last = null;
    for (let attempt = 0; attempt < 6; attempt++) {
        const cur = await gh.readJsonFileWithSha(p).catch(() => null);
        const list = cur && cur.data && Array.isArray(cur.data.groups) ? cur.data.groups : [];
        const next = (await fn(list)) || list;
        try {
            await gh.writeJsonFileIfSha(p, { v: 1, groups: next }, cur ? cur.sha : null, message);
            grpCache.delete(uid);
            return next;
        } catch (e) {
            last = e;
            if (e.name === 'HttpError' || e.code !== 'SHA_CONFLICT') throw e;
            await new Promise((ok) => setTimeout(ok, 200 * (attempt + 1)));
        }
    }
    throw last || bad('Không ghi được nhóm (xung đột).', 409);
}
const groupView = (g) => ({ id: g.id, name: g.name, emails: g.emails || [], updatedAt: g.updatedAt || null });
async function listGroups(uid) { return (await readGroups(String(uid))).map(groupView).sort((a, b) => a.name.localeCompare(b.name, 'vi')); }
function cleanGroupName(n) {
    const name = String(n == null ? '' : n).normalize('NFC').replace(/[\u0000-\u001f<>]/g, '').trim();
    if (!name || name.length > LIM.GROUP_NAME) throw bad(`Tên nhóm dài 1–${LIM.GROUP_NAME} ký tự.`);
    return name;
}
/** Tạo (không có id) hoặc sửa nhóm. emails: chuỗi / mảng — thêm bao nhiêu cũng được (tối đa LIM.EMAILS). */
async function saveGroup(uid, { id, name, emails }) {
    uid = String(uid);
    const nm = cleanGroupName(name), list = parseEmails(emails), now = new Date().toISOString();
    let out = null;
    await mutateGroups(uid, (groups) => {
        const g = id ? groups.find((x) => x.id === String(id)) : null;
        if (id && !g) throw bad('Không tìm thấy nhóm.', 404);
        if (groups.some((x) => x !== g && x.name.toLowerCase() === nm.toLowerCase())) throw bad('Đã có nhóm trùng tên.');
        if (g) { g.name = nm; g.emails = list; g.updatedAt = now; out = g; }
        else {
            if (groups.length >= LIM.GROUPS) throw bad(`Tối đa ${LIM.GROUPS} nhóm.`);
            out = { id: newId(), name: nm, emails: list, createdAt: now, updatedAt: now }; groups.push(out);
        }
        return groups;
    }, `video: ${id ? 'sửa' : 'tạo'} nhóm chia sẻ ${nm}`);
    return groupView(out);
}
/** Xoá nhóm; các thư mục / video đang dùng nhóm này tự không còn ai xem qua nhóm đó (mã nhóm mồ côi bị bỏ qua khi kiểm tra). */
async function deleteGroup(uid, id) {
    uid = String(uid);
    let found = false;
    await mutateGroups(uid, (groups) => { const n = groups.filter((g) => g.id !== String(id)); found = n.length !== groups.length; return n; }, 'video: xoá nhóm chia sẻ');
    if (!found) throw bad('Không tìm thấy nhóm.', 404);
    return { ok: true };
}

// ---------------------------------------------------------------- giới hạn truy cập (acl)
const aclSize = (a) => (a ? (a.emails || []).length + (a.groups || []).length : 0);
async function cleanAcl(uid, input) {
    const emails = parseEmails(input && input.emails);
    const want = [...new Set((Array.isArray(input && input.groups) ? input.groups : []).map(String))];
    const have = new Set((await readGroups(uid)).map((g) => g.id));
    const groups = want.filter((g) => have.has(g));
    if (groups.length !== want.length) throw bad('Có nhóm không còn tồn tại — hãy tải lại trang.');
    return { emails, groups };
}
/** acl của thư mục (gần nhất trong chuỗi con → cha → gốc; chỉ tính acl có người). → { at, acl } | null */
async function effectiveAcl(uid, segs) {
    for (let k = segs.length; k >= 0; k--) {
        const m = await fs.readManifest(uid, segs.slice(0, k));
        if (aclSize(m.acl)) return { at: dirKey(segs.slice(0, k)), acl: m.acl };
    }
    return null;
}
async function emailAllowed(uid, acl, email) {
    const e = normEmail(email);
    if (!e || !acl) return false;
    if ((acl.emails || []).includes(e)) return true;
    const ids = acl.groups || [];
    if (!ids.length) return false;
    const groups = await readGroups(uid);
    return groups.some((g) => ids.includes(g.id) && (g.emails || []).includes(e));
}

// ---------------------------------------------------------------- video trong thư mục
const segsOf = (dir) => fs.cleanDir(dir);
function cleanTitle(t) {
    const n = embed.cleanTitle(String(t == null ? '' : t).normalize('NFC'));
    return n;
}
function entryView(e) {
    return {
        id: e.id, title: e.title || '', public: e.public === true, kind: e.kind, host: e.host || '', hasPass: !!(e.pass && e.pass.h), acl: e.acl ? { emails: e.acl.emails || [], groups: e.acl.groups || [] } : null,
        createdAt: e.createdAt || null, updatedAt: e.updatedAt || null, order: e.order || 0
    };
}
const sorted = (m) => Object.values(m.videos || {}).filter((e) => e && e.id).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.createdAt).localeCompare(String(b.createdAt)));

/** Danh sách video + giới hạn của thư mục (cho chủ, KHÔNG có link video). */
async function listFolder(uid, dir) {
    uid = String(uid);
    const segs = segsOf(dir), m = await fs.readManifest(uid, segs);
    return { dir: dirKey(segs), videos: sorted(m).map(entryView), acl: m.acl ? { emails: m.acl.emails || [], groups: m.acl.groups || [] } : null, hasPass: !!(m.pass && m.pass.h), groups: await listGroups(uid) };
}
function buildSecret(p) { return mc.wrapBytes(Buffer.from(JSON.stringify({ src: p.src, youtubeId: p.youtubeId || null, start: p.start || 0 }), 'utf8')); }

async function addVideo(uid, dir, { title, link }) {
    uid = String(uid);
    const segs = segsOf(dir), p = embed.parse(link);
    if (!p.ok) throw bad(p.error);
    const now = new Date().toISOString(), id = newId();
    let created = null;
    await fs.mutateManifest(uid, segs, (m) => {
        m.videos = m.videos && typeof m.videos === 'object' ? m.videos : {};
        if (Object.keys(m.videos).length >= LIM.VIDEOS) throw bad(`Mỗi thư mục tối đa ${LIM.VIDEOS} video.`);
        const order = sorted(m).reduce((mx, e) => Math.max(mx, e.order || 0), 0) + 1;
        created = { id, title: cleanTitle(title) || p.title || `Video ${Object.keys(m.videos).length + 1}`, kind: p.kind, host: p.host, enc: buildSecret(p), ratio: p.ratio, order, createdAt: now, updatedAt: now };
        m.videos[id] = created;
        return m;
    }, `video: thêm ${id} vào ${dirKey(segs) || '(gốc)'}`);
    return entryView(created);
}
/** Sửa video: title, link (đổi link), password (đặt/đổi; '' hoặc removePassword → xoá), acl ({emails,groups} hoặc null → bỏ), moveTo ('up'|'down'). */
async function updateVideo(uid, dir, id, b) {
    uid = String(uid);
    const segs = segsOf(dir);
    let parsed = null, aclNew;
    if (b.link != null && String(b.link).trim()) { parsed = embed.parse(b.link); if (!parsed.ok) throw bad(parsed.error); }
    if (b.acl !== undefined) aclNew = b.acl === null ? null : await cleanAcl(uid, b.acl);
    let pw = null;
    if (typeof b.password === 'string' && b.password) {
        if (b.password.length < fs.PASS_MIN || b.password.length > fs.PASS_MAX) throw bad(`Mật khẩu dài ${fs.PASS_MIN}–${fs.PASS_MAX} ký tự.`);
        pw = b.password;
    }
    let out = null;
    await fs.mutateManifest(uid, segs, (m) => {
        const e = m.videos && m.videos[String(id)];
        if (!e) throw bad('Không tìm thấy video.', 404);
        if (b.title != null) { const t = cleanTitle(b.title); if (!t) throw bad('Tên video không được để trống.'); e.title = t; }
        if (parsed) { e.kind = parsed.kind; e.host = parsed.host; e.enc = buildSecret(parsed); e.ratio = parsed.ratio; }
        if (typeof b.public === 'boolean') { if (b.public) e.public = true; else delete e.public; }
        if (pw) { const salt = crypto.randomBytes(16).toString('hex'); e.pass = { s: salt, h: fs.scryptHex(pw, salt), v: crypto.randomBytes(6).toString('hex') }; }
        else if (b.removePassword === true) delete e.pass;
        if (aclNew !== undefined) { if (aclNew && aclSize(aclNew)) e.acl = aclNew; else delete e.acl; }
        if (b.move === 'up' || b.move === 'down') {
            const list = sorted(m), at = list.findIndex((x) => x.id === e.id), to = b.move === 'up' ? at - 1 : at + 1;
            if (to >= 0 && to < list.length) { list.splice(to, 0, list.splice(at, 1)[0]); list.forEach((x, i) => { x.order = i + 1; }); }
        }
        e.updatedAt = new Date().toISOString();
        out = e;
        return m;
    }, `video: sửa ${id}`);
    return entryView(out);
}
async function removeVideo(uid, dir, id) {
    uid = String(uid);
    const segs = segsOf(dir);
    let found = false;
    await fs.mutateManifest(uid, segs, (m) => { if (m.videos && m.videos[String(id)]) { delete m.videos[String(id)]; found = true; } return m; }, `video: xoá ${id}`);
    if (!found) throw bad('Không tìm thấy video.', 404);
    return { ok: true };
}
/** Giới hạn xem của CẢ THƯ MỤC: { emails, groups } hoặc null để bỏ. (Mật khẩu thư mục đặt ở nút sẵn có.) */
async function setFolderAcl(uid, dir, input) {
    uid = String(uid);
    const segs = segsOf(dir), acl = input == null ? null : await cleanAcl(uid, input);
    await fs.mutateManifest(uid, segs, (m) => { if (acl && aclSize(acl)) m.acl = acl; else delete m.acl; return m; }, `video: ${acl && aclSize(acl) ? 'đặt' : 'bỏ'} giới hạn xem thư mục ${dirKey(segs) || '(gốc)'}`);
    return { ok: true, acl: acl && aclSize(acl) ? acl : null };
}

/**
 * Video đã được CHIA SẺ chưa? Giống file ảnh: mặc định RIÊNG TƯ (chỉ chủ xem); bấm "Công khai" (hoặc đặt nhóm/email cho video / thư mục) thì người khác mới mở được link.
 * Riêng tư → /v báo 404 chung (không lộ có video hay không).
 */
async function isShared(uid, segs, entry) {
    if (!entry) return false;
    if (entry.public === true || aclSize(entry.acl)) return true;
    return !!(await effectiveAcl(uid, segs));
}
async function sharedEntries(f, isOwner) {
    if (isOwner) return f.entries;
    const out = [];
    for (const e of f.entries) if (await isShared(f.uid, f.segs, e)) out.push(e);
    return out;
}

// ---------------------------------------------------------------- KIỂM QUYỀN XEM
const vAt = (segs, id) => `v|${dirKey(segs)}|${id}`;
const videoCookieName = (uid, segs, id) => 'vpw_' + crypto.createHash('sha1').update(String(uid) + '|' + vAt(segs, id)).digest('hex').slice(0, 12);

/**
 * Trạng thái xem của (thư mục [, video]) cho người đang mở trang. Không ném lỗi 404 ở đây — nơi gọi tự xử lý.
 *  → { state:'ok' } | { state:'password', scope:'folder'|'video', at } | { state:'login' } | { state:'denied', email }
 * viewer = { uid (id người xem hoặc ''), email, cookies } — chủ thư mục (viewer.uid === uid) luôn 'ok'.
 */
async function access(uid, segs, entry, viewer) {
    uid = String(uid);
    if (viewer && viewer.uid && String(viewer.uid) === uid) return { state: 'ok', owner: true };
    const cookies = (viewer && viewer.cookies) || {};
    // (1) mật khẩu: thư mục trước, rồi video
    const fa = await fs.publicAccess(uid, dirKey(segs), cookies);
    if (fa.locked) return { state: 'password', scope: 'folder', at: fa.at };
    const pass = await entryPassState(uid, segs, entry, cookies);
    if (pass) return pass;
    // (2) quyền truy cập: không đặt thì bỏ qua
    return aclState(uid, segs, entry, viewer, true);
}
async function entryPassState(uid, segs, entry, cookies) {
    if (!entry || !entry.pass || !entry.pass.h) return null;
    const tok = cookies[videoCookieName(uid, segs, entry.id)];
    if (tok && fs.verifyAccessToken(tok, uid, vAt(segs, entry.id), entry.pass.v)) return null;
    return { state: 'password', scope: 'video', at: entry.id };
}
async function aclState(uid, segs, entry, viewer, withFolder) {
    const need = [];
    if (withFolder) { const fa = await effectiveAcl(uid, segs); if (fa) need.push(fa.acl); }
    if (entry && aclSize(entry.acl)) need.push(entry.acl);
    if (!need.length) return { state: 'ok' };
    if (!viewer || !viewer.uid) return { state: 'login' };
    for (const a of need) if (!(await emailAllowed(uid, a, viewer.email))) return { state: 'denied', email: normEmail(viewer.email) };
    return { state: 'ok' };
}
/** Chỉ phần RIÊNG của video (mật khẩu + acl của video) — dùng khi đã qua cổng thư mục, để đánh dấu từng video trong danh sách. */
async function entryAccess(uid, segs, entry, viewer) {
    uid = String(uid);
    if (viewer && viewer.uid && String(viewer.uid) === uid) return { state: 'ok', owner: true };
    const p = await entryPassState(uid, segs, entry, (viewer && viewer.cookies) || {});
    if (p) return p;
    return aclState(uid, segs, entry, viewer, false);
}

/** Đúng mật khẩu video → { name, token, maxAge }; sai → null. */
function unlockVideo(uid, segs, entry, password) {
    if (!entry || !entry.pass) return { name: null, token: null };
    const got = Buffer.from(fs.scryptHex(String(password || '').slice(0, fs.PASS_MAX), entry.pass.s), 'hex'), want = Buffer.from(entry.pass.h, 'hex');
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
    return { name: videoCookieName(uid, segs, entry.id), token: fs.signAccess(uid, vAt(segs, entry.id), entry.pass.v), maxAge: fs.ACCESS_TTL_MS };
}

// ---------------------------------------------------------------- đọc cho trang xem
/** Thư mục + các video (đã sắp) để dựng trang xem; chưa kiểm quyền. Không có thư mục / không có video → 404 chung. */
async function load(uid, dir) {
    const id = String(uid || '');
    const nf = () => bad('Không tìm thấy thư mục video.', 404);
    if (!UID_RE.test(id)) throw nf();
    let segs; try { segs = segsOf(dir); } catch (_) { throw nf(); }
    const m = await fs.readManifest(id, segs);
    const list = sorted(m);
    return { uid: id, segs, dir: dirKey(segs), name: segs[segs.length - 1] || 'Lưu trữ file', entries: list };
}
/** Mở bí mật của video (link nhúng) — CHỈ gọi sau khi access() = ok. */
function open(entry) {
    try { return Object.assign({ ok: true }, secretOf(entry.enc)); } catch (e) { return { ok: false, error: e.message }; }
}

// mã thư mục dùng trong URL của trình phát (/v/play/<fid>/<video>): `${uid}~${base64url(dir)}`
const fidOf = (uid, dir) => `${uid}~${dir ? Buffer.from(dir, 'utf8').toString('base64url') : '_'}`;
function parseFid(fid) {
    const s = String(fid || ''), i = s.indexOf('~');
    if (i < 1 || s.length > 600) return null;
    const uid = s.slice(0, i), rest = s.slice(i + 1);
    if (!UID_RE.test(uid) || !/^[A-Za-z0-9_-]*$/.test(rest)) return null;
    return { uid, dir: rest === '_' ? '' : Buffer.from(rest, 'base64url').toString('utf8') };
}

module.exports = {
    parseEmails, listGroups, saveGroup, deleteGroup, listFolder, addVideo, updateVideo, removeVideo, setFolderAcl,
    isShared, sharedEntries, access, entryAccess, unlockVideo, load, open, fidOf, parseFid, emailAllowed, effectiveAcl, videoCookieName, LIM
};
