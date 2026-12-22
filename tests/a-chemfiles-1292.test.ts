// @vitest-environment jsdom
// Chemistry file format lows of issue #1292: η-bonded ligands in molfiles, CML, CXSMILES lines, and
// CDXML/CDX ids and positions. Structures and files are made up here in code.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { bondHapto } from '../src/chem/hapto';
import { formulaFromJson } from '../src/chem/formula';
import { groupStereoLoss } from '../src/chem/group-smiles';
import { cxSmiles, isReactionSmiles, splitReactionSmiles } from '../src/chem/reaction-io';
import { molfileOrSmiles } from '../src/chem/text-molfile';
import { splitSmilesList } from '../src/io/batch-convert';
import { addMolfile, readScene, writeMolFile } from '../src/io/chem-formats';
import { writeCml } from '../src/io/cml';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { adoptSaved } from '../src/io/document-file';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { crystalPartialNote } from '../src/design/xray';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
/** A molfile's formula and its charges, sorted, as RDKit reads it. */
const read = (molblock: string): [string | null, number[]] => {
  const m = RDKit.get_mol(molblock);
  try {
    if (!m?.is_valid()) return [null, []];
    const atoms = JSON.parse(m.get_json()).molecules[0].atoms as { chg?: number }[];
    return [formulaFromJson(m.get_json()).formula, atoms.map((a) => a.chg ?? 0).filter((c) => c).sort((a, b) => a - b)];
  } finally { m?.delete(); }
};
/** The engine's molfile, the saved file, the form of a format with no hapto bond, and the saved file opened again. */
const everyWay = (d: Doc) => {
  const saved = writeMolFile(d).text;
  const e = new Doc();
  e.bulk(() => { addMolfile(e, saved, 0, 0, { fromFile: true }); });
  expect([...e.atoms.values()].filter((a) => a.multi).length).toBe([...d.atoms.values()].filter((a) => a.multi).length);
  return {
    engine: read(toMolfile(d, d.atoms.keys()).molblock), file: read(saved)[0],
    ionic: read(toMolfile(d, d.atoms.keys(), '', { files: true, multicentres: false }).molblock), again: read(toMolfile(e, e.atoms.keys()).molblock),
  };
};
type At = [z: number, label?: string];
/** ClPd with a chain of three atoms bonded η³, and an atom double-bonded to the middle one. */
const chain = (ends: [At, At, At], orders: [number, number], out?: number): Doc => {
  const d = new Doc();
  d.bulk(() => {
    const pd = d.addAtom(0, 20, 46).id;
    d.addBond(pd, d.addAtom(-30, 20, 17).id);
    const ids = ends.map(([z, label], i) => d.addAtom([-14, 0, 14][i], i === 1 ? -18 : -10, z, label ? { label } : {}).id);
    d.addBond(ids[0], ids[1], orders[0]);
    d.addBond(ids[1], ids[2], orders[1]);
    if (out) d.addBond(ids[1], d.addAtom(0, -33, out).id, 2);
    bondHapto(d, pd, ids);
  });
  return d;
};

describe('an η³ chain whose middle carbon has a double bond of its own', () => {
  it('has no hydrogen on either O of a carbonate, a dianion', () => {
    // Carbonate is CO3²⁻ (IUPAC, Nomenclature of Inorganic Chemistry 2005, Table IX), so with ClPd CClO3Pd.
    for (const o of [1, 1.5]) {
      const got = everyWay(chain([[8], [6], [8]], [o, o], 8));
      expect(got).toEqual({ engine: ['CClO3Pd', [-1, -1, 2]], file: 'CClO3Pd', ionic: ['CClO3Pd', [-1, -1, 2]], again: ['CClO3Pd', [-1, -1, 2]] });
    }
  });

  it('has CH2 ends in oxyallyl and trimethylenemethane', () => {
    // Acetone C3H6O and isobutene C4H8 (PubChem CID 180 and 8255), each less two H: C3H4O and C4H6 on ClPd.
    for (const [out, want] of [[8, 'C3H4ClOPd'], [6, 'C4H6ClPd']] as const) {
      const got = everyWay(chain([[6], [6], [6]], [1, 1], out));
      expect([got.engine[0], got.file, got.ionic[0], got.again[0]]).toEqual([want, want, want, want]);
    }
  });
});

