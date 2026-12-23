// @vitest-environment jsdom
//
// Ink, Convert Ink with AI, ion charges in converted text and labels, and cropped equations in exports.

import { describe, it, expect, vi } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { newDocument, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { addInk, inkObjectLook, inkOnPages, isInkObject, ontoPage, recolorInk, type InkObject } from '../src/document/ink-objects';
import { ownObject } from '../src/document/own-clip';
import { recolorSheetInk, sheetInkLook, sheetInkOf, type SheetInk } from '../src/sheet/sheet-ink';
import { Workbook } from '../src/sheet/workbook';
import { readDocx, writeDocx } from '../src/io/docx';
import { readOdt, writeOdt } from '../src/io/odt';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { defaultInkLooks, inkShape, isHandwriting, type InkPen, type Stroke } from '../src/design/ink';
import { PageInk, type InkPens, type PageInkHost } from '../src/ui/page-ink';
import { arrowLine, inkMarks, type InkLine } from '../src/ai/ink-read';
import { drawThings, unsureCharges, type InkThing } from '../src/ai/ink-draw';
import { parseAnswer } from '../src/ai/assistant';
import { chemRuns, findIssues, typingFormats } from '../src/text/chemtext';
import { formatChemistry } from '../src/si/format';
import { textRuns } from '../src/chem/arrow-text';
import { plainMeasure } from '../src/chem/reaction';
import { shapeMathPicture, shapeMathSize } from '../src/deck/equation';
import { fromDataUrl } from '../src/render/images';
import { Renderer } from '../src/render/renderer';
import { docMode } from './doc-mode-harness';

const STROKE: Stroke = { tool: 'pen', color: '#e53935', width: 2, pts: [{ x: 200, y: 180 }, { x: 260, y: 200 }] };
const lay = (t: DocText) => new DocLayouter({ measure: (s, size) => s.length * size * 0.5, drawingSize: () => ({ w: 200, h: 100 }) }).layout(t);
const start = (): DocText => ({ ...newDocument(), runs: [{ text: 'Some text', size: 12 }] }) as DocText;

describe('the pen ink was drawn with', () => {
  // see-through pen ink, highlighter ink with nothing seen through it, and one of each as usual
  const strokes: Stroke[] = [{ ...STROKE, transparency: 0.4 }, { ...STROKE, tool: 'highlighter', width: 12, transparency: 0 }, STROKE, { ...STROKE, tool: 'highlighter', width: 8, transparency: 0.5 }]
    .map((s, i) => ({ ...s, pts: s.pts.map((p) => ({ x: p.x, y: p.y + i * 60 })) }) as Stroke);
  const want: [InkPen, number, number][] = [['pen', 0.4, 2], ['highlighter', 0, 12], ['pen', 0, 2], ['highlighter', 0.5, 8]];
  const sorted = (l: { pen: InkPen; look: { transparency: number; width: number } }[]) => l.map((x) => [x.pen, x.look.transparency, x.look.width] as const).sort((a, b) => a[2] - b[2] || a[1] - b[1]);
  const wanted = [...want].sort((a, b) => a[2] - b[2] || a[1] - b[1]);
  const made = () => addInk({ t: start(), anchor: 0, focus: 0 }, lay(start()), ...strokes)!.t;
  const inks = (t: DocText) => Object.values(t.objects).filter(isInkObject) as InkObject[];

  it('is kept on a document\'s pages, in .docx and .odt files and on the clipboard', async () => {
    const t = made();
    expect(sorted(inks(t).map(inkObjectLook))).toEqual(wanted);
    const bytes = await writeDocx(t, { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }) });
    expect(sorted(inks((await readDocx(bytes)).doc).map(inkObjectLook))).toEqual(wanted);
    expect(sorted(inks(readOdt(await writeOdt(t)).doc).map(inkObjectLook))).toEqual(wanted);
    expect(sorted(inks(t).map((o) => inkObjectLook(ownObject(JSON.parse(JSON.stringify(o)))! as InkObject)))).toEqual(wanted);
  });
  it('stays when its transparency is changed', () => {
    const t = made(), ids = Object.keys(t.objects).map(Number);
    for (const clear of [0.7, 0]) expect(inks(recolorInk(t, ids, { transparency: clear })).map((o) => inkObjectLook(o).pen)).toEqual(want.map(([p]) => p));
    // (and back to its usual look, it is as it was)
    const [pen] = inks(t).filter((o) => inkObjectLook(o).pen === 'pen' && !o.clear), id = ids.find((i) => t.objects[i] === pen)!;
    expect(recolorInk(recolorInk(t, [id], { transparency: 0.3 }), [id], { transparency: 0 }).objects[id]).toEqual(pen);
  });
  it('is kept on a sheet and in .xlsx files', async () => {
    const at = (x: number, y: number) => ({ row: Math.floor(y / 20), col: Math.floor(x / 64), dx: x % 64, dy: y % 20 }) as SheetInk['at'];
    const list = strokes.map((s) => sheetInkOf(s, at)!), book = new Workbook();
    book.sheets[0].objects = list;
    const got = (await readXlsx(await writeXlsx(book, {} as never))).book.sheets[0].objects as SheetInk[];
    expect(sorted(got.map(sheetInkLook))).toEqual(wanted);
    expect(sheetInkLook(recolorSheetInk(list[2], { transparency: 0.5 }, () => list[2].at)).pen).toBe('pen');
  });
  it('makes a renamed line handwriting still, and never a crystal structure\'s line', () => {
    const s = { id: 1, ...inkShape(STROKE)! } as Shape;
    expect([isHandwriting(s), isHandwriting({ ...s, name: 'Product' }), isHandwriting({ ...s, name: 'Bond' }), isHandwriting({ ...s, name: 'Highlighter ink' })]).toEqual([true, true, false, false]);
  });
});

