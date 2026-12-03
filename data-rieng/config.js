// data-rieng/config.js — đọc cấu hình "backend tài khoản riêng" từ env.
// Bật khi có ACCOUNT_REPO (vd https://github.com/hunganhcodeserver/repository-mnha-account hoặc hunganhcodeserver/repository-mnha-account).
'use strict';

// Admin quản lý chính: CỐ ĐỊNH, không đổi bằng env.
const ADMIN_EMAIL = 'hunganh.okokok.0@gmail.com';

// Dán vào Vercel/.env hay bị dính dấu ngoặc kép / khoảng trắng: "https://…" → https://…
const clean = (v) => String(v == null ? '' : v).trim().replace(/^["'`]+|["'`]+$/g, '').trim();

function parseRepo(raw) {
    const s = clean(raw).replace(/\/+$/, '').replace(/\.git$/i, '').replace(/\/+$/, '');
    if (!s) return null;
    let m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+)/i.exec(s);
    if (!m) m = /^([^/\s]+)\/([^/\s]+)$/.exec(s);
    return m ? { owner: m[1], repo: m[2] } : null;
}

/** null = chưa bật (chạy như cũ với MongoDB). */
function load(env = process.env) {
    const raw = clean(env.ACCOUNT_REPO || env.ACCOUNT_REPO_URL);
    if (!raw) return null;
    const r = parseRepo(raw);
    if (!r) throw new Error('ACCOUNT_REPO không hợp lệ (cần dạng https://github.com/<owner>/<repo> hoặc <owner>/<repo>): ' + raw);
    return {
        owner: r.owner, repo: r.repo,
        branch: clean(env.ACCOUNT_BRANCH) || 'main',
        token: clean(env.ACCOUNT_GITHUB_TOKEN) || clean(env.GITHUB_TOKEN) || '',
        dir: String(clean(env.ACCOUNT_DIR) || 'data-rieng').replace(/^\/+|\/+$/g, ''),
        cacheMs: Number(env.ACCOUNT_CACHE_MS) >= 0 && env.ACCOUNT_CACHE_MS !== undefined && env.ACCOUNT_CACHE_MS !== '' ? Number(env.ACCOUNT_CACHE_MS) : 10000,
        staleMs: Number(env.ACCOUNT_STALE_MS) > 0 ? Number(env.ACCOUNT_STALE_MS) : 10 * 60 * 1000
    };
}

module.exports = { ADMIN_EMAIL, parseRepo, load, clean };
