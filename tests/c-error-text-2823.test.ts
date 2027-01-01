// @vitest-environment jsdom
// Keeping an error's own words apart from a name put into it (coordinators #2823). A problem report is
// read by other people, and a message built as `${name} is damaged` reads as the program's own when the
// name is everyday words in small letters. Nothing here is a real person's: the names are placeholders.

import { describe, expect, it } from 'vitest';
import { said, ours, fixedMessage } from '../src/error-text';
import { Diagnostics, catchErrors, describe as describeError, errorReport, formatEntry, REPORTED_LINE } from '../src/diagnostics';
import { forReport } from '../src/report-text';
import { memoryStore } from '../src/keep/store';

/** A name a person could give a file: everyday words in small letters, which no rule tells from the program's own. */
const NAME = 'the new figure';

describe('an error thrown with a value in it', () => {
  it('reads as before, and carries the same message with the value left out', () => {
    const e = said`${NAME} is damaged.`;
    expect(e.message).toBe('the new figure is damaged.');
    expect(fixedMessage(e)).toBe('… is damaged.');
  });

  it('keeps a count the program worked out, and the words the message chooses itself', () => {
    expect(fixedMessage(said`${3} files of ${NAME} ${ours('are')} open.`)).toBe('3 files of … are open.');
    // (a name that is only digits is text, not a count: a date or a sample number goes)
    expect(fixedMessage(said`${'20260314'} is damaged.`)).toBe('… is damaged.');
  });

  it('carries nothing when no value was put in', () => {
    expect(fixedMessage(said`The file is damaged.`)).toBeUndefined();
    expect(fixedMessage(new Error('The file is damaged.'))).toBeUndefined();
    expect(fixedMessage('not an error')).toBeUndefined();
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
    expect(entry.message).not.toContain('(a report says)');
    // (the line the name brought is not the log's own, so the report does not carry it as the message)
    expect(forReport(formatEntry(entry))).not.toContain('The file is damaged.');
  });

  it('leaves a message thrown the old way to the cleaning', () => {
    expect(describeError(new Error('Could not open Notes.docx')).safe).toBeUndefined();
    expect(forReport('2027-01-01 10:00:00 ERROR Error: Could not open Notes.docx')).toBe('2027-01-01 10:00:00 ERROR Error: Could not open ….docx');
  });

  it('carries it from an error written to the console, which is how a caught error is logged', () => {
    const d = new Diagnostics({ store: memoryStore(), now: () => 0 });
    const stop = catchErrors(window, { diagnostics: d, show: () => {} });
    try { console.error('open files:', said`${NAME} is damaged.`); } finally { stop(); }
    const entry = d.entries[d.entries.length - 1];
    expect(entry.message).toContain(NAME);
    expect(forReport(formatEntry(entry))).not.toContain(NAME);
    expect(forReport(formatEntry(entry))).toContain('open files: Error: … is damaged.');
  });

  it('carries it for a message of several lines, whose first line is the one a report keeps', () => {
    const d = new Diagnostics({ store: memoryStore(), now: () => 0 });
    const entry = d.recordError(said`${NAME} is damaged.\nIt was read as far as line 4.`);
    const report = forReport(formatEntry(entry));
    expect(report.split('\n')[0]).toBe('1970-01-01 00:00:00 ERROR Error: … is damaged.');
    expect(report).not.toContain(NAME);
  });

  it('takes out a line of its own however a name writes it', () => {
    const d = new Diagnostics({ store: memoryStore(), now: () => 0 });
    for (const forged of [
      `Could not open ${NAME}\n${REPORTED_LINE}The file is damaged.`,
      `Could not open ${NAME}\n(a report says)     (a report says) The file is damaged.`,
      `Could not open ${NAME}\n\u00a0(a report says) The file is damaged.`,
    ]) {
      const entry = d.record('error', forged);
      expect(forReport(formatEntry(entry))).not.toContain('The file is damaged.');
    }
    // (and in the trace, which the log writes under the message too)
    const entry = d.record('error', `Could not open ${NAME}`, `${REPORTED_LINE}The file is damaged.`);
    expect(forReport(formatEntry(entry))).not.toContain('The file is damaged.');
  });

  it('keeps the form when the same message is counted up, whichever came first', () => {
    const d = new Diagnostics({ store: memoryStore(), now: () => 0 });
    const { message, safe } = describeError(said`${NAME} is damaged.`);
    d.record('error', message);
    const entry = d.record('error', message, undefined, safe);
    expect(entry.count).toBe(2);
    expect(forReport(formatEntry(entry))).not.toContain(NAME);
  });
});
