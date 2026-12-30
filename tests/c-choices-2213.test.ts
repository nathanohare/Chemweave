// @vitest-environment jsdom
//
// Choices settled by a default: structures drawn under Lock Structures, a pasted label compared with every slide,
// what the live link says about labels, and findings past the most shown. No chemistry values.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import './doc-mode-harness';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { parseAnswer } from '../src/ai/assistant';
import { plainMeasure } from '../src/chem/reaction';
import { plainText } from '../src/richtext';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings';
import * as asking from '../src/ui/ask';
import { askLabelClash, pasteQuestions } from '../src/ui/stereo-group-ask';

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** A function of main.ts, run with stand-ins for what it uses. */
const fromMain = <T>(name: string, deps: Record<string, unknown>): T => {
  const at = Math.max(mainText.indexOf(`\nasync function ${name}(`), mainText.indexOf(`\nfunction ${name}(`)) + 1;
  expect(at, name).toBeGreaterThan(0);
  const js = ts.transpileModule(mainText.slice(at, mainText.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
};

afterEach(() => { vi.restoreAllMocks(); pasteQuestions.allSlides = false; pasteQuestions.mode = () => 'drawing'; });

/** One atom with a label under it. */
const labeled = (text: string, x = 0) => {
  const d = new Doc();
  d.edit('draw', () => { d.addAtom(x, 0); d.addCaption({ x, y: 20, justify: 'center', runs: [{ text }] }); });
  return d;
};

describe('Lock Structures', () => {
  const editor = (doc: Doc) => {
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    return ed;
  };
  const bond = (doc: Doc, x: number) => { let ids: number[] = []; doc.edit('draw', () => { const a = doc.addAtom(x, 0), b = doc.addAtom(x + 14.4, 0); doc.addBond(a.id, b.id); ids = [a.id, b.id]; }); return ids; };
  it('leaves a structure drawn since then to be gone on with, and holds those there before', () => {
    const doc = new Doc(), old = bond(doc, 0), ed = editor(doc);
    ed.structuresLocked = true;
    expect(ed.hitTest({ x: 0, y: 0 })).toBeNull();
    const drawn = bond(doc, 200);
    expect(ed.hitTest({ x: 214.4, y: 0 })).toEqual({ kind: 'atom', id: drawn[1] });
    expect(ed.hitTest({ x: 207.2, y: 0 })?.kind).toBe('bond');
    expect(ed.hitTest({ x: 0, y: 0 })).toBeNull();
    ed.selectAll();
    expect([...ed.sel.atoms].sort()).toEqual([...drawn].sort());
    // (joined to one that was there: held with it)
    doc.edit('join', () => { doc.addBond(old[1], drawn[0]); });
    expect(ed.hitTest({ x: 214.4, y: 0 })).toBeNull();
    doc.undo();
    expect(ed.hitTest({ x: 214.4, y: 0 })?.kind).toBe('atom');
    // (a tab with no slides shown meanwhile: still to be gone on with)
    ed.structuresLocked = false;
    ed.structuresLocked = true;
    expect(ed.hitTest({ x: 214.4, y: 0 })?.kind).toBe('atom');
    // (locked again with the button: held as well)
    ed.lockAnew();
    expect(ed.hitTest({ x: 214.4, y: 0 })).toBeNull();
  });
  it('holds every structure of another slide shown meanwhile', () => {
    const doc = new Doc(), ed = editor(doc);
    ed.structuresLocked = true;
    bond(doc, 0);
    expect(ed.hitTest({ x: 0, y: 0 })?.kind).toBe('atom');
    const other = new Doc();
    bond(other, 300);
    doc.swap(other);
    ed.requestScene();
    // (drawn at once on the slide that came up, before the mouse is over it)
    bond(doc, 400);
    expect(ed.hitTest({ x: 300, y: 0 })).toBeNull();
    expect(ed.hitTest({ x: 400, y: 0 })?.kind).toBe('atom');
    // (and back on the first slide, what was drawn there is still free)
    doc.swap(other);
    expect(ed.hitTest({ x: 0, y: 0 })?.kind).toBe('atom');
  });
  it('holds a structure brought back by Undo or Redo', () => {
    const doc = new Doc(), [a, b] = bond(doc, 0), ed = editor(doc);
    doc.edit('delete', () => { doc.removeAtom(a); doc.removeAtom(b); });
    ed.structuresLocked = true;
    doc.undo();
    expect(doc.atoms.size).toBe(2);
    expect(ed.hitTest({ x: 0, y: 0 })).toBeNull();
  });
  it('never lets a new structure be dropped onto a held one and join it', () => {
    const doc = new Doc(), old = bond(doc, 0), ed = editor(doc), at = (ed as unknown as { joinTarget(id: number, p: { x: number; y: number }): { id: number } | null });
    const loose = bond(doc, 100);
    expect(at.joinTarget(loose[0], { x: 14.4, y: 0 })?.id).toBe(old[1]);
    ed.structuresLocked = true;
    const drawn = bond(doc, 200), more = bond(doc, 300);
    expect(at.joinTarget(drawn[0], { x: 14.4, y: 0 })).toBeNull();
    expect(at.joinTarget(drawn[0], { x: 300, y: 0 })?.id).toBe(more[0]);
  });
  it('holds a ring that a metal drawn since is bound to, with the metal', () => {
    const doc = new Doc(), old = bond(doc, 0), ed = editor(doc);
    ed.structuresLocked = true;
    doc.edit('metal', () => { const c = doc.addAtom(7.2, 0, 6, { multi: old }), m = doc.addAtom(7.2, 40, 26); doc.addBond(c.id, m.id); });
    expect(ed.hitTest({ x: 7.2, y: 40 })).toBeNull();
  });
  it('Show/Hide Terminal Methyls with nothing selected writes them on the structures drawn since only', () => {
    const doc = new Doc(), old = bond(doc, 0), ed = editor(doc);
    ed.structuresLocked = true;
    expect(ed.toggleChainEnds()).toMatch(/Lock Structures/);
    const drawn = bond(doc, 200);
    expect(ed.toggleChainEnds()).toMatch(/written out at 2 chain ends/);
    expect(old.map((id) => doc.atoms.get(id)!.label)).toEqual([null, null]);
    expect(drawn.every((id) => doc.atoms.get(id)!.label)).toBe(true);
  });
  it('Arrange in a Row leaves the compound label under a held structure where it is', () => {
    const doc = new Doc(), old = bond(doc, 0), ed = editor(doc);
    const label = doc.edit('label', () => doc.addCaption({ x: 7.2, y: 12, justify: 'center', runs: [{ text: '1' }] }).id);
    ed.structuresLocked = true;
    bond(doc, 200);
    doc.edit('low', () => { const a = doc.addAtom(300, 60), b = doc.addAtom(314.4, 60); doc.addBond(a.id, b.id); });
    expect(ed.gridCount()).toBe(2);
    expect(ed.arrangeGrid({ kind: 'row', gap: 20 })).toBe(true);
    expect(doc.captions.get(label)).toMatchObject({ x: 7.2, y: 12 });
    expect(doc.atoms.get(old[0])).toMatchObject({ x: 0, y: 0 });
  });
  it('picks only the new ones with Tab', () => {
    const doc = new Doc(), ed = (bond(doc, 0), editor(doc));
    ed.structuresLocked = true;
    expect(ed.selectNextStructure(1)).toBe(false);
    const drawn = bond(doc, 200);
    expect(ed.selectNextStructure(1)).toBe(true);
    expect([...ed.sel.atoms].sort()).toEqual([...drawn].sort());
  });
});

describe('A pasted compound label', () => {
  const clashes = async (here: Doc, src: Doc) => { const words = (d: Doc) => [...d.captions.values()].map((c) => plainText(c.runs)); return words(src).filter((t) => words(here).includes(t)); };
  it('is compared with every slide when asked for', async () => {
    const slides = [labeled('1'), labeled('2'), labeled('3')], deck = { index: 0, slides, docOf: (i: number) => slides[i], outOfView: <T>(f: () => T) => f() };
    const active: { deck: typeof deck | null } = { deck }, others = fromMain<(src: Doc) => Doc[]>('otherSlides', { ws: { active }, plainText });
    const run = fromMain<(docs: Doc[], src: Doc, found: Set<string>, over: () => boolean) => Promise<void>>('clashesOnSlides', { plainText, plainMeasure, pastedLabelClashes: clashes });
    const found = new Set<string>(), src = labeled('3'), docs = others(src);
    // (another tab in front while the engine reads: the slides are still those of the file pasted into)
    active.deck = null;
    await run(docs, src, found, () => false);
    // (the slide showing is looked at on its own)
    active.deck = deck;
    await run(others(labeled('1')), labeled('1'), found, () => false);
    expect([...found]).toEqual(['3']);
  });
  it('is compared with the slides, not the layouts, in Slide Master view', () => {
    const slides = [labeled('1'), labeled('2')], layouts = [new Doc(), labeled('9')], deck = { index: 0, slides: layouts, docOf: (i: number) => deck.slides[i], outOfView: <T>(f: () => T): T => { deck.slides = slides; try { return f(); } finally { deck.slides = layouts; } } };
    const others = fromMain<(src: Doc) => Doc[]>('otherSlides', { ws: { active: { deck } }, plainText });
    expect(others(labeled('1'))).toEqual(slides);
  });
  it('asks nothing over another file that came to the front meanwhile', async () => {
    const first = { deck: null }, ws = { active: first as unknown }, asked: string[][] = [];
    const allow = fromMain<(src: Doc) => Promise<boolean>>('labelsAllowPaste', { chem: { ready: true }, labelsWarned: () => true, doc: labeled('1'), ws, focusTab: () => first, pastedElsewhere: () => {}, cellEdit: null, checkedDocs: new Map(), pasteQuestions, otherSlides: () => [], readOnce: () => null, clashesOnSlides: () => Promise.resolve(), clashesInFile: () => Promise.resolve(), editor: { measure: () => null }, plainMeasure, pastedLabelClashes: clashes, withinSeconds: async (_s: number, work: (o: () => boolean) => Promise<void>) => { await work(() => false); ws.active = {}; }, askLabelClash: (l: string[]) => { asked.push(l); return Promise.resolve(false); } });
    expect(await allow(labeled('1'))).toBe(true);
    expect(asked).toEqual([]);
  });
  it('is said to be used in the presentation then, and in the drawing otherwise', async () => {
    const said: string[] = [];
    vi.spyOn(asking, 'askChoice').mockImplementation(((_t: string, text: string) => { said.push(text); return Promise.resolve('cancel'); }) as never);
    pasteQuestions.mode = () => 'slides';
    await askLabelClash(['1']);
    pasteQuestions.allSlides = true;
    await askLabelClash(['1']);
    expect(said[0]).toContain('in this drawing');
    expect(said[1]).toContain('in this presentation');
  });
  it('has its setting, off to start with', () => {
    expect(DEFAULT_SETTINGS.pasteLabelsAllSlides).toBe(false);
    expect(parseSettings(JSON.stringify({ ...DEFAULT_SETTINGS, pasteLabelsAllSlides: true }))!.pasteLabelsAllSlides).toBe(true);
    expect(parseSettings(JSON.stringify({ ...DEFAULT_SETTINGS, pasteLabelsAllSlides: 'x' }))!.pasteLabelsAllSlides).toBe(false);
  });
  it('added through the live link is said to be used already', async () => {
    const note = () => fromMain<(before: Doc | null, src: Doc) => Promise<string>>('linkedLabelsNote', { chem: { ready: true }, labelsWarned: () => true, ws: { active: {} }, otherSlides: () => [], readOnce: () => null, plainMeasure, pasteQuestions, clashesOnSlides: (_d: Doc[], _s: Doc, found: Set<string>) => { if (pasteQuestions.allSlides) found.add('9'); return Promise.resolve(); }, pastedLabelClashes: clashes, withinSeconds: (_s: number, work: (o: () => boolean) => Promise<void>) => work(() => false) });
    expect(await note()(labeled('1'), labeled('1'))).toBe(' The label “1” is already used here by a different compound.');
    expect(await note()(labeled('1'), labeled('2'))).toBe('');
    // (no drawing as it was: labels are not looked at)
    expect(await note()(null, labeled('1'))).toBe('');
    pasteQuestions.allSlides = true;
    expect(await note()(labeled('1'), labeled('1'))).toBe(' The label “1” is already used here by a different compound. The label “9” is already used on another slide by a different compound.');
  });
});

describe('A check by the AI Assistant', () => {
  const says = (n: number) => parseAnswer('Here.\n```json\n' + JSON.stringify({ actions: [{ type: 'check', findings: Array.from({ length: n }, (_, i) => ({ text: `Finding ${i + 1}`, level: 'note' })) }] }) + '\n```').prose;
  it('says how many findings are left out past the 30th', () => {
    expect(says(30)).toBe('Here.');
    expect(says(31)).toBe('Here.\n\nOnly the first 30 findings of a check are shown; one more was left out. Ask for the rest in another question.');
    expect(says(42)).toContain('12 more were left out');
  });
});

describe('Add Numbered to Library in a document with no compound numbers', () => {
  it('names no menu a document lacks', async () => {
    const run = fromMain<() => Promise<unknown>>('numberedForLibrary', { chem: { ready: true }, ws: { mainOf: (t: unknown) => t }, focusTab: () => ({ document: { t: { objects: {} } } }), usedObjects: () => [], structuresFor: () => [], partsOf: () => [], withSmiles: () => [], shownFigure: () => null, atomBudget: () => ({ left: 1 }), engineDownText: () => '' });
    expect(await run()).toBe('No structure in this document has a compound number under it: double-click a structure and type its number under it.');
  });
});
