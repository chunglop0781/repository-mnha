# FIX 2026-12-20 — Java regex + java.time, quy trình tiết kiệm token
- Thêm `public/js/compiler/java/parts/rt7.js` (Pattern/Matcher, java.time); đăng ký tên lớp trong `parts/c2.js`, exception mới trong `parts/rt1.js`; `scripts/build-java-compiler.sh` ghép thêm rt7; build lại `compiler.js`/`runtime.js`.
- Sửa `Runtime.freeMemory()` trong `rt4.js`, `rt5.js` (≤ totalMemory) → `t05_valueof` pass lại.
- Test mới: `test/compiler/java-diff/t17_regex.java`, `t18_time.java`.
- Tài liệu: mục quy trình tiết kiệm token trong `CLAUDE.md`, `docs/HANDOVER-NEXT.md`, `SUPPLEMENTS-JAVA.md`.
- Kiểm tra: java 54, java-extra 18, difftest 14, sql 33, engines-js PASS, compiler-runners OK.
