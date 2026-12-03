// Kiểm tra scripts/migrate-to-account.js với GitHub giả (2 repo trong RAM).
'use strict';
const assert = require('assert');
const { migrate } = require('../../scripts/migrate-to-account');

const repos = {
    'o/old': { files: { 'v-s/github-app.json': 'KEY', 'u1/codes/cpp/a.cpp': 'int main(){}', 'github/repos/index.json': '{}', 'users.json': 'OLD' } },
    'o/old-1': { files: { 'u1/media/p.png': 'PNG' } },
    'o/acct': { files: { 'data-rieng/users.json': 'NEW', 'data-rieng/u1/codes/cpp/a.cpp': 'EDITED' }, commits: 0 }
};
const sha = (s) => 'sha:' + Buffer.from(s).toString('hex');
const blobs = new Map();
const mk = () => ({
    repos: { get: async ({ owner, repo }) => { if (!repos[`${owner}/${repo}`]) throw Object.assign(new Error('nf'), { status: 404 }); return {}; } },
    git: {
        getTree: async ({ owner, repo }) => ({ data: { truncated: false, tree: Object.entries(repos[`${owner}/${repo}`].files).map(([path, c]) => ({ path, type: 'blob', sha: sha(c) })) } }),
        getBlob: async ({ owner, repo, file_sha }) => { const f = Object.values(repos[`${owner}/${repo}`].files).find((c) => sha(c) === file_sha); return { data: { content: Buffer.from(f).toString('base64') } }; },
        createBlob: async ({ content }) => { const c = Buffer.from(content, 'base64').toString(); blobs.set(sha(c), c); return { data: { sha: sha(c) } }; },
        getRef: async () => ({ data: { object: { sha: 'h' } } }), getCommit: async () => ({ data: { tree: { sha: 'bt' } } }),
        createTree: async ({ owner, repo, tree }) => { repos[`${owner}/${repo}`]._pending = tree; return { data: { sha: 't' } }; },
        createCommit: async () => ({ data: { sha: 'c' } }),
        updateRef: async ({ owner, repo }) => { const r = repos[`${owner}/${repo}`]; for (const e of r._pending) r.files[e.path] = blobs.get(e.sha); r.commits++; return {}; }
    }
});
const base = { mk, legacy: { repo: { owner: 'o', repo: 'old' }, token: 't', branch: 'main' }, account: { repo: { owner: 'o', repo: 'acct' }, token: 't', branch: 'main' }, log: () => {} };

(async () => {
    let r = await migrate({ ...base, apply: false });
    assert.deepStrictEqual([r.todo, r.copied, repos["o/acct"].commits], [2, 0, 0]);       // a.cpp đã có (khác nội dung) → giữ; chạy thử không ghi
    console.log('✓ chạy thử: liệt kê đúng, không ghi gì');
    r = await migrate({ ...base, apply: true });
    const f = repos['o/acct'].files;
    assert.strictEqual(f['data-rieng/v-s/github-app.json'], 'KEY');
    assert.strictEqual(f['data-rieng/u1/media/p.png'], 'PNG');                             // từ repo xoay vòng old-1
    assert.strictEqual(f['data-rieng/users.json'], 'NEW');                                 // không đè tài khoản
    assert.strictEqual(f['data-rieng/u1/codes/cpp/a.cpp'], 'EDITED');                      // không đè file đã có
    assert(!('data-rieng/github/repos/index.json' in f));                                  // bỏ sổ repo xoay vòng cũ
    console.log('✓ chép thật: giữ cấu trúc, gộp repo -1, không đè users.json / file đã có');
    r = await migrate({ ...base, apply: true });
    assert.strictEqual(r.todo, 0);
    console.log('✓ chạy lại: không còn gì để chép (an toàn khi chạy nhiều lần)');
    r = await migrate({ ...base, apply: true, overwrite: true });
    assert.strictEqual(repos['o/acct'].files['data-rieng/u1/codes/cpp/a.cpp'], 'int main(){}');
    console.log('✓ --overwrite: ghi đè file đã có\n\nTất cả đạt');
})().catch((e) => { console.error('✗', e); process.exit(1); });
