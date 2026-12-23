// @vitest-environment jsdom
//
// Part of a drawing copied without its drawn hydrogens (coordinators #2024): a stereocentre that is read by its
// hydrogen (turned nearly edge-on, or with its only wedge on that bond) keeps its configuration in every copy.
//
// Sources of the structures expected: the sugars by their IUPAC names (2-Carb rules, Pure Appl. Chem. 1996, 68, 1919) read
// by OPSIN, a separate program (J. Chem. Inf. Model. 2011, 51, 739); the others are the SMILES they are drawn from here,
// whose @ and @@ say the configuration (OpenSMILES specification 3.8, opensmiles.org). Where a drawing is random, its copy
// is compared with the whole of it: a copy has to be the structure copied.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Resources } from 'openchemlib';
import { Doc, type BondDisplay } from '../src/model';
import type { Selection } from '../src/editor/editor';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { bracketsAround } from '../src/objects';
import { toMolfile } from '../src/chem/molfile';
import { addExplicitHydrogens, removableHydrogens } from '../src/chem/hydrogens';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { anglesTurn } from '../src/chem/perspective';
import { buildPose } from '../src/chem/pose3d';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { prepareTurn, sheetTurn, structuresOf, type PerspectiveHost } from '../src/editor/perspective';
import { addMolfile, molfileToSave } from '../src/io/chem-formats';
import { copiedDrawing, copiedIds } from '../src/io/extract-drawing';
import { embedDrawingOf } from '../src/io/picture-embed';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore (the vendored OPSIN has no types of its own here)
import { load, parse } from '../src/vendor/opsin/opsin.js';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
  const b = gunzipSync(readFileSync('public/opsin/opsin-data.dat'));
  load(new Int8Array(b.buffer, b.byteOffset, b.length));
}, 60000);
/** The SMILES of a structure, its drawn hydrogens left out. */
const canon = (s: string): string => {
  const m = RDKit.get_mol(s), smiles = m.get_smiles(), q = RDKit.get_mol(smiles), h = RDKit.get_mol(q.remove_hs());
  try { return h.get_smiles(); } finally { for (const x of [m, q, h]) x.delete(); }
};
const read = (doc: Doc): string => canon(toMolfile(doc, doc.atoms.keys()).molblock);
const named = (name: string): string => canon((JSON.parse(parse(name)) as { smiles: string }).smiles);
const SUGARS = { 'b-glc': 'beta-D-glucopyranose', 'a-man': 'alpha-D-mannopyranose', 'b-rib': 'beta-D-ribofuranose', adenosine: 'adenosine' };
const SMILES = {
  alanine: 'C[C@H](N)C(=O)O', menthol: 'O[C@@H]1C[C@H](C)CC[C@H]1C(C)C', decalin: 'C1CC[C@@H]2CCCC[C@H]2C1',
  steroid: 'C[C@@]12CCC[C@H]1[C@@H]1CC[C@H]3CCCC[C@]3(C)[C@H]1CC2', fluoroethanol: 'C[C@H](F)O', bicyclooctane: 'C1C[C@H]2CCC[C@H]2C1',
};
function drawn(smi: string): Doc {
  const m = RDKit.get_mol(smi), doc = new Doc();
  m.set_new_coords(true);
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
}
function template(id: string): Doc {
  const doc = new Doc();
  doc.bulk(() => placeTemplate(doc, templateById(id)!, freePlacement({ x: 300, y: 300 }, doc.style.bondLength), { noMerge: true }));
  return doc;
}
const withHydrogens = (doc: Doc) => doc.edit('H', () => { addExplicitHydrogens(doc, [...doc.atoms.keys()]); });
function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const pm = plainMeasure(doc);
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  ed.setTool('select');
  return ed;
}
/** Every atom but the hydrogens, and the bonds between them. */
function heavy(doc: Doc): Selection {
  const atoms = new Set([...doc.atoms.values()].filter((a) => a.z !== 1).map((a) => a.id));
  return { atoms, bonds: new Set([...doc.bonds.values()].filter((b) => atoms.has(b.a1) && atoms.has(b.a2)).map((b) => b.id)), captions: new Set(), arrows: new Set(), shapes: new Set() };
}
const WAYS: Record<string, (doc: Doc) => string> = {
  'Copy As SMILES': (doc) => canon(toMolfile(doc, heavy(doc).atoms).molblock),
  'Copy As Molfile': (doc) => canon(molfileToSave(doc, [...heavy(doc).atoms], '').molblock),
  Copy: (doc) => read(copiedDrawing(doc, heavy(doc))),
  'the drawing in a picture': (doc) => read(embedDrawingOf(doc, heavy(doc))),
  'Copy As CDXML': (doc) => read(readCdxml(writeCdxml(copiedDrawing(doc, heavy(doc)), { name: 'x.cdxml' })).doc),
  'Ctrl+drag': (doc) => read(copiedDrawing(doc, copiedIds(doc, heavy(doc)))),
};
/** The copies of `doc` that are another structure than `want`. */
const wrongCopies = (doc: Doc, want: string, what: string): string[] => Object.entries(WAYS).filter(([, f]) => f(doc) !== want).map(([way]) => `${what}: ${way}`);
const ANGLES: [number, number, number][] = [[20, 0, 0], [60, 0, 0], [90, 0, 0], [0, 40, 0], [0, 75, 0], [0, 100, 0], [0, 160, 0], [130, 37, 0], [250, 70, 0]];

