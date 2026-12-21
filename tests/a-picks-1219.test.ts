// @vitest-environment jsdom
//
// Four choices the maintainer made: Flip, Preserve Stereochemistry keeps a Haworth ring's bold
// front edge; the bicyclic decalin and hydrindane templates are named cis and come with trans ones;
// a plain Flip of a structure that is its own mirror image (meso, achiral) says nothing of the
// enantiomer; and one rule for the typed species a whole drawing counts.
//
// Sources of the molecules (isomeric SMILES as PubChem lists them, or as written here):
// - the Haworth sugars and nucleosides: the templates' own (each compared with itself as drawn).
// - trans-hydrindane ((3aS,7aS)-octahydro-1H-indene, its enantiomer PubChem CID 638055) and
//   cis-hydrindane: PubChem CIDs 643588 and 643587. trans- and cis-decalin written as PubChem
//   writes the hydrindanes, the second ring one carbon longer (as tests/stereo-cleanup-ring.test.ts
//   has them; IUPAC 2013 recommendations, P-93.5.1.1). The chairs fused cis and trans: Eliel &
//   Wilen, Stereochemistry of Organic Compounds (Wiley, 1994), section 11-5.
// - meso-tartaric acid and L-(+)-tartaric acid: PubChem CIDs 447315 and 444305.
// - pyridinium (PubChem CID 4282 is pyridinium chloride), sulfate SO4²⁻ (PubChem CID 1117) and the
//   neutral reagents DMAP and dichloromethane: textbook species, the ions' charges as IUPAC names
//   them. Magnesium chloride: PubChem CID 5360315, [Mg+2].[Cl-].[Cl-]; aluminium chloride AlCl3
//   (PubChem CID 24012), written as its ions Al³⁺ and three Cl⁻.
// - trans-(1R,2R)-2-methylcyclopentan-1-ol: PubChem CID 32804; penta-2,3-diene: PubChem CID 136378.
// - Haworth projections (IUPAC Nomenclature of Carbohydrates, 2-Carb-7.2, Pure Appl. Chem. 1996, 68,
//   1919; any organic chemistry textbook's carbohydrate chapter): a D-sugar drawn with its ring O at
//   the back right and its front edge bold has each group that is on the right in the Fischer
//   projection below the ring and its last CH2OH above; a β anomer has its anomeric OH on the same
//   face as that CH2OH. So β-D-glucopyranose (PubChem CID 64689): C1 OH up, C2 down, C3 up, C4 down,
//   C5 CH2OH up; β-D-ribofuranose (CID 447347) and adenosine (CID 60961, the base at C1'): C1 group
//   up, C2 OH down, C3 OH down, C4 CH2OH up; β-D-fructofuranose (CID 439709): C2 OH up and C1H2OH
//   down, C3 OH up, C4 OH down, C5 CH2OH up. The tests read each group's face from the drawing's
//   geometry themselves (faceSignature), not with the code under test.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { Doc, type Caption } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile, drawingMolfileToKeep, drawingSpecies, molfileToSave, writeMolFile } from '../src/io/chem-formats';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { flipChangedMolecule, flipMadeOtherMolecule, flipMolfile, flipStructureAtoms } from '../src/chem/flip-mirror';
import { drawingSmilesWith } from '../src/io/office-options';
import { smilesLine, writeBatchItem } from '../src/io/batch-convert';
import { structureMolfile } from '../src/sheet/structure-doc';
import { groupedIons, placeSpecies } from '../src/chem/species';
import { haworthRings } from '../src/chem/haworth';
import { withFrameContents } from '../src/editor/arrange';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const canonical = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };
const molSmiles = async (mb: string): Promise<string | null> => { const m = RDKit.get_mol(mb); if (!m) return null; try { return m.get_smiles() as string; } finally { m.delete(); } };
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };

function template(id: string): Doc {
  const doc = new Doc();
  doc.bulk(() => placeTemplate(doc, templateById(id)!, { ...freePlacement({ x: 200, y: 200 }, doc.style.bondLength), mirror: false }));
  return doc;
}
function drawn(smi: string, x = 200, y = 200, doc = new Doc()): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  doc.bulk(() => addMolfile(doc, m.get_molblock(), x, y));
  m.delete();
  return doc;
}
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
const selectAll = (ed: Editor, doc: Doc) => { ed.sel.atoms = new Set(doc.atoms.keys()); ed.sel.bonds = new Set(doc.bonds.keys()); };
const looks = (doc: Doc) => [...doc.bonds.values()].map((b) => b.display);


