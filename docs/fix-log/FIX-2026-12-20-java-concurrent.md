# FIX 2026-12-20 — Java: CompletableFuture + ReentrantLock/Condition/Semaphore/CountDownLatch (vòng 8)

## Thêm mới
- `public/js/compiler/java/parts/rt8.js` (mới, ghép trước rt9 trong `scripts/build-java-compiler.sh`): `CompletableFuture` (supplyAsync/runAsync/completedFuture/failedFuture/allOf/anyOf, thenApply/Accept/Run/Compose/Combine/AcceptBoth/RunAfterBoth, applyToEither/acceptEither/runAfterEither, handle/whenComplete/exceptionally, complete/completeExceptionally/cancel/get/join/getNow/orTimeout/completeOnTimeout, các biến thể `*Async` + executor), `ReentrantLock` + `Condition`, `Semaphore`, `CountDownLatch`, `TimeUnit` đầy đủ (enum + convert/toXxx).
- Ngữ nghĩa ngoại lệ đúng JDK: lỗi trong stage bị bọc `CompletionException`; `completeExceptionally` lưu nguyên; `get()` → `ExecutionException(cause)`, `join()` → `CompletionException`.
- Exception mới (`rt1.js`): `CompletionException`, `CancellationException`, `IllegalMonitorStateException`, `IllegalThreadStateException`; tên lớp mới thêm vào `JDK`/`RT_EX` ở `parts/c2.js`; `'execute'` thêm vào danh sách method lambda (`Executor` là functional interface).

## Mô hình
Luồng vẫn là job chạy-đến-hết (rt4). Lệnh chặn (get/join/await/acquire/lock…) chạy các luồng đang chờ NGAY TẠI CHỖ (`runUntil`) cho tới khi điều kiện thoả. Thời gian ảo: hết luồng mà chưa thoả → lệnh có hạn chờ trả false/ném `TimeoutException`; lệnh không hạn chờ (JDK thật sẽ treo mãi) dừng bằng đúng thông báo giới hạn thời gian chạy của dự án, giống vòng lặp vô hạn — KHÔNG bịa lỗi Java nào. `Condition.awaitUntil(Date)` cài thật. `orTimeout/completeOnTimeout` dùng timer ảo chạy khi hết luồng. Không hỗ trợ: hai luồng ping-pong nhiều lần (cần treo/tiếp tục giữa chừng).

## Sửa lỗi có sẵn (bắt buộc để nhóm này chạy)
- `rt4.js`: `new Thread(...)` luôn lỗi (`JObject.call(this)` trên ES class → TypeError → NPE). Viết lại `_ThreadX` thành `class extends JObject`; `new Thread("tên")` nhận tên đúng.
- `rt4.js`: job luồng lồng nhau đặt `_current = null` khi xong → `Thread.currentThread()`/chủ sở hữu khoá sai; nay khôi phục giá trị cũ.
- `rt4.js` đã `throw new $.IllegalMonitorStateException/IllegalThreadStateException` nhưng chưa hề định nghĩa → nay định nghĩa ở `rt1.js`.

## Test
- Mới: `test/compiler/java-diff/t19_completable.java`, `t20_locks.java` (so với JDK 21 thật); `test/compiler/java-concurrent.js` (12 ca không so được với JDK: chặn mãi → thông báo giới hạn thời gian, timeout ảo, khoá qua await, TimeUnit); thêm vào `npm run test:compilers`.
- Kết quả: java 54, java-extra 18, difftest 16/16, java-concurrent 12, sql 33, full-regression OK, engines-js PASS, compiler-runners OK.

## File đã đụng
`parts/rt8.js` (mới), `parts/rt1.js`, `parts/rt4.js`, `parts/c2.js`, `scripts/build-java-compiler.sh`, `compiler.js`+`runtime.js` (sinh ra), `package.json`, test như trên, `SUPPLEMENTS-JAVA.md`, `docs/HANDOVER-NEXT.md`.

## Giới hạn đã biết
- Không có `Executors`/`ExecutorService`/`BlockingQueue`; `supplyAsync(s, executor)` chỉ nhận executor là lambda/đối tượng có `execute(Runnable)`.
- `Thread.sleep`/`TimeUnit.sleep` vẫn là no-op (không nhường cho luồng khác).
- `TimeUnit.values().length` (không qua biến có kiểu) sinh `._length` → null: hạn chế chung của codegen với kết quả JDK không có kiểu tĩnh.
- `node --check` riêng từng `parts/rtN.js` báo lỗi vì là mảnh ghép; kiểm tra `compiler.js`/`runtime.js` đã ghép (script build tự làm).

## Cập nhật: lỗi in ra phải y chang Java thật
- Bỏ `java.lang.Error: MNHA…` tự đặt. Ngoại lệ uncaught của nhóm này (CompletionException/ExecutionException + `Caused by`, IllegalMonitorStateException, TimeoutException, CancellationException, IllegalArgumentException) đã đối chiếu dòng đầu với JDK 21 thật: khớp từng chữ; dòng `\tat` theo quy ước chung của dự án.
