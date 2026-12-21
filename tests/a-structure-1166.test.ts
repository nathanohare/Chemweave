// Structure chemistry lows (labels, CXSMILES, salts in SMILES): each test fails on the code before the fix.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Caption } from '../src/model';
import { addMolfile } from '../src/io/chem-formats';
import { cxFields, cxLeftOutNote, cxSmilesLeftOut, splitReactionSmiles } from '../src/chem/reaction-io';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { drawnOutMolfile, toMolfile } from '../src/chem/molfile';
import { labelGraph, labelOverValent } from '../src/chem/labels';
import { expandSmiles, oneBondGives, oneBondSmiles } from '../src/chem/expand';
import { assistantSmilesOptions } from '../src/chem/species';
import { setSmilesMaker, structureSmiles } from '../src/io/clipboard';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

function drawn(smi: string, x = 200, y = 200, doc = new Doc()): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  doc.bulk(() => addMolfile(doc, m.get_molblock(), x, y));
  m.delete();
  return doc;
}
const cap = (doc: Doc, text: string, x: number, y: number, more: Partial<Caption> = {}) => {
  let c!: Caption;
  doc.bulk(() => { c = doc.addCaption({ x, y, runs: [{ text }], justify: 'left', ...more }); });
  return c;
};
const right = (doc: Doc) => Math.max(...[...doc.atoms.values()].map((a) => a.x));
const elementsIn = (molblock: string): string[] => {
  const lines = molblock.split('\n');
  const n = Number(lines[3].slice(0, 3));
  return lines.slice(4, 4 + n).map((l) => l.slice(31, 34).trim());
};

describe('CXSMILES fields read field by field', () => {
  it('keeps a comma inside coordinates or an index list with its field', () => {
    // (ChemAxon Extended SMILES: coordinates (x,y,z;…), enhanced stereo &1:i,j, S-groups Sg:n:i,j::ht)
    expect(cxFields('(0,0,;1,0,),&1:1,7,Sg:n:3,4::ht,m:5:0.1.2')).toEqual(['(0,0,;1,0,)', '&1:1,7', 'Sg:n:3,4::ht', 'm:5:0.1.2']);
    expect(cxFields('$;;R1$,$_AV:;a;$')).toEqual(['$;;R1$', '$_AV:;a;$']);
  });

  it('names what a reaction CXSMILES gives no species in words, not as pieces of its fields', () => {
    // (coordinates have commas in them: before, each piece, "(0", "0", ";1", was named as a field)
    const left: string[] = [];
    splitReactionSmiles('CC>>CO |(0,0,;1,0,;0,0,;1,0,)|', left);
    expect(left).toEqual(['coordinates']);
    const sg: string[] = [];
    splitReactionSmiles('*CC*>>*CO* |Sg:n:1,2::ht|', sg);
    expect(sg).toEqual(['S-groups (polymer brackets, data)']);
    // (the stereo group of a reaction still goes back to its species)
    expect(splitReactionSmiles('C[C@H](N)C(=O)O>>C[C@H](N)C(=O)OC |&1:1,7|').products).toEqual(['C[C@H](N)C(=O)OC |&1:1|']);
  });

  it('keeps a multicenter (position variation) bond m: on paste, as a variable attachment', () => {
    // (ChemAxon Extended SMILES, "m:" multi-center attachment: atom 1 (*) is bonded to one of atoms 2 to 7)
    const text = '[Fe]*.c1ccccc1 |m:1:2.3.4.5.6.7|';
    expect(cxSmilesLeftOut('m:1:2.3.4.5.6.7')).toEqual([]);
    expect(cxLeftOutNote(text)).toBe('');
    const mb = smilesMolblock(RDKit, text)!;
    const doc = new Doc();
    doc.bulk(() => addMolfile(doc, mb, 0, 0));
    const point = [...doc.atoms.values()].find((a) => a.multi);
    expect(point?.multi).toHaveLength(6);
    expect(point?.variable).toBe(true);
    expect([...doc.atoms.values()].some((a) => a.label)).toBe(false);
  });
});

describe('typed counterions in SMILES (Copy and the Assistant)', () => {
  it('the SMILES copied with a drawing has its typed Na⁺ beside a drawn acetate', async () => {
    // (sodium acetate, CH3COO⁻ Na⁺: PubChem CID 517045)
    const doc = drawn('CC(=O)[O-]');
    cap(doc, 'Na+', right(doc) + 40, 200);
    const sent: string[] = [];
    setSmilesMaker(async (mb) => { sent.push(mb); return 'x'; });
    try {
      expect(await structureSmiles(doc)).toBe('x');
      expect(elementsIn(sent.at(-1)!)).toContain('Na');
      // (a selection: its text boxes read as chemistry count, as the MDLCT copy beside it)
      expect(await structureSmiles(doc, true)).toBe('x');
      expect(elementsIn(sent.at(-1)!)).toContain('Na');
    } finally {
      setSmilesMaker(null);
    }
  });

  it('the Assistant is sent a structure with the ion typed and grouped with it', () => {
    // (sodium acetate again: the acetate grouped with a typed Na⁺)
    const doc = drawn('CC(=O)[O-]');
    const c = cap(doc, 'Na+', right(doc) + 40, 200);
    doc.bulk(() => { for (const a of doc.atoms.values()) doc.updateAtom(a.id, { grp: 3 }); doc.updateCaption(c.id, { grp: 3 }); });
    const atoms = new Set(doc.atoms.keys());
    const o = assistantSmilesOptions(doc, atoms);
    expect(o.enhanced).toBe(true);
    expect(elementsIn(drawnOutMolfile(doc, atoms, o).molblock)).toContain('Na');
  });
});

