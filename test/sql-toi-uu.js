// test/sql-toi-uu.js — chế độ MySQL: hash join / chỉ mục phải cho cùng kết quả như quét vòng lặp.
global.window = global;
const R = require('path').join(__dirname, '..') + '/public/';
const assert = require('assert');
for (const f of ['js/compiler/core/diagnostics.js', 'js/compiler/sql/index.js', 'js/sqlErrors.js', 'js/sqlRoutines.js', 'js/sqlEngines.js']) require(R + f);
let n = 0;
function rows(sql) {
  SqlJs.useDatabase('o' + (n++));
  const out = []; let err = null;
  SqlEngines.run('mysql', { source: `create table sv(ma varchar(5) primary key, lop varchar(5));
    create table kq(id int primary key, ma varchar(5), diem int);
    insert into sv values ('A','L1'),('B','L1'),('C',null);
    insert into kq values (1,'A',5),(2,'A',9),(3,'B',3),(4,null,7);\n` + sql,
    log: (t, k, x) => { if (x && x.sql) x.sql.forEach((r) => out.push(r)); }, done: (r) => { err = r.error; } });
  assert.ok(!err, sql + '\n' + err);
  return out[out.length - 1].values.map((v) => v.map((x) => (x && typeof x === 'object' ? x.valueOf() : x)));
}
const eq = (sql, expected) => assert.deepStrictEqual(rows(sql), expected, sql);
eq('select sv.ma, diem from sv join kq on sv.ma = kq.ma', [['A', 5], ['A', 9], ['B', 3]]);
eq('select sv.ma, diem from sv, kq where sv.ma = kq.ma and diem > 4', [['A', 5], ['A', 9]]);
eq('select ma from sv s where exists (select 1 from kq k where k.ma = s.ma)', [['A'], ['B']]);
eq('select ma, (select max(diem) from kq k where k.ma = s.ma) from sv s', [['A', 9], ['B', 3], ['C', null]]);
eq('select ma, (select count(*) from kq k where k.ma = s.ma or k.id = 4) from sv s', [['A', 3], ['B', 2], ['C', 1]]);
eq("update kq set diem = 0 where ma = 'A'; select ma, (select sum(diem) from kq k where k.ma = s.ma) from sv s where ma = 'A'", [['A', 0]]);
console.log('ok');
