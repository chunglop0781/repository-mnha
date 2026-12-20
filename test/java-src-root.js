'use strict';
// Source Root cho Java: package = đường dẫn từ Source Root tới file (giống IntelliJ/VS Code/javac).
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const base = path.join(__dirname, '..', 'public', 'js');
const ctx = vm.createContext({ console, Object, Array, String, Number, RegExp, Error, JSON, Math, Date, Map, Set, Promise, BigInt, parseInt, parseFloat, isNaN, Infinity, NaN });
ctx.globalThis = ctx;
for (const f of ['compiler/java/runtime.js', 'compiler/java/compiler.js', 'compiler/java/index.js', 'javaSrcRoot.js']) vm.runInContext(fs.readFileSync(path.join(base, f), 'utf8'), ctx, { filename: f });
const R = ctx.JavaSrcRoot, J = ctx.JavaJs;
const dir = 'Cong_nghe_Java-1-2-26(N04)/28tech/buoi-02/hoclaptrinhjava';
const root = 'Cong_nghe_Java-1-2-26(N04)/28tech/buoi-02';
assert.strictEqual(R.expectedPackage(dir, root), 'hoclaptrinhjava');
assert.strictEqual(R.relDir(root, root), '');                              // file ở ngay Source Root → không package
assert.strictEqual(R.expectedPackage('a/b/c', ''), 'a.b.c');               // mặc định: như cũ
assert.strictEqual(R.rootFor(dir, [root, 'Cong_nghe_Java-1-2-26(N04)']), root);   // gốc sâu nhất thắng
assert.strictEqual(R.rootFor('khac/x', [root]), '');                        // gốc không nằm trên đường dẫn → bỏ qua
const src = (pkg) => (pkg ? 'package ' + pkg + ';\n' : '') + 'public class HocLapTrinh { public static void main(String[] a) { System.out.println(1); } }';
const tr = (code, d) => J.translate(code, { dir: d, file: 'HocLapTrinh.java' });
tr(src('hoclaptrinhjava'), R.relDir(dir, root));                           // khớp với root = buoi-02
assert.throws(() => tr(src('hoclaptrinhjava'), R.relDir(dir, '')), /does not match the expected package/);   // root mặc định → package phải là đường dẫn đầy đủ
tr(src(''), R.relDir(root, root));                                         // ở gốc, không package → OK
assert.throws(() => tr(src('hoclaptrinhjava'), R.relDir(root, root)), /does not match the expected package ""/);  // ở gốc mà còn package → lỗi
console.log('java-src-root: PASS');
const st = (code, d) => J.translate(code, { dir: d, file: 'HocLapTrinh.java', strictPackage: true });
assert.throws(() => st(src(''), R.relDir(dir, root)), /missing package declaration[\s\S]*package hoclaptrinhjava;/);   // đã chọn root, thiếu package → lỗi
st(src('hoclaptrinhjava'), R.relDir(dir, root)); st(src(''), '');                                                   // đủ package / file ở gốc → OK
tr(src(''), R.relDir(dir, ''));                                                                                      // chưa chọn root → như cũ
console.log('java-src-root strict: PASS');
