// Coordinators batch #1240 (chemistry file formats, low): crossed double bonds in small rings, the
// label character a moved group's bond meets in Expand Generic Structure, and η⁵ rings with P, As,
// Sb, Si or Ge. Structures are made up here in code.
// Chemistry:
// - A double bond in a ring of up to seven atoms is cis; (E)-cyclooctene is the smallest trans
//   cycloalkene that can be kept (Cope, Pike and Spencer, J. Am. Chem. Soc. 1953, 75, 3212), so a
//   crossed ("either") double bond is only open to E or Z from eight ring atoms.
// - Heterometallocenes with CpFe (Elschenbroich, Organometallics, 3rd ed., Wiley-VCH 2006, ch. 15):
//   the η⁵ ring is the anion of its heterocycle, one hydrogen fewer, and Cp⁻ is C5H5⁻. 1H-Phosphole
//   C4H5P, 1H-arsole C4H5As and 1H-stibole C4H5Sb (PubChem, by name) give C4H4E⁻, so phosphaferrocene
//   is C9H9FeP, arsaferrocene C9H9AsFe and stibaferrocene C9H9FeSb; 1H-silole C4H6Si and 1H-germole
//   C4H6Ge give C4H5E⁻ (the H left on Si or Ge), so C9H10FeSi and C9H10FeGe; a diphosphole C3H4P2, an
//   azaphosphole C3H4NP and an arsaphosphole C3H4AsP give C3H3E2⁻, so C8H8FeP2, C8H8FeNP and C8H8AsFeP.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { writeKetFile, writeMolFile } from '../src/io/chem-formats';
import { bondHapto } from '../src/chem/hapto';
import { formulaFromJson } from '../src/chem/formula';
import { buildVariant, genericSites } from '../src/chem/markush';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** A ring of n carbons, its first bond a crossed (wavy) double bond. */
function ringWithCrossed(n: number): Doc {
  const d = new Doc();
  const L = d.style.bondLength;
  d.edit('r', () => {
    const r = Array.from({ length: n }, (_, i) => { const t = (2 * Math.PI * i) / n; return d.addAtom(Math.cos(t) * L * n / 6, Math.sin(t) * L * n / 6).id; });
    for (let i = 0; i < n; i++) d.addBond(r[i], r[(i + 1) % n], i === 0 ? 2 : 1, i === 0 ? 'wavy' : 'solid');
  });
  return d;
}
/** The V2000 bond-stereo field of each double bond in a molblock. */
const doubleStereo = (mb: string) => mb.split('\n').filter((l) => /^\s*\d+\s+\d+\s+2\s+\d+/.test(l) && l.length < 40).map((l) => +l.trim().split(/\s+/)[3]);
/** The KET stereo of each double bond (undefined for none). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ketStereo = (text: string) => (JSON.parse(text).mol0.bonds as any[]).filter((b) => b.type === 2).map((b) => b.stereo);

describe('a crossed double bond in a ring of up to seven atoms is saved plain, not "either"', () => {
  it('writes cyclopentene, cyclohexene and cycloheptene drawn crossed with no stereo in molfile and KET', () => {
    for (const n of [5, 6, 7]) {
      const d = ringWithCrossed(n);
      expect([n, doubleStereo(toMolfile(d, d.atoms.keys()).molblock), doubleStereo(writeMolFile(d).text), ketStereo(writeKetFile(d).text)])
        .toEqual([n, [0], [0], [undefined]]);
    }
  });
  it('still writes cyclooctene and an open chain drawn crossed as "either" (3)', () => {
    const d = ringWithCrossed(8);
    expect([doubleStereo(toMolfile(d, d.atoms.keys()).molblock), doubleStereo(writeMolFile(d).text), ketStereo(writeKetFile(d).text)]).toEqual([[3], [3], [3]]);
    const chain = new Doc();
    chain.edit('c', () => {
      const a = [0, 1, 2, 3].map((i) => chain.addAtom(i * 14, i % 2 ? 8 : 0).id);
      chain.addBond(a[0], a[1]); chain.addBond(a[1], a[2], 2, 'wavy'); chain.addBond(a[2], a[3]);
    });
    expect([doubleStereo(toMolfile(chain, chain.atoms.keys()).molblock), doubleStereo(writeMolFile(chain).text), ketStereo(writeKetFile(chain).text)]).toEqual([[3], [3], [3]]);
  });
  it('looks only at the atoms saved: a ring cut open by the selection is an open chain', () => {
    const d = ringWithCrossed(6);
    const ids = [...d.atoms.keys()].slice(0, 4);
    expect(doubleStereo(toMolfile(d, ids).molblock)).toEqual([3]);
  });
});

describe('Expand Generic Structure keeps the label character a moved group\'s bond meets', () => {
  it('keeps BeginAttach or EndAttach on the group\'s end of the bond it re-adds to the chosen ring atom', () => {
    for (const groupFirst of [false, true]) {
      const doc = new Doc();
      const L = 14;
      let r: number[] = [];
      let g = 0;
      doc.edit('d', () => {
        r = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * L, Math.sin((i * Math.PI) / 3) * L).id);
        r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 6], i % 2 ? 1 : 2));
        const p = doc.addAtom(0, 0, 0, { multi: [r[1], r[2], r[3]], variable: true, ringOf: r });
        // (a group written MeO, its bond meeting the O, character 2)
        g = doc.addAtom(-L, -L, 0, { label: 'MeO' }).id;
        if (groupFirst) doc.addBond(g, p.id, 1, 'solid', { beginAttach: 2 });
        else doc.addBond(p.id, g, 1, 'solid', { endAttach: 2 });
      });
      const sites = genericSites(doc, doc.atoms.keys());
      const v = buildVariant(doc, doc.atoms.keys(), sites, [String(r[2])]);
      const b = [...v.bonds.values()].find((x) => (x.a1 === g && x.a2 === r[2]) || (x.a2 === g && x.a1 === r[2]))!;
      const attach = b.a1 === g ? b.beginAttach : b.endAttach;
      const other = b.a1 === g ? b.endAttach : b.beginAttach;
      expect([groupFirst, attach, other]).toEqual([groupFirst, 2, undefined]);
    }
  });
});

describe('η⁵ rings with P, As, Sb, Si or Ge, alone or two heteroatoms together, on CpFe', () => {
  const formulaOf = (molblock: string) => {
    const m = RDKit.get_mol(molblock);
    try { return m && m.is_valid() ? formulaFromJson(m.get_json()).formula : null; } finally { m?.delete(); }
  };
  const formulas = (d: Doc) => [formulaOf(toMolfile(d, d.atoms.keys()).molblock), formulaOf(writeMolFile(d).text)];
  const pentagon = (doc: Doc, dy: number, z: (i: number) => number = () => 6) => {
    const L = doc.style.bondLength;
    return Array.from({ length: 5 }, (_, i) => { const t = (-90 + i * 72) * Math.PI / 180; return doc.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + dy, z(i)).id; });
  };
  const circled = (d: Doc, r: number[]) => { for (let i = 0; i < r.length; i++) d.addBond(r[i], r[(i + 1) % r.length], 1.5, 'solid', { circle: true }); };
  it('gives each the formula of its anion with Cp⁻ on Fe²⁺, drawn with 1½ bonds or Kekulé, every turn of the ring', () => {
    // ring place → element number (P 15, As 33, Sb 51, Si 14, Ge 32, N 7)
    const cases: [Record<number, number>, string][] = [
      [{ 0: 15 }, 'C9H9FeP'], [{ 0: 33 }, 'C9H9AsFe'], [{ 0: 51 }, 'C9H9FeSb'], [{ 0: 14 }, 'C9H10FeSi'], [{ 0: 32 }, 'C9H10FeGe'],
      [{ 0: 15, 1: 15 }, 'C8H8FeP2'], [{ 0: 15, 2: 15 }, 'C8H8FeP2'], [{ 0: 7, 1: 15 }, 'C8H8FeNP'], [{ 0: 7, 2: 15 }, 'C8H8FeNP'], [{ 0: 15, 2: 33 }, 'C8H8AsFeP'],
    ];
    for (const [els, formula] of cases) for (let turn = 0; turn < 5; turn++) for (const drawn of ['circled', 'kekule']) {
      const zs = new Map(Object.entries(els).map(([k, z]) => [(+k + turn) % 5, z]));
      const d = new Doc();
      d.edit('a', () => {
        const fe = d.addAtom(0, 0, 26).id;
        const ring = pentagon(d, -30, (i) => zs.get(i) ?? 6);
        if (drawn === 'circled') circled(d, ring);
        else [2, 1, 2, 1, 1].forEach((o, i) => d.addBond(ring[i], ring[(i + 1) % 5], o));
        bondHapto(d, fe, ring);
        const cp = pentagon(d, 30);
        circled(d, cp);
        bondHapto(d, fe, cp);
      });
      const tag = `${JSON.stringify(els)} turn ${turn} ${drawn}`;
      expect([tag, ...formulas(d)]).toEqual([tag, formula, formula]);
    }
  });
});