describe('the Menu key with ink selected', () => {
  const setup = () => {
    const root = document.createElement('div'), el = document.createElement('div'), field = document.createElement('textarea');
    field.className = 'doc-input';
    root.append(el, field);
    document.body.append(root);
    Object.defineProperties(el, { clientWidth: { value: 500 }, clientHeight: { value: 500 } });
    const menu = vi.fn();
    const host = { el, ready: () => true, begin: vi.fn(), on: () => true, toPage: (x: number, y: number) => ({ x, y }), toClient: (p: object) => p, scale: () => 1, lines: () => [{ id: 1, width: 2, pts: [{ x: 10, y: 10 }, { x: 60, y: 40 }] }], page: () => el, waiting: () => false, lookOf: () => null };
    const ink = new PageInk(host as unknown as PageInkHost, { tool: () => 'lasso', always: () => null, look: (p: InkPen) => defaultInkLooks()[p], stop: vi.fn(), changed: vi.fn(), menu } as unknown as InkPens);
    const fire = (at: Element, e: Event) => { at.dispatchEvent(e); return e.defaultPrevented; };
    const press = (at: Element, key: string, shiftKey = false) => { fire(at, new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })); return fire(at, new MouseEvent('contextmenu', { clientX: 300, clientY: 300, bubbles: true, cancelable: true })); };
    return { ink, menu, el, field, fire, press };
  };
  it('opens the ink\'s menu, from the field text is typed in as from the page', () => {
    const { ink, menu, el, field, press } = setup();
    // (nothing selected: the page's own)
    expect(press(field, 'ContextMenu')).toBe(false);
    ink.pick([1]);
    expect([press(field, 'ContextMenu'), press(el, 'F10', true)]).toEqual([true, true]);
    expect(menu.mock.calls).toEqual([[61, 41], [61, 41]]);
  });
  it('leaves a right-click elsewhere, and other keys, to the page', () => {
    const { ink, menu, el, field, press, fire } = setup();
    ink.pick([1]);
    expect([press(field, 'a'), press(el, 'F10')]).toEqual([false, false]);
    fire(el, new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true }));
    fire(el, Object.assign(new MouseEvent('pointerdown', { button: 2, clientX: 300, clientY: 300, bubbles: true }), { pointerId: 1, pointerType: 'mouse' }));
    expect(fire(el, new MouseEvent('contextmenu', { clientX: 300, clientY: 300, bubbles: true, cancelable: true }))).toBe(false);
    expect(menu).not.toHaveBeenCalled();
  });
});

