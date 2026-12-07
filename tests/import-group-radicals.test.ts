// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import * as labels from '../src/chem/labels';
import { readMolfile, readMrv } from '../src/io/chem-formats';

afterEach(() => vi.restoreAllMocks());

// Propan-2-yl is propane (PubChem CID 6334) with an unpaired electron in place of a central hydrogen.
// See Organic Chemistry, 2nd ed. (ISBN 9780199270293), chapter 37, for carbon radicals.
function molfileAtoms(label: string) {
  return readMolfile([
    '', '  test', '', '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB',
    'M  V30 COUNTS 3 2 1 0 0',
    'M  V30 BEGIN ATOM',
    'M  V30 1 C 0 0 0 0',
    'M  V30 2 C 1 0 0 0 RAD=2',
    'M  V30 3 C 2 1 0 0',
    'M  V30 END ATOM',
    'M  V30 BEGIN BOND',
    'M  V30 1 1 1 2',
    'M  V30 2 1 2 3',
    'M  V30 END BOND',
    'M  V30 BEGIN SGROUP',
    `M  V30 1 SUP 0 ATOMS=(2 2 3) LABEL="${label}"`,
    'M  V30 END SGROUP',
    'M  V30 END CTAB',
    'M  END',
  ].join('\n'))?.atoms;
}

// The same propan-2-yl radical, with the middle carbon as the group's attachment atom.
function mrvAtoms(label: string) {
  return readMrv(`<cml><MDocument><MChemicalStruct><molecule>
    <atomArray>
      <atom id="a1" elementType="C" x2="0" y2="0"/>
      <atom id="a2" elementType="R" sgroupRef="sg1" x2="1" y2="0"/>
    </atomArray>
    <bondArray><bond atomRefs2="a1 a2" order="1"/></bondArray>
    <molecule id="sg1" role="SuperatomSgroup" title="${label}">
      <atomArray>
        <atom id="b1" elementType="C" radical="monovalent" sgroupAttachmentPoint="1" x2="0" y2="0"/>
        <atom id="b2" elementType="C" x2="1" y2="1"/>
      </atomArray>
      <bondArray><bond atomRefs2="b1 b2" order="1"/></bondArray>
    </molecule>
  </molecule></MChemicalStruct></MDocument></cml>`)?.mols[0]?.atoms;
}

describe.each([
  { format: 'V3000 molfile', readAtoms: molfileAtoms },
  { format: 'Marvin', readAtoms: mrvAtoms },
])('$format group radical inference', ({ readAtoms }) => {
  it.each([
    // Phenyl from benzene (PubChem CID 241) has six carbons.
    { label: 'Ph', reason: 'atom count differs', contracts: false },
    // Methoxy from dimethyl ether (PubChem CID 8254) has oxygen in place of a carbon.
    { label: 'OMe', reason: 'elements differ', contracts: false },
    { label: 'CHCH3', reason: 'group matches', contracts: true },
  ])('$label when the $reason', ({ label, contracts }) => {
    const kekulize = vi.spyOn(labels, 'kekulize');
    const atoms = readAtoms(label);
    expect(atoms?.map((a) => a.sym)).toEqual(contracts ? ['C', label] : ['C', 'C', 'C']);
    if (!contracts) expect(atoms?.[1]?.rad).toBe(2);
    expect(kekulize).toHaveBeenCalledTimes(contracts ? 1 : 0);
  });
});
