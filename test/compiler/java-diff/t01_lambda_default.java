public class Main {
  interface Greeter { String name(); default String hi() { return "Hi " + name(); } }
  interface Op { int apply(int a, int b); default Op twice() { return (a, b) -> apply(apply(a, b), b); } }
  public static void main(String[] args) {
    Greeter g = () -> "Mai";
    System.out.println(g.hi());
    Op add = (a, b) -> a + b;
    System.out.println(add.twice().apply(1, 2));
  }
}
