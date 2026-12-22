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
import { applyPrintedChange, applyToRaw, editKind, printedOf, shiftSpans, takeOut, type TakenOut } from '../src/si/preview-edit';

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
    expect(type(front, FRONT, after, [','])).toBe(front.replace(cite, `${cite},`));
    expect(type(front, FRONT, before, ['*'])).toBe(front.replace(cite, `\\*${cite}`));
  });
});

describe('text typed beside a label in the stored text', () => {
  const src = 's:s-1|content|@text';
  /** The printed text of `parts` of the field, with a label the program writes between each two (a ¶ before a part: it starts a paragraph with the label). */
  const marked = (...parts: string[]): string => {
    let t = '';
    const ss: SourceSpan[] = [];
    parts.forEach((p, i) => { if (i) t += p.startsWith('¶') ? '\n1a' : '1a'; const q = p.replace(/^¶/, ''); ss.push({ start: t.length, end: t.length + q.length, src }); t += q; });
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
    expect(applyPrintedChange('One.\n@{c-1} was', marked('One.', '¶ was'), marked('One.', '¶, was'), true)).toBe('One.\n@{c-1}, was');
  });
  it('goes on its own side of each of two mentions', () => {
    const raw = 'a @{c-1} @{c-2} b', was = marked('a ', ' ', ' b');
    expect(applyPrintedChange(raw, was, marked('a ', '  ', ' b'), true)).toBe('a @{c-1}  @{c-2} b');
    expect(applyPrintedChange(raw, was, marked('a x', ' ', 'y b'), true)).toBe('a x@{c-1} @{c-2}y b');
    expect(applyPrintedChange(raw, was, marked('a ', 'x y', ' b'), true)).toBe('a @{c-1}x y@{c-2} b');
  });
  it('goes after a mention followed by letters its id has too', () => {
    const raw = 'We used @{c-ad564675}-derived ester with @{c-1ece4eb2} here for 1--2 h.', was = ['We used ', '-derived ester with ', ' here for 1–2 h.'];
    for (const w of [',', '\n', '-', '-d']) expect(applyPrintedChange(raw, marked(...was), marked(was[0], w + was[1], was[2]), true)).toBe(raw.replace('-derived', `${w}-derived`));
    // (and a word there can be replaced)
    expect(applyToRaw(raw, was.join(''), 8, 16, '-based', true)).toBe(raw.replace('-derived', '-based'));
  });
  it('takes on no look of the number alone, and none that starts after it', () => {
    const was = marked('with ', ' was');
    for (const look of ['*', '**', '***', '__', '__**']) expect(applyPrintedChange(`with ${look}@{c-1}${look} was`, was, marked('with ', ', was'), true)).toBe(`with ${look}@{c-1}${look}, was`);
    expect(applyPrintedChange('**a**@{c-1}**b**', marked('a', 'b'), marked('a', 'Xb'), true)).toBe('**a**@{c-1}X**b**');
    // (a space typed before a space in italics)
    expect(applyPrintedChange('x @{c-1}* was*', marked('x ', ' was'), marked('x ', '  was'), true)).toBe('x @{c-1} * was*');
  });
  it('is saved on its side when a text between two labels is deleted in the same save', () => {
    expect(applyPrintedChange('a @{c-1} @{c-2} b', marked('a ', ' ', ' b'), marked('a ', 'x b'), true)).toBe('a @{c-1}@{c-2}x b');
    expect(applyPrintedChange('a @{c-1}b @{c-2}c @{c-3} d', marked('a ', 'b ', 'c ', ' d'), marked('aQ ', 'c ', ' d'), true)).toBe('aQ @{c-1}@{c-2}c @{c-3} d');
    expect(applyPrintedChange('a @{c-1} b @{c-3}.', marked('a ', ' b ', '.'), marked('a ', ', b '), true)).toBe('a @{c-1}, b @{c-3}');
  });
  it('a figure’s line kept with its own caption takes no text typed after a later label', () => {
    expect(applyToRaw('One.\n!table{t-1} @{c-9}\n!table{t-2} Cap', 'One.\nCap', 5, 5, 'X', true, true)).toBe('One.\n!table{t-1} @{c-9}\n!table{t-2} XCap');
  });
  it('text deleted on both sides of a label, in one save, leaves the mention', () => {
    // (Backspace before the label, then Delete after it: both touch the same place of the printed text)
    const took = takeOut(takeOut(undefined, 4, 5)!, 4, 5);
    expect(took).not.toBeNull();
    expect(applyPrintedChange('with @{c-1} was', marked('with ', ' was'), marked('with', 'was'), true, took)).toBe('with@{c-1}was');
  });
  /** `shown`: the printed text, the field's own words in « » (a label without them), with none for words all deleted, as shiftSpans leaves it. */
  const printed = (shown: string): string => {
    let t = '';
    const ss: SourceSpan[] = [];
    for (const [k, part] of shown.split(/[«»]/).entries()) { if (k % 2 && part) ss.push({ start: t.length, end: t.length + part.length, src }); t += part; }
    return printedOf(t, ss, src).marked;
  };
  /** `raw` once the words of `was` in [ ] are deleted: known as the one deletion they are (one stretch), and not. */
  const without = (raw: string, was: string): (string | null)[] => {
    const before = printed(was.replace(/[[\]]/g, '')), now = printed(was.replace(/\[[^\]]*\]/g, ''));
    let at = 0;
    const own = was.split(/[«»]/).filter((_x, k) => k % 2).join('').replace(/\n/g, ''), took: TakenOut[] = [];
    for (const [k, part] of own.split(/[[\]]/).entries()) { if (k % 2) took.push({ start: at, end: at + part.length }); at += part.length; }
    return [applyPrintedChange(raw, before, now, true), ...(took.length === 1 && !was.slice(0, was.indexOf('[')).includes('\n') ? [applyPrintedChange(raw, before, now, true, took[0])] : [])];
  };
  it('text deleted on both sides of a mention leaves the citation after it, at the end of its paragraph too', () => {
    expect(without('Compound @{c-1} @cite{r-1}\nNext.', '«Compound[ ]»2e«[ ]»[1]\n«Next.»'.replace('[1]', '1'))).toEqual(['Compound@{c-1}@cite{r-1}\nNext.']);
    expect(without('Compound @{c-1} @cite{r-1}.\nNext.', '«Compound[ ]»2e«[ ]»1«.»\n«Next.»')).toEqual(['Compound@{c-1}@cite{r-1}.\nNext.']);
  });
  it('the only words of a paragraph deleted leave its mention or citation, and the paragraph', () => {
    expect(without('See @{c-1}\nNext.', '«[See ]»2e\n«Next.»')).toEqual(['@{c-1}\nNext.', '@{c-1}\nNext.']);
    expect(applyPrintedChange('@{c-1} rose.\nNext.', printed('2e« rose.»\n«Next.»'), printed('2e\n«Next.»'), true, { start: 0, end: 6 })).toBe('@{c-1}\nNext.');
    // (selected on to the next paragraph's start, the two are joined, as before)
    expect(applyPrintedChange('@{c-1} rose.\nNext.', printed('2e« rose.»\n«Next.»'), printed('2e«Next.»'), true, { start: 0, end: 7 })).toBe('@{c-1}Next.');
    expect(without('Intro.\n@{c-1}.', '«Intro.»\n2e«[.]»')).toEqual(['Intro.\n@{c-1}']);
    expect(applyPrintedChange('Intro.\n@{c-1}.', printed('«Intro.»\n2e«.»'), printed('«Intro.»\n2e'), true, { start: 7, end: 8 })).toBe('Intro.\n@{c-1}');
    expect(applyPrintedChange('A.\nSee @{c-1}\nNext.', printed('«A.»\n«See »2e\n«Next.»'), printed('«A.»\n2e\n«Next.»'), true, { start: 3, end: 7 })).toBe('A.\n@{c-1}\nNext.');
    expect(applyPrintedChange('A.\nSee @{c-1}\nNext.', printed('«A.»\n«See »2e\n«Next.»'), printed('«A.»\n2e\n«Next.»'), true)).toBe('A.\n@{c-1}\nNext.');
    expect(applyPrintedChange('A.\nSee @{c-1}', printed('«A.»\n«See »2e'), printed('«A.»\n2e'), true, { start: 3, end: 7 })).toBe('A.\n@{c-1}');
    // (a paragraph with no mention goes with its words, as before)
    expect(applyPrintedChange('A.\nSee\nNext.', printed('«A.»\n«See»\n«Next.»'), printed('«A.»\n\n«Next.»'), true, { start: 3, end: 6 })).toBe('A.\nNext.');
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
