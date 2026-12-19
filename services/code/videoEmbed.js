// services/code/videoEmbed.js — đọc + KIỂM TRA link video hoặc mã nhúng <iframe> do chủ thư mục dán vào (video nhúng trong "Lưu trữ file").
// Dựa trên services/videoEmbedService.js của luyen-thi-cntt-utc-mnha (cùng luật: đúng 1 thẻ iframe, https, không srcdoc/onload, không IP/localhost),
// thêm: dán THẲNG LINK (YouTube watch/youtu.be/shorts/live/embed, Vimeo, Google Drive, link https bất kỳ) → tự đổi sang địa chỉ nhúng.
// Trả { ok, kind:'yt'|'embed', src, ratio, title, youtubeId, start, host } hoặc { ok:false, error }.
'use strict';

const LIMITS = { MAX_INPUT: 4000, MAX_TITLE: 150 };

function blockedHosts() {
    return String(process.env.VIDEO_BLOCK_HOSTS || '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z0-9.-]+$/.test(x));
}
/** host có được nhúng không (mặc định mọi host https, trừ IP trần / tên nội bộ / host bị chặn bằng VIDEO_BLOCK_HOSTS). */
function isAllowedSource(hostname) {
    const host = String(hostname || '').toLowerCase();
    if (!host || !host.includes('.')) return false;
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(':')) return false;
    return !blockedHosts().some((h) => host === h || host.endsWith('.' + h));
}

function decodeEntities(s) {
    return String(s || '').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#0*39;/g, "'").replace(/&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
}
function readAttrs(openTag) {
    const out = {};
    const body = openTag.replace(/^<iframe\b/i, '').replace(/\/?>$/, '');
    const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = re.exec(body))) {
        const k = m[1].toLowerCase();
        if (!(k in out)) out[k] = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
    }
    return out;
}
const cleanTitle = (t) => decodeEntities(t || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, LIMITS.MAX_TITLE);
const fail = (error) => ({ ok: false, error });

/** Từ URL đã kiểm tra → kết quả chuẩn (nhận ra YouTube video đơn để dùng trình phát riêng). */
function fromUrl(u, extra) {
    const host = u.hostname.toLowerCase();
    u.searchParams.delete('autoplay');
    u.hash = '';
    let youtubeId = null, start = 0;
    if (/^(www\.|m\.)?youtube(-nocookie)?\.com$/.test(host)) {
        const ym = /^\/embed\/([A-Za-z0-9_-]{11})\/?$/.exec(u.pathname);
        if (ym) { youtubeId = ym[1]; start = Math.max(0, Math.min(86400, parseInt(u.searchParams.get('start'), 10) || 0)); }
    }
    return Object.assign({ ok: true, kind: youtubeId ? 'yt' : 'embed', src: u.toString(), ratio: 16 / 9, title: '', youtubeId, start, host }, extra || {});
}
const secs = (t) => {            // "90", "1m30s", "1h2m3s"
    if (!t) return 0;
    if (/^\d+$/.test(t)) return Number(t);
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(t);
    return m ? (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)) : 0;
};

