#!/usr/bin/env node
// ⛔ VÔ HIỆU (giữ lại chỉ để tham khảo). Gốc repo = dữ liệu web CHÍNH; data-rieng/ = dữ liệu web RIÊNG. Không chuyển giữa hai nơi.
// scripts/migrate-data-rieng.js — CHUYỂN TẠI CHỖ dữ liệu người dùng cũ vào data-rieng/ trong CHÍNH repo dữ liệu:
//   <user_id>/codes/cpp/a.cpp  →  data-rieng/<user_id>/codes/cpp/a.cpp      (repo chính GITHUB_REPO và các repo <repo>-1, -2…)
// Không tải/ghi lại nội dung (chỉ đổi đường dẫn trong cây git, cùng sha) nên nhanh và gần như miễn phí. Chạy lại được nhiều lần.
// Không đụng: v-s/*, usage/*, github/*, cookies/*, … (sổ web kết nối giữ nguyên ở gốc repo).
//
//   Chạy thử:  node scripts/migrate-data-rieng.js         Chạy thật: node scripts/migrate-data-rieng.js --apply
// Env (đọc .env): GITHUB_OWNER, GITHUB_REPO, GITHUB_TOKEN, GITHUB_BRANCH (mặc định main), ACCOUNT_DIR (mặc định data-rieng)
'use strict';
try { require('dotenv').config(); } catch (_) { /* dùng env của shell */ }

const UID = /^[0-9a-f]{24}\//;
const CHUNK = 400;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function migrate({ octokit, owner, repo, branch = 'main', dir = 'data-rieng', apply = false, deadline = 0, log = console.log }) {
    let partial = false, errors = 0;
    const pre = dir.replace(/^\/+|\/+$/g, '');
    const repos = [repo];
    for (let i = 1; i <= 50; i++) {
        try { await octokit.repos.get({ owner, repo: `${repo}-${i}` }); repos.push(`${repo}-${i}`); }
        catch (e) { if (Number(e.status) === 404) break; throw e; }
    }
    let total = 0, moved = 0;
    for (const r of repos) {
        if (partial) break;
        try {                                          // 1 repo lỗi (cây quá lớn, mạng…) không làm hỏng các repo còn lại
        let res;
        try { res = await octokit.git.getTree({ owner, repo: r, tree_sha: branch, recursive: '1' }); }
        catch (e) { if (Number(e.status) === 404 || Number(e.status) === 409) { log(`${r}: trống / chưa có nhánh ${branch} — bỏ qua`); continue; } throw e; }
        if (res.data.truncated) throw new Error(`Cây thư mục ${r} bị cắt (quá lớn) — dừng để không làm sai.`);
        const files = new Map(res.data.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha]));
        const todo = [...files].filter(([p]) => UID.test(p));
        total += todo.length;
        log(`${r}: ${todo.length} file cần chuyển vào ${pre}/`);
        if (!apply || !todo.length) continue;
        for (let i = 0; i < todo.length; i += CHUNK) {
            if (deadline && Date.now() > deadline) { partial = true; log('  … hết thời gian của 1 lần chạy — chạy lại để chuyển tiếp phần còn lại'); break; }
            const part = todo.slice(i, i + CHUNK), entries = [];
            for (const [p, sha] of part) {
                const dest = `${pre}/${p}`, cur = files.get(dest);
                if (!cur) entries.push({ path: dest, mode: '100644', type: 'blob', sha });
                else if (cur !== sha) { log(`  ! bỏ qua ${p}: đã có bản khác ở ${dest} (giữ nguyên cả hai)`); continue; }
                entries.push({ path: p, mode: '100644', type: 'blob', sha: null });
            }
            if (!entries.length) continue;
            for (let attempt = 1; ; attempt++) {
                try {
                    const ref = await octokit.git.getRef({ owner, repo: r, ref: `heads/${branch}` });
                    const head = await octokit.git.getCommit({ owner, repo: r, commit_sha: ref.data.object.sha });
                    const t = await octokit.git.createTree({ owner, repo: r, base_tree: head.data.tree.sha, tree: entries });
                    const who = { name: 'MNHA Migrate', email: 'bot@repository-mnha.local' };
                    const cm = await octokit.git.createCommit({ owner, repo: r, message: `migrate: chuyển dữ liệu người dùng vào ${pre}/ (${Math.min(i + CHUNK, todo.length)}/${todo.length})`, tree: t.data.sha, parents: [ref.data.object.sha], author: who, committer: who });
                    await octokit.git.updateRef({ owner, repo: r, ref: `heads/${branch}`, sha: cm.data.sha, force: false });
                    break;
                } catch (e) {
                    if (attempt >= 5 || ![409, 422, 500, 502, 503].includes(Number(e.status))) throw e;
                    await sleep(500 * attempt);
                }
            }
            moved += part.length; log(`  ${r}: đã chuyển ${Math.min(i + CHUNK, todo.length)}/${todo.length}`);
        }
        } catch (e) { errors++; log(`${r}: ❌ ${e.message} — bỏ qua repo này, chạy lại để thử lại`); }
    }
    if (!apply) log('(chạy thử — thêm --apply để chuyển thật)');
    else log('Xong. Tải lại trang: file hiện ở data-rieng/<user_id>/… trên GitHub, web vẫn đọc như cũ.');
    return { total, moved, partial, errors };
}

module.exports = { migrate, UID };

if (require.main === module) {
    console.error('⛔ ĐÃ VÔ HIỆU: gốc repo là dữ liệu của web CHÍNH, data-rieng/ là của web RIÊNG — hai bộ tách biệt, KHÔNG chuyển gốc → data-rieng/ (xem data-rieng/README.md mục "HAI WEB").');
    process.exit(1);
}
if (false) {
    const env = process.env, clean = (v) => String(v || '').trim().replace(/^["']|["']$/g, '');
    const owner = clean(env.GITHUB_OWNER), repo = clean(env.GITHUB_REPO), token = clean(env.GITHUB_TOKEN);
    if (!owner || !repo || !token) { console.error('❌ Cần GITHUB_OWNER, GITHUB_REPO, GITHUB_TOKEN trong .env (repo DỮ LIỆU, vd repository-mnha-database).'); process.exit(1); }
    const { Octokit } = require('@octokit/rest');
    migrate({ octokit: new Octokit({ auth: token, userAgent: 'repository-mnha-migrate' }), owner, repo, branch: clean(env.GITHUB_BRANCH) || 'main', dir: clean(env.ACCOUNT_DIR) || 'data-rieng', apply: process.argv.includes('--apply') })
        .catch((e) => { console.error('❌', e.message); process.exit(1); });
}
