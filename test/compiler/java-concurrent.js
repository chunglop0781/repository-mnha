// Ca KHÔNG so được với JDK thật (JDK sẽ treo): lệnh chặn mãi phải báo Error rõ ràng (stderr); lock/luồng lồng nhau; thời gian ảo.
require('./harness.js');
const HANG = 'Vượt quá thời gian chạy cho phép (60s)'; // JDK thật treo → dự án báo giống vòng lặp vô hạn
let pass = 0, fail = 0;
function T(name, src, out, err) { // out = stdout mong đợi; err = chuỗi phải có trong stderr (undefined = stderr phải rỗng)
  const r = JavaJs.runLocal(src, []);
  const ok = r.out === out && (err === HANG ? !r.error && r.stderr.trim() === HANG : !r.error && (err === undefined ? !r.stderr : r.stderr.includes(err)));
  ok ? pass++ : fail++;
  if (!ok) console.log('✘ JAVA-CONC ' + name + '\n   expected: ' + JSON.stringify(out) + ' / ' + JSON.stringify(err) + '\n   got:      ' + JSON.stringify(r.out) + ' / ' + JSON.stringify(r.stderr) + ' / ' + r.error);
}
const wrap=b=>`import java.util.*; import java.util.concurrent.*; import java.util.concurrent.locks.*;
public class Main { public static void main(String[] a) throws Exception { ${b} } }`;
const blocked=()=>HANG;
T('latch.await vô hạn', wrap('new CountDownLatch(1).await();'), '', blocked());
T('semaphore.acquire vô hạn', wrap('new Semaphore(0).acquire();'), '', blocked());
T('future.get vô hạn', wrap('new CompletableFuture<String>().get();'), '', blocked());
T('future.join vô hạn', wrap('new CompletableFuture<String>().join();'), '', blocked());
T('condition.await vô hạn', wrap('ReentrantLock l=new ReentrantLock(); Condition c=l.newCondition(); l.lock(); c.await();'), '', blocked());
T('treo mãi không bị catch (Exception) nuốt', wrap('try { new CountDownLatch(1).await(); } catch (Exception e) { System.out.println("caught"); }'), '', blocked());
T('có hạn chờ thì trả false/timeout', wrap('System.out.println(new Semaphore(0).tryAcquire(1, TimeUnit.SECONDS)); System.out.println(new CountDownLatch(1).await(1, TimeUnit.HOURS)); try { new CompletableFuture<String>().get(1, TimeUnit.SECONDS); } catch (TimeoutException e) { System.out.println("timeout " + e.getMessage()); }'), 'false\nfalse\ntimeout null\n');
T('Thread.currentThread() đúng sau luồng lồng nhau', wrap('Thread t=new Thread(()->{}, "w"); t.start(); CountDownLatch l=new CountDownLatch(1); Thread t2=new Thread(()->l.countDown(), "w2"); t2.start(); l.await(); System.out.println(Thread.currentThread().getName());'), 'main\n');
T('lock giữ qua await: luồng khác lấy được khoá', wrap('ReentrantLock l=new ReentrantLock(); Condition c=l.newCondition(); boolean[] f={false}; l.lock(); new Thread(()->{ l.lock(); try { System.out.println("t holds " + l.isHeldByCurrentThread()); f[0]=true; c.signalAll(); } finally { l.unlock(); } }).start(); while(!f[0]) c.await(); System.out.println("main holds " + l.isHeldByCurrentThread() + " " + l.getHoldCount()); l.unlock();'), 't holds true\nmain holds true 1\n');
T('lock đang bị giữ bởi luồng bên dưới → tryLock có hạn trả false', wrap('ReentrantLock l=new ReentrantLock(); l.lock(); boolean[] r=new boolean[1]; Thread t=new Thread(()->{ try { r[0]=l.tryLock(1, TimeUnit.SECONDS); } catch (InterruptedException e) {} }); t.start(); t.join(); System.out.println(r[0]); l.unlock();'), 'false\n');
T('timer ảo: orTimeout sau luồng khác xong', wrap('CompletableFuture<String> f=new CompletableFuture<String>().orTimeout(1, TimeUnit.HOURS); new Thread(()->f.complete("ok")).start(); System.out.println(f.get());'), 'ok\n');
T('TimeUnit', wrap('TimeUnit[] vs = TimeUnit.values(); System.out.println(TimeUnit.SECONDS.toMillis(3)+" "+TimeUnit.MINUTES.toSeconds(2)+" "+TimeUnit.HOURS.convert(7200, TimeUnit.SECONDS)+" "+TimeUnit.valueOf("DAYS")+" "+vs.length+" "+TimeUnit.MILLISECONDS.toNanos(5));'), '3000 120 2 DAYS 7 5000000\n');
console.log(`\n${pass} pass, ${fail} fail`); if (fail) process.exitCode = 1;
