import java.util.function.IntUnaryOperator;
public class Main {
  static class Base { int x; Base(int x) { this.x = x; } }
  static class Child extends Base { Child(int x) { super(x); } }
  static Child target = new Child(2);
  static int calls;
  static Child get() { calls++; return target; }
  public static void main(String[] args) {
    get().x += 3;
    System.out.println(target.x + " " + calls);
    int[] a = {1, 2};
    a[0]++;
    IntUnaryOperator f = x -> x + target.x;
    System.out.println(f.applyAsInt(a[0]));
  }
}
