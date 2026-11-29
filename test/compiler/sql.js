'use strict';
// So sánh engine SQL của dự án với sqlite3 thật (Python). Dùng: node test/compiler/sql.js [lọc]
// Cần python3 có module sqlite3. Mỗi case là một kịch bản (mảng câu lệnh) chạy trên CSDL mới.
const { execFileSync } = require('child_process');
require('./harness.js');
const filt = process.argv[2] || '';

const T = `CREATE TABLE emp(id INTEGER PRIMARY KEY, name TEXT NOT NULL, dept TEXT, salary REAL, age INT, mgr INT)`;
const E = [`INSERT INTO emp VALUES (1,'An','IT',1500.5,30,NULL),(2,'Binh','IT',1200,25,1),(3,'Chi','HR',900,41,1),(4,'Dung','HR',NULL,35,3),(5,'Em','Ops',1000,22,3),(6,'Phuc','IT',1500.5,28,2)`];
const D = `CREATE TABLE dept(code TEXT PRIMARY KEY, title TEXT, budget INT)`;
const DD = [`INSERT INTO dept VALUES ('IT','Cong nghe',100),('HR','Nhan su',50),('Fin','Tai chinh',70)`];
const base = [T, ...E, D, ...DD];
const Q = (qs) => [...base, ...qs];

