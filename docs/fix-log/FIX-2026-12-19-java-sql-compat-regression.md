# FIX 2026-12-19 — Java/SQL compatibility regression

## Phạm vi thay đổi

- SQL numeric conversion now uses numeric-prefix parsing for arithmetic, matching SQLite coercion for expressions such as `1 + 2 || 'x'`.
- `CAST(text AS INTEGER)` now reads the leading signed integer portion (`'42abc'` → `42`) rather than returning zero.
- Added `npm run test:compilers` to run Java, Python, SQL, Java differential and full-regression gates.
- Added `test/compiler/full-regression.js`: verifies the large Java fixture on a real JDK and separately verifies that the browser transpiler does not silently claim to run unsupported full-JDK APIs.
- Updated compiler status with tested results and explicit non-support boundaries.

## Verification

`npm run test:compilers`: PASS — Java 54 + 18 + differential 12; Python 67 + 13; SQL 33; native JDK fixture compile/run; explicit browser limitation gate.

`npm test`: NOT GREEN in this environment. The full suite reported unrelated Cloudflare usage test failures because MongoDB was not connected and a media test passed an unsupported audio/video extension to an image-only upload path; execution later timed out. These failures were not changed as part of the Java/SQL task.

MySQL server/client is not installed in the environment. No native MySQL execution claim is made.
