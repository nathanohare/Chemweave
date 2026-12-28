// @vitest-environment jsdom
//
// Excel's wildcards (* any run of characters, ? any one, ~ before either for the character itself)
// with many stars must not freeze recalculation or Find and Replace: one [\s\S]* per * made the
// regex engine try every way of sharing the text between the stars, so "*********x" against 35
// characters took seconds and "***************x" minutes. Wildcards as Microsoft documents them:
// "Using wildcard characters in searches" and "COUNTIF function" (support.microsoft.com): "The
// question mark matches any single character; the asterisk matches any sequence of characters. If
// you want to find an actual question mark or asterisk, type a tilde (~) in front of the
// character." The same page gives 255 characters as the longest criterion COUNTIF takes.
//
// The timing tests use 9 to 11 stars: the old patterns needed seconds for these (so the tests fail
// rather than hang without the fix), and the new ones a millisecond or so.

import { describe, it, expect } from 'vitest';
import { criterion, wildcardFinder, wildcardRegex, MAX_WILDCARD_STARS, WildcardTooLong } from '../src/sheet/fn-criteria';
import { criterionTest, findCells, findPattern, replaceCell, replaceIn } from '../src/sheet/data-tools';
import { Workbook } from '../src/sheet/workbook';
import { SheetData } from '../src/ui/sheet-data-ui';
import type { SheetView } from '../src/ui/sheet-view';

function calc(formulas: string[], cells: Record<string, string> = {}) {
  const wb = new Workbook(['Sheet1']);
  const s = wb.sheets[0];
  wb.edit('t', () => {
    for (const [ref, v] of Object.entries(cells)) s.setInput(Number(ref.slice(1)) - 1, ref.charCodeAt(0) - 65, v);
    formulas.forEach((f, i) => s.setInput(i, 5, f));
  });
  return formulas.map((_, i) => s.value(i, 5));
}
const code = (v: unknown) => (v as { code?: string }).code ?? v;

/** Milliseconds a function takes. */
function timed(fn: () => void): number {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
}

const SLOW = 1000;
const text = 'a'.repeat(35);
const stars9x = '*'.repeat(9) + 'x'; // old: about 3 s on 35 characters
const starA10b = '*a'.repeat(10) + 'b'; // old: about 1.5 s whole-text, 4 s found anywhere
const starA11b = '*a'.repeat(11) + 'b'; // old: about 3 s whole-text

/**
 * The pattern read as tokens: '*', '?', or '=' and the character itself. A hand-written
 * backtracking matcher over them is the reference for where a match starts and ends.
 */
function tokens(p: string): string[] {
  const toks: string[] = [];
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '~' && i + 1 < p.length && '*?~'.includes(p[i + 1])) toks.push('=' + p[++i]);
    else toks.push(p[i] === '*' || p[i] === '?' ? p[i] : '=' + p[i]);
  }
  return toks;
}

/**
 * Where a match of toks[k..] starting at text position i ends, trying each * as long as it can
 * (greedy) or as short (lazy) first, as a backtracking engine does; −1 when none. Ignores case.
 */
function matchEnd(toks: string[], t: string, k: number, i: number, greedy: boolean, whole: boolean): number {
  if (k === toks.length) return !whole || i === t.length ? i : -1;
  const tok = toks[k];
  if (tok === '*') {
    if (greedy) { for (let j = t.length; j >= i; j--) { const e = matchEnd(toks, t, k + 1, j, greedy, whole); if (e >= 0) return e; } }
    else for (let j = i; j <= t.length; j++) { const e = matchEnd(toks, t, k + 1, j, greedy, whole); if (e >= 0) return e; }
    return -1;
  }
  if (i >= t.length) return -1;
  if (tok !== '?' && tok.slice(1).toLowerCase() !== t[i].toLowerCase()) return -1;
  return matchEnd(toks, t, k + 1, i + 1, greedy, whole);
}

/** The whole text matches the pattern. */
const refWhole = (p: string, t: string) => matchEnd(tokens(p), t, 0, 0, false, true) >= 0;

/** Where the pattern is first found in the text (as SEARCH counts, from 0), or undefined. */
function refIndex(p: string, t: string): number | undefined {
  const toks = tokens(p);
  for (let i = 0; i <= t.length; i++) if (matchEnd(toks, t, 0, i, false, false) >= 0) return i;
  return undefined;
}

