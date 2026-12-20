import java.util.*;
import java.util.regex.*;
public class t17_regex {
  public static void main(String[] args) {
    Pattern p = Pattern.compile("(?<k>[a-z]+)=(\\d+)");
    Matcher m = p.matcher("a=1, bb=22, ccc=333");
    while (m.find()) System.out.println(m.group("k") + "|" + m.group(2) + "|" + m.start() + "-" + m.end() + "|" + m.start(2) + "|" + m.groupCount());
    System.out.println(Pattern.matches("[a-c]+", "abcabc") + " " + Pattern.matches("[a-c]+", "abd"));
    Matcher m2 = Pattern.compile("(\\w+)@(\\w+)\\.com").matcher("mail bob@site.com now");
    System.out.println(m2.find() + " " + m2.group() + " " + m2.group(1));
    System.out.println(Pattern.compile("(\\d+)").matcher("a1b22c333").replaceAll("<$1>"));
    System.out.println(Pattern.compile("x").matcher("axbxc").replaceFirst("-"));
    System.out.println(Pattern.compile("HELLO", Pattern.CASE_INSENSITIVE).matcher("say hello").find());
    System.out.println(Arrays.toString(Pattern.compile("\\s*,\\s*").split("a , b,c ,d")));
    Matcher m3 = Pattern.compile("\\d+").matcher("abc");
    System.out.println(m3.matches() + " " + m3.lookingAt() + " " + m3.find());
    try { m3.group(); } catch (IllegalStateException e) { System.out.println("ISE " + e.getMessage()); }
    try { Pattern.compile("(unclosed"); } catch (PatternSyntaxException e) { System.out.println("PSE"); }
    System.out.println(Pattern.quote("a.b").length() > 3);
    Matcher m4 = Pattern.compile("ab*").matcher("abbb a ab");
    int c = 0; while (m4.find()) c++;
    System.out.println(c);
  }
}
