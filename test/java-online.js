// Java xem trên mạng: nạp file cùng thư mục + package import rồi chạy được (giả lập GitHub, không cần mạng).
'use strict';
const assert = require('assert');
const rs = require('../services/code/remoteSource.js');
for (const f of ['runtime', 'compiler', 'link', 'index']) require('../public/js/compiler/java/' + f + '.js');
const repo = {
    'bai/src/app/Main.java': 'package app;\nimport util.Toan;\npublic class Main { public static void main(String[] a) { new Ban().chao(); System.out.println(Toan.cong(1, 2)); } }\n',
    'bai/src/app/Ban.java': 'package app;\npublic class Ban { void chao() { System.out.println("chao"); } }\n',
    'bai/src/util/Toan.java': 'package util;\npublic class Toan { public static int cong(int a, int b) { return a + b; } }\n',
};
rs.listFolder = async ({ dirSegs }) => {
    const dir = dirSegs.join('/') + '/';
    const names = Object.keys(repo).filter((k) => k.startsWith(dir) && !k.slice(dir.length).includes('/'));
    if (!names.length) throw Object.assign(new Error('404'), { status: 404 });
    return names.map((k) => ({ name: k.slice(dir.length), type: 'file' }));
};
rs.fetchText = async (p) => repo[p.path];
const { javaOnlineFiles } = require('../controllers/code.controller.js');
(async () => {
    const parsed = rs.parseSourceUrl('https://github.com/o/r/blob/main/bai/src/app/Main.java');
    const src = repo[parsed.path];
    const ctx = await javaOnlineFiles(parsed, src);
    assert.strictEqual(ctx.dir, 'app');
    assert.deepStrictEqual(ctx.files.map((f) => f.path).sort(), ['app/Ban.java', 'util/Toan.java']);
    const r = globalThis.JavaJs.translate(src, { dir: ctx.dir, file: 'Main.java', files: ctx.files });
    let out = '';
    new Function('$', r.js)(globalThis.JavaRuntime.create({ write: (t) => { out += t; }, read: () => null }));
    assert.strictEqual(out, 'chao\n3\n');
    console.log('OK');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
