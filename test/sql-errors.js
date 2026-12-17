// test/sql-errors.js — chế độ MySQL báo lỗi đầy đủ như MySQL thật: ERROR <errno> (<sqlstate>) at line N: <nội dung>
global.window = global;
const R = require('path').join(__dirname, '..') + '/public/js/';
const assert = require('assert');
for (const f of ['compiler/core/diagnostics.js', 'compiler/sql/index.js', 'sqlDb.js', 'sqlRoutines.js', 'sqlErrors.js', 'sqlEngines.js']) require(R + f);

function run(src) { let error = null; SqlEngines.run('mysql', { source: src, log: () => {}, done: (r) => { error = r.error; } }); return error; }
const SYN = "You have an error in your SQL syntax; check the manual that corresponds to your MySQL server version for the right syntax to use near ";
const is = (src, expected) => assert.strictEqual(run(src), expected, src);

SqlJs.useDatabase('errors');
assert.strictEqual(run(`CREATE DATABASE shop; USE shop;
CREATE TABLE Customer (custId INT PRIMARY KEY, contactName VARCHAR(5) NOT NULL, city VARCHAR(20) DEFAULT 'x', age TINYINT, bal DECIMAL(5,2), born DATE, UNIQUE(city), CHECK (age >= 0));
CREATE TABLE SalesOrder (orderId INT PRIMARY KEY, custId INT, CONSTRAINT fk_so FOREIGN KEY (custId) REFERENCES Customer(custId));
CREATE TABLE Pair (a INT, b INT, PRIMARY KEY (a, b));
INSERT INTO Customer VALUES (1,'An','HN',20,1.5,'2020-01-01'),(2,'Binh','SG',30,2,'2021-02-03');
INSERT INTO SalesOrder VALUES (1,1); INSERT INTO Pair VALUES (1,2);`), null);

// ca trong ảnh: NOT EXIST → lỗi cú pháp, "near" lấy từ từ sai tới hết câu lệnh (nhiều dòng), "at line" là dòng của từ sai
is(`select custId, contactName
from Customer as C
where custId NOT EXIST (
    select 1 from SalesOrder as SO where SO.custId = C.custId
)`, `ERROR 1064 (42000) at line 1: ${SYN}'EXIST (\n    select 1 from SalesOrder as SO where SO.custId = C.custId\n)' at line 3`);
// "at line" ngoài = dòng bắt đầu câu lệnh trong script; trong "near" = dòng trong câu lệnh
is(`USE shop;\n\nselect 1;\nselect custId\nfrom Customer\nwhere custId NOT EXIST (select 1);`, `ERROR 1064 (42000) at line 4: ${SYN}'EXIST (select 1)' at line 3`);
is('select * form Customer', `ERROR 1064 (42000) at line 1: ${SYN}'form Customer' at line 1`);
is('select * from', `ERROR 1064 (42000) at line 1: ${SYN}'' at line 1`);
is("select 'abc from Customer", `ERROR 1064 (42000) at line 1: ${SYN}''abc from Customer' at line 1`);
is('SELECT *\nFROM Customer\nWHERE custId = 1 AND\n  city = ;', `ERROR 1064 (42000) at line 1: ${SYN}'' at line 4`);
is('select * from Customer where custId = 1 and city = "' + 'x'.repeat(100), `ERROR 1064 (42000) at line 1: ${SYN}'"${'x'.repeat(79)}' at line 1`);      // MySQL cắt đoạn near ở 80 ký tự

