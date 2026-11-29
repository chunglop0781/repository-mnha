const {check,summary}=require('./harness.js');
const J=(n,s,e,i)=>check('JAVA '+n,'java',s,e,i);
J('enum+switch',`enum Color { RED, GREEN(5); int v; Color(){ v=1; } Color(int x){ v=x; } int get(){ return v; } }
public class Main { public static void main(String[] a){ for (Color c : Color.values()) { switch (c) { case RED: System.out.println("r"+c.get()); break; default: System.out.println(c.name()+c.ordinal()+c.get()); } } System.out.println(Color.valueOf("GREEN")); } }`,'r1\nGREEN15\nGREEN\n');
J('interface+abstract',`interface Shape { double area(); default String d(){ return "S" + area(); } }
abstract class B implements Shape { }
class Sq extends B { double s; Sq(double s){ this.s=s; } public double area(){ return s*s; } }
public class Main { public static void main(String[] a){ Shape s = new Sq(3); System.out.println(s.d()); } }`,'S9.0\n');
J('record',`record P(int x, String n) { }
public class Main { public static void main(String[] a){ P p = new P(1,"a"); System.out.println(p + " " + p.x() + " " + p.equals(new P(1,"a"))); } }`,'P[x=1, n=a] 1 true\n');
J('generics+list',`import java.util.*;
public class Main { static <T extends Comparable<T>> T max(List<T> l){ T m=l.get(0); for (T x : l) if (x.compareTo(m)>0) m=x; return m; }
public static void main(String[] a){ List<Integer> l = new ArrayList<>(); l.add(3); l.add(9); l.add(4); System.out.println(max(l)+" "+l.size()); } }`,'9 3\n');
J('map+stream',`import java.util.*; import java.util.stream.*;
public class Main { public static void main(String[] a){ Map<String,Integer> m = new HashMap<>(); m.put("a",1); m.put("b",2); int s=0; for (Map.Entry<String,Integer> e : m.entrySet()) s+=e.getValue(); System.out.println(s); System.out.println(IntStream.rangeClosed(1,5).sum()); List<Integer> r = Arrays.asList(1,2,3,4).stream().filter(x->x%2==0).map(x->x*x).collect(Collectors.toList()); System.out.println(r); } }`,'3\n15\n[4, 16]\n');
J('exceptions',`public class Main { static class MyEx extends Exception { MyEx(String m){ super(m); } }
static void f(int x) throws MyEx { if (x>1) throw new MyEx("big"+x); }
public static void main(String[] a){ try { f(1); f(2); } catch (MyEx e) { System.out.println(e.getMessage()); } finally { System.out.println("fin"); } try { int z=0; System.out.println(5/z); } catch (ArithmeticException e) { System.out.println(e.getMessage()); } } }`,'big2\nfin\n/ by zero\n');
J('inner+anon+lambda',`interface Op { int ap(int a,int b); }
public class Main { int base=10; class In { int g(){ return base+1; } }
public static void main(String[] a){ Main m=new Main(); In i=m.new In(); System.out.println(i.g()); Op o=new Op(){ public int ap(int x,int y){ return x+y; } }; Op p=(x,y)->x*y; System.out.println(o.ap(2,3)+" "+p.ap(2,3)); Runnable r=()->System.out.println("run"); r.run(); } }`,'11\n5 6\nrun\n');
J('long overflow+int overflow',`public class Main { public static void main(String[] a){ int x=Integer.MAX_VALUE; x++; long y=Long.MAX_VALUE; y++; System.out.println(x+" "+y); long f=1; for(int i=1;i<=20;i++) f*=i; System.out.println(f); } }`,'-2147483648 -9223372036854775808\n2432902008176640000\n');
J('string methods',`public class Main { public static void main(String[] a){ String s="Hello, World"; System.out.println(s.toUpperCase()+s.substring(7)+s.indexOf("o")+s.charAt(4)+s.length()); System.out.println(String.format("%5.2f|%-4d|%s", 3.14159, 42, "x")); StringBuilder sb=new StringBuilder("abc"); sb.reverse(); System.out.println(sb); } }`,'HELLO, WORLDWorld4o12\n 3.14|42  |x\ncba\n');
J('switch expr+ternary',`public class Main { public static void main(String[] a){ int d=3; String s = switch (d) { case 1,2 -> "low"; case 3 -> { String t="mid"; yield t+"!"; } default -> "hi"; }; System.out.println(s); System.out.println(d>2?"y":"n"); } }`,'mid!\ny\n');
J('2d array + static init',`public class Main { static int[][] g = new int[3][4]; static int cnt; static { cnt = 7; } public static void main(String[] a){ g[1][2]=5; int s=0; for (int[] r : g) for (int v : r) s+=v; System.out.println(s+" "+cnt+" "+g.length+g[0].length); } }`,'5 7 34\n');
J('scanner',`import java.util.*;
public class Main { public static void main(String[] a){ Scanner sc=new Scanner(System.in); int n=sc.nextInt(); String w=sc.next(); sc.nextLine(); String l=sc.nextLine(); System.out.println(n*2+w+l); } }`,'8abcde f\n',['4 abc','de f']);
J('static nested + interface const',`interface K { int V=3; }
public class Main implements K { static class Node { int v; Node next; Node(int v){ this.v=v; } } public static void main(String[] a){ Node h=new Node(1); h.next=new Node(2); int s=0; for (Node n=h;n!=null;n=n.next) s+=n.v; System.out.println(s+V); } }`,'6\n');
J('char and int mix',`public class Main { public static void main(String[] a){ char c='a'; c+=2; int i=c+1; System.out.println(c+" "+i+" "+(char)(i)+(int)'z'); } }`,'c 100 d122\n');
J('polymorphism super call',`class A { String f(){ return "A"; } } class B extends A { String f(){ return super.f()+"B"; } }
public class Main { public static void main(String[] a){ A x=new B(); System.out.println(x.f()); } }`,'AB\n');
J('uncaught exit',`public class Main { public static void main(String[] a){ System.out.println("a"); throw new IllegalStateException("x"); } }`,'a\n');
J('ten trung thuoc tinh Object.prototype',`import java.util.*;
class Foo { int v=4; int toString(int k){ return k+v; } }
public class Main { static int valueOf=7; public static void main(String[] a){ int hasOwnProperty=3; int isPrototypeOf=2; Foo c=new Foo(); Map<String,Integer> m=new HashMap<>(); m.put("toString",hasOwnProperty+isPrototypeOf); System.out.println(valueOf+hasOwnProperty+" "+c.toString(1)+" "+m.get("toString")); } }`,'10 5 5\n');
J('lop ten constructor / toString / valueOf',`import java.util.*;
class constructor { int v=4; int get(int k){ return k+v; } }
class toString<T> { T x; toString(T x){ this.x=x; } T get(){ return x; } }
public class Main { static int prototype=1; public static void main(String[] a){ constructor c=new constructor(); toString<String> t=new toString<>("hi"); List<constructor> l=new ArrayList<>(); l.add(c); System.out.println(c.get(1)+" "+t.get()+" "+l.size()+" "+prototype); } }`,'5 hi 1 1\n');
summary();
