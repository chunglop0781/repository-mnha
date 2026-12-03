// data-rieng/prefix.js — dữ liệu NGƯỜI DÙNG (<user_id>/…) nằm dưới data-rieng/ của repo DỮ LIỆU, ví dụ:
//   repository-mnha-database/data-rieng/<user_id>/codes/cpp/...   repository-mnha-database-1/data-rieng/<user_id>/codes/files/...
// Làm ở tầng gọi API GitHub (hook của Octokit) nên code cũ vẫn dùng đường dẫn như trước ("<user_id>/codes/cpp/...") mà không phải sửa.
//   • request: contents/{path}, git/trees (createTree), commits?path → thêm tiền tố — CHỈ cho đường dẫn bắt đầu bằng <user_id> (24 hex);
//   • response: cây thư mục (getTree) cắt tiền tố; path trả về cũng cắt.
// Chỉ áp cho repo DỮ LIỆU (GITHUB_REPO và <repo>-1, -2… cùng chủ). v-s/*, usage/*, github/*, cookies/*, data-rieng/users.json… giữ nguyên ở gốc.
//
// TƯƠNG THÍCH DỮ LIỆU CŨ (chưa chuyển vào data-rieng/): file <user_id>/… còn ở GỐC repo vẫn được thấy và ĐỌC (404 ở data-rieng/ → thử gốc) / XOÁ tại chỗ.
// GHI/ĐÈ thì luôn vào data-rieng/ (và xoá bản gốc cùng commit) → mọi lần lưu (kể cả mnha-files.json) tự chuyển dần sang data-rieng/. File mới luôn vào data-rieng/. Đọc 404 ở data-rieng/ → thử lại ở gốc. Không bao giờ có file "biến mất" vì lệch vị trí.
'use strict';

const RAW = 'x-mnha-raw';       // header đánh dấu request nội bộ (không áp tiền tố / không thử lại)

