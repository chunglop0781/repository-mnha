// test/sql-db.js — database SQL lưu CSV ở codes/sql-db: engine → CSV → khôi phục giống hệt; store ghi/đọc/xoá; không còn localStorage.
global.window = global;
const R = require('path').join(__dirname, '..') + '/';
const assert = require('assert');
const store = new Map(); const ls = new Map([['mnha-sql-db-v2:root/a.sql', '{}'], ['khac', '1']]);
global.localStorage = { get length() { return ls.size; }, key: (i) => [...ls.keys()][i] || null, getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
for (const f of ['js/compiler/core/diagnostics.js', 'js/compiler/sql/index.js', 'js/sqlDb.js']) require(R + 'public/' + f);
assert.ok(!ls.has('mnha-sql-db-v2:root/a.sql') && ls.has('khac'), 'dọn tàn dư localStorage cũ, không đụng khoá khác');

const SRC = `CREATE TABLE lop (id INTEGER PRIMARY KEY, ten TEXT NOT NULL UNIQUE);
CREATE TABLE sv (id INTEGER PRIMARY KEY AUTOINCREMENT, ten TEXT, diem REAL, lop_id INTEGER, ghi_chu TEXT);
CREATE INDEX ix ON sv(ten); CREATE VIEW v AS SELECT ten FROM sv;
INSERT INTO lop VALUES (1,'CNTT'),(2,'Điện "tử", 2');
INSERT INTO sv (ten,diem,lop_id,ghi_chu) VALUES ('An',8.5,1,NULL),('Bình',9,1,''),('007',7.25,2,'dòng 1
dòng 2'),('Có,phẩy',10.0,2,'x');
DELETE FROM sv WHERE ten='Bình';`;
SqlJs.useDatabase('t'); SqlJs.execute(SRC);
const before = SqlJs.exportState();
const f = SqlDb.toFiles(before);
assert.deepStrictEqual(Object.keys(f.csv).sort(), ['lop.csv', 'sv.csv']);
assert.ok(f.csv['sv.csv'].includes('"007"') && f.csv['sv.csv'].includes('10.0') && !f.empty);
const back = SqlDb.fromFiles(JSON.parse(JSON.stringify(f.schema)), f.csv);
SqlJs.useDatabase('t2'); SqlJs.importState(back);
assert.deepStrictEqual(JSON.parse(SqlJs.exportState()), JSON.parse(before), 'khôi phục từ CSV giống hệt trạng thái gốc (kiểu số/chuỗi/NULL/rowid)');
assert.strictEqual(SqlDb.toFiles(SqlJs.exportState()).csv['sv.csv'], f.csv['sv.csv'], 'xuất lại ra đúng cùng CSV (để biết "không đổi")');
const sel = (q) => SqlJs.execute(q)[0].values;
assert.deepStrictEqual(sel("SELECT ten, ghi_chu FROM sv WHERE ten='007'"), [['007', 'dòng 1\ndòng 2']]);
assert.deepStrictEqual(sel('SELECT ghi_chu FROM sv WHERE ten=\'An\''), [[null]]);
SqlJs.execute("INSERT INTO sv (ten,diem,lop_id) VALUES ('Mới',1,1)");
assert.deepStrictEqual(sel("SELECT id FROM sv WHERE ten='Mới'"), [[5]], 'AUTOINCREMENT tiếp nối sau khi khôi phục (không dùng lại id đã xoá)');
assert.throws(() => SqlJs.execute("INSERT INTO lop VALUES (3,'CNTT')"), /UNIQUE/i, 'ràng buộc UNIQUE còn hiệu lực');
assert.deepStrictEqual(sel('SELECT * FROM v LIMIT 1').length, 1, 'view còn');
// database trống
SqlJs.useDatabase('t3'); assert.strictEqual(SqlDb.toFiles(SqlJs.exportState()).empty, true);
// CSV: BOM, \r\n (Excel lưu lại), ô trống = NULL
const g = SqlDb.csvToGrid('\uFEFF"a","b"\r\n1,"x"\r\n,"y,z"\r\n');
assert.deepStrictEqual(g, { columns: ['a', 'b'], values: [[1, 'x'], [null, 'y,z']] });

// ---- store (GitHub giả)
(async () => {
  const files = new Map();
  const fakeGh = {
    isConfigured: true, owner: 'o', repo: 'r', branch: 'main',
    async getRepoTree() { return { files: new Map([...files.keys()].map((k) => [k, 's'])), truncated: false }; },
    async readBinaryFileLarge(p) { return files.get(p) || null; },
    async commitFiles(ch) { for (const c of ch) { if (c.remove) files.delete(c.path); else files.set(c.path, c.content); } }
  };
  const gp = require.resolve(R + 'services/githubService.js');
  require.cache[gp] = { id: gp, filename: gp, loaded: true, exports: fakeGh };
  const cs = require(R + 'services/code/codeStore');
  assert.deepStrictEqual(await cs.dbRead('u1', 'bt/lop1', 'a.sql'), { exists: false, folder: 'u1/codes/sql-db/bt/lop1/a' });
  await cs.dbWrite('u1', 'bt/lop1', 'a.sql', f.schema, f.csv);
  await cs.dbWrite('u1', '', 'b.sql', f.schema, { 'lop.csv': f.csv['lop.csv'] });
  assert.ok(files.has('u1/codes/sql-db/bt/lop1/a/_schema.json') && files.has('u1/codes/sql-db/bt/lop1/a/sv.csv'), 'nằm ở codes/sql-db/<thư mục>/<tên file>/');
  assert.ok(![...files.keys()].some((k) => k.includes('/codes/sql/')), 'không đụng codes/sql');
  const r = await cs.dbRead('u1', 'bt/lop1', 'a.sql'); assert.ok(r.exists && r.csv['sv.csv'] === f.csv['sv.csv'] && r.schema.v === 1);
  assert.deepStrictEqual((await cs.dbList('u1')).map((d) => [d.path, d.tables.length]), [['b.sql', 1], ['bt/lop1/a.sql', 2]]);
  assert.deepStrictEqual(await cs.dbList('u2'), [], 'mỗi người một database riêng');
  await cs.dbWrite('u1', 'bt/lop1', 'a.sql', f.schema, { 'lop.csv': f.csv['lop.csv'] });         // bảng bị DROP → file CSV cũ bị xoá
  assert.ok(!files.has('u1/codes/sql-db/bt/lop1/a/sv.csv'));
  await assert.rejects(cs.dbWrite('u1', '', 'c.sql', f.schema, { '../x.csv': 'a' }), /không hợp lệ/);
  await assert.rejects(cs.dbWrite('u1', '../x', 'c.sql', f.schema, {}), /thư mục/);
  await assert.rejects(cs.dbRead('u1', '', 'c.exe'), /Tên file/);
  await cs.dbRemove('u1', 'bt/lop1', 'a.sql');
  assert.ok(files.has('u1/codes/sql-db/b/_schema.json') && ![...files.keys()].some((k) => k.includes('/a/')), 'chỉ xoá đúng database được chọn');
  await assert.rejects(cs.dbRemove('u1', 'bt/lop1', 'a.sql'), /Không tìm thấy/);
  console.log('sql-db: tất cả đạt');
})().catch((e) => { console.error(e); process.exit(1); });
