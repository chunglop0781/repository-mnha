// Kiểm tra bộ chuyển cú pháp Java/Python sang JavaScript (subset).
'use strict';
global.window = global;
require('../public/js/sourceJs');
const assert = require('assert');
const py = `a = 2\nb = 3\nif a < b:\n    print(a + b)\nelse:\n    print(0)\nfor i in range(1, 3):\n    print(i)`;
const pyJs = SourceJs.translatePython(py);
assert(pyJs.includes('if (a < b)'));
assert(pyJs.includes('for (let i = 1; i < 3; i++)'));
assert.doesNotThrow(() => new Function('console', pyJs));
const java = `public class Main {\n public static void main(String[] args) {\n  int a = 2;\n  int b = 3;\n  System.out.println(a + b);\n }\n}`;
const javaJs = SourceJs.translateJava(java);
assert(javaJs.includes('let a = 2'));
assert(javaJs.includes('console.log(a + b)'));
assert.doesNotThrow(() => new Function('console', javaJs));
console.log('source-js: OK');
