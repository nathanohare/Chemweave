// An error's message can repeat a name a person typed or opened, and a problem report is read by other
// people. The report is cleaned by reading a message from its start (src/report-text.ts), which can only
// guess where the program's own words end: a name made of everyday words in small letters, put in without
// quotes, reads as the program's own. So an error thrown here is written with this tag, which keeps the
// two apart at the place the error is made: the message is the same as before, and the error carries the
// message with a "…" in place of each value. The log on the person's own computer keeps the whole message;
// the report carries the form with the "…" (src/diagnostics.ts).
//
//   throw said`${name} is damaged.`;  // message: "my notes is damaged."  for a report: "… is damaged."

/** The program's own words, put into a message: they are kept in the form a report carries. */
class Own {
  constructor(readonly text: string) {}
  toString(): string { return this.text; }
}

/**
 * Mark a value as the program's own words, so that a report keeps it: for a word the message itself
 * chooses, such as `own(one ? 'file' : 'files')`. Never for anything a person typed, opened or named.
 */
export function own(text: string): Own {
  return new Own(text);
}

/** What the tag puts on the error it makes. */
const FIXED = Symbol.for('chemweave.fixedMessage');

interface WithFixed extends Error {
  [FIXED]?: string;
}

/** A value as it goes into a message: the same as a template's own. */
function text(value: unknown): string {
  return typeof value === 'string' ? value : String(value);
}

/**
 * An Error whose message reads as before, and which carries that message with each value put in replaced
 * by "…", for a problem report. A value that is only digits is kept (a count, a line, a size: it says
 * nothing about the person), as is one the template itself does not insert.
 */
export function said(parts: TemplateStringsArray, ...values: readonly unknown[]): Error {
  let message = parts[0] ?? '', fixed = parts[0] ?? '';
  for (let i = 0; i < values.length; i++) {
    const value = text(values[i]);
    message += value + (parts[i + 1] ?? '');
    // (a number the program itself worked out, a count or a size, says nothing about the person; a name
    // that is only digits, a date or a sample number, is a string, and goes)
    fixed += (values[i] instanceof Own || typeof values[i] === 'number' ? value : '…') + (parts[i + 1] ?? '');
  }
  const e: WithFixed = new Error(message);
  // (nothing is carried when no value was put in, or when none of them said anything. Not an ordinary
  // property: it is not the error's own text, and it is not for anything that writes an error out)
  if (fixed !== message) Object.defineProperty(e, FIXED, { value: fixed, enumerable: false, configurable: true });
  return e;
}

/** The message of a thrown thing with each value put in replaced by "…", when it was thrown with `said`. */
export function fixedMessage(reason: unknown): string | undefined {
  return reason instanceof Error ? (reason as WithFixed)[FIXED] : undefined;
}
