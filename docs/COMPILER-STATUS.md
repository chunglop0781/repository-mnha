# Trạng thái compiler/runner trong ZIP này

Tài liệu này mô tả chính xác implementation hiện có, không đồng nhất danh sách mục tiêu với tính năng đã hoàn thành.

## TypeScript

- TypeScript compiler chính thức được vendoring tại `public/vendor/typescript/typescript.js`; không cần tải CDN.
- `.ts` transpile sang JavaScript ES2020, có source map và diagnostic cú pháp.
- Adapter dùng `transpileModule`: chưa có semantic type-check đầy đủ cho toàn project, virtual filesystem, module/package resolution hay build graph nhiều file.

## Java → JavaScript

- Compiler thật: lexer + parser (`parts/c1.js`), bảng kiểu JDK (`c2.js`), phân giải kiểu tĩnh + codegen (`g1`–`g6`), ghép thành `public/js/compiler/java/compiler.js`; runtime Java riêng `runtime.js` (ghép từ `rt*.js`). Dựng lại bằng `scripts/build-java-compiler.sh`.
- Hỗ trợ: kiểu tĩnh, int/long/char/float/double đúng ngữ nghĩa (tràn số, chia nguyên, `/ by zero`), mảng nhiều chiều, String/StringBuilder, collections (List/Map/Set/Queue/Deque/PriorityQueue...), stream cơ bản, generics (xoá kiểu), interface/abstract/default method, enum (có body, `values/valueOf`), record, inner/nested/local/anonymous class, lambda và method reference, switch (cũ, mũi tên, expression, pattern), try/catch/finally/try-with-resources, ngoại lệ do người dùng định nghĩa, Scanner/BufferedReader, `System.exit`, giới hạn thời gian chạy.
- Chưa hỗ trợ: reflection, thread thật (Thread chạy tuần tự), I/O file/mạng, record pattern, sealed/permits kiểm tra, javac đầy đủ (package/import nhiều file chưa resolve như javac).
- Chạy trong iframe sandbox (`SourceJs.run`, nhánh `native==='java'`) hoặc trực tiếp trong Node bằng `JavaJs.runLocal`.

## Python → JavaScript

- Frontend Python riêng tại `public/js/compiler/python/index.js`; lexer/parser vẫn là indentation translator giới hạn, không phải CPython.
- Có hỗ trợ thực nghiệm: function đơn giản, return, if/elif/else, while, for-in, range, class đơn giản, `__init__`, `self`, gọi method, `print`, `input`, `len`, `list.append`.
- Chưa hỗ trợ đầy đủ: keyword/default/*args/**kwargs binding, tuple/dict/set semantics, slicing, comprehensions, LEGB/closure, multiple inheritance/MRO C3, descriptors/metaclasses, decorators, generators, async/await, import system và standard library.

## SQL offline

- Engine JavaScript viết lại theo dialect SQLite (`public/js/compiler/sql/index.js`), có lexer/parser thật, ba giá trị logic (NULL), collation, kiểu affinity, chạy offline trong trình duyệt; trạng thái DB lưu trong localStorage theo file/thư mục. Đây **không phải SQLite WASM/SQLite C engine**.
- Được so khớp từng câu lệnh với `sqlite3` thật (Python) bằng `test/compiler/sql.js` + `test/compiler/sql-oracle.py`.
- Transaction/SAVEPOINT là snapshot trong bộ nhớ, không bảo đảm ACID, locking hay crash recovery; không đọc/ghi file định dạng SQLite. Cú pháp ngoài tập hỗ trợ phải báo lỗi, không được coi là tương thích SQLite hoàn toàn.

## Bảo mật và chạy

- Java/Python được hạ về JS/TS rồi chạy trong iframe sandbox hiện có. SQL chạy trong module riêng và không `eval` JavaScript người dùng.
- Backend chỉ lưu project/file/lịch sử; các runner này chạy trên trình duyệt người dùng.

## Kiểm thử

Chạy `node test/compiler-runners.js` để kiểm tra TypeScript, Java class subset, Python class/function subset, SQL join/group/subquery/transaction/index. Các test này chỉ xác nhận subset đã triển khai, không chứng minh tương thích đầy đủ ngôn ngữ.
