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

/**
 * Text as a molfile's first line, its title: one line (CTfile formats: at most 80 characters), and
 * never one an SD reader would take for the end of a record ($$$$) or of the molfile (M  END):
 * such a title gets a space before it.
 */
export function sdTitle(t: string): string {
  const one = t.replace(/\s*[\r\n]+\s*/g, ' ').slice(0, 80);
  return /^(?:\$\$\$\$|M +END)/.test(one) ? ` ${one}`.slice(0, 80) : one;
}
