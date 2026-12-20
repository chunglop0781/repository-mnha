# Handover — việc tiếp theo: bổ sung engine Java 27 / MySQL 8.4 (mô phỏng JS)

Đọc trước (đúng thứ tự, đừng đọc cả repo): `CLAUDE.md` → `SUPPLEMENTS-JAVA.md` → 2 file mới nhất trong `docs/fix-log/`.

## Bối cảnh
- Java: `public/js/compiler/java/parts/` (c*=parser, g*=codegen, rt*=runtime). SQL: `public/js/compiler/sql/` (index.js, innodb-sim.js).
- Đây là MÔ PHỎNG trong JS, không phải HotSpot/InnoDB thật. Không hứa "toàn bộ JDK/MySQL"; mở rộng theo từng nhóm API, API chưa hỗ trợ phải báo lỗi rõ ràng.
- Test: `node test/compiler/java.js`, `java-extra.js`, `java-diff/difftest.js` (so với `java` thật), `sql.js`, `full-regression.js`, `node test/engines-js.js`. Hiện tất cả pass (java 54, java-extra 18, difftest 16, java-concurrent 12, sql 33, full-regression, engines-js).

## Việc còn thiếu (grep nhanh, chưa thấy trong code) — làm MỖI LƯỢT 1 NHÓM
Java: (ĐÃ XONG vòng 7: regex Pattern/Matcher, java.time LocalDate/LocalTime/LocalDateTime/Duration/Period/ChronoUnit/DayOfWeek/Month/DateTimeFormatter; ĐÃ XONG vòng 8: CompletableFuture, ReentrantLock/Condition, Semaphore, CountDownLatch, TimeUnit — xem `docs/fix-log/FIX-2026-12-20-java-concurrent.md`). Còn: ZonedDateTime/Instant/Clock, Executors/ExecutorService/BlockingQueue/CyclicBarrier/ReentrantReadWriteLock (cùng họ concurrent, rt8 là chỗ thêm), luồng treo/tiếp tục giữa chừng (ping-pong, wait/notify thật — cần luồng dạng generator), Thread.sleep nhường luồng, virtual thread, java.nio.file (Files/Paths — bản ảo trong bộ nhớ), MessageDigest/Base64, Socket/HttpClient (chỉ giả lập/loopback), module system.
SQL: CREATE VIEW, CREATE INDEX + EXPLAIN (chọn index, type/key/rows), window function (OVER), CTE đệ quy, GRANT/REVOKE + quyền theo user, gap lock / REPEATABLE READ vs READ COMMITTED vs SERIALIZABLE, SHOW ..., mô phỏng handshake/protocol cơ bản.

## Quy tắc làm việc (tiết kiệm token)
1. Mỗi lượt: chọn 1 nhóm → viết test trước vào `test/compiler/` → sửa → chạy CHỈ test liên quan, rồi 1 lần full-regression.
2. Dùng `grep -n`/`sed -n a,bp` cắt dòng (`cut -c1-200`), không `cat` cả file; các file parts rất dài trên 1 dòng.
3. Không viết lại file, không giải thích dài; trả lời cuối ≤ 10 dòng.
4. Cuối lượt: `node --check` file đã sửa, ghi `docs/fix-log/FIX-<ngày>-<nội-dung>.md`, đóng zip FULL theo `CLAUDE.md`.

## Prompt mẫu cho lượt kế (dán vào chat mới cùng file zip)
```
Giải nén zip, chỉ đọc: CLAUDE.md, SUPPLEMENTS-JAVA.md, docs/HANDOVER-NEXT.md và 2 file mới nhất trong docs/fix-log/.
Việc lượt này (chỉ làm đúng nhóm này): <ví dụ: Java — ZonedDateTime/Instant/Clock, hoặc Java — Executors/ExecutorService/BlockingQueue>.
Quy trình theo mục "QUY TRÌNH LÀM VIỆC TIẾT KIỆM TOKEN" trong CLAUDE.md: viết test trước, sửa parts/*.js, chạy scripts/build-java-compiler.sh, chạy test liên quan rồi full 1 lần.
Cuối lượt: node --check, ghi docs/fix-log, cập nhật HANDOVER-NEXT.md, đóng zip FULL, present_files; trả lời cuối ≤ 10 dòng.
```

## Stack trace — tiếp tục
Đã thêm frame method và 3 ca so sánh JDK 21 (xem FIX-2026-12-20-java-stack-partial.md). Chưa hoàn tất lambda, constructor, native frames, source mapping và regression mở rộng.
