// @vitest-environment jsdom
//
// Damaged ChemDraw files and other files with something extremely far off, and what a Marvin or Ketcher file says it left
// out (coordinators #1988). Every file is written here. One describe for each line of changes/c-files-1988.md, in its
// order. (no source needed: places on the page, no chemistry)

import { describe, expect, it } from 'vitest';
import { readCdxml, chemDrawNotes } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { addMolfile, readScene, sceneToDoc, writeKetFile, writeMrvFile } from '../src/io/chem-formats';
import { readCml } from '../src/io/cml';
import { typicalBondLength } from '../src/io/fit-drawing';
import { bracketsAround } from '../src/objects';
import { ACS_1996 } from '../src/style';
import { Doc } from '../src/model';

const page = (inside: string, more = '') => `<?xml version="1.0"?><CDXML BondLength="14.4"><page id="1" BoundingBox="0 0 540 720"${more}>${inside}</page></CDXML>`;
const FAR = /extremely far from the page/;

describe('a file where most bonds go to an atom extremely far off', () => {
  // (three atoms, the last far off: half of the bonds; and a star whose center is far off: all but one)
  const V2 = (atoms: [string, string, string][], bonds: [number, number][]) => `\n  test\n\n${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0            999 V3000\nM  V30 BEGIN CTAB\nM  V30 COUNTS ${atoms.length} ${bonds.length} 0 0 0\nM  V30 BEGIN ATOM\n${atoms.map(([el, x, y], i) => `M  V30 ${i + 1} ${el} ${x} ${y} 0 0`).join('\n')}\nM  V30 END ATOM\nM  V30 BEGIN BOND\n${bonds.map(([a, b], i) => `M  V30 ${i + 1} 1 ${a} ${b}`).join('\n')}\nM  V30 END BOND\nM  V30 END CTAB\nM  END\n`;
  const files = (x: string) => [
    V2([['C', '0', '0'], ['C', '1.5', '0'], ['O', x, '0']], [[1, 2], [2, 3]]),
    V2([['C', '0', '0'], ['C', '1.5', '0'], ['C', x, '0'], ['C', '3', '0'], ['C', '4.5', '1'], ['C', '6', '0']], [[1, 2], [3, 1], [3, 2], [3, 4], [3, 5], [3, 6]]),
  ];
  it('keeps the other bonds at their length', () => {
    for (const x of ['1e6', '1e8', '1e20']) for (const file of files(x)) {
      const { doc } = sceneToDoc(readScene('mol', file)!, ACS_1996, null, { fromFile: true });
      const [a, b] = [...doc.atoms.values()];
      expect(Math.hypot(a.x - b.x, a.y - b.y), x).toBeCloseTo(ACS_1996.bondLength, 3);
      const pasted = new Doc();
      pasted.bulk(() => { addMolfile(pasted, file, 0, 0); });
      const [c, d] = [...pasted.atoms.values()];
      expect(Math.hypot(c.x - d.x, c.y - d.y), x).toBeCloseTo(pasted.style.bondLength, 3);
    }
  });
  it('and so where half the atoms are far off, each somewhere else', () => {
    const file = V2([['C', '0', '0'], ['C', '1.5', '0'], ['C', '3', '0'], ['C', '1e20', '0'], ['C', '2e20', '0'], ['C', '3e20', '0']], [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6]]);
    const { doc } = sceneToDoc(readScene('mol', file)!, ACS_1996, null, { fromFile: true });
    const pasted = new Doc();
    pasted.bulk(() => { addMolfile(pasted, file, 0, 0); });
    for (const d of [doc, pasted]) {
      const [a, b, c] = [...d.atoms.values()];
      for (const [p, q] of [[a, b], [b, c]]) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(d.style.bondLength, 3);
      expect(Math.max(...[...d.atoms.values()].map((x) => Math.abs(x.x)))).toBeLessThanOrEqual(1e6);
    }
  });
  it('while an undamaged file with two atoms all but on one spot is drawn to its real bonds', () => {
    for (const x of ['375.012', '375.02']) {
      const { doc } = sceneToDoc(readScene('mol', V2([['C', '0', '0'], ['C', '150', '0'], ['C', '225', '130'], ['C', '375', '130'], ['H', x, '130']], [[1, 2], [2, 3], [3, 4], [4, 5]]))!, ACS_1996, null, { fromFile: true });
      const [a, b] = [...doc.atoms.values()];
      expect(Math.hypot(a.x - b.x, a.y - b.y), x).toBeCloseTo(ACS_1996.bondLength, 0);
    }
  });
  it('is read so in a Chem4Word structure too, also sized to the drawing it is pasted in', () => {
    const c = readCml('<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.5" y2="0"/><atom id="a3" elementType="O" x2="1e20" y2="0"/></atomArray><bondArray><bond id="b1" atomRefs2="a1 a2" order="1"/><bond id="b2" atomRefs2="a2 a3" order="1"/></bondArray></molecule></cml>')!;
    expect(Math.abs(c.atoms[0].x - c.atoms[1].x)).toBeCloseTo(1.5, 3);
    expect(Math.max(...c.atoms.map((a) => Math.abs(a.x)))).toBeLessThanOrEqual(1e6);
    const pasted = new Doc();
    pasted.restoreContents(c);
    expect(typicalBondLength(pasted)).toBeCloseTo(1.5, 3);
  });
});

