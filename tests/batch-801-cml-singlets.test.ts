// @vitest-environment jsdom
// Coordinators batch #801, the follow-ups from the Chemweave #1006 reviews: singlets in CML.
// A singlet nitrene (R–N:) and silylene (R2Si:) are the nitrogen and silicon analogues of a singlet
// carbene (IUPAC Gold Book, "nitrenes", "carbenes"; silylenes are the silicon carbenes). The CML
// schema's spinMultiplicity is 1 for a singlet (xml-cml.org, atom attribute spinMultiplicity), and
// ChemAxon's radical="divalent1" is a singlet on any atom (Marvin Documents format, atom radical).
// A Fischer carbene binds its carbene carbon to a metal (IUPAC Gold Book, "carbenes": transition
// metal carbene complexes).
import { describe, expect, it } from 'vitest';
import { readCml, writeCml } from '../src/io/cml';
import { readScene } from '../src/io/chem-formats';
import type { Contents } from '../src/model';

const NS = 'xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"';
const doc = (body: string) => `<?xml version="1.0" encoding="utf-8"?><cml:cml ${NS}><c4w:customXmlPartGuid>g1</c4w:customXmlPartGuid>${body}</cml:cml>`;
const atom = (id: number, z: number, x: number, y: number, more: object = {}) => ({ id, x, y, z, label: null, charge: 0, isotope: 0, just: 'auto', ...more });
const bond = (id: number, a1: number, a2: number, order = 1) => ({ id, a1, a2, order, display: 'solid', dpos: 'auto' });
const contents = (atoms: object[], bonds: object[]) => ({ atoms, bonds, captions: [], arrows: [], shapes: [] } as unknown as Contents);

describe('singlets on atoms other than carbon', () => {
  it('reads a nitrene nitrogen and a silylene silicon back as singlets (Chem4Word CML)', () => {
    // methylnitrene CH3–N: and dimethylsilylene (CH3)2Si:
    const nitrene = contents([atom(1, 6, 0, 0), atom(2, 7, 20, 0, { radical: 'singlet' })], [bond(10, 1, 2)]);
    expect(readCml(writeCml(nitrene, 'g1'))!.atoms.find((a) => a.z === 7)!.radical).toBe('singlet');
    const silylene = contents([atom(1, 6, 0, 0), atom(2, 14, 20, 0, { radical: 'singlet' }), atom(3, 6, 40, 0)], [bond(10, 1, 2), bond(11, 2, 3)]);
    expect(readCml(writeCml(silylene, 'g1'))!.atoms.find((a) => a.z === 14)!.radical).toBe('singlet');
  });

  it('reads a nitrene with spinMultiplicity 1 on it alone as a singlet in a plain CML file', () => {
    const cml = `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0" hydrogenCount="3"/><atom id="a2" elementType="N" x2="20" y2="0" spinMultiplicity="1" hydrogenCount="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/></bondArray></molecule></cml>`;
    expect(readScene('cml', cml)!.mols[0].atoms[1].rad).toBe(1);
  });
});