describe('Flip, Preserve Stereochemistry keeps a Haworth ring\'s bold front edge', () => {
  const keepsEdge = (id: string, want: string) => {
    for (const axis of ['h', 'v'] as const) {
      const doc = template(id);
      const before = looks(doc);
      const ed = editorOf(doc);
      selectAll(ed, doc);
      const steps = doc.topStep;
      ed.flip(axis, true);
      // the same bonds bold, none turned hashed, and the same molecule
      expect([id, axis, looks(doc)]).toEqual([id, axis, before]);
      expect(smilesOf(doc), `${id} ${axis}`).toBe(want);
      // (one undo step takes it all back)
      expect(doc.topStep).not.toBe(steps);
      doc.undo();
      expect(smilesOf(doc)).toBe(want);
    }
  };
  // (each compared with the template as drawn: the engine reads the configurations its bold edge and
  // its groups show, before and after)
  it('β-D-glucopyranose, left to right and top to bottom', () => keepsEdge('b-glc', smilesOf(template('b-glc'))));
  it('β-D-ribofuranose, left to right and top to bottom', () => keepsEdge('b-rib', smilesOf(template('b-rib'))));
  it('every Haworth sugar and nucleoside template keeps its molecule and its bold edge', () => {
    for (const id of ['a-glc', 'b-gal', 'a-man', 'b-glcnac', 'b-glca', 'a-fuc', 'a-rha', 'a-rib', 'b-drib', 'a-ara', 'b-fru', 'a-fru', 'adenosine', 'thymidine', 'atp']) {
      for (const axis of ['h', 'v'] as const) {
        const doc = template(id);
        const want = smilesOf(doc), before = looks(doc);
        const ed = editorOf(doc);
        selectAll(ed, doc);
        ed.flip(axis, true);
        expect([id, axis, looks(doc)]).toEqual([id, axis, before]);
        expect(smilesOf(doc), `${id} ${axis}`).toBe(want);
      }
    }
  });
  it('a plain flip still makes the mirror image of a Haworth sugar (its bold edge kept, as before)', () => {
    const doc = template('b-glc');
    const ed = editorOf(doc);
    selectAll(ed, doc);
    expect(ed.flip('h')).toBe('stereo');
    expect(smilesOf(doc)).not.toBe(smilesOf(template('b-glc')));
  });
});

// The ring of a Haworth drawing, found here from its bold front edge: the shortest cycle through a bold bond.
function boldRing(doc: Doc): number[] {
  const bold = [...doc.bonds.values()].find((b) => b.display === 'bold')!;
  const prev = new Map<number, number>([[bold.a2, -1]]);
  const queue = [bold.a2];
  while (queue.length) {
    const at = queue.shift()!;
    if (at === bold.a1) break;
    for (const bid of doc.adj.get(at) ?? []) {
      if (bid === bold.id) continue;
      const b = doc.bonds.get(bid)!;
      const to = b.a1 === at ? b.a2 : b.a1;
      if (!prev.has(to)) { prev.set(to, at); queue.push(to); }
    }
  }
  const ring: number[] = [];
  for (let at = bold.a1; at !== -1; at = prev.get(at)!) ring.push(at);
  return ring;
}
const nbrs = (doc: Doc, id: number) => (doc.adj.get(id) ?? []).map((bid) => { const b = doc.bonds.get(bid)!; return b.a1 === id ? b.a2 : b.a1; });
/**
 * Each ring atom's groups as the drawing shows them: for each group atom bonded to a ring atom, the
 * face it is on (toward the back edge of the ring or away from it, n running from the bold front
 * edge's middle to the ring's middle) times the ring's turn as seen from above (its signed area in
 * the frame of the front edge and n). The configuration a Haworth projection shows is this signature
 * (the turn of the ring seen from above, each group up or down); it stays through any turn on the
 * page, and a mirror image has every sign the other way.
 */
