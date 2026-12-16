// test/code-name-length.js — tên file code (không đuôi) dài tới 120 ký tự; tên thư mục vẫn tối đa 60.
const assert = require('assert');
const { FILE_STEM_RE, NAME_RE } = require('../config/codeConfig');
const cs = require('../services/code/codeStore');
const real = '00_db_1821.Find_Customers_With_Positive_Revenue_this_Year(ver_2)';
assert.strictEqual(real.length, 64);
assert.ok(FILE_STEM_RE.test(real), 'tên 64 ký tự (file SQL thật của người dùng) hợp lệ');
assert.ok(FILE_STEM_RE.test('a'.repeat(120)) && !FILE_STEM_RE.test('a'.repeat(121)), 'giới hạn đúng 120');
assert.ok(!FILE_STEM_RE.test('.' + 'a'.repeat(5)) && !FILE_STEM_RE.test('a..b') && !FILE_STEM_RE.test('a/b'), 'các quy tắc khác giữ nguyên');
assert.ok(NAME_RE.test('a'.repeat(60)) && !NAME_RE.test('a'.repeat(61)), 'thư mục vẫn tối đa 60');
if (cs.cleanFileName) {
  assert.strictEqual(cs.cleanFileName('sql', real + '.sql'), real + '.sql');
  assert.throws(() => cs.cleanFileName('sql', 'a'.repeat(121) + '.sql'), /không hợp lệ/);
}
console.log('code-name-length: tất cả đạt');
