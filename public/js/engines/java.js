/* MNHA Java engine adapter — runs the independent Java→JS compiler/runtime in the browser. */
(function (root) {
  'use strict';
  function available() { return !!(root.JavaCompiler && root.JavaRuntime && root.JavaJs); }
  function compile(source, context) {
    if (!available()) throw new Error('Java engine chưa được nạp đủ compiler/runtime.');
    return root.JavaJs.translate(String(source || ''), context || {});
  }
  function run(source, stdin, context) {
    if (!available()) throw new Error('Java engine chưa được nạp đủ compiler/runtime.');
    var started = Date.now(), warnings = compile(source, context).warnings || [], result = root.JavaJs.runLocal(String(source || ''), Array.isArray(stdin) ? stdin : []);
    return { engine: 'mnha-java-js', ok: !result.error, stdout: result.out || '', stderr: result.stderr || '', error: result.error || null, js: result.js || '', durationMs: Date.now() - started, warnings: warnings };
  }
  root.MNHAJavaEngine = { name: 'MNHA JavaScript VM', kind: 'transpiled-java', available: available, compile: compile, run: run,
    capabilities: { browserNative: true, jvm: false, javac: false, reflection: 'partial', threads: 'cooperative-synchronous', fileIO: 'virtual-or-unsupported', multiFile: false } };
})(typeof window !== 'undefined' ? window : globalThis);
