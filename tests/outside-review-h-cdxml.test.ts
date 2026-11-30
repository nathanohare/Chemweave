// @vitest-environment jsdom
//
// Outside review, batch H: CDXML and CDX reading and writing. The files are typed here in the layout
// the public CDX/CDXML format reference describes (CDX SDK, chemapps.stolaf.edu/iupac/cdx/sdk/), never
// files made by ChemDraw.

import { describe, it, expect } from 'vitest';
import { readCdxml } from '../src/io/cdxml';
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