describe('an η³ chain C–C(=O)–C or O–C(=O)–O that is not a dianion', () => {
  it('keeps its hydrogens where its ends have double bonds of their own', () => {
    // 1,4-Benzoquinone C6H4O2 and penta-1,4-dien-3-one C5H6O are whole molecules: on ClPd nothing is lost.
    // (formulas counted from the names, IUPAC Blue Book 2013, P-64.2.2.2.3 and P-64.2.2.1)
    for (const quinone of [true, false]) {
      const d = chain([[6], [6], [6]], [1, 1], 8);
      const [l, , r] = [...d.atoms.values()].find((a) => a.multi?.length)!.multi!;
      d.bulk(() => {
        const a = d.addAtom(-20, -40).id, b = d.addAtom(20, -40).id;
        d.addBond(l, a, 2);
        d.addBond(r, b, 2);
        if (!quinone) return;
        const c = d.addAtom(0, -50).id;
        d.addBond(a, c);
        d.addBond(c, b);
        d.addBond(c, d.addAtom(0, -65, 8).id, 2);
      });
      const want = quinone ? 'C6H4ClO2Pd' : 'C5H6ClOPd';
      const got = everyWay(d);
      expect([got.engine, got.file, got.ionic, got.again]).toEqual([[want, []], want, [want, []], [want, []]]);
    }
  });

  it('keeps the H of a hydrogencarbonate, also saved and opened again', () => {
    // Hydrogencarbonate is HCO3⁻ (IUPAC, Nomenclature of Inorganic Chemistry 2005, Table IX): on ClPd CHClO3Pd.
    const got = everyWay(chain([[8], [6], [8, 'OH']], [1, 1], 8));
    expect([got.engine[0], got.file, got.ionic[0], got.again[0]]).toEqual(['CHClO3Pd', 'CHClO3Pd', 'CHClO3Pd', 'CHClO3Pd']);
  });

  it('is still the carbonate with its middle carbon labelled C', () => {
    const got = everyWay(chain([[8], [6, 'C'], [8]], [1, 1], 8));
    expect([got.engine[0], got.file, got.ionic[0], got.again[0]]).toEqual(['CClO3Pd', 'CClO3Pd', 'CClO3Pd', 'CClO3Pd']);
  });
});

describe('an η³-amidinate with a group on its N', () => {
  it('is an anion with NMe ends, saved and opened again', () => {
    // N,N′-dimethylformamidine CH3N=CH–NHCH3 is C3H8N2; its amidinate is that less one H⁺, C3H7N2⁻, and with
    // one NH end C2H5N2⁻ (formamidine CH4N2, PubChem CID 68047, with a CH2 for each methyl).
    for (const [l, r, want] of [['NMe', 'NMe', 'C3H7ClN2Pd'], ['NH', 'NMe', 'C2H5ClN2Pd'], ['NMe', 'NH', 'C2H5ClN2Pd']] as const) {
      for (const orders of [[1, 2], [1.5, 1.5]] as [number, number][]) {
        const got = everyWay(chain([[7, l], [6, 'CH'], [7, r]], orders));
        expect(got).toEqual({ engine: [want, [-1, 1]], file: want, ionic: [want, [-1, 1]], again: [want, [-1, 1]] });
      }
    }
  });
});

it('an alkene bonded to a metal by both its carbons is not taken for a small ring when contracted', () => {
  // (a double bond with two different groups on an end has E/Z: ethene-1,2-diyl's carbons with a methyl each, but-2-ene)
  const d = new Doc();
  let ids: number[] = [];
  d.bulk(() => {
    const me = d.addAtom(-10, -12).id, a = d.addAtom(0, 0).id, b = d.addAtom(15, 0).id, me2 = d.addAtom(25, 12).id;
    d.addBond(me, a);
    d.addBond(a, b, 2);
    d.addBond(b, me2);
    const pt = d.addAtom(7, 18, 78).id;
    d.addBond(a, pt);
    d.addBond(b, pt);
    ids = [me, a, b, me2, pt];
  });
  expect(groupStereoLoss(d, ids)).toMatch(/E\/Z/);
});

it('a small ring with a labelled atom or a metal in it has no E/Z when contracted', () => {
  // (a double bond in a ring of up to seven atoms is cis only: IUPAC Blue Book 2013, P-93.5.1.4.1)
  for (const [z, label] of [[7, 'NMe'], [7, 'NBoc'], [7, 'NTs'], [6, 'CMe2'], [14, 'SiMe2'], [7, 'NH'], [8, undefined], [78, undefined]] as const) for (const n of [5, 6, 7, 8]) {
    // (a ring of n with one C=C, a methyl on one of its carbons, and the labelled atom opposite)
    const d = new Doc();
    let ids: number[] = [];
    d.bulk(() => {
      ids = Array.from({ length: n }, (_, i) => { const t = i * 2 * Math.PI / n; return d.addAtom(16 * Math.cos(t), 16 * Math.sin(t), i === 3 ? z : 6, i === 3 && label ? { label } : {}).id; });
      ids.forEach((a, i) => d.addBond(a, ids[(i + 1) % n], i ? 1 : 2));
      const me = d.addAtom(32, 0).id;
      d.addBond(ids[0], me);
      ids.push(me);
    });
    const loss = expect(groupStereoLoss(d, ids), `${label ?? z} in a ring of ${n}`);
    if (n < 8) loss.toBeNull(); else loss.toMatch(/E\/Z/);
  }
});

