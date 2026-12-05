// node test/mem-scan-recursion.js — bộ quét đệ quy vô hạn trước khi chạy: KHÔNG báo nhầm khi gọi hàm cùng tên của lớp cha (Cha::ham(), super.ham(), super().ham()).
const assert = require('assert');
const M = require('../public/js/memScan.js');
const ok = [
    ['cpp', 'class A{ public: void nhap(){ int x; } };\nclass B: public A{ public: void nhap(){ A::nhap(); } };\nint main(){ B b; b.nhap(); }'],
    ['java', 'class A{ void nhap(){ System.out.println(1); } }\nclass B extends A{ void nhap(){ super.nhap(); } }\npublic class Main{ public static void main(String[] a){ new B().nhap(); } }'],
    ['python', 'class A:\n    def nhap(self):\n        print(1)\nclass B(A):\n    def nhap(self):\n        super().nhap()\nB().nhap()\n'],
    ['python', 'class A:\n    def nhap(self):\n        print(1)\nclass B(A):\n    def nhap(self):\n        A.nhap(self)\nB().nhap()\n'],
];
ok.forEach(([l, c], i) => assert.strictEqual(M.scan(l, c), null, 'báo nhầm #' + i + ' (' + l + ')'));
const bad = [
    ['cpp', 'int f(int n){ return f(n+1); }\nint main(){ f(1); }'],
    ['cpp', 'class A{ public: void f(){ f(); } };\nint main(){ A a; a.f(); }'],
    ['python', 'def f(n):\n    return f(n+1)\nf(1)\n'],
];
bad.forEach(([l, c], i) => assert.ok(M.scan(l, c), 'bỏ sót đệ quy vô hạn thật #' + i + ' (' + l + ')'));
console.log('mem-scan-recursion: ' + (ok.length + bad.length) + ' ca — đạt');
