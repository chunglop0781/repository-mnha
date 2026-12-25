// test/sql-mysql8.js — chế độ MySQL: hàm cửa sổ, WITH ROLLUP, TRIM(BOTH…), VALUES ROW, LATERAL, EXPLAIN.
global.window = global;
const R = require('path').join(__dirname, '..') + '/public/';
const assert = require('assert');
for (const f of ['js/compiler/core/diagnostics.js', 'js/compiler/sql/index.js', 'js/sqlErrors.js', 'js/sqlRoutines.js', 'js/sqlEngines.js']) require(R + f);
let n = 0;
function run(src) {
  SqlJs.useDatabase('m' + (n++));
  const out = []; let err = null;
  SqlEngines.run('mysql', { source: `create table e(id int primary key, d varchar(5), s int);
    insert into e values (1,'IT',10),(2,'IT',30),(3,'IT',30),(4,'HR',5),(5,'HR',null);\n` + src,
    log: (t, k, x) => { if (x && x.sql) x.sql.forEach((r) => out.push(r)); }, done: (r) => { err = r.error; } });
  return { out, err };
}
function eq(sql, rows, cols) {
  const r = run(sql); assert.ok(!r.err, sql + '\n' + r.err);
  const last = r.out[r.out.length - 1];
  const got = last.values.map((row) => row.map((v) => (v && typeof v === 'object' ? v.valueOf() : v)));
  assert.deepStrictEqual(got, rows, sql + ' → ' + JSON.stringify(got));
  if (cols) assert.deepStrictEqual(last.columns, cols, sql);
}
const fails = (sql, re) => { const r = run(sql); assert.ok(r.err && re.test(r.err), sql + ' → ' + r.err); };

// ── hàm cửa sổ
eq('select id, row_number() over(partition by d order by s desc, id) from e order by id', [[1, 3], [2, 1], [3, 2], [4, 1], [5, 2]]);
eq('select id, rank() over w, dense_rank() over w from e window w as (order by s desc) order by id', [[1, 3, 2], [2, 1, 1], [3, 1, 1], [4, 4, 3], [5, 5, 4]]);
eq('select id, sum(s) over(order by s) as x from e order by id', [[1, 15], [2, 75], [3, 75], [4, 5], [5, null]]);
eq('select id, sum(s) over(order by id rows between 1 preceding and current row) from e order by id', [[1, 10], [2, 40], [3, 60], [4, 35], [5, 5]]);
eq('select id, count(*) over(), max(s) over(partition by d) from e order by id', [[1, 5, 30], [2, 5, 30], [3, 5, 30], [4, 5, 5], [5, 5, 5]]);
eq('select id, lag(s) over(order by id), lead(s,1,0) over(order by id) from e order by id', [[1, null, 30], [2, 10, 30], [3, 30, 5], [4, 30, null], [5, 5, 0]]);
eq('select id, first_value(s) over w, last_value(s) over w, nth_value(s,2) over w, ntile(2) over w from e window w as (order by id) order by id',
  [[1, 10, 10, null, 1], [2, 10, 30, 30, 1], [3, 10, 30, 30, 1], [4, 10, 5, 30, 2], [5, 10, null, 30, 2]]);
eq('select d, sum(s), rank() over(order by sum(s) desc) from e group by d order by d', [['HR', 5, 2], ['IT', 70, 1]]);
eq('select id from e order by row_number() over(order by s desc, id)', [[2], [3], [1], [4], [5]]);
eq('select * from (select id, row_number() over(partition by d order by id) rn from e) t where rn = 1 order by id', [[1, 1], [4, 1]]);
eq('with t as (select id, sum(s) over(partition by d) tong from e) select id, tong from t order by tong, id', [[4, 5], [5, 5], [1, 70], [2, 70], [3, 70]]);
eq('select id, count(*) over(w order by id) from e window w as (partition by d) order by id', [[1, 1], [2, 2], [3, 3], [4, 1], [5, 2]]);
eq('select id, count(s) over(order by s range between 5 preceding and 5 following) from e order by id', [[1, 2], [2, 2], [3, 2], [4, 2], [5, 0]]);
eq('select percent_rank() over(order by id), cume_dist() over(order by id) from e order by id limit 2', [[0, 0.2], [0.25, 0.4]]);
fails('select id from e where row_number() over() = 1', /3593/);
fails('select row_number() over w from e', /3579/);
fails('select sum(s) over(w order by id) from e window w as (order by s)', /3583/);
fails('select sum(s) over w from e window w as (), w as ()', /3591/);
fails('select sum(s) over(rows between unbounded following and current row) from e', /3584/);
fails('select sum(s) over(rows between current row and 1 preceding) from e', /3586/);
fails('select sum(s) over(order by d range 1 preceding) from e', /3587/);
fails('select ntile(0) over() from e', /1210/);
fails('select row_number() from e', /1064/);
fails('select group_concat(s) over() from e', /1235/);
fails('select d, row_number() over(order by id) from e group by d', /1055/);

