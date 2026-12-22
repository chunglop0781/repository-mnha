// test/sqlite-db.js — chế độ SQLite khôi phục + lưu database giống chế độ MySQL (dùng chung codes/sql-db).
global.window = global;
const R = require('path').join(__dirname, '..') + '/';
const assert = require('assert');
for (const f of ['js/compiler/core/diagnostics.js', 'js/compiler/sql/index.js', 'js/sqlErrors.js', 'js/sqlRoutines.js', 'js/sqlEngines.js', 'js/sqliteStore.js', 'js/sqlDb.js']) require(R + 'public/' + f);
const initSqlJs = require(R + 'public/vendor/sqljs/sql-wasm.js');

(async () => {
  const SQL = await initSqlJs({ locateFile: (f) => R + 'public/vendor/sqljs/' + f });
  let saved = null, out = [];
  // một lần bấm Chạy như trình soạn: khôi phục từ CSV → chạy → xuất CSV
  function run(engine, src) {
    SqlJs.useDatabase('run' + Math.random());
    if (saved) SqlJs.importState(SqlDb.fromFiles(JSON.parse(saved.schema), saved.csv));
    out = [];
    if (engine === 'sqlite') SqlEngines.runSqlite(SQL, src, (r) => out.push(r[0].values));
    else {
      let err = null;
      SqlEngines.run('mysql', { source: src, log: (t, k, x) => { if (x && x.sql) x.sql.forEach((r) => out.push(r.values)); }, done: (r) => { err = r.error; } });
      if (err) throw new Error(err);
    }
    const f = SqlDb.toFiles(SqlJs.exportState());
    saved = { schema: JSON.stringify(f.schema), csv: f.csv };
    return f;
  }

  let a = run('sqlite', `CREATE TABLE sv (id INTEGER PRIMARY KEY AUTOINCREMENT, ten TEXT NOT NULL, diem REAL CHECK(diem >= 0));
    CREATE TABLE log (x TEXT); CREATE INDEX ix ON sv(ten); CREATE VIEW v AS SELECT ten FROM sv;
    CREATE TRIGGER tg AFTER INSERT ON sv BEGIN INSERT INTO log VALUES (new.ten); END;
    INSERT INTO sv (ten, diem) VALUES ('007', 10.0), ('Bình', NULL);`);
  assert.deepStrictEqual(Object.keys(a.csv).sort(), ['log.csv', 'sv.csv']);
  const b = run('sqlite', 'SELECT ten, diem, typeof(diem) FROM sv ORDER BY id; SELECT COUNT(*) FROM v;');
  assert.deepStrictEqual(out, [[['007', 10, 'real'], ['Bình', null, 'null']], [[2]]]);
  assert.deepStrictEqual(b.csv, a.csv, 'chỉ SELECT thì database không đổi');
  assert.strictEqual(JSON.stringify(b.schema), JSON.stringify(a.schema), 'cấu trúc không đổi');
  assert.throws(() => run('sqlite', "INSERT INTO sv (ten, diem) VALUES ('x', -1)"), /CHECK/);
  run('sqlite', "DELETE FROM sv WHERE id = 2; INSERT INTO sv (ten) VALUES ('Mới'); SELECT id FROM sv ORDER BY id; SELECT COUNT(*) FROM log;");
  assert.deepStrictEqual(out, [[[1], [3]], [[3]]], 'AUTOINCREMENT và trigger còn sau khi khôi phục');

  // qua lại giữa hai chế độ
  run('mysql', "SELECT ten FROM sv ORDER BY id; INSERT INTO sv (ten) VALUES ('My');");
  assert.deepStrictEqual(out[0], [['007'], ['Mới']]);
  run('sqlite', 'SELECT COUNT(*) FROM sv; SELECT COUNT(*) FROM log;');
  assert.deepStrictEqual(out, [[[3]], [[3]]]);

  saved = null;
  run('mysql', `create table a(id int auto_increment primary key, ten varchar(20) not null unique default 'x', g enum('nam','nu'), d decimal(8,2), check(d>0));
    create table b(x int, y int, primary key(x,y), foreign key(x) references a(id) on delete cascade);
    insert into a(ten,g,d) values('q','nam',1.5); insert into b values(1,2);

    DELIMITER $$
    create procedure p() begin select count(*) from a; end$$
    DELIMITER ;
    `);
  assert.ok(JSON.parse(saved.schema).db.procs.p);
  const before = JSON.parse(saved.schema);
  run('sqlite', "INSERT INTO a (ten, d) VALUES ('r', 2)");
  const after = JSON.parse(saved.schema);
  assert.deepStrictEqual(after.db.tables.a.columns, before.db.tables.a.columns, 'giữ nguyên kiểu MySQL');
  assert.deepStrictEqual(after.db.procs, before.db.procs);
  run('mysql', 'call p(); insert into a(d) values (3); select id from a order by id;');
  assert.deepStrictEqual(out, [[[2]], [[1], [2], [3]]]);
  run('sqlite', 'DROP TABLE b; DROP TABLE a;');
  assert.ok(!JSON.parse(saved.schema).db.tables.a);
  console.log('sqlite-db: OK');
})().catch((e) => { console.error(e); process.exit(1); });
