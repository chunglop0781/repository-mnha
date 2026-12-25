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

  // khoảng trắng cuối không làm vỡ khoá ngoại, vẫn giữ sau khi lưu / mở lại
  ok("create table cha([ma] [varchar](10) primary key); create table con([ma] [nvarchar](10)); insert cha values ('A'); insert con values ('A   '); alter table con with check add constraint fk_con foreign key (ma) references cha(ma)", []);
  ok("select count(*) from con join cha on con.ma = cha.ma where con.ma = 'A'", [[[1]]]);
  ok('drop table con; drop table cha', []);
  // khoảng trắng thừa ở cuối được cắt khi nạp (kể cả UPDATE), khoảng trắng đầu giữ nguyên
  ok("create table tr(a varchar(10), b nvarchar(10)); insert tr values (' x  ', N'y   '); select a, b from tr; update tr set b = N'z  '; select b from tr; drop table tr", [[[' x', 'y']], [['z']]]);
  // lô lỗi không chặn lô sau (GO), lỗi theo dạng SSMS
  let r = run('select 1\ngo\nselect * from khong_co\ngo\nselect 2');
  assert.deepStrictEqual(r.out, [[[1]], [[2]]]);
  assert.ok(/^Msg 208, .*Line 3\n/.test(r.errors[0]), r.errors[0]);
  r = run("insert t(ho) values ('a'); throw 50001, N'dừng', 1; select 9");
  assert.ok(/^Msg 50001/.test(r.errors[0]) && !r.out.length, String(r.errors));
  r = run("select ltrim('a' from 'ab')");
  assert.ok(/^Msg 156/.test(r.errors[0]), String(r.errors));
  // script do SSMS "Generate Scripts" sinh ra: WITH (PAD_INDEX = …) ON [PRIMARY], ALTER TABLE … WITH CHECK ADD CONSTRAINT, CHECK CONSTRAINT
  saved = null;
  r = run(require('fs').readFileSync(__dirname + '/fixtures/ssms-qlsinhvien.sql', 'utf8'));
  assert.deepStrictEqual(r.errors, []);
  ok('select count(*) from DMKhoa; select count(*) from DMMonHoc; select count(*) from DSSinhVien; select count(*) from KetQua', [[[4]], [[5]], [[12]], [[18]]]);
  const bad = (src, num) => { const x = run(src); assert.ok(x.errors.length && x.errors[0].startsWith('Msg ' + num + ','), src + ' → ' + x.errors[0]); };
  bad("insert KetQua values ('Z99', '01', 1, 5)", 547);                 // khoá ngoại còn hiệu lực sau khi lưu / mở lại
  bad("delete DMKhoa where MaKhoa = 'TH'", 547);
  bad("insert DMKhoa values ('TH', N'trùng')", 2627);
  bad("alter table DSSinhVien add constraint DMKhoa_MaKhoa_fk check (HocBong >= 0)", 2714);
  bad('alter table DSSinhVien add constraint ck check (HocBong > 100000)', 547);
  ok('alter table DSSinhVien add constraint ck_hb check (HocBong >= 0), constraint df_ns default (N\'Hà Nội\') for NoiSinh', []);
  bad("update DSSinhVien set HocBong = -1 where MaSV = 'A01'", 547);
  ok("insert DSSinhVien (MaSV, HoSV, TenSV, NgaySinh) values ('C01', N'Lý', N'An', '2005-01-01'); select NoiSinh from DSSinhVien where MaSV = 'C01'", [[['Hà Nội']]]);
  ok("alter table DSSinhVien drop constraint ck_hb, df_ns; update DSSinhVien set HocBong = -1 where MaSV = 'C01'; select count(*) from DSSinhVien", [[[13]]]);
  bad('alter table DSSinhVien drop constraint ck_hb', 3728);
  ok('alter table KetQua drop constraint KetQua_MaSV_fk; insert KetQua values (\'Z99\', \'01\', 1, 5); select count(*) from KetQua', [[[19]]]);
  bad('alter table KetQua add constraint KetQua_MaSV_fk foreign key (MaSV) references DSSinhVien(MaSV)', 547);
  ok("alter table KetQua with nocheck add constraint KetQua_MaSV_fk foreign key (MaSV) references DSSinhVien(MaSV) on delete cascade", []);
  // khoá chính / UNIQUE thêm sau, cột IDENTITY kèm CONSTRAINT khoá chính, index có WITH (…) ON [PRIMARY]
  saved = null;
  ok(`CREATE TABLE [dbo].[p]([id] [int] IDENTITY(1,1) NOT NULL, [ten] [nvarchar](max) COLLATE Vietnamese_CI_AS NULL,
       CONSTRAINT [PK_p] PRIMARY KEY CLUSTERED ([id] ASC) WITH (PAD_INDEX = OFF) ON [PRIMARY]) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
      GO
      create table k(ma char(2) not null, ten nvarchar(10), n int null)
      insert k values ('a', N'x', 1)
      alter table k add constraint pk_k primary key (ma)
      alter table k add constraint uq_k unique nonclustered (ten) with (fillfactor = 80) on [primary]
      CREATE NONCLUSTERED INDEX [ix] ON [dbo].[k] ([n] ASC) WITH (PAD_INDEX = OFF) ON [PRIMARY]
      insert p(ten) values (N'y'); select id, ten from p; select * from k`, [[[1, 'y']], [['a', 'x', 1]]]);
  bad("insert k values ('a', N'z', 2)", 2627);
  bad("insert k values ('b', N'x', 2)", 2627);
  bad('alter table k add primary key (ma)', 1779);
  bad('alter table k add constraint pk2 primary key (n)', 1779);
  ok("alter table k drop constraint pk_k; alter table k drop constraint uq_k; insert k values ('a', N'x', 2); select count(*) from k", [[[2]]]);
  bad('alter table k add primary key (ma)', 2627);
  // không có ';': lệnh đứng sau CREATE TABLE / ALTER TABLE / INSERT không được bị nuốt mất
  saved = null;
  ok(`create table m(id int identity primary key, ten nvarchar(9))
      insert m(ten) values (N'a')
      select ten from m
      alter table m add n int
      update m set n = 1
      alter table m
        add constraint ck_m check (n > 0)
      alter table m
        drop constraint ck_m
      create table c(id int primary key, m int)
      alter table c add constraint fk_c foreign key (m) references m(id)
        on delete
        set null
      insert c values (1, 1)
      delete m
      select id, m from c`, [[['a']], [[1, null]]]);
  console.log('sql-mssql: đạt');
})().catch((e) => { console.error(e); process.exit(1); });
