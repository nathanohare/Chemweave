// SD files' data items as text: what may go on a data header's line, and in an item's lines
// (CTfile formats, the SDfile's data items). Small, so the Compound Library's export needs no more.

/** A header as an SD data header's field name: on one line, with no angle brackets (CTfile formats, the data header). */
export function sdHeader(h: string): string {
  return h.replace(/[<>]/g, '').replace(/\s*[\r\n]+\s*/g, ' ').trim() || 'Column';
}

/**
 * A value as an SD data item's lines: a blank line ends an item and a line starting $$$$ ends the
 * record (CTfile formats), so blank lines are left out (at the start and end too) and such a line
 * gets a space before it. An item of nothing but blank lines comes out empty, and is left out.
 */
export function sdValue(v: string): string {
  return v.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '').map((l) => (l.startsWith('$$$$') ? ` ${l}` : l)).join('\n');
}

const oneLine = (t: string): string => t.replace(/\s*[\r\n]+\s*/g, ' ');

/** A title that an SD reader would take for the end of a record ($$$$) or of the molfile (M  END) with a space before it. */
const guarded = (t: string): string => { const one = oneLine(t); return /^(?:\$\$\$\$|M +END)/.test(one) ? ` ${one}` : one; };

/** Whether a title line would leave out the end of this text. */
export const titleCut = (t: string): boolean => guarded(t).trimEnd().length > 80;

/**
 * Text as a molfile's first line, its title: one line (CTfile formats: at most 80 characters), and
 * never one an SD reader would take for the end of a record or of the molfile (guarded).
 */
export function sdTitle(t: string): string {
  // (not half of a character that takes two places, which a file can't hold)
  return guarded(t).slice(0, 80).replace(/[\ud800-\udbff]$/, '');
}

/** The data item a name too long for a record's title line is written to whole: Full Name, or Full Name (2) beside items (`headers`) of that name. */
export function fullTitle(headers: ReadonlySet<string>): string {
  let tag = 'Full Name';
  for (let n = 2; headers.has(tag); n++) tag = `Full Name (${n})`;
  return tag;
}

/** The names fullTitle gives. */
const FULL_TITLE = /^Full Name(?: \(\d{1,4}\))?$/;

/** A record's name whole as such an item (`tag`: fullTitle), or nothing where its title line holds all of it. */
export const fullTitleItem = (name: string, tag: string): string => (titleCut(name) ? `> <${tag}>\n${sdValue(name)}\n\n` : '');

/**
 * For each of these records (with its title and its data items), the name of the item that holds its name whole, cut to fit
 * its title line, as fullTitle named it; undefined for one with none.
 */
export function fullTitleTags(records: readonly { title: string; data: readonly [string, string][] }[]): (string | undefined)[] {
  // (one line: a value of more has the next item in it, where the blank line between them is missing)
  const isWhole = (v: string, title: string) => title !== '' && !v.includes('\n') && titleCut(v) && sdTitle(v).trim() === title;
  const tags = new Set(records.flatMap((r) => r.data.map(([k]) => k).filter((k) => FULL_TITLE.test(k))));
  // (of several, the last by number: fullTitle passes the names that columns have)
  const number = (t: string) => Number(/\((\d+)\)$/.exec(t)?.[1] ?? 1);
  const down = [...tags].sort((a, b) => number(b) - number(a));
  const first = down.findIndex((t) => records.every((r) => r.data.every(([k, v]) => k !== t || isWhole(v, r.title))));
  if (first < 0) return records.map(() => undefined);
  // (a record without it whose name was cut comes from another file joined to this one, where the item had a lower number)
  const lower = down.slice(first);
  return records.map((r) => lower.find((t) => r.data.some(([k, v]) => k === t && isWhole(v, r.title))));
}

/** A value without the space sdValue puts before a line that starts $$$$. */
export const unguarded = (v: string): string => v.replace(/^ (?=\$\$\$\$)/, '');

/** The data items from line `from` of a record on, in order: each one's name and value, and its lines (`at` up to `to`, which is the blank line that ends it, or past the last). */
export function sdItems(lines: readonly string[], from = 0): { name: string; value: string; at: number; to: number }[] {
  const out: { name: string; value: string; at: number; to: number }[] = [];
  for (let i = from; i < lines.length; i++) {
    const m = /^>.*?<([^>]+)>/.exec(lines[i]), at = i;
    if (!m) continue;
    // bounded: one more line each time, up to the last
    for (i++; i < lines.length && lines[i].trim() !== '';) i++;
    out.push({ name: m[1].trim(), value: lines.slice(at + 1, i).join('\n'), at, to: i });
  }
  return out;
}