describe('CML', () => {
  it('opens a crossed double bond of a Chem4Word file as crossed', () => {
    const d = new Doc();
    d.bulk(() => {
      const c = [d.addAtom(0, 0).id, d.addAtom(12, -7).id, d.addAtom(24, 0).id, d.addAtom(36, -7).id];
      d.addBond(c[0], c[1]);
      d.addBond(c[1], c[2], 2, 'wavy');
      d.addBond(c[2], c[3]);
    });
    const text = writeCml(d.contents(), 'g');
    expect(text).toContain('<cml:bondStereo>S</cml:bondStereo>');
    expect(readScene('cml', text)!.mols[0].bonds.filter((b) => b.stereo === 'wavy').map((b) => b.order)).toEqual([2]);
  });

  const gone = (id: string) => `<atomArray><atom id="${id}" elementType="C"/></atomArray>`;
  const ethane = '<atomArray><atom id="p" elementType="C" x2="1" y2="2"/><atom id="q" elementType="C" x2="2" y2="2"/></atomArray><bondArray><bond atomRefs2="p q" order="1"/></bondArray>';

  it('reads molecules nested in molecules however deep, and counts each atom without a place once', () => {
    const outer = `<molecule>${gone('a')}<molecule>${gone('b')}<molecule>${gone('c')}<molecule>${ethane}</molecule></molecule></molecule></molecule>`;
    for (const text of [`<cml>${outer}</cml>`, `<cml><reaction><reactantList><reactant>${outer}</reactant></reactantList></reaction></cml>`]) {
      const s = readScene('cml', text)!;
      expect(s.leftOut).toBe(3);
      expect(s.mols.flatMap((m) => m.atoms)).toHaveLength(2);
      expect(s.mols.flatMap((m) => m.bonds)).toHaveLength(1);
    }
    // (and where no atom has a place)
    const none = readScene('cml', `<cml><molecule>${gone('a')}<molecule>${gone('b')}<molecule>${gone('c')}<molecule>${gone('d')}</molecule></molecule></molecule></molecule></cml>`)!;
    expect(none.leftOut).toBe(4);
    expect(none.mols).toHaveLength(0);
  });
});

describe('a CXSMILES line', () => {
  // (no source needed: the block's fields are ChemAxon Extended SMILES syntax, ethanol CCO the only structure)
  it('keeps a bar inside an atom label, wherever it is read', async () => {
    const text = 'CCO |$a|b;;$|';
    const same = vi.fn(async (s: string) => s);
    expect(cxSmiles(text)).toEqual({ smiles: 'CCO', extras: '$a|b;;$' });
    expect(await molfileOrSmiles(text, same)).toBe(text);
    expect(splitSmilesList(`${text}\tsample one`)).toEqual([{ smiles: text, name: 'sample one' }]);
    expect(isReactionSmiles('CCO>>CCO |$a|b;;$|')).toBe(true);
  });

  it('ends at its first bar where a $ is not round the atom labels', () => {
    expect(cxSmiles('CCO | $5 | bought | $6 |')).toBeNull();
    expect(cxSmiles('CCO |$5| bought |$6|')).toBeNull();
    expect(cxSmiles('CCO |c:1,$a|b;;$,&1:1|')?.extras).toBe('c:1,$a|b;;$,&1:1');
  });

  it('leaves a remark between bars in the name of a SMILES list', () => {
    expect(splitSmilesList('CCO | 5 g | bought |\nCCN |bought| amine\nCCC | $5 | bought | $6 |\nC[C@H](N)O | &1:1 | mix\nCO |r| two\nCN || three')).toEqual([
      { smiles: 'CCO', name: '| 5 g | bought |' }, { smiles: 'CCN', name: '|bought| amine' }, { smiles: 'CCC', name: '| $5 | bought | $6 |' },
      { smiles: 'C[C@H](N)O | &1:1 |', name: 'mix' }, { smiles: 'CO |r|', name: 'two' }, { smiles: 'CN ||', name: 'three' },
    ]);
  });

  it('is not two structures, nor a remark between bars, read as one', async () => {
    const same = vi.fn(async (s: string) => s);
    for (const text of ['CCO |a:1| CCN |a:2|', 'CCO |a:1|\nCCN |a:2|', 'CCO | 5 g | bought |']) {
      expect(cxSmiles(text)).toBeNull();
      expect(await molfileOrSmiles(text, same)).toBeNull();
    }
    expect(isReactionSmiles('CCO>>CC=O |a:1| CCN |a:2|')).toBe(false);
    expect(same).not.toHaveBeenCalled();
    // (still read: the plain block, an empty one, and one before a name in a list)
    expect(cxSmiles('CCO |a:1|')).toEqual({ smiles: 'CCO', extras: 'a:1' });
    expect(cxSmiles('CCO ||')).toEqual({ smiles: 'CCO', extras: '' });
    expect(splitReactionSmiles('C[C@H](N)O>>CCO |&1:1|').reactants).toEqual(['C[C@H](N)O |&1:1|']);
    expect(splitSmilesList('CCO |a:1| one | two\nCCN three\nCCC |x|y')).toEqual([{ smiles: 'CCO |a:1|', name: 'one | two' }, { smiles: 'CCN', name: 'three' }, { smiles: 'CCC', name: '|x|y' }]);
  });
});

