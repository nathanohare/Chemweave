// The one way to a day in UTC from its year, month and day.

/** Milliseconds at the start of a day (UTC; months from 0); years 0 to 99 are those years, not 1900 to 1999 as Date.UTC takes them. */
export function utcAt(y: number, m: number, d: number): number {
  const t = new Date(0);
  t.setUTCFullYear(y, m, d);
  return t.getTime();
}
