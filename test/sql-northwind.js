// test/sql-northwind.js — chạy examples/sql-northwind/*.sql bằng engine MySQL của web (SqlEngines), kiểm tra bảng Product có 78 dòng
// (dòng 78 = 'Organic Tea') và CSV xuất ra khớp Product.expected.csv.
global.window = global;
const R = require('path').join(__dirname, '..') + '/';
const fs = require('fs');
const assert = require('assert');
const ls = new Map();
global.localStorage = { get length() { return ls.size; }, key: (i) => [...ls.keys()][i] || null, getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
for (const f of ['js/compiler/core/diagnostics.js', 'js/compiler/sql/index.js', 'js/sqlDb.js', 'js/sqlRoutines.js', 'js/sqlEngines.js']) require(R + 'public/' + f);
const dir = R + 'examples/sql-northwind/';
const src = fs.readFileSync(dir + 'SQL_2_database_MySQL_Workbench.sql', 'utf8');
SqlJs.useDatabase('northwind');
let res = null;
SqlEngines.run('mysql', { source: src, log() {}, done(r) { res = r; } });
assert.ok(res && res.ok, 'chạy file SQL không lỗi: ' + (res && res.error));
const sel = (q) => SqlJs.execute(q)[0].values;
assert.deepStrictEqual(sel('SELECT COUNT(*) FROM Product'), [[78]]);
assert.deepStrictEqual(sel("SELECT productId, productName, unitPrice, unitsInStock, discontinued FROM Product WHERE productName = 'Organic Tea'"), [[78, 'Organic Tea', 18.5, 50, 'Y']]);
const csv = SqlDb.toFiles(SqlJs.exportState()).csv['Product.csv'];
assert.strictEqual(csv.replace(/\r/g, ''), fs.readFileSync(dir + 'Product.expected.csv', 'utf8').replace(/\r/g, ''), 'CSV xuất ra khớp Product.expected.csv');
console.log('sql-northwind: tất cả đạt');
