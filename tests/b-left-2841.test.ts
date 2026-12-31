// @vitest-environment jsdom
//
// Leftovers of merged fixes in spreadsheets, documents, SI Projects and mass spectra: rules read round the sheet's edge, replies, links,
// pictures of a gray print, 2D reports and the charge of an ion. Every sheet and text is made up here.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { docMode } from './doc-mode-harness';
import { checkDocument } from '../src/accessibility';
import { parseAdduct } from '../src/chem/hrms';
import { resonanceOf } from '../src/chem/resonance';
import { checkAttempt } from '../src/chem/resonance-check';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { setReviewAuthor } from '../src/document/revisions';
import { newCondFormat } from '../src/sheet/conditional';
import { MAX_ROWS } from '../src/sheet/refs';
import { Doc, type Atom, type Bond } from '../src/model';
import { adductDisplay, parseAdduct as adductOfSi } from '../src/si/chem';
import { allWarnings } from '../src/si/checks';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, valuesOf } from '../src/si/project';
import { chargeRuns } from '../src/si/format';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { graySvgUrl } from '../src/ui/print-pictures';

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => stubBrowser());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); setReviewAuthor(''); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const formulas = (s: Sheet) => s.condFormats.map((f) => [f.ranges.map((x) => [x.r1, x.r2]), (f.rule as unknown as { formula: string }).formula]);

describe('a rule that reads the cell above, written for the first row', () => {
  const ruled = (names: string[], on: number, formula: string) => {
    const wb = new Workbook(names), s = wb.sheets[on];
    wb.edit('Rule', () => s.setCondFormats([newCondFormat([R(0, 0, 99, 0)], { kind: 'formula', formula } as never)]));
    return { wb, s };
  };
  it('still reads the cell above after rows go in or out', () => {
    // (=A1048576 for A1: A2 reads A1; no source needed: 1048576 is the number of a sheet's last row)
    const { wb, s } = ruled(['Sheet1'], 0, '=A1<>A1048576');
    wb.edit('Insert', () => s.insertRows(5, 1));
    expect(formulas(s)).toEqual([[[[0, 100]], '=A1<>A1048576']]);
    wb.edit('Delete', () => s.deleteRows(8, 3));
    expect(formulas(s)).toEqual([[[[0, 97]], '=A1<>A1048576']]);
    expect(MAX_ROWS).toBe(1_048_576);
    // (also with the change at either end of the list, and for the cell above together with its own)
    for (const change of [(x: Sheet) => x.insertRows(99, 1), (x: Sheet) => x.deleteRows(98, 1), (x: Sheet) => x.deleteRows(95, 4), (x: Sheet) => x.deleteRows(0, 3), (x: Sheet) => x.insertRows(0, 2)]) {
      const t = ruled(['Sheet1'], 0, '=A1<>A1048576');
      t.wb.edit('Change', () => change(t.s));
      const [[ranges, f]] = formulas(t.s) as unknown as [number[][], string][], first = ranges[0][0] + 1;
      expect(f).toBe(`=A${first}<>A${first === 1 ? 1048576 : first - 1}`);
    }
    const both = ruled(['Sheet1'], 0, '=SUM(A1048576:A1)>0');
    both.wb.edit('Insert', () => both.s.insertRows(5, 1));
    expect(formulas(both.s)[0][1]).toBe('=SUM(A1048576:A1)>0');
    both.wb.edit('Delete', () => both.s.deleteRows(0, 1));
    expect(formulas(both.s)).toEqual([[[[0, 99]], '=SUM(A1048576:A1)>0']]);
    both.wb.edit('Delete', () => both.s.deleteRows(0, 3));
    expect(formulas(both.s)).toEqual([[[[0, 96]], '=SUM(A1048576:A1)>0']]);
  });
  it('and where it reads another sheet', () => {
    const { wb, s } = ruled(['Data', 'Other'], 1, '=Data!A1048576>0');
    wb.edit('Insert', () => wb.sheets[0].insertRows(5, 2));
    // (rows 1 to 6 read rows up to 5, the ones after them two rows further down)
    expect(formulas(s).some(([, f]) => String(f).includes('#REF!'))).toBe(false);
    const reading = (r: number) => { const [ranges, f] = formulas(s).find(([x]) => (x as number[][]).some(([a, b]) => a <= r && r <= b))! as [number[][], string]; return (Number(/A(\d+)/.exec(f)![1]) - 1 + r - ranges[0][0]) % MAX_ROWS; };
    expect([1, 5, 6, 99].map(reading)).toEqual([0, 4, 7, 100]);
  });
});