// bảng / cột
is('select * from Nope', "ERROR 1146 (42S02) at line 1: Table 'mnha.Nope' doesn't exist");
is('select 1;\n\nselect * from Nope;\nselect 2', "ERROR 1146 (42S02) at line 3: Table 'mnha.Nope' doesn't exist");
is('USE shop; select * from Nope', "ERROR 1146 (42S02) at line 1: Table 'shop.Nope' doesn't exist");
is('select zzz from Customer', "ERROR 1054 (42S22) at line 1: Unknown column 'zzz' in 'field list'");
is('select * from Customer where zzz = 1', "ERROR 1054 (42S22) at line 1: Unknown column 'zzz' in 'where clause'");
is('select * from Customer c join SalesOrder s on c.zz = s.custId', "ERROR 1054 (42S22) at line 1: Unknown column 'c.zz' in 'on clause'");
is('select city from Customer group by zz', "ERROR 1054 (42S22) at line 1: Unknown column 'zz' in 'group statement'");
is('select city from Customer having zz > 1', "ERROR 1054 (42S22) at line 1: Unknown column 'zz' in 'having clause'");
is('select * from Customer order by zz', "ERROR 1054 (42S22) at line 1: Unknown column 'zz' in 'order clause'");
is('select 1 as x order by 5', "ERROR 1054 (42S22) at line 1: Unknown column '5' in 'order clause'");
is('update Customer set nope = 1', "ERROR 1054 (42S22) at line 1: Unknown column 'nope' in 'field list'");
is('insert into Customer (custId, nope) values (5, 1)', "ERROR 1054 (42S22) at line 1: Unknown column 'nope' in 'field list'");
is('select custId from Customer c join SalesOrder s on c.custId = s.custId', "ERROR 1052 (23000) at line 1: Column 'custId' in field list is ambiguous");
is('select * from Customer c, Customer c', "ERROR 1066 (42000) at line 1: Not unique table/alias: 'c'");
is('select * from (select 1)', 'ERROR 1248 (42000) at line 1: Every derived table must have its own alias');
is('create table Customer (a int)', "ERROR 1050 (42S01) at line 1: Table 'Customer' already exists");
is('create table t2 (a int, a int)', "ERROR 1060 (42S21) at line 1: Duplicate column name 'a'");
is('drop table zz', "ERROR 1051 (42S02) at line 1: Unknown table 'mnha.zz'");
is('alter table Customer drop column q', "ERROR 1091 (42000) at line 1: Can't DROP 'q'; check that column/key exists");
is('create index i on Customer(zz)', "ERROR 1072 (42000) at line 1: Key column 'zz' doesn't exist in table");
is('select foo(1)', 'ERROR 1305 (42000) at line 1: FUNCTION mnha.foo does not exist');
is('select upper()', "ERROR 1582 (42000) at line 1: Incorrect parameter count in the call to native function 'upper'");
is('select count(*) from Customer where count(*) > 1', 'ERROR 1111 (HY000) at line 1: Invalid use of group function');
is('select * from Customer union select 1', 'ERROR 1222 (21000) at line 1: The used SELECT statements have a different number of columns');
is('select * from Customer where custId in (select custId, city from Customer)', 'ERROR 1241 (21000) at line 1: Operand should contain 1 column(s)');
is('select (select custId from Customer) from SalesOrder', 'ERROR 1242 (21000) at line 1: Subquery returns more than 1 row');