function faceSignature(doc: Doc, ring: number[]): Map<string, number> {
  const P = (id: number) => doc.atoms.get(id)!;
  const boldAtoms = [...new Set([...doc.bonds.values()].filter((b) => b.display === 'bold' && ring.includes(b.a1) && ring.includes(b.a2)).flatMap((b) => [b.a1, b.a2]))];
  const mid = (ids: number[]) => ({ x: ids.reduce((s, id) => s + P(id).x, 0) / ids.length, y: ids.reduce((s, id) => s + P(id).y, 0) / ids.length });
  const front = mid(boldAtoms), centre = mid(ring);
  const l = Math.hypot(centre.x - front.x, centre.y - front.y);
  const n = { x: (centre.x - front.x) / l, y: (centre.y - front.y) / l }, u = { x: -n.y, y: n.x };
  const q = ring.map((id) => ({ a: P(id).x * u.x + P(id).y * u.y, b: P(id).x * n.x + P(id).y * n.y }));
  const area = q.reduce((s, p, i) => s + p.a * q[(i + 1) % q.length].b - q[(i + 1) % q.length].a * p.b, 0);
  const out = new Map<string, number>();
  for (const r of ring) for (const g of nbrs(doc, r)) {
    if (ring.includes(g)) continue;
    const side = (P(g).x - P(r).x) * n.x + (P(g).y - P(r).y) * n.y;
    out.set(`${r}-${g}`, Math.sign(side) * Math.sign(area));
  }
  return out;
}
/** The faces of a Haworth sugar drawn as placed, by carbon number: each group atom bonded to a ring atom, up (+1: toward the back edge, up the page) or down. */
function facesByCarbon(doc: Doc, kind: 'pyranose' | 'furanose' | 'ketofuranose'): Record<string, number> {
  const ring = boldRing(doc);
  const P = (id: number) => doc.atoms.get(id)!;
  const ringO = ring.find((id) => P(id).z === 8 && !P(id).label)!;
  const exo = (id: number) => nbrs(doc, id).filter((x) => !ring.includes(x));
  // (C1, or a ketose's C2: the ring carbon next to the ring O with a group of O or N, or two groups)
  const [first] = nbrs(doc, ringO).filter((id) => kind === 'ketofuranose' ? exo(id).length === 2 : exo(id).some((g) => P(g).z !== 6));
  const order = [first];
  while (order.length < ring.length - 1) order.push(nbrs(doc, order[order.length - 1]).find((x) => ring.includes(x) && x !== ringO && !order.includes(x))!);
  const start = kind === 'ketofuranose' ? 2 : 1;
  const out: Record<string, number> = {};
  order.forEach((id, k) => {
    for (const g of exo(id)) out[`C${k + start}${P(g).z === 6 ? 'C' : P(g).z === 7 ? 'N' : 'O'}`] = Math.sign(P(id).y - P(g).y);
  });
  return out;
}
const TEXTBOOK_FACES: Record<string, ['pyranose' | 'furanose' | 'ketofuranose', Record<string, number>]> = {
  'b-glc': ['pyranose', { C1O: 1, C2O: -1, C3O: 1, C4O: -1, C5C: 1 }],
  'b-rib': ['furanose', { C1O: 1, C2O: -1, C3O: -1, C4C: 1 }],
  'adenosine': ['furanose', { C1N: 1, C2O: -1, C3O: -1, C4C: 1 }],
  'b-fru': ['ketofuranose', { C2O: 1, C2C: -1, C3O: 1, C4O: -1, C5C: 1 }],
};