function makePrefix({ owner, repo, dir }) {
    const own = String(owner).toLowerCase(), rp = String(repo).toLowerCase();
    const pre = String(dir || '').replace(/^\/+|\/+$/g, '');
    const UID = /^[0-9a-f]{24}(?:\/|$)/;
    const urlOf = (o) => String((o && o.url) || '');
    const legacy = new Map();                         // "owner/repo" → Set<đường dẫn không tiền tố đang nằm ở GỐC repo>
    const orig = new WeakMap();                       // options → đường dẫn gốc trước khi thêm tiền tố

    const rkey = (o) => `${String(o.owner).toLowerCase()}/${String(o.repo).toLowerCase()}`;
    const clean = (p) => String(p || '').replace(/^\/+/, '');
    const isLegacy = (o, p) => { const s = legacy.get(rkey(o)); return !!(s && s.has(p)); };
    /** Đường dẫn THẬT trong repo `o` ({owner,repo}) cho đường dẫn logic p. */
    function real(o, p) {
        const s = clean(p);
        if (!pre || !UID.test(s) || !o || !match(o)) return s;
        return isLegacy(o, s) ? s : `${pre}/${s}`;
    }
    const add = (p) => { const s = clean(p); return pre && UID.test(s) ? `${pre}/${s}` : s; };
    const strip = (p) => {
        if (!pre || typeof p !== 'string' || !p.startsWith(pre + '/')) return p;
        const rest = p.slice(pre.length + 1);
        return UID.test(rest) ? rest : p;
    };
    function match(o) {
        if (!pre || !o || typeof o.owner !== 'string' || typeof o.repo !== 'string') return false;
        const r = o.repo.toLowerCase();
        return o.owner.toLowerCase() === own && (r === rp || r.startsWith(rp + '-'));
    }
    const skip = (o) => !!(o && o.headers && o.headers[RAW]);

    /** Ghi/đè file đang nằm ở GỐC (dữ liệu cũ chưa chuyển) → chuyển luôn sang data-rieng/. Chỉ ĐỌC và XOÁ mới còn dùng đường dẫn gốc. */
    const moveOnWrite = (o, s) => !!(pre && UID.test(s) && isLegacy(o, s));
    const forget = (o, s) => { const set = legacy.get(rkey(o)); if (set) set.delete(s); };

    function request(o) {
        if (!match(o) || skip(o)) return;
        const u = urlOf(o);
        if (/\/contents\/\{path\}/.test(u) && typeof o.path === 'string') {
            orig.set(o, o.path);
            const s = clean(o.path);
            if (o.method === 'PUT' && moveOnWrite(o, s)) {      // sha của request là sha của bản Ở GỐC → bỏ đi để tạo mới ở data-rieng/
                o.path = add(s); delete o.sha; forget(o, s);
            } else o.path = real(o, o.path);
        }
        else if (/\/commits$/.test(u) && typeof o.path === 'string' && o.path) o.path = real(o, o.path);
        if (/\/git\/trees$/.test(u) && o.method === 'POST' && Array.isArray(o.tree)) {
            const out = [];
            for (const e of o.tree) {
                const s = clean(e.path);
                if (e.sha !== null && moveOnWrite(o, s)) {     // ghi đè file cũ ở gốc: bản mới vào data-rieng/, xoá bản gốc trong CÙNG commit
                    out.push({ ...e, path: add(s) }, { path: s, mode: e.mode || '100644', type: 'blob', sha: null });
                    forget(o, s);
                } else out.push({ ...e, path: real(o, e.path) });
            }
            o.tree = out;
        }
    }

    function response(res, o) {
        if (!match(o) || skip(o) || !res || res.data == null) return;
        const u = urlOf(o), d = res.data;
        if (/\/git\/trees\/\{tree_sha\}/.test(u) && Array.isArray(d.tree)) {
            const inside = new Set();                 // đường dẫn logic đã có trong data-rieng/
            for (const t of d.tree) if (t && typeof t.path === 'string' && strip(t.path) !== t.path) inside.add(strip(t.path));
            const keep = [], lg = new Set();
            for (const t of d.tree) {
                if (!t || typeof t.path !== 'string') continue;
                if (t.path === pre) continue;                              // chính thư mục data-rieng
                if (UID.test(t.path)) {                                    // <user_id>/… ở GỐC = dữ liệu cũ chưa chuyển
                    if (inside.has(t.path)) continue;                      // đã có bản trong data-rieng/ → ưu tiên bản đó
                    if (t.type === 'blob') lg.add(t.path);
                    keep.push(t); continue;
                }
                keep.push({ ...t, path: strip(t.path) });
            }
            d.tree = keep;
            if (o.recursive) legacy.set(rkey(o), lg);                      // chỉ cây ĐẦY ĐỦ mới cập nhật sổ "file cũ"
        } else if (/\/contents\/\{path\}/.test(u)) {
            if (Array.isArray(d)) d.forEach((x) => { if (x && x.path) x.path = strip(x.path); });
            else {
                if (d.path) d.path = strip(d.path);
                if (d.content && d.content.path) d.content.path = strip(d.content.path);
            }
        }
    }

    /** Đọc 404 ở data-rieng/ → thử lại ở GỐC (dữ liệu cũ chưa chuyển). Trả response nếu có, null nếu không. */
    async function recover(octokit, error, o) {
        try {
            if (!match(o) || skip(o) || Number(error && error.status) !== 404) return null;
            if (o.method !== 'GET' || !/\/contents\/\{path\}/.test(urlOf(o))) return null;
            const p = orig.get(o);
            if (!p || !UID.test(clean(p)) || o.path === clean(p)) return null;     // chỉ khi đã thêm tiền tố
            const res = await octokit.request('GET /repos/{owner}/{repo}/contents/{path}', { owner: o.owner, repo: o.repo, path: clean(p), ref: o.ref, headers: { [RAW]: '1' } });
            let s = legacy.get(rkey(o)); if (!s) legacy.set(rkey(o), s = new Set());
            s.add(clean(p));
            return res;
        } catch (_) { return null; }
    }
    return { match, request, response, recover, add, strip, real, isLegacy, dir: pre };
}

/** Gắn vào utils/githubErrors.attachRateLimitGuard — mọi Octokit của app (repo chính + createClient) đều đi qua hàm này. */
function install(cfg) {
    const ge = require('../utils/githubErrors');
    if (ge.__dataRiengPrefix) return ge.__dataRiengPrefix;
    const px = makePrefix(cfg);
    const orig = ge.attachRateLimitGuard;
    ge.attachRateLimitGuard = function (octokit) {
        orig.call(this, octokit);
        if (octokit && octokit.hook) {
            octokit.hook.before('request', (options) => { px.request(options); });
            octokit.hook.after('request', (response, options) => { px.response(response, options); });
            octokit.hook.error('request', async (error, options) => {      // đăng ký SAU hook lỗi gốc → chạy sau; trả giá trị = khôi phục
                const r = await px.recover(octokit, error, options);
                if (r) return r;
                throw error;
            });
        }
        return octokit;
    };
    ge.__dataRiengPrefix = px;
    return px;
}

/** Đường dẫn THẬT trong repo (để dựng link github.com / raw.githubusercontent.com): data-rieng/<uid>/… hoặc gốc nếu file cũ chưa chuyển. */
function pathFor(r, p) {
    const px = require('../utils/githubErrors').__dataRiengPrefix;
    return px && r ? px.real({ owner: r.owner, repo: r.repo }, p) : p;
}

module.exports = { makePrefix, install, pathFor };
