# FIX 2026-12-20 — test lại Java / C / C++ / Python, sửa struct cục bộ

## Đã chạy (OpenJDK 21 + javac, gcc 13, Python 3.12) — tất cả PASS
java 54, java-extra 18, java-concurrent 12, java-diff 17, stackdiff 3, full-regression 3, native-runtime, python 67, python-extra 13, engines-js, compiler-runners, java-src-root, cpp-js, cpp-errors, cpp-fast, cpp-algorithm-extra, cpp-workers, cpp-wasm, cpp-includes (cần `npm install`), differential C/C++/Python 75/75.

## Lỗi đã sửa
1. **C/C++: khai báo `struct`/`class` TRONG hàm** (vd `int main(){ struct P {int x;int y;}; struct P p={2,3}; ... }`) báo `expected primary-expression before 'int'` (ca differential `c/struct`). Sửa `public/js/cppJs.js`: `parseStmt` nhận struct/class cục bộ, hoist lên đầu chương trình (`hoistedStructs`), biến khai báo kèm (`struct P {...} p={...};`) thành câu lệnh vardecl. Hỗ trợ cả method trong struct cục bộ.
2. **Test cũ lệch**: `test/compiler/java-concurrent.js` còn mong giới hạn 20s trong khi dự án đã đổi 60s (FIX-2026-12-20-java-loi-vao-lich-su) → sửa test thành 60s.
3. Thêm ca differential `cpp/local-struct-method` (`test/differential/cases.json`).

## Ghi chú môi trường
- `cpp-includes.js` cần `node_modules`; `native-runtime.js`/full-regression native cần `javac` (JDK, không chỉ JRE).

## File đã đụng
public/js/cppJs.js, test/compiler/java-concurrent.js, test/differential/cases.json, docs/fix-log/FIX-2026-12-20-c-cpp-local-struct-test-sync.md