describe('a carbene that another program saved again', () => {
  it('keeps its singlet with no hydrogenCount, where only the carbene has spinMultiplicity', () => {
    // :CH2 bonded to nothing, beside an ordinary methane carbon: Chem4Word re-saves without hydrogenCount
    const text = doc('<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="1"/><cml:atom id="a2" elementType="C" x2="40" y2="0"/></cml:atomArray></cml:molecule>');
    expect(readCml(text)!.atoms[0].radical).toBe('singlet');
    expect(readCml(text)!.atoms[1].radical).toBeUndefined();
  });

  it('keeps a Fischer carbene on its metal, and a carbene carbon with one bond', () => {
    // Cl2C(:)=Fe: the carbon's bond to iron is left out of the singlet's valence
    const fischer = doc('<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="1" hydrogenCount="0"/><cml:atom id="a2" elementType="Cl" x2="-20" y2="10"/><cml:atom id="a3" elementType="Cl" x2="-20" y2="-10"/><cml:atom id="a4" elementType="Fe" x2="20" y2="0"/></cml:atomArray><cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/><cml:bond atomRefs2="a1 a3" order="S"/><cml:bond atomRefs2="a1 a4" order="D"/></cml:bondArray></cml:molecule>');
    expect(readCml(fischer)!.atoms[0].radical).toBe('singlet');
    // CH3–C(:)H drawn as a bare C with one bond and its hydrogen stated
    const bare = doc('<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0" hydrogenCount="3"/><cml:atom id="a2" elementType="C" x2="20" y2="0" spinMultiplicity="1" hydrogenCount="1"/></cml:atomArray><cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule>');
    expect(readCml(bare)!.atoms[1].radical).toBe('singlet');
  });

  it('still reads spinMultiplicity 1 on every atom as nothing but on a carbene', () => {
    const every = doc('<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="1" hydrogenCount="3"/><cml:atom id="a2" elementType="N" x2="20" y2="0" spinMultiplicity="1" hydrogenCount="2"/></cml:atomArray><cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule>');
    expect(readCml(every)!.atoms.map((a) => a.radical)).toEqual([undefined, undefined]);
  });
});

describe('a CDXML file\'s kept originals (from the #1003 reviews)', () => {
  it('are copies of their own: an edit made in place to a caption\'s text is still saved', async () => {
    const { readCdxml } = await import('../src/io/cdxml');
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const file = '<?xml version="1.0"?><CDXML><page id="1"><t id="5" p="10 20"><s font="3" size="10" face="0">Aspirin</s></t></page></CDXML>';
    const { doc } = readCdxml(file);
    const cap = [...doc.captions.values()][0];
    cap.runs[0].text = 'Salicylic acid';
    expect(writeCdxml(doc)).toContain('Salicylic acid');
  });
});

describe('spin marks that say nothing about singlets (review of batch #801)', () => {
  it('leaves atoms beside a doublet, or beside plain hydrogens, as they were', () => {
    // every atom has a spinMultiplicity (1, 2, 1): the 2 is a doublet radical, the 1s the schema's default
    const doublet = doc('<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="1"/><cml:atom id="a2" elementType="C" x2="20" y2="0" spinMultiplicity="2"/><cml:atom id="a3" elementType="N" x2="40" y2="0" spinMultiplicity="1"/></cml:atomArray><cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/><cml:bond atomRefs2="a2 a3" order="S"/></cml:bondArray></cml:molecule>');
    expect(readCml(doublet)!.atoms.map((a) => a.radical)).toEqual([undefined, 'doublet', undefined]);
    // methanol's heavy atoms carry 1, its drawn hydrogens nothing
    const methanol = doc('<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="1"/><cml:atom id="a2" elementType="O" x2="20" y2="0" spinMultiplicity="1"/>'
      + [3, 4, 5, 6].map((k) => `<cml:atom id="a${k}" elementType="H" x2="${k * 10}" y2="20"/>`).join('') + '</cml:atomArray><cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/>'
      + [3, 4, 5].map((k) => `<cml:bond atomRefs2="a1 a${k}" order="S"/>`).join('') + '<cml:bond atomRefs2="a2 a6" order="S"/></cml:bondArray></cml:molecule>');
    expect(readCml(methanol)!.atoms[0].radical).toBeUndefined();
    // one molecule marked throughout, another with no marks: the marks of the first say nothing
    const two = doc('<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="1"/><cml:atom id="a2" elementType="C" x2="20" y2="0" spinMultiplicity="1"/></cml:atomArray><cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule>'
      + '<cml:molecule id="m2"><cml:atomArray><cml:atom id="b1" elementType="O" x2="60" y2="0"/></cml:atomArray></cml:molecule>');
    expect(readCml(two)!.atoms.slice(0, 2).map((a) => a.radical)).toEqual([undefined, undefined]);
  });
});
