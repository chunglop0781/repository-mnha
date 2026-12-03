// data-rieng/prefix.js — đặt TOÀN BỘ dữ liệu trong repo tài khoản vào thư mục con (mặc định data-rieng/), ví dụ:
//   data-rieng/<user_id>/codes/cpp/...   data-rieng/users.json   data-rieng/cookies/index.json   data-rieng/mnha-files.json
// Làm ở tầng gọi API GitHub (hook của Octokit) nên code cũ vẫn dùng đường dẫn như trước ("<user_id>/codes/cpp/...") mà không phải sửa:
//   • request: contents/{path}, git/trees (createTree), commits?path → thêm tiền tố;
//   • response: cây thư mục (getTree) chỉ giữ file trong thư mục con rồi cắt tiền tố; path trả về cũng cắt.
// Chỉ áp cho repo DỮ LIỆU (GITHUB_REPO và các repo xoay vòng <repo>-1, -2… cùng chủ) và CHỈ cho đường dẫn bắt đầu bằng <user_id> (24 hex).
// Mọi đường dẫn khác (v-s/*, usage/*, github/repos/*, cookies/*, data-rieng/users.json…) giữ nguyên ở gốc repo → sổ web kết nối dùng chung như cũ.
'use strict';

function makePrefix({ owner, repo, dir }) {
    const own = String(owner).toLowerCase(), rp = String(repo).toLowerCase();
    const pre = String(dir || '').replace(/^\/+|\/+$/g, '');
    const UID = /^[0-9a-f]{24}(?:\/|$)/;
    const add = (p) => {
        const s = String(p || '').replace(/^\/+/, '');
        return pre && UID.test(s) ? `${pre}/${s}` : s;           // chỉ <user_id>/… ; đã có tiền tố (data-rieng/…) thì không khớp UID → giữ nguyên
    };
    const strip = (p) => {
        if (!pre || typeof p !== 'string' || !p.startsWith(pre + '/')) return p;
        const rest = p.slice(pre.length + 1);
        return UID.test(rest) ? rest : p;
    };
    const urlOf = (o) => String((o && o.url) || '');

    function match(o) {
        if (!pre || !o || typeof o.owner !== 'string' || typeof o.repo !== 'string') return false;
        const r = o.repo.toLowerCase();
        return o.owner.toLowerCase() === own && (r === rp || r.startsWith(rp + '-'));
    }
    function request(o) {
        if (!match(o)) return;
        const u = urlOf(o);
        if (/\/contents\/\{path\}/.test(u) && typeof o.path === 'string') o.path = add(o.path);
        else if (/\/commits$/.test(u) && typeof o.path === 'string' && o.path) o.path = add(o.path);
        if (/\/git\/trees$/.test(u) && o.method === 'POST' && Array.isArray(o.tree)) o.tree = o.tree.map((e) => ({ ...e, path: add(e.path) }));
    }
    function response(res, o) {
        if (!match(o) || !res || res.data == null) return;
        const u = urlOf(o), d = res.data;
        if (/\/git\/trees\/\{tree_sha\}/.test(u) && Array.isArray(d.tree)) {
            const keep = [];
            for (const t of d.tree) {
                if (!t || typeof t.path !== 'string') continue;
                if (UID.test(t.path)) continue;                    // <user_id>/… ở GỐC = dữ liệu cũ chưa chuyển vào data-rieng/ → ẩn (chạy npm run migrate:data-rieng)
                if (t.path === pre) continue;                      // chính thư mục data-rieng
                keep.push({ ...t, path: strip(t.path) });
            }
            d.tree = keep;
        } else if (/\/contents\/\{path\}/.test(u)) {
            if (Array.isArray(d)) d.forEach((x) => { if (x && x.path) x.path = strip(x.path); });
            else {
                if (d.path) d.path = strip(d.path);
                if (d.content && d.content.path) d.content.path = strip(d.content.path);
            }
        }
    }
    return { match, request, response, add, strip, dir: pre };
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
        }
        return octokit;
    };
    ge.__dataRiengPrefix = px;
    return px;
}

/** Đường dẫn THẬT trong repo (để dựng link github.com / raw.githubusercontent.com): có thêm tiền tố nếu repo thuộc nhóm repo tài khoản. Tắt split → giữ nguyên. */
function pathFor(r, p) {
    const px = require('../utils/githubErrors').__dataRiengPrefix;
    return px && r && px.match({ owner: r.owner, repo: r.repo }) ? px.add(p) : p;
}

module.exports = { makePrefix, install, pathFor };
