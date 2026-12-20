import java.time.*;
import java.time.format.*;
import java.time.temporal.ChronoUnit;
public class t18_time {
  public static void main(String[] args) {
    LocalDate d = LocalDate.of(2024, 1, 31);
    System.out.println(d + " " + d.plusMonths(1) + " " + d.plusDays(30) + " " + d.minusYears(1).isLeapYear());
    System.out.println(d.getDayOfWeek() + " " + d.getDayOfYear() + " " + d.getMonth() + " " + d.lengthOfMonth());
    LocalDate e = LocalDate.parse("2025-03-15");
    System.out.println(ChronoUnit.DAYS.between(d, e) + " " + ChronoUnit.MONTHS.between(d, e) + " " + Period.between(d, e));
    System.out.println(d.isBefore(e) + " " + d.compareTo(e) + " " + d.equals(LocalDate.of(2024, 1, 31)));
    LocalTime t = LocalTime.of(23, 30, 15);
    System.out.println(t + " " + t.plusMinutes(45) + " " + LocalTime.of(8, 5));
    LocalDateTime dt = LocalDateTime.of(2024, 12, 31, 23, 59, 30);
    System.out.println(dt + " " + dt.plusSeconds(45) + " " + dt.plusDays(1).getDayOfWeek());
    DateTimeFormatter f = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss");
    System.out.println(dt.format(f) + " " + LocalDateTime.parse("05/03/2023 07:08:09", f));
    System.out.println(DateTimeFormatter.ofPattern("EEEE, MMM d yyyy").format(d));
    Duration du = Duration.ofMinutes(135).plusSeconds(30);
    System.out.println(du + " " + du.toHours() + " " + du.toMinutesPart() + " " + du.getSeconds() + " " + Duration.between(t, t.plusHours(2)));
    System.out.println(Duration.ofMillis(1500) + " " + Duration.ZERO);
    try { LocalDate.of(2023, 2, 29); } catch (DateTimeException ex) { System.out.println(ex.getMessage()); }
    try { LocalDate.parse("2023-13-01"); } catch (DateTimeParseException ex) { System.out.println("DTPE"); }
    System.out.println(DayOfWeek.MONDAY.plus(10) + " " + Month.of(2) + " " + Month.DECEMBER.plus(2));
  }
}
