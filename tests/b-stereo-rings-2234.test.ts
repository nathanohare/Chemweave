// @vitest-environment jsdom

// Warnings of aromatic rings, groups drawn and typed that are alike, contracted groups with one name, CXSMILES fields parted by
// a semicolon, repeat units joined head-to-head and attachment points on a C=O (coordinators #2234).
// Structures are made up here in code: naphthalene, 2-pyridone and small carbons.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { possibleStereocentres } from '../src/chem/stereo';
import { ringStereocentre, viewRingOf } from '../src/chem/ring-views';
import { cxFields } from '../src/chem/reaction-io';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { molProps } from '../src/chem/props';
import { queryNotes, readKet, readMolfile, readMrv, countQueries } from '../src/io/chem-formats';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smiles = (block: string): string | null => {
  const m = RDKit.get_mol(block);
  try { return m?.get_smiles() ?? null; } finally { m?.delete(); }
};
const engine = (d: Doc) => smiles(toMolfile(d, [...d.atoms.keys()]).molblock);
const warnings = (d: Doc) => [...d.atoms.values()].flatMap((a) => atomWarnings(d, a));
const made = (f: (d: Doc) => void): Doc => { const d = new Doc(); d.edit('draw', () => f(d)); return d; };
/** A six-membered ring with these bond orders, its atoms' ids in order. */
const ring = (d: Doc, orders: number[]): number[] => {
  const ids = orders.map((_, i) => d.addAtom(14.4 * Math.cos((i * Math.PI) / 3), 14.4 * Math.sin((i * Math.PI) / 3), 6).id);
  ids.forEach((x, i) => d.addBond(x, ids[(i + 1) % 6], orders[i]));
  return ids;
};
const AROMATIC = [1.5, 1.5, 1.5, 1.5, 1.5, 1.5];

describe('warnings of too many bonds in aromatic rings', () => {
  it('has none for naphthalene with one ring aromatic and the other with double bonds', () => {
    const d = made((x) => {
      const i = ring(x, [1.5, 2, 1, 2, 1, 2]);
      const n = [[28.8, 0], [36, 12.47], [28.8, 24.9], [14.4, 24.9]].map(([p, q]) => x.addAtom(p, q, 6).id);
      [[i[0], n[0]], [n[0], n[1]], [n[1], n[2]], [n[2], n[3]], [n[3], i[1]]].forEach(([p, q]) => x.addBond(p, q, 1.5));
    });
    // (no source needed: naphthalene written by hand, to say which molecule the drawing is)
    expect(engine(d)).toBe(smiles('c1ccc2ccccc2c1'));
    expect(warnings(d)).toEqual([]);
  });
  it('has none for 2-pyridone drawn aromatic, its NH typed or not', () => {
    for (const label of ['NH', null]) {
      const d = made((x) => { const i = ring(x, AROMATIC); x.updateAtom(i[0], { z: 7, label }); x.addBond(i[1], x.addAtom(14.4, 25, 8).id, 2); });
      // (no source needed: 2-pyridone written by hand, to say which molecule the drawing is)
      expect(engine(d), String(label)).toBe(smiles('O=c1cccc[nH]1'));
      expect(warnings(d), String(label)).toEqual([]);
    }
  });
  it('has none for the ring O or NMe of the like of 2-pyridone, typed as labels', () => {
    for (const [z, label] of [[7, 'NMe'], [8, 'O'], [7, 'HN']] as const) {
      const d = made((x) => { const i = ring(x, AROMATIC); x.updateAtom(i[0], { z, label }); x.addBond(i[1], x.addAtom(14.4, 25, 8).id, 2); });
      expect(warnings(d), label).toEqual([]);
    }
  });
  it('still says a C=O on a ring with no other way to write it, and an NH beside a thiazole\'s sulfur', () => {
    const one = made((x) => { const i = ring(x, AROMATIC); x.addBond(i[1], x.addAtom(14.4, 25, 8).id, 2); });
    expect(warnings(one).join()).toContain('C has 5 bonds');
    const azole = made((x) => {
      const i = [0, 1, 2, 3, 4].map((k) => x.addAtom(12.2 * Math.cos(k * 1.2566), 12.2 * Math.sin(k * 1.2566), k === 2 ? 16 : 6).id);
      i.forEach((a, k) => x.addBond(a, i[(k + 1) % 5], 1.5));
      x.updateAtom(i[0], { z: 7, label: 'NH' });
    });
    expect(warnings(azole).join()).toContain('4 bonds');
  });
  it('are found once for a ring system, however many NH labels it has', () => {
    // (a strip of fused six-membered rings, an NH in every second one)
    const d = made((x) => {
      let [p, q] = [x.addAtom(0, 0, 6).id, x.addAtom(0, 14.4, 6).id];
      x.addBond(p, q, 1.5);
      for (let k = 1; k <= 300; k++) {
        const at = k * 24.9, a = x.addAtom(at - 12.5, -7.2, 6, k % 2 ? { label: 'NH', z: 7 } : {}).id, b = x.addAtom(at - 12.5, 21.6, 6).id, c = x.addAtom(at, 0, 6).id, e = x.addAtom(at, 14.4, 6).id;
        [[p, a], [a, c], [c, e], [e, b], [b, q]].forEach(([m, n]) => x.addBond(m, n, 1.5));
        [p, q] = [c, e];
      }
    });
    const start = performance.now();
    warnings(d);
    expect(performance.now() - start).toBeLessThan(2000);
  });
  it('still says a carbon with five bonds, and an NH where the ring needs a double bond', () => {
    const five = made((x) => { const i = ring(x, AROMATIC); x.addBond(i[1], x.addAtom(14.4, 25, 8).id, 2); x.addBond(i[1], x.addAtom(30, 10, 6).id, 1); });
    expect(warnings(five).join()).toContain('C has 5 bonds');
    const nh = made((x) => { const i = ring(x, AROMATIC); x.updateAtom(i[0], { z: 7, label: 'NH' }); });
    expect(warnings(nh).join()).toContain('NH');
  });
});

