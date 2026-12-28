// @vitest-environment jsdom
//
// Structure commands of the app, review findings. Each function of main.ts is taken from its source
// and run with what it uses passed in (as tests/canvas-mediums-1352.test.ts does). Formulas: ethanol
// C2H6O (PubChem CID 702), ethylamine C2H7N (CID 6341); DMAP's CAS RN 1122-58-3 (PubChem CID 14284).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { Doc, type Caption } from '../src/model';
import { Deck } from '../src/deck/deck';
import { plainMeasure } from '../src/chem/reaction';
import { rightOfEverything } from '../src/live/painted';
import { plainText } from '../src/richtext';
import { rowNumbers, rowsForLabels, seriesNumbers } from '../src/chem/rgroup';
import { groupGiven } from '../src/chem/rgroup-draw';
import { combinations, splitChoices, validPick } from '../src/chem/markush';
import { lookCaption } from '../src/editor/tied-look';
import { analysisHtml, type PanelExtras } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { NEWMAN_LOOK, structureKey, type NewmanData } from '../src/design/newman';
import * as attached from '../src/editor/attached';

// jsdom has no Path2D, and an editor made here paints on the next frame.
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
// (nor a 2D context: that frame can come before the test ends)
HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fn = (head: string) => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(0); return main.slice(i, main.indexOf('\n}\n', i) + 2); };
function run<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}
const here = () => ({ left: () => false });
afterEach(() => { document.body.replaceChildren(); });

/** C–C–X, with X's element. */
function chain(d: Doc, y = 0, z = 8): number[] {
  let ids: number[] = [];
  d.edit('d', () => { ids = [d.addAtom(0, y).id, d.addAtom(14, y).id, d.addAtom(28, y, z).id]; d.addBond(ids[0], ids[1], 1); d.addBond(ids[1], ids[2], 1); });
  return ids;
}
const editorOf = (doc: Doc) => ({ measure: () => plainMeasure(doc), clearSelection: vi.fn(), sel: { atoms: new Set<number>(), captions: new Set<number>() }, changed: vi.fn(), lastEdited: null, reveal: vi.fn() });

describe('Expand Generic Structure with the R-Group Table\'s compounds', () => {
  const rows = [{ values: ['Me', 'H'] }, { values: ['Et', ''] }, { values: ['Ph', 'H'] }];
  async function numbers(prefix: string, saved: { values: string[]; number?: string }[] = rows): Promise<string[]> {
    const doc = new Doc();
    const ids = chain(doc);
    const said: string[] = [];
    const expand = run<() => Promise<void>>(fn('async function expandGeneric('), 'expandGeneric', {
      doc, editor: { ...editorOf(doc), sel: { atoms: new Set([ids[0]]) } }, sameDrawing: here, flash: vi.fn(), EXPAND_MAX: 200,
      withGroupedIons: (root: number) => [...doc.fragmentOf(root)], typedIonsOf: () => [],
      genericSites: () => [{ kind: 'rgroup', label: 'R1', atoms: [ids[0]] }, { kind: 'rgroup', label: 'R2', atoms: [ids[2]] }],
      rGroupLast: { rows: saved, labels: ['R1', 'R2'], prefix: '' }, rowsForLabels, rowNumbers, seriesNumbers, groupGiven, combinations, splitChoices, validPick,
      ask: async () => ({ mode: 'table', prefix, dedupe: 'false' }), buildVariant: () => ({ atoms: new Map([[1, {}]]) }), structureBox: () => null,
      drawCopies: (_d: Doc, _i: number[], v: unknown[]) => v.map(() => [ids[0]]), measureText: () => 0, rightOfEverything,
      lookCaption: (_d: Doc, _r: string, _a: unknown, runs: { text: string }[]) => { said.push(plainText(runs)); return { x: 0, y: 0, runs, justify: 'left' }; }, placeAttached: () => {},
    });
    await expand();
    return said;
  }
  it('keeps each compound\'s number when a row before it has a blank group', async () => {
    expect(await numbers('')).toEqual(['1', '3']);
    // (the window's own number is for Every combination: the table's compounds keep the table's)
    expect(await numbers('5')).toEqual(['1', '3']);
    expect(await numbers('', [{ ...rows[0], number: '2a' }, rows[1], rows[2]])).toEqual(['2a', '2c']);
    // a number typed in the table is still that row's, and the rows below go on from it
    expect(await numbers('', [rows[1], { values: ['Ph', 'H'], number: '7x' }, rows[0]])).toEqual(['7x', '7y']);
  });
});

