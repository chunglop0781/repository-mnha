import java.util.*;
public class Main {
  enum Op implements java.util.function.IntBinaryOperator {
    ADD("+") { public int applyAsInt(int a, int b) { return a + b; } },
    MUL("*") { public int applyAsInt(int a, int b) { return a * b; } };
    final String sym; Op(String s) { sym = s; }
  }
  enum Level { LOW(1), MID(5), HIGH(10); private final int w; Level(int w) { this.w = w; } int w() { return w; }
    static Level of(int x) { for (Level l : values()) if (x <= l.w) return l; return HIGH; } }
  record Point(int x, int y) {
    Point { if (x < 0) throw new IllegalArgumentException("neg"); }
    double dist() { return Math.sqrt(x * x + y * y); }
    static Point origin() { return new Point(0, 0); }
  }
  record Pair<A, B>(A a, B b) {}
  class Inner { int v = base * 2; int get() { return v + base; } }
  int base = 7;
  static class Counter { private static int n; final int id; Counter() { id = ++n; } static int total() { return n; } }
  interface Shape { double area(); }
  sealed interface Expr permits Num, Add {}
  record Num(int v) implements Expr {}
  record Add(Expr l, Expr r) implements Expr {}
  static int eval(Expr e) { return switch (e) { case Num n -> n.v(); case Add a -> eval(a.l()) + eval(a.r()); }; }
  public static void main(String[] args) {
    for (Op o : Op.values()) System.out.println(o + " " + o.sym + " " + o.applyAsInt(3, 4) + " " + o.ordinal());
    System.out.println(Level.of(3) + " " + Level.valueOf("HIGH").w() + " " + Level.MID.compareTo(Level.HIGH));
    EnumMap<Level, Integer> em = new EnumMap<>(Level.class); em.put(Level.HIGH, 1); em.put(Level.LOW, 2); System.out.println(em);
    Point p = new Point(3, 4); System.out.println(p + " " + p.dist() + " " + p.equals(new Point(3, 4)) + " " + (p.hashCode() == new Point(3, 4).hashCode()) + " " + Point.origin());
    try { new Point(-1, 0); } catch (IllegalArgumentException e) { System.out.println("caught " + e.getMessage()); }
    Pair<String, Integer> pr = new Pair<>("k", 9); System.out.println(pr + " " + pr.a() + pr.b());
    Main m = new Main(); Main.Inner in = m.new Inner(); System.out.println(in.get());
    new Counter(); new Counter(); Counter c3 = new Counter(); System.out.println(c3.id + " " + Counter.total());
    Shape sq = () -> 4.0; System.out.println(sq.area());
    Shape anon = new Shape() { public double area() { return 2.5; } public String toString() { return "anon"; } }; System.out.println(anon + " " + anon.area());
    System.out.println(eval(new Add(new Num(2), new Add(new Num(3), new Num(4)))));
    Object o = new Point(1, 2);
    if (o instanceof Point(int x, int y)) System.out.println(x + y);
    String r = switch (Level.MID) { case LOW -> "l"; case MID -> "m"; default -> "h"; }; System.out.println(r);
    Map<Level, List<String>> mm = new TreeMap<>(); mm.computeIfAbsent(Level.MID, k -> new ArrayList<>()).add("x"); System.out.println(mm);
    System.out.println(Level.HIGH.name().toLowerCase() + Level.valueOf("LOW").ordinal());
    var text = """
        Hello
          Block""";
    System.out.println(text);
  }
}
