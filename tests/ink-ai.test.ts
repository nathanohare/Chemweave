// @vitest-environment jsdom
// Convert Ink with AI: ink put into marks, the model's answer read, each thing shown before it
// replaces its ink, and what is chosen drawn in every mode in one step.
import { docMode } from './doc-mode-harness';
import { rig, stubBrowser } from './review-batch12-harness';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { arrowLine, inkMarks, readInkAnswer, replacedInk, type InkItem, type InkLine } from '../src/ai/ink-read';
import { drawThings, type InkThing } from '../src/ai/ink-draw';
import { DEFAULT_AI, type AiPrefs, type AiQuestion } from '../src/ai/link';
import { inkShape, defaultInkLooks } from '../src/design/ink';
import { addInk, inkOnPages, isInkObject } from '../src/document/ink-objects';
import { sheetInkOf } from '../src/sheet/sheet-ink';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { molToSmiles, smilesToMol } from '../src/cli/engine';
import { toMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';
import type { Vec } from '../src/geom';

const ask = vi.hoisted(() => ({ asked: [] as unknown[], answer: '' as string | Error }));
vi.mock('../src/ai/link', async (real) => ({
  ...await real<typeof import('../src/ai/link')>(),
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
    for (const s of ['C/C=C\\C', 'C/C=C\\\\C']) expect((readInkAnswer(`{"items":[{"type":"structure","marks":[1,2,3],"smiles":"${s}"}]}`, marks)![0] as { smiles: string }).smiles).toBe('C/C=C\\C');
  });
  it('that was cut off keeps the items that are whole', () => {
    const got = readInkAnswer(answer({ type: 'structure', marks: [1], smiles: 'CCO' }, { type: 'text', marks: [3], text: '+' }).slice(0, -12), marks)!;
    expect(got.map((i) => i.kind)).toEqual(['structure', 'other']);
  });
  it('drops marks there are none of, and is null when it is no answer', () => {
    expect(readInkAnswer(answer({ type: 'text', marks: [9], text: 'x' }), marks)).toEqual([{ kind: 'other', marks: [1, 2, 3], note: '', sure: false }]);
    expect(readInkAnswer('I cannot read this.', marks)).toBeNull();
    expect(readInkAnswer('{"items": 4}', marks)).toBeNull();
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
    const by = arrowLine([shaft, head], { arrow: 'forward', direction: null });
    expect([by.head.x < by.tail.x, by.head.y === by.tail.y, by.sweep]).toEqual([true, true, 0]);
    const said = arrowLine([shaft], { arrow: 'forward', direction: { x: -1, y: 0 } });
    expect(said.head.x).toBeLessThan(said.tail.x);
  });
  it('with its head in the same line still runs from end to end', () => {
    const one = arrowLine([line([100, 50], [200, 50], [192, 44], [200, 50], [192, 56])], { arrow: 'forward', direction: { x: 1, y: 0 } });
    expect([at(one.tail), at(one.head)]).toEqual([[100, 50], [200, 50]]);
  });
  it('that curves bends to the side it was drawn on', () => {
    const arc = (up: number) => line(...Array.from({ length: 21 }, (_, i): [number, number] => [100 + i * 5, 50 - up * Math.sin((i * Math.PI) / 20) * 30]));
    const doc = new Doc();
    for (const up of [1, -1]) {
      const l = arrowLine([arc(up)], { arrow: 'curved', direction: { x: 1, y: 0 } });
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
    expect(await smilesOf(doc)).toEqual(['CC(=O)Oc1ccccc1C(=O)O', 'O=C(O)c1ccccc1O']);
    const [a] = doc.arrows.values(), xs = [...doc.atoms.values()].map((q) => q.x);
    // (one structure wholly before the arrow, the other after it)
    expect(xs.filter((x) => x < Math.min(a.tail.x, a.head.x)).length).toBe(10);
    expect(xs.filter((x) => x > Math.max(a.tail.x, a.head.x)).length).toBe(13);
    const b = [...doc.bonds.values()][0], [p, q] = [doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!];
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(doc.style.bondLength, 0);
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
    const convert = vi.fn<(t: InkThing[], ink: number[]) => void>();
    const done = openInkReview({ lines, prefs, style: new Doc().style, chem, convert, ...extra });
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
    expect([things.map((t) => (t.item as { smiles: string }).smiles), ink]).toEqual([['c1ccccc1'], [lines[0].id]]);
    expect(document.querySelector('.ink-review')).toBeNull();
  });

  it('takes a SMILES corrected by hand, and offers none the chemistry engine can\'t read', async () => {
    const { convert, done } = await open();
    ask.answer = answer({ type: 'structure', marks: [1], smiles: 'C1CC' }, { type: 'text', marks: [2, 3], text: 'x' });
    button(/^Send$/).click();
    await wait(() => rows().length === 2 && !/Checking/.test(document.querySelector('.ink-review')!.textContent!));
    expect([ticks()[0].checked, ticks()[0].disabled]).toEqual([false, true]);
    const smiles = rows()[0].querySelector<HTMLInputElement>('.import-smiles')!;
    smiles.value = 'CCO';
    smiles.dispatchEvent(new Event('change'));
    await wait(() => ticks()[0].checked);
    button(/^Replace 2 Items/).click();
    await done;
    expect((convert.mock.calls[0][0][0].item as { smiles: string }).smiles).toBe('CCO');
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
    vi.unstubAllGlobals();
  });
});
