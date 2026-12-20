  // ─── Vòng 7: java.util.regex (Pattern/Matcher) + java.time (LocalDate/LocalTime/LocalDateTime/Duration/ChronoUnit/DayOfWeek/DateTimeFormatter) ───
  // Mô phỏng bằng RegExp/Date của JS. long trả về dạng BigInt như phần còn lại của runtime.
  function jre(rx, fl) {
    var s = String(rx), f = 'g', m;
    while ((m = /^\(\?([imsx]+)\)/.exec(s))) { s = s.slice(m[0].length); if (m[1].indexOf('i') >= 0 && f.indexOf('i') < 0) f += 'i'; if (m[1].indexOf('m') >= 0 && f.indexOf('m') < 0) f += 'm'; if (m[1].indexOf('s') >= 0 && f.indexOf('s') < 0) f += 's'; }
    if (fl & 2 && f.indexOf('i') < 0) f += 'i'; if (fl & 8 && f.indexOf('m') < 0) f += 'm'; if (fl & 32 && f.indexOf('s') < 0) f += 's';
    s = s.replace(/\\p\{Alpha\}/g, '[A-Za-z]').replace(/\\p\{Punct\}/g, '[!-\\/:-@\\[-`{-~]').replace(/\\p\{Upper\}/g, '[A-Z]').replace(/\\p\{Lower\}/g, '[a-z]').replace(/\\p\{Digit\}/g, '[0-9]').replace(/\\p\{Alnum\}/g, '[A-Za-z0-9]').replace(/\\h/g, '[ \\t]').replace(/\\Z|\\z/g, '$').replace(/\\A/g, '^').replace(/([*+?}])\+/g, '$1');
    try { return new RegExp(s, f); } catch (e) { throw new $.PatternSyntaxException(String(e.message).replace(/^Invalid regular expression: /, '') + ' near index 0\n' + rx); }
  }
  function jrep(rep, m) { // thay thế kiểu Java: $1, ${name}, \x
    var out = '', r = String(rep);
    for (var i = 0; i < r.length; i++) {
      var c = r[i];
      if (c === '\\') { i++; if (i >= r.length) throw new $.IllegalArgumentException('character to be escaped is missing'); out += r[i]; }
      else if (c === '$') {
        i++; if (i >= r.length) throw new $.IllegalArgumentException('Illegal group reference: group index is missing');
        if (r[i] === '{') { var e = r.indexOf('}', i); var nm = r.slice(i + 1, e); if (!m.groups || !(nm in m.groups)) throw new $.IllegalArgumentException('No group with name {' + nm + '}'); out += m.groups[nm] == null ? '' : m.groups[nm]; i = e; }
        else if (/\d/.test(r[i])) { var n = +r[i]; if (n >= m.length) throw new $.IndexOutOfBoundsException('No group ' + n); while (i + 1 < r.length && /\d/.test(r[i + 1]) && n * 10 + +r[i + 1] < m.length) { n = n * 10 + +r[++i]; } out += m[n] == null ? '' : m[n]; }
        else throw new $.IllegalArgumentException('Illegal group reference');
      } else out += c;
    }
    return out;
  }
  class Pattern extends JObject {
    constructor(p, f) { super(); this.p = p; this.f = f || 0; this.re = jre(p, this.f); }
    pattern() { return this.p; } toString() { return this.p; } flags() { return this.f; }
    matcher(s) { return new Matcher(this, String(s)); }
    split(s, lim) { return $.Str.split(String(s), this.p, lim); }
    asPredicate() { var t = this; return new Lam(function (x) { return t.matcher(x).find(); }); }
    asMatchPredicate() { var t = this; return new Lam(function (x) { return t.matcher(x).matches(); }); }
    splitAsStream(s) { return $.Arrays.stream(this.split(s)); }
  }
  Pattern.$n = 'Pattern'; Pattern.$jn = 'java.util.regex.Pattern';
  Pattern.CASE_INSENSITIVE = 2; Pattern.MULTILINE = 8; Pattern.DOTALL = 32; Pattern.UNICODE_CASE = 64; Pattern.COMMENTS = 4; Pattern.LITERAL = 16;
  Pattern.compile = function (p, f) { if ((f || 0) & 16) p = Pattern.quote(p); return new Pattern(p, f); };
  Pattern.matches = function (p, s) { return Pattern.compile(p).matcher(s).matches(); };
  Pattern.quote = function (s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  class Matcher extends JObject {
    constructor(p, s) { super(); this.pt = p; this.s = s; this.pos = 0; this.m = null; this.app = 0; }
    need() { if (!this.m) throw new $.IllegalStateException('No match found'); return this.m; }
    find(from) {
      if (from !== undefined) { if (from < 0 || from > this.s.length) throw new $.IndexOutOfBoundsException('Illegal start index'); this.pos = from; }
      if (this.pos > this.s.length) { this.m = null; return false; }
      var re = this.pt.re; re.lastIndex = this.pos; var m = re.exec(this.s);
      if (!m) { this.m = null; this.pos = this.s.length + 1; return false; }
      this.m = m; this.pos = m.index + m[0].length + (m[0].length === 0 ? 1 : 0); return true;
    }
    full(sticky) {
      var re = new RegExp('^(?:' + this.pt.re.source + ')' + (sticky ? '' : '$'), this.pt.re.flags.replace('g', '')), m = re.exec(this.s);
      if (m) m.index = 0; this.m = m; return !!m;
    }
    matches() { return this.full(false); } lookingAt() { return this.full(true); }
    group(g) {
      var m = this.need();
      if (g === undefined) g = 0;
      if (typeof g === 'string') { if (!m.groups || !(g in m.groups)) throw new $.IllegalArgumentException('No group with name <' + g + '>'); return m.groups[g] == null ? null : m.groups[g]; }
      if (g < 0 || g >= m.length) throw new $.IndexOutOfBoundsException('No group ' + g);
      return m[g] == null ? null : m[g];
    }
    groupCount() { return new RegExp(this.pt.re.source + '|', this.pt.re.flags.replace('g', '')).exec('').length - 1; }
    start(g) { var m = this.need(); if (!g) return m.index; var t = m[g]; if (t == null) return -1; return this.s.indexOf(t, m.index); }
    end(g) { var m = this.need(); if (!g) return m.index + m[0].length; var t = m[g]; if (t == null) return -1; return this.s.indexOf(t, m.index) + t.length; }
    reset(s) { if (s !== undefined) this.s = String(s); this.pos = 0; this.m = null; this.app = 0; return this; }
    hitEnd() { return this.pos >= this.s.length; }
    pattern() { return this.pt; }
    replaceAll(r) {
      var t = this, re = this.pt.re;
      return this.s.replace(new RegExp(re.source, re.flags), function () { var a = Array.prototype.slice.call(arguments), gi = typeof a[a.length - 1] === 'object' ? a.length - 3 : a.length - 2, m = a.slice(0, gi); m.index = a[gi]; var gr = typeof a[a.length - 1] === 'object' ? a[a.length - 1] : undefined; if (gr) m.groups = gr; return typeof r === 'string' ? jrep(r, m) : r.apply(snap(t, m)); });
    }
    replaceFirst(r) { var re = this.pt.re, m = new RegExp(re.source, re.flags.replace('g', '')).exec(this.s); if (!m) return this.s; return this.s.slice(0, m.index) + (typeof r === 'string' ? jrep(r, m) : r.apply(snap(this, m))) + this.s.slice(m.index + m[0].length); }
    results() { var out = [], t = this.reset(); while (t.find()) out.push(snap(t, t.m)); return $.Stream ? new $.Stream(out, 'o') : out; }
    toMatchResult() { return snap(this, this.need()); }
    static quoteReplacement(s) { return String(s).replace(/[\\$]/g, '\\$&'); }
  }
  function snap(t, m) { var x = new Matcher(t.pt, t.s); x.m = m; return x; }
  Matcher.$n = 'Matcher'; Matcher.$jn = 'java.util.regex.Matcher'; Matcher.quoteReplacement = Matcher.quoteReplacement;
  $.Pattern = Pattern; $.Matcher = Matcher; $.MatchResult = Matcher;

  // ── java.time ──
  var DOW = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'], MON = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
  function mkEnum(name, jn, names) {
    class E extends JObject { constructor(n, i) { super(); this.n = n; this.i = i; } name() { return this.n; } toString() { return this.n; } ordinal() { return this.i; } getValue() { return this.i + 1; } compareTo(o) { return this.i - o.i; } equals(o) { return this === o; } hashCode() { return this.i + 1; }
      plus(k) { return E.of((((this.i + Number(k)) % names.length) + names.length) % names.length + 1); } minus(k) { return this.plus(-Number(k)); } }
    E.$n = name; E.$jn = jn; E.$vals = names.map(function (n, i) { var e = new E(n, i); E[n] = e; return e; });
    E.values = function () { return E.$vals.slice(); }; E.of = function (v) { if (v < 1 || v > names.length) throw new $.DateTimeException('Invalid value for ' + name + ': ' + v); return E.$vals[v - 1]; };
    E.valueOf = function (s) { if (!(s in E) || !(E[s] instanceof E)) throw new $.IllegalArgumentException('No enum constant ' + jn + '.' + s); return E[s]; };
    return E;
  }
  $.DayOfWeek = mkEnum('DayOfWeek', 'java.time.DayOfWeek', DOW); $.Month = mkEnum('Month', 'java.time.Month', MON);
  var UNITS = { NANOS: 1e-6, MICROS: 1e-3, MILLIS: 1, SECONDS: 1000, MINUTES: 60000, HOURS: 3600000, HALF_DAYS: 43200000, DAYS: 86400000, WEEKS: 604800000 };
  var CU = ['NANOS', 'MICROS', 'MILLIS', 'SECONDS', 'MINUTES', 'HOURS', 'HALF_DAYS', 'DAYS', 'WEEKS', 'MONTHS', 'YEARS', 'DECADES', 'CENTURIES'];
  var ChronoUnit = mkEnum('ChronoUnit', 'java.time.temporal.ChronoUnit', CU); $.ChronoUnit = ChronoUnit;
  ChronoUnit.prototype.between = function (a, b) { return a.until(b, this); };
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function dim(y, m) { return [31, (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }
  function isLeap(y) { return dim(y, 2) === 29; }
  function toEpochDay(y, m, d) { return Math.round(Date.UTC(y, m - 1, d) / 86400000) + (y >= 0 && y < 100 ? 0 : 0); }
  function fromEpochDay(n) { var t = new Date(n * 86400000); return new LocalDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
  class LocalDate extends JObject {
    constructor(y, m, d) { super(); this.y = y; this.m = m; this.d = d; }
    getYear() { return this.y; } getMonthValue() { return this.m; } getDayOfMonth() { return this.d; } getMonth() { return $.Month.of(this.m); }
    getDayOfWeek() { return $.DayOfWeek.of(((toEpochDay(this.y, this.m, this.d) + 3) % 7 + 7) % 7 + 1); }
    getDayOfYear() { return toEpochDay(this.y, this.m, this.d) - toEpochDay(this.y, 1, 1) + 1; }
    isLeapYear() { return isLeap(this.y); } lengthOfMonth() { return dim(this.y, this.m); } lengthOfYear() { return isLeap(this.y) ? 366 : 365; }
    toEpochDay() { return BigInt(toEpochDay(this.y, this.m, this.d)); }
    plusDays(n) { return fromEpochDay(toEpochDay(this.y, this.m, this.d) + Number(n)); } minusDays(n) { return this.plusDays(-Number(n)); }
    plusWeeks(n) { return this.plusDays(Number(n) * 7); } minusWeeks(n) { return this.plusWeeks(-Number(n)); }
    plusMonths(n) { var t = this.y * 12 + (this.m - 1) + Number(n), y = Math.floor(t / 12), m = t - y * 12 + 1; return new LocalDate(y, m, Math.min(this.d, dim(y, m))); } minusMonths(n) { return this.plusMonths(-Number(n)); }
    plusYears(n) { return this.plusMonths(Number(n) * 12); } minusYears(n) { return this.plusYears(-Number(n)); }
    plus(n, u) { if (u === undefined) return this.plusDays(n.days); switch (u.n) { case 'DAYS': return this.plusDays(n); case 'WEEKS': return this.plusWeeks(n); case 'MONTHS': return this.plusMonths(n); case 'YEARS': return this.plusYears(n); case 'DECADES': return this.plusYears(Number(n) * 10); default: throw new $.DateTimeException('Unsupported unit: ' + u.n); } }
    minus(n, u) { return u === undefined ? this.plusDays(-n.days) : this.plus(-Number(n), u); }
    withDayOfMonth(d) { if (d < 1 || d > dim(this.y, this.m)) throw new $.DateTimeException('Invalid date'); return new LocalDate(this.y, this.m, d); } withMonth(m) { return new LocalDate(this.y, m, Math.min(this.d, dim(this.y, m))); } withYear(y) { return new LocalDate(y, this.m, Math.min(this.d, dim(y, this.m))); }
    isBefore(o) { return this.compareTo(o) < 0; } isAfter(o) { return this.compareTo(o) > 0; } isEqual(o) { return this.compareTo(o) === 0; }
    compareTo(o) { return this.y !== o.y ? this.y - o.y : this.m !== o.m ? this.m - o.m : this.d - o.d; }
    equals(o) { return o instanceof LocalDate && this.compareTo(o) === 0; } hashCode() { return (this.y & 0xFFFFF800) ^ ((this.y << 11) + (this.m << 6) + this.d); }
    atStartOfDay() { return new LocalDateTime(this, new LocalTime(0, 0, 0, 0)); } atTime(h, mi, s) { return new LocalDateTime(this, h instanceof LocalTime ? h : new LocalTime(h, mi || 0, s || 0, 0)); }
    until(o, u) { if (u === undefined) return Period.between(this, o); var ed = Number(o.toEpochDay() - this.toEpochDay()); switch (u.n) { case 'DAYS': return BigInt(ed); case 'WEEKS': return BigInt(Math.trunc(ed / 7)); case 'MONTHS': return BigInt(monthsBetween(this, o)); case 'YEARS': return BigInt(Math.trunc(monthsBetween(this, o) / 12)); default: throw new $.DateTimeException('Unsupported unit: ' + u.n); } }
    format(f) { return f.format(this); } toString() { var y = this.y; return (y < 0 ? '-' : '') + String(Math.abs(y)).padStart(4, '0') + '-' + p2(this.m) + '-' + p2(this.d); }
  }
  function monthsBetween(a, b) { var t = (b.y * 12 + b.m) - (a.y * 12 + a.m); if (t > 0 && b.d < a.d) t--; else if (t < 0 && b.d > a.d) t++; return t; }
  LocalDate.$n = 'LocalDate'; LocalDate.$jn = 'java.time.LocalDate';
  LocalDate.of = function (y, m, d) { if (m && m.n) m = m.i + 1; if (m < 1 || m > 12) throw new $.DateTimeException('Invalid value for MonthOfYear (valid values 1 - 12): ' + m); if (d < 1 || d > 31) throw new $.DateTimeException('Invalid value for DayOfMonth (valid values 1 - 28/31): ' + d); if (d > dim(y, m)) throw new $.DateTimeException(d === 29 ? "Invalid date 'February 29' as '" + y + "' is not a leap year" : "Invalid date '" + MON[m - 1] + ' ' + d + "'"); return new LocalDate(y, m, d); };
  LocalDate.ofEpochDay = function (n) { return fromEpochDay(Number(n)); };
  LocalDate.ofYearDay = function (y, n) { return fromEpochDay(toEpochDay(y, 1, 1) + n - 1); };
  LocalDate.now = function () { var t = new Date(); return new LocalDate(t.getFullYear(), t.getMonth() + 1, t.getDate()); };
  LocalDate.parse = function (s, f) { if (f) return f.parse(s, 'd'); var m = /^(-?\d{4,})-(\d{2})-(\d{2})$/.exec(s); if (!m) throw new $.DateTimeParseException("Text '" + s + "' could not be parsed at index 0"); try { return LocalDate.of(+m[1], +m[2], +m[3]); } catch (e) { throw new $.DateTimeParseException("Text '" + s + "' could not be parsed: " + e.getMessage()); } };
  LocalDate.MIN = new LocalDate(-999999999, 1, 1); LocalDate.MAX = new LocalDate(999999999, 12, 31); LocalDate.EPOCH = new LocalDate(1970, 1, 1);
  class LocalTime extends JObject {
    constructor(h, m, s, n) { super(); this.h = h; this.mi = m; this.s = s; this.n = n; }
    getHour() { return this.h; } getMinute() { return this.mi; } getSecond() { return this.s; } getNano() { return this.n; }
    toSecondOfDay() { return this.h * 3600 + this.mi * 60 + this.s; } toNanoOfDay() { return BigInt(this.toSecondOfDay()) * 1000000000n + BigInt(this.n); }
    plusSeconds(k) { var t = ((this.toSecondOfDay() + Number(k)) % 86400 + 86400) % 86400; return new LocalTime(Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60, this.n); }
    plusMinutes(k) { return this.plusSeconds(Number(k) * 60); } plusHours(k) { return this.plusSeconds(Number(k) * 3600); } minusSeconds(k) { return this.plusSeconds(-Number(k)); } minusMinutes(k) { return this.plusMinutes(-Number(k)); } minusHours(k) { return this.plusHours(-Number(k)); }
    withHour(h) { return LocalTime.of(h, this.mi, this.s, this.n); } withMinute(m) { return LocalTime.of(this.h, m, this.s, this.n); } withSecond(s) { return LocalTime.of(this.h, this.mi, s, this.n); }
    compareTo(o) { return this.h !== o.h ? this.h - o.h : this.mi !== o.mi ? this.mi - o.mi : this.s !== o.s ? this.s - o.s : this.n - o.n; }
    isBefore(o) { return this.compareTo(o) < 0; } isAfter(o) { return this.compareTo(o) > 0; } equals(o) { return o instanceof LocalTime && this.compareTo(o) === 0; } hashCode() { return Number(this.toNanoOfDay() % 2147483647n); }
    until(o, u) { var d = Number(o.toNanoOfDay() - this.toNanoOfDay()) / 1e6; return BigInt(Math.trunc(d / UNITS[u.n])); }
    format(f) { return f.format(this); }
    toString() { var s = p2(this.h) + ':' + p2(this.mi); if (this.s || this.n) { s += ':' + p2(this.s); if (this.n) { var f = String(this.n).padStart(9, '0'); f = f.slice(0, 3) === f.slice(3, 6) + '' && false ? f : (/^\d{3}000000$/.test(f) ? f.slice(0, 3) : /^\d{6}000$/.test(f) ? f.slice(0, 6) : f); s += '.' + f; } } return s; }
  }
  LocalTime.$n = 'LocalTime'; LocalTime.$jn = 'java.time.LocalTime';
  LocalTime.of = function (h, m, s, n) { if (h < 0 || h > 23) throw new $.DateTimeException('Invalid value for HourOfDay (valid values 0 - 23): ' + h); if (m < 0 || m > 59) throw new $.DateTimeException('Invalid value for MinuteOfHour (valid values 0 - 59): ' + m); s = s || 0; if (s < 0 || s > 59) throw new $.DateTimeException('Invalid value for SecondOfMinute (valid values 0 - 59): ' + s); return new LocalTime(h, m, s, n || 0); };
  LocalTime.ofSecondOfDay = function (k) { k = Number(k); return new LocalTime(Math.floor(k / 3600), Math.floor(k / 60) % 60, k % 60, 0); };
  LocalTime.now = function () { var t = new Date(); return new LocalTime(t.getHours(), t.getMinutes(), t.getSeconds(), t.getMilliseconds() * 1000000); };
  LocalTime.parse = function (s, f) { if (f) return f.parse(s, 't'); var m = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/.exec(s); if (!m) throw new $.DateTimeParseException("Text '" + s + "' could not be parsed at index 0"); return LocalTime.of(+m[1], +m[2], +(m[3] || 0), m[4] ? +m[4].padEnd(9, '0') : 0); };
  LocalTime.MIDNIGHT = LocalTime.MIN = new LocalTime(0, 0, 0, 0); LocalTime.NOON = new LocalTime(12, 0, 0, 0); LocalTime.MAX = new LocalTime(23, 59, 59, 999999999);
  class LocalDateTime extends JObject {
    constructor(d, t) { super(); this.dt = d; this.t = t; }
    toLocalDate() { return this.dt; } toLocalTime() { return this.t; }
    getYear() { return this.dt.y; } getMonthValue() { return this.dt.m; } getMonth() { return this.dt.getMonth(); } getDayOfMonth() { return this.dt.d; } getDayOfWeek() { return this.dt.getDayOfWeek(); } getDayOfYear() { return this.dt.getDayOfYear(); }
    getHour() { return this.t.h; } getMinute() { return this.t.mi; } getSecond() { return this.t.s; } getNano() { return this.t.n; }
    plusSecs(k) { var tot = this.t.toSecondOfDay() + k, dd = Math.floor(tot / 86400), r = tot - dd * 86400; return new LocalDateTime(this.dt.plusDays(dd), new LocalTime(Math.floor(r / 3600), Math.floor(r / 60) % 60, r % 60, this.t.n)); }
    plusSeconds(k) { return this.plusSecs(Number(k)); } plusMinutes(k) { return this.plusSecs(Number(k) * 60); } plusHours(k) { return this.plusSecs(Number(k) * 3600); } minusSeconds(k) { return this.plusSeconds(-Number(k)); } minusMinutes(k) { return this.plusMinutes(-Number(k)); } minusHours(k) { return this.plusHours(-Number(k)); }
    plusDays(k) { return new LocalDateTime(this.dt.plusDays(k), this.t); } minusDays(k) { return this.plusDays(-Number(k)); } plusWeeks(k) { return new LocalDateTime(this.dt.plusWeeks(k), this.t); } plusMonths(k) { return new LocalDateTime(this.dt.plusMonths(k), this.t); } minusMonths(k) { return this.plusMonths(-Number(k)); } plusYears(k) { return new LocalDateTime(this.dt.plusYears(k), this.t); } minusYears(k) { return this.plusYears(-Number(k)); }
    plus(n, u) { if (u === undefined) return this.plusSecs(Math.trunc(Number(n.ms) / 1000)); switch (u.n) { case 'SECONDS': return this.plusSeconds(n); case 'MINUTES': return this.plusMinutes(n); case 'HOURS': return this.plusHours(n); default: return new LocalDateTime(this.dt.plus(n, u), this.t); } }
    minus(n, u) { return u === undefined ? this.plusSecs(-Math.trunc(Number(n.ms) / 1000)) : this.plus(-Number(n), u); }
    withHour(h) { return new LocalDateTime(this.dt, this.t.withHour(h)); } withMinute(m) { return new LocalDateTime(this.dt, this.t.withMinute(m)); } withSecond(s) { return new LocalDateTime(this.dt, this.t.withSecond(s)); }
    compareTo(o) { var c = this.dt.compareTo(o.dt); return c !== 0 ? c : this.t.compareTo(o.t); } isBefore(o) { return this.compareTo(o) < 0; } isAfter(o) { return this.compareTo(o) > 0; } isEqual(o) { return this.compareTo(o) === 0; }
    equals(o) { return o instanceof LocalDateTime && this.compareTo(o) === 0; } hashCode() { return this.dt.hashCode() ^ this.t.hashCode(); }
    ms() { return Number(this.dt.toEpochDay()) * 86400000 + Math.floor(Number(this.t.toNanoOfDay()) / 1e6); }
    until(o, u) { if (u.n === 'MONTHS' || u.n === 'YEARS' || u.n === 'DECADES') { var a = this.dt, b = o.dt; if (b.compareTo(a) > 0 && o.t.compareTo(this.t) < 0) b = b.minusDays(1); else if (b.compareTo(a) < 0 && o.t.compareTo(this.t) > 0) b = b.plusDays(1); return a.until(b, u); } return BigInt(Math.trunc((o.ms() - this.ms()) / UNITS[u.n])); }
    format(f) { return f.format(this); } toString() { return this.dt.toString() + 'T' + this.t.toString(); }
  }
  LocalDateTime.$n = 'LocalDateTime'; LocalDateTime.$jn = 'java.time.LocalDateTime';
  LocalDateTime.of = function (a, b, c, d, e, f) { if (a instanceof LocalDate) return new LocalDateTime(a, b); return new LocalDateTime(LocalDate.of(a, b, c), LocalTime.of(d || 0, e || 0, f || 0, 0)); };
  LocalDateTime.now = function () { return new LocalDateTime(LocalDate.now(), LocalTime.now()); };
  LocalDateTime.parse = function (s, f) { if (f) return f.parse(s, 'dt'); var i = s.indexOf('T'); if (i < 0) throw new $.DateTimeParseException("Text '" + s + "' could not be parsed at index " + Math.min(10, s.length)); return new LocalDateTime(LocalDate.parse(s.slice(0, i)), LocalTime.parse(s.slice(i + 1))); };
  class Duration extends JObject {
    constructor(ms) { super(); this.ms = ms; }
    toMillis() { return BigInt(Math.trunc(this.ms)); } toSeconds() { return BigInt(Math.floor(this.ms / 1000)); } getSeconds() { return this.toSeconds(); } toMinutes() { return BigInt(Math.trunc(this.ms / 60000)); } toHours() { return BigInt(Math.trunc(this.ms / 3600000)); } toDays() { return BigInt(Math.trunc(this.ms / 86400000)); }
    toNanos() { return BigInt(Math.round(this.ms * 1e6)); } getNano() { return Math.round((this.ms - Math.floor(this.ms / 1000) * 1000) * 1e6); }
    toMinutesPart() { return Math.trunc(this.ms / 60000) % 60; } toHoursPart() { return Math.trunc(this.ms / 3600000) % 24; } toSecondsPart() { return Math.trunc(this.ms / 1000) % 60; } toMillisPart() { return Math.trunc(this.ms) % 1000; } toDaysPart() { return BigInt(Math.trunc(this.ms / 86400000)); }
    plus(o) { return new Duration(this.ms + o.ms); } minus(o) { return new Duration(this.ms - o.ms); }
    plusSeconds(k) { return new Duration(this.ms + Number(k) * 1000); } plusMinutes(k) { return new Duration(this.ms + Number(k) * 60000); } plusHours(k) { return new Duration(this.ms + Number(k) * 3600000); } plusMillis(k) { return new Duration(this.ms + Number(k)); } plusDays(k) { return new Duration(this.ms + Number(k) * 86400000); }
    minusSeconds(k) { return this.plusSeconds(-Number(k)); } minusMinutes(k) { return this.plusMinutes(-Number(k)); } minusHours(k) { return this.plusHours(-Number(k)); }
    multipliedBy(k) { return new Duration(this.ms * Number(k)); } dividedBy(k) { return new Duration(Math.trunc(this.ms / Number(k))); } negated() { return new Duration(-this.ms); } abs() { return new Duration(Math.abs(this.ms)); }
    isZero() { return this.ms === 0; } isNegative() { return this.ms < 0; } isPositive() { return this.ms > 0; }
    compareTo(o) { return this.ms < o.ms ? -1 : this.ms > o.ms ? 1 : 0; } equals(o) { return o instanceof Duration && o.ms === this.ms; } hashCode() { return Math.trunc(this.ms) | 0; }
    toString() { if (this.ms === 0) return 'PT0S'; var neg = this.ms < 0, tot = Math.abs(this.ms), h = Math.floor(tot / 3600000), m = Math.floor(tot / 60000) % 60, sec = (tot % 60000) / 1000, s = 'PT'; var sg = neg ? '-' : ''; if (h) s += sg + h + 'H'; if (m) s += sg + m + 'M'; if (sec) s += sg + String(sec).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') + 'S'; return s; }
  }
  Duration.$n = 'Duration'; Duration.$jn = 'java.time.Duration'; Duration.ZERO = new Duration(0);
  Duration.ofMillis = function (k) { return new Duration(Number(k)); }; Duration.ofSeconds = function (k, n) { return new Duration(Number(k) * 1000 + Number(n || 0) / 1e6); }; Duration.ofMinutes = function (k) { return new Duration(Number(k) * 60000); }; Duration.ofHours = function (k) { return new Duration(Number(k) * 3600000); }; Duration.ofDays = function (k) { return new Duration(Number(k) * 86400000); }; Duration.ofNanos = function (k) { return new Duration(Number(k) / 1e6); };
  Duration.of = function (k, u) { return new Duration(Number(k) * UNITS[u.n]); };
  Duration.between = function (a, b) { if (a instanceof LocalTime) return new Duration(Number(b.toNanoOfDay() - a.toNanoOfDay()) / 1e6); return new Duration(b.ms() - a.ms()); };
  Duration.parse = function (s) { var m = /^(-)?PT(?:(-?\d+)H)?(?:(-?\d+)M)?(?:(-?\d+(?:\.\d+)?)S)?$/i.exec(s); if (!m) throw new $.DateTimeParseException("Text cannot be parsed to a Duration"); return new Duration((+(m[2] || 0) * 3600 + +(m[3] || 0) * 60 + +(m[4] || 0)) * 1000 * (m[1] ? -1 : 1)); };
  class Period extends JObject {
    constructor(y, m, d) { super(); this.years = y; this.months = m; this.days = d; }
    getYears() { return this.years; } getMonths() { return this.months; } getDays() { return this.days; } toTotalMonths() { return BigInt(this.years * 12 + this.months); }
    isZero() { return !this.years && !this.months && !this.days; } isNegative() { return this.years < 0 || this.months < 0 || this.days < 0; }
    equals(o) { return o instanceof Period && o.years === this.years && o.months === this.months && o.days === this.days; } hashCode() { return this.years + (this.months << 8) + (this.days << 16); }
    toString() { return this.isZero() ? 'P0D' : 'P' + (this.years ? this.years + 'Y' : '') + (this.months ? this.months + 'M' : '') + (this.days ? this.days + 'D' : ''); }
  }
  Period.$n = 'Period'; Period.$jn = 'java.time.Period'; Period.ZERO = new Period(0, 0, 0);
  Period.of = function (y, m, d) { return new Period(y, m, d); }; Period.ofDays = function (d) { return new Period(0, 0, d); }; Period.ofMonths = function (m) { return new Period(0, m, 0); }; Period.ofYears = function (y) { return new Period(y, 0, 0); }; Period.ofWeeks = function (w) { return new Period(0, 0, w * 7); };
  Period.between = function (a, b) { var tm = (b.y * 12 + b.m - 1) - (a.y * 12 + a.m - 1), dd = b.d - a.d; if (tm > 0 && dd < 0) { tm--; dd = Number(b.toEpochDay() - a.plusMonths(tm).toEpochDay()); } else if (tm < 0 && dd > 0) { tm++; dd -= b.lengthOfMonth(); } return new Period(Math.trunc(tm / 12), tm % 12, dd); };
  // DateTimeFormatter: ký hiệu yyyy yy MM M MMM MMMM dd d HH H hh h mm ss SSS a EEE EEEE, 'literal'
  class DateTimeFormatter extends JObject {
    constructor(p) { super(); this.p = p; }
    tokens() { var t = [], p = this.p, i = 0; while (i < p.length) { var c = p[i]; if (c === "'") { var e = p.indexOf("'", i + 1); if (e === i + 1) { t.push(["'", 1]); i += 2; continue; } if (e < 0) throw new $.IllegalArgumentException('Pattern ends with an incomplete string literal: ' + p); t.push([p.slice(i + 1, e), 0]); i = e + 1; } else if (/[A-Za-z]/.test(c)) { var j = i; while (j < p.length && p[j] === c) j++; t.push([c, j - i]); i = j; } else { t.push([c, 0]); i++; } } return t; }
    format(v) {
      var d = v instanceof LocalDateTime ? v.dt : v instanceof LocalDate ? v : null, t = v instanceof LocalDateTime ? v.t : v instanceof LocalTime ? v : null, out = '';
      this.tokens().forEach(function (k) { var c = k[0], n = k[1]; if (n === 0 || (c === "'" && n === 1)) { out += c; return; }
        var need = 'yuMLdEe'.indexOf(c) >= 0 ? d : t; if (!need) throw new $.DateTimeException('Unsupported field: ' + ({ y: 'YearOfEra', M: 'MonthOfYear', d: 'DayOfMonth', E: 'DayOfWeek', H: 'HourOfDay', h: 'ClockHourOfAmPm', m: 'MinuteOfHour', s: 'SecondOfMinute', S: 'NanoOfSecond', a: 'AmPmOfDay' }[c] || c));
        switch (c) { case 'y': case 'u': out += n === 2 ? p2(d.y % 100) : String(d.y).padStart(n, '0'); break; case 'M': case 'L': out += n >= 4 ? cap(MON[d.m - 1]) : n === 3 ? cap(MON[d.m - 1]).slice(0, 3) : String(d.m).padStart(n, '0'); break;
          case 'd': out += String(d.d).padStart(n, '0'); break; case 'E': out += n >= 4 ? cap(d.getDayOfWeek().n) : cap(d.getDayOfWeek().n).slice(0, 3); break;
          case 'H': out += String(t.h).padStart(n, '0'); break; case 'h': out += String(t.h % 12 === 0 ? 12 : t.h % 12).padStart(n, '0'); break; case 'm': out += String(t.mi).padStart(n, '0'); break; case 's': out += String(t.s).padStart(n, '0'); break;
          case 'S': out += String(t.n).padStart(9, '0').slice(0, n); break; case 'a': out += t.h < 12 ? 'AM' : 'PM'; break; default: throw new $.IllegalArgumentException('Unknown pattern letter: ' + c); } });
      return out;
    }
    parse(s, kind) {
      var re = '', names = [], toks = this.tokens();
      toks.forEach(function (k) { var c = k[0], n = k[1]; if (n === 0 || (c === "'" && n === 1)) { re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return; } if (c === 'M' && n >= 3) { re += '([A-Za-z]+)'; } else if (c === 'a') re += '(AM|PM)'; else re += '(\\d{' + (n === 1 ? '1,9' : n) + '})'; names.push(k); });
      var m = new RegExp('^' + re + '$').exec(s); if (!m) throw new $.DateTimeParseException("Text '" + s + "' could not be parsed at index 0");
      var y = 1970, mo = 1, d = 1, h = 0, mi = 0, se = 0, pm = null, ns = 0;
      names.forEach(function (k, i) { var v = m[i + 1], c = k[0], n = k[1]; switch (c) { case 'y': case 'u': y = n === 2 ? 2000 + +v : +v; break; case 'M': mo = n >= 3 ? MON.findIndex(function (x) { return cap(x).slice(0, n >= 4 ? 99 : 3) === v; }) + 1 : +v; break; case 'd': d = +v; break; case 'H': h = +v; break; case 'h': h = +v % 12; break; case 'm': mi = +v; break; case 's': se = +v; break; case 'S': ns = +v.padEnd(9, '0'); break; case 'a': pm = v === 'PM'; } });
      if (pm !== null && toks.some(function (k) { return k[0] === 'h'; })) h += pm ? 12 : 0;
      try { var D = kind === 't' ? null : LocalDate.of(y, mo, d), T = kind === 'd' ? null : LocalTime.of(h, mi, se, ns); return kind === 'd' ? D : kind === 't' ? T : new LocalDateTime(D, T); } catch (e) { throw new $.DateTimeParseException("Text '" + s + "' could not be parsed: " + e.getMessage()); }
    }
    toString() { return this.p; }
  }
  function cap(s) { return s[0] + s.slice(1).toLowerCase(); }
  DateTimeFormatter.$n = 'DateTimeFormatter'; DateTimeFormatter.$jn = 'java.time.format.DateTimeFormatter';
  DateTimeFormatter.ofPattern = function (p) { var f = new DateTimeFormatter(p); f.tokens(); return f; };
  DateTimeFormatter.ISO_LOCAL_DATE = { format: function (v) { return (v.toLocalDate ? v.toLocalDate() : v).toString(); }, parse: function (s) { return LocalDate.parse(s); } };
  DateTimeFormatter.ISO_LOCAL_TIME = { format: function (v) { return (v.toLocalTime ? v.toLocalTime() : v).toString(); }, parse: function (s) { return LocalTime.parse(s); } };
  DateTimeFormatter.ISO_LOCAL_DATE_TIME = { format: function (v) { return v.toString(); }, parse: function (s) { return LocalDateTime.parse(s); } };
  DateTimeFormatter.ISO_DATE = DateTimeFormatter.ISO_LOCAL_DATE; DateTimeFormatter.ISO_DATE_TIME = DateTimeFormatter.ISO_LOCAL_DATE_TIME;
  $.LocalDate = LocalDate; $.LocalTime = LocalTime; $.LocalDateTime = LocalDateTime; $.Duration = Duration; $.Period = Period; $.DateTimeFormatter = DateTimeFormatter;
