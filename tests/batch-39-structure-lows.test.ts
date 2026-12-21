// Structure chemistry lows, coordinators #1242 ([C] batch 39). Drawings are made up here in code.
// Chemistry: a carbamate's N (Boc, Cbz) carries the acyl group, one H and one more group; an
// ammonium or phosphonium carries four (Clayden, Organic Chemistry, 2nd ed., ch. 8 and 23).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import * as rn from '../src/chem/r-numbers';
import * as gs from '../src/chem/group-smiles';
import * as arom from '../src/chem/aromatic';
import * as expand from '../src/chem/expand';

describe('R numbers after a named group, on an onium, and after a group alone', () => {
  it('raises the R number after Boc, Cbz or Fmoc on an NH: BocNHR², not two R groups', () => {
    expect(rn.rNumberDigits('BocNHR2')).toEqual([6]);
    expect(rn.rNumberDigits('CbzNHR2')).toEqual([6]);
    expect(rn.rNumberDigits('FmocNHR2')).toEqual([7]);
    expect(rn.rNumberDigits('TBDMSOR1')).toEqual([7]);
    expect(rn.rNumberDigits('TrtNHR2')).toEqual([6]);
  });

  it('counts the R groups of an ammonium or phosphonium: PhNHR2+ and PhPR3+', () => {
    expect(rn.rNumberDigits('PhNHR2+')).toEqual([]);
    expect(rn.rNumberDigits('PhPR3+')).toEqual([]);
    expect(rn.rNumberDigits('PhNHR2+HCl')).toEqual([5]);
    expect(rn.rNumberDigits('PhPR3+Br-')).toEqual([]);
    // (neutral, the same text is R² and R³, as before)
    expect(rn.rNumberDigits('PhNHR2')).toEqual([5]);
    expect(rn.rNumberDigits('PhPR3')).toEqual([4]);
  });

  it('raises the R number after a group alone: AcR¹, PhR¹', () => {
    expect(rn.rNumberDigits('AcR1')).toEqual([3]);
    expect(rn.rNumberDigits('PhR1')).toEqual([3]);
    expect(rn.rNumberDigits('ArR1')).toEqual([3]);
  });
});

describe('Contract Label says why a group joined at a later atom of its first label is refused', () => {
  // F–CH2CH2 with the rest joined at the label's far CH2: the group can't be written from its first atom
  it('names the join, not the label\'s text', () => {
    const doc = new Doc();
    const ids = new Set<number>();
    doc.edit('d', () => {
      const f = doc.addAtom(0, 0, 9), l = doc.addAtom(20, 0, 6, { label: 'CH2CH2' }), c = doc.addAtom(40, 0, 6);
      doc.addBond(f.id, l.id);
      doc.addBond(l.id, c.id, 1, 'solid', { beginAttach: 3 });
      ids.add(f.id); ids.add(l.id);
    });
    const r = gs.selectedGroup(doc, ids);
    expect('error' in r && r.error).toMatch(/later atom of its first label/);
  });
});

describe('Aromatic Rings: Circle or Kekulé counts every ring it changes and undoes by its name', () => {
  it('says two rings for one ring of a circled naphthalene picked', () => {
    const doc = new Doc();
    const { one } = doc.edit('b', () => {
      const L = 14.4, h = L * Math.sqrt(3) / 2;
      const P = [[0, -L / 2], [0, L / 2], [-h, L], [-2 * h, L / 2], [-2 * h, -L / 2], [-h, -L], [h, L], [2 * h, L / 2], [2 * h, -L / 2], [h, -L]];
      const a = P.map(([x, y]) => doc.addAtom(x, y).id);
      const bond = (i: number, j: number, o: number) => doc.addBond(a[i], a[j], o).id;
      bond(0, 1, 2);
      const one = [bond(1, 2, 1), bond(2, 3, 2), bond(3, 4, 1), bond(4, 5, 2), bond(5, 0, 1)];
      bond(1, 6, 1); bond(6, 7, 2); bond(7, 8, 1); bond(8, 9, 2); bond(9, 0, 1);
      return { one };
    });
    expect(doc.edit('c', () => arom.circleRings(doc, []))).toBe(2);
    // (the outer bonds of one ring only: the other ring is not among them, and changes too)
    expect(doc.edit('k', () => arom.kekulize(doc, one))).toBe(2);
    expect([...doc.bonds.values()].filter((b) => b.order === 2)).toHaveLength(5);
  });

  it('names the undo step as the command', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(new URL('../src/editor/editor.ts', import.meta.url), 'utf8');
    const keymap = fs.readFileSync(new URL('../src/editor/keymap.ts', import.meta.url), 'utf8');
    const name = /'aromatic-circles': '([^']+)'/.exec(keymap)![1];
    expect(src).toContain(`doc.edit('${name}'`);
    expect(src).not.toContain("doc.edit('Aromatic Circles'");
  });
});

