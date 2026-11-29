public class Main {
  public static void main(String[] args) {
    char[] c = {'a','b','c','d','e'};
    System.out.println(String.valueOf(c, 1, 3));
    System.out.println(new String(c, 2, 2));
    System.out.println(String.valueOf(c));
    System.out.println(String.copyValueOf(c, 0, 2));
    Runtime rt = Runtime.getRuntime();
    System.out.println(rt.availableProcessors() > 0);
    System.out.println(rt.totalMemory() > 0);
    long m = rt.totalMemory() - rt.freeMemory();
    System.out.println(m >= 0);
  }
}
