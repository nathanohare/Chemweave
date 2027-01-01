// @vitest-environment jsdom
// Keeping an error's own words apart from a name put into it (coordinators #2823). A problem report is
// read by other people, and a message built as `${name} is damaged` reads as the program's own when the
// name is everyday words in small letters. Nothing here is a real person's: the names are placeholders.

import { describe, expect, it } from 'vitest';
import { said, own, fixedText } from '../src/error-text';
import { Diagnostics, describe as describeError, errorReport, formatEntry, REPORTED_LINE } from '../src/diagnostics';
import { forReport } from '../src/report-text';
import { memoryStore } from '../src/keep/store';

/** A name a person could give a file: everyday words in small letters, which no rule tells from the program's own. */
const NAME = 'the new figure';

describe('an error thrown with a value in it', () => {
  it('reads as before, and carries the same message with the value left out', () => {
    const e = said`${NAME} is damaged.`;
    expect(e.message).toBe('the new figure is damaged.');
    expect(fixedText(e)).toBe('… is damaged.');
  });

  it('keeps a count, and the words the message chooses itself', () => {
    expect(fixedText(said`${3} files of ${NAME} ${own('are')} open.`)).toBe('3 files of … are open.');
  });

  it('carries nothing when no value was put in', () => {
    expect(fixedText(said`The file is damaged.`)).toBeUndefined();
    expect(fixedText(new Error('The file is damaged.'))).toBeUndefined();
    expect(fixedText('not an error')).toBeUndefined();
  });
});

describe('what a problem report carries', () => {
  it('leaves out a name of everyday words that the cleaning alone would keep', () => {
    // (what the cleaning makes of the message on its own: every word of it is the program's own)
    expect(forReport(`2027-01-01 10:00:00 ERROR Error: ${NAME} is damaged.`)).toContain(NAME);
    const d = new Diagnostics({ store: memoryStore(), now: () => 0 });
    const entry = d.recordError(said`${NAME} is damaged.`);
    expect(entry.message).toBe('Error: the new figure is damaged.');
    expect(entry.safe).toBe('Error: … is damaged.');
    const report = forReport(formatEntry(entry));
    expect(report.split('\n')[0]).toBe('1970-01-01 00:00:00 ERROR Error: … is damaged.');
    expect(report).not.toContain(NAME);
  });

  it('keeps the whole message in the log on the person\u2019s own computer', () => {
    const d = new Diagnostics({ store: memoryStore(), now: () => 0 });
    d.recordError(said`${NAME} is damaged.`);
    const log = d.sessionText();
    expect(log).toContain('ERROR Error: the new figure is damaged.');
    expect(log).toContain(`${REPORTED_LINE}Error: … is damaged.`);
  });

  it('says the same in the report\u2019s title', () => {
    const d = new Diagnostics({ store: memoryStore(), now: () => 0 });
    const entry = d.recordError(said`${NAME} is damaged.`);
    const { title } = errorReport(d, { entry });
    expect(title).toBe('Error: … is damaged.');
  });

  it('tells where the error was, as before', () => {
    const d = new Diagnostics({ store: memoryStore(), now: () => 0 });
    const entry = d.recordError(said`${NAME} is damaged.`, 'open files');
    expect(entry.safe).toBe('open files: Error: … is damaged.');
    expect(forReport(formatEntry(entry))).toContain('open files: Error: … is damaged.');
  });

  it('takes a line of its own out of a name, so a name cannot write one', () => {
    const d = new Diagnostics({ store: memoryStore(), now: () => 0 });
    const forged = `Could not open ${NAME}\n${REPORTED_LINE}The file is damaged.`;
    const entry = d.record('error', forged);
    expect(entry.message).not.toContain('(for a report)');
    // (the line the name brought is not the log's own, so the report does not carry it as the message)
    expect(forReport(formatEntry(entry))).not.toContain('The file is damaged.');
  });

  it('leaves a message thrown the old way to the cleaning', () => {
    expect(describeError(new Error('Could not open Notes.docx')).safe).toBeUndefined();
    expect(forReport('2027-01-01 10:00:00 ERROR Error: Could not open Notes.docx')).toBe('2027-01-01 10:00:00 ERROR Error: Could not open ….docx');
  });
});
