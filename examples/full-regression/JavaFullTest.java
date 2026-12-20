import java.util.*;
import java.util.concurrent.*;
import java.util.function.*;
import java.util.stream.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.nio.file.*;
import java.io.*;
import java.math.*;
import java.util.regex.*;
import java.lang.annotation.*;

public class JavaFullTest {
    static void section(String s) { System.out.println("\n=== " + s + " ==="); }
    static void out(Object o) { System.out.println(o); }

    // OOP: encapsulation, inheritance, abstraction, polymorphism
    static abstract class Animal {
        private final String name;
        Animal(String name) { this.name = name; }
        public String getName() { return name; }
        abstract String sound();
        public String toString() { return name + ": " + sound(); }
    }
    interface Swimmable { String swim(); }
    static class Dog extends Animal implements Swimmable {
        Dog(String name) { super(name); }
        @Override String sound() { return "Woof"; }
        public String swim() { return "Swimming"; }
    }
    static class Cat extends Animal {
        Cat(String name) { super(name); }
        @Override String sound() { return "Meow"; }
    }
    record Student(int id, String name, double score) implements Comparable<Student> {
        public int compareTo(Student other) { return Integer.compare(id, other.id); }
    }
    enum Level { BEGINNER, INTERMEDIATE, ADVANCED }
    static class Box<T> {
        private T value;
        Box(T value) { this.value = value; }
        T get() { return value; }
        void set(T value) { this.value = value; }
    }
    static <T> void printArray(T[] a) { out(Arrays.toString(a)); }
    static int factorial(int n) { return n <= 1 ? 1 : n * factorial(n - 1); }
    static int sum(int... a) { return Arrays.stream(a).sum(); }
    static int divide(int a, int b) throws ArithmeticException { return a / b; }
    static class Counter {
        private int count;
        synchronized void increment() { count++; }
        synchronized int get() { return count; }
    }
    @Retention(RetentionPolicy.RUNTIME) @interface Demo { String value(); }
    @Demo("Reflection example") static class Example { public int number = 42; }