describe('CDXML and CDX', () => {
  it('saves a kept bracket once when the file writes id = with spaces', () => {
    const { doc } = readCdxml("<CDXML><page><fragment id='9'><n id='1' p='10 10'/></fragment><bracketedgroup id = '20' BracketedObjectIDs='1' BracketUsage='Unspecified'/></page></CDXML>");
    adoptSaved(doc, writeCdxml(doc));
    expect(writeCdxml(doc).match(/<bracketedgroup/g)).toHaveLength(1);
  });

  it('gives an atom added after the largest id a free one, its bond still on it', () => {
    // (a CDX object's id is a UINT32: ChemDraw's CDX format documentation, "CDX File Format")
    const last = 2 ** 32 - 1;
    const d = readCdxml(`<CDXML><page id="1"><fragment id="2"><n id="${last}" p="10 10"/></fragment></page></CDXML>`).doc;
    let added = 0;
    d.edit('Draw', () => { added = d.addAtom(25, 10, 8).id; d.addBond(last, added); });
    const check = (text: string) => {
      const ids = [...text.matchAll(/\sid="(\d+)"/g)].map((m) => Number(m[1]));
      expect(Math.max(...ids)).toBe(last);
      const back = readCdxml(text).doc;
      expect([...back.atoms.values()].map((a) => a.z).sort()).toEqual([6, 8]);
      const [b] = back.bonds.values();
      expect([b.a1, b.a2].map((id) => back.atoms.get(id)?.z).sort()).toEqual([6, 8]);
    };
    const saved = writeCdxml(d);
    check(saved);
    check(cdxToCdxml(cdxmlToCdx(saved)));
    // (saved again, after the save was taken as the file: the same)
    adoptSaved(d, saved);
    check(writeCdxml(d));
    // (another program's file with an id past the limit, converted as it is)
    check(cdxToCdxml(cdxmlToCdx(`<CDXML><page id="1"><fragment id="2"><n id="${last}" p="10 10"/><n id="${last + 1}" p="25 10" Element="8"/><b id="3" B="${last}" E="${last + 1}"/></fragment></page></CDXML>`)));
  });

  it('says that a graphic too far out for CDX was moved, once for each', () => {
    const at = (body: string) => { const notes: string[] = []; cdxmlToCdx(`<CDXML BoundingBox="0 0 40020 40020"><page id="1" BoundingBox="0 0 40020 40020">${body}</page></CDXML>`, notes); return notes; };
    const far = 'BoundingBox="40000 40000 40020 40020"';
    expect(at(`<graphic id="2" GraphicType="Rectangle" ${far}/>`)).toEqual([expect.stringMatching(/^a position /)]);
    expect(at(`<graphic id="2" GraphicType="Oval" ${far} Center3D="40010 40010 0"/>`)).toEqual([expect.stringMatching(/^a position /)]);
    // (a structure's box is its atoms': not said for itself, and a graphic on the page not at all)
    expect(at(`<fragment id="2" ${far}><n id="3" p="10 10"/></fragment><graphic id="4" GraphicType="Rectangle" BoundingBox="10 10 40 40"/>`)).toEqual([]);
  });
});

it('the crystal note for an unread symmetry says how many operations could not be read', () => {
  // (no source needed: the app's own wording)
  expect(crystalPartialNote({ noSymmetry: 'P 21/c', unreadOps: 1 })).toMatch(/^One of the symmetry operations .*could not be read/);
  expect(crystalPartialNote({ noSymmetry: 'P 21/c', unreadOps: 3 })).toMatch(/^3 of the symmetry operations .*could not be read/);
});
