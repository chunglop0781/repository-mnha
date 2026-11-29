# HANDOFF — compiler Python / Java / SQL (cập nhật 2026-11-29)

Kiểm tra nhanh: `node test/compiler/python.js` (67), `python-extra.js` (13), `java.js` (22 pass/32 fail ở baseline → mục tiêu 0), `node test/compiler-runners.js`.
Harness: `test/compiler/harness.js` — tự nạp `java/runtime.js` + `java/compiler.js` NẾU `runtime.js` tồn tại; và gọi `JavaJs.runLocal(src, stdin)` → `{out,error,js}`.

## Trạng thái
| Phần | Trạng thái |
|---|---|
| Python | XONG (compiler thật + runtime, 80/80). |
| SQL | XONG: engine mới dialect SQLite (`public/js/compiler/sql/index.js`, giữ API `SqlJs.execute/format/reset/useDatabase/capabilities`), 33/33 `test/compiler/sql.js` (so khớp `sqlite3` thật của Python qua `sql-oracle.py`). |
| Java | XONG: `parts/` → `compiler.js` + `runtime.js` (dựng bằng `scripts/build-java-compiler.sh`), nối vào `sourceJs.js` + `views/code/editor.pug`. 54/54 `java.js`, 16/16 `java-extra.js`. SỬA file trong `parts/` rồi chạy script build, đừng sửa trực tiếp compiler.js/runtime.js. |

## Java parts (đã khôi phục + kiểm cú pháp)
- Runtime: `cat rt0 rt1 rt2 rt3 rt9 > ../runtime.js` (đã `node --check` OK).
- Compiler: `c1` (lexer+parser, `JavaParser`), `c2` (`JavaTypes`), rồi g1..g5 là các mảnh của MỘT hàm `compile(src)` trong IIFE:
  g1 (bảng lớp, phân giải, ép kiểu; mở `(function(root){ function compile(src){`), g2 (biểu thức), g3 (lời gọi), g4 (new/anon/lambda/mref), g5 (câu lệnh, switch, try, foreach — MỚI, cú pháp OK, chưa chạy thử).
  Kiểm: `(cat g1 g2 g3 g4 g5; echo "  }"; echo "})(typeof window!=='undefined'?window:globalThis);") | node --check /dev/stdin`
- Quy ước sinh mã: `new C(outer).$cK(args)`; trường `_name`; enum `C._NAME`, `C.$values()`, `C.$valueOf(s)`; ctor `$cK`, field-init `$fi_<js>`; interface mix bằng `$.mix(C,[...])`; lambda `$.L(fn)`; prelude cần `const $B=BigInt,$N=Number,$M=Math;`.

## Việc kế tiếp
1. Thêm test Java khó hơn (generics phức tạp, interface generic + lambda, Iterator tự viết, nested class trong local class, enum body có phương thức mangle theo arity).
2. (Đã xong) Lớp/kiểu đặt tên trùng thuộc tính `Object.prototype` (`constructor`, `toString`...) chạy đúng — bảng tham số kiểu `tps` cũng dùng `Object.create(null)`.
3. (Đã xong) Bảng tra cứu `COLL/MAPS/JDK/RT_EX/DBLF` dùng `Object.create(null)` — tên như `toString`, `valueOf`, `hasOwnProperty` không còn bị nhận nhầm là tên JDK.
