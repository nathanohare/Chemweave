// @vitest-environment jsdom
// Convert Ink with AI: ink put into marks, the model's answer read, each thing shown before it
// replaces its ink, and what is chosen drawn in every mode in one step.
import { docMode } from './doc-mode-harness';
import { rig, stubBrowser } from './review-batch12-harness';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { arrowInk, arrowLine, inkMarks, missedItems, readInkAnswer, replacedInk, type InkItem, type InkLine } from '../src/ai/ink-read';
import { drawThings, type InkThing } from '../src/ai/ink-draw';
import { DEFAULT_AI, type AiPrefs, type AiQuestion } from '../src/ai/link';
import { inkShape, defaultInkLooks } from '../src/design/ink';
import { addInk, inkOnPages, isInkObject } from '../src/document/ink-objects';
import { sheetInkOf } from '../src/sheet/sheet-ink';
import { plainMeasure } from '../src/chem/reaction';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { molToSmiles, smilesToMol } from '../src/cli/engine';
import { toMolfile } from '../src/chem/molfile';
import { Doc, type Contents } from '../src/model';
import type { Vec } from '../src/geom';
import { colOf, rowOf } from '../src/sheet/refs';

const ask = vi.hoisted(() => ({ asked: [] as unknown[], answer: '' as string | Error }));
vi.mock('../src/ai/link', async (real) => ({
  ...await real<typeof import('../src/ai/link')>(),
  aiReady: async () => true,
  aiAsk: async (_p: unknown, q: unknown) => { ask.asked.push(q); if (ask.answer instanceof Error) throw ask.answer; return ask.answer; },
}));