describe('Flip, Preserve Stereochemistry on a Haworth ring turned on the page keeps every configuration', () => {
  it('the templates are drawn as the textbook Haworth projections (the faces these tests start from)', () => {
    for (const [id, [kind, want]] of Object.entries(TEXTBOOK_FACES)) expect([id, facesByCarbon(template(id), kind)]).toEqual([id, want]);
  });
  for (const id of Object.keys(TEXTBOOK_FACES)) {
    it(`${id}, turned 90°, 45° and 30° and flipped either way: each group's face kept, its bold edge kept`, () => {
      for (const deg of [90, 45, 30, -30]) {
        for (const axis of ['h', 'v'] as const) {
          const doc = template(id);
          const ed = editorOf(doc);
          selectAll(ed, doc);
          ed.rotateBy(deg);
          const ring = boldRing(doc), before = faceSignature(doc, ring), looked = looks(doc), smi = smilesOf(doc);
          ed.flip(axis, true);
          expect([id, deg, axis, looks(doc)]).toEqual([id, deg, axis, looked]);
          expect([id, deg, axis, faceSignature(doc, ring)]).toEqual([id, deg, axis, before]);
          expect(smilesOf(doc), `${id} ${deg} ${axis}`).toBe(smi);
        }
      }
    });
  }
  it('every Haworth template, axis-aligned: each group\'s face kept (C4 and C5 too, which the engine does not read), and a plain flip turns every one', () => {
    for (const id of ['b-glc', 'a-glc', 'b-gal', 'a-man', 'b-glcnac', 'b-glca', 'a-fuc', 'a-rha', 'b-rib', 'a-rib', 'b-drib', 'a-ara', 'b-fru', 'a-fru', 'adenosine', 'thymidine', 'atp']) {
      for (const axis of ['h', 'v'] as const) {
        const doc = template(id);
        const ring = boldRing(doc), before = faceSignature(doc, ring);
        const ed = editorOf(doc);
        selectAll(ed, doc);
        ed.flip(axis, true);
        expect([id, axis, faceSignature(doc, ring)]).toEqual([id, axis, before]);
        const plain = template(id);
        const pe = editorOf(plain);
        selectAll(pe, plain);
        pe.flip(axis);
        const turned = faceSignature(plain, ring);
        expect([id, axis, [...turned.values()]]).toEqual([id, axis, [...before.values()].map((v) => -v)]);
      }
    }
  });
  it('a group atom drawn with depth keeps its depth: the turn moves the group within the page', () => {
    const doc = template('b-glc');
    const ring = boldRing(doc);
    const ch2oh = nbrs(doc, ring.find((id) => nbrs(doc, id).some((g) => !ring.includes(g) && doc.atoms.get(g)!.z === 6))!).find((g) => !ring.includes(g))!;
    doc.bulk(() => doc.updateAtom(ch2oh, { depth: 5 }));
    const ed = editorOf(doc);
    selectAll(ed, doc);
    ed.flip('h', true);
    expect(doc.atoms.get(ch2oh)!.depth).toBe(5);
  });
});

