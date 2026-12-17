// test/sql-routines.js — chế độ MySQL: DELIMITER, procedure, function, trigger, khoá ngoại, hàm MySQL.
global.window = global;
const R = require('path').join(__dirname, '..') + '/public/js/';
const assert = require('assert');
for (const f of ['compiler/core/diagnostics.js', 'compiler/sql/index.js', 'sqlDb.js', 'sqlRoutines.js', 'sqlErrors.js', 'sqlEngines.js']) require(R + f);

function run(src) {
  const rows = []; let error = null;
  SqlEngines.run('mysql', { source: src, log: (t, k, x) => { if (x && x.sql) x.sql.forEach((r) => rows.push(r.values)); }, done: (r) => { error = r.error; } });
  return { rows, error };
}
const ok = (src) => { const r = run(src); assert.strictEqual(r.error, null, r.error); return r.rows; };
const bad = (src, re) => assert.match(String(run(src).error), re);
const one = (q) => ok(q)[0][0][0];

SqlJs.useDatabase('r');
ok(`CREATE SCHEMA shop; USE shop;
CREATE TABLE kh (id INT AUTO_INCREMENT PRIMARY KEY, ten VARCHAR(50)) ENGINE=InnoDB;
CREATE TABLE don (id INT AUTO_INCREMENT PRIMARY KEY, kh_id INT, tien DECIMAL(10,2),
  CONSTRAINT fk_kh FOREIGN KEY (kh_id) REFERENCES shop.kh(id) ON DELETE CASCADE ON UPDATE CASCADE);
CREATE TABLE nhatky (id INT AUTO_INCREMENT PRIMARY KEY, nd TEXT);
INSERT INTO kh (ten) VALUES ('An'), ('Binh');
INSERT INTO don (kh_id, tien) VALUES (1, 100), (1, 50), (2, 70);`);

// khoá ngoại
bad(`INSERT INTO don (kh_id, tien) VALUES (99, 1);`, /ERROR 1452 \(23000\).*foreign key constraint fails/);
bad(`DROP TABLE kh;`, /ERROR 3730 \(HY000\).*foreign key constraint/);
assert.strictEqual(one('SELECT COUNT(*) FROM don'), 3);
ok(`UPDATE kh SET id = 10 WHERE id = 1;`);
assert.strictEqual(one('SELECT COUNT(*) FROM don WHERE kh_id = 10'), 2);
ok(`DELETE FROM kh WHERE id = 10;`);
assert.strictEqual(one('SELECT COUNT(*) FROM don'), 1);
ok(`SET FOREIGN_KEY_CHECKS = 0; INSERT INTO don (kh_id, tien) VALUES (99, 1); DELETE FROM don WHERE kh_id = 99; SET FOREIGN_KEY_CHECKS = 1;`);

// trigger
ok(`DELIMITER $$
CREATE TRIGGER bi BEFORE INSERT ON don FOR EACH ROW
BEGIN
  IF NEW.tien < 0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Tien am'; END IF;
  SET NEW.tien = ROUND(NEW.tien, 0);
END$$
CREATE TRIGGER ai AFTER INSERT ON don FOR EACH ROW INSERT INTO nhatky (nd) VALUES (CONCAT('them ', NEW.id, ' ', NEW.tien))$$
DELIMITER ;
INSERT INTO don (kh_id, tien) VALUES (2, 10.4);`);
assert.match(one('SELECT nd FROM nhatky'), /^them \d+ 10/);
bad(`INSERT INTO don (kh_id, tien) VALUES (2, 5), (2, -5);`, /Tien am/);
assert.strictEqual(one('SELECT COUNT(*) FROM nhatky'), 1, 'lỗi thì hoàn tác cả câu lệnh, gồm việc trigger đã ghi');