describe('a damaged ChemDraw text width or TLC spot', () => {
  it('leaves a text where it is, wrapped nowhere, also once it is moved', () => {
    for (const how of ['Left', 'Center', 'Right']) {
      const { doc, stats } = readCdxml(page(`<t id="2" p="200 100" Justification="${how}" WordWrapWidth="1e20"><s>text</s></t>`));
      const [c] = [...doc.captions.values()];
      expect([c.wrap, Math.abs(c.x - 200) < 40], how).toEqual([undefined, true]);
      expect(chemDrawNotes(stats), how).toEqual([]);
      doc.edit('Move', () => doc.updateCaption(c.id, { x: c.x + 100 }));
      expect([...readCdxml(writeCdxml(doc)).doc.captions.values()][0].x, how).toBeCloseTo(c.x + 100, 0);
    }
    const plain = readCdxml(page('<t id="2" p="200 100" Justification="Center" WordWrapWidth="120"><s>text</s></t>'));
    expect([...plain.doc.captions.values()][0].x).toBeCloseTo(140, 3);
    expect(chemDrawNotes(plain.stats)).toEqual([]);
  });
  const plate = (spot: string) => page(`<tlcplate id="2" TopLeft="100 100" TopRight="200 100" BottomRight="200 300" BottomLeft="100 300" OriginFraction="0.1" SolventFrontFraction="0.1"><tlclane id="3"><tlcspot id="4" ${spot}/></tlclane></tlcplate>`);
  it('keeps a TLC spot near its plate', () => {
    for (const spot of ['Rf="1e20"', 'Rf="0.5" Width="1e20"', 'Rf="0.5" Height="1e20"', 'Rf="0.5" Tail="1e20"', 'Rf="-1e20"', 'Rf="0.5"/><tlcspot id="5" Rf="1e20" ShowRf="yes"']) {
      const { doc, stats } = readCdxml(plate(spot));
      const [s] = [...doc.shapes.values()];
      expect([s.x1, s.y1, s.x2, s.y2].every((v) => Math.abs(v) < 2000), spot).toBe(true);
      expect(chemDrawNotes(stats).join(' '), spot).toMatch(FAR);
    }
    for (const [was, now] of [['OriginFraction="0.1"', 'OriginFraction="1e20"'], ['SolventFrontFraction="0.1"', 'SolventFrontFraction="1e20"'], ['<tlcplate', '<tlcplate LineWidth="1e20"']]) {
      const { doc, stats } = readCdxml(plate('Rf="0.5"').replace(was, now));
      const [s] = [...doc.shapes.values()];
      expect([s.x1, s.y1, s.x2, s.y2].every((v) => Math.abs(v) < 2000), now).toBe(true);
      expect(chemDrawNotes(stats).join(' '), now).toMatch(FAR);
    }
    expect(chemDrawNotes(readCdxml(plate('Rf="0.5" Width="393210" Height="393210" Tail="65536"')).stats)).toEqual([]);
  });
});

describe('a spectrum or TLC plate read from a damaged file and moved', () => {
  it('stays where it was put after saving and opening', () => {
    for (const object of ['<spectrum id="3" BoundingBox="100 400 1e20 500" XLow="0" XSpacing="1">1 2 3 2 1</spectrum>', '<tlcplate id="2" TopLeft="100 100" TopRight="1e20 100" BottomRight="1e20 300" BottomLeft="100 300" OriginFraction="0.1" SolventFrontFraction="0.1"/>']) {
      const { doc } = readCdxml(page(object));
      const [s] = [...doc.shapes.values()];
      doc.edit('Resize', () => doc.updateShape(s.id, { x1: 200, x2: 300 }));
      const [again] = [...readCdxml(writeCdxml(doc)).doc.shapes.values()];
      // (a spectrum's numbers keep their size, so its picture is a few points wider or narrower than asked)
      expect(Math.abs(again.x1 - 200), object).toBeLessThan(10);
      expect(Math.abs(again.x2 - 300), object).toBeLessThan(10);
    }
  });
});

