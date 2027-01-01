// An error's message can carry a name a person typed or opened into a problem report, which other people
// read. A report is cleaned by reading a message from its start (src/report-text.ts), so a name made of
// everyday words in small letters, put in without quotes, can read as the program's own: a message built
// as `${name} is damaged` is kept whole. An error thrown with a value in it is therefore written with the
// `said` tag (src/error-text.ts), which carries the message with a "…" in place of each value, or else
// puts quotes round the value, which the cleaning stops at. This check reads src/ with the TypeScript
// parser and counts, per file, the errors made with text that is built (a template with a value in it, or
// text joined with +) where neither keeps the value out: a file may not gain one, and a file that loses
// one must lower its number below, so the list only shrinks. If you only moved or renamed a file, move its
// number. (The numbers are what was there when the check began.) See docs/developers.md, Rules for changes ("What an error's message carries").
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..');
/** A quote of any kind right before the value: the cleaning stops there, so what follows is not carried. */
const QUOTED = /['"\u201c\u201d\u2018\u2019\u00ab\u300c]\s*$/;
/** What an error is made with: `new Error(...)` and the other kinds, and a class whose name ends in Error. */
const MADE = /^(?:[A-Z][A-Za-z]*)?(?:Error|Exception)$/;

/** Whether this piece of text is built from a value that neither the tag nor a quote keeps out of a report. */
function carriesValue(node: ts.Node): boolean {
  if (ts.isTemplateExpression(node)) {
    let before = node.head.text;
    for (const span of node.templateSpans) {
      if (!QUOTED.test(before)) return true;
      before = span.literal.text;
    }
    return false;
  }
  // (text joined with +: nothing says where the value ends, so the cleaning has nothing to stop at)
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return !ts.isStringLiteral(node.left) || !ts.isStringLiteral(node.right);
  }
  if (ts.isParenthesizedExpression(node)) return carriesValue(node.expression);
  if (ts.isConditionalExpression(node)) return carriesValue(node.whenTrue) || carriesValue(node.whenFalse);
  return false;
}

/** How many errors of a file are made with a value that nothing keeps out of a report. */
export function unquotedValues(source: string, path = 'x.ts'): number {
  // (parsing every file of src/ takes seconds: a file with no error made at all is read as text only)
  if (!/new [A-Za-z]*(?:Error|Exception)\s*\(/.test(source)) return 0;
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let n = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && MADE.test(node.expression.text)) {
      const first = node.arguments?.[0];
      if (first && carriesValue(first)) n++;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sf, visit);
  return n;
}

