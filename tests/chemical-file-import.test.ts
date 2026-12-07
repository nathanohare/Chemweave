// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { Unzlib, zlibSync } from 'fflate';
import { NICKNAMES, addFileNicknames, addNicknames, removeNickname } from '../src/chem/labels';
import { toMolfile, v2000Molfile, v3000Molfile } from '../src/chem/molfile';
import { GROUP_TAG, readCdxml } from '../src/io/cdxml';
import { readMolfile, readScene } from '../src/io/chem-formats';
import * as inflation from '../src/io/inflate-capped';

const name = 'ExampleGroup';
const chain = (count: number) => ({
  atoms: Array.from({ length: count }, (_, i) => ({ sym: 'C', x: i, y: i % 2, charge: 0, iso: 0 })),
  bonds: Array.from({ length: count - 1 }, (_, i) => ({ a: i, b: i + 1, order: 1, stereo: 0 })),
});
const cdxml = (body: string) => `<CDXML><page id="1">${body}</page></CDXML>`;

describe('superatom imports with a same-named abbreviation', () => {
  // The outside carbon is a methyl group. The substituted structures are butane and isobutane,
  // butane and 1-butene, and pentane and 2-methylbutane, respectively (PubChem compound records
  // Butane, Isobutane, 1-Butene, Pentane and 2-Methylbutane).
  it.each([
    [4, 'C(C)C', 'attachment atom'],
    [4, 'CC=C', 'bond order'],
    [5, 'CC(C)C', 'connectivity'],
  ] as const)('keeps %i atoms drawn with nickname %s when the %s differs', (count, smiles) => {
    const { atoms, bonds } = chain(count);
    addNicknames({ [name]: smiles });
    try {
      for (const write of [v2000Molfile, v3000Molfile]) {
        for (const header of ['  Chemweave', '  Example']) {
          const text = write(['', header, ''], atoms, bonds, { sgroups: [{ label: name, atoms: atoms.slice(1).map((_, i) => i + 1) }] });
          const mol = readMolfile(text)!;
          expect(mol.atoms).toHaveLength(count);
          expect(mol.bonds).toHaveLength(count - 1);
          expect(mol.atoms.some((a) => a.label)).toBe(false);
        }
      }
    } finally { removeNickname(name); }
  });

  it('contracts a matching group whose attachment atom is listed out of order', () => {
    const { atoms, bonds } = chain(4);
    addNicknames({ [name]: 'C(CC)' });
    try {
      for (const write of [v2000Molfile, v3000Molfile]) {
        const text = write(['', '  Example', ''], atoms, bonds, { sgroups: [{ label: name, atoms: [3, 1, 2] }] });
        expect(readMolfile(text)!.atoms.map((a) => a.sym)).toEqual(['C', name]);
      }
    } finally { removeNickname(name); }
  });

  it('keeps the same straight-chain group drawn in Ketcher and Marvin files', () => {
    const { atoms, bonds } = chain(4);
    const ket = JSON.stringify({
      root: { nodes: [{ $ref: 'mol0' }] },
      mol0: { type: 'molecule',
        atoms: atoms.map((a) => ({ label: a.sym, location: [a.x, a.y, 0] })),
        bonds: bonds.map((b) => ({ type: 1, atoms: [b.a, b.b] })),
        sgroups: [{ type: 'SUP', name, atoms: [1, 2, 3] }],
      },
    });
    const mrv = `<cml><MDocument><MChemicalStruct><molecule>
      <atomArray atomID="a r" elementType="C R" sgroupRef="0 sg1" x2="0 1" y2="0 1"/>
      <bondArray><bond atomRefs2="a r" order="1"/></bondArray>
      <molecule id="sg1" role="SuperatomSgroup" title="${name}">
        <atomArray atomID="c d b" elementType="C C C" sgroupAttachmentPoint="0 0 1" x2="2 3 1" y2="0 1 1"/>
        <bondArray><bond atomRefs2="b c" order="1"/><bond atomRefs2="c d" order="1"/></bondArray>
      </molecule></molecule></MChemicalStruct></MDocument></cml>`;
    addNicknames({ [name]: 'C(C)C' });
    try {
      for (const [format, text] of [['ket', ket], ['mrv', mrv]] as const) {
        const mol = readScene(format, text)!.mols[0];
        expect(mol.atoms).toHaveLength(4);
        expect(mol.atoms.some((a) => a.label)).toBe(false);
        const head = mol.bonds.find((b) => b.a === 0)!.b;
        expect(mol.bonds.filter((b) => b.a === head || b.b === head)).toHaveLength(2);
      }
    } finally { removeNickname(name); }
  });
});