/** Replace All as Find and Replace does it: each * as long as it can; an empty match is no hit. */
function refReplace(p: string, t: string, by: string): string {
  const toks = tokens(p);
  let out = '', last = 0, pos = 0;
  while (pos <= t.length) {
    let i = pos, e = -1;
    for (; i <= t.length; i++) if ((e = matchEnd(toks, t, 0, i, true, false)) >= 0) break;
    if (e < 0) break;
    out += t.slice(last, i) + (e === i && t !== '' ? '' : by);
    last = e;
    pos = e === i ? e + 1 : e;
  }
  return out + t.slice(last);
}

// a fixed pseudo-random sequence, so the cases are the same on every run
let seed = 12345;
const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const pick = (chars: string, len: number) => Array.from({ length: len }, () => chars[rand(chars.length)]).join('');

describe('wildcards with many stars', () => {
  it('answers at once for criteria, lookups and SEARCH', () => {
    const ms = timed(() => {
      expect(wildcardRegex(stars9x).test(text)).toBe(false);
      expect(wildcardRegex(starA11b).test(text)).toBe(false);
      expect(wildcardRegex(starA10b, false).exec(text)).toBeNull();
      expect(criterion(stars9x)(text)).toBe(false);
      expect(criterion('<>' + '*?'.repeat(9) + 'x')(text)).toBe(true);
    });
    expect(ms).toBeLessThan(SLOW);
  });

  it('answers at once for Find and Replace and Advanced Filter', () => {
    const ms = timed(() => {
      expect(findPattern({ text: stars9x, whole: true }).test(text)).toBe(false);
      expect(findPattern({ text: starA10b }).test(text)).toBe(false);
      expect(replaceIn(text, { text: starA10b }, 'z')).toBe(text);
      expect(criterionTest('=' + stars9x)(text, text)).toBe(false);
    });
    expect(ms).toBeLessThan(SLOW);
  });

  it('COUNTIF answers at once, and still counts a text that a pattern of many stars matches', () => {
    let got: unknown[] = [];
    const ms = timed(() => { got = calc([`=COUNTIF(A1,"${stars9x}")`, `=COUNTIF(A1,"${starA11b}")`, `=COUNTIF(A1,"${'*'.repeat(9)}a")`, `=COUNTIF(A1,"${'*a'.repeat(9)}")`], { A1: text }); });
    expect(got).toEqual([0, 0, 1, 1]);
    expect(ms).toBeLessThan(SLOW);
  });

  it('SEARCH answers at once, and gives the place', () => {
    let got: unknown[] = [];
    const ms = timed(() => { got = calc([`=SEARCH("${starA10b}","${text}")`, `=SEARCH("c${'*'.repeat(9)}a","xxc${text}")`]); });
    expect(code(got[0])).toBe('#VALUE!');
    expect(got[1]).toBe(3);
    expect(ms).toBeLessThan(SLOW);
  });

  it('MATCH with wildcards answers at once', () => {
    let got: unknown[] = [];
    const ms = timed(() => { got = calc([`=MATCH("${starA11b}",A1:A2,0)`, `=MATCH("${stars9x}",A1:A2,0)`, `=MATCH("${'*'.repeat(9)}a",A1:A2,0)`], { A1: text, A2: 'b' }); });
    expect(code(got[0])).toBe('#N/A');
    expect(code(got[1])).toBe('#N/A');
    expect(got[2]).toBe(1);
    expect(ms).toBeLessThan(SLOW);
  });
});

