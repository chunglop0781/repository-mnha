// test/sql-join.js — chế độ MySQL: JOIN giống MySQL 8.0 (đã đối chiếu với máy chủ thật).
global.window = global;
const R = require('path').join(__dirname, '..') + '/public/';
const assert = require('assert');
for (const f of ['js/compiler/core/diagnostics.js', 'js/compiler/sql/index.js', 'js/sqlErrors.js', 'js/sqlRoutines.js', 'js/sqlEngines.js']) require(R + f);
let n = 0;
function run(sql) {
  SqlJs.useDatabase('j' + (n++));
  const out = []; let err = null;
  SqlEngines.run('mysql', { source: `create table d(id int primary key, ten varchar(10));
    create table e(id int primary key, name varchar(10), department_id int);
    insert into d values (1,'NS'),(2,'IT'),(3,'MK');
    insert into e values (1,'An',1),(2,'Binh',2),(3,'Nam',null);\n` + sql,
    log: (t, k, x) => { if (x && x.sql) x.sql.forEach((r) => out.push(r)); }, done: (r) => { err = r.error; } });
  return { last: out[out.length - 1], err };
}
function rows(sql, expected, cols) {
  const r = run(sql); assert.ok(!r.err, sql + '\n' + r.err);
  assert.deepStrictEqual(r.last.values.map((v) => v.map((x) => (x && typeof x === 'object' ? x.valueOf() : x))), expected, sql);
  if (cols) assert.deepStrictEqual(r.last.columns, cols, sql);
}
const fails = (sql, code) => { const r = run(sql); assert.ok(r.err && String(r.err).includes('ERROR ' + code), sql + ' → ' + r.err); };

// cột không ghi tên bảng chỉ có ở e → điều kiện so e với chính nó (giống MySQL thật)
rows('select count(*) from e inner join d on e.department_id = department_id', [[6]]);
rows('select count(*) from e left join d on e.department_id = department_id', [[7]]);
rows('select count(*) from e inner join d on e.department_id = d.id', [[2]]);
rows('select count(*) from e straight_join d on e.department_id = d.id', [[2]]);
rows('select count(*) from e full join d on 1=1', [[9]]);
fails('select * from e left join d', 1064);
fails('select * from e right join d', 1064);
fails('select * from e full outer join d on e.department_id = d.id', 1064);
fails('select e.name from e full join d on e.department_id = d.id', 1054);
fails('select * from e, d join e x on e.id = x.id', 1054);
fails('select * from e join d on id = 1', 1052);
rows('select * from d right join e using(id) order by id', [[1, 'An', 1, 'NS'], [2, 'Binh', 2, 'IT'], [3, 'Nam', null, 'MK']], ['id', 'name', 'department_id', 'ten']);
rows('update e join d on e.department_id = d.id set e.name = d.ten; select name from e order by id', [['NS'], ['IT'], ['Nam']]);
rows('update e set e.name = \'x\' where e.id = 1; select name from e where id = 1', [['x']]);
rows('delete e from e left join d on e.department_id = d.id where d.id is null; select id from e order by id', [[1], [2]]);
rows('delete from e using e join d on e.department_id = d.id; select id from e', [[3]]);
console.log('sql-join: đạt');

// tên cột hiển thị giống MySQL: giữ đúng đoạn đã gõ
rows('select count(e.id) from e', [[3]], ['count(e.id)']);
rows('select COUNT( e.id ), count(*) from e', [[3, 3]], ['COUNT( e.id )', 'count(*)']);
rows("select concat(name,'-x'), 'a b', id+1 n from e where id = 1", [['An-x', 'a b', 2]], ["concat(name,'-x')", 'a b', 'n']);
rows('select * from (select count(id) from e) t', [[3]], ['count(id)']);
rows('create procedure p() begin select count(e.id) from e; end; call p()', [[3]], ['count(e.id)']);