describe('a comment’s reply that waits for a name', () => {
  it('goes to its comment, not to a copy of it that a sort put in its place', async () => {
    let answer = (_: boolean): void => {};
    const o = rig(['Sheet1'], { askName: () => new Promise<boolean>((done) => { answer = done; }) }), s = o.wb.sheet;
    const note = () => ({ kind: 'comment', author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Check' }) as never;
    o.wb.edit('Fill', () => [['b', 2], ['a', 1]].forEach((row, r) => row.forEach((x, c) => s.setInput(r, c, String(x)))));
    o.wb.edit('Notes', () => { s.setNote(0, 0, note()); s.setNote(1, 0, note()); });
    const sent = o.priv.notes.actions(s, 0, 0).reply('Yes');
    o.wb.edit('Sort', () => s.sort(R(0, 0, 1, 1), [{ col: 1 }]));
    setReviewAuthor('Researcher');
    answer(true);
    await sent;
    expect([0, 1].map((r) => [s.value(r, 0), s.noteAt(r, 0)?.replies?.map((x) => x.text) ?? []])).toEqual([['a', []], ['b', ['Yes']]]);
  });
});

describe('grayscale printing', () => {
  it('finds a picture after a text with a bracket in it, whatever follows the text', async () => {
    const svg = (rest: string) => `<svg xmlns="http://www.w3.org/2000/svg"><style>rect { --caption: "image("${rest}; background: url("data:image/png;base64,AAAA") }</style><rect/></svg>`;
    const gray = async (rest: string) => decodeURIComponent(await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(svg(rest))}`, async (u) => `${u}GRAY`));
    for (const rest of [' !important', ' attr(x)', ' /* c */']) expect((await gray(rest)).split('GRAY'), rest).toHaveLength(2);
  });
});

describe('the charge of an ion', () => {
  it('is shown as one number and sign in SI Project', () => {
    for (const [typed, plain] of [['[M+2H]⁺⁺', '[M+2H]2+'], ['[M-2H]--', '[M-2H]2-'], ['[M+H]＋', '[M+H]+']]) {
      expect(adductDisplay(typed), typed).toBe(adductDisplay(plain));
      expect(chargeRuns(typed), typed).toEqual(chargeRuns(plain));
    }
  });
  it('is read from two signs, and from a sign typed full width', () => {
    // (no source needed: how the text is read, not a mass)
    const z = (t: string) => parseAdduct(t).z;
    expect([z('[M+2H]++'), z('[M+2H]⁺⁺'), z('[M-2H]--'), z('[M+H]＋'), z('[M－H]－')]).toEqual([2, 2, -2, 1, -1]);
    const si = (t: string) => adductOfSi(t).z;
    expect([si('[M+2H]++'), si('[M-2H]--'), si('[M+H]＋')]).toEqual([si('[M+2H]2+'), si('[M-2H]2-'), si('[M+H]+')]);
    for (const t of ['[M+H]+-', '[M+H]+++++']) expect(() => z(t), t).toThrow();
  });
});

describe('the accessibility check', () => {
  it('names a heading by the page number it shows', () => {
    const t = { ...newDocument(), runs: [{ text: 'Page ' }, objectRun(1, {}), { text: '\nEnd' }], paras: [{ style: 'Heading2' }, {}], objects: { 1: { kind: 'field', field: 'page' } } } as unknown as DocText;
    const said = (checkDocument as unknown as (...a: unknown[]) => { rule: string; what: string }[])(t, '#ffffff', undefined, () => new Map([[1, '7']]));
    expect(JSON.stringify(said.filter((x) => x.rule === 'heading-order'))).toContain('Page 7');
  });
});

describe('a link under the mouse', () => {
  const LINK = 'https://example.org/a';
  it('is not offered on the space beside it', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'See ' }, { text: 'this page', link: LINK }, { text: ' for more' }], paras: [{}] });
    const v = (dm as unknown as { view: { setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number }; scroller: HTMLElement } }).view;
    v.setZoom(1);
    const line = f.layout().text.lines[0];
    /** Whether the menu at `x` on the line has the link's commands. */
    const offered = (x: number) => {
      document.querySelectorAll('[role="menu"]').forEach((m) => m.remove());
      const s = v.toScreen(x, line.y - 2);
      v.scroller.dispatchEvent(new MouseEvent('contextmenu', { clientX: s.x, clientY: s.y, button: 2, bubbles: true, cancelable: true }));
      const items = [...document.querySelectorAll('[role="menuitem"]')].map((x) => x.textContent ?? '');
      expect(items.length).toBeGreaterThan(0);
      return items.some((x) => /Remove (?:Hyperlink|Link)/.test(x));
    };
    // (the t of this, the space before it nearer to the link, and the one after it nearer to the link)
    const [before, link, after] = line.pieces;
    // (on its first letter, and on the half of the space before it and of the one after it that is nearer to it)
    expect([link.x + 2, link.x - 1, after.x + 1].map(offered)).toEqual([true, false, false]);
    // (and past the end of a line that ends with a link)
    const { dm: dm2, f: f2 } = await docMode({ runs: [{ text: 'See ' }, { text: 'this page', link: LINK }], paras: [{}] });
    const v2 = (dm2 as unknown as { view: typeof v }).view;
    v2.setZoom(1);
    const last = f2.layout().text.lines[0], end = last.pieces[1];
    v.scroller = v2.scroller; v.toScreen = (x, y) => v2.toScreen(x, y);
    expect([end.x + end.w - 2, end.x + end.w + 60].map(offered)).toEqual([true, false]);
    expect([before.text, link.text, after.text]).toEqual(['See ', 'this page', ' for more']);
  });
});

describe('Practice Resonance Structures', () => {
  const allyl = (more: Partial<Atom> = {}, display: Bond['display'] = 'solid'): Doc => {
    const d = new Doc(), L = d.style.bondLength;
    d.edit('Draw', () => {
      const [a, b, c, x] = ([[0, 0, 0], [1, 0.5, 0], [2, 0, 1], [3, 0.5, 0]] as const).map(([u, v, q], i) => d.addAtom(200 + u * L, 200 + v * L, 6, i === 2 ? { charge: q, ...more } : {}).id);
      d.addBond(a, b, 2); d.addBond(b, c, 1); d.addBond(c, x, 1, display);
    });
    return d;
  };
  it('says what it can’t read of a carbene or an atom with a dative bond, not that its bonds and charge are wrong', () => {
    // (the 1-methylallyl cation; the attempts are drawn wrong on purpose)
    const from = allyl(), r = resonanceOf(from, from.atoms.keys());
    if (typeof r === 'string') throw new Error(r);
    const said = (to: Doc) => checkAttempt(r, to, new Map([...from.atoms.keys()].map((id, k) => [id, [...to.atoms.keys()][k]]))).text;
    expect(said(allyl({ charge: 0, radical: 'triplet' }))).toContain('two unpaired electrons');
    expect(said(allyl({ charge: 0, radical: 'triplet' }))).not.toContain('Draw them as a lone pair');
    expect(said(allyl({}, 'dative'))).toContain('dative or ionic bond');
  });
});

describe('the report of a 2D spectrum', () => {
  it('is not checked as a ¹H spectrum’s', async () => {
    const p = await SiProject.create(new MemoryFolder('Example'), 'Example'), sec = await p.addSection('data', 'Data'), c = await p.addCompound(sec.id, undefined, 'Example');
    const said = (nucleus: string, text: string) => {
      valuesOf(c).nmr = [{ id: 'r-1', nucleus, label: '', text }, { id: 'r-2', nucleus: '13C', label: '', text: '13C NMR (101 MHz, CDCl3) δ 133.0.' }];
      return allWarnings(p, c, p.idReport(), null as never).map((w) => w.check).filter((x) => x === 'impurity' || x === 'frequency');
    };
    // (δ 7.26 is where CHCl3 is in CDCl3: Fulmer et al., Organometallics 2010, 29, 2176; and 13C at 101 MHz is not with 1H at 600 MHz)
    expect(said('1H', '1H NMR (600 MHz, CDCl3) δ 7.26 (s, 1H).').sort()).toEqual(['frequency', 'impurity']);
    for (const kind of ['1H EXSY', '1H-13C HSQC-DEPT', '1H-13C edited HSQC (DEPT)']) expect(said(kind, `${kind} (600 MHz, CDCl3) δ 7.26 (s, 1H).`), kind).toEqual([]);
    expect(said('1H-13C HSQC', '1H-13C HSQC (600 MHz, CDCl3) δ 7.26 (s, 1H).')).toEqual([]);
  });
});
