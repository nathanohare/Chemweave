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
