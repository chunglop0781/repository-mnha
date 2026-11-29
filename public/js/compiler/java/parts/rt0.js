/* Java runtime cho trình biên dịch Java → JavaScript (chạy trong trình duyệt / iframe sandbox).
 * createJavaRuntime phải tự chứa hoàn toàn vì được serialize bằng toString() vào iframe. */
(function (root) {
  'use strict';
