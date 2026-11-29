/* TypeScript is vendored locally in /vendor/typescript/typescript.js. */
(function (root) {
  'use strict';
  function compile(source, fileName) {
    if (!root.ts || typeof root.ts.transpileModule !== 'function') {
      throw new Error('TypeScript compiler chưa được nạp. Kiểm tra /vendor/typescript/typescript.js');
    }
    var result = root.ts.transpileModule(String(source), {
      fileName: fileName || 'main.ts',
      reportDiagnostics: true,
      compilerOptions: {
        target: root.ts.ScriptTarget.ES2020,
        module: root.ts.ModuleKind.None,
        strict: true,
        experimentalDecorators: true,
        useDefineForClassFields: false,
        sourceMap: true,
        inlineSources: true,
        removeComments: false
      }
    });
    var errors = (result.diagnostics || []).filter(function (d) { return d.category === root.ts.DiagnosticCategory.Error; });
    if (errors.length) {
      var message = errors.map(function (d) {
        var p = d.file && d.start != null ? d.file.getLineAndCharacterOfPosition(d.start) : { line: 0, character: 0 };
        return (d.file ? d.file.fileName : fileName || 'main.ts') + ':' + (p.line + 1) + ':' + (p.character + 1) + ' ' + root.ts.flattenDiagnosticMessageText(d.messageText, '\n');
      }).join('\n');
      var e = new Error(message); e.diagnostics = errors; throw e;
    }
    return { js: result.outputText, map: result.sourceMapText || null, diagnostics: result.diagnostics || [] };
  }
  root.MnhaTypeScript = { compile: compile, version: function () { return root.ts && root.ts.version || 'unavailable'; } };
})(typeof window !== 'undefined' ? window : globalThis);
