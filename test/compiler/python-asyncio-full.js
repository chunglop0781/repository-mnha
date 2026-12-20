'use strict';
const assert = require('assert');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '../..');

global.window = global;
require(path.join(root, 'public/js/compiler/core/diagnostics.js'));
require(path.join(root, 'public/js/compiler/python/runtime.js'));
require(path.join(root, 'public/js/compiler/python/compiler.js'));
require(path.join(root, 'public/js/compiler/python/index.js'));

let passed = 0;
async function test(name, src, expectedOut) {
  const r = await global.PythonJs.runLocalAsync(src, []);
  if (r.error) throw new Error(`[${name}] runtime error: ${r.error}\nOUT:\n${r.out}`);
  assert.strictEqual(r.out, expectedOut, `[${name}] expected ${JSON.stringify(expectedOut)}, got ${JSON.stringify(r.out)}`);
  passed++;
}

(async () => {
  await test('run + sleep + gather', `
import asyncio

async def worker(name, delay, val):
    await asyncio.sleep(delay)
    return f"{name}:{val}"

async def main():
    res = await asyncio.gather(
        worker("a", 0.015, 1),
        worker("b", 0.005, 2),
        worker("c", 0.010, 3),
    )
    print(",".join(res))

asyncio.run(main())
`, 'a:1,b:2,c:3\n');

  await test('gather return_exceptions', `
import asyncio

async def ok():
    return 10

async def fail():
    raise ValueError("boom")

async def main():
    res = await asyncio.gather(ok(), fail(), return_exceptions=True)
    print(res[0], isinstance(res[1], ValueError), str(res[1]))

asyncio.run(main())
`, '10 True boom\n');

  await test('create_task + names + cancel', `
import asyncio

async def slow():
    await asyncio.sleep(0.2)
    return 99

async def fast():
    await asyncio.sleep(0.005)
    return 7

async def main():
    t1 = asyncio.create_task(fast(), name="nhanh")
    t2 = asyncio.create_task(slow(), name="cham")
    print(t1.get_name(), t2.get_name())
    v = await t1
    t2.cancel()
    print(v, t1.done(), t2.cancelled())

asyncio.run(main())
`, 'nhanh cham\n7 True True\n');

  await test('Future set_result + callback', `
import asyncio

async def main():
    loop = asyncio.get_running_loop()
    fut = loop.create_future()
    seen = []
    fut.add_done_callback(lambda f: seen.append(f.result()))
    fut.set_result(123)
    res = await fut
    await asyncio.sleep(0)
    print(res, seen[0], fut.done())

asyncio.run(main())
`, '123 123 True\n');

  await test('wait_for ok and timeout', `
import asyncio

async def quick():
    await asyncio.sleep(0.005)
    return "ok"

async def too_slow():
    await asyncio.sleep(0.2)
    return "late"

async def main():
    print(await asyncio.wait_for(quick(), 0.2))
    try:
        await asyncio.wait_for(too_slow(), 0.015)
    except asyncio.TimeoutError:
        print("timeout")

asyncio.run(main())
`, 'ok\ntimeout\n');

  await test('wait FIRST_COMPLETED', `
import asyncio

async def work(ms, v):
    await asyncio.sleep(ms)
    return v

async def main():
    t1 = asyncio.create_task(work(0.005, 1))
    t2 = asyncio.create_task(work(0.08, 2))
    done, pending = await asyncio.wait([t1, t2], return_when=asyncio.FIRST_COMPLETED)
    print(len(done), len(pending), t1.done())
    await t2

asyncio.run(main())
`, '1 1 True\n');

  await test('as_completed order', `
import asyncio

async def work(d, v):
    await asyncio.sleep(d)
    return v

async def main():
    out = []
    for coro in asyncio.as_completed([work(0.03, "slow"), work(0.005, "fast")]):
        out.append(await coro)
    print(",".join(out))

asyncio.run(main())
`, 'fast,slow\n');

  await test('Lock + Event + Semaphore + BoundedSemaphore', `
import asyncio

async def main():
    lock = asyncio.Lock()
    ev = asyncio.Event()
    order = []

    async def waiter():
        await ev.wait()
        async with lock:
            order.append("waiter")

    async def setter():
        async with lock:
            order.append("setter")
        await asyncio.sleep(0.005)
        ev.set()

    await asyncio.gather(waiter(), setter())
    print(",".join(order))

    sem = asyncio.BoundedSemaphore(1)
    async with sem:
        pass
    try:
        sem.release()
    except ValueError:
        print("bounded_err")

asyncio.run(main())
`, 'setter,waiter\nbounded_err\n');

  await test('Queue + LifoQueue + PriorityQueue', `
import asyncio

async def main():
    q = asyncio.Queue(2)
    await q.put("a")
    await q.put("b")
    print(q.full(), await q.get(), await q.get(), q.empty())

    lq = asyncio.LifoQueue()
    lq.put_nowait(1)
    lq.put_nowait(2)
    print(lq.get_nowait(), lq.get_nowait())

    pq = asyncio.PriorityQueue()
    pq.put_nowait(30)
    pq.put_nowait(10)
    pq.put_nowait(20)
    print(pq.get_nowait(), pq.get_nowait(), pq.get_nowait())

asyncio.run(main())
`, 'True a b True\n2 1\n10 20 30\n');

  await test('Queue producer-consumer + join', `
import asyncio

async def main():
    q = asyncio.Queue()
    total = [0]

    async def producer():
        for i in [1, 2, 3, 4]:
            await q.put(i)

    async def consumer():
        for _ in range(4):
            x = await q.get()
            total[0] += x
            q.task_done()

    await asyncio.gather(producer(), consumer())
    await q.join()
    print(total[0])

asyncio.run(main())
`, '10\n');

  await test('from asyncio import run + to_thread + shield + current_task', `
from asyncio import run, sleep, to_thread, shield, current_task, iscoroutinefunction

def add(a, b):
    return a + b

async def inner():
    await sleep(0.005)
    return "safe"

async def main():
    print(iscoroutinefunction(inner), current_task() is not None)
    s = await to_thread(add, 20, 22)
    v = await shield(inner())
    print(s, v)

run(main())
`, 'True True\n42 safe\n');

  // --- Browser iframe integration test (simulates SourceJs.run with sandbox iframe + postMessage) ---
  await (async function testBrowserIntegration() {
    const listeners = [];
    let iframeHtml = '';
    const mockWin = {
      PyCompiler: global.PyCompiler,
      PyRuntime: global.PyRuntime,
      PythonJs: global.PythonJs,
      performance: global.performance || { now: () => Date.now() },
      addEventListener: (ev, fn) => { if (ev === 'message') listeners.push(fn); },
      removeEventListener: (ev, fn) => {
        if (ev === 'message') {
          const idx = listeners.indexOf(fn);
          if (idx >= 0) listeners.splice(idx, 1);
        }
      },
      document: {
        createElement: () => ({
          style: {},
          setAttribute: () => {},
          remove: () => {},
          set srcdoc(html) { iframeHtml = html; },
          get srcdoc() { return iframeHtml; }
        }),
        body: { appendChild: () => {} }
      }
    };
    const sourceJsCode = require('fs').readFileSync(path.join(root, 'public/js/sourceJs.js'), 'utf8');
    vm.runInNewContext(sourceJsCode, {
      window: mockWin,
      document: mockWin.document,
      performance: mockWin.performance,
      console, setTimeout, clearTimeout, Promise, Object, Array, String, Number, Boolean, Math, Date, JSON, RegExp, Error
    });

    const outChunks = [];
    const donePromise = new Promise((resolve) => {
      mockWin.SourceJs.run({
        lang: 'python',
        source: `
import asyncio
async def greet(n):
    await asyncio.sleep(0.01)
    return n * 2
async def main():
    r = await asyncio.gather(greet(3), greet(4))
    print("browser:", r[0] + r[1])
asyncio.run(main())
`,
        log: (t) => outChunks.push(t),
        done: (res) => resolve(res)
      });
    });

    // Execute generated iframe srcdoc script inside a sandbox context mimicking iframe
    const m = iframeHtml.match(/^<script>([\s\S]*)<\/script>$/);
    assert(m, 'SourceJs must generate iframe <script> payload for async Python');
    const iframeCtx = {
      parent: {
        postMessage: (msg) => {
          for (const fn of listeners.slice()) fn({ data: msg });
        }
      },
      window: { prompt: () => null },
      setTimeout, clearTimeout, Promise, console, performance: mockWin.performance,
      Object, Array, String, Number, Boolean, Math, Date, JSON, RegExp, Error, BigInt, Map, Set, Symbol, Uint8Array, TextDecoder, TextEncoder
    };
    vm.runInNewContext(m[1], iframeCtx);
    const result = await donePromise;
    assert.strictEqual(result.ok, true, 'Browser iframe async Python failed: ' + result.error);
    assert.strictEqual(outChunks.join(''), 'browser: 14\n');
    passed++;
  })();

  console.log(`python-asyncio-full: ${passed} pass, 0 fail`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
