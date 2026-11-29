import java.util.*;
import java.util.function.*;
import java.util.stream.*;
public class Main {
  static class Box<T extends Comparable<T>> {
    private T v; Box(T v) { this.v = v; }
    T get() { return v; }
    boolean bigger(Box<T> o) { return v.compareTo(o.v) > 0; }
    <R extends Comparable<R>> Box<R> map(Function<T, R> f) { return new Box<>(f.apply(v)); }
  }
  static <T> void swap(T[] a, int i, int j) { T t = a[i]; a[i] = a[j]; a[j] = t; }
  static <T extends Comparable<T>> T max(List<T> l) { T m = l.get(0); for (T x : l) if (x.compareTo(m) > 0) m = x; return m; }
  record Emp(String name, String dept, double sal, int age) {}
  public static void main(String[] args) {
    Box<Integer> b = new Box<>(5);
    System.out.println(b.bigger(new Box<>(3)) + " " + b.map(x -> "n" + x).get());
    String[] s = {"a", "b", "c"}; swap(s, 0, 2); System.out.println(Arrays.toString(s));
    System.out.println(max(Arrays.asList(3, 9, 2)) + " " + max(List.of("pear", "apple", "zoo")));
    List<Emp> es = List.of(new Emp("An", "IT", 1200.5, 30), new Emp("Binh", "IT", 1500, 41), new Emp("Chi", "HR", 900, 25), new Emp("Dung", "HR", 1100, 35), new Emp("Em", "OPS", 700, 22));
    System.out.println(es.stream().filter(e -> e.age() > 24).map(Emp::name).collect(Collectors.toList()));
    System.out.println(es.stream().mapToDouble(Emp::sal).sum());
    Map<String, Long> g1 = es.stream().collect(Collectors.groupingBy(Emp::dept, TreeMap::new, Collectors.counting())); System.out.println(g1);
    Map<String, Double> g2 = es.stream().collect(Collectors.groupingBy(Emp::dept, TreeMap::new, Collectors.averagingDouble(Emp::sal))); System.out.println(g2);
    System.out.println(es.stream().sorted(Comparator.comparingDouble(Emp::sal).reversed()).limit(2).map(Emp::name).collect(Collectors.joining(", ", "[", "]")));
    System.out.println(es.stream().max(Comparator.comparingInt(Emp::age)).get().name());
    System.out.println(IntStream.rangeClosed(1, 5).map(x -> x * x).boxed().collect(Collectors.toList()));
    System.out.println(Stream.of("a", "bb", "ccc").collect(Collectors.toMap(x -> x, String::length)));
    System.out.println(es.stream().anyMatch(e -> e.sal() > 1400) + " " + es.stream().allMatch(e -> e.age() > 23) + " " + es.stream().noneMatch(e -> e.dept().equals("X")));
    Optional<Emp> o = es.stream().filter(e -> e.name().startsWith("Z")).findFirst();
    System.out.println(o.isPresent() + " " + o.map(Emp::name).orElse("none"));
    BiFunction<Integer, Integer, Integer> add = (x, y) -> x + y;
    Function<Integer, Integer> dbl = x -> x * 2;
    System.out.println(add.andThen(dbl).apply(3, 4));
    Supplier<List<String>> sup = ArrayList::new; List<String> ls = sup.get(); ls.add("q"); System.out.println(ls);
    UnaryOperator<String> up = String::toUpperCase; System.out.println(up.apply("abc"));
    Predicate<String> empty = String::isEmpty; System.out.println(empty.negate().test("x"));
    System.out.println(IntStream.of(3, 1, 2).sorted().boxed().map(String::valueOf).collect(Collectors.joining("-")));
    System.out.println(Arrays.stream(new int[]{1, 2, 3, 4}).filter(x -> x % 2 == 0).sum());
    System.out.println(es.stream().map(Emp::dept).distinct().count());
    System.out.println(es.stream().collect(Collectors.partitioningBy(e -> e.sal() > 1000)).get(true).size());
    double avg = es.stream().mapToInt(Emp::age).average().orElse(0); System.out.printf("%.2f%n", avg);
    List<List<Integer>> nested = List.of(List.of(1, 2), List.of(3), List.of());
    System.out.println(nested.stream().flatMap(List::stream).map(x -> x * 10).collect(Collectors.toList()));
    System.out.println(Stream.iterate(1, x -> x * 2).limit(8).reduce(0, Integer::sum));
  }
}