const read = { marks: [1], note: '', sure: true };
const line = (...pts: [number, number][]): InkLine => ({ id: 1, width: 1.5, pts: pts.map(([x, y]) => ({ x, y })) });
const arrow = (above: string, below = '', w = 60): InkThing => ({ item: { ...read, kind: 'arrow', arrow: 'forward', direction: null, above, below }, box: { x1: 0, y1: 0, x2: w, y2: 6 }, line: { tail: { x: 0, y: 0 }, head: { x: w, y: 0 }, sweep: 0 } });
const words = (text: string): InkThing => ({ item: { ...read, kind: 'text', text }, box: { x1: 0, y1: 0, x2: 40, y2: 20 } });
const drawn = (...t: InkThing[]) => { const doc = new Doc(); doc.edit('c', () => { drawThings(doc, t); }); return doc; };

describe('an arrow read from ink', () => {
  const head = (x: number): [number, number][] => [[x, 50], [x - 8, 44], [x, 50], [x - 8, 56]];
  it('drawn in one stroke is seen when it starts with a small hook', () => {
    for (const hook of [8, 12, 16]) {
      const l = line([100 + hook, 47], [100, 50], ...head(200)), got = arrowLine([l], { arrow: 'forward', direction: null })!;
      expect([Math.round(got.tail.x), Math.round(got.head.x)], `hook ${hook}`).toEqual([100, 200]);
      expect(inkMarks([l])[0].arrow, `hook ${hook}`).toBe(true);
    }
  });
  it('is not a letter M, N or W', () => {
    const letters: [number, number][][] = [
      [[0, 16], [2, 0], [8, 14], [14, 0], [16, 16]], [[0, 16], [1, 0], [11, 16], [12, 0]], [[0, 0], [5, 16], [9, 2], [13, 16], [18, 0]], [[0, 40], [4, 0], [20, 34], [36, 0], [40, 40]], [[0, 16], [1, 0], [14, 40], [15, 0]],
    ];
    for (const pts of letters) expect(inkMarks([line(...pts)])[0].arrow, JSON.stringify(pts)).toBeUndefined();
  });
  it('puts long text on several lines, and stretches only as far as they need', () => {
    const text = 'K2CO3 (2.0 equiv), Pd(PPh3)4 (5 mol %), 1,4-dioxane, water, 100 °C, 12 h, then aqueous HCl, room temperature, 30 min, then filtration through silica gel';
    const doc = drawn(arrow(text)), [c] = doc.captions.values(), [a] = doc.arrows.values(), shown = c.runs.map((r) => r.text).join('');
    // (the same words, its formulas still formulas, and no number parted from its unit)
    expect(shown.replace(/\n/g, ' ')).toBe(text);
    expect(shown.split('\n').length).toBeGreaterThan(1);
    expect(shown).not.toMatch(/\d\n(?:equiv|mol|°C|h|min|%)/);
    expect(c.runs.filter((r) => r.formula).map((r) => r.text)).toContain('K2CO3');
    const b = plainMeasure(doc).captionBox(c), long = Math.hypot(a.head.x - a.tail.x, a.head.y - a.tail.y);
    expect(long).toBeLessThan(doc.style.bondLength * 22);
    expect(long).toBeGreaterThanOrEqual(b.x2 - b.x1);
    // (over the arrow still)
    expect(b.y2).toBeLessThan(Math.min(a.head.y, a.tail.y));
  });
  it('puts each long line of text already on two on several, and leaves 5 mol % whole', () => {
    const text = 'step one\nPd(PPh3)4 (5 mol %), K2CO3 (2.0 equiv), Pd(OAc)2 (10 mol %), 1,4-dioxane, water, 100 °C, 12 h, then aqueous HCl (5 mol %)', doc = drawn(arrow(text));
    const shown = [...doc.captions.values()][0].runs.map((r) => r.text).join(''), [a] = doc.arrows.values();
    expect(shown.replace(/\n/g, ' ')).toBe(text.replace('\n', ' '));
    expect(shown.split('\n')[0]).toBe('step one');
    expect(shown).not.toMatch(/\n%/);
    const ion = [...drawn(arrow('sodium acetate dissolved in water with Fe 3+ (aq) and SO4 2- (aq) solutions and Fe 3+ again')).captions.values()][0].runs.map((r) => r.text).join('');
    expect(ion).toContain('\n');
    expect(ion).not.toMatch(/\n\d[+-]/);
    expect(a.head.x - a.tail.x).toBeLessThan(doc.style.bondLength * 22);
  });
  it('keeps short text on one line, and a word that can\'t be broken whole', () => {
    const at = (t: string, w?: number) => [...drawn(arrow(t, '', w)).captions.values()][0].runs.map((r) => r.text).join('');
    expect(at('K2CO3, acetone, reflux')).toBe('K2CO3, acetone, reflux');
    expect(at('x'.repeat(300))).toBe('x'.repeat(300));
    expect(at('potassium carbonate, acetone, reflux', 400)).not.toContain('\n');
  });
});

