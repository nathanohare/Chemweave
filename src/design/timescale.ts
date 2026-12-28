// Reading the dates of Gantt chart and dated timeline lines (diagrams.ts), and the axis they go on.
//
// A line says what and when: "Column chromatography: 3 – 7 Mar 2026". The when is one point or two
// joined by a dash (or a plain hyphen), "to", "until" or "through". A point is a calendar date (14 Mar 2026, Mar 14,
// 2026-03-14), a month (March, Mar 2026, 2026-03), a quarter (Q3 or Q3 2026), or a counted step
// (Week 4, Day 12, Run 3, or just 3). A point covers its whole day, month, quarter or step, so a
// range runs from the start of its first point to the end of its last, and a single point is a
// milestone. All the lines go on one axis: in days when the first dated line is on the calendar,
// in steps when it is counted.
import { maxOf, minOf } from '../io/min-max';
import { utcAt } from '../utc-date';


const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A point in time as written: on the calendar (the year may be left out) or a counted step. */
type Point =
  | { cal: true; year?: number; month: number; months: 1 | 3; day?: number }
  | { cal: false; n: number; word: string };

/** The days in a month (February has 29 when the year is not known, so a date that can be real somewhere is read). */
function daysIn(year: number | undefined, month: number): number {
  return new Date(utcAt(year ?? 2000, month + 1, 0)).getUTCDate();
}

/** A month from its name or an abbreviation of at least three letters ("Sept" too); -1 if none. */
function monthNamed(word: string): number {
  const w = word.toLowerCase().replace(/\.$/, '');
  if (w.length < 3) return -1;
  if (w === 'sept') return 8;
  return MONTH_NAMES.findIndex((name) => name.startsWith(w));
}

/**
 * Whether a line ends in a ratio written close ("Ligand 3:1"), which is part of its name and not step 1.
 * After something counted ("Phase 2:2026", "Q1:2026", "Task 1:5"), or before a year, it is a when.
 */
function endsInRatio(line: string): boolean {
  const m = /(?:^|[^\d.])\d+(?:\.\d+)*:(\d+(?:\.\d+)?)\s*$/.exec(line);
  if (!m || /^(?:19|20)\d\d$/.test(m[1])) return false;
  return !/(?:^|[^\p{L}])(?:q|wk|exp|expt|(?:task|phase|step|stage|week|day|month|quarter|year|run|round|batch|cycle|sprint|session|aim|goal|objective|milestone|part|section|chapter|module|unit|item|activity|experiment|trial|visit|period|shift|lecture|class|project|package)s?)\s?$/iu.test(line.slice(0, m.index + (/^\d/.test(m[0]) ? 0 : 1)));
}

/** One point, or null when the words aren't one. */
function readPoint(raw: string): Point | null {
  const s = raw.replace(/,/g, ' ').trim().replace(/\s+/g, ' ');
  if (!s) return null;
  const iso = /^(\d{4})-(\d\d?)(?:-(\d\d?))?$/.exec(s);
  if (iso) {
    const month = Number(iso[2]) - 1;
    if (month < 0 || month > 11) return null;
    // (a day the month hasn't, such as 2026-02-31, is no date: it would be taken for a day in the next month)
    if (iso[3] && (Number(iso[3]) < 1 || Number(iso[3]) > daysIn(Number(iso[1]), month))) return null;
    return { cal: true, year: Number(iso[1]), month, months: 1, ...(iso[3] ? { day: Number(iso[3]) } : {}) };
  }
  const quarter = /^q([1-4])(?: (\d{4}))?$/i.exec(s);
  if (quarter) return { cal: true, month: 3 * (Number(quarter[1]) - 1), months: 3, ...(quarter[2] ? { year: Number(quarter[2]) } : {}) };
  // a calendar date is a month's name, with at most one day (1–31) and one year (four digits), in any order
  const words = s.split(' ');
  let month = -1, day: number | undefined, year: number | undefined, other = false;
  for (const w of words) {
    const m = monthNamed(w);
    if (m >= 0 && month < 0) month = m;
    else if (/^\d{4}$/.test(w) && year === undefined) year = Number(w);
    else if (/^\d{1,2}$/.test(w) && day === undefined && Number(w) >= 1 && Number(w) <= 31) day = Number(w);
    else other = true;
  }
  // (a day the month hasn't, "Apr 31", is no date, and not a counted step called "Apr")
  if (month >= 0 && !other && day !== undefined && day > daysIn(year, month)) return null;
  if (month >= 0 && !other) return { cal: true, month, months: 1, ...(year !== undefined ? { year } : {}), ...(day !== undefined ? { day } : {}) };
  // a counted step: a number, perhaps after a word or two ("Week 3", "Batch 12")
  const step = /^(?:(\p{L}[\p{L} ]*?) )?(\d+(?:\.\d+)?)$/u.exec(s);
  // (a number too big to count one by one along an axis isn't a step)
  if (step && Number(step[2]) <= 1e9) return { cal: false, n: Number(step[2]), word: step[1] ?? '' };
  return null;
}

