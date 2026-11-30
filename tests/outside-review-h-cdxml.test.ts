// @vitest-environment jsdom
//
// Outside review, batch H: CDXML and CDX reading and writing. The files are typed here in the layout
// the public CDX/CDXML format reference describes (CDX SDK, chemapps.stolaf.edu/iupac/cdx/sdk/), never
// files made by ChemDraw.

import { describe, it, expect } from 'vitest';
import { readCdxml, MAP_TAG } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { toMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';

const labels = (d: Doc) => [...d.atoms.values()].map((a) => a.label);

describe('a bare node\'s NumHydrogens (#216)', () => {
  // CDX SDK, Atom_NumHydrogens: "The number of (explicit) hydrogens" on the atom. A carbon stating one
  // hydrogen on one bond is a CH (ethylidene, CH3-CH:, IUPAC Gold Book "carbenes"), not the rule's CH3.
  const file = (nh: string) => '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><fragment id="2">'
    + `<n id="3" p="50 50"/><n id="4" p="62 57"${nh}/><b id="5" B="3" E="4"/></fragment></page></CDXML>`;
  it('a bare carbon stating one hydrogen on one bond keeps that count', () => {
    const d = readCdxml(file(' NumHydrogens="1"')).doc;
    expect(labels(d)).toContain('CH');
    // the chemistry engine is told the count: the CH's V2000 valence column is 2 (one bond, one H)
    const mol = toMolfile(d, [...d.atoms.keys()]).molblock;
    expect(mol.split('\n').filter((l) => / C {3}/.test(l)).map((l) => l.slice(48, 51).trim()).sort()).toEqual(['0', '2']);
  });
  it('a bare carbon whose stated count is the rule\'s stays unlabeled', () => {
    expect(labels(readCdxml(file(' NumHydrogens="3"')).doc)).toEqual([null, null]);
    expect(labels(readCdxml(file('')).doc)).toEqual([null, null]);
  });
});

// CDX SDK, Step: ReactionStepAtomMap is pairs of atoms, a reactant atom and its product atom;
// ReactionStepAtomMapManual and ReactionStepAtomMapAuto are the pairs set by hand and worked out.
// One bare carbon per structure: placeholders, no reaction chemistry.
const steps = (stepsXml: string, tagOn = '') => '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">'
  + [10, 11, 12, 13].map((id, i) => `<fragment id="${id + 10}"><n id="${id}" p="${50 + 40 * i} 50">${String(id) === tagOn ? `<objecttag TagType="String" Name="${MAP_TAG}" Value="7"/>` : ''}</n></fragment>`).join('')
  + `<scheme id="30">${stepsXml}</scheme></page></CDXML>`;
const mapOf = (d: Doc) => [...d.atoms.values()].sort((a, b) => a.x - b.x).map((a) => a.mapNo);

describe('a reaction\'s atom maps from CDXML (#212)', () => {
  it('follow a chain of steps whatever order the steps come in', () => {
    // 10 -> 11, 12 -> 13, then 11 -> 12: all four are one atom along the chain
    const d = readCdxml(steps('<step id="31" ReactionStepAtomMap="10 11"/><step id="32" ReactionStepAtomMap="12 13"/><step id="33" ReactionStepAtomMap="11 12"/>')).doc;
    const nos = mapOf(d);
    expect(nos[0]).toBeTruthy();
    expect(new Set(nos).size).toBe(1);
  });
  it('read ChemDraw\'s pairs when some atoms have numbers of ours', () => {
    // atom 10 has our number 7, mapped to 11; 12 -> 13 is ChemDraw's alone
    const d = readCdxml(steps('<step id="31" ReactionStepAtomMap="10 11"/><step id="32" ReactionStepAtomMap="12 13"/>', '10')).doc;
    const nos = mapOf(d);
    expect(nos.slice(0, 2)).toEqual([7, 7]);
    expect(nos[2]).toBeTruthy();
    expect(nos[2]).not.toBe(7);
    expect(nos[3]).toBe(nos[2]);
  });
  it('read the manual and automatic maps each in pairs', () => {
    // a manual map left with one atom doesn't shift the automatic pairs
    const d = readCdxml(steps('<step id="31" ReactionStepAtomMapManual="10" ReactionStepAtomMapAuto="12 13"/>')).doc;
    const nos = mapOf(d);
    expect(nos[0]).toBeUndefined();
    expect(nos[1]).toBeUndefined();
    expect(nos[2]).toBeTruthy();
    expect(nos[3]).toBe(nos[2]);
  });
  it('drop a pair as a whole when one of its atoms is deleted', () => {
    const d = readCdxml(steps('<step id="31" ReactionStepAtomMapManual="10 11 12 13"/>')).doc;
    const gone = [...d.atoms.values()].find((a) => a.x === 50 + 40 * 2)!;
    d.edit('Delete', () => d.removeAtom(gone.id));
    const st = new DOMParser().parseFromString(writeCdxml(d).replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml').getElementsByTagName('step')[0];
    expect(st.getAttribute('ReactionStepAtomMapManual')).toBe('10 11');
  });
  it('a curved reaction arrow keeps its step through a save', () => {
    const d = new Doc();
    d.bulk(() => {
      const a = d.addAtom(0, 0), b = d.addAtom(100, 0);
      d.addArrow({
        tail: { x: 30, y: 0 }, head: { x: 80, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 1, headLength: 6, headWidth: 1.5,
        bez: [{ x: 40, y: -20 }, { x: 70, y: -20 }],
        step: { reactants: [`a${a.id}`], products: [`a${b.id}`], above: [], below: [] },
      });
    });
    const back = readCdxml(writeCdxml(d, { name: 't.cdxml' })).doc;
    const r = [...back.arrows.values()][0];
    expect(r.step?.reactants).toHaveLength(1);
    expect(r.step?.products).toHaveLength(1);
  });
});
