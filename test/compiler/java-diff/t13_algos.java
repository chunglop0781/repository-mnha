import java.util.*;
public class Main {
  static int[][] mul(int[][] a, int[][] b) { int n = a.length; int[][] c = new int[n][n]; for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) for (int k = 0; k < n; k++) c[i][j] += a[i][k] * b[k][j]; return c; }
  static long fact(int n) { return n <= 1 ? 1 : n * fact(n - 1); }
  static int gcd(int a, int b) { return b == 0 ? a : gcd(b, a % b); }
  static boolean prime(int n) { if (n < 2) return false; for (int i = 2; (long) i * i <= n; i++) if (n % i == 0) return false; return true; }
  static void bubble(int[] a) { for (int i = 0; i < a.length; i++) for (int j = 0; j + 1 < a.length - i; j++) if (a[j] > a[j + 1]) { int t = a[j]; a[j] = a[j + 1]; a[j + 1] = t; } }
  static int bs(int[] a, int x) { int lo = 0, hi = a.length - 1; while (lo <= hi) { int m = (lo + hi) >>> 1; if (a[m] == x) return m; if (a[m] < x) lo = m + 1; else hi = m - 1; } return -1; }
  static void hanoi(int n, char a, char b, char c, StringBuilder sb) { if (n == 0) return; hanoi(n - 1, a, c, b, sb); sb.append(a).append("->").append(c).append(' '); hanoi(n - 1, b, a, c, sb); }
  static class Node { int v; Node next; Node(int v) { this.v = v; } }
  static Node rev(Node h) { Node p = null; while (h != null) { Node n = h.next; h.next = p; p = h; h = n; } return p; }
  public static void main(String[] args) {
    System.out.println(Arrays.deepToString(mul(new int[][]{{1, 2}, {3, 4}}, new int[][]{{5, 6}, {7, 8}})));
    System.out.println(fact(20) + " " + fact(21) + " " + gcd(84, 36) + " " + prime(1000003) + " " + prime(2147483647));
    int[] a = {5, 2, 9, 1, 7}; bubble(a); System.out.println(Arrays.toString(a) + " " + bs(a, 7) + " " + bs(a, 3));
    StringBuilder sb = new StringBuilder(); hanoi(3, 'A', 'B', 'C', sb); System.out.println(sb.toString().trim());
    Node h = new Node(1); h.next = new Node(2); h.next.next = new Node(3); h = rev(h); for (Node n = h; n != null; n = n.next) System.out.print(n.v + " "); System.out.println();
    int x = 0b1011; System.out.println((x << 3) + " " + (x >> 1) + " " + (-17 >>> 28) + " " + (x & 6) + " " + (x ^ 5) + " " + (~x) + " " + Integer.toBinaryString(x) + " " + Integer.toHexString(-1) + " " + Long.MAX_VALUE + " " + (Long.MAX_VALUE + 1));
    System.out.println((int) 3.99 + " " + (int) -3.99 + " " + Math.round(2.5) + " " + Math.round(-2.5) + " " + Math.floorMod(-7, 3) + " " + (byte) 200 + " " + (short) 70000 + " " + (char) 66 + " " + (int) 'z' + " " + 7 / 2.0 + " " + 1e10 + " " + 100.0 / 3 + " " + (float) 1 / 3 + " " + 0.1 + 0.2 + " " + (0.1 + 0.2));
    System.out.println(Integer.MAX_VALUE + 1 + " " + Math.abs(Integer.MIN_VALUE) + " " + (5 / 2) + " " + (-5 / 2) + " " + (5 % -3) + " " + 5.5 % 2);
    long sum = 0; for (int i = 0; i < 100000; i++) sum += i * i; System.out.println(sum);
    int[][] tri = new int[5][]; for (int i = 0; i < 5; i++) { tri[i] = new int[i + 1]; tri[i][0] = tri[i][i] = 1; for (int j = 1; j < i; j++) tri[i][j] = tri[i - 1][j - 1] + tri[i - 1][j]; } System.out.println(Arrays.toString(tri[4]));
    Deque<Integer> st = new ArrayDeque<>(); st.push(1); st.push(2); st.addLast(9); System.out.println(st + " " + st.pop() + " " + st.peekLast());
    PriorityQueue<int[]> pq = new PriorityQueue<>((p, q) -> p[1] - q[1]); pq.add(new int[]{1, 5}); pq.add(new int[]{2, 1}); pq.add(new int[]{3, 3}); System.out.println(pq.poll()[0] + " " + pq.poll()[0]);
    Map<Character, Integer> freq = new TreeMap<>(); for (char c : "mississippi".toCharArray()) freq.merge(c, 1, Integer::sum); System.out.println(freq);
    Iterator<Integer> it = new ArrayList<>(List.of(1, 2, 3, 4)).iterator(); int s = 0; while (it.hasNext()) { int v = it.next(); if (v % 2 == 0) s += v; } System.out.println(s);
    outer: for (int i = 0; i < 4; i++) { for (int j = 0; j < 4; j++) { if (j == 2) continue outer; if (i == 3) break outer; System.out.print(i * 10 + j + " "); } } System.out.println();
    char c = 'a'; c += 2; c++; System.out.println(c + " " + (c + 1) + " " + (char) (c + 1) + " " + Character.toUpperCase(c) + Character.getNumericValue('7') + ('a' + 'b') + "" + 'a' + 'b');
    String t = null; System.out.println("v=" + t + 1 + 2 + (1 + 2));
    double d = 10; d /= 4; int i2 = 10; i2 /= 4; i2 += 3.7; System.out.println(d + " " + i2);
  }
}
