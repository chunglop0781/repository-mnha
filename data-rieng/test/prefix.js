// Kiểm tra prefix.js với Octokit giả (đúng ngữ nghĩa hook): đường dẫn code cũ ("<uid>/codes/cpp/a.cpp") ra mạng thành "data-rieng/<uid>/…", cây thư mục về lại không tiền tố.
'use strict';
const assert = require('assert');
const px = require('../prefix').install({ owner: 'Acme', repo: 'acct', dir: 'data-rieng' });
const ge = require('../../utils/githubErrors');

// Octokit GIẢ có đúng ngữ nghĩa hook của Octokit 19: options giữ url dạng template ('/repos/{owner}/{repo}/contents/{path}'),
// before(options) chạy trước khi gửi, after(response, options) chạy sau khi nhận. (Máy test không có @octokit/rest.)
const seen = [];
let reply = () => ({});
function fakeOctokit() {
    const before = [], after = [];
    const call = async (method, url, params) => {
        const options = { method, url, headers: {}, ...params };
        for (const f of before) await f(options);
        const real = url.replace(/\{(\w+)\}/g, (_, k) => (k === 'path' ? String(options[k]).split('/').map(encodeURIComponent).join('/') : encodeURIComponent(options[k])));
        const query = method === 'GET' && options.path && /\/commits$/.test(url) ? '?path=' + encodeURIComponent(options.path) : '';
        seen.push({ url: real + query, method, body: options.tree ? { tree: options.tree } : null });
        const response = { data: JSON.parse(JSON.stringify(reply(real))) };
        for (const f of after) await f(response, options);
        return response;
    };
    return {
        hook: { before: (n, f) => before.push(f), after: (n, f) => after.push(f), wrap() {}, error() {} },
        repos: {
            getContent: (p) => call('GET', '/repos/{owner}/{repo}/contents/{path}', p),
            listCommits: (p) => call('GET', '/repos/{owner}/{repo}/commits', p)
        },
        git: {
            getTree: (p) => call('GET', '/repos/{owner}/{repo}/git/trees/{tree_sha}', p),
            createTree: (p) => call('POST', '/repos/{owner}/{repo}/git/trees', p)
        }
    };
}
const mk = () => ge.attachRateLimitGuard(fakeOctokit());

(async () => {
    const o = mk();
    // 1. ghi / đọc file → tiền tố trong URL; path trả về bị cắt
    reply = () => ({ path: 'data-rieng/u1/codes/cpp/a.cpp', sha: 's', content: { path: 'data-rieng/u1/codes/cpp/a.cpp' } });
    let r = await o.repos.getContent({ owner: 'acme', repo: 'acct', path: 'u1/codes/cpp/a.cpp', ref: 'main' });
    assert(seen.at(-1).url.includes('/contents/data-rieng/u1/codes/cpp/a.cpp'), seen.at(-1).url);
    assert.strictEqual(r.data.path, 'u1/codes/cpp/a.cpp');
    console.log('✓ getContent: thêm tiền tố vào request, cắt khỏi path trả về');

    // 2. cây thư mục: chỉ giữ file trong data-rieng/, cắt tiền tố
    reply = () => ({ truncated: false, tree: [
        { path: 'README.md', type: 'blob', sha: '1' }, { path: 'data-rieng', type: 'tree', sha: '2' },
        { path: 'data-rieng/users.json', type: 'blob', sha: '3' }, { path: 'data-rieng/u1/codes/cpp/a.cpp', type: 'blob', sha: '4' }] });
    r = await o.git.getTree({ owner: 'Acme', repo: 'acct', tree_sha: 'main', recursive: '1' });
    assert.deepStrictEqual(r.data.tree.map((t) => t.path), ['users.json', 'u1/codes/cpp/a.cpp']);
    console.log('✓ getTree: bỏ file ngoài data-rieng/, cắt tiền tố');

    // 3. createTree (commitFiles) thêm tiền tố, giữ sha:null khi xoá
    reply = () => ({ sha: 't' });
    await o.git.createTree({ owner: 'Acme', repo: 'acct', base_tree: 'b', tree: [
        { path: 'u1/a.txt', mode: '100644', type: 'blob', sha: 'x' }, { path: 'u1/old.txt', mode: '100644', type: 'blob', sha: null }] });
    const b = seen.at(-1).body.tree;
    assert.deepStrictEqual(b.map((e) => e.path), ['data-rieng/u1/a.txt', 'data-rieng/u1/old.txt']);
    assert.strictEqual(b[1].sha, null);
    console.log('✓ createTree: thêm tiền tố, xoá (sha:null) giữ nguyên');

    // 4. repo xoay vòng cùng chủ cũng áp; repo/chủ khác KHÔNG đụng
    reply = () => ({ path: 'x' });
    await o.repos.getContent({ owner: 'acme', repo: 'acct-2', path: 'u1/a.txt' });
    assert(seen.at(-1).url.includes('/contents/data-rieng/u1/a.txt'));
    await o.repos.getContent({ owner: 'acme', repo: 'media-repo', path: 'u1/a.txt' });
    assert(!seen.at(-1).url.includes('data-rieng'), seen.at(-1).url);
    await o.repos.getContent({ owner: 'other', repo: 'acct', path: 'u1/a.txt' });
    assert(!seen.at(-1).url.includes('data-rieng'));
    console.log('✓ repo <repo>-N áp tiền tố; repo/chủ khác không đụng');

    // 5. không nhân đôi tiền tố; thư mục gốc không có "/" thừa; listCommits?path
    assert.strictEqual(px.add('data-rieng/u1'), 'data-rieng/u1');
    assert.strictEqual(px.add(''), 'data-rieng');
    reply = () => [];
    await o.repos.listCommits({ owner: 'Acme', repo: 'acct', path: 'u1/a.txt' });
    assert(/path=data-rieng%2Fu1%2Fa\.txt/.test(seen.at(-1).url), seen.at(-1).url);
    console.log('✓ không nhân đôi tiền tố, thư mục gốc, listCommits?path');
    // 6. link raw / blob / tree: có data-rieng/ cho repo tài khoản; repo khác giữ nguyên; không có split thì không đổi
    const { pathFor } = require('../prefix');
    assert.strictEqual(pathFor({ owner: 'acme', repo: 'acct-3' }, 'u1/a.png'), 'data-rieng/u1/a.png');
    assert.strictEqual(pathFor({ owner: 'acme', repo: 'media' }, 'u1/a.png'), 'u1/a.png');
    delete process.env.MEDIA_RAW_BASE; process.env.MEDIA_DIRECT = 'on';
    const ks = require('../../services/code/keyService');
    if (typeof ks.rawUrl === 'function') {
        const u = ks.rawUrl({ repoForSync: () => ({ owner: 'Acme', repo: 'acct', branch: 'main' }) }, ['u1', 'media', 'a b.png'], 'v1');
        assert.strictEqual(u, 'https://raw.githubusercontent.com/Acme/acct/main/data-rieng/u1/media/a%20b.png?v=v1');
        console.log('✓ keyService.rawUrl: có data-rieng/ cho repo tài khoản');
    } else console.log('· rawUrl không export — bỏ qua');
    console.log('\nTất cả đạt');
})().catch((e) => { console.error('✗', e); process.exit(1); });