const BASELINE: Record<string, number> = {
  'src/ai/link.ts': 4,
  'src/chem/biopolymer.ts': 1,
  'src/chem/cactus.ts': 1,
  'src/chem/hrms.ts': 4,
  'src/chem/model3d.ts': 1,
  'src/chem/namer.ts': 2,
  'src/chem/names.ts': 1,
  'src/chem/nmr/lookup.ts': 1,
  'src/chem/nmr/measured.ts': 1,
  'src/chem/nmr/net.ts': 2,
  'src/chem/nmr/spin.ts': 2,
  'src/chem/pubchem.ts': 1,
  'src/chem/reaction-io.ts': 1,
  'src/chem/stereo-look.ts': 2,
  'src/chem/torsion-scan.ts': 1,
  'src/cli/engine.ts': 1,
  'src/cli/figure-tools.ts': 4,
  'src/cli/figures.ts': 32,
  'src/cli/live.ts': 1,
  'src/cli/main.ts': 2,
  'src/cli/mcp.ts': 1,
  'src/cli/model3d-node.ts': 4,
  'src/cli/ops.ts': 5,
  'src/cli/tool-args.ts': 6,
  'src/design/icons.ts': 4,
  'src/document/references.ts': 2,
  'src/document/zotero-live.ts': 3,
  'src/idb-open.ts': 2,
  'src/io/cdxml.ts': 1,
  'src/io/ooxml.ts': 1,
  'src/io/pdf-fonts.ts': 1,
  'src/kb/solvents.ts': 1,
  'src/library/closing.ts': 1,
  'src/library/library-store.ts': 7,
  'src/library/online.ts': 4,
  'src/main.ts': 8,
  'src/morph/mapping.ts': 16,
  'src/morph/numbers.ts': 13,
  'src/recognise/reader.ts': 2,
  'src/render/chart-box-paint.ts': 1,
  'src/sheet/formula.ts': 2,
  'src/sheet/page-setup.ts': 1,
  'src/sheet/query.ts': 1,
  'src/si/chem.ts': 11,
  'src/si/dictionary.ts': 1,
  'src/si/duplicate.ts': 1,
  'src/si/journal.ts': 3,
  'src/si/live-si.ts': 23,
  'src/si/merge/history.ts': 1,
  'src/si/merge/record.ts': 1,
  'src/si/ms-reports.ts': 6,
  'src/si/project.ts': 23,
  'src/si/pyjson.ts': 1,
  'src/si/share/working.ts': 3,
  'src/si/snapshot.ts': 2,
  'src/si/trash.ts': 14,
  'src/si/unpack-memory.ts': 18,
  'src/ui/animate-dialog.ts': 4,
  'src/ui/nmr-panel.ts': 1,
  'src/ui/sheet-query-ui.ts': 7,
  'src/ui/si-review.ts': 1,
  'src/ui/si-settings.ts': 1,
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
      const n = unquotedValues(readFileSync(path, 'utf8'), path);
      if (n) now[relative(ROOT, path).split('\\').join('/')] = n;
    }
    const gained = Object.entries(now).filter(([f, n]) => n > (BASELINE[f] ?? 0))
      .map(([f, n]) => `${f}: ${n} (the list says ${BASELINE[f] ?? 0}). Throw it with the said tag of src/error-text.ts, or put quotes round the value.`);
    expect(gained).toEqual([]);
  }, 30_000);

  it('every file on the list still has as many as it says (take off what has been fixed)', () => {
    const gone: string[] = [];
    for (const [f, n] of Object.entries(BASELINE)) {
      let source = '';
      try { source = readFileSync(join(ROOT, f), 'utf8'); } catch { gone.push(`${f} is no longer there: take it off the list.`); continue; }
      const now = unquotedValues(source, f);
      if (now < n) gone.push(`${f} now has ${now}, not ${n}: lower it on the list.`);
    }
    expect(gone).toEqual([]);
  }, 30_000);

  it('counts a value a quote does not keep out, and passes one it does', () => {
    expect(unquotedValues('throw new Error(`${name} is damaged.`);')).toBe(1);
    expect(unquotedValues('throw new Error(`"${name}" is damaged.`);')).toBe(0);
    expect(unquotedValues('throw new Error(`\u201c${name}\u201d is damaged.`);')).toBe(0);
    expect(unquotedValues('throw new Error(`The file is damaged.`);')).toBe(0);
    expect(unquotedValues('throw said`${name} is damaged.`;')).toBe(0);
    expect(unquotedValues('throw new Error(`"${a}" and ${b} are damaged.`);')).toBe(1);
  });

  it('sees the ways round a plain search for new Error(`…`)', () => {
    expect(unquotedValues('throw new Error(`${name} is damaged.`, { cause: e });')).toBe(1);
    expect(unquotedValues('throw new Error(ok ? `${name} is damaged.` : "It is damaged.");')).toBe(1);
    expect(unquotedValues("throw new Error(name + ' is damaged.');")).toBe(1);
    expect(unquotedValues('throw new TypeError(`${name} is damaged.`);')).toBe(1);
    expect(unquotedValues('throw new SiProjectError(`${name} is damaged.`);')).toBe(1);
    expect(unquotedValues('throw new Error(`The file ${1} is damaged.`);')).toBe(1);
    expect(unquotedValues("throw new Error('The file' + ' is damaged.');")).toBe(0);
  });
});