const RANGE_JOIN = /\s*[–—]\s*|\s*\.\.\s*|\s+(?:-|to|until|till|through|thru)\s+/i;

type When = { a: Point; b?: Point };

/**
 * The words a counted step can start with when its range is joined by a hyphen with no spaces
 * ("Week 2-5"). Other words there are more likely a list of compounds ("compounds 2-5") or a name
 * ("BINAP 2-5") than a stretch of time, so those need a dash or spaces.
 */
const STEP_WORDS = new Set([
  'week', 'wk', 'day', 'month', 'hour', 'hr', 'h', 'minute', 'min', 'year', 'yr', 'quarter', 'semester', 'term', 'sprint', 'session',
  'step', 'stage', 'phase', 'round', 'run', 'cycle', 'batch', 'trial', 'experiment', 'expt', 'visit', 'period', 'shift', 'lecture', 'class',
]);
const countsTime = (word: string): boolean => {
  const w = word.toLowerCase();
  return STEP_WORDS.has(w) || (w.endsWith('s') && STEP_WORDS.has(w.slice(0, -1)));
};

/** The unit of time a counted step's word says (Week, wks), '' for any other word or none. */
const TIME_UNITS: Record<string, string> = {
  sec: 'second', second: 'second', min: 'minute', minute: 'minute', h: 'hour', hr: 'hour', hour: 'hour', d: 'day', day: 'day', wk: 'week', week: 'week', month: 'month', quarter: 'quarter', term: 'term', semester: 'semester', yr: 'year', year: 'year',
};
const timeUnit = (p: Point): string => {
  // (the last of several words: Lab week 2)
  const words = p.cal ? '' : p.word.toLowerCase(), w = words.slice(words.lastIndexOf(' ') + 1);
  // (one letter is a unit by itself only: "Group D 1" is no day)
  if (w.length === 1 && w !== words) return '';
  return Object.hasOwn(TIME_UNITS, w) ? TIME_UNITS[w] : w.endsWith('s') && Object.hasOwn(TIME_UNITS, w.slice(0, -1)) ? TIME_UNITS[w.slice(0, -1)] : '';
};

/** A range from the words of its two ends; null when they don't read as one (`earlier`: as `earlierTaskLine` reads). */
function readRange(first: string, last: string, earlier = false): When | null {
  let a = readPoint(first);
  if (!a) return null;
  let b = readPoint(last);
  if (!b) {
    // a day and a year after a month and day, the American way ("Mar 14 – 20, 2026")
    const m = /^(\d{1,2})(?:\s*,\s*|\s+)(\d{4})$/.exec(last.trim());
    if (earlier || !m || !a.cal || a.day === undefined) return null;
    const day = Number(m[1]), year = Number(m[2]);
    if (day < 1 || day > daysIn(year, a.month) || (a.year ?? year) > year || ((a.year ?? year) === year && day < a.day)) return null;
    return { a, b: { ...a, day, year } };
  }
  // a bare day number against a full date shares its month and year ("3 – 7 Mar", "Mar 3 – 7")
  const dayNo = (p: Point) => (!p.cal && !p.word && Number.isInteger(p.n) && p.n >= 1 && p.n <= 31 ? p.n : 0);
  if (b.cal && b.day !== undefined && dayNo(a)) a = { ...b, day: dayNo(a) };
  else if (a.cal && a.day !== undefined && dayNo(b)) b = { ...a, day: dayNo(b) };
  if (a.cal !== b.cal) return null;
  // "Week 2 – 5": the second step goes by the first one's word
  if (!a.cal && !b.cal && !b.word) b = { ...b, word: a.word };
  return { a, b };
}

