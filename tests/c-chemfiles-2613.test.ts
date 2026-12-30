// @vitest-environment jsdom
//
// Chemistry files and the clipboard: the findings of coordinators #2613, one describe for each line of changes/c-chemfiles-2613.md, in its order.
// Structures are textbook ones: formulas and valences from the IUPAC names. Which atom takes a hydrogen bond (the oxygen of ethers, amides and
// sulfoxides, the nitrogen of nitriles, amines and pyridine): M. H. Abraham et al., J. Chem. Soc., Perkin Trans. 2 1990, 521.

import { describe, expect, it } from 'vitest';
import { Doc, type Atom, type Bond, type Contents, type Shape } from '../src/model';
import { oneBondSmiles } from '../src/chem/expand';
import { haptoEnd, splitHapto } from '../src/chem/hapto';
import { TEMPLATES, freePlacement, placeTemplate } from '../src/chem/templates';
import { Deck } from '../src/deck/deck';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCml, writeCml } from '../src/io/cml';
import { readScene, sceneToDoc, writeCmlFile, writeMolFile } from '../src/io/chem-formats';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { sameMolecule } from '../src/io/same-molecule';
import { addPi, piParts, polyene } from './orbital-kit';
import { redrawPi } from '../src/chem/pi-orbitals';

type At = [x: number, y: number, z?: number, rest?: Partial<Atom>];
type Join = [from: number, to: number, order?: number, display?: Bond['display'], rest?: Partial<Bond>];
function draw(atoms: At[], joins: Join[]): { doc: Doc; ids: number[] } {
  const doc = new Doc();
  const ids = doc.edit('Draw', () => {
    const made = atoms.map(([x, y, z = 6, rest = {}]) => doc.addAtom(x, y, z, rest).id);
    for (const [i, j, order = 1, display = 'solid', rest = {}] of joins) doc.addBond(made[i], made[j], order, display, rest);
    return made;
  });
  return { doc, ids };
}
const opened = (kind: 'mol' | 'cml', text: string): Doc => sceneToDoc(readScene(kind, text)!, new Doc().style).doc;
const attr = (tag: string, name: string) => tag.split(` ${name}="`)[1]?.split('"')[0];

describe('a ferrocene after Split Hapto Bond in Chem4Word CML', () => {
  const doc = new Doc();
  doc.edit('Ferrocene', () => placeTemplate(doc, TEMPLATES.find((t) => t.id === 'ferrocene')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
  const split = (n: number) => doc.edit('Split Hapto Bond', () => [...doc.bonds.values()].filter((b) => haptoEnd(doc, b)).slice(0, n).forEach((b) => splitHapto(doc, b.id)));
  it('gives no carbon more than four bonds, and opens with its lines as drawn', () => {
    for (const lines of [5, 10]) {
      split(1);
      const cml = writeCml(doc.contents(), 'x');
      const used = new Map<string, number>();
      for (const [tag] of cml.matchAll(/<cml:bond [^>]*>/g)) for (const id of attr(tag, 'atomRefs2')!.split(' ')) used.set(id, (used.get(id) ?? 0) + ({ S: 1, D: 2, T: 3 }[attr(tag, 'order')!] ?? 0));
      const carbons = [...cml.matchAll(/<cml:atom [^>]*elementType="C"[^>]*>/g)].map(([tag]) => used.get(attr(tag, 'id')!)! + Number(attr(tag, 'hydrogenCount')) - Number(attr(tag, 'formalCharge') ?? 0));
      expect(carbons).toEqual(Array(10).fill(4));
      const back = readCml(cml)!, metal = back.atoms.find((a) => a.z === 26)!.id;
      const at = back.bonds.filter((b) => b.a1 === metal || b.a2 === metal);
      expect(at.map((b) => [b.order, b.display])).toEqual(Array(lines).fill([1, 'solid']));
    }
  });
  it('keeps the metal\'s own bonds to the ends of a metallacyclopentadiene as bonds', () => {
    const doc = draw([[0, 0, 26], [14, 10], [8, 26], [-8, 26], [-14, 10]], [[1, 2, 2], [2, 3], [3, 4, 2], [0, 1], [0, 4], [0, 2], [0, 3]]).doc;
    const orders = (d: Doc) => { const cml = writeCml(d.contents(), 'x'); return [...cml.matchAll(/<cml:bond [^>]*>/g)].map(([tag]) => attr(tag, 'order')); };
    expect(orders(doc).filter((o) => o === 'partial01')).toHaveLength(4);
    // (C–C=C–C: the end carbons have single bonds only, so their lines are bonds)
    const cycle = draw([[0, 0, 26], [14, 10], [8, 26], [-8, 26], [-14, 10]], [[1, 2], [2, 3, 2], [3, 4], [0, 1], [0, 4], [0, 2], [0, 3]]).doc;
    expect(orders(cycle).filter((o) => o === 'partial01')).toHaveLength(2);
  });
});

describe('brackets of unevenly spaced repeat groups in a molfile', () => {
  it('are round the same atom after opening', () => {
    const { doc } = draw([[0, 0], [15, 0], [55, 0], [75, 0]], [[0, 1], [1, 2], [2, 3]]);
    doc.edit('Brackets', () => [[8, 42, '3'], [49, 61, '2']].forEach(([l, r, repeat], k) => {
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: +l, y1: 12, x2: +l, y2: -12, bracketPair: k + 1 } as Omit<Shape, 'id'>);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: +r, y1: -12, x2: +r, y2: 12, bracketPair: k + 1, repeat } as Omit<Shape, 'id'>);
    }));
    const back = opened('mol', writeMolFile(doc).text);
    const xs = [...back.atoms.values()].map((a) => a.x).sort((a, b) => a - b), brackets = [...back.shapes.values()].map((s) => s.x1).sort((a, b) => a - b);
    expect(brackets.map((x) => xs.filter((v) => v < x).length)).toEqual([1, 2, 2, 3]);
    const scale = (xs[3] - xs[0]) / 75;
    brackets.forEach((x, i) => expect(x - xs[0]).toBeCloseTo([8, 42, 49, 61][i] * scale, 1));
  });
});

