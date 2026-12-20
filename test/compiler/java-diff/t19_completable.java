import java.util.*;
import java.util.concurrent.*;

public class Main {
    static void p(Object o) { System.out.println(o); }
    public static void main(String[] args) throws Exception {
        CompletableFuture<Integer> a = CompletableFuture.supplyAsync(() -> 20).thenApply(x -> x + 1).thenApply(x -> x * 2);
        p(a.get());
        p(a.join());
        p(a.isDone());
        CompletableFuture.completedFuture("hi").thenAccept(s -> p("accept " + s)).thenRun(() -> p("run"));
        CompletableFuture<String> c = CompletableFuture.supplyAsync(() -> "Hello")
            .thenCompose(s -> CompletableFuture.supplyAsync(() -> s + " World"));
        p(c.get());
        CompletableFuture<Integer> s1 = CompletableFuture.supplyAsync(() -> 6);
        CompletableFuture<Integer> s2 = CompletableFuture.supplyAsync(() -> 7);
        p(s1.thenCombine(s2, (x, y) -> x * y).get());
        s1.thenAcceptBoth(s2, (x, y) -> p("both " + (x + y))).join();

        CompletableFuture<Integer> bad = CompletableFuture.supplyAsync(() -> {
            if (true) throw new IllegalStateException("boom");
            return 1;
        });
        p(bad.exceptionally(ex -> { p("ex: " + ex); return -1; }).get());
        try { bad.get(); } catch (ExecutionException e) { p("EE " + e.getMessage()); p("cause " + e.getCause()); }
        try { bad.join(); } catch (CompletionException e) { p("CE " + e.getMessage()); p(e.getCause().getMessage()); }
        p(bad.isCompletedExceptionally());
        p(bad.handle((v, ex) -> ex == null ? "ok" : "handled " + ex.getClass().getSimpleName()).get());
        p(bad.thenApply(x -> x + 1).handle((v, ex) -> ex.getCause().getMessage()).get());
        CompletableFuture.supplyAsync(() -> 5).whenComplete((v, ex) -> p("wc " + v + " " + ex)).join();
        try {
            CompletableFuture.supplyAsync(() -> 1).thenApply(x -> { if (x == 1) throw new RuntimeException("stage"); return x; }).get();
        } catch (ExecutionException e) { p("stage -> " + e.getCause().getMessage()); }

        CompletableFuture<String> m = new CompletableFuture<>();
        p(m.isDone());
        p(m.getNow("none"));
        p(m.complete("done"));
        p(m.complete("again"));
        p(m.get());
        p(m.getNow("none"));
        CompletableFuture<String> m2 = new CompletableFuture<>();
        m2.completeExceptionally(new RuntimeException("manual"));
        p(m2.exceptionally(ex -> "raw " + ex.getMessage()).get());
        p(m2.thenApply(x -> x + "!").exceptionally(ex -> "dep " + ex.getClass().getSimpleName() + "/" + ex.getCause().getMessage()).get());
        try { m2.get(); } catch (ExecutionException e) { p("m2 " + e.getCause().getMessage()); }
        try { m2.join(); } catch (CompletionException e) { p("m2 join " + e.getCause().getMessage()); }

        List<CompletableFuture<Integer>> fs = new ArrayList<>();
        for (int i = 1; i <= 5; i++) { final int k = i; fs.add(CompletableFuture.supplyAsync(() -> k * k)); }
        CompletableFuture.allOf(fs.toArray(new CompletableFuture[0])).join();
        int sum = 0;
        for (CompletableFuture<Integer> f : fs) sum += f.join();
        p("sum " + sum);
        p(CompletableFuture.anyOf(CompletableFuture.completedFuture("first")).get());
        CompletableFuture<Void> all = CompletableFuture.allOf(CompletableFuture.completedFuture(1), CompletableFuture.supplyAsync(() -> { if (true) throw new RuntimeException("one failed"); return 2; }));
        try { all.join(); } catch (CompletionException e) { p("allOf " + e.getCause().getMessage()); }

        CompletableFuture<String> cc = new CompletableFuture<>();
        p(cc.cancel(true));
        p(cc.isCancelled());
        p(cc.isCompletedExceptionally());
        try { cc.get(); } catch (CancellationException e) { p("cancelled"); }
        try { new CompletableFuture<String>().get(10, TimeUnit.MILLISECONDS); } catch (TimeoutException e) { p("timeout"); }

        Executor direct = r -> r.run();
        CompletableFuture.runAsync(() -> p("direct run"), direct).join();
        p(CompletableFuture.supplyAsync(() -> "ex", direct).thenApplyAsync(String::toUpperCase).get());
        CompletableFuture<String> ff = CompletableFuture.failedFuture(new IllegalArgumentException("failed"));
        p(ff.isCompletedExceptionally());
        p(ff.exceptionally(Throwable::getMessage).get());
        p(CompletableFuture.supplyAsync(() -> 3L).thenApply(x -> x * 4).get());
        CompletableFuture<Void> v = CompletableFuture.runAsync(() -> p("void task"));
        p(v.get());
        p(new CompletableFuture<String>().completeOnTimeout("dflt", 20, TimeUnit.MILLISECONDS).get());
        try { new CompletableFuture<String>().orTimeout(20, TimeUnit.MILLISECONDS).join(); } catch (CompletionException e) { p("orTimeout " + e.getCause().getClass().getSimpleName()); }
        CompletableFuture<String> slow = new CompletableFuture<>();
        p(slow.applyToEither(CompletableFuture.completedFuture("fast"), x -> x + "!").get());
        p(CompletableFuture.completedFuture(1).toString().contains("Completed normally"));
        p(new CompletableFuture<Integer>().toString().contains("Not completed"));
    }
}
