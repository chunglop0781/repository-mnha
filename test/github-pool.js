// node test/github-pool.js — nhóm repo GitHub (services/githubPool.js): xoay vòng khi đầy, đọc gộp, webhook dung lượng. Không cần mạng.
const assert = require('assert');
const crypto = require('crypto');
const { createPool, MB } = require('../services/githubPool');
const { migrate } = require('../services/githubMigrateCode');

// ---- GitHub giả: mỗi repo là 1 Map(path → Buffer) ----
const repos = new Map();            // tên repo → Map
const made = [];                    // repo đã "tạo"
const calls = [];                   // { repo, op, path }
let blobSeq = 0;
function fakeClient(owner, repo) {
    if (!repos.has(repo)) repos.set(repo, new Map());
    const f = repos.get(repo);
    const note = (op, path) => calls.push({ repo, op, path });
    const sha = (p) => 'sha:' + repo + ':' + p + ':' + f.get(p).length;
    const c = {
        isConfigured: true, owner, repo, branch: 'main', _octokit: {},
        blobs: new Map(),
        async getRepoTree() { return { at: Date.now(), files: new Map([...f.keys()].map((p) => [p, sha(p)])), truncated: false }; },
        invalidateTree() {},
        async readJsonFile(p) { note('read', p); return f.has(p) ? JSON.parse(f.get(p)) : null; },
        async readJsonFileWithSha(p) { return f.has(p) ? { data: JSON.parse(f.get(p)), sha: sha(p) } : null; },
        async writeJsonFile(p, d) { note('write', p); f.set(p, Buffer.from(JSON.stringify(d))); return { path: p }; },
        async writeJsonFileIfSha(p, d, expect) {
            const cur = f.has(p) ? sha(p) : null;
            if ((cur || null) !== (expect || null)) { const e = new Error('conflict'); e.code = 'SHA_CONFLICT'; throw e; }
            note('write', p); f.set(p, Buffer.from(JSON.stringify(d))); return { path: p };
        },
        async updateJsonFile(p, fn) { note('update', p); if (!f.has(p)) throw new Error('không tồn tại'); f.set(p, Buffer.from(JSON.stringify(await fn(JSON.parse(f.get(p)))))); return { path: p }; },
        async writeBinaryFile(p, b) { note('write', p); f.set(p, b); return { path: p }; },
        async writeBinaryFileBig(p, b) { note('write', p); f.set(p, b); return { path: p }; },
        async readBinaryFile(p) { return f.get(p) || null; },
        async readBinaryFileLarge(p) { return f.get(p) || null; },
        async deleteFile(p) { note('delete', p); return { deleted: f.delete(p) }; },
        async getFileSha(p) { return f.has(p) ? sha(p) : null; },
        async createBlob(b) { const id = 'blob' + (++blobSeq); c.blobs.set(id, b); return id; },
        async getBlobBuffer(s) {
            if (c.blobs.has(s)) return c.blobs.get(s);
            for (const p of f.keys()) if (sha(p) === s) return f.get(p);
            return null;
        },
        async commitFiles(list) {
            for (const ch of list) {
                note('commit', ch.path);
                if (ch.remove) f.delete(ch.path);
                else if (ch.sha) { if (!c.blobs.has(ch.sha)) { const e = new Error('blob không có'); e.status = 422; throw e; } f.set(ch.path, c.blobs.get(ch.sha)); }
                else f.set(ch.path, ch.content);
            }
            return { commitSha: 'c' + Math.random() };
        }
    };
    return c;
}