describe('ions and deuterated solvents in converted text', () => {
  const shown = (t: string) => [...drawn(words(t)).captions.values()][0].runs.map((r) => (r.sup ? `^${r.text}` : r.sub ? `_${r.text}` : r.italic ? `/${r.text}/` : r.formula && /\d/.test(r.text) ? `{${r.text}}` : r.text)).join('');
  // no source needed: which characters of a formula are its counts and its charge, not a value
  it.each([
    ['Cl-(aq)', 'Cl^-(aq)'], ['OH-(aq)', 'OH^-(aq)'], ['NO3-(aq)', '{NO3}^-(aq)'], ['Na+(aq)', 'Na^+(aq)'], ['HCOO-', 'HCOO^-'], ['OCl-', 'OCl^-'], ['HOO-', 'HOO^-'],
    ['Hg2 2+', '{Hg2} ^2+'], ['O2 2-', '{O2} ^2-'], ['Fe 3+', 'Fe ^3+'], ['SO4 2-, water', '{SO4} ^2-, water'],
    ['EtOH-d6', 'EtOH-/d/_6'], ['AcOH-d4', 'AcOH-/d/_4'], ['DMSO–d6', 'DMSO–/d/_6'], ['DMSO(d6)', 'DMSO(/d/_6)'], ['[D6]DMSO', '[{D6}]DMSO'],
  ])('%s', (t, want) => { expect(shown(t)).toBe(want); });
  it('raises the charge of an ion with water or a solvent after it, or a state', () => {
    const raised = (t: string) => [...drawn(words(t)).captions.values()][0].runs.filter((r) => r.sup).map((r) => r.text);
    for (const t of ['SO42-(H2O)', 'CO32-(H2O)', 'SO42-(DMSO)']) expect(raised(t), t).toEqual(['2-']);
    expect([raised('Fe2+(H2O)6'), raised('Cu2+(NH3)4'), raised('Cl-(aq.)'), raised('SO4 2-(aq.)'), raised('2Fe 3+'), raised('Fe 2+ / Fe 3+')]).toEqual([['2+'], ['2+'], ['-'], ['2-'], ['3+'], ['2+', '3+']]);
    expect([raised('[Rh(cod)Cl]2->2Rh(cod)Cl'), raised('K2CO3 2- (3 equiv)'), raised('Co2-(CO)8')]).toEqual([[], [], []]);
  });
  // no source needed: which formulas are written as ions and which as dimers, not a value
  it('tells a dianion with one or two halides from half of a metal dimer, in ink, labels and text over arrows', () => {
    const ink = (t: string) => [...drawn(words(t)).captions.values()].flatMap((c) => c.runs).filter((r) => r.sup).map((r) => r.text).join('');
    const label = (t: string) => chemRuns(t).filter((r) => r.sup).map((r) => r.text).join(''), arrow = (t: string) => textRuns(t).filter((r) => r.sup).map((r) => r.text).join('');
    for (const t of ['[PtCl2Br2]', '[CuBr2Cl2]', '[TiCl2F4]', '[B12H11OH]', '[Cp2TiCl2]', '[PtCl2(CN)2]', '[Pt(CN)4Cl2]', '[PtCl4]', '[PtCl6]', '[CuCl2I]', '[Fe(SPh)2Cl2]', '[Zn(OH)2Cl2]', '[Pt(NCS)2Cl2]', '[SiF4Cl2]'])
      expect([ink(`${t}2-`), label(`${t}2-`), arrow(`${t}2-`)], t).toEqual(['2-', '2-', '2-']);
    // (text over arrows doesn't read (ox) as part of a formula)
    expect([ink('[PtCl2(ox)]2-'), label('[PtCl2(ox)]2-')]).toEqual(['2-', '2-']);
    for (const t of ['[Rh(cod)Cl]', '[Rh(CO)2Cl]', '[Ir(cod)(OMe)]', '[Cp*RhCl2]', '[RuCl2(p-cymene)]', '[Pd(allyl)Cl]', '[Pd(OAc)2]', '[Cp*Fe]', '[Cp2Zr]', '[Cp2TiCl]', '[Ir(ppy)2Cl]', '[Pd(MeCN)2Cl]', '[Pt(NCN)Cl]', '[Rh(OAc)2]', '[Cu(OtBu)]', '[Rh(cod)(OH)]', '[Pd(PPh3)Cl2]'])
      expect([ink(`${t}2-`), label(`${t}2-`), arrow(`${t}2-`)], t).toEqual(['', '', '']);
  });
  it('leaves the 2 of a metal dimer with a ligand after it, and raises a charge before a solvent in brackets', () => {
    const up = (t: string) => [...drawn(words(t)).captions.values()].flatMap((c) => c.runs).filter((r) => r.sup).map((r) => r.text);
    expect(['[Rh(cod)Cl]2-(BINAP)', '[Cp*Fe]2-(N2)', '[Cp2Zr]2-(N2)', '[Rh(cod)Cl]2- BINAP'].map(up)).toEqual([[], [], [], []]);
    expect(['SO4 2- (H2O)', 'Fe 3+ (DMSO)', '[PtCl4]2-(H2O)'].map(up)).toEqual([['2-'], ['3+'], ['2-']]);
    expect(['NaBH4 2- (Boc)aminopyridine', 'K2CO3 2- (3 equiv)', 'NaBH4 2- (S)-BINAP'].map(up)).toEqual([[], [], []]);
  });
  it.each(['Cl-(CH2)3-Cl', 'In 2+ steps', 'over 2- 3 h', 'K2CO3 2+ equiv', 'Ph-(s)', 'step (d6)', '[D6]compound', 'EtOH-d', 'A 2+'])('leaves %s as written', (t) => {
    expect(shown(t).replace(/\{([^}]*)\}/g, '$1')).toBe(t);
  });
  it('says when a charge after one group in brackets could be its count', () => {
    const item = (text: string) => ({ ...read, kind: 'text' as const, text });
    expect(unsureCharges(item('(SO4)2-'))).toContain('(SO4)2-');
    for (const t of ['NBu4+', '[Fe(CN)6]4-', 'Cr(CO)5-', 'Ca(OH)2']) expect(unsureCharges(item(t)), t).toBe('');
  });
  it('checks a solvent written with an en dash, too', () => {
    expect(findIssues('in EtOH–d6 at rt', () => ({ pos: 'base', italic: false })).map((i) => [i.kind, i.fixed])).toEqual([['solvent', 'EtOH–d₆']]);
  });
  it('styles the count before a solvent of two words as it is typed', () => {
    const t = 'in d4-acetic acid';
    expect(typingFormats(t, t.length, () => ({ pos: 'base', italic: false }))).toEqual([{ start: 3, end: 4, italic: true }, { start: 4, end: 5, pos: 'sub' }]);
  });
  it('sets the same solvents in an SI project', () => {
    for (const t of ['EtOH-d6', 'AcOH-d4', 'acetic acid-d4', 'DMSO–d6']) expect(formatChemistry([{ text: `in ${t}.` }]).filter((x) => x.italic || x.valign).map((x) => x.text), t).toEqual(['d', t.slice(-1)]);
  });
});

