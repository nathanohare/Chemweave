// @vitest-environment jsdom
//
// Lone halogen cations, and a chair's ring bond drawn again (coordinators #2920).
// (no source needed for any structure here: bare ions as SMILES has them, and made-up rings, each read before and after it is saved or drawn another way)

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { smilesMolfile } from '../src/chem/molfile';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { addMolfile, molfileToSave } from '../src/io/chem-formats';
import { readCml, writeCml } from '../src/io/cml';
import { Doc, type BondDisplay } from '../src/model';

type RDKitMol = { get_smiles(): string; get_molblock(): string; set_new_coords(force: boolean): void; delete(): void };
let RDKit: { get_mol(text: string): RDKitMol | null };
beforeAll(async () => { RDKit = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof RDKit>)(); }, 30000);

const read = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
const smiles = (doc: Doc, ids: Iterable<number> = doc.atoms.keys()): string => read(smilesMolfile(doc, ids).molblock);
const opened = (molblock: string): Doc => { const back = new Doc(); back.bulk(() => addMolfile(back, molblock, 200, 200, { fromFile: true })); return back; };
const again = (doc: Doc): Doc => opened(molfileToSave(doc, [...doc.atoms.keys()]).molblock);

describe('a halogen’s cation on its own', () => {
  it('has no hydrogens after it is pasted as SMILES, saved as a molfile, CML or CDXML', () => {
    for (const ion of ['[Cl+]', '[35Cl+]', '[Br+]', '[I+]', '[F+]', '[I+3]', '[Cl-]', '[ClH2+]', 'C[Cl+]C', 'C[ClH+]']) {
      const m = RDKit.get_mol(ion)!, doc = opened(m.get_molblock()), cml = new Doc();
      m.delete();
      cml.restoreContents(readCml(writeCml(doc.contents(), 'x'))!);
      expect([doc, again(doc), cml, readCdxml(writeCdxml(doc)).doc].map((d) => smiles(d)), ion).toEqual([ion, ion, ion, ion]);
    }
  });
});

describe('a halogen’s cation typed as a label, or beside its counterion', () => {
  it('has no hydrogens in a molfile either', () => {
    for (const [z, sym] of [[17, 'Cl'], [35, 'Br'], [53, 'I']] as [number, string][]) for (const a of [{ label: `${sym}+` }, { label: sym, charge: 1 }, { charge: 1 }]) for (const ionic of [false, true]) {
      const doc = new Doc(), at = doc.edit('Draw', () => doc.addAtom(100, 100, z, a).id);
      if (ionic) doc.edit('Draw', () => { doc.addBond(at, doc.addAtom(120, 100, 17, { charge: -1 }).id, 1, 'ionic'); });
      expect(smiles(doc, [at]), `${sym} ${JSON.stringify(a)} ${ionic}`).toBe(`[${sym}+]`);
    }
    const doc = new Doc(), at = doc.edit('Draw', () => doc.addAtom(100, 100, 17, { label: 'H2Cl+' }).id);
    expect(smiles(doc, [at])).toBe('[ClH2+]');
  });
  it('has none where a ligand gives it a pair', () => {
    // (the skeleton of a halonium between two amines)
    const doc = new Doc(), at = doc.edit('Draw', () => { const i = doc.addAtom(100, 100, 53, { charge: 1 }).id; for (const x of [80, 120]) doc.addBond(doc.addAtom(x, 100, 7).id, i, 1, 'dative'); return i; });
    expect(smiles(doc, [at])).toBe('[I+]');
  });
  it('keeps the hydrogen its drawing shows with a charge of 2', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addAtom(100, 100, 53, { charge: 2 }); });
    expect(smiles(doc)).toBe('[IH+2]');
  });
});

describe('a halogen’s cation alone in a molfile that states no valence', () => {
  const block = (program: string, sym: string) => ['', `  ${program.padEnd(8)}          2D`, '', '  1  0  0  0  0  0  0  0  0  0999 V2000', `    0.0000    0.0000    0.0000 ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`, 'M  CHG  1   1   1', 'M  END', ''].join('\n');
  it('is Cl⁺ as another program drew it, and H₂Cl⁺ as the chemistry engine means it', () => {
    for (const sym of ['F', 'Cl', 'Br', 'I']) {
      const drawn = opened(block('Example', sym)), engine = opened(block('RDKit', sym));
      expect([[...drawn.atoms.values()][0].label ?? null, smiles(drawn), smiles(again(drawn))], sym).toEqual([null, `[${sym}+]`, `[${sym}+]`]);
      expect([smiles(engine), smiles(again(engine))], sym).toEqual([`[${sym}H2+]`, `[${sym}H2+]`]);
    }
  });
});

describe('a ring bond of a chair taken off and drawn again', () => {
  it('takes the place of the wavy bond the chair drew at that atom, bold or as a wedge', () => {
    for (const given of ['CC1CCCCC1=O', 'C[C@H]1CCCP(=O)(C)C1']) for (const display of ['bold', 'wedge', 'solid'] as BondDisplay[]) for (const which of [0, 1]) {
      const m = RDKit.get_mol(given)!, doc = new Doc();
      m.set_new_coords(true);
      const block = m.get_molblock();
      m.delete();
      doc.bulk(() => addMolfile(doc, block, 200, 200));
      const turn = (s: RingStep) => { const r = viewRingOf(doc, doc.atoms.keys()); if ('why' in r) throw new Error(r.why); doc.edit('Turn', () => stepRing(doc, r.ring, s)); };
      turn('chair');
      const at = [...doc.bonds.values()].find((b) => b.display === 'wavy')!.a1, bonds = () => [...doc.adj.get(at)!].map((id) => doc.bonds.get(id)!), none = smiles(doc);
      const off = bonds().filter((b) => doc.ringThroughBond(b.id))[which], far = off.a1 === at ? off.a2 : off.a1, says = `${given} ${display} ${which}`;
      doc.edit('Delete', () => doc.removeBond(off.id));
      doc.edit('Draw', () => { doc.addBond(at, far, 1, display); });
      const said = smiles(doc);
      expect(bonds().some((b) => b.display === 'wavy'), says).toBe(display === 'solid');
      if (display === 'solid') expect(said, says).toBe(none); else expect(said, says).not.toBe(none);
      for (const s of ['chair-flip', 'flat'] as RingStep[]) { turn(s); expect(smiles(doc), `${says} ${s}`).toBe(said); doc.undo(); }
      doc.undo();
      expect(bonds().some((b) => b.display === 'wavy'), says).toBe(true);
    }
  });
});
