# Java retest (OpenJDK 21)

Fixed assignment to fields after expression line instrumentation: lvalue now uses fieldE directly, preserving assignable JS targets. Updated source parts/g2.js and rebuilt compiler.js.

Executed in this environment:
- node test/compiler/java.js: 54/54
- node test/compiler/java-extra.js: 18/18
- node test/compiler/java-concurrent.js: 16/16
- node test/compiler/java-diff/difftest.js: 16/16 (before new t21)
- node test/compiler/java-diff/difftest.js t21: 1/1
- node test/compiler/java-stack/stackdiff.js: 3/3
- node test/compiler/full-regression.js: 3/3
- node test/engines-js.js: PASS

These are regression results, not full Java 21 compatibility. The diff runner compares stdout; stackdiff compares stderr for three cases only. Full-regression verifies native Java and explicit rejection of unsupported APIs, not full engine support. Reflection, generics/type erasure, streams, concurrency, native frames and line mapping are only covered to the extent of existing tests; no claim of complete JVM parity.
