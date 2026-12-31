import java.io.*;
import java.lang.reflect.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import javax.tools.ToolProvider;

/** JVM thuong tru: moi lan chay doc /mnha/go roi bien dich + chay trong cung mot JVM. */
public class MnhaServer {
  static final PrintStream OUT = utf8(FileDescriptor.out), ERR = utf8(FileDescriptor.err);
  static final In IN = new In();
  static final Path STOP = Path.of("/mnha/stop");
  static PrintStream utf8(FileDescriptor fd) { return new PrintStream(new FileOutputStream(fd), true, StandardCharsets.UTF_8); }
  static void signal(String s) { System.out.flush(); System.err.flush(); ERR.print("\u0001" + s + "\u0001"); ERR.flush(); }

  static final class In extends InputStream {
    private byte[] buf = new byte[0]; private int pos, seq; private boolean eof;
    synchronized void clear() { buf = new byte[0]; pos = 0; seq = 0; eof = false; }
    private boolean fill() throws IOException {
      while (pos >= buf.length) {
        if (eof) return false;
        Path p = Path.of("/mnha/in/" + seq);
        signal("NEED");
        while (!Files.exists(p)) { if (Files.exists(STOP)) throw new IOException("stopped"); pause(); }
        byte[] all = Files.readAllBytes(p); Files.delete(p); seq++;
        if (all[0] == 'E') eof = true; else { buf = Arrays.copyOfRange(all, 1, all.length); pos = 0; }
      }
      return true;
    }
    @Override public synchronized int read() throws IOException { return fill() ? buf[pos++] & 255 : -1; }
    @Override public synchronized int read(byte[] b, int o, int n) throws IOException {
      if (n == 0) return 0; if (!fill()) return -1;
      int k = Math.min(n, buf.length - pos); System.arraycopy(buf, pos, b, o, k); pos += k; return k;
    }
    @Override public synchronized int available() { return buf.length - pos; }
  }

  static void pause() { try { Thread.sleep(25); } catch (InterruptedException e) { Thread.interrupted(); } }

  public static void main(String[] args) throws Exception {
    Path go = Path.of("/mnha/go");
    var compiler = ToolProvider.getSystemJavaCompiler();
    Locale locale = Locale.getDefault(); TimeZone zone = TimeZone.getDefault();
    warmUp(compiler);
    signal("READY");
    while (true) {
      while (!Files.exists(go)) pause();
      List<String> req = Files.readAllLines(go); Files.delete(go);
      String dir = req.get(0), main = req.get(1), target = req.get(2);
      System.setOut(utf8(FileDescriptor.out)); System.setErr(utf8(FileDescriptor.err)); IN.clear(); System.setIn(IN);
      Locale.setDefault(locale); TimeZone.setDefault(zone); Files.deleteIfExists(STOP);
      int code;
      try {
        code = compiler.run(null, System.err, System.err, "-encoding", "UTF-8", "-proc:none", "-d", dir + "/out", "-sourcepath", dir + "/src", dir + "/src/" + target);
        if (code != 0) { signal("COMPILE_FAIL"); continue; }
        MnhaPatch.patch(Path.of(dir + "/out"));
        try (var exit = MnhaServer.class.getResourceAsStream("/MnhaExit.class"); var halt = MnhaServer.class.getResourceAsStream("/MnhaExit$Halt.class")) {
          Files.write(Path.of(dir + "/out/MnhaExit.class"), exit.readAllBytes());
          Files.write(Path.of(dir + "/out/MnhaExit$Halt.class"), halt.readAllBytes());
        }
        signal("START");
        code = run(Path.of(dir + "/out"), main);
      } catch (Throwable t) { t.printStackTrace(); code = 1; }
      signal("DONE:" + code);
    }
  }