describe('reagents written one after the other in converted text', () => {
  const raised = (t: string) => [...drawn(words(t)).captions.values()].flatMap((c) => c.runs).filter((r) => r.sup).map((r) => r.text);
  it.each(['K2CO3 2-MeTHF, 80 °C', 'Et3N 4-DMAP', 'Pd(PPh3)4 4-MeOC6H4B(OH)2', 'NaBH4 2-PrOH', 'H2SO4 0-RT', 'MeO-(l)-proline', 'H-(l)-Pro-OH', 'NaBH4 2- MeTHF, 0 °C', 'K2CO3 2-\n3 equiv'])('%s has no charge', (t) => { expect(raised(t)).toEqual([]); });
  it('keeps the charges written apart', () => { expect([raised('Hg2 2+ Cl-'), raised('Fe 3+(aq)'), raised('SO4 2-'), raised('SO4 2- + Ba 2+'), raised('Fe 3+ and Fe 2+'), raised('Hg2 2+ + 2Cl-')]).toEqual([['2+', '-'], ['3+'], ['2-'], ['2-', '2+'], ['3+', '2+'], ['2+', '-']]); });
});

describe('ions in the labels of schemes, cycles and diagrams', () => {
  const shown = (t: string) => chemRuns(t).map((r) => (r.sup ? `^${r.text}` : r.sub ? `_${r.text}` : r.text)).join('');
  // no source needed: which characters of a formula are its counts and its charge, not a value
  it.each([
    ['SO42-', 'SO_4^2-'], ['Hg22+', 'Hg_2^2+'], ['O22-', 'O_2^2-'], ['[Fe(CN)6]4-', '[Fe(CN)_6]^4-'], ['(SO4)2-', '(SO_4)2-'], ['Fe3+', 'Fe^3+'],
    // (as before)
    ['Fe2(SO4)3', 'Fe_2(SO_4)_3'], ['ROB(OH)2', 'ROB(OH)_2'], ['ArPd^{II}X', 'ArPd^IIX'], ['TS1-', 'TS1-'], ['Co2-(CO)8', 'Co2-(CO)_8'], ['SO42-(aq)', 'SO_4^2-(aq)'], ['SO42-(aq.)', 'SO_4^2-(aq.)'], ['SO42-(0.1 M)', 'SO_4^2-(0.1 M)'], ['PO43-(pH 7)', 'PO_4^3-(pH 7)'],
    ['SO42-(H2O)', 'SO_4^2-(H_2O)'], ['CO32-(DMSO)', 'CO_3^2-(DMSO)'], ['[Cu(NH3)4]2+(H2O)2', '[Cu(NH_3)_4]^2+(H_2O)_2'], ['Fe2+(H2O)6', 'Fe^2+(H_2O)_6'], ['Fe3+[Fe(CN)6]4-', 'Fe^3+[Fe(CN)_6]^4-'],
    ['(SO4)2-(aq)', '(SO_4)2-(aq)'], ['2(SO4)2-', '2(SO_4)2-'], ['P25-', 'P25-'], ['Au22-', 'Au22-'], ['S42-', 'S_4^2-'],
    // (a metal dimer, and dianions with the same ligands)
    ['[Rh(cod)Cl]2-(BINAP)', '[Rh(cod)Cl]_2-(BINAP)'], ['[Cp*Fe]2-(N2)', '[Cp*Fe]_2-(N2)'], ['[Cp2Zr]2-(N2)', '[Cp_2Zr]_2-(N2)'], ['[Rh(cod)Cl]2- BINAP', '[Rh(cod)Cl]_2- BINAP'], ['[Pd(MeCN)2Cl]2-', '[Pd(MeCN)_2Cl]_2-'],
    ['[PtCl4]2-(H2O)', '[PtCl_4]^2-(H_2O)'], ['[Pt(CN)4Cl2]2-', '[Pt(CN)_4Cl_2]^2-'], ['[Fe(CN)6]4-(H2O)', '[Fe(CN)_6]^4-(H_2O)'], ['[Rh(cod)Cl]2+', '[Rh(cod)Cl]^2+'],
    ['(Fe3+)', '(Fe^3+)'], ['(Fe3+/Fe2+)', '(Fe^3+/Fe^2+)'], ['2Fe3+ + 2I-', '2Fe^3+ + 2I-'], ['2Cr2O72-', '2Cr_2O_7^2-'], ['SO42−', 'SO_4^2−'], ['B12H122-', 'B_12H_12^2-'], ['Fe(CN)63-', 'Fe(CN)_6^3-'],
    // (a count, a bond and an arrow are no charge)
    ['C12F25-', 'C_12F_25-'], ['Au25-', 'Au25-'], ['Au144-', 'Au144-'], ['Au38(SR)24-', 'Au38(SR)_24-'], ['Fe2-μ-OH', 'Fe2-μ-OH'], ['Co2−(CO)8', 'Co2−(CO)_8'], ['TS23->INT23', 'TS23->INT23'], ['INT23-', 'INT23-'], ['[Rh(cod)Cl]2->2Rh(cod)Cl', '[Rh(cod)Cl]_2->2Rh(cod)Cl'], ['INT2-3', 'INT2-3'], ['C6H12-based', 'C_6H_12-based'], ['Pd(PPh3)4', 'Pd(PPh_3)_4'],
  ])('%s', (t, want) => { expect(shown(t)).toBe(want); });
});

