# MNHA engines — vòng 6 (classfile/bytecode + InnoDB buffer/redo)

Ngày: 2026-12-20

## Java
- **rt6**: ClassFile (magic CAFEBABE, major 65), constant pool UTF8, method code
- Mini **bytecode interpreter**: iconst/bipush/iload/istore/iadd/isub/imul/idiv/if/goto/return/invoke
- `$.defineClass` / `$.runBytecode` / `ClassLoader.loadBytecode`
- Generational GC, JIT tiers, Workers, ManagementFactory, serialization ACED, reflection, annotations (các vòng trước)

## SQL
- **InnoDBSim** (inlined): buffer pool (LRU, dirty), **redo log + LSN**, checkpoint, recovery stats
- Multi-connection `openConnection` / `closeConnection`
- Dirty page + redo trên INSERT/UPDATE/DELETE
- MVCC undo-log, locks/deadlock, PL CURSOR/HANDLER/IF/WHILE (vòng trước)

## API mới
```js
JavaRuntime: defineClass, runBytecode, heapStats, jitStats, bytecodeStats, parallelMap, threadModel
SqlJs: innodbStats(), innodbCheckpoint(), innodbRecovery(), openConnection(), getUndoLogSize()
```

## Tests
java 54 · sql 33 · engines-js PASS

## Ranh giới
Vẫn là mô phỏng trong JS (không thay HotSpot/InnoDB native). Đủ surface để học/demo/kiểm thử hành vi gần JVM/InnoDB.

---
# Vòng 7 — regex + java.time (2026-12-20)
- **rt7.js**: `Pattern`/`Matcher`/`MatchResult` (find/matches/lookingAt/group tên & số/start/end/replaceAll/replaceFirst/results/split/quote, cờ CASE_INSENSITIVE/MULTILINE/DOTALL/LITERAL), exception `PatternSyntaxException`.
- **java.time**: `LocalDate`, `LocalTime`, `LocalDateTime`, `Duration`, `Period`, `ChronoUnit`, `DayOfWeek`, `Month`, `DateTimeFormatter` (ofPattern: y M d E H h m s S a, 'literal'; ISO_LOCAL_*), `DateTimeException`, `DateTimeParseException`. long trả về BigInt.
- Chưa có: ZonedDateTime/Instant/Clock/ZoneId, locale-specific format.
- Sửa lỗi cũ: `Runtime.freeMemory()` luôn ≤ `totalMemory()` (trước đó `t05_valueof` fail).
- Test: `test/compiler/java-diff/t17_regex.java`, `t18_time.java` (so với JDK thật). Java diff 14/14.

---
# Vòng 8 — java.util.concurrent (2026-12-20)
- **rt8.js**: `CompletableFuture` (supplyAsync/runAsync/thenApply/thenCompose/thenCombine/allOf/anyOf/handle/exceptionally/whenComplete/orTimeout…), `ReentrantLock`+`Condition`, `Semaphore`, `CountDownLatch`, `TimeUnit` (enum đầy đủ). Exception mới: `CompletionException`, `CancellationException`, `IllegalMonitorStateException`, `IllegalThreadStateException`.
- Mô hình: lệnh chặn chạy các luồng đang chờ tại chỗ; thời gian ảo; chặn mãi → thông báo giới hạn thời gian chạy như vòng lặp vô hạn (JDK thật treo, không bịa lỗi). Chưa có: Executors/ExecutorService/BlockingQueue, ping-pong giữa luồng.
- Sửa lỗi cũ: `new Thread(...)` (rt4) từng luôn lỗi NPE; `Thread.currentThread()` sai sau luồng lồng nhau.
- Test: `t19_completable.java`, `t20_locks.java` (so JDK thật), `test/compiler/java-concurrent.js`. Java diff 16/16.

---
# Vòng 9 — lambda frames + constructor frames + native frames + exact expr line map (2026-12-20)
- **Constructor frames**: mọi `$cN` / defaultCtor đẩy `$.enter(cls, "<init>")` + try/catch/finally `$.leave` + `$.trace`, kèm `$.line` cho từng câu lệnh trong thân constructor.
- **Lambda frames**: `lambdaE` bọc thân lambda bằng `$.enter(clsPath, "lambda$N")` / leave / trace; expression-body cũng set line.
- **Native frames**: `StackTraceElement.isNativeMethod()`, `getFileName()=="Native Method"`, `getLineNumber()==-2`; API `$.enterNative(cls, method)`.
- **Ánh xạ dòng chính xác cho mọi biểu thức**: `ex()` gọi `exCore` rồi với mọi node có `.line` (trừ lit/this/super/name) sinh `($.line(L), <expr>)` — stack trace trỏ đúng dòng biểu thức khi ném NPE/IndexOutOfBounds/… 
- Không phá vỡ test cũ (java-diff / concurrent).
