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
// - pyridinium (PubChem CID 4282 is pyridinium chloride), sulfate SO4²⁻ and the neutral reagents
//   DMAP and dichloromethane: textbook species, the ions' charges as IUPAC names them.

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
import { flipMadeOtherMolecule, flipMolfile, flipStructureAtoms } from '../src/chem/flip-mirror';
import { drawingSmilesWith } from '../src/io/office-options';
import { smilesLine, writeBatchItem } from '../src/io/batch-convert';
import { structureMolfile } from '../src/sheet/structure-doc';
import { groupedIons, placeSpecies } from '../src/chem/species';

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

  it('a typed neutral reagent beside a structure stops counting; grouped or set to Chemical it counts', () => {
    const doc = drawn('CCO');
    const c = center(doc);
    const dmap = cap(doc, 'DMAP', c.x + 80, c.y);
    cap(doc, 'CH2Cl2', c.x, c.y + 80);
    expect(texts(doc)).toEqual([]);
    groupAll(doc, dmap);
    expect(texts(doc)).toEqual(['DMAP']);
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
  it('a 2:1 salt drawn once (one pyridinium, one SO4 2−) is balanced, its sulfate counted', () => {
    const doc = drawn(PYRIDINIUM);
    const c = center(doc);
    cap(doc, 'SO4 2-', c.x + 60, c.y);
    expect(drawingSpecies(doc).map((s) => s.graph.atoms.reduce((q, a) => q + a.charge, 0))).toEqual([-2]);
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
    // (and grouped with the ethanol, DMAP counts on both)
    const g = ethanolAndDmap();
    groupAll(g, [...g.captions.values()][0]);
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
  it('Copy as SMILES and Copy as Molfile Text with nothing selected: the whole drawing\'s rule', () => {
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