// ràng buộc dữ liệu
is("insert into Customer values (1,'B','Q',1,1,'2020-01-01')", "ERROR 1062 (23000) at line 1: Duplicate entry '1' for key 'Customer.PRIMARY'");
is("insert into Customer values (3,'B','HN',1,1,'2020-01-01')", "ERROR 1062 (23000) at line 1: Duplicate entry 'HN' for key 'Customer.city'");
is('insert into Pair values (1, 2)', "ERROR 1062 (23000) at line 1: Duplicate entry '1-2' for key 'Pair.PRIMARY'");
is("insert into Customer values (3,NULL,'Q',1,1,'2020-01-01')", "ERROR 1048 (23000) at line 1: Column 'contactName' cannot be null");
is("insert into Customer (custId, city) values (9, 'Q')", "ERROR 1364 (HY000) at line 1: Field 'contactName' doesn't have a default value");
is("insert into Customer values (3,'B')", "ERROR 1136 (21S01) at line 1: Column count doesn't match value count at row 1");
is("insert into Customer values (3,'ToooLong','Q',1,1,'2020-01-01')", "ERROR 1406 (22001) at line 1: Data too long for column 'contactName' at row 1");
is("insert into Customer values (3,'B','Q',500,1,'2020-01-01')", "ERROR 1264 (22003) at line 1: Out of range value for column 'age' at row 1");
is("insert into Customer values (3,'B','Q',5,1000,'2020-01-01')", "ERROR 1264 (22003) at line 1: Out of range value for column 'bal' at row 1");
is("insert into Customer values (3,'B','Q','abc',1,'2020-01-01')", "ERROR 1366 (HY000) at line 1: Incorrect integer value: 'abc' for column 'age' at row 1");
is("insert into Customer values (3,'B','Q',5,1,'2020-13-45')", "ERROR 1292 (22007) at line 1: Incorrect date value: '2020-13-45' for column 'born' at row 1");
is("insert into Customer values (3,'B','Q',-5,1,'2020-01-01')", "ERROR 3819 (HY000) at line 1: Check constraint 'Customer_chk_1' is violated.");
is("insert into SalesOrder values (2, 99)", 'ERROR 1452 (23000) at line 1: Cannot add or update a child row: a foreign key constraint fails (`mnha`.`SalesOrder`, CONSTRAINT `fk_so` FOREIGN KEY (`custId`) REFERENCES `Customer` (`custId`))');
is('delete from Customer where custId = 1', 'ERROR 1451 (23000) at line 1: Cannot delete or update a parent row: a foreign key constraint fails (`mnha`.`SalesOrder`, CONSTRAINT `fk_so` FOREIGN KEY (`custId`) REFERENCES `Customer` (`custId`))');
is('drop table Customer', "ERROR 3730 (HY000) at line 1: Cannot drop table 'Customer' referenced by a foreign key constraint 'fk_so' on table 'SalesOrder'.");

// procedure / function / SIGNAL
is('call nope()', 'ERROR 1305 (42000) at line 1: PROCEDURE mnha.nope does not exist');
is('CREATE PROCEDURE p(IN a INT) BEGIN SELECT a; END; CALL p(1, 2)', 'ERROR 1318 (42000) at line 1: Incorrect number of arguments for PROCEDURE mnha.p; expected 1, got 2');
is("CREATE PROCEDURE p2() BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Tien am'; END; CALL p2()", 'ERROR 1644 (45000) at line 1: Tien am');
is('CREATE PROCEDURE p3() BEGIN SET x = 1; END; CALL p3()', 'ERROR 1327 (42000) at line 1: Undeclared variable: x');
is('DELIMITER $$\nCREATE FUNCTION f(a INT) RETURNS INT BEGIN RETURN a; END$$\nDELIMITER ;\nSELECT f(1, 2)', 'ERROR 1318 (42000) at line 4: Incorrect number of arguments for FUNCTION mnha.f; expected 1, got 2');

// COMMIT / ROLLBACK ngoài giao dịch: MySQL không báo lỗi
is('rollback; commit', null);
// kết quả các câu trước lỗi vẫn được in, lỗi chỉ dừng từ câu sai
let printed = '';
SqlEngines.run('mysql', { source: 'select 1 as ok;\nselect * form Customer;\nselect 2 as never;', log: (t, k) => { printed += (k === 'err' ? '[err]' : '') + t; }, done: () => {} });
assert.ok(/ok\n1\n/.test(printed) && /^.*\[err\]ERROR 1064 \(42000\) at line 2: /m.test(printed) && !/never/.test(printed), printed);
assert.ok(!/SQL Error:/.test(printed), 'chế độ MySQL không còn tiền tố "SQL Error:"');

console.log('sql-errors: OK');