/** Link thường (không phải iframe) → địa chỉ nhúng. */
function parseUrl(text) {
    let raw = text.trim();
    if (/^\/\//.test(raw)) raw = 'https:' + raw;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = 'https://' + raw;           // "youtu.be/abc" → thêm https://
    let u;
    try { u = new URL(raw); } catch (_) { return fail('Link video không hợp lệ.'); }
    if (u.protocol !== 'https:') return fail('Chỉ nhận link https.');
    if (u.username || u.password) return fail('Link video không hợp lệ.');
    const host = u.hostname.toLowerCase();
    if (!isAllowedSource(host)) return fail('Nguồn video không hợp lệ (cần địa chỉ web https, không phải IP hay tên nội bộ).');

    // ---- YouTube
    let yid = null, ystart = 0;
    if (host === 'youtu.be') yid = u.pathname.slice(1).split('/')[0];
    else if (/^(www\.|m\.|music\.)?youtube(-nocookie)?\.com$/.test(host)) {
        const p = u.pathname.replace(/\/+$/, '');
        if (p === '/watch') yid = u.searchParams.get('v');
        else { const m = /^\/(embed|shorts|live|v)\/([^/]+)$/.exec(p); if (m) yid = m[2]; }
        if (u.searchParams.get('list') && !yid) return fail('Link danh sách phát (playlist) chưa dùng được — hãy dán link của TỪNG video.');
    }
    if (yid !== null) {
        if (!/^[A-Za-z0-9_-]{11}$/.test(yid || '')) return fail('Không đọc được mã video YouTube trong link.');
        ystart = secs(u.searchParams.get('t') || u.searchParams.get('start') || '');
        const e = new URL('https://www.youtube.com/embed/' + yid);
        if (ystart) e.searchParams.set('start', String(Math.min(86400, ystart)));
        return fromUrl(e);
    }
    // ---- Vimeo
    if (/^(www\.)?vimeo\.com$/.test(host)) {
        const m = /^\/(?:channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{5,})(?:\/([0-9a-f]{6,}))?\/?$/i.exec(u.pathname);
        if (m) { const e = new URL('https://player.vimeo.com/video/' + m[1]); if (m[2]) e.searchParams.set('h', m[2]); return fromUrl(e); }
    }
    // ---- Google Drive
    if (host === 'drive.google.com') {
        const m = /^\/file\/d\/([A-Za-z0-9_-]+)/.exec(u.pathname) || (u.pathname === '/open' ? [null, u.searchParams.get('id')] : null);
        if (m && m[1]) return fromUrl(new URL('https://drive.google.com/file/d/' + m[1] + '/preview'));
    }
    return fromUrl(u);       // link khác: nhúng nguyên địa chỉ (trang không cho nhúng sẽ báo lỗi ở khung phát)
}

/** Mã nhúng <iframe …></iframe>. */
function parseIframe(text) {
    const tags = text.match(/<iframe\b/gi) || [];
    if (tags.length > 1) return fail('Mỗi video chỉ dán 1 mã nhúng <iframe>. Muốn thêm video khác, bấm "Thêm video" lần nữa.');
    const m = /^<iframe\b((?:"[^"]*"|'[^']*'|[^>"'])*)>\s*(?:<\/iframe\s*>)?$/i.exec(text);
    if (!m) return fail('Mã nhúng phải là đúng 1 thẻ <iframe …></iframe> (copy nguyên từ Chia sẻ → Nhúng).');
    const attrs = readAttrs('<iframe' + m[1]);
    for (const k of Object.keys(attrs)) if (/^on/i.test(k)) return fail('Mã nhúng chứa thuộc tính sự kiện (onload…) — không được phép.');
    if (!attrs.src) return fail('Mã nhúng thiếu thuộc tính src.');
    if (attrs.srcdoc !== undefined) return fail('Mã nhúng chứa srcdoc — không được phép.');
    let src = decodeEntities(attrs.src).trim();
    if (src.startsWith('//')) src = 'https:' + src;
    let u;
    try { u = new URL(src); } catch (_) { return fail('Đường dẫn src trong mã nhúng không hợp lệ.'); }
    if (u.protocol !== 'https:') return fail('Chỉ nhận mã nhúng dùng https.');
    if (u.username || u.password) return fail('Đường dẫn src không hợp lệ.');
    if (!isAllowedSource(u.hostname)) return fail('Nguồn video không hợp lệ (cần địa chỉ web https, không phải IP hay tên nội bộ).');
    let ratio = 16 / 9;
    const w = parseFloat(attrs.width), h = parseFloat(attrs.height);
    if (w > 0 && h > 0 && isFinite(w) && isFinite(h)) { const r = w / h; if (r >= 0.4 && r <= 3.5) ratio = r; }
    return fromUrl(u, { ratio: Math.round(ratio * 10000) / 10000, title: cleanTitle(attrs.title) });
}

function parse(input) {
    if (typeof input !== 'string') return fail('Link video không hợp lệ.');
    const text = input.trim();
    if (!text) return fail('Hãy dán link video hoặc mã nhúng <iframe>.');
    if (text.length > LIMITS.MAX_INPUT) return fail(`Nội dung quá dài (tối đa ${LIMITS.MAX_INPUT} ký tự).`);
    if (/^<\s*iframe\b/i.test(text)) return parseIframe(text);
    if (/[<>\s"']/.test(text)) return fail('Chỉ dán 1 link video, hoặc 1 mã nhúng bắt đầu bằng <iframe.');
    return parseUrl(text);
}

module.exports = { parse, isAllowedSource, cleanTitle, LIMITS };
