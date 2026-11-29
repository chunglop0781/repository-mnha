public class Main {
  public static void main(String[] args) {
    Object o = "str";
    try { Integer i = (Integer) o; System.out.println(i); } catch (ClassCastException e) { System.out.println("CCE"); }
    Integer n = null;
    try { int k = n; System.out.println(k); } catch (NullPointerException e) { System.out.println("NPE"); }
    Object p = 5;
    try { String s = (String) p; System.out.println(s); } catch (ClassCastException e) { System.out.println("CCE2"); }
    Object q = 3.5;
    System.out.println((Double) q);
    String t = null;
    try { System.out.println(t.length()); } catch (NullPointerException e) { System.out.println("NPE2"); }
  }
}
