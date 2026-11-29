import java.util.*;
public class Main {
  interface Animal { String sound(); default String speak() { return name() + " says " + sound(); } String name(); static Animal of(String n) { return new Dog(n); } }
  interface Pet extends Animal { default String speak() { return "pet " + Animal.super.speak(); } }
  static abstract class Base implements Animal { protected String n; Base(String n) { this.n = n; System.out.println("Base " + n); } public String name() { return n; } public abstract String sound(); public String toString() { return getClass().getSimpleName() + ":" + n; } }
  static class Dog extends Base implements Pet { Dog(String n) { super(n); System.out.println("Dog"); } public String sound() { return "woof"; } }
  static class Cat extends Base { Cat(String n) { super(n); } public String sound() { return "meow"; } public String speak() { return "cat " + super.speak(); } }
  static class A { String who() { return "A"; } String call() { return who(); } static String st() { return "sA"; } }
  static class B extends A { String who() { return "B"; } static String st() { return "sB"; } }
  static class Acc implements Comparable<Acc> { double bal; String id; Acc(String id, double b) { this.id = id; bal = b; } public int compareTo(Acc o) { return Double.compare(bal, o.bal); } public String toString() { return id + "=" + bal;
  } @Override public boolean equals(Object o) { if (this == o) return true; if (o == null || getClass() != o.getClass()) return false; return id.equals(((Acc) o).id); } @Override public int hashCode() { return Objects.hash(id); } }
  static class InsufficientException extends Exception { final double need; InsufficientException(String m, double need) { super(m); this.need = need; } }
  static void withdraw(Acc a, double x) throws InsufficientException { if (x > a.bal) throw new InsufficientException("need more", x - a.bal); a.bal -= x; }
  public static void main(String[] args) {
    List<Animal> l = List.of(new Dog("Rex"), new Cat("Tom"), Animal.of("Bo"));
    for (Animal a : l) System.out.println(a.speak() + " | " + a);
    A x = new B(); System.out.println(x.call() + A.st() + B.st());
    System.out.println(x instanceof B ? "isB" : "notB");
    List<Acc> accs = new ArrayList<>(List.of(new Acc("a", 50), new Acc("b", 20), new Acc("c", 70))); Collections.sort(accs); System.out.println(accs);
    System.out.println(new Acc("a", 1).equals(new Acc("a", 2)) + " " + new HashSet<>(List.of(new Acc("z", 1), new Acc("z", 2))).size());
    try { withdraw(accs.get(0), 100); } catch (InsufficientException e) { System.out.println(e.getMessage() + " " + e.need); } finally { System.out.println("fin"); }
    Object[] objs = {1, "s", 2.5, 'c', true, null, new int[]{1}, 10L};
    for (Object o : objs) { String d = o == null ? "null" : o instanceof Integer ? "Integer" : o instanceof String ? "String" : o instanceof Double ? "Double" : o instanceof Character ? "Char" : o instanceof Boolean ? "Bool" : o instanceof Long ? "Long" : "other"; System.out.print(d + " "); }
    System.out.println();
    try { Object o = List.of(1); ((List<Integer>) o).add(2); } catch (UnsupportedOperationException e) { System.out.println("UOE"); }
    try { int[] arr = new int[2]; arr[2] = 1; } catch (ArrayIndexOutOfBoundsException e) { System.out.println(e.getMessage()); }
    try { "abc".substring(5); } catch (StringIndexOutOfBoundsException e) { System.out.println("SIOOBE"); }
    try { Integer.parseInt("x1"); } catch (NumberFormatException e) { System.out.println(e.getMessage()); }
    try { throw new IllegalStateException("st", new RuntimeException("cause")); } catch (Exception e) { System.out.println(e + " / " + e.getCause().getMessage()); }
    System.out.println("s".getClass().getName() + " " + Integer.valueOf(1).getClass().getSimpleName());
  }
}
