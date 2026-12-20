import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.concurrent.locks.*;

public class Main {
    static void p(Object o) { System.out.println(o); }
    static int counter = 0;
    public static void main(String[] args) throws Exception {
        ReentrantLock lock = new ReentrantLock();
        p(lock.isLocked());
        lock.lock(); lock.lock();
        p(lock.isLocked() + " " + lock.getHoldCount() + " " + lock.isHeldByCurrentThread());
        lock.unlock();
        p(lock.getHoldCount());
        lock.unlock();
        p(lock.isLocked());
        try { lock.unlock(); } catch (IllegalMonitorStateException e) { p("IMSE " + e.getMessage()); }
        p(lock.tryLock());
        lock.unlock();
        p(lock.tryLock(5, TimeUnit.MILLISECONDS));
        lock.unlock();
        p(lock.isFair() + " " + new ReentrantLock(true).isFair());

        Thread[] ts = new Thread[4];
        for (int i = 0; i < 4; i++) {
            ts[i] = new Thread(() -> {
                for (int j = 0; j < 1000; j++) { lock.lock(); try { counter++; } finally { lock.unlock(); } }
            });
            ts[i].start();
        }
        for (Thread t : ts) t.join();
        p("counter " + counter);

        Lock l2 = new ReentrantLock();
        Condition ready = l2.newCondition();
        boolean[] flag = {false};
        l2.lock();
        Thread sig = new Thread(() -> {
            l2.lock();
            try { flag[0] = true; ready.signal(); } finally { l2.unlock(); }
        });
        sig.start();
        try {
            while (!flag[0]) ready.await();
            p("main proceeds");
        } finally { l2.unlock(); }
        sig.join();
        l2.lock();
        try {
            p(ready.await(10, TimeUnit.MILLISECONDS));
            p(ready.awaitNanos(1000) <= 0);
        } finally { l2.unlock(); }
        try { ready.signal(); } catch (IllegalMonitorStateException e) { p("signal without lock"); }

        Semaphore sem = new Semaphore(2);
        p(sem.availablePermits());
        sem.acquire();
        p(sem.tryAcquire());
        p(sem.tryAcquire());
        p(sem.availablePermits());
        sem.release(2);
        p(sem.availablePermits());
        p(sem.tryAcquire(3));
        p(sem.tryAcquire(2));
        p(sem.tryAcquire(10, TimeUnit.MILLISECONDS));
        sem.release();
        p(sem.drainPermits());
        p(sem.availablePermits());

        Semaphore s0 = new Semaphore(0);
        new Thread(() -> { p("worker releasing"); s0.release(); }).start();
        s0.acquire();
        p("main acquired");

        Semaphore gate = new Semaphore(2);
        AtomicInteger cur = new AtomicInteger(), max = new AtomicInteger();
        List<Thread> ws = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            Thread t = new Thread(() -> {
                try {
                    gate.acquire();
                    int c = cur.incrementAndGet();
                    max.accumulateAndGet(c, (x, y) -> Math.max(x, y));
                    cur.decrementAndGet();
                    gate.release();
                } catch (InterruptedException e) { }
            });
            ws.add(t); t.start();
        }
        for (Thread t : ws) t.join();
        p("max<=2 " + (max.get() <= 2) + " cur " + cur.get() + " permits " + gate.availablePermits());

        CountDownLatch latch = new CountDownLatch(3);
        p(latch.getCount());
        AtomicInteger total = new AtomicInteger();
        for (int i = 1; i <= 3; i++) {
            final int k = i;
            new Thread(() -> { total.addAndGet(k * 10); latch.countDown(); }).start();
        }
        latch.await();
        p("latch open " + latch.getCount() + " total " + total.get());
        p(latch.await(5, TimeUnit.MILLISECONDS));
        CountDownLatch never = new CountDownLatch(1);
        p(never.await(5, TimeUnit.MILLISECONDS));
        p(never.getCount());
        never.countDown(); never.countDown();
        p(never.getCount());
        try { new CountDownLatch(-1); } catch (IllegalArgumentException e) { p(e.getMessage()); }

        CountDownLatch startGun = new CountDownLatch(1), done = new CountDownLatch(3);
        AtomicInteger started = new AtomicInteger();
        for (int i = 0; i < 3; i++) {
            new Thread(() -> {
                try { startGun.await(); started.incrementAndGet(); } catch (InterruptedException e) { }
                done.countDown();
            }).start();
        }
        startGun.countDown();
        done.await();
        p("started " + started.get());
    }
}
