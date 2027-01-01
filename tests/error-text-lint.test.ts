// An error's message can carry a name a person typed or opened into a problem report, which other people
// read. A report is cleaned by reading a message from its start (src/report-text.ts), so a name made of
// everyday words in small letters, put in without quotes, can read as the program's own: a message built
// as `${name} is damaged` is kept whole. An error thrown with a value in it is therefore written with the
// `said` tag (src/error-text.ts), which carries the message with a "…" in place of each value, or else
// puts quotes round the value, which the cleaning stops at. This check counts the `new Error(`…`)` calls
// with an unquoted value in them, per file: a file may not gain one, and a file that loses one must lower
// its number below, so the list only shrinks. If you only moved or renamed a file, move its number. (The
// numbers are the calls that were there when the check began.) See docs/developers.md, Rules for changes.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..');
/** `new Error(`…`)`, with what is between the backticks. */
const THROWN = /new Error\(`([^`]*)`\)/g;
/** A value put in right after a quote of any kind: the cleaning stops there, so the name is not carried. */
const QUOTED = /['"\u201c\u201d\u2018\u2019\u00ab\u300c]\s*$/;

/** How many errors of a file are built with a value that nothing keeps out of a report. */
export function unquotedValues(source: string): number {
  let n = 0;
  for (const m of source.matchAll(THROWN)) {
    const text = m[1];
    if (!text.includes('${')) continue;
    let all = true;
    for (let at = text.indexOf('${'); at >= 0; at = text.indexOf('${', at + 2)) if (!QUOTED.test(text.slice(0, at))) all = false;
    if (!all) n++;
  }
  return n;
}

const BASELINE: Record<string, number> = {
  'src/ai/link.ts': 1,
  'src/chem/biopolymer.ts': 1,
  'src/chem/hrms.ts': 4,
  'src/chem/nmr/lookup.ts': 1,
  'src/chem/nmr/measured.ts': 1,
  'src/chem/nmr/net.ts': 2,
  'src/chem/nmr/spin.ts': 2,
  'src/chem/reaction-io.ts': 1,
  'src/chem/stereo-look.ts': 2,
  'src/cli/figure-tools.ts': 3,
  'src/cli/figures.ts': 29,
  'src/cli/mcp.ts': 1,
  'src/cli/model3d-node.ts': 4,
  'src/cli/ops.ts': 3,
  'src/cli/tool-args.ts': 5,
  'src/design/icons.ts': 4,
  'src/document/zotero-live.ts': 3,
  'src/idb-open.ts': 2,
  'src/io/cdxml.ts': 1,
  'src/io/pdf-fonts.ts': 1,
  'src/kb/solvents.ts': 1,
  'src/library/closing.ts': 1,
  'src/library/library-store.ts': 5,
  'src/library/online.ts': 2,
  'src/main.ts': 6,
  'src/render/chart-box-paint.ts': 1,
  'src/sheet/page-setup.ts': 1,
  'src/si/dictionary.ts': 1,
  'src/si/merge/record.ts': 1,
  'src/ui/nmr-panel.ts': 1,
  'src/ui/sheet-query-ui.ts': 5,
  'src/ui/si-review.ts': 1,
  'src/whats-new.ts': 1,
  'src/worker/namer-worker.ts': 1,
  'src/worker/opsin-worker.ts': 1,
  'src/workspace.ts': 1,
};

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

describe('a name a person gave is kept apart from an error\u2019s own words', () => {
  it('no file gains an error built with a value that a report could carry', () => {
    const now: Record<string, number> = {};
    for (const path of files(join(ROOT, 'src'))) {
      const n = unquotedValues(readFileSync(path, 'utf8'));
      if (n) now[relative(ROOT, path).split('\\').join('/')] = n;
    }
    const gained = Object.entries(now).filter(([f, n]) => n > (BASELINE[f] ?? 0))
      .map(([f, n]) => `${f}: ${n} (the list says ${BASELINE[f] ?? 0}). Throw it with the said tag of src/error-text.ts, or put quotes round the value.`);
    expect(gained).toEqual([]);
  });

  it('every file on the list still has as many as it says (take off what has been fixed)', () => {
    const gone: string[] = [];
    for (const [f, n] of Object.entries(BASELINE)) {
      let source = '';
      try { source = readFileSync(join(ROOT, f), 'utf8'); } catch { gone.push(`${f} is no longer there: take it off the list.`); continue; }
      const now = unquotedValues(source);
      if (now < n) gone.push(`${f} now has ${now}, not ${n}: lower it on the list.`);
    }
    expect(gone).toEqual([]);
  });

  it('counts a value a quote does not keep out, and passes one it does', () => {
    expect(unquotedValues('throw new Error(`${name} is damaged.`);')).toBe(1);
    expect(unquotedValues('throw new Error(`"${name}" is damaged.`);')).toBe(0);
    expect(unquotedValues('throw new Error(`\u201c${name}\u201d is damaged.`);')).toBe(0);
    expect(unquotedValues('throw new Error(`The file is damaged.`);')).toBe(0);
    expect(unquotedValues('throw said`${name} is damaged.`;')).toBe(0);
    expect(unquotedValues('throw new Error(`"${a}" and ${b} are damaged.`);')).toBe(1);
  });
});