/** A carbon with a bond to each group `add` draws. */
const carbon = (...groups: ((d: Doc, at: number, x: number, y: number) => void)[]): { d: Doc; c: number } => {
  let c = 0;
  const d = made((x) => { c = x.addAtom(0, 0, 6).id; groups.forEach((g, k) => { const a = (k * 2 * Math.PI) / groups.length; g(x, c, 14.4 * Math.cos(a), 14.4 * Math.sin(a)); }); });
  return { d, c };
};
const typed = (label: string, z = 6, group?: string) => (d: Doc, at: number, x: number, y: number) => { d.addBond(at, d.addAtom(x, y, z, { label, ...(group ? { group } : {}) }).id, 1); };
const atom = (z: number) => (d: Doc, at: number, x: number, y: number) => { d.addBond(at, d.addAtom(x, y, z).id, 1); };
const isCentre = ({ d, c }: { d: Doc; c: number }) => possibleStereocentres(d, d.atoms.keys()).has(c);

describe('groups that are alike', () => {
  const nitro = (d: Doc, at: number, x: number, y: number) => { const n = d.addAtom(x, y, 7).id; d.addBond(at, n, 1); for (const s of [10, -10]) d.addBond(n, d.addAtom(1.8 * x + s, 1.8 * y + s, 8).id, 2); };
  it('takes an NO2 label and an N(=O)=O drawn with five bonds for the same group', () => {
    expect(isCentre(carbon(atom(8), typed('NO2', 7), nitro))).toBe(false);
    expect(isCentre(carbon(atom(8), atom(17), nitro))).toBe(true);
  });
  it('tells two groups contracted to one name apart by what is in them', () => {
    expect(isCentre(carbon(atom(8), typed('Aux', 6, '[C@H](C)Cl'), typed('Aux', 6, '[C@@H](C)Cl')))).toBe(true);
    expect(isCentre(carbon(atom(8), typed('Aux', 6, '[C@H](C)Cl'), typed('Aux', 6, '[C@H](C)Cl')))).toBe(false);
  });
  it('takes two nitro groups with a heavier oxygen for the same, whichever oxygen was drawn first', () => {
    const heavy = (first: boolean) => (d: Doc, at: number, x: number, y: number) => { const n = d.addAtom(x, y, 7).id; d.addBond(at, n, 1); for (const s of [10, -10]) d.addBond(n, d.addAtom(1.8 * x + s, 1.8 * y + s, 8, (s > 0) === first ? { isotope: 18 } : {}).id, 2); };
    expect(isCentre(carbon(atom(8), atom(17), heavy(true), heavy(false)))).toBe(false);
  });
  it('reads a label with a second bond outside the atoms asked about as no group on one bond', () => {
    const { d, c } = carbon(atom(8), typed('CH2CH2'), typed('CH2CH2'));
    const label = [...d.atoms.values()].find((a) => a.label)!;
    let cl = 0;
    d.edit('more', () => { cl = d.addAtom(-20, -20, 17).id; d.addBond(label.id, cl, 1); });
    expect(possibleStereocentres(d, [...d.atoms.keys()].filter((id) => id !== cl)).has(c)).toBe(true);
  });
  describe('on one ring atom, in ring views too', () => {
    type Group = (d: Doc, at: number, x: number, y: number) => void;
    const differ = (...groups: Group[]) => {
      let at = 0, all: number[] = [];
      const d = made((x) => {
        const i = ring(x, [1, 1, 1, 1, 1, 1]);
        at = i[0];
        all = i;
        groups.forEach((g, k) => g(x, at, 26, k ? -8 : 8));
      });
      const found = viewRingOf(d, all);
      if (!('ring' in found)) throw new Error(found.why);
      return ringStereocentre(d, found.ring, at);
    };
    const chain = (n: number): Group => (d, at, x, y) => { let last = at; for (let k = 0; k < n; k++) { const next = d.addAtom(x + 13 * k, y + (k % 2) * 5, 6).id; d.addBond(last, next, 1); last = next; } };
    it('takes an Et label and a drawn ethyl for the same', () => {
      expect(differ(typed('Et'), chain(2))).toBe(false);
      expect(differ(typed('Et'), chain(1))).toBe(true);
    });
    it('takes an NO2 label and a drawn nitro group for the same', () => expect(differ(typed('NO2', 7), nitro)).toBe(false));
    it('tells a CH2 from a methyl, and two groups of one name', () => {
      expect(differ(typed('CH2'), typed('CH3'))).toBe(true);
      expect(differ(typed('Aux', 6, '[C@H](C)Cl'), typed('Aux', 6, '[C@@H](C)Cl'))).toBe(true);
    });
    it('tells a group from an astatine-210 of the drawing', () => {
      const at210: Group = (d, at, x, y) => { d.addBond(at, d.addAtom(x, y, 85, { isotope: 210 }).id, 1); };
      expect(differ(at210, chain(1))).toBe(true);
      expect(differ(at210, at210)).toBe(false);
    });
    it('compares groups of other sizes without going through them', () => {
      const start = performance.now();
      expect(differ(typed('Et'), chain(2400))).toBe(true);
      expect(performance.now() - start).toBeLessThan(1500);
    });
  });
});