/** A when: its first point and, for a range, its last; null when it isn't one. */
function readWhen(s: string, earlier = false): When | null {
  const bits = s.split(RANGE_JOIN);
  if (bits.length > 2) return null;
  if (bits.length === 2) return readRange(bits[0], bits[1], earlier);
  const a = readPoint(s);
  return a ? { a } : earlier ? null : readHyphened(s);
}

/**
 * A range joined by a hyphen without spaces ("Apr-May 2026", "3-7 Mar 2026", "Week 2-5"), read only
 * when the words aren't a date by themselves (2026-03-14). Two bare numbers ("3-7") are left alone:
 * they are as likely compounds or a ratio.
 */
function readHyphened(s: string): When | null {
  // (no range is written longer than this; a long line of hyphens isn't tried at each of them)
  if (s.length > 80) return null;
  for (let i = 1; i < s.length - 1; i++) {
    if (!/[-\u2010\u2011]/.test(s[i])) continue;
    const got = readRange(s.slice(0, i), s.slice(i + 1));
    if (!got?.b) continue;
    if (got.a.cal || got.b.cal) return got;
    if (countsTime(got.a.word) && countsTime(got.b.word)) return got;
  }
  return null;
}

/** "What: when" split at the last colon whose rest is a when (null when no colon is). */
export function parseTaskLine(text: string): { name: string; when: string } | null {
  const last = text.lastIndexOf(':'), ratio = endsInRatio(text);
  let i = last;
  while (i > 0) {
    const when = text.slice(i + 1).trim();
    if (when && !(ratio && i === last) && readWhen(when)) return { name: text.slice(0, i).trim(), when };
    i = text.lastIndexOf(':', i - 1);
  }
  return null;
}

/**
 * parseTaskLine as earlier versions read a line: no hyphen without spaces, no American range, and
 * any number after a colon a step ("dr 20:1"). Their files' shapes show what this leaves of a line.
 */
export function earlierTaskLine(text: string): { name: string; when: string } | null {
  for (let i = text.lastIndexOf(':'); i > 0; i = text.lastIndexOf(':', i - 1)) {
    const when = text.slice(i + 1).trim();
    if (when && readWhen(when, true)) return { name: text.slice(0, i).trim(), when };
  }
  return null;
}

/** Where a line sits on the axis: `from` to `to`, the same for a milestone (`point`). */
export interface TimeSpan { from: number; to: number; point: boolean }

/** The axis: days since 1970-01-01 (`unit` 'day') or counted steps, from `lo` to `hi`. */
export interface TimeAxis { unit: 'day' | 'step'; showYear: boolean; stepWord: string; lo: number; hi: number }

const dayOf = (y: number, m: number, d: number): number => utcAt(y, m, d) / 86400000;

/** The days a calendar point covers, [first, end) — the end is the day after its last. */
function calDays(p: Extract<Point, { cal: true }>, year: number): [number, number] {
  if (p.day !== undefined) return [dayOf(year, p.month, p.day), dayOf(year, p.month, p.day + 1)];
  return [dayOf(year, p.month, 1), dayOf(year, p.month + p.months, 1)];
}

/**
 * Every line's when on one axis. A date with no year takes it from the other end of its range,
 * else from the last year written above it (else the first year written anywhere, else 2000).
 * A range that would run backwards ("Nov – Feb") runs into the next year. Lines with no when,
 * or of the other kind from the first (a date among counted steps, a day among weeks), get null. The axis runs from the start of the first point's
 * step, day, month or quarter to the end of the last one's, so each of them has its mark.
 */
