import java.util.*;
public class Main {
  record P(String n, int a) {}
  public static void main(String[] args) {
    List<P> l = new ArrayList<>(List.of(new P("b", 3), new P("a", 5), new P("c", 1), new P("d", 3)));
    l.sort(Comparator.comparing(P::a).reversed());
    System.out.println(l);
    l.sort(Comparator.comparingInt(P::a).thenComparing(P::n));
    System.out.println(l);
    l.sort(Comparator.comparing(P::n).reversed());
    System.out.println(l);
    List<Integer> x = new ArrayList<>(List.of(3, 1, 2));
    x.sort(Comparator.reverseOrder());
    System.out.println(x);
    x.sort(Comparator.<Integer>naturalOrder().reversed());
    System.out.println(x);
    Collections.sort(x, Collections.reverseOrder());
    System.out.println(x);
  }
}
