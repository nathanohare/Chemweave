// @vitest-environment jsdom
//
// Labels and structures (coordinators batch 1674): polymer beads as Hammett reference positions, text
// boxes whose digits count atoms, drawings with very many ions, and mass numbers of labels typed over.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { toMolfile } from '../src/chem/molfile';
import { hammettSites } from '../src/chem/hammett-match';
import { readSpecies } from '../src/chem/species';
import { saltWarning, unbalancedIons } from '../src/chem/counterion';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { tempCell } from '../src/kb/compounds';
import { attachRefs, refAtoms, refLabel } from '../src/sheet/hammett-refs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

window.requestAnimationFrame = () => 0;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix() : () => undefined),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

/** Anisole with a point of attachment para to its OMe, and perhaps another on the ring carbon beside that. */
function anisole(para: { attach: string; attachNum?: number }, beside?: { attach: string; attachNum?: number }): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(14.4 * Math.cos((i * Math.PI) / 3), 14.4 * Math.sin((i * Math.PI) / 3)));
    ring.forEach((a, i) => doc.addBond(a.id, ring[(i + 1) % 6].id, i % 2 ? 1 : 2));
    const at = (i: number, z: number, more = {}) => { const a = doc.addAtom(2 * ring[i].x, 2 * ring[i].y, z, more); doc.addBond(ring[i].id, a.id, 1); return a; };
    at(0, 0, para);
    if (beside) at(1, 0, beside);
    const o = at(3, 8), me = doc.addAtom(-43.2, 0);
    doc.addBond(o.id, me.id, 1);
  });
  return doc;
}

describe('a polymer bead as the reference position', () => {
  it('is named as a bead, and a diamond comes before it for "numbered"', () => {
    const doc = anisole({ attach: 'PolymerBead' }, { attach: 'Unspecified' });
    expect([...attachRefs(doc).keys()].sort()).toEqual(['bead', 'numbered']);
    expect(refAtoms(doc, 'bead').map((a) => a.attach)).toEqual(['PolymerBead']);
    expect(refAtoms(doc, 'numbered').map((a) => a.attach)).toEqual(['Unspecified']);
    // (a bead given a number by a file still answers to it)
    const three = anisole({ attach: 'PolymerBead', attachNum: 3 });
    expect([...attachRefs(three).keys()]).toEqual(['3']);
    expect(refAtoms(three, '3')).toHaveLength(1);
    expect(refLabel('bead')).toContain('Polymer bead');
    // (each drawn alone, as a second point on the ring is no group with a σ: the OMe is para to it)
    // (no source needed: C1 and C4 of the ring drawn, the para places by definition)
    const alone = (attach: string) => { const d = anisole({ attach }); return toMolfile(d, d.atoms.keys(), '', { attachKinds: true }).molblock!; };
    for (const ref of ['bead', 'Polymer bead']) expect(hammettSites(RDKit, alone('PolymerBead'), ref), ref).toMatchObject({ sites: [{ place: 'para' }] });
    // (sheets saved when a bead's reference was called "numbered" still find it)
    expect(hammettSites(RDKit, alone('PolymerBead'), 'numbered')).toMatchObject({ sites: [{ place: 'para' }] });
    expect(refAtoms(anisole({ attach: 'PolymerBead' }), 'numbered')).toHaveLength(1);
    expect(hammettSites(RDKit, alone('Star'), 'numbered')).toHaveProperty('error');
    expect(hammettSites(RDKit, alone('Star'), 'bead')).toEqual({ error: expect.stringMatching(/no polymer bead attachment point/) });
  });
});

describe('a text box of one element with a number', () => {
  it('has no charge of -60', () => {
    for (const text of ['C60−', 'O100−', 'C16+', 'C₆₀⁻', 'O₁₀₀⁻', 'C60 -', '[C60]-']) expect(readSpecies(text)?.charge ?? 0, text).toBe(0);
    // (no source needed: the charges are the ones written)
    for (const [text, q] of [['Fe3+', 3], ['Cl−', -1], ['Hf4+', 4], ['BF4−', -1], ['SO₄²⁻', -2]] as const) expect(readSpecies(text)?.charge, text).toBe(q);
  });
});

describe('a drawing with very many ions', () => {
  it('says its salts were not checked, not that nothing is wrong', () => {
    const make = (n: number) => {
      const doc = new Doc(), charge = new Map<number, number>();
      doc.bulk(() => {
        for (let i = 0; i < n; i++) {
          const a = doc.addAtom(i * 100, 0, 11);
          doc.updateAtom(a.id, { charge: 1 });
          if (i) charge.set(doc.addCaption({ x: i * 100 + 20, y: 0, text: 'Cl-' } as never).id, -1);
        }
      });
      return { doc, found: unbalancedIons(doc, (id) => { const c = doc.captions.get(id)!; return { x1: c.x, y1: c.y - 8, x2: c.x + 10, y2: c.y }; }, (id) => charge.get(id) ?? null) };
    };
    // (one Na+ has no Cl-)
    expect(make(10).found.size).toBe(0);
    const { doc, found } = make(2100);
    expect([...found]).toEqual([[doc.captions.keys().next().value, NaN]]);
    const [first, second] = doc.captions.keys();
    expect(saltWarning(found, first)).toContain('too many ions');
    expect(saltWarning(found, second)).toBeNull();
    expect(saltWarning(new Map([[first, 1]]), first)).toContain('add up to');
  });
});

describe('a label typed over a mass number an older version left on a hydrogen', () => {
  it('keeps it only for the same element', () => {
    const typed = (text: string, was = 'H3Sn', isotope = 119) => {
      document.body.innerHTML = '';
      const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
      host.append(scene, overlay);
      document.body.append(host);
      const doc = new Doc();
      let id = 0;
      doc.edit('d', () => { const c = doc.addAtom(0, 0, 6), s = doc.addAtom(20, 0, 1, { label: was, isotope }); id = s.id; doc.addBond(c.id, s.id); });
      const ed = new Editor(doc, new Renderer(scene, overlay), host);
      ed.paused = true;
      doc.edit('Label', () => ed.applyLabel(id, text));
      return doc.atoms.get(id)!.isotope;
    };
    // (no source needed: 119 is the tin's number as drawn)
    expect(typed('SnH3')).toBe(119);
    expect(typed('NH2')).toBe(0);
    expect(typed('OH')).toBe(0);
    expect(typed('Bu3Sn')).toBe(119);
    expect(typed('SnH3', 'H3SnCH2')).toBe(119);
    expect(typed('CH3', 'H3SnCH2')).toBe(0);
    expect(typed('Me2N', 'H2N', 15)).toBe(15);
  });
});

describe('a boiling point given at pressures below and above 1 atm', () => {
  it('is worked out from the one nearest 1 atm in Physical Constants, as in the Analysis panel', () => {
    // (no source needed: made-up readings; what is checked is which of them is used)
    const near = '100 °C at 380 mm Hg', far = '190 °C at 7600 mm Hg';
    for (const text of [`${near}; ${far}`, `${far}; ${near}`]) {
      expect(tempCell(text, 'bp')!.value, text).toBe(tempCell(near, 'bp')!.value);
      expect(tempCell(text, 'bp')!.value, text).toBe(Math.round(readBoilingPoint([text])!.c));
    }
    expect(tempCell('60 °C at 10 mm Hg; 80 °C at 30 mm Hg', 'bp')!.value).toBe(tempCell('80 °C at 30 mm Hg', 'bp')!.value);
  });
});
