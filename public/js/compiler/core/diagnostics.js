/* Shared diagnostics for browser-side language frontends. */
(function (root) {
  'use strict';
  function CompileError(language, message, line, column, code) {
    this.name = 'CompileError'; this.language = language; this.message = message;
    this.line = line || 1; this.column = column || 1; this.code = code || 'E_SYNTAX';
    this.stack = (new Error(message)).stack;
  }
  CompileError.prototype = Object.create(Error.prototype);
  CompileError.prototype.constructor = CompileError;
  function locate(source, offset) {
    var before = String(source).slice(0, Math.max(0, offset));
    var lines = before.split('\n');
    return { line: lines.length, column: lines[lines.length - 1].length + 1 };
  }
  function format(error, source) {
    var line = error.line || 1, column = error.column || 1;
    var text = String(source || '').split(/\r?\n/)[line - 1] || '';
    return (error.language || 'Compiler') + ' Error [' + (error.code || 'E_RUNTIME') + '] at ' + line + ':' + column + '\n' + text + '\n' + ' '.repeat(Math.max(0, column - 1)) + '^\n' + error.message;
  }
  root.MnhaDiagnostics = { CompileError: CompileError, locate: locate, format: format };
})(typeof window !== 'undefined' ? window : globalThis);