// procedure, function, vòng lặp, cursor, OUT
ok(`DELIMITER //
CREATE PROCEDURE tong(IN p_kh INT, OUT p_tong DECIMAL(10,2))
BEGIN
  SELECT SUM(tien) INTO p_tong FROM don WHERE kh_id = p_kh;
END //
CREATE FUNCTION xeploai(t DECIMAL(10,2)) RETURNS VARCHAR(10) DETERMINISTIC
BEGIN
  IF t >= 70 THEN RETURN 'VIP'; ELSEIF t >= 20 THEN RETURN 'TB'; ELSE RETURN 'Nho'; END IF;
END //
CREATE PROCEDURE duyet()
BEGIN
  DECLARE done INT DEFAULT 0;
  DECLARE v_tien DECIMAL(10,2);
  DECLARE s DECIMAL(10,2) DEFAULT 0;
  DECLARE i INT DEFAULT 0;
  DECLARE c CURSOR FOR SELECT tien FROM don;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = 1;
  OPEN c;
  doc: LOOP
    FETCH c INTO v_tien;
    IF done = 1 THEN LEAVE doc; END IF;
    SET s = s + v_tien;
  END LOOP doc;
  CLOSE c;
  WHILE i < 3 DO SET i = i + 1; END WHILE;
  REPEAT SET i = i + 1; UNTIL i >= 5 END REPEAT;
  SELECT s, i, CASE WHEN s > 0 THEN 'co' ELSE 'khong' END AS co;
END //
DELIMITER ;`);
assert.deepStrictEqual(ok(`CALL tong(2, @t); SELECT @t;`), [[[80]]]);
assert.strictEqual(one('SELECT xeploai(tien) FROM don ORDER BY tien DESC LIMIT 1'), 'VIP');
assert.deepStrictEqual(ok('CALL duyet();'), [[[80, 5, 'co']]]);

// không cần DELIMITER, có CASE ... END trong thân; transaction + EXIT HANDLER
ok(`CREATE PROCEDURE chuyen(IN x INT)
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; SELECT 'loi' AS kq; END;
  START TRANSACTION;
  INSERT INTO nhatky (nd) VALUES (CASE x WHEN 1 THEN 'mot' ELSE 'khac' END);
  INSERT INTO don (kh_id, tien) VALUES (x, 1);
  COMMIT;
END;
SELECT 1;`);
const n = one('SELECT COUNT(*) FROM nhatky');
assert.deepStrictEqual(ok('CALL chuyen(999);'), [[['loi']]]);
assert.strictEqual(one('SELECT COUNT(*) FROM nhatky'), n, 'ROLLBACK trong handler');
bad(`CREATE PROCEDURE vo_han() BEGIN WHILE 1 = 1 DO SET @a = 1; END WHILE; END; CALL vo_han();`, /vòng lặp/);

// hàm MySQL
assert.deepStrictEqual(ok(`SELECT 7/2, 7 DIV 2, DATE_ADD('2026-01-31', INTERVAL 1 MONTH), DATEDIFF('2026-03-01','2026-02-01'),
  DATE_FORMAT('2026-12-16','%d/%m/%Y'), CONCAT_WS('-','a',NULL,'b'), LPAD('7',3,'0'), TIMESTAMPDIFF(YEAR,'2000-12-17','2026-12-16');`)[0][0],
  [3.5, 3, '2026-02-28', 28, '16/12/2026', 'a-b', '007', 25]);

// lưu CSV rồi khôi phục: trigger, procedure, function, khoá ngoại vẫn còn
const f = SqlDb.toFiles(SqlJs.exportState());
const state = SqlDb.fromFiles(JSON.parse(JSON.stringify(f.schema)), f.csv);
SqlJs.useDatabase('r2'); SqlJs.importState(state);
bad(`INSERT INTO don (kh_id, tien) VALUES (999, 1);`, /ERROR 1452/);
bad(`INSERT INTO don (kh_id, tien) VALUES (2, -1);`, /Tien am/);
assert.strictEqual(one("SELECT xeploai(1)"), 'Nho');
assert.strictEqual(ok('SHOW TRIGGERS')[0].length, 2);
ok('DROP TRIGGER bi; DROP PROCEDURE IF EXISTS duyet; DROP FUNCTION xeploai;');
console.log('sql-routines: OK');