const cases = [
  // --- 4 nghi vấn ban đầu ---
  ['update x=x+1', [
    `CREATE TABLE t(id INTEGER PRIMARY KEY, x INT)`,
    `INSERT INTO t VALUES (1,5),(2,NULL),(3,-1)`,
    `UPDATE t SET x = x + 1`,
    `SELECT * FROM t ORDER BY id`,
    `UPDATE t SET x = x * 2, id = id + 10 WHERE x > 0`,
    `SELECT * FROM t ORDER BY id`
  ]],
  ['update swap', [
    `CREATE TABLE t(id INTEGER PRIMARY KEY, a INT, b INT)`,
    `INSERT INTO t VALUES (1, 10, 20), (2, 30, 40)`,
    `UPDATE t SET a = b, b = a`,
    `SELECT * FROM t ORDER BY id`
  ]],
  ['null cmp', [
    `SELECT NULL = NULL, NULL <> NULL, NULL IS NULL, NULL IS NOT NULL, 1 = NULL, NOT NULL, NULL AND 0, NULL OR 1, NULL AND 1, NULL OR 0`
  ]],
  ['null where', [
    `CREATE TABLE t(a INT)`,
    `INSERT INTO t VALUES (1),(NULL),(3)`,
    `SELECT * FROM t WHERE a = NULL`,
    `SELECT * FROM t WHERE a IS NULL`,
    `SELECT * FROM t WHERE a != 1`,
    `SELECT * FROM t WHERE NOT a = 1`,
    `SELECT count(*), count(a), sum(a), avg(a), min(a), max(a) FROM t`
  ]],
  ['between', [
    `SELECT 5 BETWEEN 1 AND 10, 5 NOT BETWEEN 1 AND 10, NULL BETWEEN 1 AND 2, 'b' BETWEEN 'a' AND 'c', 2 BETWEEN 3 AND 1`
  ]],
  ['case', [
    `SELECT CASE WHEN 1>2 THEN 'a' WHEN 2>1 THEN 'b' ELSE 'c' END, CASE 3 WHEN 1 THEN 'x' WHEN 3 THEN 'y' END, CASE WHEN NULL THEN 1 ELSE 2 END, CASE 5 WHEN 1 THEN 'q' END`
  ]],
  ['concat', [
    `SELECT 'a'||'b'||1, 'x'||NULL, 1||2, 1.5||'z', 'a' || 'b' = 'ab'`
  ]],
  ['union', [
    `SELECT 1 UNION SELECT 2 UNION SELECT 1 ORDER BY 1 DESC`,
    `SELECT 1 UNION ALL SELECT 1`,
    `SELECT 1 AS a, 'x' UNION SELECT 2, 'y'`,
    `SELECT 1 INTERSECT SELECT 1`,
    `SELECT 1 EXCEPT SELECT 1`,
    `SELECT 2 UNION SELECT 1 ORDER BY 1`,
    `SELECT 1 UNION SELECT 1, 2`
  ]],
  ['insert parens & quotes', [
    `CREATE TABLE t(a TEXT, b TEXT)`,
    `INSERT INTO t VALUES ('(', ')'), ('a(b)c', 'x,y'), ('it''s', 'say "hi"')`,
    `SELECT * FROM t`
  ]],
  // --- số học, ép kiểu, affinity ---
  ['int vs real div', [
    `SELECT 7 / 2, 7 / 2.0, 7.0 / 2, -7 / 2, 7 % 2, 7 / 0, 7.0 / 0.0, typeof(7/2), typeof(7/2.0)`
  ]],
  ['affinity & comparisons', [
    `CREATE TABLE t(i INT, r REAL, tx TEXT, n NUMERIC)`,
    `INSERT INTO t VALUES ('42', '3', 123, '5.0')`,
    `SELECT typeof(i), i, typeof(r), r, typeof(tx), tx, typeof(n), n FROM t`,
    `SELECT i = '42', tx = 123, r = 3, '10' < 2, 10 < '2' FROM t`
  ]],
  ['cast & typeof', [
    `SELECT CAST('42abc' AS INTEGER), CAST('3.5' AS REAL), CAST(123 AS TEXT), CAST(NULL AS INT), typeof(NULL), typeof(1), typeof(1.5), typeof('a')`
  ]],
  ['precedence', [
    `SELECT 1 + 2 * 3, (1 + 2) * 3, 'a' || 'b' = 'ab', NOT 0 AND 1, 1 OR 0 AND 0, 1 + 2 || 'x'`
  ]],
  // --- LIKE, GLOB, IN, EXISTS ---
  ['like & glob', [
    `SELECT 'Hello' LIKE 'he%', 'Hello' LIKE 'h_llo', 'a%b' LIKE 'a!%b' ESCAPE '!', 'abc' NOT LIKE 'a%', NULL LIKE '%', 'abc' GLOB 'a*c', 'abc' GLOB 'A*'`
  ]],
  ['in & exists', Q([
    `SELECT name FROM emp WHERE dept IN ('IT', 'Ops') ORDER BY id`,
    `SELECT name FROM emp WHERE dept NOT IN ('IT', NULL) ORDER BY id`,
    `SELECT 1 IN (1, NULL), 2 IN (1, NULL), 2 NOT IN (1, NULL), NULL IN (1, 2), 1 IN ()`,
    `SELECT title FROM dept d WHERE EXISTS (SELECT 1 FROM emp e WHERE e.dept = d.code) ORDER BY code`,
    `SELECT title FROM dept d WHERE NOT EXISTS (SELECT 1 FROM emp e WHERE e.dept = d.code) ORDER BY code`
  ])],
  // --- JOINs ---
  ['joins', Q([
    `SELECT e.name, d.title FROM emp e INNER JOIN dept d ON e.dept = d.code ORDER BY e.id`,
    `SELECT d.code, e.name FROM dept d LEFT JOIN emp e ON d.code = e.dept ORDER BY d.code, e.id`,
    `SELECT a.name, b.name FROM emp a JOIN emp b ON a.mgr = b.id ORDER BY a.id`,
    `SELECT d.code, count(e.id) FROM dept d LEFT JOIN emp e ON d.code = e.dept GROUP BY d.code ORDER BY d.code`
  ])],
  ['join using & natural', [
    `CREATE TABLE t1(id INT, a TEXT)`,
    `CREATE TABLE t2(id INT, b TEXT)`,
    `INSERT INTO t1 VALUES (1,'x'),(2,'y')`,
    `INSERT INTO t2 VALUES (2,'q'),(3,'r')`,
    `SELECT * FROM t1 JOIN t2 USING(id) ORDER BY id`,
    `SELECT * FROM t1 NATURAL JOIN t2 ORDER BY id`,
    `SELECT * FROM t1 LEFT JOIN t2 USING(id) ORDER BY id`
  ]],
  // --- GROUP BY, HAVING, Aggregates ---
  ['group & having', Q([
    `SELECT dept, count(*), sum(salary), round(avg(salary),2), min(age), max(age) FROM emp GROUP BY dept HAVING count(*) >= 2 ORDER BY dept`,
    `SELECT count(DISTINCT dept), group_concat(name, ',') FROM emp WHERE dept = 'IT'`,
    `SELECT count(*), sum(salary), total(salary) FROM emp WHERE dept = 'None'`
  ])],
  // --- ORDER BY, LIMIT, OFFSET, DISTINCT ---
  ['order limit distinct', Q([
    `SELECT DISTINCT dept FROM emp ORDER BY dept DESC`,
    `SELECT name, salary FROM emp ORDER BY salary ASC, id DESC LIMIT 3 OFFSET 1`,
    `SELECT name FROM emp ORDER BY 1 DESC LIMIT 2`
  ])],
  // --- Subqueries & CTEs ---
  ['subqueries', Q([
    `SELECT name FROM emp e WHERE salary > (SELECT avg(salary) FROM emp WHERE dept = e.dept) ORDER BY id`,
    `SELECT s.dept, s.c FROM (SELECT dept, count(*) AS c FROM emp GROUP BY dept) s ORDER BY s.c DESC, s.dept`
  ])],
  ['cte & recursive', [
    `WITH RECURSIVE cnt(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 5) SELECT x FROM cnt`,
    `WITH a AS (SELECT 1 AS v), b AS (SELECT v + 10 AS v FROM a) SELECT v FROM b`
  ]],
  // --- INSERT variants, UPSERT, RETURNING, DELETE, TRANSACTIONS ---
  ['insert & upsert', [
    `CREATE TABLE t(id INTEGER PRIMARY KEY, a TEXT UNIQUE, n INT DEFAULT 0)`,
    `INSERT INTO t(id,a) VALUES (1,'x'),(2,'y')`,
    `INSERT OR IGNORE INTO t(id,a) VALUES (3,'x'),(4,'z')`,
    `INSERT OR REPLACE INTO t(id,a,n) VALUES (5,'x',9)`,
    `REPLACE INTO t(id,a) VALUES (2,'q')`,
    `SELECT * FROM t ORDER BY id`,
    `INSERT OR ABORT INTO t(id,a) VALUES (6,'q')`,
    `INSERT INTO t(id,a) VALUES (7,'ok'),(8,'q')`,
    `SELECT count(*) FROM t`,
    `INSERT INTO t(id,a) VALUES (1,'dup') ON CONFLICT(id) DO NOTHING`,
    `INSERT INTO t(id,a,n) VALUES (1,'dup',5) ON CONFLICT(id) DO UPDATE SET a = excluded.a, n = n + excluded.n`,
    `SELECT * FROM t WHERE id = 1`,
    `INSERT INTO t(a) VALUES ('new') RETURNING id, a, n`
  ]],
  ['delete all & returning', [
    `CREATE TABLE t(id INTEGER PRIMARY KEY, v TEXT)`,
    `INSERT INTO t VALUES (1,'a'),(2,'b'),(3,'c')`,
    `DELETE FROM t WHERE id = 2 RETURNING id, v`,
    `SELECT count(*) FROM t`,
    `DELETE FROM t`,
    `SELECT count(*) FROM t`
  ]],
  ['tx & savepoints', [
    `CREATE TABLE t(x INT)`,
    `INSERT INTO t VALUES (1)`,
    `BEGIN`,
    `INSERT INTO t VALUES (2)`,
    `SAVEPOINT sp1`,
    `INSERT INTO t VALUES (3)`,
    `ROLLBACK TO sp1`,
    `RELEASE sp1`,
    `COMMIT`,
    `SELECT * FROM t ORDER BY x`,
    `BEGIN`,
    `DELETE FROM t`,
    `ROLLBACK`,
    `SELECT * FROM t ORDER BY x`
  ]],
  // --- Scalar functions ---
  ['scalar funcs', [
    `SELECT lower('AbC'), upper('AbC'), length('hello'), substr('abcdef', 2, 3), substr('abcdef', -2), trim('  hi  '), replace('ababa', 'ba', 'X'), instr('hello', 'll')`,
    `SELECT abs(-5), round(3.14159, 2), coalesce(NULL, NULL, 7, 8), ifnull(NULL, 9), nullif(5, 5), nullif(5, 6), iif(1<2, 'yes', 'no')`,
    `SELECT date('2025-01-15', '+1 month', '+2 days'), strftime('%Y-%m', '2025-03-20')`
  ]],
  // --- Views, Alter, Constraints, Errors ---
  ['views & alter', [
    `CREATE TABLE t(a INT, b TEXT)`,
    `INSERT INTO t VALUES (1,'x'),(2,'y')`,
    `CREATE VIEW v AS SELECT a, b FROM t WHERE a > 1`,
    `SELECT * FROM v`,
    `ALTER TABLE t ADD COLUMN c INT DEFAULT 10`,
    `ALTER TABLE t RENAME COLUMN b TO label`,
    `SELECT * FROM t ORDER BY a`,
    `DROP VIEW v`
  ]],
  ['upsert unqualified col', [
    `CREATE TABLE t(k TEXT PRIMARY KEY, n INT)`,
    `INSERT INTO t VALUES ('a', 1), ('b', 2)`,
    `INSERT INTO t VALUES ('a', 5) ON CONFLICT(k) DO UPDATE SET n = n + excluded.n`,
    `SELECT * FROM t ORDER BY k`
  ]],
  ['collate & nulls in group', [
    `CREATE TABLE t(k TEXT COLLATE NOCASE, v INT)`,
    `INSERT INTO t VALUES ('a', 1), ('A', 2), (NULL, 3), (NULL, 4)`,
    `SELECT k = 'A', count(*) FROM t GROUP BY k ORDER BY k`,
    `SELECT * FROM t ORDER BY v DESC NULLS FIRST`
  ]],
  ['comments & strings', [
    `SELECT 1 -- comment
, 2 /* inline */ , '--not comment' AS s`
  ]],
  ['autoincrement & composite pk', [
    `CREATE TABLE t(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)`,
    `INSERT INTO t(name) VALUES ('a'), ('b')`,
    `DELETE FROM t WHERE id = 2`,
    `INSERT INTO t(name) VALUES ('c')`,
    `SELECT * FROM t ORDER BY id`,
    `CREATE TABLE cp(a INT, b INT, v TEXT, PRIMARY KEY(a, b))`,
    `INSERT INTO cp VALUES (1, 1, 'x'), (1, 2, 'y')`,
    `INSERT INTO cp VALUES (1, 1, 'dup')`,
    `SELECT * FROM cp ORDER BY a, b`
  ]],
  ['having without group by', [
    `CREATE TABLE t(x INT)`,
    `INSERT INTO t VALUES (1), (2), (3)`,
    `SELECT sum(x) FROM t HAVING sum(x) > 5`,
    `SELECT sum(x) FROM t HAVING sum(x) > 100`
  ]],
  ['insert into select', [
    `CREATE TABLE a(x INT, y TEXT)`,
    `CREATE TABLE b(x INT, y TEXT)`,
    `INSERT INTO a VALUES (1,'p'),(2,'q')`,
    `INSERT INTO b SELECT x*10, y||'!' FROM a`,
    `SELECT * FROM b ORDER BY x`
  ]],
  ['errors', [
    `CREATE TABLE t(a INT NOT NULL, b INT CHECK(b > 0))`,
    `INSERT INTO t VALUES (NULL, 1)`,
    `INSERT INTO t VALUES (1, -5)`,
    `SELECT b FROM t`,
    `SELECT count(*) FROM t WHERE count(*) > 1`,
    `SELECT 1 FROM nonexistent`
  ]]
];