describe('CXSMILES fields', () => {
  it('end at a semicolon before another field, not inside one', () => {
    expect(cxFields('&1:1,7;Sg:n:3,4::ht')).toEqual(['&1:1,7', 'Sg:n:3,4::ht']);
    expect(cxFields('(1,2,;3,4,);$R1;;$;m:2:1.3')).toEqual(['(1,2,;3,4,)', '$R1;;$', 'm:2:1.3']);
    expect(cxFields('&1:1,7;;Sg:n:3::ht')).toEqual(['&1:1,7', 'Sg:n:3::ht']);
    expect(cxFields('Sg:n:3,4:a;bar:ht;r')).toEqual(['Sg:n:3,4:a;bar:ht', 'r']);
    expect(cxFields('atomProp:0.note.a;b:c,&1:1')).toEqual(['atomProp:0.note.a;b:c', '&1:1']);
  });
});

describe('CXSMILES with its fields parted by semicolons, given to the chemistry engine', () => {
  // (made up: a chlorinated chain with a repeat unit; with commas it is as ChemAxon documents CXSMILES)
  const text = (sep: string) => `C[C@H](Cl)CCC |Sg:n:3,4::ht${sep}&1:1|`;
  it('gives the same molfile as with commas: its stereo group, and its repeat unit head-to-tail', () => {
    const got = smilesMolblock(RDKit, text(';'))!;
    expect(got).toBe(smilesMolblock(RDKit, text(',')));
    expect(got).toMatch(/MDLV30\/STERAC1/);
    expect(got).toMatch(/CONNECT=HT/);
    for (const x of ['CCO |;&1:1|', 'C[C@H](Cl)CCC |&1:1;Sg:n:3,4::ht;r|', 'C[C@H](Cl)CCC |Sg:n:3,4::ht;;(,,;,,)|', 'C[C@H](Cl)CCC |$;;;;;A$;&1:1|']) expect(() => smilesMolblock(RDKit, x), x).not.toThrow();
  });
  it('gives a sheet the same values', () => {
    expect(molProps(RDKit, text(';'))).toEqual(molProps(RDKit, text(',')));
  });
});

