import java.util.*;
public class Main {
  sealed interface Shape permits Circle, Rect, Tri {}
  record Circle(double r) implements Shape {}
  record Rect(double w, double h) implements Shape {}
  record Tri(double b, double h) implements Shape {}
  record Box(Shape s, String label) {}
  static String desc(Object o) {
    return switch (o) {
      case null -> "null!";
      case Integer i when i > 10 -> "big int " + i;
      case Integer i -> "int " + i;
      case String s when s.isEmpty() -> "empty";
      case String s -> "str " + s.length();
      case Circle(double r) -> "circle " + r;
      case Rect(double w, double h) when w == h -> "square " + w;
      case Rect(var w, var h) -> "rect " + w * h;
      case Box(Circle(double r), String l) -> "boxed circle " + r + l;
      case Box b -> "box " + b.label();
      case int[] arr -> "ints " + arr.length;
      default -> "other " + o;
    };
  }
  static double area(Shape s) { return switch (s) { case Circle c -> Math.PI * c.r() * c.r(); case Rect r -> r.w() * r.h(); case Tri t -> 0.5 * t.b() * t.h(); }; }
  static String day(int d) { switch (d) { case 1: case 7: return "weekend"; case 2: case 3: case 4: case 5: case 6: return "weekday"; default: return "?"; } }
  public static void main(String[] args) {
    Object[] xs = {null, 5, 50, "", "abc", new Circle(1), new Rect(2, 2), new Rect(2, 3), new Box(new Circle(2), "L"), new Box(new Tri(1, 1), "T"), new int[3], 2.5};
    for (Object o : xs) System.out.println(desc(o));
    System.out.printf("%.3f %.1f %.1f%n", area(new Circle(1)), area(new Rect(2, 3)), area(new Tri(4, 5)));
    System.out.println(day(1) + day(3) + day(9));
    int k = 3; String r = switch (k) { case 1, 2 -> "low"; case 3 -> { String t = "mid"; yield t + "!"; } default -> "hi"; }; System.out.println(r);
    String cmd = "stop"; switch (cmd) { case "go" -> System.out.println("going"); case "stop" -> System.out.println("stopping"); default -> System.out.println("??"); }
    int fall = 0; switch (2) { case 1: fall += 1; case 2: fall += 2; case 3: fall += 3; break; case 4: fall += 4; } System.out.println(fall);
  }
}
