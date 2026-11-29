import java.util.*;
public class Main {
  public static void main(String[] args) {
    String s = "  Hello, World! Xin chào  ";
    System.out.println("[" + s.trim() + "] " + s.length() + " " + s.indexOf("o") + " " + s.lastIndexOf('o') + " " + s.trim().replace('l', 'L') + " " + s.contains("World") + " " + s.isBlank() + " " + s.strip().toUpperCase());
    System.out.println(Arrays.toString("a,b,,c,,".split(",")) + Arrays.toString("a1b22c".split("\\d+")) + Arrays.toString(" x  y ".trim().split("\\s+")) + Arrays.toString("a,b,c".split(",", 2)));
    System.out.println(String.join("|", List.of("x", "y")) + " " + "ab".repeat(3) + " " + "abc".compareTo("abd") + " " + "b".compareToIgnoreCase("A") + " " + "Abc".equalsIgnoreCase("aBC") + " " + "abc".charAt(1) + " " + new StringBuilder("abc").reverse() + " " + "a-b".replaceAll("[-]", "+") + " " + "x".isEmpty());
    System.out.println(String.format("|%5d|%-5d|%05d|%x|%X|%o|%e|%10.3f|%-8s|%S|%c|%b|%,d|%+d|%%|", 42, 42, 42, 255, 255, 8, 12345.678, 3.14159, "ab", "up", 'z', true, 1234567, 5));
    System.out.println(String.format("%s %s %s %.0f %.1f %8.2e", 1.0f, 100.0, 1e-5, 2.5, 0.05, 123456.789));
    System.out.println(1.0f + " " + 1.5e-7 + " " + 123456789.0 + " " + 1e7 + " " + 1.0E-3 + " " + (double) Long.MAX_VALUE + " " + 0.00001 + " " + 100.0f / 3 + " " + Double.MAX_VALUE + " " + Double.MIN_VALUE + " " + (1 / 0.0) + " " + (0.0 / 0.0) + " " + (float) 0.1);
    StringBuilder sb = new StringBuilder("hello"); sb.insert(0, "[").append(']').setCharAt(1, 'H'); sb.deleteCharAt(sb.length() - 1).replace(0, 1, "<<"); System.out.println(sb + " " + sb.indexOf("l") + " " + sb.length());
    System.out.println("Hello".chars().filter(ch -> ch == 'l').count() + " " + "hello".substring(1, 3) + " " + "a b".toCharArray().length + " " + String.valueOf(3.0) + " " + Integer.toString(255, 16) + " " + Integer.parseInt("-12") + " " + Double.parseDouble("1e2") + " " + Boolean.parseBoolean("TRUE") + " " + Integer.valueOf(127) .equals(127) + " " + Long.parseLong("123456789012"));
    String a = "hi", b = "hi", c = new String("hi"); System.out.println((a == b) + " " + a.equals(c) + " " + (a == c.intern()) + " " + "hi".hashCode() + " " + "Hello World".hashCode() + " " + Objects.hash(1, 2, 3) + " " + Arrays.hashCode(new int[]{1, 2}) + " " + List.of(1, 2).hashCode() + " " + Double.hashCode(1.5) + " " + Boolean.hashCode(true));
    Integer i1 = 127, i2 = 127, i3 = 1000, i4 = 1000; System.out.println((i1 == i2) + " " + i3.equals(i4));
    Scanner sc = new Scanner("12 abc 3.5\nline two\n"); System.out.println(sc.nextInt() + sc.next() + sc.nextDouble() + "|" + sc.nextLine() + "|" + sc.nextLine() + "|" + sc.hasNextLine());
    System.out.println("tab\there \"q\" \\ \u0041 " + 'x' + '\n' + "end");
    System.out.println(Character.isDigit('5') + " " + Character.isLetter('é') + " " + (int) 'é' + " " + "Tiếng Việt".length() + " " + "Tiếng Việt".toUpperCase() + " " + "ß".toUpperCase());
    char[] cs = {'d', 'a', 'c'}; Arrays.sort(cs); System.out.println(new String(cs) + String.valueOf(cs) + cs.length);
    System.out.printf("%5.1f%%%n", 45.678); System.out.printf("%s%n", (Object) null); System.out.printf("%d items%n", 3L); System.out.println(String.format("%08.3f|%+.2f|% d", 3.14159, 2.0, 5));
  }
}
