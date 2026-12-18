// test/sql-setops.js — MySQL 8.0.31+: UNION / INTERSECT / EXCEPT (+ ALL / DISTINCT, độ ưu tiên INTERSECT, ngoặc từng vế),
// và ca gốc: EXCEPT trong IN (...) có YEAR(...) != '2006' (từng báo ERROR 1064 vì YEAR() bị dịch thành CAST(... AS INTEGER)).
global.window = global;
const R = require('path').join(__dirname, '..') + '/public/js/';
const assert = require('assert');
for (const f of ['compiler/core/diagnostics.js', 'compiler/sql/index.js', 'sqlDb.js', 'sqlRoutines.js', 'sqlErrors.js', 'sqlEngines.js']) require(R + f);

function run(src) {
  let out = [], error = null;
  SqlEngines.run('mysql', { source: src, log: (...a) => out.push(a.join(' ')), done: (r) => { error = r.error; } });
  return error || out.join('|').replace(/\s*\[object Object\]/, '').replace(/\n/g, ' ');
}
const is = (src, expected) => assert.strictEqual(run('USE d; ' + src), expected, src);

SqlJs.useDatabase('setops');
assert.ok(!/ERROR/.test(run(`CREATE DATABASE d; USE d;
CREATE TABLE a (x INT); CREATE TABLE b (x INT);
INSERT INTO a VALUES (1),(1),(1),(2),(3); INSERT INTO b VALUES (1),(3),(3),(4);
CREATE TABLE Customer (custId INT PRIMARY KEY, companyName VARCHAR(20));
CREATE TABLE SalesOrder (orderId INT PRIMARY KEY, custId INT, orderDate DATE);
INSERT INTO Customer VALUES (1,'A'),(2,'B'),(3,'C');
INSERT INTO SalesOrder VALUES (1,1,'2006-01-01'),(2,2,'2006-05-05'),(3,2,'2007-01-01'),(4,3,'2007-03-03');`)));

// ca gốc của người dùng: khách chỉ đặt hàng trong năm 2006
is(`select custId, companyName
from Customer
where custId in
(select custId from SalesOrder
except
select custId from SalesOrder
where YEAR(orderDate) != '2006')`, 'custId | companyName\n1 | A'.replace(/\n/g, ' '));

// các toán tử tập hợp (a = 1,1,1,2,3 ; b = 1,3,3,4)
is('select x from a except select x from b', 'x 2');
is('select x from a except distinct select x from b', 'x 2');
is('select x from a except all select x from b', 'x 1 1 2');
is('select x from a intersect select x from b', 'x 1 3');
is('select x from a intersect distinct select x from b', 'x 1 3');
is('select x from a intersect all select x from b', 'x 1 3');
is('select x from a union select x from b', 'x 1 2 3 4');
is('select x from a union distinct select x from b', 'x 1 2 3 4');
is('select x from a union all select x from b', 'x 1 1 1 2 3 1 3 3 4');
// INTERSECT ưu tiên hơn UNION/EXCEPT; EXCEPT/UNION tính trái → phải
is('select x from a union select x from b intersect select x from b where x = 4', 'x 1 2 3 4');
is('select x from a where x = 2 union select x from a intersect select x from b where x = 9', 'x 2');
is('select x from a except select x from b except select x from a where x = 2', 'x');
// ngoặc từng vế + ORDER BY / LIMIT
is('(select x from a) except (select x from b)', 'x 2');
is('(select x from a) except all (select x from b) order by x desc', 'x 2 1 1');
is('(select x from a order by x desc limit 2) union (select x from b where x = 4)', 'x 3 2 4');
is('select x from a except select x from b order by x desc limit 1', 'x 2');
// lệch số cột → 1222
is('select x from a except select x, x from b', 'ERROR 1222 (21000) at line 1: The used SELECT statements have a different number of columns');

// YEAR/MONTH/DAY và CAST(... AS SIGNED/UNSIGNED), số so với chuỗi như MySQL
is("select year('2006-05-05') as y, month('2006-05-05') + 1 as m, day('2006-05-05') as d", 'y | m | d 2006 | 6 | 5');
is("select cast('12' as signed) as a, cast(3.7 as unsigned) as b", 'a | b 12 | 3');
is("select 2006 = '2006' as a, 2006 != '2006' as b, '2006' = 2006 as c, 1 < '2' as d", 'a | b | c | d 1 | 0 | 1 | 1');
console.log('sql-setops: OK');
