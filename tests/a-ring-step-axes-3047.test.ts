// @vitest-environment jsdom
//
// Redrawing a ring as a chair or boat, flat, flipped or walked round keeps what is not a stereocenter of its own or one double bond: a center written in a
// label (CHMe in a ring), a chiral axis (an allene's, a biaryl's, an alkylidenecyclohexane's; IUPAC 2013 recommendations, P-93.5.1) and a butatriene's cis or trans.
// no source needed: each drawing is compared with itself before the command.

import { describe, expect, it } from 'vitest';
import { drawingOfMany, structures } from '../src/cli/ops';
import { Editor } from '../src/editor/editor';
import { Doc, type BondDisplay } from '../src/model';
import { axialTags } from '../src/chem/axial';
import { toMolfile } from '../src/chem/molfile';
import { Renderer } from '../src/render/renderer';
import { ringsThroughBond } from '../src/chem/aromatic';

(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
window.requestAnimationFrame = () => 0;
HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;

function editorOf(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.setTool('select');
  ed.selectAll();
  return ed;
}
const drawn = async (smiles: string) => (await drawingOfMany([{ text: smiles, kind: 'smiles' }])).doc;
const inchi = async (doc: Doc) => (await structures(doc)).map((x) => x.inchi).join('\n');

type Step = 'chair' | 'boat' | 'flat' | 'flip' | 'cw';
/** The six-membered rings of the drawing, by their atoms. */
function sixRings(doc: Doc): number[][] {
  const out: number[][] = [];
  for (const b of doc.bonds.keys()) for (const r of ringsThroughBond(doc, b, 6)) if (r.length === 6 && !out.some((o) => o.some((id) => r.includes(id)))) out.push(r);
  return out;
}
const turn = async (ed: Editor, x: number, y: number) => { ed.selectAll(); await ed.turnSelectionBy(x, y, 0, true); };


/** What a drawing is read as: its InChI, and the axes InChI leaves out with their Ra or Sa. */
async function read(doc: Doc): Promise<string> {
  const t = axialTags(toMolfile(doc, [...doc.atoms.keys()]).molblock, [], true);
  return `${await inchi(doc)} ${[...t.atoms, ...t.bonds].map((x) => x.join(' ')).sort().join(';')}`;
}
/** SMILES drawn with labels typed on some atoms, and a wedge from one atom to another (atoms by their place in the SMILES). */
async function made(smiles: string, wedge?: [number, number], labels: [number, string][] = []): Promise<Doc> {
  const doc = await drawn(smiles), ids = [...doc.atoms.keys()];
  doc.edit('Made', () => {
    for (const [k, label] of labels) doc.updateAtom(ids[k], { label });
    if (!wedge) return;
    const [a1, a2] = wedge.map((k) => ids[k]), b = [...doc.bonds.values()].find((x) => [x.a1, x.a2].includes(a1) && [x.a1, x.a2].includes(a2))!;
    doc.updateBond(b.id, { a1, a2, display: 'wedge' as BondDisplay });
  });
  return doc;
}
const STEPS: Step[] = ['chair', 'boat', 'flat', 'flip', 'cw', 'chair', 'flip', 'flat'];
const ONTO = [[0, 0], [45, 0], [0, 60], [-51, -71], [65, -29]] as const;

/** The steps, one after another from each way the structure is turned, that changed what it is read as, and how many were refused. */
async function walked(make: () => Promise<Doc>): Promise<{ changed: string[]; refused: number }> {
  const changed: string[] = [];
  let refused = 0;
  for (const [x, y] of ONTO) {
    const doc = await make(), ed = editorOf(doc), rings = sixRings(doc).filter((r) => r.every((id) => doc.adj.get(id)!.every((b) => doc.bonds.get(b)!.order !== 1.5)));
    const was = await read(doc);
    if (x || y) await turn(ed, x, y);
    // (an angle the app itself undoes, as it can't show the structure from there)
    if (await read(doc) !== was) ed.undo();
    for (const step of STEPS) for (const ring of rings) {
      ed.sel.bonds.clear();
      ed.sel.atoms.clear();
      for (const id of ring) ed.sel.atoms.add(id);
      if (ed.ringStep(step).includes('left as it was')) refused++;
      if (await read(doc) !== was) { changed.push(`${step} after ${x},${y}`); break; }
    }
  }
  return { changed, refused };
}

describe('a structure rotated in perspective', () => {
  it('keeps the axis of an allene beside a chair, which the engine\'s SMILES leave out', async () => {
    const wrong: string[] = [];
    let undone = 0;
    for (const real of [true, false]) for (const [x, y] of [[65, -29], [-87, -28], [-26, 71], [41, 53], [38, -22], [120, 0], [0, 130]]) for (const first of ['flip', 'boat'] as Step[]) {
      // (no source needed: compared with itself before the turn)
      const doc = await made('CC(CC)=C=CC1CCCCC1', [1, 0]), ed = editorOf(doc), [ring] = sixRings(doc);
      ed.perspectiveHost = { smiles: async () => 'C', pose: async () => ({ problem: 'timeout', message: '' }) as never };
      ed.onNotice = (t) => { if (t.includes('rotation was undone')) undone++; };
      for (const id of (ed.sel.atoms.clear(), ring)) ed.sel.atoms.add(id);
      ed.ringStep(first);
      const was = (await read(doc)).split(' ').pop();
      await turn(ed, x, y);
      if (!real) await turn(ed, y, x);
      await new Promise((r) => { setTimeout(r, 20); });
      const now = (await read(doc)).split(' ').pop();
      if (now !== was) wrong.push(`${first} ${x},${y}: ${was} to ${now}`);
    }
    expect(wrong).toEqual([]);
    expect(undone).toBe(0);
  }, 60000);
});

describe('a redrawn ring', () => {
  // (no source needed: each is compared with itself before the step)
  it.each([
    ['an allene on it', 'CC=C=CC1CCCCC1', [1, 0]],
    ['a branched allene on it', 'CC=C=C(C)C1CCCCC1', [1, 0]],
    ['the axis of a double bond on it', 'CC=C1CCC(C)CC1', [5, 6]],
    ['a biaryl axis', 'Cc1cccc(O)c1-c1c(C)cc(C2CCCCC2)cc1O', [1, 0]],
    ['the E or Z of a butatriene on it', 'C/C=C=C=C/C1CCCCC1', undefined],
  ] as [string, string, [number, number] | undefined][])('keeps %s', async (_, smiles, wedge) => {
    expect(await walked(() => made(smiles, wedge))).toEqual({ changed: [], refused: 0 });
  }, 60000);

  // (no source needed: each is compared with itself before the step)
  it.each([
    ['CHMe', 'O[C@H]1CCCCC1', 2],
    ['CHOH', 'C[C@H]1CCCCC1', 3],
  ] as [string, string, number][])('keeps the R or S of a center written in a label: %s', async (label, smiles, k) => {
    expect(await walked(() => made(smiles, [k, k + 1], [[k, label]]))).toEqual({ changed: [], refused: 0 });
  }, 60000);

  // (no source needed: each is compared with itself before the step)
  it('keeps the wedge of an oxime\'s axis, and gives a chair drawn with none no configuration', async () => {
    const wedges = (d: Doc) => toMolfile(d, [...d.atoms.keys()]).molblock.split('\n').filter((l) => /^(?: {2}\d| \d\d){2} {2}1 {2}[16]$/.test(l)).length;
    for (const [smiles, wedge, want] of [['O/N=C1CCC(C)CC1', [5, 6], 1], ['CC=C1CCC(C)CC1', undefined, 0], ['O/N=C1CCC(C)CC1', undefined, 0]] as [string, [number, number] | undefined, number][]) {
      const doc = await made(smiles, wedge), ed = editorOf(doc), [ring] = sixRings(doc);
      for (const id of (ed.sel.atoms.clear(), ring)) ed.sel.atoms.add(id);
      for (const step of ['chair', 'flat', 'boat', 'flip'] as Step[]) {
        ed.ringStep(step);
        // (as a chair from an older file has no note that its faces were not given)
        for (const b of doc.bonds.values()) if (b.faceGuessed) doc.edit('Note', () => { doc.updateBond(b.id, { faceGuessed: undefined }); });
        expect(wedges(doc), `${smiles} ${step}`).toBe(want);
      }
    }
  });

  // (no source needed: compared with itself before the step)
  it('is redrawn where the two ends of a label in it are alike', async () => {
    expect(await walked(() => made('C[C@H]1CCCCC1', undefined, [[3, 'CH2CH2']]))).toEqual({ changed: [], refused: 0 });
  }, 60000);

  // (no source needed: compared with itself before the step)
  it('is left as it was where a label would be joined the other way round', async () => {
    const got = await walked(() => made('C[C@H]1CCCCC1', [3, 2], [[3, 'CH(OH)CH2']]));
    expect(got.changed).toEqual([]);
    expect(got.refused).toBeGreaterThan(0);
  }, 60000);
});
