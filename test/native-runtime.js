'use strict';
const assert = require('assert');
const { runJava, runMySQL } = require('../runner/javaSqlRunner');
const noJdk = require('child_process').spawnSync(process.env.JAVAC || 'javac', ['-version']).error;
(async () => {
  if (noJdk) return console.log('SKIP native JVM smoke test (máy không có javac / JDK)');
  const java = await runJava({ fileName: 'Main.java', code: 'public class Main { public static void main(String[] args) { System.out.println("NATIVE_JVM_OK"); } }' });
  assert.strictEqual(java.ok, true, 'JDK/JVM native smoke test must pass: ' + JSON.stringify(java));
  assert.match(java.stdout, /NATIVE_JVM_OK/);
  const missing = await runMySQL({ sql: 'SELECT 1;' });
  if (!process.env.MYSQL_HOST) assert.match(missing.error || '', /chưa được cấu hình/);
  else assert.strictEqual(missing.ok, true, 'Configured MySQL smoke test must pass: ' + JSON.stringify(missing));
  console.log('PASS native JVM smoke test');
  console.log(process.env.MYSQL_HOST ? 'PASS native MySQL smoke test' : 'SKIP native MySQL smoke test (MYSQL_HOST not configured)');
})().catch(e => { console.error(e); process.exitCode = 1; });
