// @vitest-environment jsdom
// Text typed in the Live Preview beside a mention's or citation's label is saved on the side it was
// typed: the example project (tests/fixtures/si-example) compiled, and its printed text typed in.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { molFacts } from '../src/si/chem';
import { compileSi } from '../src/si/compile-doc';
import { plainText } from '../src/richtext';
import { frontSrc, sectionSrc, sourceAccess, type SourceSpan } from '../src/si/source-map';
import { SiPreview } from '../src/ui/si-preview';
import { applyPrintedChange, editKind, printedOf, shiftSpans } from '../src/si/preview-edit';

const ROOT = join(__dirname, 'fixtures', 'si-example');
const folder = (): MemoryFolder => {
  const f = new MemoryFolder('si-example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(ROOT, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(ROOT);
  return f;
};

let text = '', spans: SourceSpan[] = [], section = '', front = '';
const SECTION = sectionSrc('s-c1aa3466'), FRONT = frontSrc('general');
beforeAll(async () => {
  const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  const p = await SiProject.open(folder());
  const got = await compileSi(p, { contentsOf: () => null, sizeOf: () => null, facts: async (ms) => ms.map((m) => (m ? molFacts(RDKit, m) : null)) }, { kind: 'whole' });
  text = plainText(got.doc.runs);
  spans = got.sources;
  section = (await sourceAccess(p, SECTION)!.read())!;
  front = (await sourceAccess(p, FRONT)!.read())!;
}, 60000);

/** `raw`, the stored text of `src`, after each of `typed` is typed at the place `at` of the compiled text, written after each or all at once. */
function type(raw: string, src: string, at: number, typed: string[], each = true): string | null {
  let t = text, ss = spans, was = printedOf(t, ss, src).marked, out: string | null = raw;
  for (const [i, w] of typed.entries()) {
    expect(editKind(ss, at, at, w, t)).toEqual({ kind: 'field', src });
    ss = shiftSpans(ss, at, at, w.length, src);
    t = t.slice(0, at) + w + t.slice(at);
    at += w.length;
    if (!each && i < typed.length - 1) continue;
    const now = printedOf(t, ss, src).marked;
    out = out === null ? null : applyPrintedChange(out, was, now, true);
    was = now;
  }
  return out;
}
/** The place just before and just after the text the program writes between two stretches of `src`, the first after `words`. */
function label(src: string, words: string): [number, number] {
  const mine = spans.filter((s) => s.src === src);
  const k = mine.findIndex((s) => text.slice(s.start, s.end).endsWith(words));
  expect(k).toBeGreaterThanOrEqual(0);
  return [mine[k].end, mine[k + 1].start];
}

describe('typing in the Live Preview beside a mention', () => {
  const LINK = '**@{c-ad564675}**';
  it('just after its label goes after the mention', () => {
    const [, after] = label(SECTION, 'gives alcohol ');
    for (const each of [true, false]) {
      expect(type(section, SECTION, after, [',', ' as', ' drawn'], each)).toBe(section.replace(LINK, `${LINK}, as drawn`));
      expect(type(section, SECTION, after, ['\n'], each)).toBe(section.replace(LINK, `${LINK}\n`));
      // (a space there is already one after the label: the new one is on the side it was typed)
      expect(type(section, SECTION, after, [' '], each)).toBe(section.replace(LINK, `${LINK} `));
    }
    const [, table] = label(SECTION, ' (');
    expect(type(section, SECTION, table, [' and S2'])).toBe(section.replace('@{t-1ece4eb2}', '@{t-1ece4eb2} and S2'));
  });
  it('just before its label goes before the mention', () => {
    const [before] = label(SECTION, 'gives alcohol ');
    for (const each of [true, false]) {
      expect(type(section, SECTION, before, ['(', 'R', ')-'], each)).toBe(section.replace(`gives alcohol ${LINK}`, `gives alcohol (R)-${LINK}`));
      expect(type(section, SECTION, before, [' '], each)).toBe(section.replace(`gives alcohol ${LINK}`, `gives alcohol  ${LINK}`));
    }
  });
});

describe('typing in the Live Preview beside a citation', () => {
  it('goes on the side it was typed', () => {
    const cite = '@cite{r-3e32d107}';
    const [before, after] = label(FRONT, 'silica gel (40–63 µm).');
    expect(type(front, FRONT, after, [' See', ' below.'])).toBe(front.replace(cite, `${cite} See below.`));
    expect(type(front, FRONT, before, ['*'])).toBe(front.replace(cite, `\\*${cite}`));
  });
});

describe('text typed beside a label in the stored text', () => {
  const src = 's:s-1|content|@text';
  /** The printed text of `parts` of the field, with a label the program writes between each two. */
  const marked = (...parts: string[]): string => {
    let t = '';
    const ss: SourceSpan[] = [];
    parts.forEach((p, i) => { if (i) t += p.startsWith('\n') ? '\n1a' : '1a'; const q = p.replace(/^\n/, ''); ss.push({ start: t.length, end: t.length + q.length, src }); t += q; });
    return printedOf(t, ss, src).marked;
  };
  it('goes after a superscript citation, not into its superscript', () => {
    expect(applyPrintedChange('It rose.^{@cite{r-1}} Then', marked('It rose.', ' Then'), marked('It rose.', ' Now Then'), true)).toBe('It rose.^{@cite{r-1}} Now Then');
    expect(applyPrintedChange('It rose.^{@cite{r-1}} Then', marked('It rose.', ' Then'), marked('It rose.', 'X Then'), true)).toBe('It rose.^{@cite{r-1}}X Then');
  });
  it('stays in bold that goes on after the mention', () => {
    expect(applyPrintedChange('with **@{c-1} was** made', marked('with ', ' was made'), marked('with ', ', was made'), true)).toBe('with **@{c-1}, was** made');
  });
  it('goes after a mention at the start of a paragraph', () => {
    expect(applyPrintedChange('One.\n@{c-1} was', marked('One.', '\n was'), marked('One.', '\n, was'), true)).toBe('One.\n@{c-1}, was');
  });
  it('goes on its own side of each of two mentions', () => {
    const raw = 'a @{c-1} @{c-2} b', was = marked('a ', ' ', ' b');
    expect(applyPrintedChange(raw, was, marked('a ', '  ', ' b'), true)).toBe('a @{c-1}  @{c-2} b');
    expect(applyPrintedChange(raw, was, marked('a x', ' ', 'y b'), true)).toBe('a x@{c-1} @{c-2}y b');
    expect(applyPrintedChange(raw, was, marked('a ', 'x y', ' b'), true)).toBe('a @{c-1}x y@{c-2} b');
  });
  it('text deleted beside a label leaves the mention', () => {
    expect(applyPrintedChange('with @{c-1} was', marked('with ', ' was'), marked('with ', 'was'), true)).toBe('with @{c-1}was');
    expect(applyPrintedChange('with @{c-1} was', marked('with ', ' was'), marked('with', ' was'), true)).toBe('with@{c-1} was');
  });
});

describe('the cursor of the Live Preview', () => {
  it('stays on its side of a label when the preview is drawn again', () => {
    const pv = Object.create(SiPreview.prototype) as { placeOf(at: number): unknown; whereIs(p: unknown): number };
    Object.assign(pv, { spans, file: { ed: { text } } });
    const [before, after] = label(SECTION, 'gives alcohol ');
    const mine = spans.filter((s) => s.src === SECTION);
    for (const at of [after, before, after + 1, before - 1, mine[0].start, mine[mine.length - 1].end]) expect(pv.whereIs(pv.placeOf(at))).toBe(at);
    // (and at the start and end of each paragraph)
    for (const s of spans.filter((x) => x.src === FRONT)) expect([pv.whereIs(pv.placeOf(s.start)), pv.whereIs(pv.placeOf(s.end))]).toEqual([s.start, s.end]);
  });
});
