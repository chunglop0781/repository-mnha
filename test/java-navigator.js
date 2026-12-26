// test/java-navigator.js — cây Navigator của Java
const assert = require('assert');
const N = require('../public/js/javaNavigator');
const src = `package a.b;
import java.util.*;
/* class Gia {} */
public class SinhVien {
    private String ma, ten = "a;{b", ngaySinh;
    private double gpa = 1.5;
    static Map<String, Integer> m = new HashMap<String, Integer>();
    int[] a = {1, 2}; int b[];
    public SinhVien(String ma, final String ten) { if (ma == null) {} }
    boolean checkDoB(String s) { return true; }
    public void chuanHoaTen() { new Object() { void an() {} }; }
    @Override public String toString() { return "}"; }
    static <T> List<T> of(T... x) throws Exception { return null; }
    enum Loai { A, B("x"); int k; }
    record P(int x, int y) {}
}
interface I { void f(); }`;
const [c, i] = N.parse(src);
const names = (k) => c.children.filter((x) => x.kind === k).map((x) => x.name);
assert.deepStrictEqual(names('field'), ['ma', 'ten', 'ngaySinh', 'gpa', 'm', 'a', 'b']);
assert.deepStrictEqual(names('method'), ['checkDoB', 'chuanHoaTen', 'toString', 'of']);
assert.strictEqual(N.label(c.children.find((x) => x.kind === 'ctor')), 'SinhVien(String ma, String ten)');
assert.strictEqual(c.children.find((x) => x.name === 'm').type, 'Map<String, Integer>');
assert.strictEqual(c.children.find((x) => x.name === 'b').type, 'int[]');
assert.strictEqual(c.children.find((x) => x.name === 'ma').line, 5);
assert.deepStrictEqual(c.children.find((x) => x.name === 'Loai').children.map((x) => x.name), ['A', 'B', 'k']);
assert.deepStrictEqual(c.children.find((x) => x.name === 'P').children.map((x) => x.name), ['x', 'y']);
assert.strictEqual(i.children[0].vis, 'public');
for (const bad of ['class A { void f( ', 'class A { int x = ', 'class', '}}}{', 'class A { <', '@', 'class A { x(); ; , }']) N.parse(bad);
console.log('OK');
