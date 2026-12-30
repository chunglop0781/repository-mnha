'use strict';
// Chạy qua SourceJs.run như nút "Chạy": phải dùng bản đã liên kết nhiều file, không dịch lại riêng Main.java.
const assert = require('assert');
global.window = globalThis;
for (const f of ['compiler/java/runtime', 'compiler/java/compiler', 'compiler/java/link', 'compiler/java/index', 'sourceJs']) require('../public/js/' + f + '.js');

// iframe giả: chạy <script> trong srcdoc và chuyển postMessage về trang
let listener;
window.addEventListener = (_, f) => { listener = f; }; window.removeEventListener = () => {};
global.document = {
    createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
    body: { appendChild(fr) { setTimeout(() => new Function('parent', 'window', fr.srcdoc.replace(/^<script>|<\/script>$/g, ''))({ postMessage: (d) => listener({ data: d }) }, {}), 0); } }
};

const files = [
    { path: 'lythuyet/Nguoi.java', content: 'package lythuyet;\npublic class Nguoi { public Nguoi(){ System.out.println("cha"); } }' },
    { path: 'lythuyet/SinhVien.java', content: 'package lythuyet;\npublic class SinhVien extends Nguoi { public SinhVien(){ System.out.println("con"); } }' }
];
const source = 'package lythuyet;\npublic class Main { public static void main(String[] a) { SinhVien s = new SinhVien(); } }';
const compiled = global.SourceJs.compileIntermediate('java', source, { dir: 'lythuyet', file: 'Main.java', files });
let out = '';
const timer = setTimeout(() => { console.error('không chạy xong'); process.exit(1); }, 5000);
global.SourceJs.run({ lang: 'java', source, compiled, log: (t) => { out += t; }, done: (r) => {
    clearTimeout(timer);
    assert.strictEqual(r.error, null, r.error);
    assert.strictEqual(out, 'cha\ncon\n');
    console.log('OK');
} });
