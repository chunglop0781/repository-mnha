'use strict';
const assert = require('assert');
const path = require('path');
const root = path.resolve(__dirname, '..');
const CppWorkers = require(path.join(root, 'public/js/cppWorkers.js'));
const cppJsPath = path.join(root, 'public/js/cppJs.js');
const cpp = require(cppJsPath);

(async () => {
  // 1. Verify worker mode & hardwareConcurrency
  assert.strictEqual(CppWorkers.mode(), 'worker_threads');
  assert(CppWorkers.hardwareConcurrency() >= 1);
  assert.strictEqual(CppWorkers.hasSharedMemory, true);

  // 2. Real parallel workers via spawn()
  const handles = [1, 2, 3, 4].map((n) =>
    CppWorkers.spawn('return args[0] * args[0];', [n])
  );
  const results = await Promise.all(handles.map((h) => h.join()));
  assert.deepStrictEqual(results.map((r) => r.result), [1, 4, 9, 16]);
  handles.forEach((h) => assert.strictEqual(h.joinable(), false));

  // 3. Real SharedArrayBuffer + Atomics across 4 parallel OS threads
  const atomic = CppWorkers.createSharedAtomicInt(0);
  const adders = [1, 2, 3, 4].map(() =>
    CppWorkers.spawn(
      'const arr = new Int32Array(sab); for (let i = 0; i < 10000; i++) Atomics.add(arr, 0, 1); return Atomics.load(arr, 0);',
      [],
      { sab: atomic.sab }
    )
  );
  await Promise.all(adders.map((h) => h.join()));
  assert.strictEqual(atomic.load(), 40000);

  // 4. SharedArrayBuffer Mutex sanity
  const mtx = CppWorkers.createSharedMutex();
  assert(mtx);
  assert.strictEqual(mtx.try_lock(), true);
  assert.strictEqual(mtx.try_lock(), false);
  mtx.unlock();
  assert.strictEqual(mtx.try_lock(), true);
  mtx.unlock();

  // 5. Run full C++ program inside a real worker thread
  const wh = CppWorkers.runCppInWorker(
    '#include <iostream>\nint main(){ std::cout << "worker:" << (6*7) << "\\n"; return 0; }',
    cppJsPath
  );
  const wr = await wh.join();
  assert.strictEqual(wr.ok, true);
  assert.strictEqual(wr.out, 'worker:42\n');

  // 6. C++ std::thread joinable/join/get_id + std::mutex try_lock/lock/unlock
  let out = '', err = '';
  const h = cpp.start({
    code: `
#include <iostream>
#include <thread>
#include <mutex>
int main() {
    int x = 0;
    std::mutex m;
    std::thread t([&]{
        m.lock();
        x = 7;
        m.unlock();
    });
    bool j1 = t.joinable();
    t.join();
    bool j2 = t.joinable();
    bool tl = m.try_lock();
    m.unlock();
    std::cout << x << " " << j1 << " " << j2 << " " << tl << "\\n";
    return 0;
}
`,
    files: [],
    onOut: (s, k) => { if (k === 'err') err += s; else out += s; },
    onStatus() {},
    onCompiled() {}
  });
  h.endInput();
  const res = await h.done;
  assert(res.status === 'finished' || res.status === 'ok', err || res.error);
  assert.strictEqual(out, '7 1 0 1\n');

  CppWorkers.terminateAll();
  console.log('cpp-workers: 6 pass, 0 fail');
})().catch((e) => { console.error(e); process.exitCode = 1; });