describe('abbreviation conflict notes', () => {
  const open = (smiles: string) => {
    const tag = JSON.stringify({ label: name, smiles }).replace(/"/g, '&quot;');
    return readCdxml(cdxml(
      `<fragment id="10"><n id="11" p="10 10"/><n id="12" p="24 10" NodeType="Fragment">`
      + `<objecttag TagType="String" Name="${GROUP_TAG}" Value="${tag}"/>`
      + `<t><s font="3" size="10" face="96">${name}</s></t></n><b id="13" B="11" E="12"/></fragment>`,
    ));
  };

  // Ethoxy, O–CH2–CH3, and 2-hydroxyethyl, CH2–CH2–OH, are the two rooted readings of
  // ethanol in this test (PubChem, Ethanol, CID 702).
  it('treats equivalent SMILES as the same group and still detects a different attachment', () => {
    addNicknames({ [name]: 'OCC' });
    try {
      const equivalent = open('OC(C)');
      expect(NICKNAMES[name]).toBe('OCC');
      expect([...equivalent.doc.atoms.values()].some((a) => a.group === 'OC(C)')).toBe(true);
      expect(equivalent.stats.notes ?? []).toEqual([]);
      expect(open('CCO').stats.notes?.some((n) => n.includes('different group') && n.includes(name))).toBe(true);
    } finally { removeNickname(name); }
  });

  it('keeps abbreviation conflicts separate when imported SMILES contain a NUL', () => {
    // The groups are rooted alkane chains from methane, ethane and propane (PubChem CIDs 297, 6324 and 6334).
    addNicknames({ [name]: 'C\u0000C' });
    try {
      expect(open('CC').stats.notes ?? []).toEqual([]);
      addNicknames({ [name]: 'C' });
      const imported = open('C\u0000CC');
      expect(imported.stats.notes ?? []).toContainEqual(expect.stringContaining('different group'));
    } finally { removeNickname(name); }
  });

  it('compares both orders of a pair when the Kekulé search is limited', () => {
    // Synthetic disconnected input built from PubChem's Methane (CID 297), Benzene-13C6 and 2-Fluoropyridine.
    // The two SMILES are the same molecules written in a different order, with the pyridine's
    // double bonds drawn the other way round: the same group either way.
    const benzenes = Array<string>(6).fill('[13CH]1=[13CH][13CH]=[13CH][13CH]=[13CH]1');
    const pyridineFirst = ['C', 'N1=CC=CC=C1F', ...benzenes].join('.');
    const pyridineLast = ['C', ...benzenes, 'N1=C(F)C=CC=C1'].join('.');
    // With the pyridine first, the six benzene rings fill the first 64 forms before the
    // pyridine can flip; with it last, the second form flips it. Both orders are tried, so
    // neither file gets a "different group" note.
    addNicknames({ [name]: pyridineFirst });
    try {
      expect(open(pyridineLast).stats.notes ?? []).toEqual([]);
      // (the comparison of a pair is cached whichever way round it came, so the other order is
      // asked with the ring closures numbered 2: a new pair, worked out again)
      const renumbered = ['C', ...Array<string>(6).fill('[13CH]2=[13CH][13CH]=[13CH][13CH]=[13CH]2'), 'N2=C(F)C=CC=C2'];
      addNicknames({ [name]: renumbered.join('.') });
      expect(open(pyridineFirst).stats.notes ?? []).toEqual([]);
    } finally { removeNickname(name); }
  });

  it('matches a group whose flipped ring comes first in both SMILES', () => {
    // Synthetic disconnected input built from PubChem's Methane (CID 297), Benzene-13C6 and 2-Fluoropyridine.
    // The pyridine comes before the six benzene rings in both, with its double bonds drawn the
    // other way round in the file: the same group, however many rings come after it.
    const benzenes = Array<string>(6).fill('[13CH]1=[13CH][13CH]=[13CH][13CH]=[13CH]1');
    addNicknames({ [name]: ['C', 'N1=CC=CC=C1F', ...benzenes].join('.') });
    try {
      expect(open(['C', 'N1=C(F)C=CC=C1', ...benzenes].join('.')).stats.notes ?? []).toEqual([]);
    } finally { removeNickname(name); }
  });

  it('still notes a group with the same rings bonded differently', () => {
    // Synthetic input from PubChem's Methane (CID 297), Benzene-13C6, 2-Fluoropyridine (CID 9746)
    // and 3-Fluoropyridine (CID 67794): the fluorine on C2 or on C3 are different groups.
    const benzenes = Array<string>(6).fill('[13CH]1=[13CH][13CH]=[13CH][13CH]=[13CH]1');
    addNicknames({ [name]: ['C', 'N1=CC=CC=C1F', ...benzenes].join('.') });
    try {
      expect(open(['C', 'N1=CC(F)=CC=C1', ...benzenes].join('.')).stats.notes ?? [])
        .toContainEqual(expect.stringContaining('different group'));
    } finally { removeNickname(name); }
  });
});

describe('the compressed picture budget', () => {
  it('does not feed the inflater when the budget is already empty', () => {
    const push = vi.spyOn(Unzlib.prototype, 'push');
    const budget = inflation.unpackBudget(0);
    try {
      expect(inflation.inflateCapped(zlibSync(new Uint8Array(256)), { budget })).toBeNull();
      expect(push).not.toHaveBeenCalled();
      expect(budget).toEqual({ left: 0, over: 1 });
    } finally { push.mockRestore(); }
  });

  it('skips the compressed Windows fallback and later inflates while keeping a bitmap copy', () => {
    const packed = Buffer.from(zlibSync(new Uint8Array(256), { level: 0 })).toString('hex');
    const bmp = new Uint8Array(58);
    const view = new DataView(bmp.buffer);
    bmp.set([0x42, 0x4d]);
    view.setUint32(2, bmp.length, true);
    view.setUint32(10, 54, true);
    view.setUint32(14, 40, true);
    view.setUint32(18, 1, true); view.setUint32(22, 1, true);
    view.setUint16(26, 1, true); view.setUint16(28, 24, true);
    const budget = vi.spyOn(inflation, 'unpackBudget').mockReturnValue({ left: 64, over: 0 });
    const push = vi.spyOn(Unzlib.prototype, 'push');
    const attributes = vi.spyOn(Element.prototype, 'getAttribute');
    try {
      const xml = cdxml(
        `<embeddedobject id="2" BoundingBox="0 0 20 20" CompressedEnhancedMetafile="${packed}" CompressedWindowsMetafile="${packed}" BMP="${Buffer.from(bmp).toString('hex')}"/>`
        + `<embeddedobject id="3" BoundingBox="40 0 60 20" CompressedWindowsMetafile="${packed}"/>`,
      );
      const { doc, stats } = readCdxml(xml);
      expect(push).toHaveBeenCalledTimes(1);
      expect(attributes.mock.calls.filter(([attr]) => attr === 'CompressedWindowsMetafile')).toHaveLength(1);
      expect(stats.notes?.some((n) => n.startsWith('2 pictures'))).toBe(true);
      expect([...doc.shapes.values()].some((s) => s.src?.startsWith('data:image/bmp'))).toBe(true);
    } finally {
      attributes.mockRestore();
      push.mockRestore();
      budget.mockRestore();
    }
  });
});

describe('superatom imports: aromatic rings, marks and nested Marvin groups', () => {
  // A methyl group bonded to the attachment atom of the named group, then the group's atoms in
  // `ring`, with bonds given as [from, to, order] over the group's own numbering (0 = attachment).
  const methylPlus = (syms: string[], ring: [number, number, number][]) => ({
    atoms: [{ sym: 'C', x: -1, y: 0, charge: 0, iso: 0 }, ...syms.map((sym, i) => ({ sym, x: i, y: i % 2, charge: 0, iso: 0 }))],
    bonds: [{ a: 0, b: 1, order: 1, stereo: 0 }, ...ring.map(([a, b, order]) => ({ a: a + 1, b: b + 1, order, stereo: 0 }))],
  });
  const contracts = (mol: ReturnType<typeof methylPlus>, count: number) => {
    for (const write of [v2000Molfile, v3000Molfile]) {
      const text = write(['', '  Example', ''], mol.atoms, mol.bonds, { sgroups: [{ label: name, atoms: Array.from({ length: count }, (_, i) => i + 1) }] });
      const got = readMolfile(text)!;
      if (!(got.atoms.length === 2 && got.atoms[1].sym === name)) return false;
    }
    return true;
  };

  it('contracts a 2-methylphenyl group drawn in either Kekulé structure', () => {
    // 2-methylphenyl (o-tolyl): a benzene ring with the methyl on the carbon next to the
    // attachment carbon (IUPAC Nomenclature of Organic Chemistry, 2013 Recommendations, P-29.6);
    // a benzene ring has two Kekulé structures (Clayden, Organic Chemistry, 2nd ed., ch. 7)
    addNicknames({ [name]: 'c1ccccc1C' });
    try {
      const syms = ['C', 'C', 'C', 'C', 'C', 'C', 'C'];
      const ring = (d: number[]) => [[0, 1, d[0]], [1, 2, d[1]], [2, 3, d[0]], [3, 4, d[1]], [4, 5, d[0]], [5, 0, d[1]], [5, 6, 1]] as [number, number, number][];
      expect(contracts(methylPlus(syms, ring([2, 1])), 7)).toBe(true);
      expect(contracts(methylPlus(syms, ring([1, 2])), 7)).toBe(true);
    } finally { removeNickname(name); }
  });

  it('contracts a 1H-pyrrol-3-yl group drawn with alternating bonds', () => {
    // 1H-pyrrol-3-yl: pyrrole has one Kekulé structure, C2=C3 and C4=C5 with N1 bearing the
    // hydrogen (Joule and Mills, Heterocyclic Chemistry, 5th ed., ch. 16)
    addNicknames({ [name]: 'c1cc[nH]c1' });
    try {
      // group atoms: 0 = C3 (attachment), 1 = C4, 2 = C5, 3 = N1, 4 = C2
      const mol = methylPlus(['C', 'C', 'C', 'N', 'C'], [[0, 1, 1], [1, 2, 2], [2, 3, 1], [3, 4, 1], [4, 0, 2]]);
      expect(contracts(mol, 5)).toBe(true);
    } finally { removeNickname(name); }
  });

  it('keeps an unlabeled ethyl group drawn out when the abbreviation of that name is carbon-13 labeled', () => {
    // 2-(13C)ethyl: the same ethyl group with a mass-13 carbon (IUPAC isotopic nomenclature,
    // Red Book 2005, IR-3.3); a different substance from unlabeled ethyl
    addNicknames({ [name]: 'C[13CH3]' });
    try {
      expect(contracts(methylPlus(['C', 'C'], [[0, 1, 1]]), 2)).toBe(false);
    } finally { removeNickname(name); }
  });

  it('reads a Marvin group nested in a contracted group without a stray R atom', () => {
    // propyl drawn as CH2–CH2–Me with "Me" (methyl) contracted inside the outer contracted group
    // (propyl, –CH2CH2CH3: IUPAC Nomenclature of Organic Chemistry, 2013 Recommendations)
    const mrv = `<cml><MDocument><MChemicalStruct><molecule>
      <atomArray atomID="a r" elementType="C R" sgroupRef="0 sg1" x2="0 1" y2="0 1"/>
      <bondArray><bond atomRefs2="a r" order="1"/></bondArray>
      <molecule id="sg1" role="SuperatomSgroup" title="${name}">
        <atomArray atomID="b c m" elementType="C C R" sgroupRef="0 0 sg2" sgroupAttachmentPoint="1 0 0" x2="1 2 3" y2="1 0 1"/>
        <bondArray><bond atomRefs2="b c" order="1"/><bond atomRefs2="c m" order="1"/></bondArray>
        <molecule id="sg2" role="SuperatomSgroup" title="Me">
          <atomArray atomID="d" elementType="C" sgroupAttachmentPoint="1" x2="3" y2="1"/>
        </molecule>
      </molecule></molecule></MChemicalStruct></MDocument></cml>`;
    addNicknames({ [name]: 'CC(C)' });
    try {
      const mol = readScene('mrv', mrv)!.mols[0];
      expect(mol.atoms.some((a) => a.sym === 'R')).toBe(false);
      expect(mol.atoms.length).toBe(mol.bonds.length + 1);
    } finally { removeNickname(name); }
  });

  it('writes a lone contracted label from its own group, not the same-named abbreviation', () => {
    // the file's group is ethylamino-like NCC; the person's abbreviation of the same name is OCC
    // (ethanol, PubChem CID 702, and ethylamine, PubChem CID 6341, as rooted groups)
    addNicknames({ [name]: 'OCC' });
    try {
      const tag = JSON.stringify({ label: name, smiles: 'NCC' }).replace(/"/g, '&quot;');
      const { doc } = readCdxml(cdxml(`<fragment id="10"><n id="12" p="24 10" NodeType="Fragment"><objecttag TagType="String" Name="${GROUP_TAG}" Value="${tag}"/><t><s font="3" size="10" face="96">${name}</s></t></n></fragment>`));
      const atom = [...doc.atoms.values()].find((a) => a.label === name)!;
      expect(atom.group).toBe('NCC');
      const block = toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock;
      const syms = block.split('\n').slice(4).map((l) => l.slice(31, 34).trim()).filter((s) => /^[A-Z][a-z]?$/.test(s));
      expect(syms).toContain('N');
      expect(syms).not.toContain('O');
    } finally { removeNickname(name); }
  });
});

describe('superatom imports: size limits, linkers, nesting and per-atom marks', () => {
  const methylPlus = (syms: string[], ring: [number, number, number][], marks: Record<number, { iso?: number; charge?: number; rad?: number }> = {}) => ({
    atoms: [{ sym: 'C', x: -1, y: 0, charge: 0, iso: 0 }, ...syms.map((sym, i) => ({ sym, x: i, y: i % 2, charge: 0, iso: 0, ...marks[i] }))],
    bonds: [{ a: 0, b: 1, order: 1, stereo: 0 }, ...ring.map(([a, b, order]) => ({ a: a + 1, b: b + 1, order, stereo: 0 }))],
  });
  const contracts = (mol: ReturnType<typeof methylPlus>, count: number, header = '  Example') => {
    for (const write of [v2000Molfile, v3000Molfile]) {
      const text = write(['', header, ''], mol.atoms, mol.bonds, { sgroups: [{ label: name, atoms: Array.from({ length: count }, (_, i) => i + 1) }] });
      const got = readMolfile(text)!;
      if (!(got.atoms.length === 2 && got.atoms[1].sym === name)) return false;
    }
    return true;
  };

  it('reads Marvin groups that share one nested group six levels deep quickly and with a bounded atom count', () => {
    // six atoms at each level name the same group, six levels deep: 6^6 copies if each were expanded
    const level = (d: number): string => d === 6
      ? `<molecule id="sg6" role="SuperatomSgroup" title="ExampleLevel6"><atomArray atomID="c6" elementType="C" sgroupAttachmentPoint="1" x2="0" y2="0"/></molecule>`
      : `<molecule id="sg${d}" role="SuperatomSgroup" title="ExampleLevel${d}">
          <atomArray atomID="c${d} ${[1, 2, 3, 4, 5, 6].map((k) => `r${d}_${k}`).join(' ')}" elementType="C R R R R R R" sgroupRef="0 ${Array(6).fill(`sg${d + 1}`).join(' ')}" sgroupAttachmentPoint="1 0 0 0 0 0 0" x2="0 1 2 3 4 5 6" y2="0 1 1 1 1 1 1"/>
          <bondArray>${[1, 2, 3, 4, 5, 6].map((k) => `<bond atomRefs2="c${d} r${d}_${k}" order="1"/>`).join('')}</bondArray>
          ${level(d + 1)}</molecule>`;
    const mrv = `<cml><MDocument><MChemicalStruct><molecule>
      <atomArray atomID="a ${[1, 2, 3, 4, 5, 6].map((k) => `r0_${k}`).join(' ')}" elementType="C R R R R R R" sgroupRef="0 sg1 sg1 sg1 sg1 sg1 sg1" x2="0 1 2 3 4 5 6" y2="0 1 1 1 1 1 1"/>
      <bondArray>${[1, 2, 3, 4, 5, 6].map((k) => `<bond atomRefs2="a r0_${k}" order="1"/>`).join('')}</bondArray>
      ${level(1)}</molecule></MChemicalStruct></MDocument></cml>`;
    const t0 = performance.now();
    const mol = readScene('mrv', mrv)!.mols[0];
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(mol.atoms.length).toBeLessThan(45000);
    // every group is either drawn out or kept as its label: still one tree
    expect(mol.atoms.length).toBe(mol.bonds.length + 1);
  });

  it('reads a molfile whose one-atom group has a very long chain label quickly and keeps the atom drawn', () => {
    // (CH2)1900CH3 stands for 1901 carbons; the group in the file has one carbon atom, so it is not that label
    const atoms = [{ sym: 'C', x: 0, y: 0, charge: 0, iso: 0 }, { sym: 'C', x: 1, y: 0, charge: 0, iso: 0 }];
    const text = v2000Molfile(['', '  Example', ''], atoms, [{ a: 0, b: 1, order: 1, stereo: 0 }], { sgroups: [{ label: '(CH2)1900CH3', atoms: [1] }] });
    const t0 = performance.now();
    const mol = readMolfile(text)!;
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(mol.atoms).toHaveLength(2);
    expect(mol.atoms.some((a) => a.label)).toBe(false);
  });

  it('reads a molfile with a 50,000-atom group quickly', () => {
    const { atoms, bonds } = chain(50001);
    const text = v3000Molfile(['', '  Example', ''], atoms, bonds, { sgroups: [{ label: 'Pr', atoms: atoms.slice(1).map((_, i) => i + 1) }] });
    const t0 = performance.now();
    const mol = readMolfile(text)!;
    const took = performance.now() - t0;
    expect(mol.atoms).toHaveLength(50001);
    expect(took).toBeLessThan(4000);
  });

  it('compares a 2000-atom abbreviation a file brings with one of the same name quickly', () => {
    // a 2000-carbon chain and the same chain ending in oxygen: different groups
    addNicknames({ [name]: 'C'.repeat(2000) });
    try {
      const t0 = performance.now();
      expect(addFileNicknames({ [name]: `${'C'.repeat(1999)}O` }).kept).toEqual([name]);
      expect(addFileNicknames({ [name]: 'C'.repeat(2000) }).kept).toEqual([]);
      expect(performance.now() - t0).toBeLessThan(2000);
    } finally { removeNickname(name); }
  });

  it('keeps a Marvin linker group with two attachment points as its label', () => {
    // a two-carbon linker joined at both ends: which outside bond goes to which carbon is not read
    const mrv = `<cml><MDocument><MChemicalStruct><molecule>
      <atomArray atomID="a r b" elementType="C R C" sgroupRef="0 sg1 0" x2="0 1 2" y2="0 0 0"/>
      <bondArray><bond atomRefs2="a r" order="1"/><bond atomRefs2="r b" order="1"/></bondArray>
      <molecule id="sg1" role="SuperatomSgroup" title="${name}">
        <atomArray atomID="c d" elementType="C C" sgroupAttachmentPoint="1 2" x2="1 1.5" y2="0 0"/>
        <bondArray><bond atomRefs2="c d" order="1"/></bondArray>
      </molecule></molecule></MChemicalStruct></MDocument></cml>`;
    for (const nickname of [undefined, 'CC']) {
      if (nickname) addNicknames({ [name]: nickname });
      try {
        const mol = readScene('mrv', mrv)!.mols[0];
        expect(mol.atoms.map((a) => a.sym)).toEqual(['C', name, 'C']);
        expect(mol.bonds.map((b) => [b.a, b.b])).toEqual([[0, 1], [1, 2]]);
      } finally { if (nickname) removeNickname(name); }
    }
  });

  it('expands a Marvin group whose attachment atom is itself a nested group', () => {
    // outer group: the nested group's carbon (its attachment atom) bonded to one more carbon;
    // neither title is an abbreviation, so both are drawn out: propane, C–C–C
    const mrv = `<cml><MDocument><MChemicalStruct><molecule>
      <atomArray atomID="a r" elementType="C R" sgroupRef="0 sg1" x2="0 1" y2="0 0"/>
      <bondArray><bond atomRefs2="a r" order="1"/></bondArray>
      <molecule id="sg1" role="SuperatomSgroup" title="${name}">
        <atomArray atomID="m c" elementType="R C" sgroupRef="sg2 0" sgroupAttachmentPoint="1 0" x2="1 2" y2="0 0"/>
        <bondArray><bond atomRefs2="m c" order="1"/></bondArray>
        <molecule id="sg2" role="SuperatomSgroup" title="ExampleInner">
          <atomArray atomID="d" elementType="C" sgroupAttachmentPoint="1" x2="1" y2="0"/>
        </molecule>
      </molecule></molecule></MChemicalStruct></MDocument></cml>`;
    const mol = readScene('mrv', mrv)!.mols[0];
    expect(mol.atoms.map((a) => a.sym)).toEqual(['C', 'C', 'C']);
    expect(mol.atoms.some((a) => a.label)).toBe(false);
    expect(mol.bonds).toHaveLength(2);
    // the outside carbon is bonded to the middle carbon, which has both bonds
    const mid = mol.bonds.find((b) => b.a === 0 || b.b === 0)!;
    const m = mid.a === 0 ? mid.b : mid.a;
    expect(mol.bonds.filter((b) => b.a === m || b.b === m)).toHaveLength(2);
  });

  it('keeps an ethyl group with carbon-13 on the attachment carbon drawn when the abbreviation has it on the other carbon', () => {
    // 2-(13C)ethyl (13C on CH3) and 1-(13C)ethyl (13C on CH2) are different isotopomers
    // (IUPAC isotopic nomenclature, Red Book 2005, IR-3.3)
    addNicknames({ [name]: 'C[13CH3]' });
    try {
      for (const header of ['  Example', '  Chemweave']) {
        expect(contracts(methylPlus(['C', 'C'], [[0, 1, 1]], { 0: { iso: 13 } }), 2, header)).toBe(false);
        expect(contracts(methylPlus(['C', 'C'], [[0, 1, 1]], { 1: { iso: 13 } }), 2, header)).toBe(true);
      }
    } finally { removeNickname(name); }
  });

  it('keeps a group with a radical the label does not show drawn, in this program\'s own files too', () => {
    // ethyl, CH2–CH3 (PubChem, Ethane, CID 6324, less one hydrogen); a radical on its CH3
    // carbon makes it ethane-1,2-diyl's radical, not ethyl
    addNicknames({ [name]: 'CC' });
    try {
      expect(contracts(methylPlus(['C', 'C'], [[0, 1, 1]], { 1: { rad: 2 } }), 2, '  Chemweave')).toBe(false);
      expect(contracts(methylPlus(['C', 'C'], [[0, 1, 1]]), 2, '  Chemweave')).toBe(true);
    } finally { removeNickname(name); }
  });

  it('matches the charges of a charged abbreviation atom by atom', () => {
    // ammoniomethyl, CH2–NH3+, has its positive charge on nitrogen; aminomethyl, CH2–NH2, is
    // neutral (IUPAC Nomenclature of Organic Chemistry, 2013 Recommendations, P-73.1)
    addNicknames({ [name]: 'C[NH3+]' });
    try {
      expect(contracts(methylPlus(['C', 'N'], [[0, 1, 1]]), 2)).toBe(false);
      expect(contracts(methylPlus(['C', 'N'], [[0, 1, 1]], { 1: { charge: 1 } }), 2)).toBe(true);
    } finally { removeNickname(name); }
    // azido, N=N+=N−: the central nitrogen is positive and the terminal one negative
    // (Clayden, Organic Chemistry, 2nd ed., ch. 23)
    addNicknames({ [name]: 'N=[N+]=[N-]' });
    try {
      expect(contracts(methylPlus(['N', 'N', 'N'], [[0, 1, 2], [1, 2, 2]], { 0: { charge: 1 }, 1: { charge: -1 } }), 3)).toBe(false);
      expect(contracts(methylPlus(['N', 'N', 'N'], [[0, 1, 2], [1, 2, 2]], { 1: { charge: 1 }, 2: { charge: -1 } }), 3)).toBe(true);
    } finally { removeNickname(name); }
  });
});