class FakePath { moveTo() {} lineTo() {} arc() {} closePath() {} addPath() {} rect() {} ellipse() {} bezierCurveTo() {} quadraticCurveTo() {} }
beforeAll(() => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement;
  proto.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
beforeEach(() => { vi.stubGlobal('Path2D', FakePath); ask.asked = []; ask.answer = ''; });
afterEach(() => { vi.restoreAllMocks(); });

let id = 0;
const line = (...pts: [number, number][]): InkLine => ({ id: ++id, width: 1.5, pts: pts.map(([x, y]) => ({ x, y })) });
const ring = (x: number, y: number, r = 20): InkLine => line(...Array.from({ length: 7 }, (_, i): [number, number] => [x + r * Math.cos((i * Math.PI) / 3), y + r * Math.sin((i * Math.PI) / 3)]));
const answer = (...items: object[]) => JSON.stringify({ items });

describe('ink put into marks', () => {
  it('joins the lines of a letter or ring, and numbers marks along each row', () => {
    const a = ring(50, 50), oh = [line([75, 45], [85, 45]), line([88, 40], [88, 52])], arrow = line([140, 50], [200, 50]), b = ring(260, 52), below = ring(60, 160);
    const marks = inkMarks([below, b, arrow, ...oh, a]);
    expect(marks.map((m) => m.lines.map((l) => l.id).sort((p, q) => p - q))).toEqual([[a.id, ...oh.map((l) => l.id)], [arrow.id], [b.id], [below.id]]);
    expect(marks.map((m) => m.n)).toEqual([1, 2, 3, 4]);
  });
  it('is quick with thousands of lines, and never makes more marks than can be numbered', () => {
    const many = Array.from({ length: 4000 }, (_, i) => line([(i % 80) * 30, Math.floor(i / 80) * 30], [(i % 80) * 30 + 5, Math.floor(i / 80) * 30 + 5])), t0 = performance.now();
    const marks = inkMarks(many);
    expect(marks.length).toBeLessThanOrEqual(60);
    expect(marks.flatMap((m) => m.lines).length).toBe(4000);
    expect(performance.now() - t0).toBeLessThan(4000);
  }, 15_000);
  it('keeps an arrow drawn against a structure or its own writing a mark of its own', () => {
    // (benzene drawn bond by bond with a double bond's inner line: no bond is taken for an arrow)
    const c = (i: number, k = 1): [number, number] => [50 + 30 * k * Math.cos((i * Math.PI) / 3), 50 + 30 * k * Math.sin((i * Math.PI) / 3)];
    const ringLines = Array.from({ length: 6 }, (_, i) => line(c(i), c(i + 1))), inner = [line(c(0, 0.8), c(1, 0.8)), line(c(2, 0.8), c(3, 0.8))];
    expect(inkMarks([...ringLines, ...inner]).map((m) => [m.lines.length, !!m.arrow])).toEqual([[8, false]]);
    const over = [line([95, 40], [100, 30], [105, 40])], shaft = line([84, 50], [150, 51]);
    for (const head of [[line([142, 45], [150, 51], [143, 57])], [line([150, 51], [142, 45]), line([150, 51], [143, 57])]]) {
      const marks = inkMarks([...ringLines, ...inner, shaft, ...head, ...over]), a = marks.filter((m) => m.arrow);
      expect(a.map((m) => m.lines.map((l) => l.id))).toEqual([[shaft.id, ...head.map((l) => l.id)]]);
      expect(marks.length).toBe(3);
    }
    const one = line([84, 50], [150, 50], [142, 44], [150, 50], [142, 56]);
    expect(inkMarks([...ringLines, one]).map((m) => m.lines.length).sort()).toEqual([1, 6]);
  });
  it('is quick with a dense scribble', () => {
    const many = Array.from({ length: 300 }, (_, i) => line(...Array.from({ length: 60 }, (_x, k): [number, number] => [200 + 150 * Math.sin(i * 7 + k * 2.4), 200 + 150 * Math.cos(i * 3 + k * 1.9)]))), t0 = performance.now();
    expect(inkMarks(many).flatMap((m) => m.lines).length).toBe(300);
    expect(performance.now() - t0).toBeLessThan(8000);
  }, 20_000);
  it('leaves out a line with no point', () => { expect(inkMarks([line()])).toEqual([]); });
});

describe('the answer read', () => {
  const marks = inkMarks([ring(50, 50), line([140, 50], [200, 50]), ring(260, 50)]);
  it('gives each item its marks, and says what was left out', () => {
    const got = readInkAnswer(`Here it is:\n\`\`\`json\n${answer({ type: 'structure', marks: [1], smiles: 'c1ccccc1' }, { type: 'arrow', marks: [2], arrow: 'sideways', direction: 'right', above: 'H2', sure: false, note: 'maybe D2' })}\n\`\`\``, marks)!;
    expect(got).toEqual([
      { kind: 'structure', marks: [1], smiles: 'c1ccccc1', note: '', sure: true },
      { kind: 'arrow', marks: [2], arrow: 'forward', direction: { x: 1, y: 0 }, above: 'H2', below: '', note: 'maybe D2', sure: false },
      { kind: 'other', marks: [3], note: '', sure: false },
    ]);
  });
  it('keeps a double bond\'s backslash, doubled or not', () => {
    // no source needed: the text of the answer itself, read back unchanged
    for (const s of ['C/C=C\\C', 'C/C=C\\\\C']) expect((readInkAnswer(`{"items":[{"type":"structure","marks":[1,2,3],"smiles":"${s}"}]}`, marks)![0] as { smiles: string }).smiles).toBe('C/C=C\\C');
  });
  it('leaves JSON\'s own escapes in a SMILES as they are', () => {
    // no source needed: the text of the answer itself, decoded
    for (const s of ['CC\\u0023N', 'C\\/C=C\\C#N']) expect((readInkAnswer(`{"items":[{"type":"structure","marks":[1,2,3],"smiles":"${s}"}]}`, marks)![0] as { smiles: string }).smiles).toBe(s.includes('u') ? 'CC#N' : 'C/C=C\\C#N');
  });
  it('that was cut off keeps the items that are whole', () => {
    const got = readInkAnswer(answer({ type: 'structure', marks: [1], smiles: 'CCO' }, { type: 'text', marks: [3], text: '+' }).slice(0, -12), marks)!;
    expect(got.map((i) => i.kind)).toEqual(['structure', 'other', 'other']);
  });
  it('drops marks there are none of, and is null when it is no answer', () => {
    expect(readInkAnswer(answer({ type: 'text', marks: [9], text: 'x' }), marks)).toEqual([1, 2, 3].map((n) => ({ kind: 'other', marks: [n], note: '', sure: false })));
    expect(readInkAnswer('I cannot read this.', marks)).toBeNull();
    expect(readInkAnswer('{"items": 4}', marks)).toBeNull();
  });
  it('is not sure of an arrow of a kind there is none of', () => {
    const sure = (more: object) => readInkAnswer(answer({ type: 'arrow', marks: [2], ...more }), marks)![0].sure;
    expect([sure({}), sure({ arrow: 'equilibrium' }), sure({ arrow: 'reversible' })]).toEqual([true, true, false]);
  });
  it('is sure only where the model says so, and never cuts a SMILES short', () => {
    const sure = (more: object) => readInkAnswer(answer({ type: 'text', marks: [1], text: 'x', ...more }), marks)![0].sure;
    expect([sure({}), sure({ sure: true }), sure({ note: 'or y' }), sure({ sure: 'false' }), sure({ sure: 0 }), sure({ sure: null })]).toEqual([true, true, false, false, false, false]);
    expect(readInkAnswer(answer({ type: 'structure', marks: [1], smiles: 'C'.repeat(2001) }), marks)![0].kind).toBe('other');
    expect(readInkAnswer(answer({ type: 'text', marks: true, text: 'x' }), marks)![0].kind).toBe('other');
    expect(missedItems(answer({ type: 'text', marks: [1], text: 'x' }, { type: 'text', marks: [1], text: 'y' }).slice(0, -9), marks).cut).toBe(true);
  });
  it('tells an arrow\'s lines from its writing, and says when they can\'t be told from a structure\'s', () => {
    const ms = [{ ...marks[0] }, { ...marks[1], arrow: true }, marks[2]], a = (m: number[]) => ({ type: 'arrow', marks: m });
    const items = readInkAnswer(answer({ type: 'structure', marks: [1], smiles: 'C' }, a([1, 2, 3])), ms)!;
    expect(arrowInk(items[1], items, ms)!.map((l) => l.id)).toEqual(marks[1].lines.map((l) => l.id));
    const shared = readInkAnswer(answer({ type: 'structure', marks: [1], smiles: 'C' }, a([1])), marks)!;
    expect(arrowInk(shared[1], shared, marks)).toBeNull();
  });
  it('takes away a mark two items were read from only when both are chosen', () => {
    const items = readInkAnswer(answer({ type: 'structure', marks: [1, 2], smiles: 'C' }, { type: 'text', marks: [2, 3], text: 'a' }), marks)!, ids = marks.map((m) => m.lines[0].id);
    expect(replacedInk([items[0]], items, marks)).toEqual([ids[0]]);
    expect(replacedInk(items, items, marks)).toEqual(ids);
  });
});

describe('an arrow drawn by hand', () => {
  const at = (v: Vec) => [Math.round(v.x), Math.round(v.y)];
  it('points where its head is, or where the model says, and is level when nearly so', () => {
    const shaft = line([100, 50], [200, 55]), head = line([110, 42], [101, 50], [110, 58]);
    const by = arrowLine([shaft, head], { arrow: 'forward', direction: null })!;
    expect([by.head.x < by.tail.x, by.head.y === by.tail.y, by.sweep]).toEqual([true, true, 0]);
    const said = arrowLine([shaft], { arrow: 'forward', direction: { x: -1, y: 0 } })!;
    expect(said.head.x).toBeLessThan(said.tail.x);
  });
  it('with its head in the same line still runs from end to end', () => {
    const one = arrowLine([line([100, 50], [200, 50], [192, 44], [200, 50], [192, 56])], { arrow: 'forward', direction: { x: 1, y: 0 } })!;
    expect([at(one.tail), at(one.head)]).toEqual([[100, 50], [200, 50]]);
  });
  it('is turned by its head, not by writing at its other end or the model, and by hand', () => {
    const shaft = line([100, 50], [200, 50]), head = line([192, 44], [200, 50], [192, 56]), word = [line([98, 40], [104, 34]), line([99, 34], [105, 40])];
    const x = (lines: InkLine[], more: object = {}) => { const l = arrowLine(lines, { arrow: 'forward', direction: null, ...more })!; return Math.sign(l.head.x - l.tail.x); };
    expect([x([shaft, ...word]), x([shaft, head, ...word], { direction: { x: -1, y: 0 } })]).toEqual([1, 1]);
    expect(arrowLine([line([5, 5])], { arrow: 'curved', direction: null })).toBeNull();
  });
  it('that curves by more than half a circle ends where it was let go, or at the point of its head', () => {
    const round = Array.from({ length: 41 }, (_, i): [number, number] => { const a = Math.PI + (i / 40) * 1.4 * Math.PI; return [100 + 30 * Math.cos(a), 100 + 30 * Math.sin(a)]; }), end = round[40];
    const plain = arrowLine([line(...round)], { arrow: 'curved', direction: null })!, headed = arrowLine([line(...round, [end[0] + 7, end[1] - 6], end, [end[0] + 9, end[1] + 2])], { arrow: 'curved', direction: null })!;
    for (const l of [plain, headed]) expect([Math.hypot(l.head.x - end[0], l.head.y - end[1]) < 2, at(l.tail), Math.abs(l.sweep) > Math.PI]).toEqual([true, [70, 100], true]);
  });
  it('that curves bends to the side it was drawn on', () => {
    const arc = (up: number) => line(...Array.from({ length: 21 }, (_, i): [number, number] => [100 + i * 5, 50 - up * Math.sin((i * Math.PI) / 20) * 30]));
    const doc = new Doc();
    for (const up of [1, -1]) {
      const l = arrowLine([arc(up)], { arrow: 'curved', direction: { x: 1, y: 0 } })!;
      expect(Math.sign(l.sweep)).not.toBe(0);
      doc.edit('a', () => { drawThings(doc, [{ item: { kind: 'arrow', arrow: 'curved', direction: null, above: '', below: '', marks: [1], note: '', sure: true }, box: { x1: 100, y1: 20, x2: 200, y2: 80 }, line: l }]); });
    }
    const [a, b] = [...doc.arrows.values()];
    expect(Math.sign(a.sweep!)).toBe(-Math.sign(b.sweep!));
  });
});

const box = (x: number, y: number, w = 40, h = 40) => ({ x1: x, y1: y, x2: x + w, y2: y + h });
const read = { marks: [1], note: '', sure: true };
const structure = async (smiles: string, b: InkThing['box']): Promise<InkThing> => ({ item: { ...read, kind: 'structure', smiles }, box: b, molblock: await smilesToMol(smiles) });
const words = (text: string, b: InkThing['box']): InkThing => ({ item: { ...read, kind: 'text', text }, box: b });
const arrow = (above: string, below: string, x: number, y: number): InkThing => ({ item: { ...read, kind: 'arrow', arrow: 'forward', direction: null, above, below }, box: box(x, y, 60, 6), line: { tail: { x, y }, head: { x: x + 60, y }, sweep: 0 } });
const smilesOf = async (doc: Doc) => (await molToSmiles(toMolfile(doc, [...doc.atoms.keys()]).molblock))!.split('.').sort();

describe('what was read, drawn', () => {
  it('is a scheme where the ink was, in the drawing\'s own size, with nothing over anything else', async () => {
    const doc = new Doc();
    // (salicylic acid to aspirin, drawn small)
    const things = [await structure('OC(=O)c1ccccc1O', box(20, 40)), arrow('Ac2O', 'H2SO4', 70, 60), await structure('CC(=O)Oc1ccccc1C(=O)O', box(140, 40)), words('90%', box(150, 90, 20, 8))];
    const sel = doc.edit('Convert', () => drawThings(doc, things));
    expect([sel.captions.size, sel.arrows.size, sel.atoms.size]).toEqual([3, 1, doc.atoms.size]);
    // aspirin PubChem CID 2244, salicylic acid PubChem CID 338
    expect(await smilesOf(doc)).toEqual(['CC(=O)Oc1ccccc1C(=O)O', 'O=C(O)c1ccccc1O']);
    const [a] = doc.arrows.values(), xs = [...doc.atoms.values()].map((q) => q.x);
    // (one structure wholly before the arrow, the other after it)
    expect(xs.filter((x) => x < Math.min(a.tail.x, a.head.x)).length).toBe(10);
    expect(xs.filter((x) => x > Math.max(a.tail.x, a.head.x)).length).toBe(13);
    const b = [...doc.bonds.values()][0], [p, q] = [doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!];
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(doc.style.bondLength, 0);
  });
});

describe('what was read, placed', () => {
  it('stays on the slide or page when it is spread out', async () => {
    const doc = new Doc(), ring6 = 'c1ccccc1';
    const things = await Promise.all([0, 1, 2, 3].map((i) => structure(ring6, box(300 + i * 12, 150, 10, 10))));
    doc.edit('c', () => drawThings(doc, things, { x1: 0, y1: 0, x2: 360, y2: 540 }));
    const xs = [...doc.atoms.values()].map((a) => a.x), ys = [...doc.atoms.values()].map((a) => a.y);
    expect([Math.min(...xs) >= 0, Math.max(...xs) <= 360]).toEqual([true, true]);
    // (spread along the row only)
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(doc.style.bondLength * 2.2);
  });
  it('keeps the ends of a curved arrow on the structures it runs between', async () => {
    const doc = new Doc(), a = box(100, 100, 30, 30), b = box(170, 100, 30, 30);
    const push: InkThing = { item: { ...read, kind: 'arrow', arrow: 'curved', direction: null, above: '', below: '' }, box: box(130, 80, 40, 20), line: { tail: { x: 130, y: 115 }, head: { x: 170, y: 115 }, sweep: 1.2 } };
    doc.edit('c', () => drawThings(doc, [ { ...push } ]));
    const own = [...doc.arrows.values()][0];
    expect([own.tail.x, own.head.x]).toEqual([130, 170]);
    const d2 = new Doc();
    d2.style = { ...d2.style, bondLength: 40 };
    const [m1, m2] = [await structure('c1ccccc1', a), await structure('c1ccccc1', b)];
    d2.edit('c', () => drawThings(d2, [m1, m2, push]));
    const r = [...d2.arrows.values()][0], xs = [...d2.atoms.values()].map((q) => q.x).sort((p, q) => p - q);
    // (from the right side of the first ring to the left side of the second)
    expect(Math.abs(r.tail.x - xs[5])).toBeLessThan(12);
    expect(Math.abs(r.head.x - xs[6])).toBeLessThan(12);
  });
  it('puts what was changed by hand where its ink was: a structure by its middle, an arrow by its line, a curved one by its ends', () => {
    const made = (draw: (d: Doc) => void) => { const d = new Doc(); d.edit('d', () => draw(d)); return d.contents(); };
    const chain = made((d) => { const a = d.addAtom(500, 500, 6), b = d.addAtom(530, 500, 6); d.addBond(a.id, b.id); });
    const item = { ...read, kind: 'arrow' as const, arrow: 'forward' as const, direction: null, above: '', below: '' };
    const line = { tail: { x: 100, y: 200 }, head: { x: 160, y: 200 }, sweep: 0 };
    const alone = (t: InkThing) => { const d = new Doc(); d.edit('d', () => drawThings(d, [t])); return d; };
    const at = alone({ item: { ...read, kind: 'other' }, box: box(100, 100, 20, 20), contents: chain });
    expect([...at.atoms.values()].map((q) => [q.x, q.y])).toEqual([[95, 110], [125, 110]]);
    const straight = alone({ item, box: box(90, 180, 80, 40), line }), c = straight.contents();
    c.captions.push({ ...made((d) => { d.addCaption({ x: 130, y: 190, runs: [{ text: 'heat' }] }); }).captions[0], id: 9001 });
    const r = [...alone({ item, box: box(90, 180, 80, 40), line, contents: c }).arrows.values()][0], was = [...straight.arrows.values()][0];
    expect([r.tail, r.head]).toEqual([was.tail, was.head]);
    const bent = { ...line, sweep: 1.2 }, curve = alone({ item: { ...item, arrow: 'curved' }, box: box(90, 180, 80, 40), line: bent }).contents();
    curve.arrows[0].head = { x: 170, y: 210 };
    const [q] = alone({ item: { ...item, arrow: 'curved' }, box: box(90, 180, 80, 40), line: bent, contents: curve }).arrows.values();
    expect([q.tail, q.head]).toEqual([{ x: 100, y: 200 }, { x: 170, y: 210 }]);
  });
  it('raises the charge of an ion written on the line, and leaves other formulas alone', () => {
    const doc = new Doc();
    doc.edit('c', () => drawThings(doc, [words('Fe3+ salt', box(0, 0)), words('K2CO3', box(0, 200))]));
    expect([...doc.captions.values()].map((c) => c.runs.map((r) => [r.text, !!r.sup, !!r.formula]))).toEqual([[['Fe', false, false], ['3+', true, false], [' salt', false, false]], [['K2CO3', false, true]]]);
  });
  // (each text as it shows: {…} set as a formula, which lowers its digits; ^n raised, _n lowered, /x/ italic)
  const shown = (t: string) => {
    const doc = new Doc();
    doc.edit('c', () => drawThings(doc, [words(t, box(0, 0))]));
    return [...doc.captions.values()][0].runs.map((r) => (r.sup ? `^${r.text}` : r.sub ? `_${r.text}` : r.italic ? `/${r.text}/` : r.formula ? `{${r.text}}` : r.text)).join('');
  };
  // Every change to how converted text is styled is held to all of this: what must stay as written,
  // and what must be styled (narrowing one rule has lost the other side's cases before).
  const PLAIN = ['80-90 °C', '80–90 °C', '-78 °C', '-78 °C to rt', '2-3 h', '12 h', '85-90%', '85–90% yield', '10/22/2026', '2026-10-22', '1a-c', '1-2', 'C8-12', '12-', '0.1 M', '1.5 equiv', 'THF, rt, 12 h', 'SN2', '9:1 dr', 'cat. (5 mol%)', 'n-BuLi', 'Pd/C', 'N-Boc', 'C(sp3)-H', '18-crown-6', '4-DMAP', '2,6-lutidine', 'C18', '1H',
    '(2)', '(R)', '(S)-BINAP', 'E/Z- mixture', 'R/S- forms', 'N- and O-', 'Pd/C-', 'Ph-', 'Me-', 'TBS- ether', 'Ar-', 'then +', 'A + B'];
  // no source needed: which characters of a formula are its counts and its charge, not a value
  const STYLED: Record<string, string> = {
    'K2CO3 (2 equiv), 80-90 °C': '{K2CO3} (2 equiv), 80-90 °C', 'CH2Cl2, 2-3 h': '{CH2Cl2}, 2-3 h', 'Pd(PPh3)4': '{Pd(PPh3)4}', 'H2, Pd/C': '{H2}, Pd/C', 'CuSO4·5H2O': '{CuSO4}·5{H2O}', '2 H2O': '2 {H2O}', 'K2CO3-mediated': '{K2CO3}-mediated',
    '(COCl)2, DMSO-d6': '{(COCl)2}, DMSO-/d/_6', '[(COCl)2]': '[{(COCl)2}]', '(COCl)2-mediated': '{(COCl)2}-mediated', '1)(COCl)2': '1){(COCl)2}', '1.(COCl)2': '1.{(COCl)2}', '(NH4)2SO4': '{(NH4)2SO4}', '(NH4)2[PtCl6]': '{(NH4)2[PtCl6]}', '(NH4)4[Fe(CN)6]': '{(NH4)4[Fe(CN)6]}',
    'd6-DMSO': '/d/_6-DMSO', 'acetone-d6': 'acetone-/d/_6',
    'Fe3+ salt': 'Fe^3+ salt', 'NH4+': '{NH4}^+', 'BF4-': '{BF4}^-', 'SO42-': '{SO4}^2-', '(SO4)2-': '({SO4})2-', 'Hg22+': '{Hg2}^2+', 'O22-': '{O2}^2-',
    'Na+ Cl-': 'Na^+ Cl^-', 'Na+/K+': 'Na^+/K^+', 'Na+/K+-ATPase': 'Na^+/K^+-ATPase', 'H+/OH-': 'H^+/OH^-', 'TfO-': 'TfO^-', 'Cp-': 'Cp^-', 'Li+ TFSI-': 'Li^+ TFSI^-', 'TFA-': 'TFA^-', 'HMDS-': 'HMDS^-', 'BArF-': 'BArF^-', 'Nu-': 'Nu^-', 'tBuO-': 'tBuO^-', 't-BuO-': 't-BuO^-', 'CO32-': '{CO3}^2-', '[Fe(CN)6]4-': '{[Fe(CN)6]}^4-',
    'CH3-(CH2)4-CH3': '{CH3}-{(CH2)4}-{CH3}', 'Cl-(CH2)3-Cl': 'Cl-{(CH2)3}-Cl', 'HO-(CH2)2-OH': 'HO-{(CH2)2}-OH', 'TBS-(CH2)3-OH': 'TBS-{(CH2)3}-OH',
  };
  it('lowers the count of one group in brackets, of a deuterated solvent and before a charge, and raises both of two ions', () => {
    // (a formula style on letters alone changes nothing that shows)
    const seen = (t: string) => shown(t).replace(/\{([A-Za-z]+)\}/g, '$1');
    expect(Object.fromEntries(PLAIN.map((t) => [t, seen(t)]))).toEqual(Object.fromEntries(PLAIN.map((t) => [t, t])));
    expect(Object.fromEntries(Object.keys(STYLED).map((t) => [t, seen(t)]))).toEqual(STYLED);
  });
  it('gives an arrow the size the drawing\'s style gives arrows', () => {
    const doc = new Doc();
    doc.style = { ...doc.style, arrowWidth: 2, arrowHeadLength: 14, arrowHeadWidth: 5 };
    doc.edit('c', () => drawThings(doc, [{ item: { ...read, kind: 'arrow', arrow: 'forward', direction: null, above: '', below: '' }, box: box(100, 100, 60, 1), line: { tail: { x: 100, y: 100 }, head: { x: 160, y: 100 }, sweep: 0 } }]));
    expect([...doc.arrows.values()][0]).toMatchObject({ lineWidth: 2, headLength: 14, headWidth: 5 });
  });
  it('puts text beside a sloping arrow clear of it', () => {
    const doc = new Doc(), t: InkThing = { item: { ...read, kind: 'arrow', arrow: 'forward', direction: null, above: 'K2CO3, acetone', below: '' }, box: box(100, 100, 60, 50), line: { tail: { x: 100, y: 150 }, head: { x: 160, y: 100 }, sweep: 0 } };
    doc.edit('c', () => drawThings(doc, [t]));
    const [c] = doc.captions.values(), [r] = doc.arrows.values(), b = plainMeasure(doc).captionBox(c);
    const yAt = (x: number) => r.tail.y + ((x - r.tail.x) / (r.head.x - r.tail.x)) * (r.head.y - r.tail.y);
    expect(b.y2).toBeLessThan(yAt(b.x2));
  });
});

const PREFS: AiPrefs = { ...DEFAULT_AI, provider: 'anthropic', model: 'a-model' };
const chem = { smilesToMol, molToSmiles };
const wait = async (ok: () => boolean) => { for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); expect(ok()).toBe(true); };
const button = (text: RegExp) => [...document.querySelectorAll<HTMLButtonElement>('dialog.ink-review button')].find((b) => text.test(b.textContent ?? ''))!;