export function placeOnAxis(whens: (string | null)[]): { spans: (TimeSpan | null)[]; axis: TimeAxis | null } {
  // (counted steps that run backwards or go from one unit to another, "Week 1 – Day 3", are no range: they don't say what the axis counts)
  const counted = (w: When): boolean => {
    if (w.a.cal || !w.b || w.b.cal) return true;
    const from = timeUnit(w.a), to = timeUnit(w.b);
    return w.b.n + 1 > w.a.n && (!from || !to || from === to);
  };
  const read = whens.map((w) => { const got = w ? readWhen(w) : null; return got && counted(got) ? got : null; });
  const first = read.find(Boolean);
  if (!first) return { spans: read.map(() => null), axis: null };
  const onCalendar = first.a.cal;
  const years = read.flatMap((r) => (r ? [r.a, r.b] : [])).flatMap((p) => (p?.cal && p.year !== undefined ? [p.year] : []));
  let lastYear = years[0] ?? 2000;
  let stepWord = '', unit = '';
  // what the points and ranges cover: a month's milestone sits at its middle, but covers all of it
  const covers: number[] = [];
  const spans = read.map((r): TimeSpan | null => {
    if (!r || r.a.cal !== onCalendar) return null;
    if (!r.a.cal) {
      // (Day 2 has no place on an axis of weeks)
      const units = [timeUnit(r.a), r.b ? timeUnit(r.b) : ''].filter(Boolean);
      if (units.some((u) => u !== (unit || units[0]))) return null;
      unit ||= units[0] ?? '';
      if (!stepWord && r.a.word) stepWord = r.a.word;
      if (!r.b || r.b.cal) covers.push(r.a.n, r.a.n + 1);
      if (!r.b || r.b.cal) return { from: r.a.n + 0.5, to: r.a.n + 0.5, point: true };
      const from = r.a.n, to = r.b.n + 1;
      return to > from ? { from, to, point: false } : null;
    }
    const a = r.a, b = r.b?.cal ? r.b : undefined;
    let ya = a.year ?? b?.year ?? lastYear;
    // (29 February of a year that has none is no date)
    const real = (p: Extract<Point, { cal: true }>, y: number) => p.day === undefined || p.day <= daysIn(y, p.month);
    if (!b) {
      if (!real(a, ya)) return null;
      lastYear = ya;
      const [s, e] = calDays(a, ya);
      // a single day is a milestone at its start; a month or quarter, at its middle
      const at = a.day !== undefined ? s : (s + e) / 2;
      covers.push(s, e);
      return { from: at, to: at, point: true };
    }
    let yb = b.year ?? ya;
    if (a.year === undefined && b.year !== undefined && calDays(a, ya)[0] >= calDays(b, yb)[1]) ya -= 1;
    if (b.year === undefined && calDays(b, yb)[1] <= calDays(a, ya)[0]) yb += 1;
    if (!real(a, ya) || !real(b, yb)) return null;
    lastYear = yb;
    const from = calDays(a, ya)[0], to = calDays(b, yb)[1];
    return to > from ? { from, to, point: false } : null;
  });
  const ends = spans.flatMap((s) => (s ? [s.from, s.to] : []));
  if (!ends.length) return { spans, axis: null };
  let lo = minOf([...ends, ...covers]), hi = maxOf([...ends, ...covers]);
  // (a single day has the days beside it, so its milestone isn't at the edge)
  if (onCalendar && hi - lo <= 1 && maxOf(ends) - minOf(ends) < 1) { lo -= 1; hi += 1; }
  return { spans, axis: { unit: onCalendar ? 'day' : 'step', showYear: years.length > 0, stepWord, lo, hi } };
}

const asDate = (day: number) => new Date(day * 86400000);

/**
 * The axis as it is drawn, with its marks: when they are further apart than what the axis starts
 * with (months over a first day of 14 March), it starts at the mark before, so that the first
 * line has one at or before it.
 */
export function markedAxis(axis: TimeAxis, most: number): { axis: TimeAxis; marks: { at: number; text: string }[] } {
  const t = asDate(axis.lo), y = t.getUTCFullYear(), m = t.getUTCMonth();
  const starts = axis.unit === 'day' ? [axis.lo, dayOf(y, m, 1), dayOf(y, m - (m % 3), 1), dayOf(y, 0, 1)] : [];
  for (const lo of starts) {
    const from = { ...axis, lo }, marks = axisMarks(from, most);
    if (marks[0]?.at === lo) return { axis: from, marks };
  }
  return { axis, marks: axisMarks(axis, most) };
}

