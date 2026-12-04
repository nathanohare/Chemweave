// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { Unzlib, zlibSync } from 'fflate';
import { NICKNAMES, addNicknames, removeNickname } from '../src/chem/labels';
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
  // Ethoxy, O–CH2–CH3, and 2-hydroxyethyl, CH2–CH2–OH, are the two rooted readings of
  // ethanol in this test (PubChem, Ethanol, CID 702).
  it('treats equivalent SMILES as the same group and still detects a different attachment', () => {
    addNicknames({ [name]: 'OCC' });
    try {
      const open = (smiles: string) => {
        const tag = JSON.stringify({ label: name, smiles }).replace(/"/g, '&quot;');
        return readCdxml(cdxml(
          `<fragment id="10"><n id="11" p="10 10"/><n id="12" p="24 10" NodeType="Fragment">`
          + `<objecttag TagType="String" Name="${GROUP_TAG}" Value="${tag}"/>`
          + `<t><s font="3" size="10" face="96">${name}</s></t></n><b id="13" B="11" E="12"/></fragment>`,
        ));
      };
      const equivalent = open('OC(C)');
      expect(NICKNAMES[name]).toBe('OCC');
      expect([...equivalent.doc.atoms.values()].some((a) => a.group === 'OC(C)')).toBe(true);
      expect(equivalent.stats.notes ?? []).toEqual([]);
      expect(open('CCO').stats.notes?.some((n) => n.includes('different group') && n.includes(name))).toBe(true);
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