describe('ink converted on the pages of a document', () => {
  const pens = { tool: () => null, always: () => null, look: () => defaultInkLooks().pen, snap: () => false, stop: () => {}, changed: () => {} };
  const at = (x: number, y: number, text: string): InkThing => ({ item: { ...read, kind: 'text', text }, box: { x1: x, y1: y, x2: x + 40, y2: y + 20 } });
  it('is on the page each part of it was drawn on, in one step', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'word '.repeat(3000), size: 12 }] }, { ink: pens });
    const [p, q] = f.layout().pages, was = f.t;
    expect(dm.convertInk([at(p.x + 200, p.top + p.h - 60, 'first'), at(q.x + 200, q.top + 30, 'second')], [])).toBe(true);
    const drawings = f.layout().objects.filter((o) => f.t.objects[o.id]?.kind === 'drawing');
    expect(drawings.map((o) => o.page).sort()).toEqual([0, 1]);
    f.ed.undo();
    expect(f.t.objects).toEqual(was.objects);
  }, 30_000);
  it('is on that page still after saving as an OpenDocument file', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'word '.repeat(5000), size: 12 }] }, { ink: pens });
    const pages = f.layout().pages.slice(0, 5);
    dm.convertInk(pages.map((p, i) => at(p.x + 200, p.top + 100, `drawing ${i}`)), []);
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    const back = readOdt(await writeOdt(f.t, { picture: async () => ({ png, w: 60, h: 20 }) } as never)).doc, got = lay(back), top = (o: { page: number; y: number }, l = got) => Math.round(o.y - l.pages[o.page].top);
    expect(got.objects.map((o) => [back.objects[o.id].kind, o.page]).sort()).toEqual([0, 1, 2, 3, 4].map((i) => ['picture', i]));
    for (const o of got.objects) expect(Math.abs(top(o) - 110), `page ${o.page}`).toBeLessThan(20);
    // (a picture that doesn't say so, as from a Word file, is on its own page)
    const word = { ...back, objects: Object.fromEntries(Object.entries(back.objects).map(([k, o]) => { const { past: _, ...float } = (o as InkObject).float; return [k, { ...o, float }]; })) } as DocText;
    expect(lay(word).objects.map((o) => o.page)).toEqual([0, 0, 0, 0, 0]);
    // (saved as a Word file after that: still there, on their own and grouped)
    const pages5 = (t: DocText) => lay(t).objects.map((o) => o.page).sort();
    expect(pages5((await readDocx(await writeDocx(back, {}))).doc)).toEqual([0, 1, 2, 3, 4]);
    const joined = { ...back, objects: Object.fromEntries(Object.entries(back.objects).map(([k, o]) => [k, { ...o, float: { ...(o as InkObject).float, group: 1 } }])) } as DocText;
    const grouped = (await readDocx(await writeDocx(joined, {}))).doc;
    expect(pages5(grouped)).toEqual([0, 1, 2, 3, 4]);
    expect(new Set(Object.values(grouped.objects).map((o) => (o as InkObject).float.group)).size).toBe(1);
    // (and a Word file's picture that is on its own page stays there through an OpenDocument file)
    expect(pages5(readOdt(await writeOdt(word, {})).doc)).toEqual([0, 0, 0, 0, 0]);
    // (and a copy of one keeps saying so)
    expect(Object.values(back.objects).map((o) => (ownObject(JSON.parse(JSON.stringify(o))) as InkObject).float.past ?? false)).toEqual([false, true, true, true, true]);
  }, 30_000);
  it('stays on its page when it is wide or by an edge', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Text', size: 12 }] }, { ink: pens });
    const page = f.layout().pages[0];
    dm.convertInk([at(page.x + page.w - 50, page.top + 200, 'a long note written at the very edge of the page')], []);
    const o = f.layout().objects.find((x) => f.t.objects[x.id]?.kind === 'drawing')!;
    expect(o.x + o.w).toBeLessThanOrEqual(page.x + page.w + 0.1);
    expect(o.x).toBeGreaterThanOrEqual(page.x);
  }, 30_000);
  it('moves a box no more than it must', () => {
    const page = { x: 10, top: 100, w: 200, h: 300 } as never, b = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 });
    expect([ontoPage(b(50, 150, 90, 190), page), ontoPage(b(180, 90, 240, 110), page), ontoPage(b(0, 0, 400, 50), page)]).toEqual([b(50, 150, 90, 190), b(150, 100, 210, 120), b(10, 100, 410, 150)]);
  });
  it('leaves ink there to convert again where nothing could be drawn', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Text', size: 12 }] }, { ink: pens });
    const l = f.layout(), d = addInk({ t: f.t, anchor: 0, focus: 0 }, l, STROKE)!;
    f.ed.update(d.t, 'Ink', 0, 0);
    expect([dm.convertInk([], inkOnPages(f.t, f.layout()).map((x) => x.id)), inkOnPages(f.t, f.layout()).length]).toEqual([false, 1]);
  });
});