// A cell holds at most 32,767 characters (Microsoft Support, "Excel specifications and limits").
// Looking for a pattern with a * anywhere in such a cell tried every starting place, each running
// to the end of the text: about half a second a cell for "a*b" in 32,767 a's, so Find, Replace All
// or SEARCH over a few such cells took seconds. Each check below has 8 cells: seconds before, a
// few milliseconds now.
describe('a pattern with a * in long cells', () => {
  const long = 'a'.repeat(32767);
  const CELLS = 8;
  function sheet() {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('t', () => { for (let r = 0; r < CELLS; r++) s.setInput(r, 0, r === CELLS - 1 ? long.slice(1) + 'b' : long); });
    return s;
  }

  it('Find answers at once', () => {
    const s = sheet();
    let hits: { r: number; c: number }[] = [];
    const ms = timed(() => { hits = findCells(s, { text: 'a*b' }); });
    expect(hits).toEqual([{ r: CELLS - 1, c: 0 }]);
    expect(ms).toBeLessThan(SLOW);
  });

  it('Replace All answers at once, and replaces as before', () => {
    const s = sheet();
    let changed: boolean[] = [];
    const ms = timed(() => { changed = Array.from({ length: CELLS }, (_, r) => replaceCell(s, r, 0, { text: 'a*b' }, 'x')); });
    expect(changed).toEqual([...Array(CELLS - 1).fill(false), true]);
    expect(s.cell(CELLS - 1, 0)?.input).toBe('x');
    const t = timed(() => { for (let r = 0; r < CELLS; r++) expect(replaceIn(long, { text: 'b*a' }, 'x')).toBe(long); });
    expect(t).toBeLessThan(SLOW);
    // a match in the middle of a long text: the start is found at once, and Replace takes the * to
    // the last b (a regex trying each later starting place after it took about a second a cell)
    const mid = 'a'.repeat(32000) + 'b' + 'a'.repeat(32000);
    let out = '';
    const u = timed(() => { for (let r = 0; r < CELLS; r++) out = replaceIn(mid, { text: 'a*b' }, 'x'); });
    expect(out).toBe('x' + 'a'.repeat(32000));
    expect(u).toBeLessThan(SLOW);
    expect(ms).toBeLessThan(SLOW);
  });

  it('SEARCH answers at once, and gives the place', () => {
    let got: unknown[] = [];
    const formulas = Array.from({ length: CELLS }, (_, i) => (i === 0 ? '=SEARCH("a?*b",A1,3)' : '=SEARCH("a*b",A2)'));
    const ms = timed(() => { got = calc(formulas, { A1: long.slice(1) + 'b', A2: long }); });
    expect(got[0]).toBe(3);
    for (const v of got.slice(1)) expect(code(v)).toBe('#VALUE!');
    expect(ms).toBeLessThan(SLOW);
  });

  it('finds the same place and end as the plain reading', () => {
    expect(wildcardFinder('b*a?').find('xxbyyaz')).toEqual({ index: 2, end: 7 });
    expect(wildcardFinder('b*a', { greedy: true }).find('bab a')).toEqual({ index: 0, end: 5 });
    expect(wildcardFinder('b*a').find('bab a', 1)).toEqual({ index: 2, end: 5 });
    expect(wildcardFinder('B*A', { matchCase: true }).find('bab a')).toBeNull();
    expect(wildcardFinder('ab').find('xaBy')).toEqual({ index: 1, end: 3 });
  });
});

describe('wildcards still match as before', () => {
  // every pattern of up to 5 of a b * ? ~, on every text of up to 4 of a b A B * ? ~ (fewer for the slow checks)
  const words = (alphabet: string, max: number) => {
    const out: string[] = [''];
    for (let len = 1; len <= max; len++) for (const w of out.filter((x) => x.length === len - 1)) for (const c of alphabet) out.push(w + c);
    return out;
  };
  const patterns = words('ab*?~', 5).filter((p) => p !== '');
  // (every pair is tried: a few seconds here, more on a busy CI runner, past the 5-second default)
  const texts = words('aAb*?~', 3).concat(['abab', 'AbbA', 'a*b?', '~~a', 'baab']);

  it('matches the same whole texts as the plain reading, on every short pattern and text', () => {
    for (const p of patterns) {
      const re = wildcardRegex(p);
      const fp = findPattern({ text: p, whole: true });
      for (const t of texts) {
        const want = refWhole(p, t);
        if (re.test(t) !== want || fp.test(t) !== want) throw new Error(`pattern ${JSON.stringify(p)} on ${JSON.stringify(t)}: want ${want}`);
      }
    }
  }, 30_000);

  // (every short pattern on every short text: about 3.5 s on a fast computer, so its own time limit)
  it('finds the same place anywhere in the text, on every short pattern and text', () => {
    for (const p of patterns) {
      const re = wildcardRegex(p, false);
      const fp = findPattern({ text: p });
      for (const t of texts) {
        const want = refIndex(p, t);
        if (re.exec(t)?.index !== want || fp.test(t) !== (want !== undefined)) throw new Error(`pattern ${JSON.stringify(p)} in ${JSON.stringify(t)}: want ${want}`);
        // and wildcardFinder (SEARCH, Find, Replace) at the same place, ending where each * taken
        // as short (lazy) or as long (greedy) as it can ends
        const lazy = wildcardFinder(p).find(t), greedy = wildcardFinder(p, { greedy: true }).find(t);
        const toks = tokens(p);
        const lazyEnd = want === undefined ? undefined : matchEnd(toks, t, 0, want, false, false);
        const greedyEnd = want === undefined ? undefined : matchEnd(toks, t, 0, want, true, false);
        if (lazy?.index !== want || greedy?.index !== want || lazy?.end !== lazyEnd || greedy?.end !== greedyEnd) {
          throw new Error(`wildcardFinder ${JSON.stringify(p)} in ${JSON.stringify(t)}: want ${want}..${lazyEnd} (lazy), ..${greedyEnd} (greedy)`);
        }
      }
    }
  }, 30_000);

  it('replaces the same characters as before, on random patterns and texts', () => {
    for (let n = 0; n < 3000; n++) {
      const p = pick('ab*?~', 1 + rand(7));
      const t = pick('abAB~', rand(10));
      expect(replaceIn(t, { text: p }, '#'), `${p} in ${t}`).toBe(refReplace(p, t, '#'));
    }
    // Replace takes * greedily, so "Pd*" on Pd(OAc)2 is the whole text
    expect(replaceIn('Pd(OAc)2', { text: 'Pd*' }, 'Ni')).toBe('Ni');
    expect(replaceIn('xaybzb', { text: 'a*b' }, '#')).toBe('x#');
  });
});

