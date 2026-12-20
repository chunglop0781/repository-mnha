// Native Java/JDK + MySQL Server execution adapters for the isolated runner container.
// This is a container boundary, not a complete hostile-code sandbox. Deploy with no host mounts,
// non-root user, resource limits, network policy, and a dedicated least-privilege MySQL account.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const MAX_SOURCE = Number(process.env.RUNTIME_MAX_SOURCE_BYTES) || 200 * 1024;
const JAVA_TIMEOUT = Number(process.env.JAVA_TIMEOUT_MS) || 10000;
const SQL_TIMEOUT = Number(process.env.MYSQL_TIMEOUT_MS) || 15000;

function run(cmd, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: options.cwd, env: options.env || process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', done = false;
    const finish = (result) => { if (done) return; done = true; clearTimeout(timer); resolve(result); };
    child.stdout.on('data', d => { if (stdout.length < 1024 * 1024) stdout += d.toString('utf8'); });
    child.stderr.on('data', d => { if (stderr.length < 1024 * 1024) stderr += d.toString('utf8'); });
    child.on('error', e => finish({ code: -1, stdout, stderr: stderr + e.message, timedOut: false }));
    child.on('close', (code, signal) => finish({ code: code == null ? -1 : code, signal, stdout, stderr, timedOut: false }));
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish({ code: -1, stdout, stderr: stderr + '\nExecution timed out.', timedOut: true }); }, options.timeout || 10000);
    if (options.input != null) child.stdin.end(options.input); else child.stdin.end();
  });
}

async function runJava(input) {
  const code = String(input && input.code || '');
  if (!code.trim()) return { ok: false, error: 'Thiếu mã Java.' };
  if (Buffer.byteLength(code, 'utf8') > MAX_SOURCE) return { ok: false, error: 'Mã Java vượt giới hạn dung lượng.' };
  const requested = String(input.fileName || 'Main.java');
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*\.java$/.test(requested)) return { ok: false, error: 'Tên file phải là tên Java đơn giản, ví dụ Main.java.' };
  const className = requested.slice(0, -5);
  const dir = path.join(os.tmpdir(), 'mnha-java-' + crypto.randomBytes(12).toString('hex'));
  const outDir = path.join(dir, 'out');
  try {
    fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, requested), code, { mode: 0o600 });
    const compile = await run(process.env.JAVAC || 'javac', ['-encoding', 'UTF-8', '-d', outDir, requested], { cwd: dir, timeout: JAVA_TIMEOUT });
    if (compile.code !== 0) return { ok: false, phase: 'compile', stdout: compile.stdout, stderr: compile.stderr, timedOut: compile.timedOut };
    const execution = await run(process.env.JAVA || 'java', ['-Dfile.encoding=UTF-8', '-cp', outDir, className], { cwd: dir, timeout: JAVA_TIMEOUT, input: Array.isArray(input.stdin) ? input.stdin.join('\n') + '\n' : String(input.stdin || '') });
    return { ok: execution.code === 0, phase: 'run', stdout: execution.stdout, stderr: execution.stderr, exitCode: execution.code, timedOut: execution.timedOut, runtime: 'JVM' };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
}

async function runMySQL(input) {
  const sql = String(input && input.sql || '');
  if (!sql.trim()) return { ok: false, error: 'Thiếu câu lệnh SQL.' };
  if (Buffer.byteLength(sql, 'utf8') > MAX_SOURCE) return { ok: false, error: 'SQL vượt giới hạn dung lượng.' };
  const host = process.env.MYSQL_HOST, user = process.env.MYSQL_USER, database = process.env.MYSQL_DATABASE;
  if (!host || !user || !database || !process.env.MYSQL_PASSWORD) return { ok: false, error: 'MySQL Server chưa được cấu hình đầy đủ (MYSQL_HOST/USER/PASSWORD/DATABASE).' };
  const args = ['--protocol=TCP', '--host=' + host, '--port=' + (process.env.MYSQL_PORT || '3306'), '--user=' + user, '--database=' + database, '--default-character-set=utf8mb4', '--batch', '--raw', '--show-warnings', '--skip-column-names'];
  const result = await run(process.env.MYSQL_CLIENT || 'mysql', args, { timeout: SQL_TIMEOUT, input: sql, env: { ...process.env, MYSQL_PWD: process.env.MYSQL_PASSWORD } });
  return { ok: result.code === 0, stdout: result.stdout, stderr: result.stderr, exitCode: result.code, timedOut: result.timedOut, engine: 'MySQL Server' };
}

module.exports = { runJava, runMySQL };
