#!/usr/bin/env node
// scripts/migrate-to-account.js — chép dữ liệu CŨ (repo GITHUB_REPO trước đây + các repo xoay vòng <repo>-1, -2…) sang
// repo tài khoản, dưới data-rieng/ (khôi phục kết nối GitHub App, sổ web kết nối, code, tài liệu, file tải lên…).
//
//   Chạy thử (chỉ liệt kê):  node scripts/migrate-to-account.js
//   Chạy thật:               node scripts/migrate-to-account.js --apply
//   Ghi đè file đã có:       thêm --overwrite      (mặc định: file đã có ở đích được GIỮ nguyên)
//
// Biến môi trường (đọc từ .env nếu có):
//   LEGACY_REPO   (repo cũ; MẶC ĐỊNH đã gắn sẵn hunganhcodeserver/repository-mnha-database — không cần đặt trong .env)
//   LEGACY_TOKEN=...                                          (mặc định GITHUB_TOKEN)
//   LEGACY_BRANCH=main
//   ACCOUNT_REPO=hunganhcodeserver/repository-mnha-account    ACCOUNT_GITHUB_TOKEN=...   ACCOUNT_BRANCH=main   ACCOUNT_DIR=data-rieng
// Không đụng: users.json / otps.json / login-attempts.json của tài khoản, và sổ repo xoay vòng cũ (github/repos/index.json).
'use strict';
try { require('dotenv').config(); } catch (_) { /* không có dotenv → dùng env của shell */ }

const SKIP = new Set(['github/repos/index.json', 'users.json', 'otps.json', 'login-attempts.json']);
const DEFAULT_LEGACY = 'hunganhcodeserver/repository-mnha-database';   // repo dữ liệu cũ (gắn cứng theo yêu cầu)
const CHUNK = 80;                      // số file mỗi commit

