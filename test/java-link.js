'use strict';
const assert = require('assert');
require('../public/js/compiler/java/runtime.js');
require('../public/js/compiler/java/compiler.js');
require('../public/js/compiler/java/link.js');
require('../public/js/compiler/java/index.js');
const J = globalThis.JavaJs, R = globalThis.JavaRuntime;
function go(main, files, dir = 'lythuyet') {
    let out = '';
    try {
        const r = J.translate(main, { dir, file: 'Main.java', strictPackage: true, files });
        const $ = R.create({ write: (t) => { out += t; }, read: () => null });
        try { new Function('$', r.js)($); } catch (e) { out += String(e.stack || e); }
        return (r.fileReports.length ? r.fileReports.join('\n') + '\n-----\n' : '') + out;
    } catch (e) { return e.message; }
}
const P = 'package lythuyet;\n';
const main = P + 'import java.util.*;\npublic class Main {\n  public static void main(String[] args) {\n    Scanner sc = new Scanner(System.in);\n    SinhVien s = new SinhVien();\n    s.printInfor();\n    s.dangKyHoc();\n  }\n}\n';
const nguoi = { path: 'lythuyet/Nguoi.java', content: P + 'public class Nguoi {\n  private String ten, ngaySinh;\n  public Nguoi(){ System.out.println("cha"); }\n  public void printInfor(){ System.out.println(ten + " " + ngaySinh); }\n}\n' };
const sv = (body) => ({ path: 'lythuyet/SinhVien.java', content: P + 'public class SinhVien extends Nguoi {\n  public SinhVien(){ System.out.println("con"); }\n  public void dangKyHoc(){ ' + body + ' }\n}\n' });
const t = (name, got, re) => { console.log('== ' + name + '\n' + got); assert.match(got, re); };

t('cùng package', go(main, [sv(''), nguoi]), /^cha\ncon\nnull null\n$/);
t('thiếu file', go(main, [nguoi]), /^\[[^\n]*\n(?:)Main\.java:6: error: cannot find symbol[\s\S]*class SinhVien[\s\S]*2 errors/);
t('lỗi ở file liên kết', go(main, [sv('int x = ;'), nguoi]), /lythuyet\/SinhVien\.java:4: error:/);
t('lỗi lúc chạy ở file liên kết', go(main, [sv('int[] a = new int[1];\n a[2] = 0;'), nguoi]), /SinhVien\.java:5\)/);
t('file không gọi tới bị lỗi', go(main, [sv(''), nguoi, { path: 'lythuyet/Hong.java', content: P + 'public class Hong { void f() { int x = ; } }\n' }]), /LỖI FILE lythuyet\/Hong\.java[\s\S]*-----\ncha\ncon/);
const util = { path: 'tienich/Toan.java', content: 'package tienich;\npublic class Toan { public static int cong(int a, int b) { return a + b; } }\n' };
const useUtil = (imp, ref) => P + imp + 'public class Main { public static void main(String[] a) { System.out.println(' + ref + '.cong(2, 3)); } }\n';
t('import package', go(useUtil('import tienich.Toan;\n', 'Toan'), [util]), /^5\n$/);
t('import *', go(useUtil('import tienich.*;\n', 'Toan'), [util]), /^5\n$/);
t('tên đầy đủ', go(useUtil('', 'tienich.Toan'), [util]), /^5\n$/);
t('package không tồn tại', go(useUtil('import khongco.*;\n', 'Toan'), [util]), /package khongco does not exist/);
t('sai package', go(main, [sv(''), { path: nguoi.path, content: nguoi.content.replace('package lythuyet;', 'package khac;') }]), /cannot access Nguoi[\s\S]*bad source file/);
t('import static', go(P + 'import static tienich.Toan.cong;\npublic class Main { public static void main(String[] a) { System.out.println(cong(2, 3)); } }\n', [util]), /^5\n$/);
t('import static *', go(P + 'import static tienich.Toan.*;\npublic class Main { public static void main(String[] a) { System.out.println(cong(4, 5)); } }\n', [util]), /^9\n$/);
t('biến trùng tên file khác', go(P + 'public class Main { public static void main(String[] a) { int Diem = 3; System.out.println(Diem); } }\n', [{ path: 'lythuyet/Diem.java', content: P + 'public class Diem { void f() { int x = ; } }\n' }]), /LỖI FILE lythuyet\/Diem\.java[\s\S]*-----\n3\n/);
// hồi quy: private qua file khác, duplicate class, trang soạn thảo phải nạp link.js
const kin = { path: 'lythuyet/Kin.java', content: P + 'public class Kin { private int x; private Kin() {} public static Kin tao() { return new Kin(); } }\n' };
const dung = (body) => P + 'public class Main { public static void main(String[] a) { ' + body + ' } }\n';
assert.match(go(dung('System.out.println(Kin.tao().x);'), [kin]), /x has private access in Kin/);
assert.match(go(dung('new Kin();'), [kin]), /Kin\(\) has private access in Kin/);
assert.match(go(P + 'class Phu {}\npublic class Main { public static void main(String[] a) { new Khac(); } }\n', [{ path: 'lythuyet/Khac.java', content: P + 'public class Khac {}\nclass Phu {}\n' }]), /Khac\.java:3: error: duplicate class: lythuyet\.Phu/);
const pug = require('fs').readFileSync(__dirname + '/../views/code/editor.pug', 'utf8');
const at = pug.indexOf('/js/compiler/java/link.js');
assert.ok(at >= 0 && at < pug.indexOf('/js/compiler/java/index.js'), 'editor.pug chưa nạp link.js');
console.log('OK');
