# Independent JavaScript engines — 2026-12-19

- Added Java and SQL engine adapters under `public/js/engines/`.
- Exposed `window.MNHAEngines` with `runJava`, `runSql`, and `status`.
- Loaded adapters in the code editor after their compiler/runtime dependencies.
- Added `npm run test:js-engines`.
- Verified Java adapter smoke test and existing SQL compiler test (33/33).
- Kept JVM/MySQL Server/ACID limitations explicit; this JS engine does not claim native compatibility.
