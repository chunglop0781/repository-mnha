const assert = require('assert');
require('../../public/js/compiler/python/runtime.js');
require('../../public/js/compiler/python/compiler.js');
require('../../public/js/compiler/python/index.js');
(async () => {
  // Invoke a compiled coroutine from the host; Python asyncio is not implemented here.
  const src = `async def value():
    return 42
async def main():
    return await value()
`;
  const r = PyCompiler.compile(src);
  assert(r.async);
  const rt = PyRuntime.create({write:()=>{},read:()=>null});
  const AF = Object.getPrototypeOf(async function(){}).constructor;
  const js = r.js + '\nreturn await main();';
  assert.strictEqual(await new AF('$',js)(rt),42);
  const src2 = `class Manager:
    async def __aenter__(self):
        return 7
    async def __aexit__(self, a, b, c):
        return False
async def main():
    async with Manager() as x:
        return x
`;
  const r2 = PyCompiler.compile(src2);
  assert.strictEqual(await new AF('$',r2.js+'\nreturn await main();')(PyRuntime.create({write:()=>{},read:()=>null})),7);
  const r3 = PyCompiler.compile(`class It:
    def __aiter__(self):
        self.n=0
        return self
    async def __anext__(self):
        if self.n == 3:
            raise StopAsyncIteration
        self.n += 1
        return self.n
async def main():
    s=0
    async for x in It():
        s+=x
    return s
`);
  assert.strictEqual(await new AF('$',r3.js+'\nreturn await main();')(PyRuntime.create({write:()=>{},read:()=>null})),6);
  console.log('Python async smoke tests PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
