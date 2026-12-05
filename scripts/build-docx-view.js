// scripts/build-docx-view.js — sinh public/js/docxView.js từ scripts/docxView.template.js + services/word/*.js + public/css/word-doc.css.
//   Chạy:  node scripts/build-docx-view.js        (kiểm tra bản đã sinh còn mới không:  node scripts/build-docx-view.js --check)
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..');
const MODS = ['xml', 'omml', 'wmf', 'docxToHtml'];
const tpl = fs.readFileSync(path.join(__dirname, 'docxView.template.js'), 'utf8');
const mods = MODS.map((k) => {
    const src = fs.readFileSync(path.join(R, 'services', 'word', k + '.js'), 'utf8').replace(/^'use strict';\s*$/m, '');
    return `        ${JSON.stringify(k)}: function (module, exports, require, Buffer) {\n${src}\n        }`;
}).join(',\n');
const css = fs.readFileSync(path.join(R, 'public', 'css', 'word-doc.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();
const out = tpl.replace('/*__MODULES__*/', () => mods).replace("/*__CSS__*/''", () => JSON.stringify(css));
const target = path.join(R, 'public', 'js', 'docxView.js');
if (process.argv.includes('--check')) {
    const cur = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
    if (cur !== out) { console.error('public/js/docxView.js đã cũ — chạy: node scripts/build-docx-view.js'); process.exit(1); }
    console.log('docxView.js còn mới'); process.exit(0);
}
fs.writeFileSync(target, out);
console.log('đã sinh', path.relative(R, target), out.length, 'byte');
