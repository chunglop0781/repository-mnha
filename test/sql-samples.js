// test/sql-samples.js — database SQL mẫu (thư mục Example, chỉ đọc): liệt kê, đọc, nạp vào engine, truy vấn được, không trùng thư mục Example của người dùng.
global.window = global;
const R = require('path').join(__dirname, '..') + '/';
const assert = require('assert');
for (const f of ['js/compiler/core/diagnostics.js', 'js/compiler/sql/index.js', 'js/sqlDb.js']) require(R + 'public/' + f);
const samples = require(R + 'services/code/sqlSamples');

assert.strictEqual(samples.SAMPLE_DIR, '@Example');
assert.ok(samples.isSampleDir('@Example') && !samples.isSampleDir('Example') && !samples.isSampleDir(''), 'thư mục Example của người dùng KHÔNG bị coi là mẫu');
const list = samples.list();
assert.deepStrictEqual(list.map((d) => d.file), ['NguyenKimSao_Database_QLDiemTruongDaiHoc.sql', 'NguyenKimSao_QLBanSach.sql', 'NguyenKimSao_QLSinhVien.sql', 'SQL_2_database_MySQL_Workbench.sql', 'test123.sql']);
assert.ok(list.every((d) => d.sample && d.dir === '@Example' && d.path.startsWith('Example/') && d.tables.length));
assert.strictEqual(samples.read('../../etc/passwd').exists, false, 'chặn đường dẫn lạ');
assert.strictEqual(samples.read('khong-co.sql').exists, false);

const nw = samples.read('SQL_2_database_MySQL_Workbench.sql');
assert.ok(nw.exists && Object.keys(nw.schema.db.tables).length === 15);
SqlJs.useDatabase('nw'); SqlJs.importState(SqlDb.fromFiles(nw.schema, nw.csv));
const n = (q) => SqlJs.execute(q)[0].values[0][0];
assert.ok(n('SELECT COUNT(*) FROM Customer') > 0 && n('SELECT COUNT(*) FROM SalesOrder') > 0 && n('SELECT COUNT(*) FROM OrderDetail') > 0);
assert.strictEqual(n('SELECT COUNT(*) FROM stops'), 65);

const t = samples.read('test123.sql');
SqlJs.useDatabase('t'); SqlJs.importState(SqlDb.fromFiles(t.schema, t.csv));
assert.ok(n('SELECT COUNT(*) FROM users') > 0 && n('SELECT COUNT(*) FROM products') > 0);

SqlDb.save('@Example', 'test123.sql', SqlJs.exportState()).then((r) => {
    assert.deepStrictEqual(r, { saved: false, readonly: true }, 'lưu vào database mẫu bị bỏ qua, không gọi máy chủ');
    console.log('sql-samples OK');
});

// ---- sao chép khi ghi: chạy file test123.sql (tick database mẫu test123) với DELETE → mẫu chép sang database của file rồi mới xoá
(async () => {
    const own = new Map();                                   // "dir|file" → { schema, csv }  (database của người dùng, giả GitHub)
    const calls = [];
    global.fetch = async (url, o) => {
        const u = new URL(url, 'http://x'), q = u.searchParams, body = o && o.body ? JSON.parse(o.body) : null;
        calls.push(u.pathname);
        const ok = (j) => ({ ok: true, json: async () => j });
        if (u.pathname.endsWith('/load')) {
            if (samples.isSampleDir(q.get('dir'))) return ok(samples.read(q.get('file')));
            const d = own.get(q.get('dir') + '|' + q.get('file')); return ok(d ? { exists: true, ...JSON.parse(JSON.stringify(d)) } : { exists: false });
        }
        if (u.pathname.endsWith('/save')) { assert.ok(!samples.isSampleDir(body.dir), 'không bao giờ lưu vào mẫu'); if (body.empty) own.delete(body.dir + '|' + body.file); else own.set(body.dir + '|' + body.file, { schema: body.schema, csv: body.csv }); return ok({ ok: true }); }
        throw new Error('url lạ ' + url);
    };
    const els = {}; const stub = () => ({ classList: { toggle() {}, add() {} }, appendChild() {}, set textContent(v) {}, get textContent() { return ''; } });
    global.document = { getElementById: (id) => els[id] || (els[id] = stub()), createElement: () => stub() };
    global.localStorage = { getItem: () => null, setItem() {} };
    require(R + 'public/js/sqlDbPick.js');
    const SAMPLE = '@Example|test123.sql', OWN = 'Bai1|test123.sql';
    const sel = (q) => SqlJs.execute(q)[0].values[0][0];
    const run = async (sql) => {                       // = một lần bấm Chạy: nạp → chạy → lưu
        const { state } = await SqlDbPick.load();
        SqlJs.useDatabase('run'); if (state) SqlJs.importState(state); SqlJs.execute(sql);
        return SqlDbPick.save(SqlJs.exportState());
    };
    SqlDbPick.init({ dir: 'Bai1', file: 'test123.sql' });
    // chọn database mẫu cùng file này (tick)
    const sels = { [OWN]: 1, [SAMPLE]: 1 }; global.localStorage = { getItem: () => JSON.stringify(Object.keys(sels)), setItem() {} };
    SqlDbPick.init({ dir: 'Bai1', file: 'test123.sql' });

    const total = samples.read('test123.sql'); const n0 = SqlDb.csvToGrid(total.csv['users.csv']).values.length;
    let r = await run('SELECT COUNT(*) FROM users');
    assert.strictEqual(own.size, 0, 'chỉ đọc mẫu → không sinh bản sao');
    r = await run('DELETE FROM users WHERE id = 1');
    assert.ok(/sao chép sang database của file Bai1\/test123\.sql/.test(r.text), r.text);
    assert.strictEqual(own.size, 1, 'đã có database riêng của file');
    const mine = own.get('Bai1|test123.sql');
    assert.strictEqual(SqlDb.csvToGrid(mine.csv['users.csv']).values.length, n0 - 1, 'bản sao đã xoá 1 dòng');
    assert.strictEqual(Object.keys(mine.schema.db.tables).length, 5, 'chép nguyên database mẫu (5 bảng)');
    assert.deepStrictEqual(mine.schema.db.overrides, [SAMPLE]);
    assert.strictEqual(SqlDb.csvToGrid(samples.read('test123.sql').csv['users.csv']).values.length, n0, 'mẫu giữ nguyên');
    // lần chạy sau: dùng bản sao, không bị mẫu che/hiện lại dòng đã xoá
    await run('SELECT 1');
    const { state } = await SqlDbPick.load(); SqlJs.useDatabase('chk'); SqlJs.importState(state);
    assert.strictEqual(sel('SELECT COUNT(*) FROM users'), n0 - 1, 'lần sau thấy dữ liệu đã xoá');
    // DROP TABLE trên bản sao không làm bảng mẫu "sống lại"
    await run('DROP TABLE messages');
    const again = await SqlDbPick.load(); SqlJs.useDatabase('chk2'); SqlJs.importState(again.state);
    assert.ok(!('messages' in JSON.parse(SqlJs.exportState()).tables), 'bảng đã DROP không hiện lại từ mẫu');
    console.log('sql-samples copy-on-write OK');
})().catch((e) => { console.error(e); process.exit(1); });