const flt = cases.filter(c => c[0].includes(filt));
const oracle = JSON.parse(execFileSync('python3', [__dirname + '/sql-oracle.py'], {
  input: JSON.stringify(flt.map(c => c[1])),
  maxBuffer: 1 << 26
}).toString());

oracle.forEach(cs => cs.forEach(r => (r.rows || []).forEach(row => row.forEach(c => {
  if (c[0] === 'r' && typeof c[1] === 'string') {
    c[1] = c[1] === 'inf' ? Infinity : c[1] === '-inf' ? -Infinity : NaN;
  }
}))));

function normVal(v) {
  if (v === null || v === undefined) return ['n', null];
  if (typeof v === 'number') return ['num', v];
  return ['s', String(v)];
}
function normOracleVal(c) {
  if (c[0] === 'n') return ['n', null];
  if (c[0] === 'i' || c[0] === 'r') return ['num', c[1]];
  return ['s', c[1]];
}
function eqNum(a, b) {
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  if (a === b) return true;
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

let pass = 0, fail = 0;
flt.forEach(([name, stmts], ci) => {
  SqlJs.reset();
  let ok = true, msg = '';
  for (let si = 0; si < stmts.length; si++) {
    const exp = oracle[ci][si];
    let got;
    try {
      const rs = SqlJs.execute(stmts[si]);
      if (rs.length) got = { cols: rs[0].columns, rows: rs[0].values.map(r => r.map(normVal)) };
      else got = { ok: true };
    } catch (e) {
      got = { err: e.message };
    }
    if (exp.err) {
      if (!got.err) { ok = false; msg += `  stmt[${si}] ${stmts[si]}\n    sqlite ERR: ${exp.err}\n    ours OK:    ${JSON.stringify(got)}\n`; }
    } else if (exp.ok) {
      if (!got.ok) { ok = false; msg += `  stmt[${si}] ${stmts[si]}\n    sqlite OK\n    ours: ${JSON.stringify(got)}\n`; }
    } else {
      const erows = exp.rows.map(r => r.map(normOracleVal));
      const sameCols = got.cols && got.cols.length === exp.cols.length && got.cols.every((c, idx) => c.toLowerCase() === exp.cols[idx].toLowerCase());
      const sameRows = got.rows && got.rows.length === erows.length && got.rows.every((r, ri) =>
        r.length === erows[ri].length && r.every((v, vi) => {
          const ev = erows[ri][vi];
          if (v[0] !== ev[0]) return false;
          if (v[0] === 'num') return eqNum(v[1], ev[1]);
          return v[1] === ev[1];
        })
      );
      if (!sameCols || !sameRows) {
        ok = false;
        msg += `  stmt[${si}] ${stmts[si]}\n    sqlite: ${JSON.stringify({ cols: exp.cols, rows: erows })}\n    ours:   ${JSON.stringify(got)}\n`;
      }
    }
  }
  if (ok) pass++;
  else { fail++; console.log(`✘ ${name}\n${msg}`); }
});
console.log(`\n${pass} pass, ${fail} fail`);
if (fail) process.exitCode = 1;
