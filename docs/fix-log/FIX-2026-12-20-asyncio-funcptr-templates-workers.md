# FIX-2026-12-20: Python asyncio đầy đủ, C con trỏ hàm đầy đủ, C++ template/variadic/type traits nâng cao, C++ đa luồng Web Worker

## Thay đổi

### 1. Python: `asyncio` đầy đủ & kiểm thử tích hợp trình duyệt
- `public/js/compiler/python/runtime.js`: Thêm module `asyncio` chạy trên event loop JS (`Promise` + `setTimeout`):
  - `run`, `sleep`, `create_task`, `ensure_future`, `gather` (có `return_exceptions`), `wait_for`, `wait` (`ALL_COMPLETED`/`FIRST_COMPLETED`/`FIRST_EXCEPTION`), `as_completed`, `shield`, `to_thread`, `get_running_loop`, `get_event_loop`, `new_event_loop`, `set_event_loop`, `current_task`, `all_tasks`, `iscoroutine`, `iscoroutinefunction`, `isfuture`, `isawaitable`.
  - Lớp `Future`, `Task`, `Handle`, `AbstractEventLoop`, `Lock`, `Event`, `Semaphore`, `BoundedSemaphore`, `Condition`, `Queue`, `LifoQueue`, `PriorityQueue`.
  - Ngoại lệ `CancelledError`, `TimeoutError`, `InvalidStateError`, `QueueEmpty`, `QueueFull`, `LimitOverrunError`.
- `public/js/compiler/python/compiler.js`: Nhận diện `import asyncio` / `from asyncio import run`, bật `asyncUsed = true`, tự động `await $.asyncioRun(() => ...)` cho `asyncio.run(...)` ở cấp module (giữ ngữ nghĩa lazy coroutine).
- `test/differential/worker.js`: Tự động gọi `PythonJs.runLocalAsync` khi mã dịch có `async: true`.
- `test/compiler/python-asyncio-full.js`: 12 kiểm thử đầy đủ gồm cả kiểm thử tích hợp iframe sandbox + `postMessage` của `public/js/sourceJs.js`.

### 2. C: con trỏ hàm đầy đủ
- `public/js/cppJs.js`:
  - Hỗ trợ `typedef int (*Op)(int, int);`, biến/mảng con trỏ hàm cục bộ/toàn cục `int (*ops[3])(int, int) = {add, sub, mul};`, tham số con trỏ hàm, trường con trỏ hàm trong `struct`, hàm trả về con trỏ hàm `int (*pick(int k))(int, int)`.
  - Hỗ trợ gọi `fp(a, b)`, `(*fp)(a, b)`, `ops[i](a, b)`, `obj.fn(a)`, `pick(1)(4, 5)`, toán tử `&fn` và dereference `*fp`, so sánh `NULL`/`0`.

### 3. C++: template specialization, variadic & type traits nâng cao
- `public/js/cppTemplates.js` (mới), tích hợp có điều kiện trong `public/js/cppJs.js` (không ảnh hưởng đường chạy nhanh):
  - Full & partial class/struct template specialization (`template<> struct TypeId<int>`, `template<typename T> struct TypeId<T*>`, `template<typename T> struct Same<T, T>`).
  - Full function template specialization (`template<> int twice<int>(int x)`).
  - Variadic templates (`typename... Args`, `sizeof...(Args)`, đệ quy mở rộng pack) và C++17 fold expressions (`(args + ...)`, `(... * args)`, `(100 + ... + args)`).
  - `<type_traits>` nâng cao (`is_same`, `is_integral`, `is_floating_point`, `is_arithmetic`, `is_pointer`, `is_const`, `is_volatile`, `is_reference`, `is_lvalue_reference`, `is_rvalue_reference`, `is_array`, `is_void`, `is_signed`, `is_unsigned`, `conditional`, `enable_if`, `remove_const`/`volatile`/`cv`/`reference`/`cvref`/`pointer`, `add_pointer`/`const`/`lvalue_reference`/`rvalue_reference`, `decay`, `common_type`, `integral_constant`, `true_type`, `false_type`, các alias `_v` và `_t`), kèm `static_assert` và `if constexpr`.

### 4. C++: đa luồng thực sự bằng Web Worker
- `public/js/cppWorkers.js` (mới):
  - Chạy đa luồng thật bằng `Web Worker` (Blob URL trên trình duyệt) và `worker_threads` (trên Node.js).
  - Hỗ trợ `SharedArrayBuffer` + `Atomics` cho `createSharedMutex()` và `createSharedAtomicInt()` (tự động fallback khi thiếu COOP/COEP).
  - `spawn()`, `runCppInWorker()`, `hardwareConcurrency()`, `terminateAll()`.
- `public/js/cppJs.js`: Cập nhật `std::thread` (`join`, `detach`, `joinable`, `get_id`, `hardware_concurrency`) và `std::mutex` (`lock`, `try_lock`, `unlock`) dùng handle thật.
- `views/code/editor.pug`: Nạp `cppTemplates.js` và `cppWorkers.js` trước `cppJs.js`.
- `test/cpp-workers.js`: 6 kiểm thử đa luồng thật (4 thread song song, `Atomics.add` cộng dồn `40000`, `SharedArrayBuffer` mutex, chạy chương trình C++ trong worker riêng, `std::thread`/`std::mutex`).

## Danh sách file đã sửa/thêm
- `public/js/compiler/python/runtime.js`
- `public/js/compiler/python/compiler.js`
- `public/js/cppJs.js`
- `public/js/cppTemplates.js` (mới)
- `public/js/cppWorkers.js` (mới)
- `views/code/editor.pug`
- `test/differential/worker.js`
- `test/compiler/python-asyncio-full.js` (mới)
- `test/cpp-workers.js` (mới)
- `docs/fix-log/FIX-2026-12-20-asyncio-funcptr-templates-workers.md` (mới)

## Kết quả kiểm thử
- `node --check`: tất cả file JS đều OK.
- `DIFF_FILTER=python/async`: PASS
- `DIFF_FILTER=c/function-pointer`: PASS (+ 5/5 ca con trỏ hàm nâng cao khớp `gcc`)
- `DIFF_FILTER=cpp/template`: PASS (+ 5/5 ca template/variadic/fold/type_traits khớp `g++ -std=c++17`)
- `DIFF_FILTER=cpp/thread`: PASS
- `node test/compiler/python-asyncio-full.js`: 12 pass, 0 fail (gồm kiểm thử tích hợp iframe `SourceJs`)
- `node test/compiler/python-async.js`: PASS
- `node test/compiler/python.js`: 67 pass, 0 fail
- `node test/compiler/python-extra.js`: 13 pass, 0 fail
- `node test/cpp-workers.js`: 6 pass, 0 fail
- `node test/cpp-js.js`: 26/26 đạt
