// Database SQL MẪU có sẵn (chỉ đọc) — nằm trong public/sql-samples/Example/<tên-file-sql>/{_schema.json, <bảng>.csv}
// Hiện ở thư mục "Example" có logo riêng (🎓 + nhãn "Có sẵn"). Khoá nội bộ dùng dir '@Example' (có '@' nên KHÔNG BAO GIỜ trùng
// thư mục "Example" do người dùng tự tạo — tên thư mục thật không được chứa '@').
const fs = require('fs');
const path = require('path');

const SAMPLE_DIR = '@Example';
const ROOT = path.join(__dirname, '..', '..', 'public', 'sql-samples', 'Example');
const SCHEMA = '_schema.json';

const isSampleDir = (dir) => String(dir || '').trim().replace(/^\/+|\/+$/g, '') === SAMPLE_DIR;
function stemOf(file) { return String(file || '').replace(/\.sql$/i, ''); }
function folderOf(file) {                       // chặn ../ — chỉ nhận đúng tên thư mục con của ROOT
    const stem = stemOf(file);
    if (!/^[A-Za-z0-9_\-]{1,80}$/.test(stem)) return null;
    const p = path.join(ROOT, stem);
    return fs.existsSync(path.join(p, SCHEMA)) ? p : null;
}
function list() {
    let names = [];
    try { names = fs.readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (_) { return []; }
    return names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).filter((n) => folderOf(n)).map((stem) => {
        const tables = fs.readdirSync(path.join(ROOT, stem)).filter((f) => /\.csv$/i.test(f)).sort();
        return { dir: SAMPLE_DIR, file: stem + '.sql', path: 'Example/' + stem + '.sql', tables, githubUrl: null, sample: true };
    });
}
/** Cùng dạng với store.dbRead: { exists, schema, csv, folder, githubUrl, sample } */
function read(file) {
    const p = folderOf(file);
    if (!p) return { exists: false, folder: 'Example/' + stemOf(file), sample: true };
    let schema = null; const csv = {};
    for (const n of fs.readdirSync(p)) {
        const t = fs.readFileSync(path.join(p, n), 'utf8');
        if (n === SCHEMA) { try { schema = JSON.parse(t); } catch (_) { schema = null; } } else if (/\.csv$/i.test(n)) csv[n] = t;
    }
    if (!schema) return { exists: false, folder: 'Example/' + stemOf(file), sample: true };
    return { exists: true, schema, csv, folder: 'Example/' + stemOf(file), githubUrl: null, sample: true };
}
module.exports = { SAMPLE_DIR, isSampleDir, list, read };
