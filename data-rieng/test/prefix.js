// Kiểm tra prefix.js với Octokit giả (đúng ngữ nghĩa hook): đường dẫn code cũ ("<uid>/codes/cpp/a.cpp") ra mạng thành "data-rieng/<uid>/…", cây thư mục về lại không tiền tố.
'use strict';
const assert = require('assert');
const px = require('../prefix').install({ owner: 'Acme', repo: 'db', dir: 'data-rieng' });
const ge = require('../../utils/githubErrors');

// Octokit GIẢ có đúng ngữ nghĩa hook của Octokit 19: options giữ url dạng template ('/repos/{owner}/{repo}/contents/{path}'),
// before(options) chạy trước khi gửi, after(response, options) chạy sau khi nhận. (Máy test không có @octokit/rest.)
const seen = [];
let reply = () => ({});
function fakeOctokit() {
    const before = [], after = [], errors = [];
    const call = async (method, url, params) => {
        const options = { method, url, headers: {}, ...params };
        for (const f of before) await f(options);
        try { return await send(method, url, options); }
        catch (e) { let err = e; for (const f of errors.slice().reverse()) { try { return await f(err, options); } catch (e2) { err = e2; } } throw err; }
    };
    const send = async (method, url, options) => {
        const real = url.replace(/\{(\w+)\}/g, (_, k) => (k === 'path' ? String(options[k]).split('/').map(encodeURIComponent).join('/') : encodeURIComponent(options[k])));
        const query = method === 'GET' && options.path && /\/commits$/.test(url) ? '?path=' + encodeURIComponent(options.path) : '';
        seen.push({ url: real + query, method, sha: options.sha, body: options.tree ? { tree: options.tree } : null });
        const response = { data: JSON.parse(JSON.stringify(reply(real))) };
        for (const f of after) await f(response, options);
        return response;
    };
    const self = {
        request: (route, p) => { const [m, u] = route.split(' '); return call(m, u, p); },
        hook: { before: (n, f) => before.push(f), after: (n, f) => after.push(f), wrap() {}, error: (n, f) => errors.push(f) },
        repos: {
            getContent: (p) => call('GET', '/repos/{owner}/{repo}/contents/{path}', p),
            listCommits: (p) => call('GET', '/repos/{owner}/{repo}/commits', p),
            createOrUpdateFileContents: (p) => call('PUT', '/repos/{owner}/{repo}/contents/{path}', p)
        },
        git: {
            getTree: (p) => call('GET', '/repos/{owner}/{repo}/git/trees/{tree_sha}', p),
            createTree: (p) => call('POST', '/repos/{owner}/{repo}/git/trees', p)
        }
    };
    return self;
}
const nf = () => Object.assign(new Error('Not Found'), { status: 404 });
const mk = () => ge.attachRateLimitGuard(fakeOctokit());

