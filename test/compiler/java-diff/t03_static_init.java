public class Main {
  static { System.out.println("Main static"); }
  static class A { static { System.out.println("A static"); } static int v = init("A.v"); static void f() { System.out.println("A.f"); } }
  static class B extends A { static { System.out.println("B static"); } static int w = init("B.w"); }
  static class C { static final int K = 5; static { System.out.println("C static"); } }
  static int init(String s) { System.out.println("init " + s); return 1; }
  public static void main(String[] args) {
    System.out.println("main start");
    System.out.println(C.K);
    A.f();
    new B();
    System.out.println("end");
  }
}