    public static void main(String[] args) throws Exception {
        section("1. Primitive types and variables");
        byte b = 10; short sh = 100; int i = 20; long l = 100000L;
        float f = 3.14f; double d = 2.718; char c = 'A'; boolean flag = true;
        String str = "Hello Java";
        out(b + " " + sh + " " + i + " " + l + " " + f + " " + d + " " + c + " " + flag + " " + str);
        final int CONSTANT = 100; var inferred = "var"; out(CONSTANT + " " + inferred);
        section("2. Operators and casting");
        int a = 10, z = 3;
        out("sum=" + (a+z) + " sub=" + (a-z) + " mul=" + (a*z) + " div=" + (a/z) + " mod=" + (a%z));
        out("comparison=" + (a>z) + " logic=" + (a>0 && z>0) + " ternary=" + (a>z?a:z));
        out("bitwise=" + (a&z) + " shift=" + (a<<1) + " cast=" + (int)3.9);
        a++; a+=2; out(a);
        section("3. Conditions and switch");
        if (a>10) out("a > 10"); else if (a==10) out("a = 10"); else out("a < 10");
        int day=2;
        String dayName = switch(day) { case 1 -> "Monday"; case 2 -> "Tuesday"; default -> "Other"; };
        out(dayName);
        section("4. Loops");
        for(int j=0;j<5;j++) out("for: " + j);
        int w=0; while(w<3) { out("while: " + w); w++; }
        do { w--; } while(w>0);
        for(char ch : str.toCharArray()) System.out.print(ch); out("");
        for(int j=0;j<5;j++) { if(j==1) continue; if(j==4) break; System.out.print(j+" "); } out("");
        section("5. Arrays and matrices");
        int[] arr={5,2,9,1,4}; int[][] matrix={{1,2},{3,4}};
        out(Arrays.toString(arr)); Arrays.sort(arr); out(Arrays.toString(arr));
        out("binarySearch 4=" + Arrays.binarySearch(arr,4));
        out(Arrays.deepToString(matrix)); out("matrix[1][0]=" + matrix[1][0]);
        section("6. String and StringBuilder");
        out(str.toUpperCase(Locale.ROOT)); out(str.substring(0,5)); out(str.replace("Java","World"));
        out("length=" + str.length() + " contains=" + str.contains("Java") + " equals=" + str.equals("Hello Java"));
        out(new StringBuilder("abc").append("def").reverse());
        section("7. Methods and recursion");
        out("factorial 5=" + factorial(5)); out("varargs sum=" + sum(1,2,3,4));
        printArray(new String[]{"A","B"});
        section("8. OOP");
        Animal dog = new Dog("Lucky"), cat = new Cat("Mimi");
        for(Animal animal : List.of(dog,cat)) out(animal);
        out(((Swimmable)dog).swim());
        section("9. Collections");
        List<String> list = new ArrayList<>(List.of("Java","SQL","Python"));
        list.add("C++"); list.remove("SQL"); out(list);
        LinkedList<Integer> linked = new LinkedList<>(List.of(2,3)); linked.addFirst(1); out(linked);
        Set<Integer> set = new HashSet<>(List.of(1,2,2,3)); out(set);
        out(new TreeSet<>(set));
        Map<String,Integer> map = new HashMap<>(); map.put("Java",17); map.put("SQL",10);
        out(map); out(map.getOrDefault("Python",0)); out(new TreeMap<>(map));
        Queue<Integer> queue = new ArrayDeque<>(); queue.offer(1); queue.offer(2); out(queue.poll());
        Deque<Integer> stack = new ArrayDeque<>(); stack.push(10); stack.push(20); out(stack.pop());
        section("10. Generics, enum, record, sorting");
        Box<Integer> box = new Box<>(123); out(box.get()); box.set(456); out(box.get());
        out(Level.ADVANCED);
        List<Student> students = new ArrayList<>(List.of(new Student(2,"An",8.5),new Student(1,"Binh",9.0),new Student(3,"Chi",7.0)));
        Collections.sort(students); out(students);
        students.sort(Comparator.comparingDouble(Student::score).reversed()); out(students);
        section("11. Lambda and functional interfaces");
        IntBinaryOperator add=(x,y)->x+y; out(add.applyAsInt(4,5));
        Predicate<Integer> even=n->n%2==0; out(even.test(8));
        Function<String,Integer> length=String::length; out(length.apply("Java"));
        list.forEach(System.out::println);
        section("12. Stream API and Optional");
        List<Integer> nums=List.of(1,2,3,4,5,6);
        out(nums.stream().filter(n->n%2==0).map(n->n*n).toList());
        out(nums.stream().reduce(0,Integer::sum));
        out(nums.stream().collect(Collectors.groupingBy(n->n%2==0?"even":"odd",Collectors.counting())));
        Optional<Integer> max=nums.stream().max(Integer::compareTo); out(max.orElse(-1));
        section("13. Exceptions");
        try { out(divide(10,0)); } catch(ArithmeticException e) { out("Caught: " + e); }
        finally { out("finally executed"); }
        section("14. Date and time");
        LocalDate date=LocalDate.now(); out(date); out(LocalTime.now());
        out(date.plusDays(7).format(DateTimeFormatter.ISO_LOCAL_DATE)); out(Period.between(date,date.plusMonths(3)));
        section("15. Regex");
        Matcher matcher=Pattern.compile("\\d+").matcher("Java 17 and 21");
        while(matcher.find()) out(matcher.group());
        section("16. File I/O");
        Path path=Path.of("java_test_output.txt");
        Files.writeString(path,"Hello Java!\nFile I/O test.\n");
        out(Files.readString(path)); out("Saved: " + path.toAbsolutePath());
        section("17. Threads and synchronization");
        Counter counter=new Counter();
        Runnable task=()->{for(int k=0;k<1000;k++) counter.increment();};
        Thread t1=new Thread(task), t2=new Thread(task); t1.start(); t2.start(); t1.join(); t2.join();
        out("Counter expected 2000: " + counter.get());
        section("18. ExecutorService and Future");
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try { Future<Integer> result=pool.submit(()->6*7); out(result.get()); }
        finally { pool.shutdown(); }
        section("19. CompletableFuture");
        out(CompletableFuture.supplyAsync(()->10).thenApply(n->n*2).thenApply(n->n+1).get());
        section("20. Reflection and annotations");
        Class<?> cls=Example.class; out(cls.getAnnotation(Demo.class).value());
        out(cls.getField("number").get(new Example()));
        section("21. BigInteger and BigDecimal");
        out(new BigInteger("12345678901234567890").multiply(BigInteger.TEN));
        out(new BigDecimal("0.1").add(new BigDecimal("0.2")));
        section("22. Serialization-free byte streams");
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(DataOutputStream data=new DataOutputStream(bytes)) { data.writeInt(123); data.writeUTF("Java"); }
        try(DataInputStream data=new DataInputStream(new ByteArrayInputStream(bytes.toByteArray()))) { out(data.readInt()); out(data.readUTF()); }
        section("23. Modern Java: pattern matching and text blocks");
        Object obj="Hello";
        if(obj instanceof String s) out(s.length());
        out("""
            Java text block
            Line 2
            """);
        section("24. Finished");
        out("All tests completed.");
    }
}