describe('a structure copied without its drawn hydrogens', () => {
  it('a Haworth sugar turned in 3-D', () => {
    const wrong: string[] = [];
    let turns = 0;
    for (const [id, name] of Object.entries(SUGARS)) for (const hs of [true, false]) for (const at of ANGLES) {
      const doc = template(id), want = named(name);
      if (hs) withHydrogens(doc);
      let left = 0;
      doc.edit('Turn', () => { left = sheetTurn(doc, doc.atoms.keys()).apply(doc, anglesTurn(...at), true); });
      if (left) continue;
      turns++;
      wrong.push(...wrongCopies(doc, want, `${id} ${hs ? 'H ' : ''}${at}`));
    }
    expect(wrong).toEqual([]);
    expect(turns).toBeGreaterThan(50);
  }, 60000);
  it('another structure, flat, turned as a sheet, given its 3-D shape, or a ring drawn as a chair', async () => {
    const host: PerspectiveHost = { pose: async (mb, cues, len) => buildPose(mb, cues, len), smiles: async (mb) => canon(mb) };
    const wrong: string[] = [];
    let turns = 0;
    for (const [id, smi] of Object.entries(SMILES)) for (const kind of ['flat', 'sheet', 'shape', 'chair'] as const) for (const hs of [true, false]) for (const at of kind === 'flat' ? ANGLES.slice(0, 1) : kind === 'shape' ? (hs ? ANGLES.slice(4, 5) : []) : ANGLES) {
      const doc = drawn(smi), want = canon(smi);
      if (kind === 'chair') {
        const v = viewRingOf(doc, [[...doc.atoms.values()].find((a) => doc.degree(a.id) === 3)!.id]);
        if (!('ring' in v)) continue;
        doc.edit('Chair', () => stepRing(doc, v.ring, 'chair'));
      }
      if (hs) withHydrogens(doc);
      const turn = kind === 'shape' ? (await prepareTurn(doc, structuresOf(doc, doc.atoms.keys()), true, host)).turn : kind === 'flat' ? null : sheetTurn(doc, doc.atoms.keys());
      let left = 0;
      if (turn) doc.edit('Turn', () => { left = turn.apply(doc, anglesTurn(...at), true); });
      if (left || read(doc) !== want) continue;
      turns++;
      wrong.push(...wrongCopies(doc, want, `${id} ${kind} ${hs ? 'H ' : ''}${at}`));
    }
    expect(wrong).toEqual([]);
    expect(turns).toBeGreaterThan(100);
  }, 120000);
  /** A centre at (200, 200) with these groups: element, angle, how its bond is drawn. */
  const centre = (groups: [z: number, deg: number, look: BondDisplay][], more: Partial<{ order: number }>[] = []) => {
    const doc = new Doc();
    let c = 0;
    doc.bulk(() => {
      c = doc.addAtom(200, 200, 6).id;
      groups.forEach(([z, deg, look], i) => doc.addBond(c, doc.addAtom(200 + 14.4 * Math.cos(deg * Math.PI / 180), 200 - 14.4 * Math.sin(deg * Math.PI / 180), z).id, more[i]?.order ?? 1, look));
    });
    return { doc, c };
  };
  it('a center whose only wedge is on its hydrogen', () => {
    const { doc } = centre([[9, 90, 'solid'], [17, 210, 'solid'], [35, 330, 'solid'], [1, 30, 'wedge']]), want = read(doc);
    expect(want).toMatch(/@/);
    expect(wrongCopies(doc, want, 'CHFClBr')).toEqual([]);
  });
  it('a flat center drawn any way round, its hydrogen plain or on a wedge: never the mirror image', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const wrong: string[] = [];
    let seen = 0, without = 0;
    for (let n = 0; n < 1500; n++) {
      const at: number[] = [];
      while (at.length < 4) { const t = Math.floor(rnd() * 360); if (at.every((x) => Math.min(Math.abs(x - t), 360 - Math.abs(x - t)) > 25)) at.push(t); }
      const looks = at.map((): BondDisplay => (['solid', 'solid', 'wedge', 'hashWedge'] as const)[Math.floor(rnd() * 4)]);
      const { doc } = centre([[9, at[0], looks[0]], [17, at[1], looks[1]], [35, at[2], looks[2]], [1, at[3], looks[3]]]), want = read(doc);
      if (!/@/.test(want)) continue;
      seen++;
      const copy = copiedDrawing(doc, heavy(doc));
      if (copy.atoms.size === 4) without++;
      if (read(copy) !== want || WAYS['Copy As SMILES'](doc) !== want) wrong.push(`${at} ${looks} ${want} ${read(copy)}`);
    }
    expect(wrong).toEqual([]);
    expect(seen).toBeGreaterThan(500);
    // (and one that isn't needed is left out as before)
    expect(without).toBeGreaterThan(100);
  }, 60000);
  it('Hide Hydrogens keeps one whose center would read as the mirror image without it', () => {
    // (the methyl on a wedge with the two other groups below it and the hydrogen between them)
    const { doc, c } = centre([[6, 90, 'wedge'], [7, 210, 'solid'], [8, 330, 'solid'], [1, 270, 'solid']]), want = read(doc);
    expect(want).toMatch(/@/);
    expect(removableHydrogens(doc, [c])).toEqual([]);
    expect(wrongCopies(doc, want, 'aminoethanol')).toEqual([]);
  });
  it('the end of an allene, a P-H phosphine, an H typed as a label and one with a hydrogen bond', () => {
    const allene = new Doc();
    allene.bulk(() => {
      const [a, b, x, d, e] = [[0, 0], [14, 0], [28, 0], [-7, 12], [35, 12]].map(([u, v]) => allene.addAtom(200 + u, 200 + v, 6).id), h = allene.addAtom(193, 188, 1).id;
      allene.addBond(a, b, 2); allene.addBond(b, x, 2); allene.addBond(a, d, 1); allene.addBond(x, e, 1); allene.addBond(a, h, 1, 'wedge');
    });
    expect(copiedDrawing(allene, heavy(allene)).atoms.size).toBe(6);
    const phos = new Doc();
    phos.bulk(() => {
      const p = phos.addAtom(200, 200, 15).id;
      phos.addBond(p, phos.addAtom(188, 207, 6).id, 1); phos.addBond(p, phos.addAtom(212, 207, 17).id, 1); phos.addBond(p, phos.addAtom(200, 186, 1).id, 1, 'wedge');
    });
    expect(copiedDrawing(phos, heavy(phos)).atoms.size).toBe(4);
    const typed = centre([[9, 90, 'solid'], [17, 210, 'solid'], [35, 330, 'solid'], [1, 30, 'wedge']]);
    typed.doc.edit('Label', () => { const h = [...typed.doc.atoms.values()].find((a) => a.z === 1)!; typed.doc.updateAtom(h.id, { label: 'H' }); });
    expect(wrongCopies(typed.doc, read(typed.doc), 'typed H')).toEqual([]);
    const bonded = centre([[9, 90, 'solid'], [17, 210, 'solid'], [35, 330, 'solid'], [1, 30, 'wedge']]), want = read(bonded.doc);
    bonded.doc.edit('H bond', () => { const h = [...bonded.doc.atoms.values()].find((a) => a.z === 1)!; bonded.doc.addBond(h.id, bonded.doc.addAtom(240, 170, 8).id, 1, 'hydrogen'); });
    const sel = heavy(bonded.doc);
    sel.atoms.delete([...bonded.doc.atoms.values()].find((a) => a.z === 8)!.id);
    expect(read(copiedDrawing(bonded.doc, { ...sel, bonds: new Set() }))).toBe(want);
  });
  it('a repeat group with that hydrogen inside its brackets is still written whole', () => {
    // CH3-[CHF]3-CH3, its hydrogen on the only wedge
    const doc = new Doc();
    doc.edit('d', () => {
      const [a, c, b] = [[0, 0], [12.5, 7.2], [25, 0]].map(([x, y]) => doc.addAtom(200 + x, 200 + y, 6).id);
      doc.addBond(a, c, 1); doc.addBond(c, b, 1);
      doc.addBond(c, doc.addAtom(206, 219, 9).id, 1); doc.addBond(c, doc.addAtom(219, 219, 1).id, 1, 'wedge');
      const [l, r] = bracketsAround({ x1: 203, y1: 196, x2: 222, y2: 226 }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: '3' });
    });
    const whole = molfileToSave(doc, [...doc.atoms.keys()], '').molblock, part = molfileToSave(doc, [...heavy(doc).atoms], '').molblock;
    expect(whole).toMatch(/MUL/);
    expect(part).toMatch(/MUL/);
    expect(canon(part)).toBe(canon(whole));
    expect(canon(whole).match(/F/g)).toHaveLength(3);
  });
  it('part of it, without a group the center has, brings no hydrogen', () => {
    const doc = drawn(SMILES.alanine);
    withHydrogens(doc);
    const c = [...doc.atoms.values()].find((a) => a.z === 6 && doc.neighbors(a.id).some((n) => n.z === 7))!, sel = heavy(doc);
    sel.atoms.delete(doc.neighbors(c.id).find((n) => n.z === 7)!.id);
    sel.bonds = new Set([...sel.bonds].filter((b) => sel.atoms.has(doc.bonds.get(b)!.a1) && sel.atoms.has(doc.bonds.get(b)!.a2)));
    expect([...copiedDrawing(doc, sel).atoms.values()].some((a) => a.z === 1)).toBe(false);
  });
  it('Cut takes that hydrogen out too, and Reaction Step copies it', () => {
    const make = () => { const doc = template('b-glc'); withHydrogens(doc); doc.edit('Turn', () => { sheetTurn(doc, doc.atoms.keys()).apply(doc, anglesTurn(60, 0, 0), true); }); return doc; };
    const want = named(SUGARS['b-glc']), doc = make(), ed = editorOf(doc);
    ed.sel = heavy(doc);
    const { took } = ed.cutTargets(), copy = copiedDrawing(doc, took);
    expect(read(copy)).toBe(want);
    expect(copy.atoms.size).toBeGreaterThan(heavy(doc).atoms.size);
    expect([...copy.atoms.keys()].filter((id) => !took.atoms.has(id))).toEqual([]);
    const next = make(), ed2 = editorOf(next);
    ed2.sel = heavy(next);
    ed2.reactionStep('right');
    expect(canon(toMolfile(next, ed2.sel.atoms).molblock)).toBe(want);
  });
  it('a hydrogen whose bond was Shift+clicked out is copied with its center, and cut with it', () => {
    const { doc, c } = centre([[9, 90, 'solid'], [17, 210, 'solid'], [35, 330, 'solid'], [1, 30, 'wedge']]), want = read(doc), ed = editorOf(doc);
    const h = [...doc.atoms.values()].find((a) => a.z === 1)!.id, bond = doc.bondBetween(c, h)!.id;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const click = (hit: unknown) => (ed as any).toggleSel(hit);
    for (const id of doc.atoms.keys()) if (id !== h) click({ kind: 'atom', id });
    click({ kind: 'bond', id: bond });
    click({ kind: 'bond', id: bond });
    expect(ed.sel.atoms.has(h)).toBe(false);
    expect(read(copiedDrawing(doc, ed.copySelection()))).toBe(want);
    // (as cut() in main.ts deletes what it copied)
    const notes = ed.selectionNotes(), { took, hydrogens } = ed.cutTargets();
    expect(hydrogens).toEqual([h]);
    for (const x of hydrogens!) notes!.own.add(x);
    ed.selectWithNotes(took, notes);
    ed.deleteSelection({ asIs: true, whole: true });
    expect(doc.atoms.size).toBe(0);
  });
});