describe('a repeat unit joined head-to-head in a file', () => {
  const said = (m: Parameters<typeof countQueries>[0]) => queryNotes(countQueries(m, {})).join();
  const NOTE = '1 repeat unit joined head-to-head, or either way around, was read as head-to-tail';
  const ket = (connectivity: string) => JSON.stringify({
    root: { nodes: [{ $ref: 'mol0' }] },
    mol0: { type: 'molecule', atoms: [0, 1, 2, 3].map((x) => ({ label: 'C', location: [x, 0, 0] })), bonds: [0, 1, 2].map((k) => ({ type: 1, atoms: [k, k + 1] })), sgroups: [{ type: 'SRU', atoms: [1, 2], subscript: 'n', connectivity }] },
  });
  const mol = (way: string) => ['', '  test', '', '  4  3  0  0  0  0  0  0  0  0999 V2000',
    ...[0, 1, 2, 3].map((x) => `${(x + 0).toFixed(4).padStart(10)}    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`),
    '  1  2  1  0', '  2  3  1  0', '  3  4  1  0', 'M  STY  1   1 SRU', `M  SCN  1   1 ${way} `, 'M  SAL   1  2   2   3', 'M  SMT   1 n', 'M  END'].join('\n');
  const mrv = (way: string) => `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray>${[1, 2, 3, 4].map((k) => `<atom id="a${k}" elementType="C" x2="${k}" y2="0"/>`).join('')}</atomArray><bondArray>${[1, 2, 3].map((k) => `<bond atomRefs2="a${k} a${k + 1}" order="1"/>`).join('')}</bondArray><molecule molID="m2" id="sg1" role="SruSgroup" atomRefs="a2 a3" title="n" connect="${way}"/></molecule></MChemicalStruct></MDocument></cml>`;
  it('is said on opening', () => {
    expect(said(readKet(ket('HH'))!.mols[0])).toContain(NOTE);
    expect(said(readMrv(mrv('hh'))!.mols[0])).toContain(NOTE);
    expect(said(readMolfile(mol('EU'))!)).toContain(NOTE);
    for (const m of [readKet(ket('HT'))!.mols[0], readMrv(mrv('ht'))!.mols[0], readMolfile(mol('HT'))!]) expect(said(m)).not.toContain('head');
  });
});

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5 }) : k === 'getTransform' ? () => new DOMMatrix() : noop), set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
function editorOn(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

describe('Attachment Point on the end of a double bond', () => {
  const end = (z: number) => { let id = 0; const d = made((x) => { id = x.addAtom(0, 0, z).id; x.addBond(x.addAtom(14.4, 0, 6).id, id, 2); }); return { d, id }; };
  it('leaves a C=O as it is, and says why', () => {
    const { d, id } = end(8), ed = editorOn(d);
    let said = '';
    ed.onNotice = (t: string) => { said = t; };
    expect(ed.setAttachPoint(id, 'Wavy')).toBe(false);
    expect(d.atoms.get(id)).toMatchObject({ z: 8 });
    expect(said).toBe('This atom has no hydrogen for an attachment point to replace.');
  });
  it('leaves a C=S and a V=O as they are too', () => {
    const { d, id } = end(16);
    expect(editorOn(d).setAttachPoint(id, 'Wavy')).toBe(false);
    let o = 0;
    const v = made((x) => { o = x.addAtom(0, 0, 8).id; x.addBond(x.addAtom(14.4, 0, 23).id, o, 2); });
    expect(editorOn(v).setAttachPoint(o, 'Wavy')).toBe(false);
  });
  it('goes on a new bond from a =CH2', () => {
    const { d, id } = end(6), ed = editorOn(d);
    expect(ed.setAttachPoint(id, 'Wavy')).toBe(true);
    expect(d.atoms.get(id)!.attach).toBeUndefined();
    expect(d.atoms.size).toBe(3);
  });
});