describe('a pattern with too many stars', () => {
  const many = '*a'.repeat(MAX_WILDCARD_STARS + 1);
  const most = '*a'.repeat(MAX_WILDCARD_STARS);

  it('is refused with a clear error, and one at the limit still matches', () => {
    expect(() => wildcardRegex(many)).toThrow(WildcardTooLong);
    expect(() => findPattern({ text: many })).toThrow(/too many \* wildcards/);
    expect(wildcardRegex(most).test('a'.repeat(MAX_WILDCARD_STARS))).toBe(true);
    expect(findPattern({ text: most }).test('b'.repeat(MAX_WILDCARD_STARS))).toBe(false);
    // runs of * count once
    expect(wildcardRegex('**a'.repeat(MAX_WILDCARD_STARS)).test('a'.repeat(MAX_WILDCARD_STARS))).toBe(true);
  });

  it('gives #VALUE! in a formula', () => {
    const [n] = calc([`=COUNTIF(A1,"${many}")`], { A1: 'a' });
    expect(code(n)).toBe('#VALUE!');
  });

  it('matches no cell in an AutoFilter', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, 'Name'); s.setInput(1, 0, 'a'.repeat(300)); });
    expect(s.passes(1, 0, { kind: 'compare', op: '=', value: many })).toBe(false);
    expect(s.passes(1, 0, { kind: 'compare', op: '<>', value: many })).toBe(true);
  });

  it('says so in Find and Replace instead of failing', () => {
    HTMLDialogElement.prototype.show ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    const wb = new Workbook(['Sheet1']);
    wb.edit('data', () => wb.sheet.setInput(0, 0, 'ethanol'));
    const view = {
      wb, get sheet() { return this.wb.sheet; }, sel: { active: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 0 } }, areas() { return [this.sel.range]; },
      commitEdit() {}, refresh() {}, focus() {}, place: () => undefined,
    };
    const ui = new SheetData({ view: view as unknown as SheetView, edit() {}, flash() {}, table: () => null, goTo() {}, pasteSpecial() {} });
    ui.findReplace(true);
    const d = document.querySelector<HTMLDialogElement>('dialog.sd-find')!;
    const [what, by] = [...d.querySelectorAll<HTMLInputElement>('input[type=text], input:not([type])')];
    what.value = many; by.value = 'x';
    const status = () => d.querySelector('.sd-find-status')?.textContent ?? '';
    expect(() => [...d.querySelectorAll('button')].find((b) => b.textContent === 'Replace All')!.click()).not.toThrow();
    expect(status()).toContain('too many * wildcards');
    expect(wb.sheet.cell(0, 0)?.input).toBe('ethanol');
    expect(wb.undoList.length).toBe(1);
    document.body.replaceChildren();
  });
});
