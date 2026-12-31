'use strict';
// VERSION trong public/sw.js phải khớp nội dung vendor Python, không thì máy người dùng giữ mãi bản cũ.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const pub = path.join(__dirname, '../public'), h = crypto.createHash('sha256');
for (const d of ['vendor/brython', 'vendor/pyodide']) {
    for (const f of fs.readdirSync(path.join(pub, d), { recursive: true }).map(String).sort()) {
        const p = path.join(pub, d, f);
        if (fs.statSync(p).isFile()) h.update(f.split(path.sep).join('/')).update(fs.readFileSync(p));
    }
}
const want = h.digest('hex').slice(0, 12), sw = fs.readFileSync(path.join(pub, 'sw.js'), 'utf8');
if (!sw.includes(`const VERSION = '${want}';`)) { console.error(`Sửa public/sw.js: const VERSION = '${want}';`); process.exit(1); }
console.log('sw-cache: OK', want);