  // bien dich thu mot lop nho de javac nap san: lan bam Chay dau tien khong phai cho
  static void warmUp(javax.tools.JavaCompiler compiler) {
    try {
      Path dir = Path.of("/mnha/warm"); Files.createDirectories(dir);
      Path src = Files.writeString(dir.resolve("Warm.java"), "import java.util.*; public class Warm { public static void main(String[] a) { var s = new Scanner(System.in); var l = new ArrayList<Integer>(); l.forEach(x -> System.out.println(x + 1)); } }");
      compiler.run(null, OutputStream.nullOutputStream(), OutputStream.nullOutputStream(), "-proc:none", "-d", dir.toString(), src.toString());
    } catch (IOException ignored) { }
  }

  static int run(Path out, String main) throws Exception {
    final int[] code = { 0 };
    boolean dirty = false;
    try (URLClassLoader loader = new URLClassLoader(new URL[] { out.toUri().toURL() }, ClassLoader.getPlatformClassLoader())) {
      Class<?> exit = Class.forName("MnhaExit", true, loader);
      Field stop = exit.getField("stop"), exited = exit.getField("code"), parked = exit.getField("parked");
      ThreadGroup group = new ThreadGroup("main") {
        @Override public void uncaughtException(Thread t, Throwable e) {
          if (e.getClass().getName().equals("MnhaExit$Halt")) return;
          if (t.getName().equals("main")) code[0] = 1;
          System.err.print("Exception in thread \"" + t.getName() + "\" "); e.printStackTrace();
        }
      };
      Thread thread = new Thread(group, () -> {
        try { invoke(Class.forName(main, true, loader)); }
        catch (Throwable e) {
          if (e instanceof InvocationTargetException x) e = x.getCause();
          StackTraceElement[] st = e.getStackTrace(); int n = 0;
          while (n < st.length && !st[n].getClassName().startsWith("jdk.internal.reflect.") && !st[n].getClassName().startsWith("java.lang.invoke.") && !st[n].getClassName().equals("MnhaServer")) n++;
          e.setStackTrace(Arrays.copyOf(st, n));
          sneaky(e);
        }
      }, "main");
      thread.setContextClassLoader(loader);
      thread.start();
      // cho đến khi mọi luồng không-daemon xong (giống java thật), hoặc có System.exit / lệnh Dừng
      long deadline = 0;
      while (true) {
        Thread[] all = new Thread[group.activeCount() + 16]; int n = group.enumerate(all, true);
        boolean stopping = Files.exists(STOP) || exited.get(null) != null, busy = false;
        for (int i = 0; i < n; i++) if (all[i].isAlive() && all[i] != parked.get(null) && (stopping || !all[i].isDaemon())) busy = true;
        if (!busy && !thread.isAlive()) break;
        if (!busy && exited.get(null) != null) break;
        if (stopping) {
          if (deadline == 0) { deadline = System.currentTimeMillis() + 1500; stop.set(null, true); group.interrupt(); }
          else if (System.currentTimeMillis() > deadline) { dirty = true; break; }   // không dừng được: phải khởi động lại JVM
        }
        Thread.sleep(10);
      }
      stop.set(null, true);   // luồng daemon còn vòng lặp cũng dừng
      if (exited.get(null) != null) code[0] = (Integer) exited.get(null);
    }
    System.out.flush(); System.err.flush();
    if (dirty) signal("DIRTY");
    return code[0];
  }

  @SuppressWarnings("unchecked")
  static <E extends Throwable> void sneaky(Throwable e) throws E { throw (E) e; }

  static void invoke(Class<?> c) throws Throwable {
    Method m;
    try { m = c.getDeclaredMethod("main", String[].class); } catch (NoSuchMethodException x) { m = c.getDeclaredMethod("main"); }
    m.setAccessible(true); Object self = null;
    if (!Modifier.isStatic(m.getModifiers())) { Constructor<?> k = c.getDeclaredConstructor(); k.setAccessible(true); self = k.newInstance(); }
    if (m.getParameterCount() == 0) m.invoke(self); else m.invoke(self, (Object) new String[0]);
  }
}
