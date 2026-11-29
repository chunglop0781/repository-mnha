# MNHA Browser Compiler Architecture

## 1. Mục tiêu và nguyên tắc

MNHA chạy frontend compiler trên trình duyệt của từng người dùng. Backend hiện tại chỉ lưu project, file và lịch sử kết quả; backend không nhận chương trình để biên dịch hay thực thi. Các runner được tải như static assets cùng ứng dụng. Java, Python, SQL và TypeScript có frontend riêng, không dùng một phép thay thế từ khóa chung.

Luồng mục tiêu:

```text
Source (.java/.py/.sql/.ts)
  -> language lexer/parser
  -> AST
  -> semantic analysis / diagnostics
  -> intermediate representation (IR)
  -> TypeScript/JavaScript emitter
  -> TypeScript compiler (when output is TS)
  -> JavaScript sandbox
```

Đây là kiến trúc đích. Những frontend hiện được cài đặt ở mức subset được ghi rõ trong `COMPILER-STATUS.md`; không được suy ra rằng mọi tính năng trong đặc tả này đã hoạt động chỉ vì chúng xuất hiện trong tài liệu.

## 2. Cấu trúc mã nguồn

```text
public/
  vendor/typescript/
    typescript.js                 # TypeScript compiler chính thức, đóng gói nội bộ
    LICENSE.txt
  js/
    sourceJs.js                   # Điều phối runner cũ, sandbox và tương thích
    compiler/
      core/diagnostics.js         # Cấu trúc lỗi chung
      java/index.js               # Java frontend adapter
      python/index.js             # Python frontend adapter
      sql/index.js                # SQL teaching engine offline
      typescript/compiler.js      # TypeScript -> JavaScript
      runtime/                    # Vị trí mở rộng runtime dùng chung
```

`views/code/editor.pug` nạp các static assets nội bộ trước `codeEditor.js`. `config/codeConfig.js` đăng ký các ngôn ngữ Java, Python, SQL và TypeScript. `codeEditor.js` hiển thị mã trung gian, mã JavaScript và cảnh báo tương thích.

## 3. Java frontend – đặc tả tương thích

### 3.1 Kiểu dữ liệu

Phân biệt primitive và reference type: `byte`, `short`, `int`, `long`, `float`, `double`, `char`, `boolean`, array, class, interface, enum, `String`, `Object`, `null` và generic type. Phải kiểm tra assignment conversion, numeric promotion, casting, boxing/unboxing, default field values, `final`, static và scope.

Không được mặc định rằng Java `long` luôn tương đương JavaScript `number`; khi cần chính xác phải dùng `BigInt`/runtime wrapper. `char` là đơn vị UTF-16 16-bit trong Java, không phải một chuỗi Unicode tùy ý.

### 3.2 OOP

Class/object, constructor, constructor chaining (`this`, `super`), encapsulation, access modifier, inheritance, interface, abstract class/method, polymorphism, overriding, static/final, nested/inner/anonymous class, enum, record và sealed class. Runtime cần class metadata, instance fields, method dispatch và kiểm tra kiểu.

### 3.3 Overload

Tạo chữ ký phương thức từ tên + danh sách kiểu tham số. Chọn overload theo quy tắc Java: exact match, primitive widening, boxing/unboxing, reference widening, varargs và phát hiện overload mơ hồ. JavaScript không tự có overload theo chữ ký; emitter phải tạo dispatch hoặc tên nội bộ riêng.

### 3.4 Generics và collections

Generic class/interface/method, nhiều type parameter, bound (`extends`), wildcard (`?`, `? extends`, `? super`), inference và type erasure. Collections mục tiêu: `ArrayList`, `LinkedList`, `HashMap`, `TreeMap`, `HashSet`, `TreeSet`, `Queue`, `Deque`, `PriorityQueue`, `Stack`, `Iterator`, `ListIterator`, `Collections`, `Arrays`, Comparator/Comparable, Stream, Optional và lambda.

### 3.5 Exception

`try/catch/finally`, `throw/throws`, checked/unchecked exception, custom exception, inheritance, multi-catch, try-with-resources, exception chaining và stack trace. Checked exception cần được kiểm tra tĩnh nếu tuyên bố tương thích Java.

### 3.6 Packages và thư viện

Hỗ trợ package, import đơn/wildcard, static import, multi-file project, classpath, dependency graph và module descriptor. Thư viện mục tiêu gồm `java.lang`, `java.util`, `java.util.function`, `java.util.stream`, `java.time`, `java.math`, `java.text`, `java.io`, `java.nio`, `java.net`, `java.util.regex` và một phần `java.util.concurrent`. API phụ thuộc JVM, thread, filesystem hay network phải có adapter browser hoặc được báo không hỗ trợ.

## 4. Python frontend – đặc tả tương thích

### 4.1 Lexer và indentation

Python indentation là cú pháp. Lexer cần tạo `INDENT`, `DEDENT`, `NEWLINE`; phân biệt tab/space; xử lý comment, multiline string, triple quote, raw string, escape, f-string và continuation.

### 4.2 Dynamic object model

`int`, `float`, `complex`, `bool`, `str`, `list`, `tuple`, `dict`, `set`, `frozenset`, `bytes`, `bytearray`, `range`, `None`, object; mutable/immutable, truthiness, equality, hashing, slicing, negative indexing, unpacking, iterable/iterator và dynamic dispatch.

Builtins trọng yếu: `type`, `isinstance`, `issubclass`, `getattr`, `setattr`, `hasattr`, `dir`, `repr`, `str`, `hash`, `iter`, `next`, `len`, `range`, `enumerate`, `zip`, `map`, `filter`, `any`, `all`, `sum`, `min`, `max`, `sorted`, `reversed`, `super`.

