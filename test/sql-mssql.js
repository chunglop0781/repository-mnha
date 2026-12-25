// test/sql-mssql.js — chế độ SQL Server (SSMS): tsqlEngine.js chạy trên SQLite, database lưu chung với chế độ MySQL.
global.window = global;
const R = require('path').join(__dirname, '..') + '/public/';
const assert = require('assert');
for (const f of ['js/compiler/core/diagnostics.js', 'js/compiler/sql/index.js', 'js/sqlErrors.js', 'js/sqlRoutines.js', 'js/sqlEngines.js', 'js/sqliteStore.js', 'js/sqlDb.js', 'js/tsqlEngine.js']) require(R + f);
const initSqlJs = require(R + 'vendor/sqljs/sql-wasm.js');

(async () => {
  const SQL = await initSqlJs({ locateFile: (f) => R + 'vendor/sqljs/' + f });
  let saved = null;
  function run(src) {
    SqlJs.useDatabase('run' + Math.random());
    if (saved) SqlJs.importState(SqlDb.fromFiles(JSON.parse(saved.schema), saved.csv));
    const out = [];
    const errors = SqlEngines.runMssql(SQL, src, (r) => r.forEach((x) => out.push(x.values)), () => {});
    const f = SqlDb.toFiles(SqlJs.exportState());
    saved = { schema: JSON.stringify(f.schema), csv: f.csv };
    return { out, errors };
  }
  const ok = (src, want) => { const r = run(src); assert.deepStrictEqual(r.errors, [], src); assert.deepStrictEqual(r.out, want, src); };

  ok(`create table dbo.t(id int identity primary key, ho nvarchar(10), ten nvarchar(10), nhom char(1));
      insert dbo.t values (N'Lê', N'An', 'x'), (N'Lý', N'Bo', 'x'), (N'Vũ', N'Cu', 'y');`, []);
  ok("select ho + ten, ho + N' ' + ten from dbo.t where id = 1; select 1 + 2", [[['LêAn', 'Lê An']], [[3]]]);
  ok('select nhom, count(*) from t group by rollup(nhom) order by nhom', [[[null, 3], ['x', 2], ['y', 1]]]);
  ok("select object_id('dbo.t') - object_id('t'), case when object_id('dbo.khong') is null then 1 else 0 end", [[[0, 1]]]);
  ok('go\ncreate function dbo.f() returns table as return (select ten from dbo.t)\ngo\nselect count(*) from dbo.f()', [[[3]]]);
  ok("declare @i int = 0; while 1 = 1 begin set @i += 1; if @i = 3 break; end; select @i", [[[3]]]);
  ok('begin tran; delete from t; rollback; select count(*) from t', [[[3]]]);
  ok('create procedure p @n int, @tong int output as begin set @tong = @n * 2; end\ngo\ndeclare @x int; exec p 4, @x output; select @x', [[[8]]]);

  // lô lỗi không chặn lô sau (GO), lỗi theo dạng SSMS
  let r = run('select 1\ngo\nselect * from khong_co\ngo\nselect 2');
  assert.deepStrictEqual(r.out, [[[1]], [[2]]]);
  assert.ok(/^Msg 208, .*Line 3\n/.test(r.errors[0]), r.errors[0]);
  r = run("insert t(ho) values ('a'); throw 50001, N'dừng', 1; select 9");
  assert.ok(/^Msg 50001/.test(r.errors[0]) && !r.out.length, String(r.errors));
  r = run("select ltrim('a' from 'ab')");
  assert.ok(/^Msg 156/.test(r.errors[0]), String(r.errors));
  console.log('sql-mssql: đạt');
})().catch((e) => { console.error(e); process.exit(1); });
