// scripts/migrate-data-rieng.js với GitHub giả: chuyển <uid>/… → data-rieng/<uid>/… tại chỗ, không đụng v-s/*.
'use strict';
const assert = require('assert');
const { migrate } = require('../../scripts/migrate-data-rieng');
const U1 = '6b0e8aa6ed3efd44d8782840', U2 = '6ab3d694415010bf620349e5';
const repos = {
    'o/db': { c: 0, f: { [`${U1}/codes/cpp/a.cpp`]: 'A', 'v-s/index.json': 'IDX', [`data-rieng/${U1}/codes/cpp/b.cpp`]: 'B', [`${U1}/codes/cpp/b.cpp`]: 'B' } },
    'o/db-1': { c: 0, f: { [`${U2}/codes/files/x.bin`]: 'X', 'usage/w.json': 'U' } }
};
const octokit = {
    repos: { get: async ({ owner, repo }) => { if (!repos[`${owner}/${repo}`]) throw Object.assign(new Error('nf'), { status: 404 }); return {}; } },
    git: {
        getTree: async ({ owner, repo }) => ({ data: { truncated: false, tree: Object.entries(repos[`${owner}/${repo}`].f).map(([path, c]) => ({ path, type: 'blob', sha: 's' + c })) } }),
        getRef: async () => ({ data: { object: { sha: 'h' } } }), getCommit: async () => ({ data: { tree: { sha: 'b' } } }),
        createTree: async ({ owner, repo, tree }) => { repos[`${owner}/${repo}`].p = tree; return { data: { sha: 't' } }; },
        createCommit: async () => ({ data: { sha: 'c' } }),
        updateRef: async ({ owner, repo }) => { const r = repos[`${owner}/${repo}`]; for (const e of r.p) { if (e.sha === null) delete r.f[e.path]; else r.f[e.path] = e.sha.slice(1); } r.c++; return {}; }
    }
};
const base = { octokit, owner: 'o', repo: 'db', log: () => {} };
(async () => {
    let r = await migrate({ ...base });
    assert.deepStrictEqual([r.total, r.moved, repos['o/db'].c], [3, 0, 0]);
    console.log('✓ chạy thử: đếm đúng (kể cả repo -1), không ghi gì');
    r = await migrate({ ...base, apply: true });
    const a = repos['o/db'].f, b = repos['o/db-1'].f;
    assert.strictEqual(a[`data-rieng/${U1}/codes/cpp/a.cpp`], 'A'); assert(!(`${U1}/codes/cpp/a.cpp` in a));
    assert(!(`${U1}/codes/cpp/b.cpp` in a) && a[`data-rieng/${U1}/codes/cpp/b.cpp`] === 'B');      // đã có bản giống → chỉ xoá bản gốc
    assert.strictEqual(b[`data-rieng/${U2}/codes/files/x.bin`], 'X');
    assert(a['v-s/index.json'] === 'IDX' && b['usage/w.json'] === 'U');                             // sổ kết nối giữ ở gốc
    console.log('✓ chuyển thật: data-rieng/<uid>/… ở cả repo chính lẫn -1; v-s/usage không đụng');
    r = await migrate({ ...base, apply: true });
    assert.strictEqual(r.total, 0);
    console.log('✓ chạy lại: không còn gì để chuyển');
    repos['o/db'].f[`${U2}/codes/files/z.txt`] = 'Z';
    r = await migrate({ ...base, apply: true, deadline: Date.now() - 1 });
    assert(r.partial && r.moved === 0 && !(`data-rieng/${U2}/codes/files/z.txt` in repos['o/db'].f));
    r = await migrate({ ...base, apply: true });
    assert(`data-rieng/${U2}/codes/files/z.txt` in repos['o/db'].f && !r.partial);
    console.log('✓ hết giờ → dừng an toàn, chạy lại thì chuyển tiếp\n\nTất cả đạt');
})().catch((e) => { console.error('✗', e); process.exit(1); });