describe('acyloxy labels read from the O that joins', () => {
  /** The SMILES (RDKit's canonical form) of a methyl, or another atom, bonded to a label, as the molfile writes it. */
  const bondedTo = (label: string, z = 6): string | null => {
    const doc = new Doc();
    doc.bulk(() => { const a = doc.addAtom(100, 100, z); const b = doc.addAtom(114, 100, 6, { label }); doc.addBond(a.id, b.id); });
    const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
    try { return m ? m.get_smiles() : null; } finally { m?.delete(); }
  };
  const canonical = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };

  it('an acrylate or propiolate written with its bond, CH2=CHCO2 and HC≡CCO2, is joined by its O, not flagged', () => {
    for (const l of ['CH2=CHCO2', 'CH2=CHCOO', 'HC≡CCO2', 'HC≡CC(O)O']) expect(labelOverValent(l, 1)).toEqual([]);
    // (methyl acrylate, PubChem CID 7294; methyl propiolate, PubChem CID 13536)
    expect(bondedTo('CH2=CHCO2')).toBe(canonical('COC(=O)C=C'));
    expect(bondedTo('HC≡CCO2')).toBe(canonical('COC(=O)C#C'));
    // (methyl crotonate, CH3CH=CHCO2CH3, PubChem CID 638132)
    expect(bondedTo('MeCH=CHCO2')).toBe(canonical('COC(=O)C=CC'));
  });

  it('an ester written acyl first and joined by its far end, MeCO2CH2, is an acetoxymethyl group', () => {
    expect(labelOverValent('MeCO2CH2', 1)).toEqual([]);
    // (on a methyl: ethyl acetate, PubChem CID 8857; benzoyloxymethyl on a methyl: ethyl benzoate, PubChem CID 7165)
    expect(bondedTo('MeCO2CH2')).toBe(canonical('CCOC(C)=O'));
    expect(bondedTo('PhCO2CH2')).toBe(canonical('CCOC(=O)c1ccccc1'));
    // (still read forwards when written so: CH2CO2Me on a methyl is methyl propanoate, PubChem CID 11124)
    expect(bondedTo('CH2CO2Me')).toBe(canonical('CCC(=O)OC'));
  });

  it('reads pTol as p-tolyl, as p-Tol and Tol are read', () => {
    // (methyl p-toluate, PubChem CID 7455)
    expect(labelGraph('pTol', 1)).not.toBeNull();
    expect(bondedTo('pTolCO2')).toBe(canonical('COC(=O)c1ccc(C)cc1'));
  });

  it('a Pt–MeCO2H line stays an acetic acid giving its OH pair (already so on staging)', () => {
    // (acetic acid, PubChem CID 176: its O–H oxygen gives Pt the pair, no peroxide)
    const smi = bondedTo('MeCO2H', 78);
    expect(smi).not.toBeNull();
    const m = RDKit.get_mol(smi!.replace('->[Pt]', '').replace('[OH]', 'O'));
    try { expect(m.get_smiles()).toBe(canonical('CC(=O)O')); } finally { m.delete(); }
  });
});

describe('Expand Label of a charged carboxylate on a metal', () => {
  it('draws out CH3CO2⁻ or AcO⁻ on Pt as acetate, its O⁻ giving the pair, with no * on a full O', () => {
    for (const label of ['CH3CO2−', 'AcO−']) {
      const doc = new Doc();
      let id = 0;
      doc.bulk(() => { const pt = doc.addAtom(100, 100, 78); const b = doc.addAtom(114, 100, 6, { label }); id = b.id; doc.addBond(pt.id, b.id); });
      const smi = oneBondSmiles(doc, doc.atoms.get(id)!)!;
      expect(oneBondGives(doc, id)).toBe(true);
      const m = RDKit.get_mol(expandSmiles(doc, id, smi));
      expect(m).not.toBeNull();
      // (acetate, PubChem CID 175)
      try { expect(m.get_smiles()).toBe('CC(=O)[O-]'); } finally { m?.delete(); }
    }
  });

  it('still puts a * on an acetate drawn without a charge, which shares an electron with the metal', () => {
    const doc = new Doc();
    let id = 0;
    doc.bulk(() => { const pt = doc.addAtom(100, 100, 78); const b = doc.addAtom(114, 100, 6, { label: 'OAc' }); id = b.id; doc.addBond(pt.id, b.id); });
    expect(oneBondGives(doc, id)).toBe(false);
    expect(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!).startsWith('*')).toBe(true);
  });
});