// PREPARE / EXECUTE
SqlJs.useDatabase('p2');
ok(`CREATE TABLE t (id INT AUTO_INCREMENT PRIMARY KEY, v INT); CREATE TABLE log (msg TEXT);
SET @q = 'INSERT INTO t (v) VALUES (?)'; PREPARE s FROM @q; SET @a = 5; EXECUTE s USING @a; EXECUTE s USING @a; DEALLOCATE PREPARE s;`);
assert.strictEqual(one('SELECT SUM(v) FROM t'), 10);
bad('EXECUTE s;', /prepared/);

// HANDLER trong trigger: lỗi bị bắt, câu lệnh ngoài vẫn giữ đủ dữ liệu
ok(`CREATE TABLE u (k INT PRIMARY KEY); INSERT INTO u VALUES (1);
DELIMITER $$
CREATE TRIGGER tr AFTER INSERT ON t FOR EACH ROW
BEGIN
  DECLARE CONTINUE HANDLER FOR SQLEXCEPTION INSERT INTO log VALUES ('trung');
  INSERT INTO u VALUES (1);
END$$
DELIMITER ;
INSERT INTO t (v) VALUES (1), (2);`);
assert.strictEqual(one('SELECT COUNT(*) FROM t'), 4);
assert.strictEqual(one('SELECT COUNT(*) FROM log'), 2);

// EVENT: đến hạn thì chạy ở lần chạy, lần sau không chạy lại khi chưa tới chu kỳ
ok(`SET GLOBAL event_scheduler = ON;
CREATE EVENT mot_lan ON SCHEDULE AT CURRENT_TIMESTAMP DO INSERT INTO log VALUES ('mot');
CREATE EVENT lap ON SCHEDULE EVERY 1 DAY STARTS CURRENT_TIMESTAMP - INTERVAL 3 DAY ON COMPLETION PRESERVE DO BEGIN INSERT INTO log VALUES ('lap'); END;
CREATE EVENT sau ON SCHEDULE AT CURRENT_TIMESTAMP + INTERVAL 1 HOUR DO INSERT INTO log VALUES ('sau');`);
assert.deepStrictEqual(ok("SELECT COUNT(*) FROM log WHERE msg IN ('mot','lap','sau')"), [[[2]]]);
assert.deepStrictEqual(ok('SHOW EVENTS')[0].map((r) => r[0]), ['lap', 'sau']);
ok('ALTER EVENT lap DISABLE; DROP EVENT sau;');

// phân quyền: chỉ ghi nhận, không lưu mật khẩu
assert.deepStrictEqual(ok(`CREATE USER 'an'@'localhost' IDENTIFIED BY 'bimat123';
GRANT SELECT, INSERT ON shop.* TO 'an'@'localhost'; REVOKE INSERT ON shop.* FROM 'an'@'localhost'; FLUSH PRIVILEGES; SHOW GRANTS FOR 'an'@'localhost';`),
  [[['GRANT SELECT ON shop.* TO an@localhost']]]);
assert.ok(!SqlJs.exportState().includes('bimat123'));
const s2 = SqlDb.toFiles(SqlJs.exportState());
const back = JSON.parse(SqlDb.fromFiles(s2.schema, s2.csv));
assert.ok(back.events.lap && back.users['an@localhost']);

// hàm thêm
assert.deepStrictEqual(ok(`SELECT HEX(255), FORMAT(1234.5, 2), FIELD('b','a','b'), ISNULL(NULL), EXTRACT(YEAR FROM '2026-12-16'),
  STR_TO_DATE('16/12/2026','%d/%m/%Y'), JSON_EXTRACT(JSON_OBJECT('a', 5), '$.a'), SEC_TO_TIME(3661), REGEXP_LIKE('abc','^a');`)[0][0],
  ['FF', '1,234.50', 2, 1, 2026, '2026-12-16', 5, '01:01:01', 1]);
console.log('sql-routines phần 2: OK');
