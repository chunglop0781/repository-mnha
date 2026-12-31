package app.model;
import app.util.C29;
public class C28 {
    public int f0(int x) { int s = x; for (int j = 0; j < 2; j++) { s += j * 28; } return s % 1000; }
    public int f1(int x) { int s = x; for (int j = 0; j < 3; j++) { s += j * 28; } return s % 1000; }
    public int f2(int x) { int s = x; for (int j = 0; j < 4; j++) { s += j * 28; } return s % 1000; }
    public int f3(int x) { int s = x; for (int j = 0; j < 5; j++) { s += j * 28; } return s % 1000; }
    public int f4(int x) { int s = x; for (int j = 0; j < 6; j++) { s += j * 28; } return s % 1000; }
    public int f5(int x) { int s = x; for (int j = 0; j < 7; j++) { s += j * 28; } return s % 1000; }
    public int f6(int x) { int s = x; for (int j = 0; j < 8; j++) { s += j * 28; } return s % 1000; }
    public int f7(int x) { int s = x; for (int j = 0; j < 9; j++) { s += j * 28; } return s % 1000; }
    public static int run(int x) {
        C28 o = new C28();
        int v = o.f0(x) + o.f7(x);
        return C29.run(v % 997);
    }
}
