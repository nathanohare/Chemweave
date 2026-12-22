// @vitest-environment jsdom
// Chairs saved as drawn (#1629), the outside review of #1550: a chair without depths keeps its
// configuration at every angle, size and flip; Chem4Word's CML keeps which atoms were turned in 3-D and
// reads a long marked chain without looking its structure up for every bond; and fused chairs whose
// depths another program dropped are noted when the file opens.
// trans-Decalin is (4ar,8ar)-decahydronaphthalene (PubChem CID 7044 is decalin, its fusion carbons the
// two stereocentres); adamantane (PubChem CID 9238) has no stereocentre.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { flatten } from '../src/editor/perspective';
import { readCdxml, UNREAD_SHAPE_NOTE } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { readCml, writeCml } from '../src/io/cml';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const place = (doc: Doc, id: string, x = 200): void => { doc.bulk(() => placeTemplate(doc, templateById(id)!, freePlacement({ x, y: 200 }, doc.style.bondLength))); };
const drawn = (id: string): Doc => { const doc = new Doc(); place(doc, id); return doc; };
const fromCml = (text: string): Doc => {
  const c = readCml(text)!, d = new Doc();
  d.restoreContents(c);
  const b = c.bonds[0], p = d.atoms.get(b.a1)!, q = d.atoms.get(b.a2)!;
  d.style = { ...d.style, bondLength: Math.hypot(p.x - q.x, p.y - q.y) };
  return d;
};
const turned = (doc: Doc, deg: number, k = 1, flip = false): void => doc.edit('Turn', () => {
  const t = (deg * Math.PI) / 180, m = flip ? -1 : 1;
  for (const a of [...doc.atoms.values()]) {
    const x = a.x - 200, y = a.y - 200;
    doc.updateAtom(a.id, { x: 200 + m * k * (x * Math.cos(t) - y * Math.sin(t)), y: 200 + k * (x * Math.sin(t) + y * Math.cos(t)), s: k });
  }
});
const plain = (doc: Doc) => [...doc.bonds.values()].every((b) => b.display === 'solid');

describe('a chair without depths', () => {
  it('opens as it was saved at every angle, size and flip', () => {
    const wrong: string[] = [];
    for (const id of ['b-glc-chair', 'a-glc-chair']) for (let deg = 0; deg < 360; deg += 15) for (const k of [1, 0.75, 1.3]) for (const flip of [false, true]) {
      const doc = drawn(id);
      doc.edit('Flatten', () => { flatten(doc, [...doc.atoms.keys()]); });
      turned(doc, deg, k, flip);
      const was = smilesOf(doc), xml = writeCdxml(doc);
      for (const [f, back] of [['cdxml', readCdxml(xml).doc], ['cdx', readCdxml(cdxToCdxml(cdxmlToCdx(xml))).doc], ['cml', fromCml(writeCml(doc.contents(), 'g'))]] as const) {
        if (smilesOf(back) !== was) wrong.push(`${id} ${deg} x${k}${flip ? ' flipped' : ''} ${f}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60000);

  it('opens as it was saved where the reading changes, about 97.5 and 277.5 degrees', () => {
    const wrong: string[] = [];
    for (const start of [82, 97, 262, 277]) for (let i = 0; i <= 10; i++) for (const k of [1, 0.75, 1.3]) for (const flip of [false, true]) {
      const deg = start + i / 10, doc = drawn('b-glc-chair');
      doc.edit('Flatten', () => { flatten(doc, [...doc.atoms.keys()]); });
      turned(doc, deg, k, flip);
      const was = smilesOf(doc);
      for (const [f, back] of [['cdxml', readCdxml(writeCdxml(doc)).doc], ['cml', fromCml(writeCml(doc.contents(), 'g'))]] as const) {
        if (smilesOf(back) !== was) wrong.push(`${deg} x${k}${flip ? ' flipped' : ''} ${f}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60000);

  it('keeps its configuration in Chem4Word\'s CML beside a structure with depths', () => {
    for (const other of ['trans-decalin', 'b-glc-chair']) {
      const doc = drawn('b-glc-chair');
      doc.edit('Flatten', () => { flatten(doc, [...doc.atoms.keys()]); });
      turned(doc, 90);
      place(doc, other, 500);
      const back = fromCml(writeCml(doc.contents(), 'g'));
      expect(smilesOf(back), other).toBe(smilesOf(doc));
      expect(plain(back)).toBe(true);
    }
  });
});

describe('Chem4Word\'s CML of rings drawn in perspective', () => {
  it('gives no configuration to a ring turned in 3-D whose drawing gave none', () => {
    const doc = drawn('b-glc-chair');
    place(doc, 'trans-decalin', 330);
    const [glc, dec] = [[...doc.atoms.values()].filter((a) => a.x < 265), [...doc.atoms.values()].filter((a) => a.x >= 265)];
    const o = glc.find((a) => a.z === 8 && doc.degree(a.id) === 1)!, c = dec.find((a) => doc.degree(a.id) === 2)!;
    doc.edit('Join', () => {
      doc.addBond(o.id, c.id, 1);
      // (as Turn in 3-D leaves them: a depth and a place in 3-D, the reader at −z)
      for (const a of dec) doc.updateAtom(a.id, { xyz: [a.x, a.y, -a.depth!] });
    });
    const back = fromCml(writeCml(doc.contents(), 'g'));
    expect(smilesOf(back)).toBe(smilesOf(doc));
    expect([...back.atoms.values()].filter((a) => a.xyz)).toHaveLength(dec.length);
  });

  it('looks each structure up a few times, not once for every marked bond', () => {
    const n = 600;
    const atoms = Array.from({ length: n }, (_, i) => `<cml:atom id="a${i}" elementType="C" x2="${i * 1.5}" y2="${i % 2}"${i ? '' : ' c4w:depth="0.5"'}/>`).join('');
    const bonds = Array.from({ length: n - 1 }, (_, i) => `<cml:bond id="b${i}" atomRefs2="a${i} a${i + 1}" order="S" c4w:display="solid" c4w:shapeWedge="W"/>`).join('');
    const one = writeCml(drawn('b-glc-chair').contents(), 'g');
    const text = one.replace(/<cml:atomArray>[\s\S]*<\/cml:bondArray>/, `<cml:atomArray>${atoms}</cml:atomArray><cml:bondArray>${bonds}</cml:bondArray>`);
    expect(text).toContain('id="a599"');
    const look = vi.spyOn(Doc.prototype, 'fragmentOf');
    try { expect(readCml(text)!.atoms).toHaveLength(n); expect(look.mock.calls.length).toBeLessThan(50); } finally { look.mockRestore(); }
  });
});

describe('a file whose fused chairs lost their depths', () => {
  const stripped = (doc: Doc) => writeCdxml(doc).replace(/<objecttag\b[^>]*Name="Chem Illustrator[^>]*\/>/g, '');
  it('is noted when it opens, and only where a stereocentre can\'t be read', () => {
    const has = (xml: string) => (readCdxml(xml).stats.notes ?? []).includes(UNREAD_SHAPE_NOTE);
    expect(stripped(drawn('trans-decalin'))).not.toContain('objecttag');
    expect(has(stripped(drawn('trans-decalin')))).toBe(true);
    expect(has(writeCdxml(drawn('trans-decalin')))).toBe(false);
    expect(has(stripped(drawn('adamantane-3d')))).toBe(false);
    expect(has(stripped(drawn('b-glc-chair')))).toBe(false);
  });
});