function parse(raw) {
    const m = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([^/\s]+)\/([^/\s]+?)(?:\.git)?\/*$/i.exec(String(raw || '').trim().replace(/^["']|["']$/g, ''));
    return m ? { owner: m[1], repo: m[2] } : null;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function migrate({ mk, legacy, account, dir = 'data-rieng', apply = false, overwrite = false, log = console.log }) {
    const src = mk(legacy.token), dst = mk(account.token);
    const pre = dir.replace(/^\/+|\/+$/g, '');
    const tree = async (o, r, b) => {
        const res = await o.git.getTree({ owner: r.owner, repo: r.repo, tree_sha: b, recursive: '1' });
        if (res.data.truncated) throw new Error(`Cây thư mục ${r.owner}/${r.repo} bị cắt (quá lớn) — không chép an toàn được.`);
        return new Map(res.data.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha]));
    };

    // repo nguồn: repo cũ + <repo>-1, -2… nếu tồn tại
    const sources = [{ ...legacy.repo, branch: legacy.branch }];
    for (let i = 1; i <= 50; i++) {
        const r = { owner: legacy.repo.owner, repo: `${legacy.repo.repo}-${i}` };
        try { await src.repos.get(r); } catch (e) { if (Number(e.status) === 404) break; throw e; }
        sources.push({ ...r, branch: legacy.branch });
    }
    log(`Nguồn: ${sources.map((s) => s.owner + '/' + s.repo).join(', ')}`);

    const have = await tree(dst, account.repo, account.branch).catch((e) => { if (Number(e.status) === 404) return new Map(); throw e; });
    const todo = [];                    // { from, path, sha }
    const taken = new Set();
    let same = 0, kept = 0, skipped = 0;
    for (const s of sources) {
        for (const [p, sha] of await tree(src, s, s.branch)) {
            if (SKIP.has(p) || taken.has(p)) { skipped++; continue; }
            const dest = `${pre}/${p}`, cur = have.get(dest);
            if (cur === sha) { same++; continue; }
            if (cur && !overwrite) { kept++; continue; }
            taken.add(p); todo.push({ from: s, path: p, sha });
        }
    }
    log(`Cần chép: ${todo.length} file · đã giống nhau: ${same} · giữ bản ở đích: ${kept} · bỏ qua: ${skipped}`);
    if (!apply) { log('(chạy thử — thêm --apply để chép thật)'); return { todo: todo.length, copied: 0 }; }

    const who = { name: 'MNHA Migrate', email: 'bot@repository-mnha.local' };
    let copied = 0;
    for (let i = 0; i < todo.length; i += CHUNK) {
        const part = todo.slice(i, i + CHUNK), entries = [];
        for (const f of part) {
            const b = await src.git.getBlob({ owner: f.from.owner, repo: f.from.repo, file_sha: f.sha });
            const c = await dst.git.createBlob({ owner: account.repo.owner, repo: account.repo.repo, content: b.data.content, encoding: 'base64' });
            entries.push({ path: `${pre}/${f.path}`, mode: '100644', type: 'blob', sha: c.data.sha });
        }
        for (let attempt = 1; ; attempt++) {
            try {
                const ref = await dst.git.getRef({ owner: account.repo.owner, repo: account.repo.repo, ref: `heads/${account.branch}` });
                const head = await dst.git.getCommit({ owner: account.repo.owner, repo: account.repo.repo, commit_sha: ref.data.object.sha });
                const t = await dst.git.createTree({ owner: account.repo.owner, repo: account.repo.repo, base_tree: head.data.tree.sha, tree: entries });
                const cm = await dst.git.createCommit({ owner: account.repo.owner, repo: account.repo.repo, message: `migrate: chép dữ liệu cũ vào ${pre}/ (${i + part.length}/${todo.length})`, tree: t.data.sha, parents: [ref.data.object.sha], author: who, committer: who });
                await dst.git.updateRef({ owner: account.repo.owner, repo: account.repo.repo, ref: `heads/${account.branch}`, sha: cm.data.sha, force: false });
                break;
            } catch (e) {
                if (attempt >= 5 || ![409, 422, 500, 502, 503].includes(Number(e.status))) throw e;
                await sleep(500 * attempt);
            }
        }
        copied += part.length; log(`  đã chép ${copied}/${todo.length}`);
    }
    log('Xong. Vào /connect kiểm tra: App ID / Installation ID và danh sách web kết nối đã hiện lại.');
    return { todo: todo.length, copied };
}

module.exports = { migrate, parse, SKIP, DEFAULT_LEGACY };

if (require.main === module) {
    const env = process.env, args = process.argv.slice(2);
    const legacyRepo = parse(env.LEGACY_REPO) || parse(DEFAULT_LEGACY);
    const accountRepo = parse(env.ACCOUNT_REPO || env.ACCOUNT_REPO_URL);
    const legacyToken = env.LEGACY_TOKEN || env.GITHUB_TOKEN, accountToken = env.ACCOUNT_GITHUB_TOKEN || env.GITHUB_TOKEN;
    if (!legacyRepo || !accountRepo || !legacyToken || !accountToken) {
        console.error('❌ Thiếu cấu hình: cần ACCOUNT_REPO và token (LEGACY_TOKEN/ACCOUNT_GITHUB_TOKEN hoặc GITHUB_TOKEN).');
        process.exit(1);
    }
    if (legacyRepo.owner.toLowerCase() === accountRepo.owner.toLowerCase() && legacyRepo.repo.toLowerCase() === accountRepo.repo.toLowerCase()) {
        console.error('❌ LEGACY_REPO trùng ACCOUNT_REPO — đặt LEGACY_REPO là repo CŨ.');
        process.exit(1);
    }
    const { Octokit } = require('@octokit/rest');
    migrate({
        mk: (token) => new Octokit({ auth: token, userAgent: 'repository-mnha-migrate' }),
        legacy: { repo: legacyRepo, token: legacyToken, branch: env.LEGACY_BRANCH || 'main' },
        account: { repo: accountRepo, token: accountToken, branch: env.ACCOUNT_BRANCH || 'main' },
        dir: env.ACCOUNT_DIR || 'data-rieng', apply: args.includes('--apply'), overwrite: args.includes('--overwrite')
    }).catch((e) => { console.error('❌', e.message); process.exit(1); });
}