describe('a drawn hydrogen with a dashed line to another atom in a CML file', () => {
  it('is counted on the oxygen it is bonded to alone', () => {
    // methanol beside acetone's oxygen
    const { doc } = draw([[0, 0], [14, 0, 8], [28, 0, 1], [48, 0, 8], [62, 0], [70, 12], [70, -12]], [[0, 1], [1, 2], [2, 3, 0.5], [3, 4, 2], [4, 5], [4, 6]]);
    const oxygens = [...writeCmlFile(doc).text.matchAll(/<atom [^>]*elementType="O"[^>]*>/g)].map(([tag]) => attr(tag, 'hydrogenCount'));
    expect(oxygens).toEqual(['1', '0']);
    // (and each has as many once opened, from a file of an earlier version too, which counted it on both)
    const text = writeCmlFile(doc).text, earlier = text.replace(/(elementType="O"[^>]*hydrogenCount=")0"/, '$11"');
    expect(earlier).not.toBe(text);
    for (const t of [text, earlier]) expect([...opened('cml', t).atoms.values()].filter((a) => a.z === 8).map((a) => a.label)).toEqual([null, null]);
    // (as on the sulfur, phosphorus, silicon or chlorine of a methyl compound beside water)
    for (const [z, methyls] of [[16, 2], [15, 3], [14, 4], [17, 1]]) {
      const by = draw([[0, 0, z], [20, 0, 1], [34, 0, 8], ...[[-14, 14], [-14, -14], [0, 20], [0, -20]].slice(0, methyls) as At[]], [[0, 1, 0.5], [1, 2], ...Array.from({ length: methyls }, (_, i): Join => [0, 3 + i])]);
      const now = writeCmlFile(by.doc).text, before = now.replace(/(elementType="(?:S|P|Si|Cl)"[^>]*hydrogenCount=")0"/, '$11"');
      expect(before).not.toBe(now);
      for (const t of [now, before]) expect([...opened('cml', t).atoms.values()].find((a) => a.z === z)?.label, String(z)).toBeNull();
    }
  });
  it('is not taken for a hydrogen of a chloride that two waters are held to', () => {
    const { doc } = draw([[0, 0, 17], [20, 0, 1], [34, 0, 8], [-20, 0, 1], [-34, 0, 8]], [[0, 1, 0.5], [1, 2], [0, 3, 0.5], [3, 4]]);
    doc.edit('Charge', () => { const cl = [...doc.atoms.values()].find((x) => x.z === 17)!; doc.updateAtom(cl.id, { charge: -1 }); });
    const now = writeCmlFile(doc).text, earlier = now.replace(/(elementType="Cl"[^>]*hydrogenCount=")0"/, '$12"');
    expect(earlier).not.toBe(now);
    for (const t of [now, earlier]) {
      const cl = [...opened('cml', t).atoms.values()].find((x) => x.z === 17)!;
      expect([cl.label, cl.charge]).toEqual([null, -1]);
    }
  });
  it('and a hydrogen on a hydrogen bond, written as a single bond, is in the count of both', () => {
    // two methanols: each oxygen has a hydrogen, the first a drawn one
    const { doc } = draw([[0, 0], [14, 0, 8], [28, 0, 1], [48, 0, 8], [62, 0]], [[0, 1], [1, 2], [2, 3, 1, 'hydrogen'], [3, 4]]);
    const text = writeCmlFile(doc).text;
    expect([...text.matchAll(/<atom [^>]*elementType="O"[^>]*>/g)].map(([tag]) => attr(tag, 'hydrogenCount'))).toEqual(['1', '2']);
  });
});

describe('a name kept in Chem4Word CML', () => {
  const amide = (first: number, last: number): Contents => draw([[0, 0], [20, 0, 6, { label: 'CONH' }], [40, 0, 6]], [[0, 1, 1, 'solid', { endAttach: first }], [1, 2, 1, 'solid', { beginAttach: last }]]).doc.contents();
  const named = writeCml(amide(1, 3), 'x').replace('<cml:atomArray>', '<cml:name id="n1" dictRef="chem4word:Synonym">N-methylacetamide</cml:name><cml:atomArray>');
  it('goes when the bonds meet other letters of a label, and stays when they don\'t', () => {
    expect(writeCml(amide(1, 3), 'x', named)).toContain('N-methylacetamide');
    // (with unlike ends: N-methylacetamide joined the other way round is itself)
    const ends = (first: number, last: number): Contents => { const c = amide(first, last); c.atoms[2].z = 8; return c; };
    const own = writeCml(ends(1, 3), 'x').replace('<cml:atomArray>', '<cml:name id="n1" dictRef="chem4word:Synonym">kept</cml:name><cml:atomArray>');
    expect(writeCml(ends(1, 3), 'x', own)).toContain('>kept<');
    expect(writeCml(ends(3, 1), 'x', own)).not.toContain('>kept<');
    // (the C by its letter, or by none, is one atom)
    const bare = ends(1, 3);
    delete bare.bonds[0].endAttach;
    expect(writeCml(bare, 'x', own)).toContain('>kept<');
  });
});

/** A V2000 molfile of these atoms and bonds with one abbreviation of them (BIOVIA CTfile Formats 2020: M  STY, SAL, SMT, SDS). */
function withGroup(atoms: [string, number, number][], bonds: [number, number, number][], group: number[], label: string): string {
  const n = (v: number, w: number) => String(v).padStart(w), crossing = bonds.flatMap(([a, b], i) => (group.includes(a) !== group.includes(b) ? [i + 1] : []));
  return ['', '  Other', '', `${n(atoms.length, 3)}${n(bonds.length, 3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([el, x, y]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${'0.0000'.padStart(10)} ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o]) => `${n(a, 3)}${n(b, 3)}${n(o, 3)}  0`),
    'M  STY  1   1 SUP', `M  SAL   1${n(group.length, 3)}${group.map((k) => n(k, 4)).join('')}`, `M  SBL   1${n(crossing.length, 3)}${crossing.map((k) => n(k, 4)).join('')}`, `M  SMT   1 ${label}`, 'M  END', ''].join('\n');
}
/** The atoms of a ring of six at (3, 0), the first at its left and the fourth at its right. */
const RING: [string, number, number][] = [0, 1, 2, 3, 4, 5].map((k) => ['C', 3 - Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)]);
/** CH3-CH2-ring-CH2-CH3, the group from CH2 to CH2. */
const xylylene = (orders: number[]) => withGroup([['C', 0.1, 0.5], ['C', 1, 0], ...RING, ['C', 5, 0], ['C', 5.9, 0.5]],
  [[1, 2, 1], [2, 3, 1], ...orders.map((o, k): [number, number, number] => [3 + k, 3 + ((k + 1) % 6), o]), [6, 9, 1], [9, 10, 1]], [2, 3, 4, 5, 6, 7, 8, 9], 'CH2C6H4CH2');

describe('a group named CH2C6H4CH2 round a ring that isn\'t benzene', () => {
  it('keeps its atoms and bonds, and is the label round a benzene ring', () => {
    for (const orders of [[1, 1, 1, 1, 1, 1], [2, 1, 1, 1, 1, 1], [2, 1, 2, 1, 1, 1]]) {
      const back = opened('mol', xylylene(orders));
      expect([back.atoms.size, [...back.bonds.values()].filter((b) => b.order > 1).length]).toEqual([10, orders.filter((o) => o > 1).length]);
    }
    for (const orders of [[2, 1, 2, 1, 2, 1], [1, 2, 1, 2, 1, 2]]) expect([...opened('mol', xylylene(orders)).atoms.values()].map((a) => a.label).filter(Boolean)).toEqual(['CH2C6H4CH2']);
  });
});

describe('a group on a double bond with a bond at each of its ends', () => {
  it('keeps the double bond cis or trans as drawn', () => {
    // 1-fluorobut-2-ene
    for (const side of [1, -1]) {
      const back = opened('mol', withGroup([['C', 0, 0.8], ['C', 0.8, 0], ['C', 2, 0], ['C', 2.8, 0.8 * side], ['F', 4, 0.8 * side]], [[1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 1]], [3, 4], 'CHCH2'));
      const [c1, c2, c3, c4] = [...back.atoms.values()];
      expect(back.atoms.size).toBe(5);
      const across = (p: Atom, q: Atom, r: Atom) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
      expect(across(c2, c3, c1) === across(c2, c3, c4)).toBe(side === 1);
    }
  });
});

describe('a structure under a π orbital with Single Bonds in a PowerPoint file', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const save = async (doc: Doc, more: Partial<Parameters<typeof writePptx>[0]> = {}) => {
    const drawnAs: boolean[][] = [];
    const opts: PptxOptions = { async picture(d) { drawnAs.push([...d.bonds.values()].map((b) => !!b.sigma)); const box = d.bounds(); return box ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box } : null; }, async svgToPng() { return PNG; } };
    const deck = Deck.blank(new Doc());
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc, notes: '' }], ...more }, opts);
    return { drawnAs, bytes };
  };
  it('has its double bonds drawn as single bonds in its picture, as on the slide', async () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { side: true });
    expect((await save(doc)).drawnAs).toEqual([[false, false, false]]);
    doc.edit('Style', () => redrawPi(doc, piParts(doc), { sigma: true }));
    const { drawnAs, bytes } = await save(doc);
    expect(drawnAs).toEqual([[true, false, true]]);
    // (and so once opened, and not the picture of the file once they are double bonds again)
    const back = readPptx(bytes), d = new Doc();
    d.restoreContents(back.slides[0].contents);
    expect([...d.bonds.values()].map((b) => !!b.sigma)).toEqual([true, false, true]);
    d.edit('Style', () => redrawPi(d, piParts(d), { sigma: undefined }));
    expect((await save(d, back.picKept ? { picKept: back.picKept } : {})).drawnAs).toEqual([[false, false, false]]);
  });
});

describe('two enantiomers of a compound with R1 and R2 at a stereocenter on a metal', () => {
  /** R1-CH(R2)-SnMe3 with the bond to tin towards the reader or away. */
  const stannane = (display: Bond['display'], metal = 50): Contents => draw([[0, 0], [17, 10, metal], [0, -20, 6, { label: 'R1' }], [-17, 10, 6, { label: 'R2' }], [34, 0], [17, 30], [34, 20]], [[0, 1, 1, display], [0, 2], [0, 3], [1, 4], [1, 5], [1, 6]]).doc.contents();
  const SMILES = '*[CH](*)[Sn]([CH3])([CH3])[CH3]';
  it('are two compounds, however the structure is turned', () => {
    expect(sameMolecule(stannane('wedge'), stannane('hashWedge'), SMILES)).toBe(false);
    const turned = stannane('wedge');
    for (const a of turned.atoms) [a.x, a.y] = [-a.y + 300, a.x];
    expect(sameMolecule(stannane('wedge'), turned, SMILES)).toBe(true);
    // (seen from behind, a wedge is a hashed wedge)
    const behind = stannane('hashWedge');
    for (const a of behind.atoms) a.x = -a.x;
    expect(sameMolecule(stannane('wedge'), behind, SMILES)).toBe(true);
  });
});

describe('a hydrogen bond to a solvent or reagent written as a label', () => {
  /** Methanol's oxygen on a hydrogen bond to the label. */
  const to = (label: string) => draw([[0, 0], [17, 10, 8], [50, 10, 6, { label }]], [[0, 1], [1, 2, 1, 'hydrogen']]);
  const CASES: [string, string][] = [['THF', 'O'], ['Et2O', 'O'], ['MeOH', 'O'], ['DMF', 'O'], ['DMSO', 'O'], ['EtOAc', 'O'], ['MeCN', 'N'], ['NEt3', 'N'], ['py', 'N'], ['CH3OH', 'O'], ['CHCl3', 'C'], ['H2O', 'O'], ['CO', 'C']];
  it('meets the atom that takes it in a V3000 molfile', () => {
    for (const [label, element] of CASES) {
      const lines = writeMolFile(to(label).doc, '', { v3000: true }).text.split('\n').map((l) => l.split(/\s+/));
      const atoms = new Map(lines.filter((l) => l.length > 7 && /^[A-Z][a-z]?$/.test(l[3])).map((l) => [l[2], l[3]]));
      const bond = lines.find((l) => l[1] === 'V30' && l[3] === '10' && l.length === 6)!;
      expect([label, atoms.get(bond[4]), atoms.get(bond[5])]).toEqual([label, 'O', element]);
    }
  });
  it('and in a ChemDraw file, whose label is kept by a molfile too', () => {
    for (const [label, element] of CASES.filter(([l]) => l !== 'H2O')) {
      const xml = new DOMParser().parseFromString(writeCdxml(to(label).doc), 'text/xml'), inner = xml.querySelector('n > fragment')!;
      const point = [...inner.children].find((n) => n.getAttribute('NodeType') === 'ExternalConnectionPoint')!.id;
      const b = [...inner.children].find((x) => x.nodeName === 'b' && [x.getAttribute('B'), x.getAttribute('E')].includes(point))!;
      const met = [...inner.children].find((n) => n.nodeName === 'n' && n.id !== point && [b.getAttribute('B'), b.getAttribute('E')].includes(n.id))!;
      expect([label, Number(met.getAttribute('Element') ?? 6)]).toEqual([label, { C: 6, N: 7, O: 8 }[element]]);
    }
    for (const label of ['CH3OH', 'MeOH', 'DMF']) for (const v3000 of [false, true]) {
      expect([...opened('mol', writeMolFile(to(label).doc, '', { v3000 }).text).atoms.values()].map((a) => a.label).filter(Boolean)).toEqual([label]);
    }
  });
  it('and in the structure Expand Label draws', () => {
    const smiles = (label: string) => { const { doc, ids } = to(label); return oneBondSmiles(doc, doc.atoms.get(ids[2])!); };
    for (const [label, element] of CASES.slice(0, 10)) expect([label, smiles(label)?.[0].toUpperCase()]).toEqual([label, element]);
    expect([smiles('DMF')?.slice(0, 3), smiles('DMSO')?.slice(0, 3)]).toEqual(['O=C', 'O=S']);
    // (DMAP's by the ring's nitrogen, and TEMPO's by its oxygen)
    expect([smiles('DMAP')?.slice(0, 2), smiles('TEMPO')?.slice(0, 4)]).toEqual(['n1', '[O]N']);
    // (a carbene's by its carbon, and an amide's by the letter it is drawn to, its N as the donor)
    expect(smiles('IMes')?.slice(0, 3)).toBe('[C]');
    const { doc, ids } = draw([[0, 0], [17, 10, 8], [50, 10, 6, { label: 'CH3CONH2' }]], [[0, 1], [1, 2, 1, 'hydrogen', { endAttach: 6 }]]);
    // (from its N, with the two hydrogens that a plain N has there: NC(C)=O, as the listed compound it is)
    expect(oneBondSmiles(doc, doc.atoms.get(ids[2])!)).toBe('NC(C)=O');
  });
  it('meets the letter it is drawn to, and an atom map or a group that is no listed compound stays at its atom', () => {
    // (the methyl of CH3CN)
    const { doc, ids } = draw([[0, 0], [17, 10, 8], [50, 10, 6, { label: 'CH3CN' }]], [[0, 1], [1, 2, 1, 'hydrogen', { endAttach: 1 }]]);
    expect(oneBondSmiles(doc, doc.atoms.get(ids[2])!)?.[0]).toBe('C');
    const met = (d: Doc) => {
      const lines = writeMolFile(d, '', { v3000: true }).text.split('\n').map((l) => l.split(/\s+/));
      const bond = lines.find((l) => l[1] === 'V30' && l[3] === '10' && l.length === 6)!;
      return lines.find((l) => l.length > 7 && l[2] === bond[5])![3];
    };
    expect(met(doc)).toBe('C');
    // (and again after opening)
    expect(met(opened('mol', writeMolFile(doc, '', { v3000: true }).text))).toBe('C');
    // (the OH of AcOH, not its C=O, and AcCl by its O: the last bond is to that atom, whose only other one is single or double)
    for (const [label, endAttach, order] of [['AcOH', 2, '1'], ['AcCl', undefined, '2']] as const) for (const program of ['Chemweav', 'Another ']) {
      const drawn = draw([[0, 0], [17, 10, 8], [50, 10, 6, { label }]], [[0, 1], [1, 2, 1, 'hydrogen', { endAttach }]]).doc;
      const again = writeMolFile(opened('mol', writeMolFile(drawn, '', { v3000: true }).text.replace('Chemweav', program)), '', { v3000: true }).text;
      const bonds = again.split('\n').map((l) => l.split(/\s+/)).filter((l) => l[1] === 'V30' && l.length === 6 && /^\d+$/.test(l[2]) && /^\d+$/.test(l[3])), end = bonds.find((l) => l[3] === '10')![5];
      expect(met(opened('mol', again)), label).toBe('O');
      expect(bonds.filter((l) => l[3] !== '10' && (l[4] === end || l[5] === end)).map((l) => l[3]), label).toEqual([order]);
    }
    // (EDC by its dimethylamino N: the carbodiimide's are beside two double bonds)
    const edc = to('EDC');
    expect(oneBondSmiles(edc.doc, edc.doc.atoms.get(edc.ids[2])!)?.slice(0, 2)).toBe('N(');
    // ethanol as a group CH3CH2OH with the contact on its oxygen, from another program
    const other = writeMolFile(to('CH3OH').doc, '', { v3000: true }).text;
    expect(met(opened('mol', other))).toBe('O');
    const mapped = other.split('\n').map((l) => l.replace(/^(M {2}V30 \d+ O \S+ \S+ \S+) 0/, '$1 7')).join('\n');
    const text = writeMolFile(opened('mol', mapped), '', { v3000: true }).text;
    expect([...text.matchAll(/V30 \d+ ([A-Z][a-z]?) \S+ \S+ \S+ 7/g)].map((m) => m[1])).not.toContain('C');
  });
});

describe('an isotope on an inner carbon of a label with another isotope written in it', () => {
  const node = (label: string, inner: string) => `<?xml version="1.0"?><CDXML BondLength="14.4"><page><fragment><n id="1" p="100 100"/><n id="2" p="114 100" NodeType="Fragment" Isotope="13"><fragment><n id="3" p="114 100"/><n id="4" p="128 100" Isotope="13"/>${inner}<n id="5" p="107 100" NodeType="ExternalConnectionPoint"/><b id="6" B="3" E="4"/><b id="7" B="5" E="3"/></fragment><t p="114 100"><s font="3" size="10" color="0">${label}</s></t></n><b id="8" B="1" E="2"/></fragment></page></CDXML>`;
  const deuterons = [10, 11, 12].map((id, i) => `<n id="${id}" p="${135 + i} 100" Element="1" Isotope="2"/><b id="${id + 10}" B="4" E="${id}"/>`).join('');
  const notes = (xml: string) => (readCdxml(xml).stats.notes ?? []).join(' ');
  it('is said to be left out, as it is where the label has no isotope', () => {
    expect(notes(node('CH2CH3', ''))).toContain('mass number on one of its inner atoms');
    expect(notes(node('CH2CD3', deuterons))).toContain('mass number on one of its inner atoms');
  });
});