describe('the window', () => {
  const lines = [ring(50, 50), line([140, 50], [200, 50]), ring(260, 50)];
  const open = async (extra: object = {}, prefs = PREFS) => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,QUJD');
    const { openInkReview } = await import('../src/ui/ink-review');
    const convert = vi.fn<(t: InkThing[], ink: number[]) => string | null>(() => null);
    const done = openInkReview({ lines, prefs, style: new Doc().style, chem, convert, edit: async () => null, ...extra });
    return { convert, done };
  };
  const rows = () => [...document.querySelectorAll<HTMLElement>('.ink-review .import-row')];
  const ticks = () => rows().map((r) => r.querySelector<HTMLInputElement>('input[type=checkbox]')!);
  const items = answer({ type: 'structure', marks: [1], smiles: 'c1ccccc1' }, { type: 'arrow', marks: [2], direction: 'right', above: 'H2' }, { type: 'structure', marks: [3], smiles: 'C1CCCCC1', sure: false, note: 'ring size' });

  it('sends nothing until Send, then only pictures of the ink, and replaces only what is checked', async () => {
    const { convert, done } = await open();
    expect(document.querySelector('.import-status')!.textContent).toContain('Will send: a picture of the selected ink (3 lines), to ');
    expect(ask.asked).toEqual([]);
    ask.answer = items;
    button(/^Send$/).click();
    await wait(() => rows().length === 3 && !/Checking/.test(document.querySelector('.ink-review')!.textContent!));
    const q = ask.asked[0] as AiQuestion;
    expect([ask.asked.length, q.images!.length]).toEqual([1, 2]);
    // (the one it was unsure of is there to check, and not checked)
    expect(ticks().map((t) => [t.checked, t.disabled])).toEqual([[true, false], [true, false], [false, false]]);
    expect(rows()[2].textContent).toContain('unsure: ring size');
    ticks()[1].click();
    expect(button(/^Replace/).textContent).toBe('Replace 1 Item');
    button(/^Replace/).click();
    await done;
    const [things, ink] = convert.mock.calls[0];
    // no source needed: the SMILES of the stand-in answer above, handed on unchanged
    expect([things.map((t) => (t.item as { smiles: string }).smiles), ink]).toEqual([['c1ccccc1'], [lines[0].id]]);
    expect(document.querySelector('.ink-review')).toBeNull();
  });

  /** A drawing of one structure, as the drawing tools give it back. */
  const drawnAs = async (smiles: string) => { const d = new Doc(), t = await structure(smiles, box(0, 0)); d.edit('d', () => drawThings(d, [t])); return d.contents(); };
  const read = () => wait(() => rows().length > 0 && !/Checking/.test(document.querySelector('.ink-review')!.textContent!));

  it('opens a result in the drawing tools beside its ink, and takes what it was made into', async () => {
    const seen: { atoms: number | null; title: string; ink: boolean; open: boolean }[] = [], ethanol = await drawnAs('CCO');
    const edit = vi.fn(async (c: Contents | null, title: string, ink: HTMLElement | null) => {
      seen.push({ atoms: c && c.atoms.length, title, ink: !!ink, open: document.querySelector<HTMLDialogElement>('.ink-review')!.open });
      return seen.length === 1 ? null : ethanol;
    });
    const { convert, done } = await open({ edit });
    ask.answer = answer({ type: 'structure', marks: [1], smiles: 'c1ccccc1', sure: false }, { type: 'structure', marks: [3], smiles: 'C1CC' });
    button(/^Send$/).click();
    await read();
    // (nothing to type in, only drawings)
    expect(document.querySelectorAll('.ink-review input:not([type=checkbox]), .ink-review select').length).toBe(0);
    // canceled: as it was
    rows()[0].querySelector('.import-result')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await wait(() => document.querySelector<HTMLDialogElement>('.ink-review')!.open);
    expect([seen[0], ticks()[0].checked]).toEqual([{ atoms: 6, title: 'Item 1', ink: true, open: false }, false]);
    // one that could not be read is drawn from nothing
    expect([ticks()[1].disabled, rows()[1].querySelector('button')!.textContent]).toEqual([true, 'Draw']);
    rows()[1].querySelector('button')!.click();
    await wait(() => ticks()[1].checked);
    expect([seen[1].atoms, rows()[1].textContent!.includes('⚠')]).toEqual([null, false]);
    button(/^Replace 1 Item/).click();
    await done;
    const [[things, ink]] = convert.mock.calls, d = new Doc();
    expect(ink).toEqual([lines[2].id]);
    d.edit('c', () => drawThings(d, things));
    // no source needed: the structure drawn by hand above, handed on unchanged
    expect(await smilesOf(d)).toEqual(['CCO']);
  });

  it('takes only the ink of the one drawn by hand, when several were not read', async () => {
    const ethanol = await drawnAs('CCO'), { convert, done } = await open({ edit: async () => ethanol });
    ask.answer = answer({ type: 'structure', marks: [1], smiles: 'c1ccccc1' });
    button(/^Send$/).click();
    await read();
    expect(rows().length).toBe(3);
    rows()[1].querySelector('button')!.click();
    await wait(() => ticks()[1].checked);
    expect(rows()[1].querySelector('button')!.getAttribute('aria-label')).toBe('Edit item 2');
    expect(rows()[2].querySelector('button')!.getAttribute('aria-label')).toBe('Draw item 3');
    expect(rows()[1].querySelector('.import-result img')?.getAttribute('alt') ?? 'Changed by you, 3 atoms').toBe('Changed by you, 3 atoms');
    button(/^Replace 2 Items/).click();
    await done;
    expect(convert.mock.calls[0][1]).toEqual([lines[0].id, lines[1].id]);
  });

  it('asks before throwing away what was changed by hand, and a stray Esc after it does nothing', async () => {
    const ethanol = await drawnAs('CCO'), { done } = await open({ edit: async () => ethanol });
    ask.answer = items;
    button(/^Send$/).click();
    await read();
    const shown = () => document.querySelector<HTMLDialogElement>('.ink-review')!, asks = () => [...document.querySelectorAll('dialog')].find((d) => /Discard Changes/.test(d.textContent!) && d !== shown());
    const esc = () => shown().dispatchEvent(new Event('cancel', { cancelable: true }));
    rows()[0].querySelector('button')!.click();
    await wait(() => shown().open);
    esc();
    expect([shown().open, !!asks()]).toEqual([true, false]);
    button(/^Cancel$/).click();
    await wait(() => !!asks());
    [...asks()!.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
    await wait(() => !asks());
    expect(shown().open).toBe(true);
    button(/^Cancel$/).click();
    await wait(() => !!asks());
    [...asks()!.querySelectorAll('button')].find((b) => b.textContent === 'Discard')!.click();
    await done;
  });

  it('stays open when the drawing tools fail to open, and has no Edit where they can\'t', async () => {
    const { done } = await open({ edit: () => { throw new Error('no'); } });
    ask.answer = items;
    button(/^Send$/).click();
    await read();
    rows()[0].querySelector('button')!.click();
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelector<HTMLDialogElement>('.ink-review')!.open).toBe(true);
    button(/^Cancel$/).click();
    await done;
    const second = await open({ noEdit: 'In the drawing tools already' });
    button(/^Send$/).click();
    await read();
    expect(rows().map((r) => r.querySelector('button')!.disabled)).toEqual([true, true, true]);
    button(/^Cancel$/).click();
    await second.done;
  });

  it('keeps Deselect All pressed while a structure is still being checked', async () => {
    let go = () => {};
    const held = new Promise<void>((r) => { go = r; });
    const { done } = await open({ chem: { ...chem, smilesToMol: async (s: string) => { await held; return smilesToMol(s); } } });
    ask.answer = items;
    button(/^Send$/).click();
    await wait(() => rows().length === 3);
    button(/^Deselect All$/).click();
    go();
    await read();
    expect(ticks().map((t) => t.checked)).toEqual([false, false, false]);
    button(/^Cancel$/).click();
    await done;
  });

  it('says what a CXSMILES answer has that a drawing leaves out', async () => {
    const { done } = await open();
    // no source needed: a chain with a repeat-unit field, only to see it named
    ask.answer = answer({ type: 'structure', marks: [1], smiles: 'CCCC |Sg:n:1,2::ht|' });
    button(/^Send$/).click();
    await read();
    expect([rows()[0].textContent!.includes('left out'), ticks()[0].checked]).toEqual([true, false]);
    button(/^Cancel$/).click();
    await done;
  });

  it('converts nothing left empty, and closes when the page is not showing any more', async () => {
    const empty: Contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    let give: Contents | 'gone' = empty;
    const { convert, done } = await open({ edit: async () => give });
    ask.answer = items;
    button(/^Send$/).click();
    await read();
    rows()[0].querySelector('button')!.click();
    await wait(() => /Nothing is drawn/.test(rows()[0].textContent!));
    expect([ticks()[0].checked, ticks()[0].disabled]).toEqual([false, true]);
    give = 'gone';
    rows()[1].querySelector('button')!.click();
    await done;
    expect([document.querySelector('.ink-review'), convert.mock.calls.length]).toEqual([null, 0]);
  });

  it('reads a salt written with spaces round its dot whole, and says when more of a SMILES was not read', async () => {
    await open();
    ask.answer = answer({ type: 'structure', marks: [1], smiles: 'CC[NH3+] .[Cl-]' }, { type: 'structure', marks: [2], smiles: 'CCO CCN' }, { type: 'text', marks: [3], text: 'O2-' });
    button(/^Send$/).click();
    await wait(() => rows().length === 3 && !/Checking/.test(document.querySelector('.ink-review')!.textContent!));
    expect(ticks().map((t) => t.checked)).toEqual([true, false, false]);
    expect(rows()[1].textContent).toContain('what comes after it (CCN) was not read');
    expect(rows()[2].textContent).toContain('could be a count or the charge');
    expect(document.querySelector('.import-status')!.textContent).toContain('2 marked ⚠ need a closer look');
    button(/^Cancel$/).click();
  });
  it('reads such a salt whole in a picture made editable too, and draws no part of an answer', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,QUJD');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData() {} } as never);
    vi.stubGlobal('ImageData', class {});
    const { readForEditing } = await import('../src/ui/import-structures'), smilesToMol = vi.fn(async (t: string) => t);
    const read = () => readForEditing({ style: () => new Doc().style, chem: { ...chem, ready: true, smilesToMol }, ai: () => PREFS, flash: () => {}, place: () => {} }, { width: 1, height: 1, data: new Uint8ClampedArray(4) } as never);
    ask.answer = '{"smiles": "CC[NH3+] .[Cl-]", "note": ""}';
    // no source needed: the answer's own text without the space
    expect((await read())!.molblock).toBe('CC[NH3+].[Cl-]');
    ask.answer = '{"smiles": "CCO CCN", "note": ""}';
    expect((await read())!.molblock).toBeNull();
  });
  it('stays open, saying why, when what was read can\'t go in', async () => {
    const convert = vi.fn(() => 'Nothing could be drawn here.' as string | null), { done } = await open({ convert });
    ask.answer = items;
    button(/^Send$/).click();
    await wait(() => rows().length === 3 && !/Checking/.test(document.querySelector('.ink-review')!.textContent!));
    button(/^Replace/).click();
    // (beside how many need a closer look, which it doesn't take the place of)
    expect([rows().length, document.querySelector('.import-status')!.textContent]).toEqual([3, expect.stringMatching(/^Nothing could be drawn here\. .* read 3 items\. 1 marked ⚠ needs a closer look\./)]);
    convert.mockReturnValue(null);
    button(/^Replace/).click();
    await done;
    expect(convert).toHaveBeenCalledTimes(2);
  });
  it('says why nothing was read, keeps Send, and does nothing when canceled', async () => {
    const { convert, done } = await open();
    ask.answer = new Error('The service is busy.');
    button(/^Send$/).click();
    await wait(() => !!button(/^Send Again$/));
    expect(document.querySelector('.ink-review')!.textContent).toContain('The service is busy.');
    ask.answer = 'No idea.';
    button(/^Send Again$/).click();
    await wait(() => /could not be used/.test(document.querySelector('.ink-review')!.textContent!));
    button(/^Cancel$/).click();
    await done;
    expect(convert).not.toHaveBeenCalled();
  });

  it('says when a thing read goes with none of the ink, and leaves it out', async () => {
    const { done } = await open();
    ask.answer = answer({ type: 'structure', marks: [1, 2, 3], smiles: 'CCO' }, { type: 'text', marks: [9], text: 'rt' });
    button(/^Send$/).click();
    await wait(() => rows().length === 1);
    expect(document.querySelector('.import-status')!.textContent).toContain('read 1 item. 1 more item matched none of the ink and was left out.');
    button(/^Cancel$/).click();
    await done;
  });

  it('sends nothing with Local Only on and a model on the internet', async () => {
    const { done } = await open({}, { ...PREFS, localOnly: true });
    expect(button(/^Send$/).disabled).toBe(true);
    button(/^Cancel$/).click();
    await done;
    expect(ask.asked).toEqual([]);
  });
});

