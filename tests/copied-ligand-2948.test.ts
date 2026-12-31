// @vitest-environment jsdom
// A ligand copied without its metal (coordinators #2948): its configuration is the one drawn however the drawing is turned, and the brackets of a
// repeat group go with it where its chain ends at the metal, not those of the whole complex. Made-up skeletons, so no source is needed.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay } from '../src/model';
import { molfileToSave } from '../src/io/chem-formats';
import { smilesMolfile } from '../src/chem/molfile';

let RDKit: { get_mol(s: string): { get_smiles(): string; delete(): void } };
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

/** Ethyl and methyl on a labeled P or S that a palladium is on, the metal, the ethyl and the methyl at `angles`, all turned by `turn`: the ligand copied alone, or the whole. */
function copied(label: string, angles: readonly number[], marks: readonly (BondDisplay | undefined)[], turn: number, whole = false, unsaid?: number[]): string {
  const doc = new Doc(), ids: number[] = [];
  doc.edit('Draw', () => {
    const at = (a: number, r = 20) => { const q = ((a + turn) * Math.PI) / 180; return [r * Math.cos(q), -r * Math.sin(q)] as const; };
    const p = doc.addAtom(0, 0, 6, { label }).id, m = doc.addAtom(...at(angles[0]), 46).id, e = doc.addAtom(...at(angles[1]), 6).id, e2 = doc.addAtom(...at(angles[1], 40), 6).id, c = doc.addAtom(...at(angles[2]), 6).id;
    doc.addBond(p, m, 1, marks[0]); doc.addBond(p, e, 1, marks[1]); doc.addBond(e, e2); doc.addBond(p, c, 1, marks[2]);
    ids.push(p, e, e2, c, ...(whole ? [m] : []));
  });
  const file = smilesMolfile(doc, ids);
  unsaid?.push(file.wedgesUnsaid ?? 0);
  const mol = RDKit.get_mol(file.molblock);
  try { return mol.get_smiles(); } finally { mol.delete(); }
}

describe('a labeled phosphine or sulfoxide on a metal, with a wedge or hash on its bond to the metal and on another', () => {
  const TURNS = Array.from({ length: 12 }, (_, i) => i * 30), MARKS: (BondDisplay | undefined)[] = [undefined, 'wedge', 'hash'];
  it('has one configuration however the drawing is turned, copied alone or with the metal', () => {
    for (const label of ['PPh', 'SO']) for (const angles of [[90, 210, 330], [90, 200, 250], [90, 180, 270]]) for (const metal of ['wedge', 'hash'] as const) for (const ethyl of MARKS) for (const methyl of MARKS) for (const whole of [false, true]) {
      const read = new Set(TURNS.map((t) => copied(label, angles, [metal, ethyl, methyl], t, whole)));
      expect(read.size, `${label} ${angles} ${metal} ${ethyl} ${methyl} ${whole}`).toBe(1);
    }
  });
  it('is the hand that the mark on the metal gives: the other one where a wedge there is a hash', () => {
    for (const label of ['PPh', 'SO']) {
      const [up, down] = (['wedge', 'hash'] as const).map((metal) => copied(label, [90, 210, 330], [metal, 'wedge', undefined], 0));
      expect(up).toContain('@'); expect(down).toContain('@'); expect(up).not.toBe(down);
      expect(copied(label, [90, 210, 330], ['wedge', undefined, undefined], 0)).toBe(up);
    }
  });
});

describe('a mark that says the other hand than the one on the bond to the metal', () => {
  it('is reported as left out, and one that says the same is not', () => {
    const left = (ethyl: BondDisplay): number => { const unsaid: number[] = []; copied('PPh', [90, 210, 330], ['wedge', ethyl, undefined], 0, false, unsaid); return unsaid[0]; };
    expect([left('wedge'), left('hash')]).toEqual([0, 1]);
  });
});

const groups = (text: string) => text.match(/\b(SRU|MUL)\b/g)?.length ?? 0;
const brackets = (doc: Doc, x1: number, x2: number, top: number, bottom: number, count: string) => {
  for (const [px, repeat] of [[x1], [x2, count]] as [number, string?][]) doc.addShape({ kind: 'bracket', bracket: 'square', x1: px, y1: repeat ? top : bottom, x2: px, y2: repeat ? bottom : top, repeat } as never);
};

describe('brackets round part of a ligand', () => {
  it('are copied with a chain that ends at the metal through its S or P, as through an O', () => {
    for (const z of [8, 15, 16]) for (const joined of [undefined, 'dative'] as const) {
      const doc = new Doc(); let ids: number[] = [];
      doc.edit('Draw', () => {
        const at = [6, 6, 6, z, 46].map((el, i) => doc.addAtom(i * 20, 0, el).id);
        for (let i = 1; i < 5; i++) doc.addBond(at[i - 1], at[i], 1, i === 4 ? joined : undefined);
        ids = at.slice(1, 4);
        if (z === 15) { const methyl = doc.addAtom(60, 20, 6).id; doc.addBond(at[3], methyl); ids.push(methyl); }
        brackets(doc, 10, 70, -30, 30, '3');
      });
      expect(groups(molfileToSave(doc, ids).molblock), `${z} ${joined}`).toBe(1);
    }
  });
  it('are left off a chelate copied out of a complex they count', () => {
    for (const z of [7, 15, 16]) {
      const doc = new Doc(); let ids: number[] = [];
      doc.edit('Draw', () => {
        ids = [doc.addAtom(0, 0, z).id, doc.addAtom(0, 20, 6).id, doc.addAtom(20, 20, 6).id, doc.addAtom(20, 0, z).id];
        const m = doc.addAtom(10, -20, 46).id;
        for (const [x, y] of [[ids[0], ids[1]], [ids[1], ids[2]], [ids[2], ids[3]], [ids[0], m], [ids[3], m]]) doc.addBond(x, y);
        brackets(doc, -15, 35, -10, 30, '2');
      });
      expect(groups(molfileToSave(doc, ids).molblock), String(z)).toBe(0);
    }
  });
});
