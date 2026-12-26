// test/er-sql.js — đọc / xuất SQL DDL của sơ đồ ER
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parse, generate } = require('../public/js/erSqlParse');

const shape = (s) => {
    const t = (id) => s.tables.find((x) => x.id === id).name;
    return {
        tables: s.tables.map((x) => `${x.name}(${x.columns.map((c) => `${c.name}:${c.type}${c.pk ? ' pk' : ''}`).join(',')})`).sort(),
        rels: s.relations.map((r) => `${t(r.fromTable)}.${r.fromCol}>${t(r.toTable)}.${r.toCol}`).sort()
    };
};
const check = (sql, tables, rels) => {
    const s = parse(sql);
    assert.deepStrictEqual(shape(s), { tables: tables.sort(), rels: rels.sort() }, sql);
    assert.deepStrictEqual(shape(parse(generate(s))), shape(s), 'xuất rồi đọc lại: ' + generate(s));
};

check('CREATE TABLE a (\n id INT PRIMARY KEY, -- mã, khoá\n name VARCHAR(10) /* tên */\n);', ['a(id:INT pk,name:VARCHAR(10))'], []);
check('CREATE TABLE `a` (`id` int unsigned NOT NULL AUTO_INCREMENT, PRIMARY KEY (`id`), KEY `i` (`id`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;', ['a(id:int unsigned pk)'], []);
check('CREATE TABLE [dbo].[SinhVien](\n [MaSV] [nvarchar](10) NOT NULL,\n CONSTRAINT [PK] PRIMARY KEY CLUSTERED ([MaSV] ASC)\n) ON [PRIMARY]\nGO', ['SinhVien(MaSV:nvarchar(10) pk)'], []);
check('CREATE TABLE p(id INT PRIMARY KEY) CREATE TABLE c(id INT, p_id INT REFERENCES p ON DELETE CASCADE)', ['p(id:INT pk)', 'c(id:INT,p_id:INT)'], ['p.id>c.p_id']);
check('CREATE TABLE c(p_id INT); CREATE TABLE p(id INT PRIMARY KEY); ALTER TABLE c WITH CHECK ADD CONSTRAINT fk FOREIGN KEY (p_id) REFERENCES dbo.p(id);', ['p(id:INT pk)', 'c(p_id:INT)'], ['p.id>c.p_id']);
check('CREATE TABLE SinhViên (Mã INT PRIMARY KEY, key VARCHAR(5), "order" DOUBLE PRECISION DEFAULT -1);', ['SinhViên(Mã:INT pk,key:VARCHAR(5),order:DOUBLE PRECISION)'], []);
check('CREATE TABLE a(x INT, y INT, PRIMARY KEY(x,y)); CREATE TABLE b(x INT, y INT, FOREIGN KEY (x,y) REFERENCES a(x,y));', ['a(x:INT pk,y:INT pk)', 'b(x:INT,y:INT)'], ['a.x>b.x', 'a.y>b.y']);
check('CREATE TABLE a(id INT PRIMARY KEY, b_id INT REFERENCES b(id)); CREATE TABLE b(id INT PRIMARY KEY, a_id INT REFERENCES a(id));', ['a(id:INT pk,b_id:INT)', 'b(id:INT pk,a_id:INT)'], ['b.id>a.b_id', 'a.id>b.a_id']);

// file thật trong repo
for (const f of ['test/fixtures/ssms-qlsinhvien.sql', 'examples/sql-northwind/SQL_2_database_MySQL_Workbench.sql', 'examples/full-regression/mysql_practice_full.sql']) {
    const sql = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const s = parse(sql);
    const expected = (sql.replace(/--.*$/gm, '').match(/\bCREATE\s+TABLE\b/gi) || []).length;
    console.log(f, `${s.tables.length}/${expected} bảng, ${s.relations.length} quan hệ, thiếu: ${s.missing}`);
    assert(s.tables.length > 0 && s.tables.every((t) => t.columns.length), f);
    assert.deepStrictEqual(shape(parse(generate(s))), shape(s), f);
}
console.log('OK');

// dạng Chen: bảng trung gian thành hình thoi, khoá ngoại không lặp thành thuộc tính, các hình không chồng nhau
const Chen = require('../public/js/erChen');
for (const f of ['test/fixtures/ssms-qlsinhvien.sql', 'examples/sql-northwind/SQL_2_database_MySQL_Workbench.sql', 'examples/full-regression/mysql_practice_full.sql']) {
    const m = Chen.build(parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')));
    let overlap = 0;
    m.nodes.forEach((a, i) => m.nodes.slice(i + 1).forEach((b) => {
        if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2) overlap++;
    }));
    assert.strictEqual(overlap, 0, f);
}
const j = Chen.build(parse('CREATE TABLE a(x INT PRIMARY KEY); CREATE TABLE b(y INT PRIMARY KEY); CREATE TABLE ab(x INT REFERENCES a, y INT REFERENCES b, d INT, PRIMARY KEY(x,y));'));
assert.deepStrictEqual(j.nodes.filter((n) => n.kind === 'entity').map((n) => n.label), ['a', 'b']);
assert.deepStrictEqual(j.nodes.filter((n) => n.kind === 'rel').map((n) => n.label), ['ab']);
assert.deepStrictEqual(j.nodes.filter((n) => n.kind === 'attr').map((n) => n.label).sort(), ['d', 'x', 'y']);
console.log('Chen OK');

// hình viền đôi: thực thể yếu, quan hệ xác định, thuộc tính đa trị, khoá bộ phận gạch đứt
const w = parse('CREATE TABLE NhanVien(MaNV INT PRIMARY KEY, SoThich VARCHAR(50)); CREATE TABLE ThanNhan(MaNV INT REFERENCES NhanVien, Ten VARCHAR(50), PRIMARY KEY(MaNV,Ten));');
w.tables.find((t) => t.name === 'ThanNhan').weak = true;
w.tables[0].columns[1].mv = true;
const wm = Chen.build(w);
assert(wm.nodes.find((n) => n.kind === 'rel').identifying);
assert(wm.nodes.find((n) => n.label === 'SoThich').mv);
assert(wm.nodes.find((n) => n.label === 'Ten').partial);
const svg = Chen.toSvg(wm);
assert(svg.includes('stroke-dasharray') && (svg.match(/<rect /g) || []).length === 3);
console.log('Viền đôi OK');