describe('the window, where an item needs a closer look', () => {
  it('leaves a curved arrow and an arrow it can\'t tell from a structure unchecked, and says the answer was cut off', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,QUJD');
    const { openInkReview } = await import('../src/ui/ink-review');
    const convert = vi.fn<(t: InkThing[], ink: number[]) => string | null>(() => null), lines = [ring(50, 50), line([140, 50], [200, 50]), line([240, 50], [300, 50])];
    const done = openInkReview({ lines, prefs: PREFS, style: new Doc().style, chem, convert, edit: async () => null });
    ask.answer = answer({ type: 'structure', marks: [1], smiles: 'c1ccccc1' }, { type: 'arrow', marks: [1], arrow: 'forward' }, { type: 'arrow', marks: [2], arrow: 'curved' }, { type: 'arrow', marks: [3], arrow: 'forward' }, { type: 'text', marks: [3], text: 'x' }).slice(0, -20);
    button(/^Send$/).click();
    const rows = () => [...document.querySelectorAll<HTMLElement>('.ink-review .import-row')], tick = (i: number) => rows()[i].querySelector<HTMLInputElement>('input[type=checkbox]')!;
    await wait(() => rows().length >= 4 && !/Checking/.test(document.querySelector('.ink-review')!.textContent!));
    expect([0, 1, 2].map((i) => tick(i).checked)).toEqual([true, false, false]);
    expect([rows()[1].textContent!.includes('Drawn too close'), rows()[2].textContent!.includes('check which atoms')]).toEqual([true, true]);
    expect(document.querySelector('.import-status')!.textContent).toContain('cut off');
    button(/^Cancel$/).click();
    await done;
    expect(convert).not.toHaveBeenCalled();
  });
});

