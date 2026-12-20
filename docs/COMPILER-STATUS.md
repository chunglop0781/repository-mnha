# Trạng thái compiler/runner trong ZIP này

Tài liệu này mô tả chính xác implementation hiện có, không đồng nhất danh sách mục tiêu với tính năng đã hoàn thành.

## Java → JavaScript

- Compiler thật: lexer + parser (`parts/c1.js`), bảng kiểu JDK (`c2.js`), phân giải kiểu tĩnh + codegen (`g1`–`g6`), ghép thành `public/js/compiler/java/compiler.js`; runtime Java riêng `runtime.js` (ghép từ `rt*.js`). Dựng lại bằng `scripts/build-java-compiler.sh`.
- Hỗ trợ: kiểu tĩnh, int/long/char/float/double đúng ngữ nghĩa (tràn số, chia nguyên, `/ by zero`), mảng nhiều chiều, String/StringBuilder, collections (List/Map/Set/Queue/Deque/PriorityQueue...), stream cơ bản, generics (xoá kiểu), interface/abstract/default method, enum (có body, `values/valueOf`), record, inner/nested/local/anonymous class, lambda và method reference, switch (cũ, mũi tên, expression, pattern), try/catch/finally/try-with-resources, ngoại lệ do người dùng định nghĩa, Scanner/BufferedReader, `System.exit`, giới hạn thời gian chạy.
- Chưa hỗ trợ: reflection, thread thật (Thread chạy tuần tự), I/O file/mạng, record pattern, sealed/permits kiểm tra, javac đầy đủ (package/import nhiều file chưa resolve như javac).
- Chạy trong iframe sandbox (`SourceJs.run`, nhánh `native==='java'`) hoặc trực tiếp trong Node bằng `JavaJs.runLocal`.

## Native backend runtime (new, optional)

- Added `POST /java/run` in the authenticated runner. It compiles a single source file with `javac` and executes it on a real JVM in a temporary directory. The runner Dockerfile currently installs OpenJDK 21; this is not Java 27 and is not a claim of full JDK 27 API coverage.
- Added `POST /sql/run`, which executes SQL against a configured real MySQL Server using the official command-line client. The optional Compose stack currently pins MySQL 8.4 LTS, so it provides genuine server transactions/ACID but does not claim MySQL 9.7/26.10 compatibility.
- Browser editor wiring is not yet implemented: browser execution continues to use the existing JavaScript transpiler and offline SQL engine unless the frontend is explicitly connected to these authenticated endpoints.
- See `docs/NATIVE-JAVA-MYSQL-RUNTIME.md` for setup, API examples, security boundaries, and version limitations.

## Python → JavaScript

- Frontend Python riêng tại `public/js/compiler/python/index.js`; lexer/parser vẫn là indentation translator giới hạn, không phải CPython.
- Có hỗ trợ thực nghiệm: function đơn giản, return, if/elif/else, while, for-in, range, class đơn giản, `__init__`, `self`, gọi method, `print`, `input`, `len`, `list.append`.
- Chưa hỗ trợ đầy đủ: keyword/default/*args/**kwargs binding, tuple/dict/set semantics, slicing, comprehensions, LEGB/closure, multiple inheritance/MRO C3, descriptors/metaclasses, decorators, generators, async/await, import system và standard library.

## SQL offline

- Engine JavaScript viết lại theo dialect SQLite (`public/js/compiler/sql/index.js`), có lexer/parser thật, ba giá trị logic (NULL), collation, kiểu affinity, chạy offline trong trình duyệt; trạng thái DB lưu trong localStorage theo file/thư mục. Đây **không phải SQLite WASM/SQLite C engine**.
- Được so khớp từng câu lệnh với `sqlite3` thật (Python) bằng `test/compiler/sql.js` + `test/compiler/sql-oracle.py`.
- Transaction/SAVEPOINT là snapshot trong bộ nhớ, không bảo đảm ACID, locking hay crash recovery; không đọc/ghi file định dạng SQLite. Cú pháp ngoài tập hỗ trợ phải báo lỗi, không được coi là tương thích SQLite hoàn toàn.

## Bảo mật và chạy

- Java/Python được hạ về JS rồi chạy trong iframe sandbox hiện có. SQL chạy trong module riêng và không `eval` JavaScript người dùng.
- Backend chỉ lưu project/file/lịch sử; các runner này chạy trên trình duyệt người dùng.

## Kiểm thử

Chạy `node test/compiler-runners.js` để kiểm tra Java class subset, Python class/function subset, SQL join/group/subquery/transaction/index. Các test này chỉ xác nhận subset đã triển khai, không chứng minh tương thích đầy đủ ngôn ngữ.

## Kiểm tra hồi quy mở rộng (2026-12-19)

- `node test/compiler/java.js`: 54 pass.
- `node test/compiler/java-extra.js`: 18 pass.
- `node test/compiler/java-diff/difftest.js`: 12 pass.
- `node test/compiler/python.js`: 67 pass.
- `node test/compiler/python-extra.js`: 13 pass.
- `node test/compiler/sql.js`: 33 pass sau khi sửa ép kiểu số và CAST chuỗi số có hậu tố.
- `examples/full-regression/JavaFullTest.java` biên dịch và chạy thành công bằng JDK thật trong môi trường kiểm tra (javac 21.0.12.1). Cùng fixture này **chưa chạy được** bằng browser Java compiler; hiện dừng ở API `Locale`. Đây là test chặn để không báo nhầm Java subset là JVM đầy đủ.
- Đã bổ sung MySQL CLI vào runner image và stack MySQL 8.4 tùy chọn; tuy nhiên chưa chạy fixture `mysql_practice_full.sql` end-to-end trên stack mới trong lần cập nhật này. Không có bằng chứng kiểm thử tương thích toàn bộ MySQL 9.7/26.10.

### Phạm vi phiên bản cần hướng tới

Tại ngày 2026-12-19, Java 27 là feature release mới nhất và Java 25 là LTS mới nhất theo roadmap Oracle. MySQL có nhánh Innovation 26.10 và LTS 9.7; MySQL 8.4 vẫn là một nhánh LTS được hỗ trợ. Những phiên bản này là mục tiêu kiểm thử native; không có nghĩa compiler JavaScript/SQL offline hiện tại đã tương thích với chúng.

### Giới hạn không được che giấu

- Java browser compiler vẫn là transpiler subset. Nó không thay thế `javac` + JVM, không có đầy đủ JDK modules, reflection, filesystem/network/process, thread thật, classpath/package nhiều file và mọi API mới.
- SQL browser engine vẫn là engine JavaScript offline theo SQLite, có một số nhánh tương thích cú pháp MySQL; không phải MySQL Server, không có toàn bộ MySQL parser/optimizer/storage engine, isolation/locking/replication, stored program hoặc đầy đủ semantics của các phiên bản MySQL hiện hành.
- Chế độ `setFullGroupBy` không biến SQLite engine thành MySQL. Chỉ đánh dấu một tính năng supported khi có test đối chiếu native engine cho đúng dialect/version.

Chạy toàn bộ bộ compiler subset và regression gate bằng `npm run test:compilers`.
- `npm test` (toàn bộ repository): chưa xác nhận PASS; trong môi trường này có test Cloudflare phụ thuộc MongoDB thất bại và một test media dùng đuôi audio/video trong luồng chỉ nhận ảnh; tiến trình tổng thể timeout. Chi tiết ở `docs/fix-log/FIX-2026-12-19-java-sql-compat-regression.md`.