describe('the Analysis panel\'s buttons for a text box read as chemistry', () => {
  /** The panel's click handler run for one press of the button `insert`, on DMAP typed at (200, 100). */
  function press(insert: string, structure = false) {
    const doc = new Doc();
    const ids = structure ? chain(doc) : [];
    let dmap = 0;
    doc.edit('t', () => { dmap = doc.addCaption({ x: 200, y: 100, runs: [{ text: 'DMAP' }], justify: 'left' }).id; });
    document.body.innerHTML = '<div id="analysis-body"><button type="button" data-insert=""></button></div>';
    const b = document.querySelector('button')!;
    b.dataset.insert = insert;
    const at = main.lastIndexOf('$(\'#analysis-body\').addEventListener(\'click\'', main.indexOf('button[data-insert]'));
    const flash = vi.fn(), attachDescriptors = vi.fn();
    const deps: Record<string, unknown> = {
      $: (s: string) => document.querySelector(s), doc, editor: editorOf(doc), flash, attachDescriptors, scheduleAnalysis: vi.fn(),
      lookupOf: (r: { lookup?: string; smiles: string }) => r.lookup ?? r.smiles,
      analysisCurrent: () => true, casStateOf: () => ({ kind: 'found', cas: ['1122-58-3'] }), casRuns: (c: string) => [{ text: c }],
      pubchemStates: new Map([['S', { kind: 'found', c: {} }]]), pubchemRuns: (k: string) => [{ text: k }], analysisRuns: (k: string) => [{ text: k }], adductSel: { value: '' },
      lookCaption, placeAttached: attached.placeAttached, placeUnderText: (attached as Record<string, unknown>).placeUnderText,
      lastAnalysis: { results: [{ smiles: 'S' }], frags: [new Set(ids)], texts: [structure ? [] : [dmap]], shown: {}, version: 0, restores: 0 },
    };
    run(main.slice(at, main.indexOf('\n});\n', at) + 4), '0', deps);
    b.click(); b.click();
    const m = plainMeasure(doc);
    return { doc, flash, attachDescriptors, text: m.captionBox(doc.captions.get(dmap)!), made: [...doc.captions.values()].filter((c) => c.id !== dmap).map((c) => ({ c, box: m.captionBox(c) })) };
  }
  for (const kind of ['cas', 'pcname', 'pccas', 'pchaz', 'hrms', 'ea', 'formula']) {
    it(`puts the ${kind} text under it, lined up with it, each below the last`, () => {
      const got = press(`${kind}:0`);
      expect(got.made).toHaveLength(2);
      const [p, q] = got.made;
      expect(p.box.x1).toBeCloseTo(got.text.x1, 3);
      expect(p.box.y1).toBeGreaterThan(got.text.y2);
      expect(p.box.y1 - got.text.y2).toBeLessThan(got.doc.style.bondLength);
      expect(q.box.y1).toBeGreaterThan(p.box.y2);
      expect(p.c.attach).toBeUndefined();
      expect(got.flash.mock.calls.at(-1)![0]).toMatch(/under the text/);
      if (kind === 'formula') expect(got.flash.mock.calls.at(-1)![0]).toMatch(/doesn't follow the text or update/);
      expect(got.attachDescriptors).not.toHaveBeenCalled();
      // one step each
      got.doc.undo(); got.doc.undo();
      expect(got.doc.captions.size).toBe(1);
    });
  }
  it('its descriptors button says what it does: added once, not attached', () => {
    const button = (textBox: boolean) => {
      const extras: PanelExtras & { textBox?: boolean } = { textBox };
      document.body.innerHTML = analysisHtml({ formula: 'C7H10N2', mw: 122.17, exact: 122.0844, atoms: 9, smiles: 'CN(C)c1ccncc1' } as unknown as FragmentResult, 0, '[M+H]+', extras);
      return document.querySelector<HTMLButtonElement>('button[data-insert="formula:0"]')!;
    };
    expect([button(true).textContent, button(true).title]).toEqual(['Add Descriptors', expect.stringMatching(/doesn't follow the text or update/)]);
    expect([button(false).textContent, button(false).title]).toEqual(['Attach Descriptors', expect.stringMatching(/they follow it and update/)]);
  });
  it('still ties what is added to a drawn structure', () => {
    const got = press('cas:0', true);
    expect(got.made.every((x) => !!x.c.attach)).toBe(true);
    expect(press('formula:0', true).attachDescriptors).toHaveBeenCalledTimes(2);
  });
});

describe('Attach Descriptors while the structure is deleted', () => {
  async function attach(n: number, during: (doc: Doc, frags: Set<number>[]) => void) {
    const doc = new Doc();
    const frags = Array.from({ length: n }, (_, i) => new Set(chain(doc, i * 60)));
    let done = false;
    const flash = vi.fn();
    const f = run<(c: Set<number>[]) => Promise<void>>(fn('async function attachDescriptors('), 'attachDescriptors', {
      chosenStructures: () => frags, oneBySalt: (x: unknown) => x, saltFragment: () => new Set(), WHY: { structure: 'none' }, flash, chem: { ready: true }, engineDownText: () => '', sameDrawing: here,
      repeatGroups: () => [], newDescriptors: () => ['formula'], descriptorSig: () => 's', descriptorName: async () => null, doc,
      weighed: async () => { if (!done) { done = true; during(doc, frags); } return { r: { formula: 'C2H6O' } }; },
      adductSel: { value: '' }, descriptorRuns: () => [{ text: 'C2H6O' }], analysisPrefs: () => ({}), benchOf: () => undefined, lookCaption, placeAttached: attached.placeAttached, editor: editorOf(doc),
    });
    await f(frags);
    return { doc, flash };
  }
  const remove = (d: Doc, f: Set<number>) => d.edit('Delete', () => { for (const id of f) d.removeAtom(id); });
  it('adds no caption tied to nothing, and says so', async () => {
    const one = await attach(1, (d, [f]) => remove(d, f));
    expect(one.doc.captions.size).toBe(0);
    expect(one.flash.mock.calls.at(-1)![0]).toMatch(/deleted/);
    const two = await attach(2, (d, [f]) => remove(d, f));
    expect(two.doc.captions.size).toBe(1);
    expect(two.flash.mock.calls.at(-1)![0]).toMatch(/1 structure deleted meanwhile was left out/);
  });
  it('still gives a structure edited meanwhile its descriptors, tied to the atoms it has left', async () => {
    const got = await attach(1, (d, [f]) => d.edit('Erase', () => d.removeAtom([...f][2])));
    const [c] = [...got.doc.captions.values()];
    expect(c.attach!.atoms.every((id) => got.doc.atoms.has(id))).toBe(true);
  });
});

describe('descriptors worked out again after an Undo', () => {
  const tied = (d: Doc) => [...d.captions.values()][0] as Caption;
  /** Ethanol with its formula attached, then two edits: its O made N, then a carbon added. The text says the first two. */
  function drawing() {
    const doc = new Doc();
    const ids = chain(doc);
    doc.edit('Attach', () => { doc.addCaption(lookCaption(doc, 'descriptors', ids, [{ text: 'C2H6O' }], { sig: 'C2H6O' }, true)); });
    return { doc, ids };
  }
  /** refreshDescriptors, the text and signature the drawing's own atoms. */
  const refresh = (doc: Doc) => {
    const at = main.indexOf('let descriptorBusy = false');
    const now = () => [...doc.atoms.values()].map((a) => a.z).join('-');
    return run<() => Promise<void>>(main.slice(at, main.indexOf('\n}\n', main.indexOf('async function refreshDescriptors')) + 2), 'refreshDescriptors', {
      doc, editor: { measure: () => plainMeasure(doc), changed: () => {} }, repeatGroups: () => [], attachedAtoms: attached.attachedAtoms,
      descriptorSigNow: (_d: Doc, a: { sig?: string }) => ({ sig: now(), current: a.sig === now() }), weighed: async () => ({ r: { formula: now() }, refused: false, ex: {} }), descriptorName: async () => null,
      descriptorRuns: () => [{ text: now() }], tiedDescriptorRuns: () => [{ text: now() }], newDescriptors: () => ['formula'], adductSel: { value: '' }, analysisPrefs: () => ({}), benchOf: () => undefined,
    });
  };
  it('keeps what was undone for Redo, and every step gives its own text', async () => {
    const { doc, ids } = drawing();
    const again = refresh(doc);
    await again();
    doc.edit('N', () => doc.updateAtom(ids[2], { z: 7 }));
    doc.edit('Cl', () => doc.updateAtom(ids[0], { z: 17 }));
    doc.undo();
    await again();
    expect(plainText(tied(doc).runs)).toBe('6-6-7');
    expect([doc.canRedo(), doc.redoLabel]).toEqual([true, 'Cl']);
    doc.redo();
    await again();
    expect(plainText(tied(doc).runs)).toBe('17-6-7');
    doc.undo();
    // (the text worked out for this step, with nothing worked out again)
    expect(plainText(tied(doc).runs)).toBe('6-6-7');
    doc.undo();
    await again();
    expect([plainText(tied(doc).runs), doc.atoms.get(ids[2])!.z]).toEqual(['6-6-8', 8]);
    expect(doc.redoLabels()).toEqual(['N', 'Cl']);
  });
  it('a change of the person\'s joined to the last step still clears Redo', () => {
    const { doc, ids } = drawing();
    doc.edit('N', () => doc.updateAtom(ids[2], { z: 7 }));
    doc.undo();
    doc.amend('Expand Label', () => doc.updateAtom(ids[0], { z: 9 }));
    expect(doc.canRedo()).toBe(false);
  });
  it('with every step undone, it makes no step of its own and Redo stays', async () => {
    const { doc, ids } = drawing();
    while (doc.undo());
    doc.bulk(() => { doc.addAtom(0, 0); });
    const at = [...doc.atoms.keys()][0];
    doc.amend('Descriptors', () => doc.updateAtom(at, { x: 5 }), undefined, true);
    expect([doc.canUndo(), doc.canRedo(), doc.atoms.get(at)!.x]).toEqual([false, true, 5]);
    expect(ids).toHaveLength(3);
  });
  it('a slide deck keeps its Redo list too', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    let id = 0;
    host.edit('A', () => { id = host.addAtom(0, 0).id; });
    host.edit('B', () => host.updateAtom(id, { z: 7 }));
    deck.undo();
    host.amend('Descriptors', () => host.updateAtom(id, { x: 3 }), undefined, true);
    expect(deck.canRedo()).toBe(true);
    deck.redo();
    expect(host.atoms.get(id)!.z).toBe(7);
  });
});

describe('Structure to Name with structures it can\'t name beside one it can', () => {
  /** `kinds`: for each selected structure, what stops it (or 'ok'). */
  async function name(kinds: ('ok' | 'generic' | 'repeat' | 'bad')[], state: unknown = { kind: 'found', name: 'ethanol' }) {
    const doc = new Doc();
    const frags = kinds.map((_, i) => new Set(chain(doc, i * 60)));
    const flash = vi.fn();
    const kindOf = (atoms: Set<number>) => kinds[frags.findIndex((f) => [...f][0] === [...atoms][0])];
    const f = run<() => Promise<void>>(fn('async function structureToName('), 'structureToName', {
      doc, editor: editorOf(doc), chosenStructures: () => frags, WHY: { name: 'pick', structure: 'pick' }, flash, sameDrawing: here, nameSig: () => 'x', repeatGroups: () => [], engineDownText: () => '',
      oneBySalt: (x: unknown) => x, saltFragment: () => new Set(), weighInputs: (_d: Doc, atoms: Set<number>) => ({ atoms, ions: [] }), placeSpecies: () => [], REPEAT_LEFT_NAME: 'Too large to draw out.',
      drawnOutMolfile: (_d: Doc, atoms: Set<number>) => ({ generic: kindOf(atoms) === 'generic' ? ['R1'] : [], repeatLeft: kindOf(atoms) === 'repeat', molblock: kindOf(atoms) }),
      chem: { ready: true, molToSmiles: async (mb: string) => (mb === 'bad' ? '' : 'CCO') }, namer: { ready: true }, nameOf: async () => state,
      scheduleAnalysis: () => {}, lookCaption, nameRuns: (t: string) => [{ text: t }], placeAttached: attached.placeAttached,
    });
    await f();
    return { said: flash.mock.calls.at(-1)![0] as string, made: doc.captions.size };
  }
  it('says how many were skipped and why', async () => {
    expect(await name(['ok', 'generic'])).toEqual({ said: expect.stringMatching(/^Added the name.* 1 other structure was skipped: A structure with R groups/), made: 1 });
    expect((await name(['repeat', 'ok', 'repeat'])).said).toMatch(/2 other structures were skipped: Too large to draw out/);
    expect((await name(['ok', 'bad'])).said).toMatch(/1 other structure was skipped: That structure can't be read/);
  });
  it('says it too when none gets a name, and gives each reason its own number', async () => {
    // (the one it could read has no name)
    expect(await name(['ok', 'generic'], { kind: 'none', message: 'No name for this one.' })).toEqual({ said: expect.stringMatching(/^No name for this one\. 1 other structure was skipped: A structure with R groups/), made: 0 });
    // (every one skipped)
    expect((await name(['repeat', 'repeat'])).said).toBe('None of the 2 structures can be named: Too large to draw out.');
    expect((await name(['repeat'])).said).toBe('Too large to draw out.');
    const mixed = (await name(['ok', 'repeat', 'generic', 'repeat', 'bad'])).said;
    expect(mixed).toMatch(/4 other structures were skipped: \(2\) Too large to draw out\. \(1\) A structure with R groups.* \(1\) That structure can't be read/);
  });
  it('says nothing more when every one was named', async () => {
    expect((await name(['ok', 'ok'])).said).not.toMatch(/skipped/);
  });
});

describe('Stereo Group\'s number when the kind of group is changed', () => {
  type F = { name: string; value: string; follow?: (v: Record<string, string>, changed: string) => string | undefined };
  async function fields(chosen: { type: 'abs' | 'and' | 'or'; group?: number } | undefined, others: { type: 'and' | 'or'; group: number }[]): Promise<F> {
    const doc = new Doc();
    const sel = new Set<number>();
    doc.edit('d', () => {
      let last = doc.addAtom(0, 0, 6, chosen ? { enhStereo: chosen } : {}).id;
      sel.add(last);
      others.forEach((e, i) => { const n = doc.addAtom(14 * (i + 1), 0, 6, { enhStereo: e }).id; doc.addBond(last, n, 1); last = n; });
    });
    let number!: F;
    await run<() => Promise<void>>(fn('async function setStereoGroup('), 'setStereoGroup', {
      doc, editor: { ...editorOf(doc), sel: { atoms: sel } }, live: { atom: () => ({}) }, WHY: {}, flash: () => {}, sameDrawing: here,
      ask: async (_t: string, list: F[]) => { number = list.find((x) => x.name === 'group')!; return null; },
    })();
    return number;
  }
  it('goes to the next free number of that kind, so new centers join no group already there', async () => {
    const f = await fields(undefined, [{ type: 'or', group: 1 }, { type: 'or', group: 2 }]);
    expect(f.value).toBe('1');
    expect(f.follow?.({ type: 'or', group: '1' }, 'type')).toBe('3');
    expect(f.follow?.({ type: 'and', group: '3' }, 'type')).toBe('1');
    // nothing for abs and None, nor for a change of another box
    expect([f.follow?.({ type: 'abs', group: '1' }, 'type'), f.follow?.({ type: 'or', group: '1' }, 'group')]).toEqual([undefined, undefined]);
  });
  it('gives a center\'s own number back when its own kind is chosen again', async () => {
    const f = await fields({ type: 'and', group: 4 }, [{ type: 'or', group: 1 }]);
    expect(f.value).toBe('4');
    expect(f.follow?.({ type: 'or', group: '4' }, 'type')).toBe('2');
    expect(f.follow?.({ type: 'and', group: '2' }, 'type')).toBe('4');
  });
});

describe('a linked Newman projection worked out again after an Undo', () => {
  /** Butane with its projection, its last carbon then made N; `after` edits, the last of them undone; then the recalculation. */
  function redone(after: (doc: Doc, frame: number) => void, kind: 'newman' | 'sawhorse' = 'newman') {
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 5 }) : k === 'canvas' ? document.createElement('canvas') : () => ctx), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const doc = new Doc();
    const editor = new Editor(doc, new Renderer(scene, overlay), host);
    const ids = chain(doc, 0, 6);
    doc.edit('d', () => { const n = doc.addAtom(42, 0); doc.addBond(ids[2], n.id, 1); ids.push(n.id); });
    const g = (atom: number, angle: number, label: string) => ({ atom, angle, label, size: 1 });
    const data = (end: string): NewmanData => ({ kind, turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK), front: [g(1, 0, 'CH3'), g(2, 120, 'H'), g(3, 240, 'H')], back: [g(4, 60, end), g(5, 180, 'H'), g(6, 300, 'H')],
      link: { atoms: ids, front: ids[1], back: ids[2], key: structureKey(doc, ids) } });
    const frame = editor.putNewmanProjection(data('CH3'), { at: { x: 200, y: 200 } })!;
    doc.edit('N', () => doc.updateAtom(ids[3], { z: 7 }));
    const step = doc.topStep;
    after(doc, frame);
    doc.undo();
    editor.putNewmanProjection(data('NH2'), { id: frame, amend: step });
    return { doc, frame, ids };
  }
  const label = (doc: Doc, frame: number) => doc.shapes.get(frame)!.newman!.back[0].label;
  it('keeps an undone edit elsewhere for Redo, and joins the step that changed the structure', () => {
    const { doc, frame, ids } = redone((d) => d.edit('Text', () => { d.addCaption({ x: 0, y: 90, runs: [{ text: 'a' }], justify: 'left' }); }));
    expect([label(doc, frame), doc.redoLabels()]).toEqual(['NH2', ['Text']]);
    doc.undo();
    expect([label(doc, frame), doc.atoms.get(ids[3])!.z]).toEqual(['CH3', 6]);
    doc.redo(); doc.redo();
    expect([label(doc, frame), doc.atoms.get(ids[3])!.z, doc.captions.size > 0, doc.canRedo()]).toEqual(['NH2', 7, true, false]);
  });
  it('an undone edit of the projection itself can\'t be redone over its new parts', () => {
    const { doc } = redone((d, frame) => d.edit('Move', () => { const s = d.shapes.get(frame)!; d.updateShape(frame, { x1: s.x1 + 5, x2: s.x2 + 5 }); }));
    expect(doc.canRedo()).toBe(false);
  });
  it('nor an undone edit of a bond of a sawhorse projection, whose atoms are drawn anew', () => {
    const { doc } = redone((d, frame) => d.edit('Bold', () => {
      const own = new Set(d.shapes.get(frame)!.frame!.atoms);
      d.updateBond([...d.bonds.values()].find((b) => own.has(b.a1) && own.has(b.a2))!.id, { display: 'bold' });
    }), 'sawhorse');
    while (doc.canRedo()) doc.redo();
    expect([...doc.bonds.values()].filter((b) => !doc.atoms.has(b.a1) || !doc.atoms.has(b.a2))).toEqual([]);
  });
});