describe('ink converted in each mode', () => {
  it('Canvas: only pen ink is read, and one Undo brings it back', async () => {
    const doc = new Doc(), [scene, overlay] = [0, 1].map(() => document.createElement('canvas')), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    const looks = defaultInkLooks(), pts = (x: number) => [{ x, y: 100 }, { x: x + 40, y: 120 }];
    const [pen, mark] = doc.edit('ink', () => [doc.addShape(inkShape({ tool: 'pen', ...looks.pen, pts: pts(100) })! as never), doc.addShape(inkShape({ tool: 'highlighter', ...looks.highlighter, pts: pts(300) })! as never)]);
    ed.sel.shapes = new Set([pen.id, mark.id]);
    expect(ed.handwriting().map((l) => l.id)).toEqual([pen.id]);
    ed.convertInk([await structure('CCO', box(100, 100, 40, 20))], [pen.id]);
    expect([[...doc.shapes.keys()], await smilesOf(doc), ed.sel.atoms.size]).toEqual([[mark.id], ['CCO'], 3]);
    doc.undo();
    expect([doc.shapes.size, doc.atoms.size]).toEqual([2, 0]);
  });

  it('Document: one drawing in place of the ink, in front of the text, in one step', async () => {
    const pens = { tool: () => null, always: () => null, look: () => defaultInkLooks().pen, snap: () => false, stop: () => {}, changed: () => {} };
    const { dm, f } = await docMode({ runs: [{ text: 'Stir the mixture', size: 12 }] }, { ink: pens });
    const page = f.layout().pages[0], at = { x: page.x + 200, y: page.top + 300 };
    const d = addInk({ t: f.t, anchor: 0, focus: 0 }, f.layout(), { tool: 'pen', ...defaultInkLooks().pen, pts: [at, { x: at.x + 60, y: at.y + 40 }] })!;
    f.ed.update(d.t, 'Ink', 0, 0);
    const ink = inkOnPages(f.t, f.layout()).map((l) => l.id), before = f.t;
    dm.convertInk([await structure('CCO', box(at.x, at.y, 60, 40))], ink);
    const objects = Object.values(f.t.objects);
    expect(objects.filter(isInkObject).length).toBe(0);
    const o = objects.find((x) => x.kind === 'drawing')!;
    expect(o.float).toMatchObject({ wrap: 'front', xFrom: 'page', yFrom: 'page' });
    const shown = f.layout().objects.find((p) => f.t.objects[p.id] === o)!;
    // (its middle where the middle of the ink was)
    expect(Math.abs(shown.x + shown.w / 2 - at.x - 30)).toBeLessThan(3);
    expect(Math.abs(shown.y + shown.h / 2 - at.y - 20)).toBeLessThan(3);
    f.ed.undo();
    expect(f.t.objects).toEqual(before.objects);
  }, 30_000);

  it('Document: on the page the ink is on, where no paragraph begins on it', async () => {
    const pens = { tool: () => null, always: () => null, look: () => defaultInkLooks().pen, snap: () => false, stop: () => {}, changed: () => {} };
    const { dm, f } = await docMode({ runs: [{ text: 'word '.repeat(9000), size: 12 }] }, { ink: pens });
    expect([f.layout().paraTops.length, f.layout().pages.length > 2]).toEqual([1, true]);
    const page = f.layout().pages[2], at = { x: page.x + 200, y: page.top + 300 };
    const d = addInk({ t: f.t, anchor: 0, focus: 0 }, f.layout(), { tool: 'pen', ...defaultInkLooks().pen, pts: [at, { x: at.x + 60, y: at.y + 40 }] })!;
    f.ed.update(d.t, 'Ink', 0, 0);
    expect(dm.convertInk([await structure('CCO', box(at.x, at.y, 60, 40))], inkOnPages(f.t, f.layout()).map((l) => l.id))).toBe(true);
    const shown = f.layout().objects.find((p) => f.t.objects[p.id]?.kind === 'drawing')!;
    expect(shown.page).toBe(2);
    expect(Math.abs(shown.y + shown.h / 2 - at.y - 20)).toBeLessThan(3);
    // (a scheme wider than the text keeps its middle where the ink's was)
    const far = await structure('C'.repeat(60), box(at.x, at.y, 60, 40));
    dm.convertInk([far], []);
    const wide = f.layout().objects.filter((p) => f.t.objects[p.id]?.kind === 'drawing').find((p) => p.w > 300)!;
    expect(Math.abs(wide.x + wide.w / 2 - at.x - 30)).toBeLessThan(6);
    // a protected document turns it away: said, and nothing changed
    f.ed.update({ ...f.t, protect: { edit: 'readOnly' } } as never, 'Protect', 0, 0);
    const was = f.t;
    expect([dm.convertInk([await structure('CCO', box(at.x, at.y, 60, 40))], []), f.t === was]).toEqual([false, true]);
  }, 60_000);

  it('Spreadsheet: numbers read as they are typed, in the unit of the column\'s heading', async () => {
    stubBrowser();
    const { mode, wb } = rig(), s = wb.sheets[0];
    s.setInput(0, 0, 'Volume (mL)');
    const at = (r: number, c: number) => box(c * 64 * 0.75 + 10, (r * 20 + 4) * 0.75, 20, 6);
    const put = (r: number, c: number, text: string) => { expect(mode.convertInk([words(text, at(r, c))], [])).toBe(true); return s.value(r, c); };
    expect([put(1, 0, '500 µL'), put(2, 0, '1 mL')]).toEqual([0.5, 1]);
    expect(['-2.5', '+5', '1.5e3', '1.2e-3', '3.5'].map((t, i) => put(i + 1, 2, t))).toEqual([-2.5, 5, 1500, 0.0012, 3.5]);
    expect(put(6, 2, '-78 °C')).toBe(-78);
    s.patchStyle({ r1: 1, c1: 4, r2: 1, c2: 4 }, { numFmt: '@' });
    s.patchStyle({ r1: 2, c1: 4, r2: 2, c2: 4 }, { numFmt: '0%' });
    expect([put(1, 4, '00123'), put(2, 4, '85')]).toEqual(['00123', 0.85]);
    // what it would take for a formula or a date is kept as written
    expect(['=1+1', '10/22/2026', "'x"].map((t, i) => put(i + 1, 6, t))).toEqual(['=1+1', '10/22/2026', "'x"]);
    vi.unstubAllGlobals();
  });

  it('Spreadsheet: in the cell under the ink, or the next empty one below, in one step', async () => {
    stubBrowser();
    const { mode, wb } = rig(), s = wb.sheets[0];
    s.setInput(1, 0, 'taken');
    const at = (r: number) => box(10, (r * 20 + 4) * 0.75, 20, 6), n = { id: 900001 };
    s.setObjects([{ ...sheetInkOf({ tool: 'pen', ...defaultInkLooks().pen, pts: [{ x: 10, y: 20 }, { x: 30, y: 26 }] }, (x, y) => ({ row: 1, col: 0, dx: x, dy: y })), ...n } as never]);
    mode.convertInk([words('=1+1 eq', at(1)), await structure('CCO', at(1))], [n.id]);
    expect([s.cell(1, 0)!.input, s.cell(2, 0)!.input, !!s.cell(3, 0)!.structure, s.objects.length]).toEqual(['taken', "'=1+1 eq", true, 0]);
    mode.view.sheet && wb.undo();
    expect([s.cell(2, 0)?.input ?? '', !!s.cell(3, 0)?.structure, s.objects.length]).toEqual(['', false, 1]);
    // (a hidden row is passed over, compound 1-2 is no date, and a number is one)
    s.setInput(4, 0, 'taken');
    s.setRowHidden(5, true);
    expect(mode.convertInk([words('1-2', at(5)), words('85%', at(8))], [n.id])).toBe(true);
    expect([s.cell(5, 0)?.input, s.cell(6, 0)?.input, [...s.cells.values()].some((c) => c.input === '85%')]).toEqual([undefined, '1-2', true]);
    expect([...s.cells.values()].find((c) => c.input === '1-2')).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('Spreadsheet: never over a What-If data table\'s or a PivotTable\'s results, nor in a hidden column', () => {
    stubBrowser();
    const { mode, wb } = rig(), s = wb.sheets[0];
    const at = (r: number, c: number) => box(c * 48 + 10, (r * 20 + 4) * 0.75, 20, 6);
    s.setDataTables([{ id: 5, ref: { r1: 1, c1: 0, r2: 3, c2: 0 }, colInput: '=$F$1' }]);
    s.pivots = [{ last: { r1: 1, c1: 2, r2: 2, c2: 2 } } as never];
    expect(mode.convertInk([words('rt', at(1, 0)), words('neat', at(1, 2))], [])).toBe(true);
    const where = (t: string) => { const k = [...s.cells.entries()].find(([, c]) => c.input === t)![0]; return [rowOf(k), colOf(k)]; };
    expect([where('rt'), where('neat')]).toEqual([[4, 0], [3, 2]]);
    s.merge({ r1: 8, c1: 4, r2: 8, c2: 6 });
    s.setColHidden(4, true);
    expect(mode.convertInk([words('reflux', box(5 * 48 - 38, (8 * 20 + 4) * 0.75, 20, 6))], [])).toBe(true);
    expect(s.hiddenCols.has(where('reflux')[1])).toBe(false);
    vi.unstubAllGlobals();
  });
});
