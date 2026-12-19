// controllers/video.controller.js — VIDEO NHÚNG (link) trong thư mục "Lưu trữ file". Xem services/code/videoStore.js.
//   Chủ (đăng nhập, /code/videos/…):  GET list?dir= · POST add · POST update · POST delete · POST folder-acl · GET groups · POST groups/save · POST groups/delete
//   Người xem (/v, gắn SAU session để biết ai đang đăng nhập):
//        GET  /v?u=&d=[&v=]        trang xem: mật khẩu → (đăng nhập + đúng email/nhóm nếu thư mục đặt) → trình phát (chép từ luyen-thi-cntt-utc-mnha)
//        POST /v/unlock            nhập mật khẩu thư mục / video
//        GET  /v/play/:fid/:item   trình phát YouTube xin mã video khi bấm ▶ (cùng cổng kiểm quyền, no-store)
'use strict';
const store = require('../services/code/videoStore');
const fileStore = require('../services/code/fileStore');
const keyService = require('../services/code/keyService');

const uidOf = (req) => String(req.user._id);
const IFRAME_ALLOW = 'accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';
const IFRAME_REFERRER = 'strict-origin-when-cross-origin';
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
        const status = e.status || (e.code === 'SHA_CONFLICT' ? 409 : 500);
        if (status === 500) console.error('[video]', e);
        res.set('Cache-Control', 'no-store').status(status).json({ error: e.message });
    }
};

// ---------------------------------------------------------------- chủ thư mục
exports.list = wrap(async (req, res) => res.set('Cache-Control', 'no-store').json({ ok: true, ...(await store.listFolder(uidOf(req), req.query.dir || '')) }));
exports.add = wrap(async (req, res) => { const b = req.body || {}; res.json({ ok: true, video: await store.addVideo(uidOf(req), b.dir || '', b) }); });
exports.update = wrap(async (req, res) => { const b = req.body || {}; res.json({ ok: true, video: await store.updateVideo(uidOf(req), b.dir || '', b.id, b) }); });
exports.remove = wrap(async (req, res) => { const b = req.body || {}; res.json(await store.removeVideo(uidOf(req), b.dir || '', b.id)); });
exports.folderAcl = wrap(async (req, res) => { const b = req.body || {}; res.json(await store.setFolderAcl(uidOf(req), b.dir || '', b.clear === true ? null : b.acl)); });
exports.groups = wrap(async (req, res) => res.set('Cache-Control', 'no-store').json({ ok: true, groups: await store.listGroups(uidOf(req)) }));
exports.saveGroup = wrap(async (req, res) => res.json({ ok: true, group: await store.saveGroup(uidOf(req), req.body || {}) }));
exports.deleteGroup = wrap(async (req, res) => res.json(await store.deleteGroup(uidOf(req), (req.body || {}).id)));

