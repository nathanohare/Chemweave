// Structure chemistry lows (labels, CXSMILES, salts in SMILES): each test fails on the code before the fix.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Caption } from '../src/model';
import { addMolfile } from '../src/io/chem-formats';
import { cxFields, cxLeftOutNote, cxSmilesLeftOut, splitReactionSmiles } from '../src/chem/reaction-io';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { drawnOutMolfile, toMolfile } from '../src/chem/molfile';
import { labelGraph, labelOverValent } from '../src/chem/labels';
import { expandSmiles, expandWithMolblock, oneBondGives, oneBondSmiles } from '../src/chem/expand';
import { labelTip } from '../src/chem/label-tip';
import { assistantSmilesOptions, assistantSmilesOptionsEach } from '../src/chem/species';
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

  it('still names the fields after a $ or ( left open', () => {
    // (a label list never closed, then link nodes and an S-group: both still found by name)
    expect(cxSmilesLeftOut('$;R1,LN:1:1.3,Sg:n:1,2::ht')).toEqual(['S-groups (polymer brackets, data)', 'link nodes']);
    expect(cxSmilesLeftOut('(0,0,;1,0,,LO:1:2.3')).toEqual(['ligand orders']);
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

  it('the SMILES of a copied selection has its selected ions, not its compound number or a note read as chemistry', async () => {
    // (sodium acetate, PubChem CID 517045, with "IV" and "THF" typed beside it: a compound number and a
    // note, not vanadium iodide or a second compound, tetrahydrofuran)
    const doc = drawn('CC(=O)[O-]');
    cap(doc, 'Na+', right(doc) + 40, 200);
    cap(doc, 'IV', 200, 260);
    cap(doc, 'THF', 200, 140);
    const sent: string[] = [];
    setSmilesMaker(async (mb) => { sent.push(mb); return 'x'; });
    try {
      for (const picked of [true, false]) {
        expect(await structureSmiles(doc, picked)).toBe('x');
        const els = elementsIn(sent.at(-1)!);
        expect(els).toContain('Na');
        expect(els).not.toContain('V');
        expect(els).not.toContain('I');
        expect(els.filter((e) => e === 'O')).toHaveLength(2);
      }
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

describe('typed counterions sent once', () => {
  it('an ion grouped with a salt drawn as two structures is sent with one of them, not with each', () => {
    // (calcium acetate, Ca(CH3COO)2, PubChem CID 6116: two acetates drawn, Ca2+ typed, all grouped)
    const doc = drawn('CC(=O)[O-]');
    drawn('CC(=O)[O-]', 200, 300, doc);
    const c = cap(doc, 'Ca2+', right(doc) + 40, 250);
    doc.bulk(() => { for (const a of doc.atoms.values()) doc.updateAtom(a.id, { grp: 5 }); doc.updateCaption(c.id, { grp: 5 }); });
    const seen = new Set<number>();
    const frags: Set<number>[] = [];
    for (const id of doc.atoms.keys()) { if (seen.has(id)) continue; const f = doc.fragmentOf(id); for (const x of f) seen.add(x); frags.push(f); }
    expect(frags).toHaveLength(2);
    const opts = assistantSmilesOptionsEach(doc, frags);
    const ca = frags.map((f, i) => elementsIn(drawnOutMolfile(doc, f, opts[i]).molblock).filter((e) => e === 'Ca').length);
    expect(ca.reduce((t, n) => t + n, 0)).toBe(1);
    // (one structure sent alone still has it)
    expect(elementsIn(drawnOutMolfile(doc, frags[1], assistantSmilesOptions(doc, frags[1])).molblock)).toContain('Ca');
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

  it('reads an ester joined by its far end only as tail–O–C(=O)–acyl, never moving the O to the tail or adding an H', () => {
    // (MeCO2S: not the thioester S-oxide CC(=O)S(C)=O; MeCO2C: not the 1,2-dione butane-2,3-dione, but
    // MeCO2CH2 on a methyl, ethyl acetate, PubChem CID 8857; MeCO2Si: no Si=O)
    expect(bondedTo('MeCO2S')).not.toBe(canonical('CC(=O)S(C)=O'));
    expect(bondedTo('PhCO2S')).not.toBe(canonical('CS(=O)C(=O)c1ccccc1'));
    expect(bondedTo('MeCO2C')).toBe(canonical('CCOC(C)=O'));
    expect(bondedTo('MeCO2Si')).not.toBe(canonical('CC(=O)[Si](C)=O'));
    // (a bare O, N or S before the C is no acyl: no OH or NH2 the text doesn't write)
    expect(bondedTo('OCO2CH2')).not.toBe(canonical('CCOC(=O)O'));
    expect(bondedTo('NCO2CH2')).not.toBe(canonical('CCOC(N)=O'));
    expect(bondedTo('SCO2CH2')).not.toBe(canonical('CCOC(=O)S'));
  });

  it('reads pTol as p-tolyl, as p-Tol and Tol are read', () => {
    // (methyl p-toluate, PubChem CID 7455)
    expect(labelGraph('pTol', 1)).not.toBeNull();
    expect(bondedTo('pTolCO2')).toBe(canonical('COC(=O)c1ccc(C)cc1'));
    // (and oTol and mTol as o-Tol and m-Tol: o-xylene, PubChem CID 7237, and m-xylene, PubChem CID 7929, on a methyl)
    expect(bondedTo('oTol')).toBe(canonical('Cc1ccccc1C'));
    expect(bondedTo('mTol')).toBe(canonical('Cc1cccc(C)c1'));
    expect(labelTip('oTol')?.name ?? '').toContain('o-tolyl');
    expect(labelTip('mTol')?.name ?? '').toContain('m-tolyl');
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

  /** A label on Pt by one line (drawn as `display`), drawn out as Expand Label does: the Pt's bond after, and the SMILES the engine was asked for. */
  const expandOnPt = (label: string, display: 'solid' | 'wedge' = 'solid', charge = 0) => {
    const doc = new Doc();
    let id = 0, pt = 0;
    doc.bulk(() => { const m = doc.addAtom(100, 100, 78); pt = m.id; const b = doc.addAtom(114, 100, 6, { label, charge }); id = b.id; doc.addBond(m.id, b.id, 1, display); });
    const smi = oneBondSmiles(doc, doc.atoms.get(id)!);
    const asked = smi ? expandSmiles(doc, id, smi) : null;
    const mb = asked ? smilesMolblock(RDKit, asked) : null;
    if (mb) doc.edit('Expand Label', () => expandWithMolblock(doc, id, mb));
    const bond = mb ? [...doc.bonds.values()].find((b) => b.a1 === pt || b.a2 === pt) : undefined;
    const donor = bond ? doc.atoms.get(bond.a1 === pt ? bond.a2 : bond.a1) : undefined;
    return { asked, read: !!mb, display: bond?.display, donor: donor?.z, doc };
  };

  it('keeps the bond of a CO2⁻, COO⁻ or SO3⁻ written from its C or S on a metal (Pt–C(=O)O⁻), instead of not reading it', () => {
    // (read giving a pair along the line, these would be C(=O)=[O-] and S(=O)(=O)=[O-]: O⁻ with a
    // double bond; drawn from their first atom they are the carboxylate Pt–C(=O)O⁻ and the sulfonate
    // Pt–S(=O)2O⁻, as written, C and S tetravalent and hexavalent)
    for (const [label, charge, smiles] of [['CO2−', 0, '*C(=O)[O-]'], ['COO−', 0, '*C(=O)[O-]'], ['SO3−', 0, '*S(=O)(=O)[O-]'], ['CO2', -1, '*C(=O)O']] as const) {
      const r = expandOnPt(label, 'solid', charge);
      expect(r.asked).toBe(smiles);
      expect(r.read).toBe(true);
      expect(r.display).toBe('solid');
    }
  });

  it('draws out a phosphine or amine on a metal by a plain line as the dative bond its lone pair is', () => {
    // (trimethylphosphine P(CH3)3, PubChem CID 14113; triphenylphosphine, PubChem CID 11776; ammonia, PubChem CID 222:
    // each keeps the bonds it has as a free molecule and gives the metal its lone pair)
    for (const [label, z] of [['PMe3', 15], ['NH3', 7], ['Cl−', 17]] as const) {
      const r = expandOnPt(label);
      expect(r.read).toBe(true);
      expect(r.display).toBe('dative');
      expect(r.donor).toBe(z);
    }
    // (PPh3 is drawn from its template in the editor; read by SMILES, it too gives its pair: triphenylphosphine, PubChem CID 11776)
    const doc = new Doc();
    let id = 0;
    doc.bulk(() => { const m = doc.addAtom(100, 100, 78); const b = doc.addAtom(114, 100, 6, { label: 'PPh3' }); id = b.id; doc.addBond(m.id, b.id); });
    expect(oneBondGives(doc, id)).toBe(true);
    expect(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!)).toBe('P(c1ccccc1)(c1ccccc1)c1ccccc1');
  });

  it('keeps a wedge on a metal-label line as a wedge where the label can take the bond as its own (PMe3)', () => {
    const r = expandOnPt('PMe3', 'wedge');
    expect(r.read).toBe(true);
    expect(r.display).toBe('wedge');
    // (an acetate's O⁻ can't take another bond: its wedge is drawn as the dative arrow it is read as)
    expect(expandOnPt('CH3CO2−', 'wedge').display).toBe('dative');
  });

  it('still puts a * on an acetate drawn without a charge, which shares an electron with the metal', () => {
    const doc = new Doc();
    let id = 0;
    doc.bulk(() => { const pt = doc.addAtom(100, 100, 78); const b = doc.addAtom(114, 100, 6, { label: 'OAc' }); id = b.id; doc.addBond(pt.id, b.id); });
    expect(oneBondGives(doc, id)).toBe(false);
    expect(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!).startsWith('*')).toBe(true);
  });
});
