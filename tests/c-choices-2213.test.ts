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
  const at = mainText.indexOf(`async function ${name}(`);
  expect(at, name).toBeGreaterThan(-1);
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
    // (locked again: held as well)
    ed.structuresLocked = false;
    ed.structuresLocked = true;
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
    expect(ed.hitTest({ x: 300, y: 0 })).toBeNull();
  });
});

describe('A pasted compound label', () => {
  const clashes = async (here: Doc, src: Doc) => { const words = (d: Doc) => [...d.captions.values()].map((c) => plainText(c.runs)); return words(src).filter((t) => words(here).includes(t)); };
  it('is compared with every slide when asked for', async () => {
    const slides = [labeled('1'), labeled('2'), labeled('3')], deck = { index: 0, slides, docOf: (i: number) => slides[i] };
    const run = fromMain<(src: Doc, found: Set<string>, over: () => boolean) => Promise<void>>('clashesOnSlides', { ws: { active: { deck } }, plainText, plainMeasure, chem: {}, pastedLabelClashes: clashes });
    const found = new Set<string>();
    await run(labeled('3'), found, () => false);
    // (the slide showing is looked at on its own)
    await run(labeled('1'), found, () => false);
    expect([...found]).toEqual(['3']);
    expect(mainText).toContain('else if (pasteQuestions.allSlides) await clashesOnSlides(src, found, over);');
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
    const note = (warned = true) => fromMain<(before: Doc, src: Doc) => Promise<string>>('linkedLabelsNote', { chem: { ready: true }, labelsWarned: () => warned, plainMeasure, pastedLabelClashes: clashes, withinSeconds: (_s: number, work: (o: () => boolean) => Promise<void>) => work(() => false) });
    expect(await note()(labeled('1'), labeled('1'))).toBe(' The label “1” is already used here by a different compound.');
    expect(await note()(labeled('1'), labeled('2'))).toBe('');
    expect(await note(false)(labeled('1'), labeled('1'))).toBe('');
  });
});

describe('A check by the AI Assistant', () => {
  const says = (n: number) => parseAnswer('Here.\n```json\n' + JSON.stringify({ actions: [{ type: 'check', findings: Array.from({ length: n }, (_, i) => ({ text: `Finding ${i + 1}`, level: 'note' })) }] }) + '\n```').prose;
  it('says how many findings are left out past the 30th', () => {
    expect(says(30)).toBe('Here.');
    expect(says(31)).toBe('Here.\n\nOnly the first 30 findings of a check are shown; one more was left out. Ask about a part of the drawing to see the rest.');
    expect(says(42)).toContain('12 more were left out');
  });
});

describe('Add Numbered to Library in a document with no compound numbers', () => {
  it('names no menu a document lacks', async () => {
    const run = fromMain<() => Promise<unknown>>('numberedForLibrary', { chem: { ready: true }, ws: { mainOf: (t: unknown) => t }, focusTab: () => ({ document: { t: { objects: {} } } }), usedObjects: () => [], structuresFor: () => [], partsOf: () => [], withSmiles: () => [], shownFigure: () => null, engineDownText: () => '' });
    expect(await run()).toBe('No structure in this document has a compound number under it: double-click a structure to add one.');
  });
});
