// ============================================================================================================================
// data-rieng/prefix.js — ⛔ CẤM SỬA nếu không hiểu hết mô hình HAI WEB bên dưới. Đọc data-rieng/README.md mục "HAI WEB" trước.
//
// HAI WEB, CÙNG CODE, CÙNG REPO DỮ LIỆU, HAI BỘ DỮ LIỆU TÁCH BIỆT:
//   • https://repository-mnha.vercel.app/    (web CHÍNH, không có ACCOUNT_REPO, tài khoản ở MongoDB)
//        → code/file nằm Ở GỐC repo:         repository-mnha-database/<user_id>/codes/…        repository-mnha-database-1/<user_id>/codes/files/…
//   • https://repository-mnha-1.vercel.app/  (web RIÊNG, có ACCOUNT_REPO, tài khoản ở repository-mnha-account)
//        → code/file nằm DƯỚI data-rieng/:   repository-mnha-database/data-rieng/<user_id>/codes/…   repository-mnha-database-1/data-rieng/<user_id>/codes/files/…
//   Hai web CÁCH HOẠT ĐỘNG LƯU Y HỆT (cùng code); chỉ khác (1) nơi lưu tài khoản (DB), (2) tiền tố data-rieng/ này.
//
// QUY TẮC CỨNG (đừng "cho tiện" mà phá):
//   1. Code cũ/mới ở mọi nơi vẫn dùng đường dẫn không tiền tố "<user_id>/codes/…". Chỉ file NÀY thêm/cắt "data-rieng/" (hook Octokit).
//   2. Web riêng KHÔNG BAO GIỜ đọc/ghi/xoá file ở GỐC repo (đó là dữ liệu của web chính). Không có "tương thích dữ liệu cũ", không tự chuyển
//      gốc → data-rieng/, không dọn "bản gốc thừa". Cây thư mục: <user_id>/… ở gốc bị ẨN khỏi web riêng.
//   3. Chỉ đường dẫn bắt đầu bằng <user_id> (24 hex) được thêm tiền tố. v-s/*, usage/*, github/*, cookies/*, data-rieng/users.json… ở GỐC (dùng chung).
//   4. Chỉ áp cho repo DỮ LIỆU (GITHUB_REPO và <repo>-1, -2… cùng chủ). Web chính KHÔNG cài hook này (không có ACCOUNT_REPO) → không tiền tố.
//   6. WEB DỮ LIỆU (DATA_NODE=on) ghi hộ web riêng: tiền tố chỉ áp theo TỪNG request (runRieng) khi phiếu ký mang rg=1 — xem README "Web dữ liệu". Không bật toàn cục.
//   5. Dựng link github.com / raw.githubusercontent.com thì bọc bằng pathFor() ở cuối file.
// ============================================================================================================================
'use strict';

const { AsyncLocalStorage } = require('async_hooks');
const RAW = 'x-mnha-raw';       // header đánh dấu request nội bộ (không áp tiền tố)
// Phạm vi "web riêng" theo TỪNG request — dùng ở WEB DỮ LIỆU (DATA_NODE=on): web dữ liệu phục vụ cả web chính lẫn web riêng nên không thể
// bật tiền tố toàn cục; phiếu (đã ký HMAC) do web riêng cấp mang cờ rg=1 → chỉ request đó được thêm data-rieng/.
const scope = new AsyncLocalStorage();
/** Chạy fn với cờ web riêng (rieng=true → ghi/đọc dưới data-rieng/; false → như web chính, ở gốc). */
function runRieng(rieng, fn) { return scope.run({ rieng: !!rieng }, fn); }

function makePrefix({ owner, repo, dir, scoped = false }) {
    const own = String(owner).toLowerCase(), rp = String(repo).toLowerCase();
    const pre = String(dir || '').replace(/^\/+|\/+$/g, '');
    const UID = /^[0-9a-f]{24}(?:\/|$)/;
    const urlOf = (o) => String((o && o.url) || '');
    const clean = (p) => String(p || '').replace(/^\/+/, '');

    function match(o) {
        if (!pre || !o || typeof o.owner !== 'string' || typeof o.repo !== 'string') return false;
        if (scoped) { const st = scope.getStore(); if (!st || st.rieng !== true) return false; }      // web dữ liệu: chỉ request mang cờ rg=1
        const r = o.repo.toLowerCase();
        return o.owner.toLowerCase() === own && (r === rp || r.startsWith(rp + '-'));
    }
    const add = (p) => { const s = clean(p); return pre && UID.test(s) ? `${pre}/${s}` : s; };
    /** Đường dẫn THẬT trong repo `o` ({owner,repo}) cho đường dẫn logic p. */
    const real = (o, p) => (o && match(o) ? add(p) : clean(p));
    const strip = (p) => {
        if (!pre || typeof p !== 'string' || !p.startsWith(pre + '/')) return p;
        const rest = p.slice(pre.length + 1);
        return UID.test(rest) ? rest : p;
    };
    const skip = (o) => !!(o && o.headers && o.headers[RAW]);

    function request(o) {
        if (!match(o) || skip(o)) return;
        const u = urlOf(o);
        if (/\/contents\/\{path\}/.test(u) && typeof o.path === 'string') o.path = add(o.path);
        else if (/\/commits$/.test(u) && typeof o.path === 'string' && o.path) o.path = add(o.path);
        if (/\/git\/trees$/.test(u) && o.method === 'POST' && Array.isArray(o.tree)) o.tree = o.tree.map((e) => ({ ...e, path: add(e.path) }));
    }

    function response(res, o) {
        if (!match(o) || skip(o) || !res || res.data == null) return;
        const u = urlOf(o), d = res.data;
        if (/\/git\/trees\/\{tree_sha\}/.test(u) && Array.isArray(d.tree)) {
            const keep = [];
            for (const t of d.tree) {
                if (!t || typeof t.path !== 'string') continue;
                if (t.path === pre) continue;                              // chính thư mục data-rieng
                if (UID.test(t.path)) continue;                            // <user_id>/… ở GỐC = dữ liệu của web CHÍNH → ẩn, tuyệt đối không đụng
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
    return { match, request, response, add, strip, real, dir: pre, scoped: !!scoped };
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

/** Đường dẫn THẬT trong repo (để dựng link github.com / raw.githubusercontent.com): web riêng → data-rieng/<uid>/…, web chính → giữ nguyên. */
function pathFor(r, p) {
    const px = require('../utils/githubErrors').__dataRiengPrefix;
    return px && r ? px.real({ owner: r.owner, repo: r.repo }, p) : p;
}

/** Đang chạy ở chế độ web riêng? (toàn cục — web riêng; hoặc trong phạm vi runRieng(true) — web dữ liệu). Dùng khi ký phiếu để web dữ liệu biết ghi vào đâu. */
function isRieng() {
    const px = require('../utils/githubErrors').__dataRiengPrefix;
    if (!px || !px.dir) return false;
    if (!px.scoped) return true;
    const st = scope.getStore();
    return !!(st && st.rieng === true);
}

module.exports = { makePrefix, install, pathFor, runRieng, isRieng };