const U = '6b0e8aa6ed3efd44d8782840', V = '6ab3d694415010bf620349e5';
(async () => {
    const o = mk();
    // 1. đọc/ghi file người dùng → data-rieng/<uid>/…; path trả về bị cắt
    reply = () => ({ path: `data-rieng/${U}/codes/cpp/a.cpp`, sha: 's', content: { path: `data-rieng/${U}/codes/cpp/a.cpp` } });
    let r = await o.repos.getContent({ owner: 'acme', repo: 'db', path: `${U}/codes/cpp/a.cpp`, ref: 'main' });
    assert(seen.at(-1).url.includes(`/contents/data-rieng/${U}/codes/cpp/a.cpp`), seen.at(-1).url);
    assert.strictEqual(r.data.path, `${U}/codes/cpp/a.cpp`);
    console.log('✓ file người dùng: thêm data-rieng/ vào request, cắt khỏi path trả về');

    // 2. đường dẫn KHÔNG phải user (sổ web kết nối, usage, tài khoản…) giữ nguyên ở gốc
    reply = () => ({ path: 'v-s/index.json' });
    for (const p of ['v-s/index.json', 'usage/week-48/index.json', 'github/repos/index.json', 'data-rieng/users.json']) {
        await o.repos.getContent({ owner: 'acme', repo: 'db', path: p });
        assert(seen.at(-1).url.endsWith('/contents/' + p), seen.at(-1).url);
    }
    console.log('✓ v-s/*, usage/*, github/*, data-rieng/users.json giữ nguyên (web kết nối dùng chung)');

    // 3. cây thư mục: <uid>/ ở GỐC (dữ liệu web CHÍNH) bị ẨN hẳn; data-rieng/<uid>/ cắt tiền tố; file khác giữ nguyên
    reply = () => ({ truncated: false, tree: [
        { path: 'v-s', type: 'tree', sha: '0' }, { path: 'v-s/index.json', type: 'blob', sha: '1' },
        { path: `${V}/codes/files/old.bin`, type: 'blob', sha: '2' }, { path: 'data-rieng', type: 'tree', sha: '3' },
        { path: `data-rieng/${U}/codes/cpp/a.cpp`, type: 'blob', sha: '4' }, { path: 'data-rieng/users.json', type: 'blob', sha: '5' }] });
    r = await o.git.getTree({ owner: 'Acme', repo: 'db', tree_sha: 'main', recursive: '1' });
    assert.deepStrictEqual(r.data.tree.map((t) => t.path), ['v-s', 'v-s/index.json', `${U}/codes/cpp/a.cpp`, 'data-rieng/users.json']);
    console.log('✓ getTree: cắt tiền tố; <uid>/ ở gốc (web chính) bị ẩn; giữ file khác');

    // 3b. web riêng KHÔNG BAO GIỜ đụng gốc: ghi/đọc/xoá <uid>/… luôn đi vào data-rieng/ (kể cả mnha-files.json), không thử lại ở gốc
    const W = 'aaaaaaaaaaaaaaaaaaaaaaaa';
    reply = () => ({ sha: 't' });
    await o.git.createTree({ owner: 'Acme', repo: 'db', base_tree: 'b', tree: [
        { path: `${V}/codes/files/old.bin`, mode: '100644', type: 'blob', sha: 'n' }, { path: `${V}/codes/files/mnha-files.json`, mode: '100644', type: 'blob', sha: 'm' }, { path: `${V}/codes/files/x.bin`, mode: '100644', type: 'blob', sha: null }] });
    assert.deepStrictEqual(seen.at(-1).body.tree.map((e) => e.path), [`data-rieng/${V}/codes/files/old.bin`, `data-rieng/${V}/codes/files/mnha-files.json`, `data-rieng/${V}/codes/files/x.bin`]);
    reply = () => ({ content: { sha: 'n' } });
    const n0 = seen.length;
    await o.repos.createOrUpdateFileContents({ owner: 'Acme', repo: 'db-1', path: `${W}/codes/files/test/mnha-files.json`, sha: 'z', message: 'm', content: '' });
    assert.strictEqual(seen.length, n0 + 1, 'PUT chỉ 1 request, không xoá/đọc thêm ở gốc');
    assert(seen.at(-1).method === 'PUT' && seen.at(-1).url.endsWith(`/contents/data-rieng/${W}/codes/files/test/mnha-files.json`), seen.at(-1).url);
    assert.strictEqual(seen.at(-1).sha, 'z');
    reply = () => { throw nf(); };
    const n1 = seen.length;
    await assert.rejects(() => o.repos.getContent({ owner: 'Acme', repo: 'db-1', path: `${W}/codes/cpp/old.cpp` }), (e) => e.status === 404);
    assert.strictEqual(seen.length, n1 + 1, '404 ở data-rieng/ là 404 thật: không thử lại ở gốc');
    assert(seen.at(-1).url.includes('/contents/data-rieng/'), seen.at(-1).url);
    console.log('✓ web riêng chỉ làm việc trong data-rieng/ (ghi, đọc, xoá); không bao giờ động vào gốc');

    // 4. createTree: chỉ đường dẫn <uid> được thêm tiền tố; xoá (sha:null) giữ nguyên
    reply = () => ({ sha: 't' });
    await o.git.createTree({ owner: 'Acme', repo: 'db', base_tree: 'b', tree: [
        { path: `${U}/a.txt`, mode: '100644', type: 'blob', sha: 'x' }, { path: `${U}/old.txt`, mode: '100644', type: 'blob', sha: null }, { path: 'v-s/keys.json', mode: '100644', type: 'blob', sha: 'y' }] });
    const b = seen.at(-1).body.tree;
    assert.deepStrictEqual(b.map((e) => e.path), [`data-rieng/${U}/a.txt`, `data-rieng/${U}/old.txt`, 'v-s/keys.json']);
    assert.strictEqual(b[1].sha, null);
    console.log('✓ createTree: <uid>/… có tiền tố, v-s/… giữ nguyên, xoá giữ sha:null');

    // 5. repo xoay vòng db-1 cũng áp (đúng ví dụ db-1/data-rieng/<uid>/codes/files); repo khác / repo tài khoản KHÔNG đụng
    reply = () => ({ path: 'x' });
    await o.repos.getContent({ owner: 'acme', repo: 'db-1', path: `${V}/codes/files/a.bin` });
    assert(seen.at(-1).url.includes(`/contents/data-rieng/${V}/codes/files/a.bin`));
    for (const repo of ['repository-mnha-account', 'other']) {
        await o.repos.getContent({ owner: 'acme', repo, path: `${U}/a.txt` });
        assert(!seen.at(-1).url.includes('data-rieng'), seen.at(-1).url);
    }
    await o.repos.getContent({ owner: 'other', repo: 'db', path: `${U}/a.txt` });
    assert(!seen.at(-1).url.includes('data-rieng'));
    console.log('✓ repo db-N áp tiền tố; repo tài khoản / repo khác / chủ khác không đụng');

    // 6. không nhân đôi, listCommits?path, pathFor + link raw
    assert.strictEqual(px.add(`data-rieng/${U}/a`), `data-rieng/${U}/a`);
    assert.strictEqual(px.add(''), '');
    reply = () => [];
    await o.repos.listCommits({ owner: 'Acme', repo: 'db', path: `${U}/a.txt` });
    assert(new RegExp('path=data-rieng%2F' + U).test(seen.at(-1).url), seen.at(-1).url);
    const { pathFor } = require('../prefix');
    assert.strictEqual(pathFor({ owner: 'acme', repo: 'db-3' }, `${U}/a.png`), `data-rieng/${U}/a.png`);
    assert.strictEqual(pathFor({ owner: 'acme', repo: 'db-1' }, `${W}/codes/cpp/old.cpp`), `data-rieng/${W}/codes/cpp/old.cpp`);
    assert.strictEqual(pathFor({ owner: 'acme', repo: 'db-3' }, 'v-s/index.json'), 'v-s/index.json');
    assert.strictEqual(pathFor({ owner: 'acme', repo: 'media' }, `${U}/a.png`), `${U}/a.png`);
    delete process.env.MEDIA_RAW_BASE; process.env.MEDIA_DIRECT = 'on';
    const ks = require('../../services/code/keyService');
    const u = ks.rawUrl({ repoForSync: () => ({ owner: 'Acme', repo: 'db-1', branch: 'main' }) }, [U, 'media', 'a b.png'], 'v1');
    assert.strictEqual(u, `https://raw.githubusercontent.com/Acme/db-1/main/data-rieng/${U}/media/a%20b.png?v=v1`);
    console.log('✓ không nhân đôi tiền tố, listCommits, pathFor, link raw đúng repo + data-rieng/');
    console.log('\nTất cả đạt');
})().catch((e) => { console.error('✗', e); process.exit(1); });