describe('Flip, Preserve Stereochemistry falls back to the ordinary flip when the engine reads the turned ring as another molecule', () => {
  // main.ts's flipSelection, run with what it uses
  const src = readFileSync(`${process.cwd()}/src/main.ts`, 'utf8').replace(/\r\n/g, '\n');
  const flipSelectionWith = (doc: Doc, ed: Editor, smiles: (mb: string) => Promise<string | null>, said: string[]) => {
    const start = 'function flipSelection(axis: \'h\' | \'v\', keep: boolean): void {';
    const at = src.indexOf(start);
    expect(at).toBeGreaterThan(-1);
    const js = ts.transpileModule(src.slice(at, src.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const deps = {
      doc, editor: ed, chem: { ready: true, molToSmiles: smiles }, deckNow: () => null,
      flipStructureAtoms, flipMolfile, flipChangedMolecule, flipMadeOtherMolecule,
      undo: () => ed.undo(), flash: (m: string) => said.push(m), flipped: () => {},
      withFrameContents, siActive: () => false, sheetActive: () => false, docActive: () => false, settlePendingEdits: () => {},
    };
    return new Function(...Object.keys(deps), `${js}; return flipSelection;`)(...Object.values(deps)) as (axis: 'h' | 'v', keep: boolean) => void;
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));
  it('undone and done again as any ring (bold edge hashed, the molecule kept), still one undo step', async () => {
    const doc = template('b-glc');
    const looked = looks(doc), want = smilesOf(doc);
    const ed = editorOf(doc);
    selectAll(ed, doc);
    const said: string[] = [];
    // (an engine that reads the turned ring as another molecule)
    let n = 0;
    flipSelectionWith(doc, ed, async () => `X${n++}`, said)('h', true);
    await settle();
    expect(said).toHaveLength(1);
    expect(looks(doc)).toContain('hash');
    expect(smilesOf(doc)).toBe(want);
    doc.undo();
    expect(looks(doc)).toEqual(looked);
    expect(doc.undo()).toBeFalsy();
  });
  it('kept as turned when the engine reads the same molecule', async () => {
    const doc = template('b-glc');
    const looked = looks(doc);
    const ed = editorOf(doc);
    selectAll(ed, doc);
    const said: string[] = [];
    flipSelectionWith(doc, ed, molSmiles, said)('h', true);
    await settle();
    expect(said).toEqual([]);
    expect(looks(doc)).toEqual(looked);
  });
});

describe('Flip, Preserve Stereochemistry takes only a ring drawn as a Haworth projection the Haworth way', () => {
  // PubChem CID 32804
  const TRANS_METHYLCYCLOPENTANOL = 'C[C@@H]1CCC[C@H]1O';
  const boldened = () => {
    const doc = drawn(TRANS_METHYLCYCLOPENTANOL);
    // (two ring bonds in a run, neither touching a stereocenter or its wedge: the CH2–CH2 bonds C3–C4 and C4–C5)
    const centres = new Set([...doc.bonds.values()].filter((b) => b.display !== 'solid').flatMap((b) => [b.a1, b.a2]));
    const ch2 = new Set([...doc.atoms.values()].filter((a) => a.z === 6 && !centres.has(a.id) && nbrs(doc, a.id).length === 2).map((a) => a.id));
    const far = [...doc.bonds.values()].filter((b) => ch2.has(b.a1) && ch2.has(b.a2));
    expect(far).toHaveLength(2);
    doc.bulk(() => { for (const b of far) doc.updateBond(b.id, { display: 'bold' }); });
    return doc;
  };
  it('a cyclopentane drawn flat with wedges and two ring bonds away from its stereocenters set bold keeps its configuration', () => {
    expect(smilesOf(drawn(TRANS_METHYLCYCLOPENTANOL))).toBe(canonical(TRANS_METHYLCYCLOPENTANOL));
    expect(smilesOf(boldened())).toBe(canonical(TRANS_METHYLCYCLOPENTANOL));
    for (const axis of ['h', 'v'] as const) {
      const doc = boldened();
      expect(haworthRings(doc, new Set(doc.atoms.keys()))).toEqual([]);
      const ed = editorOf(doc);
      selectAll(ed, doc);
      ed.flip(axis, true);
      expect(smilesOf(doc), axis).toBe(canonical(TRANS_METHYLCYCLOPENTANOL));
    }
  });
  it('the same ring set bold but drawn flat with no wedges, its groups plain, is not a Haworth ring either (drawn as deep as it is wide)', () => {
    const doc = boldened();
    doc.bulk(() => { for (const b of doc.bonds.values()) if (b.display !== 'bold' && b.display !== 'solid') doc.updateBond(b.id, { display: 'solid' }); });
    expect(haworthRings(doc, new Set(doc.atoms.keys()))).toEqual([]);
  });
});

const TRANS_DECALIN = 'C1CC[C@H]2CCCC[C@@H]2C1', CIS_DECALIN = 'C1CC[C@H]2CCCC[C@H]2C1';
// PubChem CIDs 643588 (and its enantiomer 638055) and 643587
const TRANS_HYDRINDANE = 'C1CC[C@H]2CCC[C@@H]2C1', TRANS_HYDRINDANE_ENANT = 'C1CC[C@@H]2CCC[C@H]2C1', CIS_HYDRINDANE = 'C1CC[C@H]2CCC[C@H]2C1';

describe('the bicyclic decalin and hydrindane templates say cis or trans, and their chairs read so', () => {
  it('cis-decalin and cis-hydrindane are named cis and read cis from their chairs', () => {
    expect(templateById('bicyclo440')!.name).toBe('cis-Bicyclo[4.4.0]decane (cis-decalin)');
    expect(templateById('bicyclo430')!.name).toBe('cis-Bicyclo[4.3.0]nonane (cis-hydrindane)');
    expect(smilesOf(template('bicyclo440'))).toBe(canonical(CIS_DECALIN));
    expect(smilesOf(template('bicyclo430'))).toBe(canonical(CIS_HYDRINDANE));
  });
  it('trans-decalin and trans-hydrindane are new beside them and read trans from their chairs', () => {
    const td = templateById('bicyclo440-trans')!, th = templateById('bicyclo430-trans')!;
    expect([td.name, td.group]).toEqual(['trans-Bicyclo[4.4.0]decane (trans-decalin)', 'bicyclics']);
    expect([th.name, th.group]).toEqual(['trans-Bicyclo[4.3.0]nonane (trans-hydrindane)', 'bicyclics']);
    expect(smilesOf(template('bicyclo440-trans'))).toBe(canonical(TRANS_DECALIN));
    // (trans-hydrindane is chiral: the template draws one of the pair)
    expect([canonical(TRANS_HYDRINDANE), canonical(TRANS_HYDRINDANE_ENANT)]).toContain(smilesOf(template('bicyclo430-trans')));
  });
});

// PubChem CIDs 447315 and 444305
// ((2R,3S)- and (2R,3R)-2,3-dihydroxybutanedioic acid)
const MESO_TARTARIC = '[C@@H]([C@@H](C(=O)O)O)(C(=O)O)O', L_TARTARIC = '[C@@H]([C@H](C(=O)O)O)(C(=O)O)O';

describe('a plain Flip of a structure that is its own mirror image says nothing of the enantiomer', () => {
  const flipSays = async (doc: Doc) => {
    const ed = editorOf(doc);
    selectAll(ed, doc);
    const ids = flipStructureAtoms(doc, ed.sel.atoms, ed.sel.bonds);
    const before = flipMolfile(doc, ids);
    const r = ed.flip('h');
    return { r, other: await flipMadeOtherMolecule(before, flipMolfile(doc, ids), molSmiles) };
  };
  it('meso-tartaric acid drawn flat with wedges, and cis-decalin drawn as chairs: the same molecule', async () => {
    const meso = drawn(MESO_TARTARIC);
    expect(smilesOf(meso)).toBe(canonical(MESO_TARTARIC));
    expect(await flipSays(meso)).toEqual({ r: 'stereo', other: false });
    expect(await flipSays(template('cis-decalin'))).toEqual({ r: 'stereo', other: false });
  });
  it('L-tartaric acid and β-D-glucopyranose (chiral): the enantiomer, said as before', async () => {
    expect(await flipSays(drawn(L_TARTARIC))).toEqual({ r: 'stereo', other: true });
    expect(await flipSays(template('b-glc-chair'))).toEqual({ r: 'stereo', other: true });
  });
  it('the warning is kept for chirality the engine can\'t read: penta-2,3-diene drawn with a wedge', async () => {
    // (penta-2,3-diene, PubChem CID 136378: an allene, chiral about its C=C=C axis, which the engine
    // reads as CC=C=CC either way)
    const doc = drawn('CC=C=CC');
    const end = [...doc.bonds.values()].find((b) => b.order === 1)!;
    doc.bulk(() => doc.updateBond(end.id, { display: 'wedge' }));
    expect(await flipSays(doc)).toEqual({ r: 'stereo', other: true });
  });
  it('the warning is kept when the engine can\'t read the structures', async () => {
    expect(await flipMadeOtherMolecule('x', 'y', async () => null)).toBe(true);
  });
});

describe('one rule for the typed species a whole drawing counts', () => {
  const PYRIDINIUM = 'c1cc[nH+]cc1';
  const cap = (doc: Doc, text: string, x: number, y: number, more: Partial<Caption> = {}) => {
    let c!: Caption;
    doc.bulk(() => { c = doc.addCaption({ x, y, runs: [{ text }], justify: 'left', ...more }); });
    return c;
  };
  const center = (doc: Doc) => { const as = [...doc.atoms.values()]; return { x: as.reduce((s, a) => s + a.x, 0) / as.length, y: as.reduce((s, a) => s + a.y, 0) / as.length }; };
  const groupAll = (doc: Doc, c: Caption) => doc.bulk(() => { for (const a of doc.atoms.values()) doc.updateAtom(a.id, { grp: 7 }); doc.updateCaption(c.id, { grp: 7 }); });
  const texts = (doc: Doc) => drawingSpecies(doc).map((s) => s.text);

  it('typed neutral text beside or grouped with a structure does not count; set to Chemical it does', () => {
    const doc = drawn('CCO');
    const c = center(doc);
    const dmap = cap(doc, 'DMAP', c.x + 80, c.y);
    cap(doc, 'CH2Cl2', c.x, c.y + 80);
    expect(texts(doc)).toEqual([]);
    // (grouped, a neutral reagent is still not part of the compound: only a typed ion grouped with it is)
    groupAll(doc, dmap);
    expect(texts(doc)).toEqual([]);
    const forced = drawn('CCO');
    const f = center(forced);
    cap(forced, 'CH2Cl2', f.x + 80, f.y, { chem: true });
    expect(texts(forced)).toEqual(['CH2Cl2']);
  });
  it('a typed ion that balances the drawn charge counts; a "Na+" note beside a neutral compound does not', () => {
    const salt = drawn(PYRIDINIUM);
    const c = center(salt);
    cap(salt, 'Cl-', c.x + 60, c.y);
    expect(texts(salt)).toEqual(['Cl']);
    const neutral = drawn('CCO');
    const n = center(neutral);
    cap(neutral, 'Na+', n.x + 60, n.y);
    expect(texts(neutral)).toEqual([]);
  });
  it('the compound\'s name or number grouped with it is a label, not a second compound: ethanol grouped with "EtOH" or "IV" is ethanol', async () => {
    for (const text of ['EtOH', 'IV', 'THF']) {
      const doc = drawn('CCO');
      const c = center(doc);
      groupAll(doc, cap(doc, text, c.x, c.y + 40));
      expect([text, texts(doc)]).toEqual([text, []]);
      expect([text, await molSmiles(writeMolFile(doc).text)]).toEqual([text, canonical(ETHANOL)]);
      expect([text, await drawingSmilesWith(doc, molSmiles)]).toEqual([text, canonical(ETHANOL)]);
    }
  });
  it('a grouped typed ion still counts', () => {
    const doc = drawn(PYRIDINIUM);
    const c = center(doc);
    groupAll(doc, cap(doc, 'Cl-', c.x + 200, c.y + 200));
    expect(texts(doc)).toEqual(['Cl']);
  });
  const netCharge = (smi: string) => { const m = RDKit.get_mol(smi); try { return (JSON.parse(m.get_json()).molecules[0].atoms as { chg?: number }[]).reduce((q, a) => q + (a.chg ?? 0), 0); } finally { m.delete(); } };
  it('an ion typed once that stands for two or three is written that many times, so the file is neutral', async () => {
    // Mg²⁺ drawn, one Cl⁻ typed: MgCl2 (PubChem CID 5360315)
    const mg = drawn('[Mg+2]');
    const c = center(mg);
    cap(mg, 'Cl-', c.x + 60, c.y);
    expect(texts(mg)).toEqual(['Cl', 'Cl']);
    const mgSmiles = (await molSmiles(writeMolFile(mg).text))!;
    expect(mgSmiles).toBe(canonical('[Mg+2].[Cl-].[Cl-]'));
    expect(netCharge(mgSmiles)).toBe(0);
    expect(await molSmiles(drawingMolfileToKeep(mg))).toBe(canonical('[Mg+2].[Cl-].[Cl-]'));
    // Al³⁺ drawn with two Cl⁻ typed: no set of them balances it, so the nearest is written three times (AlCl3)
    const al = drawn('[Al+3]');
    const a = center(al);
    cap(al, 'Cl-', a.x + 60, a.y);
    cap(al, 'Cl-', a.x - 120, a.y);
    const alSmiles = (await molSmiles(writeMolFile(al).text))!;
    // (aluminium chloride AlCl3, PubChem CID 24012, written as its ions)
    expect(alSmiles).toBe(canonical('[Al+3].[Cl-].[Cl-].[Cl-]'));
    expect(netCharge(alSmiles)).toBe(0);
  });
  it('an ion that would need the drawn structure twice (one pyridinium, one SO4 2−) is left out, not written unbalanced', async () => {
    const doc = drawn(PYRIDINIUM);
    const c = center(doc);
    cap(doc, 'SO4 2-', c.x + 60, c.y);
    expect(drawingSpecies(doc)).toEqual([]);
    // (never pyridinium with one sulfate, net charge −1)
    expect(netCharge((await molSmiles(writeMolFile(doc).text))!)).not.toBe(-1);
    // (drawn twice, the salt is balanced and counted)
    const two = drawn(`${PYRIDINIUM}.${PYRIDINIUM}`);
    const t = center(two);
    cap(two, 'SO4 2-', t.x + 60, t.y);
    const smi = (await molSmiles(writeMolFile(two).text))!;
    expect(netCharge(smi)).toBe(0);
    expect(smi.split('.')).toHaveLength(3);
  });
  it('a drawing of typed text alone is that text, every species', () => {
    const doc = new Doc();
    cap(doc, 'CH2Cl2', 0, 0);
    expect(texts(doc)).toEqual(['CH2Cl2']);
  });

  // a drawing of ethanol with DMAP typed beside it: every whole-drawing path writes ethanol alone
  const ethanolAndDmap = () => { const doc = drawn('CCO'); const c = center(doc); cap(doc, 'DMAP', c.x + 80, c.y); return doc; };
  const ETHANOL = 'CCO';
  it('Save As MOL and Export Molfile (the molfile writer), Copy as Molfile Text of a cell or a document\'s figure', async () => {
    const doc = ethanolAndDmap();
    expect(await molSmiles(writeMolFile(doc).text)).toBe(canonical(ETHANOL));
    expect(await molSmiles(molfileToSave(doc, [...doc.atoms.keys()]).molblock)).toBe(canonical(ETHANOL));
  });
  it('Batch Convert, to molfiles and to a SMILES list', async () => {
    const doc = ethanolAndDmap();
    const mol = await writeBatchItem({ name: 'x', doc }, 'mol');
    expect(await molSmiles(String(mol))).toBe(canonical(ETHANOL));
    expect(await smilesLine({ name: 'x', doc }, { style: doc.style, smilesToMol: async () => null, molToSmiles: molSmiles })).toBe(`${canonical(ETHANOL)}\tx`);
  });
  it('a picture\'s alt text in PowerPoint and Word', async () => {
    expect(await drawingSmilesWith(ethanolAndDmap(), molSmiles)).toBe(canonical(ETHANOL));
  });
  it('an SI compound\'s structure and a spreadsheet cell\'s structure', async () => {
    const doc = ethanolAndDmap();
    expect(await molSmiles(drawingMolfileToKeep(doc))).toBe(canonical(ETHANOL));
    expect(await molSmiles(structureMolfile(doc.contents(), doc.style).molblock!)).toBe(canonical(ETHANOL));
    // (and set to Chemical, DMAP counts on both)
    const g = ethanolAndDmap();
    g.bulk(() => g.updateCaption([...g.captions.values()][0].id, { chem: true }));
    expect((await molSmiles(drawingMolfileToKeep(g)))!.split('.')).toHaveLength(2);
    expect((await molSmiles(structureMolfile(g.contents(), g.style).molblock!))!.split('.')).toHaveLength(2);
  });

  // Copy as SMILES and Copy as Molfile Text on the canvas: main.ts's chemistryInSelection, run with what it uses
  const mainSrc = readFileSync(`${process.cwd()}/src/main.ts`, 'utf8').replace(/\r\n/g, '\n');
  const inSelection = (doc: Doc, sel: { atoms?: number[]; captions?: number[] }) => {
    const start = 'function chemistryInSelection(): { atoms: number[]; species: PlacedSpecies[] } {';
    const at = mainSrc.indexOf(start);
    expect(at).toBeGreaterThan(-1);
    const js = ts.transpileModule(mainSrc.slice(at, mainSrc.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const m = plainMeasure(doc);
    const deps = {
      doc, editor: { sel: { atoms: new Set(sel.atoms ?? []) }, measure: () => m },
      selectedSpecies: () => (sel.captions ?? []).map((id) => doc.captions.get(id)!),
      loneAtomStructure: () => null, drawnAtomIds: (d: Doc) => [...d.atoms.keys()],
      groupedIons, placeSpecies, drawingSpecies,
    };
    return (new Function(...Object.keys(deps), `${js}; return chemistryInSelection;`)(...Object.values(deps)) as () => { atoms: number[]; species: { text?: string }[] })();
  };
  it('Export Molfile with nothing selected (chemistryInSelection): the whole drawing\'s rule', () => {
    const doc = ethanolAndDmap();
    expect(inSelection(doc, {}).species).toEqual([]);
    const salt = drawn(PYRIDINIUM);
    const c = center(salt);
    cap(salt, 'Cl-', c.x + 60, c.y);
    expect(inSelection(salt, {}).species.map((s) => s.text)).toEqual(['Cl']);
  });
  it('a canvas selection keeps counting what was selected, a typed neutral reagent too', () => {
    const doc = ethanolAndDmap();
    const dmap = [...doc.captions.values()][0];
    expect(inSelection(doc, { atoms: [...doc.atoms.keys()], captions: [dmap.id] }).species.map((s) => s.text)).toEqual(['DMAP']);
  });
});
