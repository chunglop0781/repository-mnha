import java.util.*;
public class Main {
  static boolean same(Integer a, Integer b) { return a == b; }
  public static void main(String[] args) {
    String a = "hi", b = "hi", c = new String("hi"), d = c, h = "h", e = h + "i";
    final String fh = "h"; String f = fh + "i";
    System.out.println((a == b) + " " + (a == c) + " " + (c == d) + " " + (c == c) + " " + (a == c.intern()) + " " + (a == e) + " " + (a == f) + " " + (c != a) + " " + c.equals(a));
    System.out.println(new String("hi") == "hi");
    System.out.println(new String("x") == new String("x"));
    String g = "hi"; g = new String("hi"); System.out.println(g == a);
    String s = "a"; s += "b"; System.out.println(s == "ab");
    Integer i1 = 127, i2 = 127, i3 = 1000, i4 = 1000, i5 = i3;
    System.out.println((i1 == i2) + " " + (i3 == i4) + " " + (i3 == i5) + " " + (i3 == i3) + " " + i3.equals(i4) + " " + (i3 != i4));
    Long l1 = 127L, l2 = 127L, l3 = 128L, l4 = 128L; System.out.println((l1 == l2) + " " + (l3 == l4));
    Character c1 = 'a', c2 = 'a'; System.out.println(c1 == c2);
    Integer n1 = null; System.out.println((n1 == null) + " " + (i3 == 1000));
    List<Integer> li = new ArrayList<>(); li.add(1000); li.add(1000); li.add(5); li.add(5);
    System.out.println((li.get(0) == li.get(1)) + " " + (li.get(2) == li.get(3)) + " " + li.get(0).equals(li.get(1)));
    Integer big = 500; big++; Integer big2 = 501; System.out.println(big == big2);
    int[] x = new int[0]; System.out.println(x.getClass().getSimpleName() + " " + x.getClass().getName());
    String[] sa = new String[2]; System.out.println(sa.getClass().getSimpleName() + " " + sa.getClass().getName());
    int[][] g2 = new int[2][3]; System.out.println(g2.getClass().getSimpleName() + " " + g2[0].getClass().getSimpleName() + " " + g2.getClass().getName());
    double[] dl = {1.5, 2}; System.out.println(dl.getClass().getSimpleName() + " " + dl.clone().getClass().getName() + " " + Arrays.copyOf(dl, 4).getClass().getSimpleName());
    char[] ca = "abc".toCharArray(); System.out.println(ca.getClass().getSimpleName() + " " + "a b".split(" ").getClass().getSimpleName());
    Object o = new long[1]; System.out.println(o.getClass().getName() + " " + o.getClass().getSimpleName());
    Object[] oa = new Object[1]; System.out.println(oa.getClass().getSimpleName() + " " + oa.getClass().getName());
    System.out.println(int[].class.getSimpleName() + " " + (x.getClass() == int[].class) + " " + (x.getClass() == new int[5].getClass()));
    System.out.println(x.toString().startsWith("[I@") + " " + sa.toString().startsWith("[Ljava.lang.String;@"));
    List<String>[] ls = new List[2]; System.out.println(ls.getClass().getSimpleName());
  }
}