describe('a structure the assistant proposes that can\'t be used', () => {
  const says = (...actions: object[]) => parseAnswer('Here it is.\n```json\n' + JSON.stringify({ actions }) + '\n```');
  it('is said, with the text after its SMILES', () => {
    const one = says({ type: 'structure', smiles: 'CCO ethanol' });
    expect(one.actions).toEqual([]);
    expect(one.prose).toMatch(/^Here it is\.\n\nA proposed structure was left out: .*\(ethanol\)\.$/);
    const two = says({ type: 'structure', smiles: 'CCO' }, { type: 'structure', smiles: '<b>CCO</b>' });
    expect([two.actions.length, two.prose.split('\n\n').length]).toEqual([1, 2]);
  });
  it('never takes the place of a usable proposal before it, nor an example out of the words', () => {
    const block = (v: unknown) => '```json\n' + JSON.stringify(v) + '\n```', bad = { type: 'structure', smiles: 'CCO ethanol' };
    const both = parseAnswer(`${block({ actions: [{ type: 'structure', smiles: 'CCO' }] })}\nor\n${block({ actions: [bad] })}`);
    expect(both.actions.map((x) => x.type)).toEqual(['structure']);
    expect(both.prose).toContain('CCO ethanol');
    expect(parseAnswer(`Like this:\n${block([bad])}`)).toEqual({ prose: `Like this:\n${block([bad])}`, actions: [] });
  });
  it('is not said of one that can', () => { expect(says({ type: 'structure', smiles: 'CCO' }).prose).toBe('Here it is.'); });
});

