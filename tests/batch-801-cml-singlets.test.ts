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

  it('keeps a Fischer carbene on its metal, and a carbene carbon with one bond, through both CML writers', async () => {
    // Cl2C(:)=Fe, and CH3–C(:)H: each singlet carries radical="divalent1", which says so whatever its bonds
    const fischer = contents([atom(1, 6, 0, 0, { radical: 'singlet' }), atom(2, 17, -20, 10), atom(3, 17, -20, -10), atom(4, 26, 20, 0)], [bond(10, 1, 2), bond(11, 1, 3), bond(12, 1, 4, 2)]);
    expect(readCml(writeCml(fischer, 'g1'))!.atoms[0].radical).toBe('singlet');
    const bare = contents([atom(1, 6, 0, 0), atom(2, 6, 20, 0, { radical: 'singlet' })], [bond(10, 1, 2)]);
    expect(readCml(writeCml(bare, 'g1'))!.atoms[1].radical).toBe('singlet');
    const { Doc } = await import('../src/model');
    const { writeCmlFile } = await import('../src/io/chem-formats');
    const d = new Doc();
    d.edit('Draw', () => { const c = d.addAtom(0, 0, 6, { radical: 'singlet' }); for (const [x, y] of [[-20, 10], [-20, -10]]) d.addBond(c.id, d.addAtom(x, y, 17).id, 1); d.addBond(c.id, d.addAtom(20, 0, 26).id, 2); });
    expect(readScene('cml', writeCmlFile(d).text)!.mols[0].atoms[0].rad).toBe(1);
  });

  it('does not take a marked methyl or CH2 for a carbene where only another element is unmarked', () => {
    // CH3–CH2–OH with spinMultiplicity 1 on the carbons and none on the oxygen, no hydrogenCount
    const text = doc('<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0" spinMultiplicity="1"/><cml:atom id="a2" elementType="C" x2="20" y2="0" spinMultiplicity="1"/><cml:atom id="a3" elementType="O" x2="40" y2="0"/></cml:atomArray><cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/><cml:bond atomRefs2="a2 a3" order="S"/></cml:bondArray></cml:molecule>');
    expect(readCml(text)!.atoms.map((a) => a.radical)).toEqual([undefined, undefined, undefined]);
    const plain = text.replace(/cml:/g, '').replace(/<\?xml[^>]*>/, '').replace(/ xmlns:c4w="[^"]*"/, '').replace('xmlns:cml=', 'xmlns=').replace(/<c4w:customXmlPartGuid>g1<\/c4w:customXmlPartGuid>/, '');
    expect(readScene('cml', plain)!.mols[0].atoms.map((a) => a.rad)).toEqual([undefined, undefined, undefined]);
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

describe('marked atoms that are not singlets, and an aromatic carbene (outside review of #1078)', () => {
  // the two readers: Chem4Word's (readCml) and the CML file reader (readScene), for one file
  const both = (body: string) => {
    const c4w = doc(body);
    const plain = c4w.replace(/cml:/g, '').replace(/<\?xml[^>]*>/, '').replace(/ xmlns:c4w="[^"]*"/, '').replace('xmlns:cml=', 'xmlns=').replace(/<c4w:customXmlPartGuid>g1<\/c4w:customXmlPartGuid>/, '');
    return { c4w: readCml(c4w)!.atoms.map((a) => a.radical === 'singlet'), cml: readScene('cml', plain)!.mols[0].atoms.map((a) => a.rad === 1) };
  };
  const at = (id: string, el: string, x: number, more = '') => `<cml:atom id="${id}" elementType="${el}" x2="${x}" y2="0"${more}/>`;
  const bd = (a: string, b: string, o = 'S') => `<cml:bond atomRefs2="${a} ${b}" order="${o}"/>`;
  const mol = (atoms: string[], bonds: string[]) => `<cml:molecule id="m1"><cml:atomArray>${atoms.join('')}</cml:atomArray><cml:bondArray>${bonds.join('')}</cml:bondArray></cml:molecule>`;

  it('does not read a marked one-bond carbon with no hydrogenCount as CH3–CH: (ethane stays ethane)', () => {
    // ethane, its first carbon marked, its second not: neither states hydrogens
    const r = both(mol([at('a1', 'C', 0, ' spinMultiplicity="1"'), at('a2', 'C', 20)], [bd('a1', 'a2')]));
    expect(r).toEqual({ c4w: [false, false], cml: [false, false] });
  });

  it('does not read a saturated carbon between two tin atoms as a carbene', () => {
    // (Me3Sn)2CH2 shown as its central CH2 between two Sn atoms, hydrogens stated, the carbon marked
    const r = both(mol([at('a1', 'Sn', 0), at('a2', 'C', 20, ' spinMultiplicity="1" hydrogenCount="2"'), at('a3', 'Sn', 40), at('a4', 'C', 60)], [bd('a1', 'a2'), bd('a2', 'a3'), bd('a3', 'a4')]));
    expect(r.c4w[1]).toBe(false);
    expect(r.cml[1]).toBe(false);
  });

  it('does not take a dative bond to a metal off a carbon\'s bonds (CML file reader)', () => {
    // a carbon with three single bonds and a dative one to Fe, hydrogens stated: CH(R)3-like, not a carbene
    const r = both(mol([at('a1', 'Fe', 0), at('a2', 'C', 20, ' spinMultiplicity="1" hydrogenCount="0"'), at('a3', 'C', 40), at('a4', 'C', 60), at('a5', 'O', 80)],
      ['<cml:bond atomRefs2="a1 a2" order="1" convention="cxn:coord"/>', bd('a2', 'a3', 'D'), bd('a2', 'a4'), bd('a4', 'a5')]));
    expect(r.cml[1]).toBe(false);
  });

  it('reads an N-heterocyclic carbene drawn with aromatic bonds as a singlet with no hydrogenCount, where only it is marked', () => {
    // imidazol-2-ylidene: C2 between the two nitrogens (the first stable crystalline N-heterocyclic
    // carbene was one: A. J. Arduengo, R. L. Harlow, M. Kline, J. Am. Chem. Soc. 1991, 113, 361), the
    // ring's bonds aromatic, no hydrogenCount anywhere
    const ring = mol([at('a1', 'C', 0, ' spinMultiplicity="1"'), at('a2', 'N', 20), at('a3', 'C', 30), at('a4', 'C', 10), at('a5', 'N', -10), at('a6', 'C', 50)],
      [bd('a1', 'a2', 'A'), bd('a2', 'a3', 'A'), bd('a3', 'a4', 'A'), bd('a4', 'a5', 'A'), bd('a5', 'a1', 'A'), bd('a3', 'a6')]);
    const r = both(ring);
    expect(r.c4w[0]).toBe(true);
    expect(r.cml[0]).toBe(true);
  });
});

describe('marked atoms with no hydrogens stated (review of the #1078 fixes)', () => {
  const both = (body: string) => {
    const c4w = doc(body);
    const plain = c4w.replace(/cml:/g, '').replace(/<\?xml[^>]*>/, '').replace(/ xmlns:c4w="[^"]*"/, '').replace('xmlns:cml=', 'xmlns=').replace(/<c4w:customXmlPartGuid>g1<\/c4w:customXmlPartGuid>/, '');
    return { c4w: readCml(c4w)!.atoms.map((a) => a.radical === 'singlet'), cml: readScene('cml', plain)!.mols[0].atoms.map((a) => a.rad === 1) };
  };
  const at = (id: string, el: string, x: number, more = '') => `<cml:atom id="${id}" elementType="${el}" x2="${x}" y2="0"${more}/>`;
  const bd = (a: string, b: string, o = 'S') => `<cml:bond atomRefs2="${a} ${b}" order="${o}"/>`;
  const mol = (atoms: string[], bonds: string[]) => `<cml:molecule id="m1"><cml:atomArray>${atoms.join('')}</cml:atomArray><cml:bondArray>${bonds.join('')}</cml:bondArray></cml:molecule>`;

  it('does not read propane\'s middle carbon, or an amine\'s nitrogen, as a singlet', () => {
    // propane CH3–CH2–CH3 and ethane-1,2-diamine H2N–CH2–CH2–NH2 (textbook structures), one atom marked
    expect(both(mol([at('a1', 'C', 0), at('a2', 'C', 20, ' spinMultiplicity="1"'), at('a3', 'C', 40)], [bd('a1', 'a2'), bd('a2', 'a3')]))).toEqual({ c4w: [false, false, false], cml: [false, false, false] });
    expect(both(mol([at('a1', 'N', 0, ' spinMultiplicity="1"'), at('a2', 'C', 20), at('a3', 'C', 40), at('a4', 'N', 60)], [bd('a1', 'a2'), bd('a2', 'a3'), bd('a3', 'a4')]))).toEqual({ c4w: [false, false, false, false], cml: [false, false, false, false] });
  });

  it('does not read a marked benzene carbon as a carbene', () => {
    // benzene drawn with aromatic bonds, one carbon marked
    const ring = mol([0, 1, 2, 3, 4, 5].map((k) => at(`a${k}`, 'C', k * 10, k === 0 ? ' spinMultiplicity="1"' : '')), [0, 1, 2, 3, 4, 5].map((k) => bd(`a${k}`, `a${(k + 1) % 6}`, 'A')));
    const r = both(ring);
    expect(r.c4w[0]).toBe(false);
    expect(r.cml[0]).toBe(false);
  });
});