// ── WITH ROLLUP
eq('select d, sum(s) from e group by d with rollup', [['HR', 5], ['IT', 70], [null, 75]]);
eq('select d, s, count(*) from e group by d, s with rollup', [['HR', null, 1], ['HR', 5, 1], ['HR', null, 2], ['IT', 10, 1], ['IT', 30, 2], ['IT', null, 3], [null, null, 5]]);
eq("select if(grouping(d), 'Tong', d) g, count(*) from e group by d with rollup having count(*) > 2", [['IT', 3], ['Tong', 5]]);
eq("select ifnull(d,'Tong'), count(*) c from e group by d with rollup order by c", [['HR', 2], ['IT', 3], ['Tong', 5]]);
eq("select coalesce(e.d,'Tong') k, grouping(d) from e group by d with rollup", [['HR', 0], ['IT', 0], ['Tong', 1]]);
eq('select d, count(*) from e where id > 99 group by d with rollup', []);
eq('select d, count(*) from e group by 1 order by 1', [['HR', 2], ['IT', 3]]);
fails('select d, grouping(s) from e group by d with rollup', /3602/);
fails('select grouping(d) from e group by d', /1111/);

// ── TRIM
eq("select trim(both 'x' from 'xxaxx'), trim(leading 'x' from 'xxaxx'), trim(trailing 'x' from 'xxaxx'), trim('ab' from 'ababcab'), trim(both from '  a  '), trim('  b ')", [['a', 'axx', 'xxa', 'c', 'a', 'b']]);
eq("select trim(both 'xy' from 'xyxax'), trim(leading null from 'a'), trim(both '' from 'a')", [['xax', null, 'a']]);
eq("select trim(leading from '  a '), trim(trailing from ' a  ')", [['a ', ' a']]);

// ── VALUES ROW
eq("values row(1,'a'), row(2,'b')", [[1, 'a'], [2, 'b']], ['column_0', 'column_1']);
eq('values row(2), row(1) order by column_0', [[1], [2]]);
eq('select x+y from (values row(1,2), row(3,4)) as v(x,y)', [[3], [7]]);
eq("insert into e values row(6,'QA',1), row(7,'QA',2); select count(*) from e", [[7]]);
fails('values row(1,2), row(3)', /1136/);
fails('select * from (select 1, 2) t(a)', /1353/);

// ── LATERAL
eq('select d.d, t.s from (select distinct d from e) d, lateral (select s from e where e.d = d.d order by s desc limit 1) t order by d.d', [['HR', 5], ['IT', 30]]);
eq('select a.id, t.n from e a left join lateral (select b.id n from e b where b.id = a.id + 1 and a.id < 3) t on true order by a.id', [[1, 2], [2, 3], [3, null], [4, null], [5, null]]);
eq('select a.id, t.c from e a join lateral (select count(*) c from e b where b.d = a.d) t on t.c > 2 order by a.id', [[1, 3], [2, 3], [3, 3]]);
eq('select a.id, t.x from e a cross join lateral (select a.id * 10 as x) t where a.id < 3 order by 1', [[1, 10], [2, 20]]);
eq('select * from e a, lateral (select a.id as q) t where a.id > 99', []);

// ── EXPLAIN
const HEAD = ['id', 'select_type', 'table', 'partitions', 'type', 'possible_keys', 'key', 'key_len', 'ref', 'rows', 'filtered', 'Extra'];
const ex = (sql) => { const r = run(sql); assert.ok(!r.err, sql + '\n' + r.err); const x = r.out[r.out.length - 1]; assert.deepStrictEqual(x.columns, HEAD); return x.values.map((v) => v.map((c) => (c && typeof c === 'object' ? c.valueOf() : c))); };
let p = ex("explain select * from e where d = 'IT' order by s");
assert.deepStrictEqual([p[0][2], p[0][4], p[0][9], p[0][11]], ['e', 'ALL', 5, 'Using where; Using filesort']);
p = ex('explain select * from e where id = 2'); assert.deepStrictEqual([p[0][4], p[0][6], p[0][7], p[0][8], p[0][9]], ['const', 'PRIMARY', '4', 'const', 1]);
p = ex('explain select * from e a join e b on b.id = a.s'); assert.deepStrictEqual([p[0][4], p[1][4], p[1][8]], ['ALL', 'eq_ref', 'mnha.a.s']);
p = ex("create index ix on e(d); explain select * from e where d = 'HR'"); assert.deepStrictEqual([p[0][4], p[0][6], p[0][9]], ['ref', 'ix', 2]);
p = ex('explain select * from e where id > 2'); assert.strictEqual(p[0][4], 'range');
p = ex('explain select id from e union select id from e'); assert.deepStrictEqual(p.map((r) => r[1]), ['PRIMARY', 'UNION', 'UNION RESULT']);
p = ex('explain select * from (select d, count(*) from e group by d) t'); assert.deepStrictEqual(p.map((r) => [r[1], r[2]]), [['PRIMARY', '<derived2>'], ['DERIVED', 'e']]);
p = ex('explain select * from e where id in (select id from e where s > (select avg(s) from e x where x.d = e.d))'); assert.strictEqual(p.length, 3);
p = ex('explain select 1'); assert.strictEqual(p[0][11], 'No tables used');
p = ex('desc select * from e'); assert.strictEqual(p.length, 1);
eq('explain delete from e; select count(*) from e', [[5]]);
eq('explain update e set s = 0 where id = 1; select s from e where id = 1', [[10]]);
eq('explain insert into e values (9,\'a\',1); select count(*) from e', [[5]]);
eq('describe e; select 1', [[1]]);
fails('explain select * from khong_co', /1146/);
fails('explain select khong from e', /1054/);
fails('explain delete from e where khong = 1', /1054/);

// ── không làm hỏng tên cũ
eq('select 1 as over, 2 as rows, 3 as lateral, 4 as rollup, 5 as window', [[1, 2, 3, 4, 5]]);
console.log('sql-mysql8: đạt');