// ───── ON DUPLICATE KEY UPDATE · database (1049/1007/1008/1044/1046) · GROUP BY đầy đủ · DDL · routine ─────
function out(src) { let o = ''; SqlEngines.run('mysql', { source: src, log: (t) => { o += t.replace(/\n$/, '') + '|'; }, done: () => {} }); return o; }
const E = (src) => run(src);
assert.strictEqual(out(`INSERT INTO Customer VALUES (1,'x','HN',20,1,'2020-01-01') ON DUPLICATE KEY UPDATE contactName = VALUES(contactName); SELECT contactName FROM Customer WHERE custId = 1;`).includes('x'), true);
assert.strictEqual(out(`INSERT INTO Customer VALUES (1,'z','HN',20,1,'2020-01-01') AS n ON DUPLICATE KEY UPDATE contactName = n.contactName; SELECT contactName FROM Customer WHERE custId = 1;`).includes('z'), true);
is('USE nodb', "ERROR 1049 (42000) at line 1: Unknown database 'nodb'");
is('select * from nodb.Customer', "ERROR 1049 (42000) at line 1: Unknown database 'nodb'");
is('CREATE DATABASE shop', "ERROR 1007 (HY000) at line 1: Can't create database 'shop'; database exists");
is('DROP DATABASE zz', "ERROR 1008 (HY000) at line 1: Can't drop database 'zz'; database doesn't exist");
is('DROP DATABASE mysql', "ERROR 1044 (42000) at line 1: Access denied for user 'root'@'%' to database 'mysql'");
is('USE', `ERROR 1064 (42000) at line 1: ${SYN}'' at line 1`);
is('select city, count(*) from Customer', "ERROR 1140 (42000) at line 1: In aggregated query without GROUP BY, expression #1 of SELECT list contains nonaggregated column 'mnha.Customer.city'; this is incompatible with sql_mode=only_full_group_by");
is('select city, contactName, count(*) from Customer group by city', "ERROR 1055 (42000) at line 1: Expression #2 of SELECT list is not in GROUP BY clause and contains nonaggregated column 'mnha.Customer.contactName' which is not functionally dependent on columns in GROUP BY clause; this is incompatible with sql_mode=only_full_group_by");
is('select custId, contactName, count(*) from Customer group by custId', null);
is('select c.city, count(*) n from Customer c group by c.city having n >= 1', null);
is('create table t1(a int primary key, b int primary key)', 'ERROR 1068 (42000) at line 1: Multiple primary key defined');
is('create table t1(a int auto_increment, b int)', 'ERROR 1075 (42000) at line 1: Incorrect table definition; there can be only one auto column and it must be defined as a key');
is("create table t1(a int default 'abc')", "ERROR 1067 (42000) at line 1: Invalid default value for 'a'");
is("create table t1(a text default 'abc')", "ERROR 1101 (42000) at line 1: BLOB, TEXT, GEOMETRY or JSON column 'a' can't have a default value");
is('create table t1(a varchar(70000))', "ERROR 1074 (42000) at line 1: Column length too big for column 'a' (max = 16383); use BLOB or TEXT instead");
is('create table t1(a varchar(5) auto_increment primary key)', "ERROR 1063 (42000) at line 1: Incorrect column specifier for column 'a'");
is('create table t1(a int, primary key(zz))', "ERROR 1072 (42000) at line 1: Key column 'zz' doesn't exist in table");
is('create table t1(a int, constraint c1 check (zz > 1))', "ERROR 3820 (HY000) at line 1: Check constraint 'c1' refers to non-existing column 'zz'.");
is('create table t1(a int, foreign key (a) references Nope(x))', "ERROR 1824 (HY000) at line 1: Failed to open the referenced table 'Nope'");
is('create table t1(a int, constraint fk2 foreign key (a) references Customer(contactName))', "ERROR 3780 (HY000) at line 1: Referencing column 'a' and referenced column 'contactName' in foreign key constraint 'fk2' are incompatible.");
is('truncate table Customer', "ERROR 1701 (42000) at line 1: Cannot truncate a table referenced in a foreign key constraint (`mnha`.`SalesOrder`, CONSTRAINT `fk_so` FOREIGN KEY (`custId`) REFERENCES `Customer` (`custId`))");
is('alter table Customer add primary key (city)', 'ERROR 1068 (42000) at line 1: Multiple primary key defined');
is('alter table Customer add unique (zz)', "ERROR 1072 (42000) at line 1: Key column 'zz' doesn't exist in table");
is('select @@zzz', "ERROR 1193 (HY000) at line 1: Unknown system variable 'zzz'");
is('insert into Pair values (7, 1/0)', 'ERROR 1365 (22012) at line 1: Division by 0');
is('select * from Customer limit -1', `ERROR 1064 (42000) at line 1: ${SYN}'-1' at line 1`);
is("select * from Customer into outfile 'x'", 'ERROR 1290 (HY000) at line 1: The MySQL server is running with the --secure-file-priv option so it cannot execute this statement');
is('drop table n1, n2', "ERROR 1051 (42S02) at line 1: Unknown table 'mnha.n1,mnha.n2'");
is('show create table Nope', "ERROR 1146 (42S02) at line 1: Table 'mnha.Nope' doesn't exist");
is('create view vv as select zz from Customer', "ERROR 1054 (42S22) at line 1: Unknown column 'zz' in 'field list'");
is('create procedure tpa() begin leave x; end', 'ERROR 1308 (42000) at line 1: LEAVE with no matching label: x');
is('create procedure tpa() begin return 1; end', 'ERROR 1313 (42000) at line 1: RETURN is only allowed in a FUNCTION');
is('create function tfa() returns int begin declare x int; end', 'ERROR 1320 (42000) at line 1: No RETURN found in FUNCTION tfa');
is('create procedure tpa() begin declare x int; declare x int; end; call tpa()', 'ERROR 1331 (42000) at line 1: Duplicate variable: x');
is('create procedure tpb() begin declare c cursor for select 1; open c; open c; end; call tpb()', 'ERROR 1325 (24000) at line 1: Cursor is already open');
is('create procedure tpc() begin declare x int; declare c cursor for select custId from Customer where custId > 99; open c; fetch c into x; end; call tpc()', 'ERROR 1329 (02000) at line 1: No data - zero rows fetched, selected, or processed');
is('grant select on *.* to \'u\'@\'%\'', 'ERROR 1410 (42000) at line 1: You are not allowed to create a user with GRANT');
console.log('sql-errors (mở rộng) OK');
// ───── ALTER MODIFY/CHANGE · ENUM/SET · CAST · IN () ─────
is("create table en1 (e enum('a','b')); insert into en1 values ('c')", "ERROR 1265 (01000) at line 1: Data truncated for column 'e' at row 1");
is("create table en2 (e enum('a','b')); insert into en2 values ('A'), ('b')", null);
is("create table en3 (s set('a','b')); insert into en3 values ('a,c')", "ERROR 1265 (01000) at line 1: Data truncated for column 's' at row 1");
is('alter table Customer modify contactName varchar(1)', "ERROR 1265 (01000) at line 1: Data truncated for column 'contactName' at row 2");
is('alter table Customer modify contactName int', "ERROR 1366 (HY000) at line 1: Incorrect integer value: 'z' for column 'contactName' at row 1");
is('alter table Customer modify zz int', "ERROR 1054 (42S22) at line 1: Unknown column 'zz' in 'Customer'");
is('alter table Customer modify age int not null', null);
is('select cast(1 as foo)', `ERROR 1064 (42000) at line 1: ${SYN}'foo)' at line 1`);
is('select cast(1 as signed)', null);
is('select * from Customer where age in ()', `ERROR 1064 (42000) at line 1: ${SYN}')' at line 1`);
assert.ok(out('alter table Customer change age tuoi int; select tuoi from Customer;').includes('tuoi'));
console.log('sql-errors (ALTER MODIFY/ENUM/CAST/IN) OK');