describe('an equation on a slide, exported', () => {
  const measure = (s: string, size: number) => s.length * size * 0.5;
  const math = { tex: 'E = mc^2', size: 20, color: '#111111' } as NonNullable<Shape['math']>;
  const svgOf = (src: string) => new TextDecoder().decode(fromDataUrl(src).bytes);
  it('is in the middle of a box of another shape, not stretched to it', () => {
    const own = shapeMathSize(math, measure as never), svg = svgOf(shapeMathPicture(math, measure as never, { w: own.w * 3, h: own.h }));
    const [x, y, w, h] = /viewBox="([^"]+)"/.exec(svg)![1].split(' ').map(Number);
    expect(w / h).toBeCloseTo((own.w * 3) / own.h, 1);
    expect(x + w / 2).toBeCloseTo(own.w / 2, 0);
    expect(y + h / 2).toBeCloseTo(own.h / 2, 0);
  });
  it('is recorded for a vector file in the shape of its whole box when it is cropped', () => {
    const doc = new Doc();
    const s = doc.edit('e', () => doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 200, y2: 50, src: shapeMathPicture(math, measure as never), px: { w: 100, h: 25 }, math, crop: { l: 0.5, t: 0, r: 0, b: 0 } } as never));
    const [scene, overlay] = [0, 1].map(() => document.createElement('canvas')), r = new Renderer(scene, overlay);
    let got: { src?: string; crop?: object } | null = null;
    const ctx = new Proxy({ items: [], cutRound: () => false, picture: (p: never) => { got = p; } } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : k === 'measureText' ? (x: string) => ({ width: x.length * 6 }) : () => undefined), set: () => true });
    (r as unknown as { drawPicture(...a: unknown[]): void }).drawPicture(ctx, s, 0, 0, 200, 50);
    const [, , w, h] = /viewBox="([^"]+)"/.exec(svgOf(got!.src!))![1].split(' ').map(Number);
    // (400 by 50 points with nothing cropped off)
    expect(w / h).toBeCloseTo(8, 1);
    expect(got!.crop).toEqual(s.crop);
  });
});