describe('damaged ChemDraw arrows and ovals', () => {
  it('leaves out an arrow with one end only, and says so', () => {
    for (const ends of ['Head3D="100 200 0"', 'Tail3D="100 200 0"', 'Head3D="100 200 0" Tail3D=""']) {
      const { doc, stats } = readCdxml(page(`<arrow id="2" ${ends} ArrowheadHead="Full" ArrowheadType="Solid"/>`));
      expect(doc.arrows.size, ends).toBe(0);
      expect(stats.skipped, ends).toMatchObject({ 'arrow without ends': 1 });
    }
  });
  it('draws an oval by its center and axes when only its box is damaged', () => {
    for (const type of ['Oval', 'Orbital']) {
      const { doc, stats } = readCdxml(page(`<graphic id="2" GraphicType="${type}" BoundingBox="NaN 10 40 40" Center3D="100 100 0" MajorAxisEnd3D="120 100 0" MinorAxisEnd3D="100 110 0"/>`));
      expect([...doc.shapes.values()].map((s) => [s.x1, s.y1, s.x2, s.y2]), type).toEqual([[80, 90, 120, 110]]);
      expect(chemDrawNotes(stats), type).toEqual([]);
    }
  });
  it('says nothing was moved for a page width that is not used', () => {
    expect(chemDrawNotes(readCdxml(page('', ' Width="1e8" Height="1e8"')).stats)).toEqual([]);
  });
});

describe('a repeat unit inside a group drawn out, in a Marvin or Ketcher file', () => {
  /** A zigzag chain of carbons with brackets round atoms `from` to `to`. */
  const chain = (n: number, brackets: [from: number, to: number, label: string][]) => {
    const doc = new Doc();
    doc.edit('d', () => {
      const a = Array.from({ length: n }, (_, i) => doc.addAtom(300 + i * 12.47, i % 2 ? 92.8 : 100, 6));
      for (let i = 1; i < n; i++) doc.addBond(a[i - 1].id, a[i].id, 1);
      for (const [from, to, label] of brackets) {
        const [l, r] = bracketsAround({ x1: 300 + from * 12.47 - 6.2, y1: 84, x2: 300 + to * 12.47 + 6.2, y2: 108 }, 'square');
        doc.addShape(l);
        doc.addShape({ ...r, repeat: label });
      }
    });
    return doc;
  };
  it('is said to be kept by a CDXML file, not by a MOL file, which has none either', () => {
    const inside = chain(6, [[1, 4, '2'], [2, 3, 'n']]);
    for (const write of [writeMrvFile, writeKetFile]) {
      const notes = (write(inside).notes ?? []).join(' ');
      expect(notes).toMatch(/1 repeat unit written without its brackets and label/);
      expect(notes).toMatch(/CDXML file keeps it/);
      expect(notes).not.toMatch(/a MOL or CDXML file/);
    }
  });
  it('a polymer\'s brackets are drawn though the atom after it is extremely far off', () => {
    const ket = JSON.parse(writeKetFile(chain(3, [[1, 1, 'n']])).text) as Record<string, { atoms?: { location: number[] }[] }>;
    Object.values(ket).find((m) => m.atoms)!.atoms![2].location[0] = 1e20;
    const { doc } = sceneToDoc(readScene('ket', JSON.stringify(ket))!, ACS_1996, null, { fromFile: true });
    expect([...doc.shapes.values()].filter((s) => s.kind === 'bracket').map((s) => s.repeat ?? '').sort()).toEqual(['', 'n']);
  });
  it('and numbered groups one inside another are said to be drawn out', () => {
    const nested = chain(6, [[1, 4, '2'], [2, 3, '3']]);
    for (const write of [writeMrvFile, writeKetFile]) expect((write(nested).notes ?? []).join(' ')).toMatch(/one inside another, drawn out in full/);
  });
  it('a label a Ketcher or Marvin file has no room for is still in a MOL file', () => {
    expect((writeMrvFile(chain(4, [[1, 2, 'n'.repeat(41)]])).notes ?? []).join(' ')).toMatch(/up to 40 characters.*a MOL or CDXML file keeps it/);
    expect((writeKetFile(chain(4, [[1, 2, 'n+1']])).notes ?? []).join(' ')).toMatch(/only one letter for it; a MOL or CDXML file keeps it/);
  });
});
