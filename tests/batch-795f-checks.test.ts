// @vitest-environment jsdom
//
// Checks that the items left open on the high-severity batch (coordinators #795) stay fixed on
// staging, where no test held them yet: a cyclohexane chair or boat whose cis or trans the
// drawing doesn't give gets none at any Turn in 3-D angle (#393, reported at about 70°); a chair
// saved as CDX is drawn as it is here, and one an earlier version gave wedges (#388) keeps them
// through CDX, so its configuration is read (coordinators #1629); a
// norbornane's bridgeheads are not read as possible stereocentres (#393).
//
// Sources of the molecules (all written here as SMILES):
// - 1,4-dimethylcyclohexane and 4-methylcyclohexan-1-ol with cis or trans not given, and their
//   cis and trans forms (IUPAC 2013 recommendations, P-93.5.1; OpenSMILES specification 3.8 for @);
// - (3aS,7aS)-octahydro-1H-indene (trans-hydrindane), PubChem CID 643588, and
//   β-D-glucopyranose, PubChem CID 64689, as tests/chair-stereo-cdxml-export.test.ts;
// - bicyclo[2.2.1]heptane (norbornane) and bicyclo[2.2.1]heptan-2-ol: norbornane's bridgeheads
//   are held one way round by the one-carbon bridge, so it has no stereoisomers, and the
//   2-ol has three stereocentres (C1, C2, C4), exo and endo each a pair of enantiomers (Eliel and
//   Wilen, Stereochemistry of Organic Compounds, Wiley 1994, ch. 11).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { anglesTurn } from '../src/chem/perspective';
import { sheetTurn } from '../src/editor/perspective';
import { possibleStereocentres } from '../src/chem/stereo';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { wedgedChairCdxml } from './chair-wedge-files';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canonical = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
const smilesOf = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);

function drawn(smi: string): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
}
/** The structure's one six-membered ring (found from a ring carbon with three bonds), drawn as `shape`. */
function shaped(doc: Doc, shape: RingStep): void {
  const at = [...doc.atoms.values()].find((a) => a.z === 6 && doc.degree(a.id) === 3)!.id;
  const v = viewRingOf(doc, [at]);
  if (!('ring' in v)) throw new Error(v.why);
  doc.edit('Ring', () => stepRing(doc, v.ring, shape));
}

describe('Turn in 3-D of a chair or boat gives no cis or trans the drawing didn\'t (#795, from #393)', () => {
  for (const smi of ['CC1CCC(C)CC1', 'CC1CCC(O)CC1', 'C[C@H]1CC[C@H](C)CC1', 'C[C@H]1CC[C@@H](C)CC1']) for (const shape of ['chair', 'boat'] as RingStep[]) {
    it(`${smi} as a ${shape}, turned on a 10° grid`, () => {
      const wrong: string[] = [];
      for (let x = 0; x < 360; x += 10) for (let y = 0; y < 360; y += 10) {
        const doc = drawn(smi);
        shaped(doc, shape);
        const want = smilesOf(doc);
        const t = sheetTurn(doc, doc.atoms.keys());
        doc.edit('Turn', () => { t.apply(doc, anglesTurn(x, y, 0), true); });
        const got = smilesOf(doc);
        if (got !== want) wrong.push(`${x},${y}: ${got}`);
      }
      expect(wrong).toEqual([]);
      // (the drawing as made reads as written)
      const doc = drawn(smi);
      shaped(doc, shape);
      expect(smilesOf(doc)).toBe(canonical(smi));
    }, 120_000);
  }
});

describe('a chair saved as CDX (#795, from #388; coordinators #1629)', () => {
  /** The structure as another program reads the file: places, elements, bonds and wedges only. */
  function otherProgram(xml: string): string {
    const d = new DOMParser().parseFromString(xml, 'text/xml');
    const nodes = [...d.querySelectorAll('page > fragment > n')];
    const index = new Map(nodes.map((n, i) => [n.getAttribute('id')!, i + 1]));
    const bonds = [...d.querySelectorAll('page > fragment > b')].filter((b) => index.has(b.getAttribute('B')!) && index.has(b.getAttribute('E')!));
    const f = (v: number, w: number) => v.toFixed(4).padStart(w);
    const SYM: Record<number, string> = { 6: 'C', 7: 'N', 8: 'O' };
    const lines = ['', '  test', '', `${String(nodes.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`];
    for (const n of nodes) {
      const [x, y] = n.getAttribute('p')!.split(' ').map(Number);
      lines.push(`${f(x / 14.4, 10)}${f(-y / 14.4, 10)}${f(0, 10)} ${(SYM[Number(n.getAttribute('Element') ?? 6)] ?? 'C').padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`);
    }
    for (const b of bonds) {
      const disp = b.getAttribute('Display') ?? '';
      let [p, q] = [index.get(b.getAttribute('B')!)!, index.get(b.getAttribute('E')!)!];
      if (disp.endsWith('End')) [p, q] = [q, p];
      const st = disp.startsWith('WedgedHash') ? 6 : disp.startsWith('Wedge') ? 1 : 0;
      lines.push(`${String(p).padStart(3)}${String(q).padStart(3)}${String(Number(b.getAttribute('Order') ?? 1)).padStart(3)}${String(st).padStart(3)}`);
    }
    lines.push('M  END');
    const m = RDKit.get_mol(lines.join('\n'));
    try { return m.get_smiles(); } finally { m.delete(); }
  }
  for (const [id, smi] of [['trans-hydrindane', 'C1CC[C@H]2CCC[C@@H]2C1'], ['b-glc-chair', 'C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O']] as const) {
    it(`${id}, saved as CDX and read as CDXML`, () => {
      const doc = new Doc();
      doc.bulk(() => placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
      expect(cdxToCdxml(cdxmlToCdx(writeCdxml(doc, { cdx: true })))).not.toMatch(/Display="(Wedge|WedgedHash)/);
      const old = cdxToCdxml(cdxmlToCdx(wedgedChairCdxml(doc)));
      expect(otherProgram(old)).toBe(canonical(smi));
    });
  }
});

describe('possible stereocentres of a norbornane (#795, from #393)', () => {
  const centres = (smi: string) => { const d = drawn(smi); const ids = [...d.atoms.keys()]; return [...possibleStereocentres(d, ids)].map((id) => ids.indexOf(id)).sort((p, q) => p - q); };
  it('norbornane has none: its bridgeheads are held by the bridge', () => {
    expect(centres('C1CC2CCC1C2')).toEqual([]);
  });
  it('norbornan-2-ol has its three: C1, C2 and C4', () => {
    // (atoms in SMILES order: 0 the O, 1 its C2, 2 C3, 3 C4, 4 C5, 5 C6, 6 C1, 7 C7)
    expect(centres('OC1CC2CCC1C2')).toEqual([1, 3, 6]);
  });
});