// ---------------------------------------------------------------- người xem
const viewerOf = (req) => ({ uid: req.user ? String(req.user._id) : '', email: req.user ? req.user.email : '', cookies: req.cookies || {} });
const viewerIp = (req) => String(req.ip || (req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim();
const setCookie = (res, r) => { if (r && r.token) res.cookie(r.name, r.token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: r.maxAge, path: '/' }); };
const self = (u, d, v) => '/v?' + new URLSearchParams({ u, d, ...(v ? { v } : {}) }).toString();
const notFound = (req, res, msg) => res.status(404).render('error', { title: 'Không tìm thấy', message: msg || 'Không tìm thấy thư mục video hoặc link không còn hiệu lực.', statusCode: 404, stack: null, user: req.user });

/** Một phần tử video cho trang xem (KHÔNG chứa link nếu là YouTube dùng trình phát riêng — link chỉ trả khi bấm ▶ ở /v/play). */
function itemOf(entry, n, secret) {
    const base = { n, id: entry.id, title: entry.title || '' };
    if (!secret.ok) return Object.assign(base, { error: 'Không giải mã được video này (kiểm tra khoá mã hoá của web).' });
    const frameTitle = entry.title || `Video ${n}`;
    if (secret.youtubeId) return Object.assign(base, { player: 'yt', ratio: entry.ratio || 16 / 9, frameTitle });
    return Object.assign(base, { src: secret.src, ratio: entry.ratio || 16 / 9, frameTitle });
}

exports.watch = async (req, res) => {
    try {
        const u = String(req.query.u || ''), d = String(req.query.d || ''), only = req.query.v ? String(req.query.v) : '';
        res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
        let f;
        try { f = await store.load(u, d); } catch (e) { if (e.status === 404 || e.status === 400) return notFound(req, res); throw e; }
        const viewer = viewerOf(req);
        const isOwner = !!viewer.uid && viewer.uid === f.uid;
        const shared = await store.sharedEntries(f, isOwner);               // người khác chỉ thấy video đã Công khai / đã chia sẻ riêng
        const solo = only ? shared.find((e) => e.id === only) : null;
        if (only && !solo) return notFound(req, res);
        if (!only && !shared.length) return notFound(req, res, 'Thư mục này chưa có video nào được chia sẻ.');
        const gate = await store.access(f.uid, f.segs, solo, viewer);
        const ctx = { title: f.name, user: req.user, u, d, v: only, next: self(u, d, only), folderName: f.name, vd: null, vdJson: '', solo: false, canBack: false, backHref: '' };
        if (gate.state !== 'ok') return res.status(gate.state === 'password' ? 401 : gate.state === 'denied' ? 403 : 200).render('video/watch', { ...ctx, state: gate.state, scope: gate.scope || '', email: gate.email || '', error: req.query.err ? 'Sai mật khẩu.' : '' });

        const list = solo ? [solo] : shared;
        const items = [];
        for (let i = 0; i < list.length; i++) {
            const e = list[i];
            const own = solo ? { state: 'ok' } : await store.entryAccess(f.uid, f.segs, e, viewer);        // đã qua cổng thư mục; còn mật khẩu / nhóm RIÊNG của video
            if (own.state !== 'ok') {
                const why = own.state === 'password' ? '🔒 Video này có mật khẩu riêng.' : own.state === 'login' ? '🔒 Video này chỉ dành cho người được chia sẻ — cần đăng nhập.' : '⛔ Tài khoản của bạn không có quyền xem video này.';
                items.push({ n: i + 1, id: e.id, title: e.title || '', error: why, href: own.state === 'denied' ? '' : self(u, d, e.id), hrefText: own.state === 'password' ? 'Nhập mật khẩu' : 'Đăng nhập' });
                continue;
            }
            items.push(itemOf(e, i + 1, store.open(e)));
        }
        const owner = !!gate.owner;
        const vd = {
            id: store.fidOf(f.uid, f.dir), base: '/v', home: '/', title: solo ? (solo.title || f.name) : f.name, description: solo ? f.name : '',
            subject: { id: '', name: f.name }, siblings: [], videos: items, iframeAllow: IFRAME_ALLOW, iframeReferrer: IFRAME_REFERRER,
            email: req.user ? String(req.user.email || '') : '', ip: viewerIp(req), admin: owner
        };
        res.render('video/watch', { ...ctx, state: 'ok', vdJson: json(vd), vd, solo: !!solo, backHref: solo ? self(u, d, '') : '', canBack: !!solo });
    } catch (e) {
        console.error('[video.watch]', e);
        res.status(500).render('error', { title: 'Lỗi', message: 'Không tải được video.', statusCode: 500, stack: null, user: req.user });
    }
};

exports.unlock = async (req, res) => {
    const b = req.body || {}, u = String(b.u || ''), d = String(b.d || ''), v = b.v ? String(b.v) : '';
    const back = (err) => res.redirect(303, self(u, d, v) + (err ? '&err=1' : ''));
    try {
        keyService.throttle('v-unlock:' + (req.ip || 'x'), 30);
        const f = await store.load(u, d);
        const solo = v ? f.entries.find((e) => e.id === v) : null;
        if (v && !(solo && await store.isShared(f.uid, f.segs, solo))) return back(false);
        const gate = await store.access(f.uid, f.segs, solo, viewerOf(req));
        if (gate.state !== 'password') return back(false);
        let r;
        if (gate.scope === 'folder') r = await fileStore.unlock(f.uid, f.dir, b.password);
        else r = store.unlockVideo(f.uid, f.segs, solo, b.password);
        if (!r) return back(true);
        setCookie(res, r);
        return back(false);
    } catch (e) { return e.status === 429 ? res.status(429).type('text/plain').send('Thử quá nhiều lần — hãy đợi một lúc.') : back(true); }
};

/** Trình phát riêng: trả mã YouTube của 1 video, chỉ khi người đủ quyền bấm ▶ (không nằm trong HTML của trang). */
exports.play = async (req, res) => {
    const fail = (status, message) => res.set('Cache-Control', 'private, no-store').status(status).json({ success: false, message });
    try {
        const site = req.get ? req.get('sec-fetch-site') : '';
        if (site && site !== 'same-origin' && site !== 'same-site') return fail(403, 'Yêu cầu không hợp lệ.');
        keyService.throttle('v-play:' + (req.ip || 'x'), 600);
        const p = store.parseFid(req.params.fid);
        if (!p) return fail(404, 'Không tìm thấy video.');
        let f;
        try { f = await store.load(p.uid, p.dir); } catch (_) { return fail(404, 'Không tìm thấy video.'); }
        const entry = f.entries.find((e) => e.id === req.params.item);
        const me = viewerOf(req);
        if (!entry || !((me.uid && me.uid === f.uid) || (await store.isShared(f.uid, f.segs, entry)))) return fail(404, 'Không tìm thấy video.');
        const gate = await store.access(f.uid, f.segs, entry, viewerOf(req));
        if (gate.state !== 'ok') return fail(403, gate.state === 'login' ? 'Cần đăng nhập để xem video này.' : gate.state === 'password' ? 'Video cần mật khẩu — hãy tải lại trang và nhập mật khẩu.' : 'Tài khoản của bạn không có quyền xem video này.');
        const s = store.open(entry);
        if (!s.ok || !s.youtubeId) return fail(404, 'Video này không dùng trình phát riêng.');
        res.set('Cache-Control', 'private, no-store');
        return res.json({ success: true, id: s.youtubeId, start: s.start || 0, email: req.user ? String(req.user.email || '') : '', ip: viewerIp(req) });
    } catch (e) { return fail(e.status === 429 ? 429 : 500, 'Không tải được video.'); }
};
