# FIX 2026-12-20 — Java báo lỗi cũng lưu vào lịch sử

**Lỗi:** lỗi biên dịch Java/Python (và lỗi "tràn bộ nhớ" bị chặn trước khi chạy) chỉ hiện trên màn hình, không gọi `/code/:lang/client-result` nên không có trong lịch sử.

**Sửa:** `public/js/codeEditor.js` — thêm `saveFailedRun()` (POST client-result với `error`, `exitCode: 1`, `durationMs: 0`), gọi ở:
- `runSourceJsNow()` khi `compileIntermediate` ném lỗi (Java/Python);
- `memBlocked()` khi `MemScan` chặn không cho chạy (cpp/java/python).

Lỗi lúc chạy (runtime) vốn đã được lưu qua `done()` nên không đổi. Dùng chung cho bản chính và `data-rieng` (không đụng server/model).

File đụng tới: `public/js/codeEditor.js`.

## Thêm: giới hạn thời gian Java + Python 20s → 60s
- `public/js/sourceJs.js` (iframe Java và Python: `timeLimitMs:60000`), `public/js/compiler/java/parts/rt1.js` + `index.js` (mặc định 60000), build lại `compiler/java/runtime.js` bằng `scripts/build-java-compiler.sh`.
- Python: `compiler/python/index.js` (`PY_TIME_LIMIT_MS || 60000`) và `compiler/python/runtime.js` (mặc định 60000).