### 4.3 Function và scope

Function là first-class object. Hỗ trợ positional/keyword/default arguments, `*args`, `**kwargs`, lambda, nested function, closure, recursion, annotations, `global`, `nonlocal`, unpacking và return tuple. Scope phải theo LEGB.

### 4.4 OOP

Class, instance, `self`, `__init__`, instance/class attributes, instance/class/static methods, inheritance, multiple inheritance, MRO/C3, overriding, `super`, property, descriptors, abstract base classes, dataclass, enum và metaclass. Multiple inheritance không thể rút gọn thành một `extends` đơn.

### 4.5 Decorator, generator và async

Function/class decorator, decorator có tham số, nhiều decorator, `functools.wraps`, `property`, `staticmethod`, `classmethod`; `yield`, `yield from`, generator state, `send/throw/close`; `async def`, `await`, `async for`, `async with`, coroutine, async generator và event loop adapter.

### 4.6 Exception và modules

`try/except/else/finally`, `raise`, `raise from`, exception hierarchy, traceback và chaining. Import module, relative import, package, `__init__.py`, `__name__`, `__main__`, module cache và circular import.

Thư viện chuẩn mục tiêu: `math`, `cmath`, `statistics`, `decimal`, `fractions`, `json`, `csv`, `datetime`, `time`, `calendar`, `collections`, `heapq`, `bisect`, `array`, `itertools`, `functools`, `operator`, `re`, `string`, `textwrap`, `os`, `sys`, `pathlib`, `io`, `tempfile`, `unittest`, `doctest`, `asyncio`, `zoneinfo`. Các API filesystem/network/process phải bị giới hạn trong browser sandbox.

## 5. SQL frontend – dialect và đặc tả

SQL là ngôn ngữ khai báo. Không dịch bằng cách thay từ khóa. Pipeline đúng phải parse AST, resolve schema/name, tạo query plan, thực thi trên relational database engine và quản lý transaction/database state.

Dialect mục tiêu được chọn là SQLite. Tương thích cần bao gồm:

- Types/affinity: `NULL`, `INTEGER`, `REAL`, `TEXT`, `BLOB`, boolean/date-time conventions, cast và collation.
- DDL: `CREATE/ALTER/DROP TABLE`, index, view, trigger, constraints, primary/foreign key, unique, not null, check, default, autoincrement.
- DML: `INSERT`, `INSERT ... SELECT`, `UPDATE`, `DELETE`, `REPLACE`, UPSERT và `RETURNING` theo phiên bản.
- Query: `SELECT`, `DISTINCT`, `WHERE`, `ORDER BY`, `GROUP BY`, `HAVING`, `LIMIT/OFFSET`, aggregate/scalar functions, subquery/correlated subquery, CTE/recursive CTE, UNION/UNION ALL/INTERSECT/EXCEPT, window functions, CASE, EXISTS, IN, BETWEEN, LIKE, NULL semantics.
- JOIN: INNER, LEFT, CROSS, self/multiple joins, ON/USING/NATURAL và subquery join.
- Functions: COUNT/SUM/AVG/MIN/MAX, string/math/date functions, JSON functions theo build SQLite.
- Transactions: BEGIN/COMMIT/ROLLBACK, savepoint, isolation behavior, atomicity và rollback khi lỗi.
- Index/database state: B-tree, unique/composite/partial index, query plan, foreign key enforcement, triggers, views, schema metadata, PRAGMA, import/export và persistence.

Không được tuyên bố ACID, index hay SQLite compatibility nếu runtime không thực thi các ngữ nghĩa đó.

## 6. TypeScript / JavaScript backend

TypeScript compiler được đóng gói trong `public/vendor/typescript/typescript.js`, không tải CDN. `.ts` được biên dịch sang `.js`; Java/Python có thể xuất mã trung gian để xem. TypeScript hỗ trợ cú pháp type-level và OOP của TypeScript; Java/Python không tự động trở thành tương đương ngữ nghĩa TypeScript.

Mục tiêu TypeScript: annotations, interface, class, constructor, abstract class, inheritance, access modifiers, static/readonly, generic, union/intersection/literal, enum, tuple, function type, type alias, optional member/parameter, overload signatures, namespace/module, decorator theo cấu hình, type guard/narrowing, conditional/mapped/utility types, `.d.ts`, import/export và source maps.

JavaScript là artifact cuối cùng để thực thi. Sandbox phải giới hạn quyền truy cập DOM/network/storage và có cơ chế dừng chương trình; không được chạy mã không tin cậy trong cùng global scope của ứng dụng.

## 7. Diagnostics và source mapping

Diagnostics phải chứa language, file, line, column, code, message và source excerpt. Lỗi runtime phải giữ stack trace. Source map phải ánh xạ từ JS sinh ra về file/dòng nguồn gốc. Lỗi parser/type checker không được chuyển thành cảnh báo rồi vẫn chạy code lỗi.

## 8. Cấu trúc kiểm thử

Mỗi tính năng phải có test dương và test âm. Java cần test overload, inheritance, interface, generics, collection, package và exception. Python cần test indentation, LEGB, closure, MRO, decorator, generator, async, import và exception. SQL cần test null semantics, joins, subqueries, constraints, rollback, index, query plan và persistence. TypeScript cần test type checking, generics, class/interface, module và source map.

Một tính năng chỉ được đánh dấu supported khi có implementation và test. Nếu chưa có implementation, phải hiện cảnh báo hoặc lỗi rõ ràng, không tạo kết quả giả.