describe('Expand Label leaves no attach character behind and no error on a molfile it can\'t read', () => {
  it('leaves a truncated V3000 table alone and expands the complete table', () => {
    // BIOVIA CTfile Formats (2020), V3000 atom and bond blocks and R-group attachment points.
    const doc = new Doc();
    let l = 0;
    doc.edit('d', () => { const na = doc.addAtom(0, 0, 11), a = doc.addAtom(20, 0, 6, { label: 'CH3' }); doc.addBond(na.id, a.id); l = a.id; });
    const v3 = '\n  RDKit          2D\n\n  0  0  0  0  0  0  0  0  0  0999 V3000\nM  V30 BEGIN CTAB\nM  V30 COUNTS 2 1 0 0 0\nM  V30 BEGIN ATOM\nM  V30 1 R# 0 0 0 0\nM  V30 2 C 1.5 0 0 0\nM  V30 END ATOM\nM  V30 BEGIN BOND\nM  V30 1 1 1 2\nM  V30 END BOND\nM  V30 END CTAB\nM  END\n';
    let out: unknown = 'not run';
    const truncated = v3.slice(0, v3.indexOf('M  V30 END BOND'));
    doc.edit('Expand Label', () => { out = expand.expandWithMolblock(doc, l, truncated); });
    expect(out).toEqual([]);
    expect(doc.atoms.get(l)?.label).toBe('CH3');
    // (nor one with only the * read)
    const star = '\n  RDKit          2D\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 R#  0  0\nM  END\n';
    doc.edit('Expand Label', () => { out = expand.expandWithMolblock(doc, l, star); });
    expect(out).toEqual([]);
    expect(doc.atoms.get(l)?.label).toBe('CH3');
    doc.edit('Expand Label', () => { out = expand.expandWithMolblock(doc, l, v3); });
    expect(out).toHaveLength(1);
    expect(doc.atoms.size).toBe(2);
    expect(doc.bonds.size).toBe(1);
    expect([...doc.atoms.values()].some((a) => a.label === 'CH3')).toBe(false);
  });

  it('drops the label\'s own attach character from the bond it hung by', () => {
    // F–CH2CH2F drawn as F and a label CH2CH2F whose bond meets its first character
    const doc = new Doc();
    let l = 0, f = 0;
    doc.edit('d', () => { const fa = doc.addAtom(0, 0, 9), a = doc.addAtom(20, 0, 6, { label: 'CH2' }); doc.addBond(fa.id, a.id, 1, 'solid', { endAttach: 1 }); l = a.id; f = fa.id; });
    const mb = '\n  RDKit          2D\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 R#  0  0\n    1.5000    0.0000    0.0000 C   0  0\n  1  2  1  0\nM  END\n';
    doc.edit('Expand Label', () => { expand.expandWithMolblock(doc, l, mb); });
    const b = [...doc.bonds.values()].find((x) => x.a1 === f || x.a2 === f)!;
    expect(b.beginAttach ?? b.endAttach).toBeUndefined();
  });
});