/** Marks along the axis with their words, from its first whole step or date: no more than `most`, at the finest even spacing that fits. */
export function axisMarks(axis: TimeAxis, most: number): { at: number; text: string }[] {
  const room = Math.max(2, Math.floor(most));
  if (axis.unit === 'step') {
    const lo = Math.floor(axis.lo), hi = Math.ceil(axis.hi);
    let every = 1;
    for (let mag = 1; (hi - lo) / every > room; mag *= 10) every = [1, 2, 5, 10].map((k) => k * mag).find((k) => (hi - lo) / k <= room) ?? 10 * mag;
    const out: { at: number; text: string }[] = [];
    for (let n = Math.ceil(axis.lo); n < axis.hi && out.length <= room; n += every) out.push({ at: n, text: axis.stepWord ? `${axis.stepWord} ${n}` : String(n) });
    return out;
  }
  // the finest of days, weeks, months, quarters and years that fits; years then thinned, from the first on
  const ladder: { starts: () => number[]; text: (d: number, i: number) => string }[] = [
    { starts: () => everyDay(axis, 1), text: dayText },
    { starts: () => everyDay(axis, 7), text: dayText },
    { starts: () => monthStarts(axis, 1), text: (d, i) => monthText(axis, d, i) },
    { starts: () => monthStarts(axis, 3), text: (d, i) => quarterText(axis, d, i) },
  ];
  for (const rung of ladder) {
    const starts = rung.starts();
    if (starts.length && starts.length <= room) return starts.map((d, i) => ({ at: d, text: rung.text(d, i) }));
  }
  const y0 = asDate(axis.lo).getUTCFullYear(), y1 = asDate(axis.hi).getUTCFullYear();
  const every = [1, 2, 5, 10, 20, 50, 100].find((k) => (y1 - y0 + 1) / k <= room) ?? 100;
  const out: { at: number; text: string }[] = [];
  for (let y = dayOf(y0, 0, 1) < axis.lo ? y0 + 1 : y0; y <= y1; y += every) {
    const d = dayOf(y, 0, 1);
    if (d < axis.hi) out.push({ at: d, text: String(y) });
  }
  return out;
}

function everyDay(axis: TimeAxis, step: number): number[] {
  if ((axis.hi - axis.lo) / step > 400) return [];
  const out: number[] = [];
  for (let d = Math.ceil(axis.lo); d < axis.hi; d += step) out.push(d);
  return out;
}

function monthStarts(axis: TimeAxis, step: 1 | 3): number[] {
  if ((axis.hi - axis.lo) / (30 * step) > 400) return [];
  const t = asDate(axis.lo);
  let y = t.getUTCFullYear(), m = t.getUTCMonth();
  m = Math.ceil(m / step) * step;
  if (dayOf(y, m, 1) < axis.lo) m += step;
  const out: number[] = [];
  for (let d = dayOf(y, m, 1); d < axis.hi; m += step, d = dayOf(y, m, 1)) out.push(d);
  return out;
}

const dayText = (d: number): string => { const t = asDate(d); return `${t.getUTCDate()} ${MONTH_ABBR[t.getUTCMonth()]}`; };

/** A month's mark: its name, with the year on the first mark and on each January when years were written. */
function monthText(axis: TimeAxis, d: number, i: number): string {
  const t = asDate(d), m = t.getUTCMonth();
  return axis.showYear && (i === 0 || m === 0) ? `${MONTH_ABBR[m]} ${t.getUTCFullYear()}` : MONTH_ABBR[m];
}

function quarterText(axis: TimeAxis, d: number, i: number): string {
  const t = asDate(d), q = Math.floor(t.getUTCMonth() / 3) + 1;
  return axis.showYear && (i === 0 || q === 1) ? `Q${q} ${t.getUTCFullYear()}` : `Q${q}`;
}
