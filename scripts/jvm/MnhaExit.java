/** Được chép cạnh class của người dùng: System.exit và lệnh Dừng không phải tắt cả JVM. */
public final class MnhaExit {
  public static volatile boolean stop;
  public static volatile Integer code;
  public static volatile Thread parked;

  /** Thay cho System.exit: không trả về, không chạy finally (giống Java thật). */
  public static void exit(int c) {
    parked = Thread.currentThread(); code = c; stop = true;
    while (true) try { Thread.sleep(3_600_000); } catch (InterruptedException ignored) { }
  }

  /** Gọi ở cạnh quay lại của vòng lặp khi stop = true. */
  public static void halt() { throw new Halt(); }

  public static final class Halt extends Error { Halt() { super(null, null, false, false); } }
}
