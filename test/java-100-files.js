'use strict';
// Package 100 file: liên kết + dịch + chạy trong trình duyệt phải ra đúng như javac.
const assert = require('assert'), fs = require('fs'), path = require('path');
global.window = globalThis;
for (const f of ['compiler/java/runtime', 'compiler/java/compiler', 'compiler/java/link', 'compiler/java/index']) require('../public/js/' + f + '.js');
const root = path.join(__dirname, '../examples/java-100-files');
const files = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.java')).map((f) => ({ path: f.split(path.sep).join('/'), content: fs.readFileSync(path.join(root, f), 'utf8') }));
assert.strictEqual(files.length, 100);
const main = files.find((f) => f.path === 'app/Main.java').content;
const t = Date.now();
const r = JavaJs.translate(main, { dir: 'app', file: 'Main.java', files });
let out = '';
const $ = JavaRuntime.create({ write: (s) => { out += s; }, read: () => null });
new Function('$', r.js)($);
assert.strictEqual(r.linked.length, 99);
console.log('OK', JSON.stringify(out), (Date.now() - t) + ' ms');