const env = { GITHUB_OWNER: 'me', GITHUB_REPO: 'repository-mnha-database', GITHUB_BRANCH: 'main', GITHUB_REPO_LIMIT_MB: '200', GITHUB_WEBHOOK_SECRET: 's3cret' };
const baseClient = fakeClient('me', 'repository-mnha-database');
const extra = new Map();
const hooks = [];
const pool = createPool({
    env, base: () => baseClient,
    createClient: (o) => { if (!extra.has(o.repo)) extra.set(o.repo, fakeClient(o.owner, o.repo)); return extra.get(o.repo); },
    createRepoOnGitHub: async (name) => { made.push(name); repos.set(name, repos.get(name) || new Map()); return { branch: 'main', private: false }; },
    fetchSize: async () => 0,
    ensureWebhook: async (rec) => { hooks.push(rec.repo); return { ok: true }; }
});
const gh = pool.facade();
const json = (o) => Buffer.from(JSON.stringify(o));
const P = (name, fn) => fn().then(() => console.log('✓ ' + name), (e) => { console.error('✗ ' + name + '\n', e); process.exit(1); });

(async () => {
    await P('repo chính chưa đầy → ghi file mới vào repo chính, chưa tạo repo phụ', async () => {
        pool.noteSize('repository-mnha-database', 10 * MB, 'webhook');
        await gh.writeJsonFile('u1/codes/a.json', { a: 1 }, 'm');
        await gh.writeBinaryFile('u1/codes/doc0.docx', Buffer.from('d0'), 'm');
        assert(repos.get('repository-mnha-database').has('u1/codes/a.json'));
        assert.deepStrictEqual(made, []);
        assert.strictEqual(await baseClient.readJsonFile('github/repos/index.json'), null);
    });

    await P('repo chính đạt 200MB → tự tạo repository-mnha-database-1, ghi sổ github/repos/index.json (id/tên/ngày, KHÔNG có dung lượng)', async () => {
        pool.noteSize('repository-mnha-database', 200 * MB, 'webhook');
        await gh.writeJsonFile('u1/codes/b.json', { b: 2 }, 'm');
        assert.deepStrictEqual(made, [], 'JSON không kích hoạt/không vào repo phụ');
        assert(repos.get('repository-mnha-database').has('u1/codes/b.json'));
        await gh.writeBinaryFile('u1/codes/b.docx', Buffer.from('docx-b'), 'm');
        assert.deepStrictEqual(made, ['repository-mnha-database-1']);
        assert(repos.get('repository-mnha-database-1').has('u1/codes/b.docx'));
        assert(!repos.get('repository-mnha-database-1').has('u1/codes/b.json'));
        const idx = await baseClient.readJsonFile('github/repos/index.json');
        assert.strictEqual(idx.repos.length, 1);
        assert.strictEqual(idx.repos[0].id, '1');
        assert.strictEqual(idx.repos[0].repo, 'repository-mnha-database-1');
        assert(!Number.isNaN(Date.parse(idx.repos[0].createdAt)));
        assert(!JSON.stringify(idx).match(/bytes|size/i), 'sổ không được chứa dung lượng');
        assert(repos.get('repository-mnha-database').has('github/repos/index.json'), 'sổ nằm ở repo chính');
        assert.deepStrictEqual(hooks, ['repository-mnha-database-1'], 'repo mới tự gắn webhook');
    });

    await P('đọc gộp: file ở repo chính và repo -1 đều đọc được; cây thư mục gộp', async () => {
        assert.deepStrictEqual(await gh.readJsonFile('u1/codes/a.json'), { a: 1 });
        assert.deepStrictEqual(await gh.readJsonFile('u1/codes/b.json'), { b: 2 });
        assert.strictEqual((await gh.readBinaryFile('u1/codes/b.docx')).toString(), 'docx-b');
        const t = await gh.getRepoTree({ force: true });
        assert(t.files.has('u1/codes/a.json') && t.files.has('u1/codes/b.docx'));
        assert.strictEqual(await gh.readJsonFile('khong/co.json'), null);
        assert.deepStrictEqual(gh.repoForSync('u1/codes/b.docx'), { owner: 'me', repo: 'repository-mnha-database-1', branch: 'main' });
        assert.strictEqual(gh.repoForSync('u1/codes/a.json').repo, 'repository-mnha-database');
        // link chia sẻ THƯ MỤC: lấy repo chứa nhiều file nhất (file .json ghim ở repo chính không tính)
        const inMain = [...repos.get('repository-mnha-database').keys()].filter((k) => k.startsWith('u1/codes/') && !/\.json$/.test(k)).length;
        const in1 = [...repos.get('repository-mnha-database-1').keys()].filter((k) => k.startsWith('u1/codes/') && !/\.json$/.test(k)).length;
        assert.strictEqual(gh.repoForDirSync('u1/codes').repo, in1 > inMain ? 'repository-mnha-database-1' : 'repository-mnha-database');
        await gh.writeBinaryFile('u1/anh/x/p.png', Buffer.from('p'), 'm');
        const where = gh.repoForSync('u1/anh/x/p.png').repo;
        assert.strictEqual(gh.repoForDirSync('u1/anh/x').repo, where);
        assert.strictEqual(gh.repoForDirSync('u1/anh/x/').repo, where);
        assert.strictEqual(gh.repoForDirSync('u1/khong-co').repo, 'repository-mnha-database');
        // liệt kê GỘP: file ở repo nào vẫn hiện đủ; thư mục con trỏ về repo chứa nhiều file nhất
        await gh.writeBinaryFile('u1/codes/html/d/a.png', Buffer.from('a'), 'm');
        await gh.writeJsonFile('u1/codes/html/d/mnha-media.json', { files: {} }, 'm');
        await gh.getRepoTree({ force: true });
        const ld = await gh.listDir('u1/codes/html/d');
        assert.deepStrictEqual(ld.files.map((x) => x.name).sort(), ['a.png', 'mnha-media.json']);
        assert.strictEqual(ld.files.find((x) => x.name === 'mnha-media.json').rec.repo, 'repository-mnha-database');   // json luôn ở repo chính
        assert.strictEqual(ld.files.find((x) => x.name === 'a.png').rec.repo, gh.repoForSync('u1/codes/html/d/a.png').repo);
        const lu = await gh.listDir('u1/codes/html');
        assert.deepStrictEqual(lu.dirs.map((x) => x.name), ['d']);
        assert.strictEqual(lu.dirs[0].rec.repo, gh.repoForSync('u1/codes/html/d/a.png').repo);
        assert.strictEqual((await gh.repoIfKnown('u1/codes/html/d/mnha-media.json')).repo, 'repository-mnha-database');
        assert.strictEqual(await gh.repoIfKnown('u1/codes/html/khong/co.png'), null);
    });

    await P('sửa file đã có → ghi đúng repo đang chứa nó (không nhân đôi sang repo mới)', async () => {
        await gh.updateJsonFile('u1/codes/a.json', (d) => ({ ...d, a: 99 }), 'm');
        assert.deepStrictEqual(JSON.parse(repos.get('repository-mnha-database').get('u1/codes/a.json')), { a: 99 });
        assert(!repos.get('repository-mnha-database-1').has('u1/codes/a.json'));
        await gh.writeJsonFile('u1/codes/a.json', { a: 100 }, 'm');
        assert(!repos.get('repository-mnha-database-1').has('u1/codes/a.json'));
        await gh.writeBinaryFile('u1/codes/b.docx', Buffer.from('docx-b2'), 'm');
        assert.strictEqual(repos.get('repository-mnha-database-1').get('u1/codes/b.docx').toString(), 'docx-b2');
        assert(!repos.get('repository-mnha-database').has('u1/codes/b.docx'));
        await gh.deleteFile('u1/codes/b.docx', 'm');
        assert(!repos.get('repository-mnha-database-1').has('u1/codes/b.docx'));
    });

    await P('dữ liệu hệ thống (v-s/, cookies/, mnha-media.json, keys) luôn ở repo chính; mọi .json cũng ở repo chính', async () => {
        for (const p of ['v-s/index.json', 'cookies/index.json', 'u1/codes/html/x/mnha-media.json', 'u2/keys/index.json']) {
            await gh.writeJsonFile(p, { p }, 'm');
            assert(repos.get('repository-mnha-database').has(p), p);
        }
    });

    await P('commitFiles: file mới → repo đang dùng; manifest → repo chính; xoá → repo chứa file; blob createBlob dùng được', async () => {
        const blob = await gh.createBlob(Buffer.from('doan-1'));
        await gh.commitFiles([
            { path: 'u3/codes/html/v/_media/id/seg1.ts', sha: blob },
            { path: 'u3/codes/html/v/info.json', content: json({ j: 1 }) },
            { path: 'u3/codes/html/v/mnha-media.json', content: json({ ok: 1 }) },
            { path: 'u3/codes/html/new.png', content: Buffer.from('<p>x</p>') }
        ], 'media');
        assert.strictEqual(repos.get('repository-mnha-database-1').get('u3/codes/html/v/_media/id/seg1.ts').toString(), 'doan-1');
        assert(repos.get('repository-mnha-database').has('u3/codes/html/v/mnha-media.json'));
        assert(repos.get('repository-mnha-database').has('u3/codes/html/v/info.json'), 'json → repo chính');
        assert(repos.get('repository-mnha-database-1').has('u3/codes/html/new.png'));
        await gh.commitFiles([{ path: 'u1/codes/a.json', remove: true }], 'del');
        assert(!repos.get('repository-mnha-database').has('u1/codes/a.json'));
    });

    await P('repo -1 cũng đầy → tạo -2 (id "2"); sổ giữ cả hai; không tạo trùng', async () => {
        pool.noteSize('repository-mnha-database-1', 205 * MB, 'webhook');
        await new Promise((ok) => setTimeout(ok, 5));
        // active() có cache 30s nhưng kiểm lại dung lượng mỗi lần → thấy đầy
        const [a, b] = await Promise.all([gh.writeBinaryFile('u4/x.pdf', Buffer.from('x'), 'm'), gh.writeBinaryFile('u4/y.pdf', Buffer.from('y'), 'm')]);
        assert.deepStrictEqual(made, ['repository-mnha-database-1', 'repository-mnha-database-2']);
        const idx = await baseClient.readJsonFile('github/repos/index.json');
        assert.deepStrictEqual(idx.repos.map((r) => r.id), ['1', '2']);
        assert(repos.get('repository-mnha-database-2').has('u4/x.pdf') && repos.get('repository-mnha-database-2').has('u4/y.pdf'));
        assert.strictEqual((await gh.readBinaryFile('u3/codes/html/new.png')).toString(), '<p>x</p>', 'file ở repo -1 vẫn đọc được');
    });

    await P('instance mới (RAM trống) đọc sổ rồi dùng tiếp repo mới nhất, không tạo thêm', async () => {
        const pool2 = createPool({
            env, base: () => baseClient, createClient: (o) => { if (!extra.has(o.repo)) extra.set(o.repo, fakeClient(o.owner, o.repo)); return extra.get(o.repo); },
            createRepoOnGitHub: async () => { throw new Error('không được tạo repo'); }, fetchSize: async (rec) => (rec.repo === 'repository-mnha-database-2' ? 5 * MB : 300 * MB),
            ensureWebhook: async () => ({})
        });
        const g2 = pool2.facade();
        await g2.writeBinaryFile('u5/z.pdf', Buffer.from('z'), 'm');
        assert(repos.get('repository-mnha-database-2').has('u5/z.pdf'));
        assert.strictEqual((await g2.readBinaryFile('u4/x.pdf')).toString(), 'x');
    });

    await P('webhook: chữ ký đúng → cập nhật dung lượng (KB → byte) trong RAM; sai chữ ký → 401; repo lạ bị bỏ qua', async () => {
        const mk = (name, size, event = 'push') => {
            const body = Buffer.from(JSON.stringify({ repository: { name, size, owner: { login: 'me' } } }));
            const sig = 'sha256=' + crypto.createHmac('sha256', 's3cret').update(body).digest('hex');
            return { body, headers: { 'x-hub-signature-256': sig, 'x-github-event': event } };
        };
        let w = mk('repository-mnha-database-2', 51200);
        const r = await pool.handleWebhook(w.body, w.headers);
        assert.strictEqual(r.bytes, 50 * MB);
        assert.strictEqual(await pool.sizeOf({ repo: 'repository-mnha-database-2' }), 50 * MB);
        w = mk('repository-mnha-database', 1024, 'ping');
        assert.strictEqual((await pool.handleWebhook(w.body, w.headers)).bytes, MB);
        await assert.rejects(pool.handleWebhook(w.body, { ...w.headers, 'x-hub-signature-256': 'sha256=' + '0'.repeat(64) }), (e) => e.status === 401);
        w = mk('repo-khac', 5);
        assert.ok((await pool.handleWebhook(w.body, w.headers)).ignored);
        w = mk('repository-mnha-database-2', 1, 'issues');
        assert.ok((await pool.handleWebhook(w.body, w.headers)).ignored);
    });

    await P('summary cho trang "Web kết nối": từng repo có dung lượng, % và repo đang ghi', async () => {
        const s = await pool.summary({ force: true });
        assert.deepStrictEqual(s.repos.map((r) => r.id), ['0', '1', '2']);
        const by = Object.fromEntries(s.repos.map((r) => [r.id, r]));
        assert.strictEqual(by['0'].bytes, MB);
        assert(by['1'].full && by['1'].pct === 100);
        assert(by['2'].active && !by['2'].full);
        assert.strictEqual(s.limit, 200 * MB);
        assert.strictEqual(by['2'].source, 'webhook');
    });

    await P('secret webhook tự sinh khi không đặt GITHUB_WEBHOOK_SECRET (cố định giữa các instance) + tự gắn webhook cho mọi repo', async () => {
        const e2 = { GITHUB_OWNER: 'me', GITHUB_REPO: 'repository-mnha-database', SESSION_ENC_KEY: 'k'.repeat(40), MAIN_URL: 'https://web.example.com' };
        const hooked = [];
        const mk = () => createPool({ env: e2, base: () => baseClient, createClient: (o) => { if (!extra.has(o.repo)) extra.set(o.repo, fakeClient(o.owner, o.repo)); return extra.get(o.repo); }, ensureWebhook: async (rec) => { hooked.push(rec.repo); return { ok: true }; } });
        const a = mk(), b = mk();
        assert(a.webhookSecret().length >= 32 && a.webhookSecret() === b.webhookSecret());
        const body = Buffer.from(JSON.stringify({ repository: { name: 'repository-mnha-database', size: 2048, owner: { login: 'me' } } }));
        const sig = 'sha256=' + crypto.createHmac('sha256', a.webhookSecret()).update(body).digest('hex');
        assert.strictEqual((await b.handleWebhook(body, { 'x-hub-signature-256': sig, 'x-github-event': 'push' })).bytes, 2 * MB);
        await a.autoSetup({});
        assert.deepStrictEqual(hooked, ['repository-mnha-database', 'repository-mnha-database-1', 'repository-mnha-database-2']);
        await a.autoSetup({});
        assert.strictEqual(hooked.length, 3, 'chỉ chạy 1 lần');
        const local = createPool({ env: { GITHUB_OWNER: 'me', GITHUB_REPO: 'r', SESSION_ENC_KEY: 'k'.repeat(40) }, base: () => baseClient, createClient: () => null, ensureWebhook: async () => { throw new Error('không được gọi'); } });
        assert.ok((await local.autoSetup({ origin: 'http://localhost:3000' })).skipped, 'localhost → không gắn webhook');
    });

    await P('GITHUB_REPO_POOL=off → enabled() = false', async () => {
        const p = createPool({ env: { ...env, GITHUB_REPO_POOL: 'off' }, base: () => baseClient, createClient: () => null });
        assert.strictEqual(p.enabled(), false);
    });

    await P('FILE CHỮ (cpp, asm, html, css, js, txt, h, svg…) luôn ở repo chính; chỉ file tải lên (ảnh, docx…) sang repo phụ; file chữ cũ ở repo phụ vẫn đọc/ghi/xoá đúng', async () => {
        const MAIN = 'repository-mnha-database';
        const act = (await pool.active()).repo;
        assert.notStrictEqual(act, MAIN, 'điều kiện test: repo chính đã đầy, repo đang dùng là repo phụ');
        pool.noteSize(MAIN, 200 * MB, 'webhook');
        for (const f of ['M.java', 'x.py', 'q.sql', 'm.cpp', 'm.asm', 'in.txt', 'h.h', 'p.html', 'p.htm', 's.css', 'a.js', 'i.svg', 'r.md', 'd/.keep']) {
            await gh.writeBinaryFile('u9/codes/html/' + f, Buffer.from('x'), 'm');
            assert(repos.get(MAIN).has('u9/codes/html/' + f), f + ' phải ở repo chính');
            assert(!repos.get(act).has('u9/codes/html/' + f), f + ' không được sang repo phụ');
        }
        await gh.writeBinaryFileBig('u9/codes/cpp/big.cpp', Buffer.from('y'), 'm');
        assert(repos.get(MAIN).has('u9/codes/cpp/big.cpp'));
        for (const f of ['a.png', 'b.jpg', 'c.docx', 'd.pdf', '_media/x/seg0.ts', '_media/x/index.m3u8']) {
            await gh.writeBinaryFile('u9/codes/html/' + f, Buffer.from('z'), 'm');
            assert(repos.get(act).has('u9/codes/html/' + f), f + ' (file tải lên) phải sang repo phụ');
            assert(!repos.get(MAIN).has('u9/codes/html/' + f), f + ' không được ở repo chính');
        }
        // commitFiles (đổi tên thư mục / file): chữ → chính, tải lên → phụ
        await gh.commitFiles([{ path: 'u9/codes/html/n.html', content: Buffer.from('h') }, { path: 'u9/codes/html/n.png', content: Buffer.from('p') }], 'm');
        assert(repos.get(MAIN).has('u9/codes/html/n.html') && !repos.get(act).has('u9/codes/html/n.html'));
        assert(repos.get(act).has('u9/codes/html/n.png') && !repos.get(MAIN).has('u9/codes/html/n.png'));
        // link chia sẻ thư mục có cả file chữ lẫn ảnh → trỏ repo chính (nơi có code)
        await gh.getRepoTree({ force: true });
        assert.strictEqual(gh.repoForDirSync('u9/codes/html').repo, MAIN);
        // file chữ CŨ nằm ở repo phụ: vẫn đọc được; lưu lại → sang repo chính; xoá → sạch ở cả hai nơi
        repos.get(act).set('u9/old/legacy.cpp', Buffer.from('cu'));
        await gh.getRepoTree({ force: true });
        assert.strictEqual((await gh.readBinaryFile('u9/old/legacy.cpp')).toString(), 'cu');
        await gh.writeBinaryFile('u9/old/legacy.cpp', Buffer.from('moi'), 'm');
        assert.strictEqual(repos.get(MAIN).get('u9/old/legacy.cpp').toString(), 'moi');
        await gh.getRepoTree({ force: true });
        assert.strictEqual((await gh.readBinaryFile('u9/old/legacy.cpp')).toString(), 'moi', 'bản ở repo chính được ưu tiên');
        await gh.deleteFile('u9/old/legacy.cpp', 'm');
        assert(!repos.get(MAIN).has('u9/old/legacy.cpp') && !repos.get(act).has('u9/old/legacy.cpp'), 'xoá cả bản cũ sót ở repo phụ');
        assert.strictEqual(pool.isText('u1/codes/_media/a/index.m3u8'), false);
        assert.strictEqual(pool.isText('u1/codes/html/a.PNG'), false);
        assert.strictEqual(pool.isText('u1/codes/html/A.HTML'), true);
    });

    await P('migrate: .java/.py/.sql đang ở repo phụ → chép về repo chính rồi xoá bản phụ; xem trước không sửa gì; ảnh/docx không đụng; lỗi ghi → không xoá', async () => {
        const MAIN = 'repository-mnha-database';
        const act = (await pool.active()).repo;
        assert.notStrictEqual(act, MAIN);
        const sec = repos.get(act), main = repos.get(MAIN);
        sec.set('u7/codes/java/test/Test.java', Buffer.from('class A{}'));
        sec.set('u7/codes/python/a.PY', Buffer.from('print(1)'));
        sec.set('u7/codes/sql/q.sql', Buffer.from('select 1;'));
        sec.set('u7/codes/sql/both.sql', Buffer.from('old'));            // có cả ở repo chính → chỉ xoá bản phụ
        main.set('u7/codes/sql/both.sql', Buffer.from('new'));
        sec.set('u7/codes/emu8086/bt/bai1.asm', Buffer.from('mov ax,1'));
        sec.set('u7/codes/emu8086/bt/lib.inc', Buffer.from('; lib'));
        sec.set('u7/codes/html/pic.png', Buffer.from('png'));
        sec.set('u7/codes/cpp/keep.cpp', Buffer.from('int x;'));         // không thuộc đuôi mặc định
        const before = new Map(sec);
        // xem trước
        const dry = await migrate(pool, { apply: false });
        assert.strictEqual(dry.moved.length, 6);
        assert.deepStrictEqual([...sec.keys()].sort(), [...before.keys()].sort(), 'xem trước không được sửa gì');
        // lỗi ghi vào repo chính → không xoá bản phụ
        const origCommit = baseClient.commitFiles;
        baseClient.commitFiles = async () => { throw new Error('boom'); };
        const bad = await migrate(pool, { apply: true });
        baseClient.commitFiles = origCommit;
        assert(bad.errors.length >= 1);
        assert(sec.has('u7/codes/java/test/Test.java') && sec.has('u7/codes/python/a.PY'), 'lỗi → vẫn giữ bản phụ');
        // chạy thật
        const r = await migrate(pool, { apply: true });
        assert.strictEqual(r.errors.length, 0, JSON.stringify(r.errors));
        assert.strictEqual(r.moved.length, 6);
        assert.strictEqual(main.get('u7/codes/java/test/Test.java').toString(), 'class A{}');
        assert.strictEqual(main.get('u7/codes/python/a.PY').toString(), 'print(1)');
        assert.strictEqual(main.get('u7/codes/sql/q.sql').toString(), 'select 1;');
        assert.strictEqual(main.get('u7/codes/sql/both.sql').toString(), 'new', 'bản repo chính không bị ghi đè');
        for (const f of ['java/test/Test.java', 'python/a.PY', 'sql/q.sql', 'sql/both.sql']) assert(!sec.has('u7/codes/' + f), f + ' phải hết ở repo phụ');
        assert.strictEqual(main.get('u7/codes/emu8086/bt/bai1.asm').toString(), 'mov ax,1', 'emu8086 .asm cũng về repo chính');
        assert(main.has('u7/codes/emu8086/bt/lib.inc') && !sec.has('u7/codes/emu8086/bt/bai1.asm') && !sec.has('u7/codes/emu8086/bt/lib.inc'));
        assert(sec.has('u7/codes/html/pic.png') && !main.has('u7/codes/html/pic.png'), 'ảnh giữ nguyên ở repo phụ');
        assert(sec.has('u7/codes/cpp/keep.cpp'), 'đuôi ngoài danh sách mặc định không bị chuyển');
        // --all: chuyển cả đuôi chữ khác (cpp); ảnh vẫn ở lại
        const all = await migrate(pool, { all: true, apply: true });
        assert.strictEqual(all.errors.length, 0);
        assert(main.has('u7/codes/cpp/keep.cpp') && !sec.has('u7/codes/cpp/keep.cpp'));
        assert(sec.has('u7/codes/html/pic.png'), 'all không động tới file tải lên');
        // chạy lại: không còn gì để chuyển
        const again = await migrate(pool, { apply: true });
        assert.strictEqual(again.moved.length, 0);
        // đọc qua facade vẫn ra đúng
        await gh.getRepoTree({ force: true });
        assert.strictEqual((await gh.readBinaryFile('u7/codes/java/test/Test.java')).toString(), 'class A{}');
    });

    console.log('github-pool: tất cả test đạt');
})();
