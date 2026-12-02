// @vitest-environment jsdom
//
// Edits made in Chemweave to a CDXML file that was opened, saved again (coordination issue 213):
// label justification and raised or lowered characters, a curve's other control points, and text
// added to a shape. CDXML is written by hand here after the public CDXML specification; the
// chemistry is textbook (ethanol). The maintainer asked for open, edit in the model, save, reopen.

import { describe, it, expect } from 'vitest';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { Doc } from '../src/model';

const HEAD = '<?xml version="1.0" encoding="UTF-8" ?><!DOCTYPE CDXML SYSTEM "http://www.camsoft.com/xml/cdxml.dtd"><CDXML BoundingBox="0 0 200 100" LineWidth="0.6" BoldWidth="2" BondLength="14.4" LabelFont="3" LabelSize="10" LabelFace="96" CaptionFont="3" CaptionSize="10"><colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/></colortable><fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><page id="1" BoundingBox="0 0 200 100" HeightPages="1" WidthPages="1">';
const TAIL = '</page></CDXML>';
const cdxml = (body: string) => HEAD + body + TAIL;

/** Ethanol with the oxygen drawn as an OH label (attributes of its text are given by the test). */
const ethanol = (tAttrs = 'LabelJustification="Left" LabelAlignment="Left"', runs = '<s font="3" size="10" color="0" face="96">OH</s>') =>
  cdxml(`<fragment id="2"><n id="3" p="50 50"/><n id="4" p="62 57"/><n id="5" p="74 50" Element="8" NumHydrogens="1"><t id="6" p="70 54" BoundingBox="70 46 86 54" ${tAttrs}>${runs}</t></n><b id="7" B="3" E="4"/><b id="8" B="4" E="5"/></fragment>`);

/** The same chain ending in a typed label OMe on the oxygen (a label of the file's own). */
const ome = (face = '96') => ethanol('LabelJustification="Left" LabelAlignment="Left"', `<s font="3" size="10" color="0" face="${face}">OMe</s>`).replace('Element="8" NumHydrogens="1"', 'Element="8" NumHydrogens="0"');

const open = (x: string) => readCdxml(x).doc;
const save = (d: Doc) => writeCdxml(d, { name: 't.cdxml' });
const xmlOf = (s: string) => new DOMParser().parseFromString(s.replace(/<!DOCTYPE[^>]*>/, ''), 'application/xml');
const label = (d: Doc) => [...d.atoms.values()].find((a) => a.label !== null || a.z === 8)!;
const labelT = (s: string) => xmlOf(s).getElementsByTagName('n')[2].getElementsByTagName('t')[0];
const faces = (t: Element) => [...t.getElementsByTagName('s')].map((e) => `${e.textContent}:${e.getAttribute('face')}`);
/** The face bits of the run that holds `text` (CDX SDK: 32 subscript, 64 superscript, 96 formula). */
const faceOfRun = (t: Element, text: string) => Number([...t.getElementsByTagName('s')].find((e) => e.textContent === text)?.getAttribute('face'));
const viaCdx = (s: string) => cdxToCdxml(cdxmlToCdx(s));

describe('label justification and raised or lowered characters of an opened file (issue 213, item 1)', () => {
  it('a label turned to run the other way is written with its new justification', () => {
    const d = open(ethanol());
    const a = label(d);
    // (the model's 'left' is a label that runs to the left of its atom: HO, right-justified in the file)
    d.bulk(() => d.updateAtom(a.id, { just: 'left' }));
    const t = labelT(save(d));
    expect(t.textContent).toBe('HO');
    expect(t.getAttribute('LabelJustification')).toBe('Right');
    expect(labelT(save(open(save(d)))).getAttribute('LabelJustification')).toBe('Right');
  });
  it('a label typed again with a raised character is written raised', () => {
    const d = open(ethanol());
    const a = label(d);
    d.bulk(() => d.updateAtom(a.id, { label: 'OMe', labelMarks: '.^.' }));
    const t = labelT(save(d));
    expect(faceOfRun(t, 'M') & 64).toBe(64);
  });
  it('a character of an unchanged label raised by hand is written raised', () => {
    const d = open(ome());
    expect(label(d).label).toBe('OMe');
    d.bulk(() => d.updateAtom(label(d).id, { labelMarks: '.^.' }));
    const t = labelT(save(d));
    expect(faceOfRun(t, 'M') & 96).toBe(64);
    // and it is read back raised
    expect(label(open(save(d))).labelMarks?.[1]).toBe('^');
  });
  it('a character lowered by hand is written lowered', () => {
    const d = open(ome());
    d.bulk(() => d.updateAtom(label(d).id, { labelMarks: '_..' }));
    expect(faceOfRun(labelT(save(d)), 'O') & 96).toBe(32);
  });
  it('a raised mark taken off again is written as it was', () => {
    const d = open(ethanol('LabelJustification="Left"', '<s font="3" size="10" color="0" face="96">O</s><s font="3" size="10" color="0" face="64">M</s><s font="3" size="10" color="0" face="96">e</s>').replace('Element="8" NumHydrogens="1"', 'Element="8" NumHydrogens="0"'));
    expect(label(d).labelMarks?.[1]).toBe('^');
    d.bulk(() => d.updateAtom(label(d).id, { labelMarks: undefined }));
    const t = labelT(save(d));
    expect(faceOfRun(t, 'M')).toBe(96);
  });
  it('hostile: an unknown justification value is read without failing and saved', () => {
    const d = open(ethanol('LabelJustification="Sideways" LabelAlignment="Diagonal" Justification="Wobble"'));
    d.bulk(() => d.updateAtom(label(d).id, { just: 'left' }));
    const t = labelT(save(d));
    // (a value that means nothing is read as nothing, and the label is written with values that do)
    expect(['Left', 'Right', 'Center']).toContain(t.getAttribute('LabelJustification'));
    expect(['Left', 'Right', 'Center', 'Above', 'Below']).toContain(t.getAttribute('LabelAlignment'));
    expect(t.textContent).toBe('HO');
  });
  it('hostile: a label text with no attributes and no runs is saved', () => {
    const d = open(ethanol('', ''));
    d.bulk(() => d.updateAtom(label(d).id, { just: 'left', labelMarks: '^' }));
    const xml = save(d);
    expect(xmlOf(xml).getElementsByTagName('parsererror').length).toBe(0);
    expect(labelT(xml).getAttribute('BoundingBox')).not.toMatch(/Infinity|NaN/);
    expect(() => open(viaCdx(xml))).not.toThrow();
  });
  it('through CDX too', () => {
    const d = open(ethanol());
    d.bulk(() => d.updateAtom(label(d).id, { just: 'right', labelMarks: '.^' }));
    const back = open(viaCdx(save(d)));
    expect(label(back).labelMarks).toBe('.^');
  });
});

const caption = (attrs = '', runs = '<s font="3" size="10" color="0" face="0">Ethanol</s>') =>
  cdxml(`<t id="2" p="20 80" BoundingBox="20 72 60 82" ${attrs}>${runs}</t>`);

describe('caption justification and face of an opened file (issue 213, item 1)', () => {
  const cap = (d: Doc) => [...d.captions.values()][0];
  it('justification changed is written', () => {
    const d = open(caption('Justification="Left"'));
    d.bulk(() => d.updateCaption(cap(d).id, { justify: 'right' }));
    expect(xmlOf(save(d)).getElementsByTagName('t')[0].getAttribute('Justification')).toBe('Right');
    expect(cap(open(save(d))).justify).toBe('right');
  });
  it('a superscript added to text is written', () => {
    const d = open(caption());
    d.bulk(() => d.updateCaption(cap(d).id, { runs: [{ text: 'Eth' }, { text: 'anol', sup: true }] }));
    const t = xmlOf(save(d)).getElementsByTagName('t')[0];
    expect(faceOfRun(t, 'anol') & 96).toBe(64);
    expect(cap(open(save(d))).runs.some((r) => r.sup)).toBe(true);
  });
  it('a subscript added to the first run is written', () => {
    const d = open(caption());
    d.bulk(() => d.updateCaption(cap(d).id, { runs: [{ text: 'Ethanol', sub: true }] }));
    expect(cap(open(save(d))).runs[0].sub).toBe(true);
  });
  it('hostile: unknown justification and empty text', () => {
    const d = open(caption('Justification="Zigzag" CaptionJustification="Q"', '<s font="3" size="10" color="0" face="0">x</s>'));
    expect(() => save(d)).not.toThrow();
    d.bulk(() => d.updateCaption(cap(d).id, { justify: 'center', runs: [{ text: '' }] }));
    const t = xmlOf(save(d)).getElementsByTagName('t')[0];
    expect(t.getAttribute('Justification')).toBe('Center');
    expect(t.textContent).toBe('');
    expect(() => open(save(d))).not.toThrow();
  });
  it('through CDX', () => {
    const d = open(caption());
    d.bulk(() => d.updateCaption(cap(d).id, { justify: 'center', runs: [{ text: 'x' }, { text: '2', sup: true }] }));
    const back = open(viaCdx(save(d)));
    expect(cap(back).justify).toBe('center');
    expect(cap(back).runs.some((r) => r.sup)).toBe(true);
  });
});

/** A freehand curve through three points (two cubic segments), after the CurvePoints rule of the CDXML spec: a handle in, the point, a handle out. */
const CURVE = '<curve id="2" BoundingBox="10 40 70 60" CurvePoints="10 50 10 50 20 40 30 40 40 50 50 60 60 60 70 50 70 50" CurveType="0" color="1"/>';
const shapeOf = (d: Doc) => [...d.shapes.values()][0];
const curvePoints = (s: string) => (xmlOf(s).getElementsByTagName('curve')[0]?.getAttribute('CurvePoints') ?? '').trim().split(/\s+/).map(Number);

describe('a curve edited in an opened file (issue 213, item 2)', () => {
  it('reads as one shape with two segments', () => {
    expect(shapeOf(open(cdxml(CURVE))).geo?.startsWith('pen:')).toBe(true);
  });
  it('an unchanged curve is left exactly as the file had it', () => {
    expect(curvePoints(save(open(cdxml(CURVE))))).toEqual([10, 50, 10, 50, 20, 40, 30, 40, 40, 50, 50, 60, 60, 60, 70, 50, 70, 50]);
  });
  it('a handle of the second segment moved is written', () => {
    const d = open(cdxml(CURVE));
    const s = shapeOf(d);
    // the sixth number pair (the handle in before the last point) goes from (60,60) to (60,45), in the shape's own units
    const n = s.geo!.slice(4).split(',').map(Number);
    n[11] = Math.round(((45 - 40) / 20) * 10000);
    d.bulk(() => d.updateShape(s.id, { geo: 'pen:' + n.join(',') }));
    expect(curvePoints(save(d))[13]).toBeCloseTo(45, 1);
    const back = shapeOf(open(save(d)));
    expect(back.geo).toBe('pen:' + n.join(','));
  });
  it('a middle point moved with its handles is written', () => {
    const d = open(cdxml(CURVE));
    const s = shapeOf(d);
    const n = s.geo!.slice(4).split(',').map(Number);
    n[7] = 7500; // the middle point's y
    d.bulk(() => d.updateShape(s.id, { geo: 'pen:' + n.join(',') }));
    expect(curvePoints(save(d))[9]).toBeCloseTo(55, 1);
  });
  it('through CDX', () => {
    const d = open(cdxml(CURVE));
    const s = shapeOf(d);
    const n = s.geo!.slice(4).split(',').map(Number);
    n[11] = 2500;
    d.bulk(() => d.updateShape(s.id, { geo: 'pen:' + n.join(',') }));
    expect(shapeOf(open(viaCdx(save(d)))).geo).toBe('pen:' + n.join(','));
  });
  it('hostile: a curve with too few or odd points and a missing type is saved', () => {
    const bad = cdxml('<curve id="2" CurvePoints="1 2 3"/><curve id="3" CurvePoints=""/><curve id="4" BoundingBox="0 0 1 1" CurvePoints="1 2 3 4 5 6 7 8 9 10"/>');
    const d = open(bad);
    const xml = save(d);
    expect(xmlOf(xml).getElementsByTagName('parsererror').length).toBe(0);
    expect(xml).not.toMatch(/Infinity|NaN/);
  });
  it('hostile: a changed curve with an empty shape string does not fail', () => {
    const d = open(cdxml(CURVE));
    d.bulk(() => d.updateShape(shapeOf(d).id, { geo: 'pen:' }));
    expect(save(d)).not.toMatch(/Infinity|NaN/);
  });
});

/** A closed curve (an ellipse-like loop of four points) and a plain rectangle graphic, neither with any text. */
const LOOP = '<curve id="2" BoundingBox="20 20 60 50" CurvePoints="40 20 40 20 55 20 60 30 60 35 60 45 40 50 40 50 25 50 20 40 20 35 20 25 40 20 40 20 40 20" CurveType="1" Closed="yes" color="1"/>';
const RECT = '<graphic id="2" BoundingBox="20 20 80 60" GraphicType="Rectangle" RectangleType="Plain" color="1"/>';
const allText = (s: string) => [...xmlOf(s).getElementsByTagName('s')].map((e) => e.textContent).join('|');

describe('text added to a shape of an opened file (issue 213, item 3)', () => {
  it('a closed curve given text is written with the text', () => {
    const d = open(cdxml(LOOP));
    const s = shapeOf(d);
    expect(s.kind).toBe('geo');
    d.bulk(() => d.updateShape(s.id, { text: { runs: [{ text: 'Ethanol' }] } }));
    expect(allText(save(d))).toContain('Ethanol');
    expect(shapeOf(open(save(d))).text?.runs.map((r) => r.text).join('')).toBe('Ethanol');
    // the plain curve it replaced is gone, so the shape is drawn once
    expect(xmlOf(save(d)).getElementsByTagName('curve').length).toBe(1);
  });
  it('a freehand curve given text is written with the text', () => {
    const d = open(cdxml(CURVE));
    d.bulk(() => d.updateShape(shapeOf(d).id, { text: { runs: [{ text: 'Ethanol' }] } }));
    expect(allText(save(d))).toContain('Ethanol');
  });
  it('hostile: text of nothing but a line break, or an empty run list, is written without failing', () => {
    for (const text of [{ runs: [{ text: '' }] }, { runs: [] as { text: string }[] }, { runs: [{ text: '\n' }] }]) {
      const d = open(cdxml(LOOP));
      d.bulk(() => d.updateShape(shapeOf(d).id, { text }));
      const xml = save(d);
      expect(xml).not.toMatch(/Infinity|NaN/);
      // (nothing typed: the shape comes back with no text)
      expect(shapeOf(open(xml)).text?.runs.some((r) => r.text.trim())).toBeFalsy();
    }
  });
  it('a rectangle given text by code (the editor only types into design shapes) is saved still as a rectangle', () => {
    const d = open(cdxml(RECT));
    d.bulk(() => d.updateShape(shapeOf(d).id, { text: { runs: [{ text: 'Ethanol' }] } }));
    const back = open(save(d));
    expect(shapeOf(back).kind).toBe('rect');
    expect(xmlOf(save(d)).getElementsByTagName('graphic')[0].getAttribute('GraphicType')).toBe('Rectangle');
  });
  it('a design shape written by this program with no text is given text', () => {
    const d0 = new Doc();
    d0.bulk(() => d0.addShape({ kind: 'geo', geo: 'roundRect', x1: 10, y1: 10, x2: 70, y2: 40, filled: false }));
    const once = open(save(d0));
    expect(shapeOf(once).kind).toBe('geo');
    expect(shapeOf(once).text).toBeUndefined();
    once.bulk(() => once.updateShape(shapeOf(once).id, { text: { runs: [{ text: 'Ethanol' }] } }));
    expect(allText(save(once))).toContain('Ethanol');
    expect(shapeOf(open(save(once))).text?.runs[0].text).toBe('Ethanol');
  });
  it('through CDX', () => {
    const d = open(cdxml(LOOP));
    d.bulk(() => d.updateShape(shapeOf(d).id, { text: { runs: [{ text: 'Ethanol' }] } }));
    expect(allText(viaCdx(save(d)))).toContain('Ethanol');
  });
});

describe('a CDX file opened, edited and saved as CDX keeps the same edits (issue 213, sibling path)', () => {
  const openCdx = (x: string) => open(viaCdx(x));
  const saveCdx = (d: Doc) => open(viaCdx(writeCdxml(d, { name: 't.cdx', cdx: true })));
  it('label marks and direction', () => {
    const d = openCdx(ome());
    d.bulk(() => d.updateAtom(label(d).id, { labelMarks: '.^.', just: 'left' }));
    const back = saveCdx(d);
    expect(label(back).labelMarks?.[1]).toBe('^');
  });
  it('caption justification and superscript', () => {
    const d = openCdx(caption('Justification="Left"'));
    const c = [...d.captions.values()][0];
    d.bulk(() => d.updateCaption(c.id, { justify: 'right', runs: [{ text: 'Eth' }, { text: 'anol', sup: true }] }));
    const back = [...saveCdx(d).captions.values()][0];
    expect(back.justify).toBe('right');
    expect(back.runs.some((r) => r.sup)).toBe(true);
  });
  it('a curve handle and text added to a closed curve', () => {
    const d = openCdx(cdxml(CURVE));
    const n = shapeOf(d).geo!.slice(4).split(',').map(Number);
    n[11] = 2500;
    d.bulk(() => d.updateShape(shapeOf(d).id, { geo: 'pen:' + n.join(',') }));
    expect(shapeOf(saveCdx(d)).geo).toBe('pen:' + n.join(','));
    const e = openCdx(cdxml(LOOP));
    e.bulk(() => e.updateShape(shapeOf(e).id, { text: { runs: [{ text: 'Ethanol' }] } }));
    expect(shapeOf(saveCdx(e)).text?.runs.map((r) => r.text).join('')).toBe('Ethanol');
  });
});

describe('a closed curve edited in an opened file (issue 213, item 2)', () => {
  it('a handle moved is written and read back', () => {
    const d = open(cdxml(LOOP));
    const s = shapeOf(d);
    const n = s.geo!.slice(5).split(',').map(Number);
    n[5] = 9000; // the second segment's second handle, y
    d.bulk(() => d.updateShape(s.id, { geo: 'path:' + n.join(',') }));
    const before = curvePoints(save(open(cdxml(LOOP))));
    const after = curvePoints(save(d));
    expect(after).not.toEqual(before);
    expect(shapeOf(open(save(d))).geo).toBe('path:' + n.join(','));
  });
  it('a segment added is written', () => {
    const d = open(cdxml(LOOP));
    const s = shapeOf(d);
    const n = s.geo!.slice(5).split(',').map(Number);
    n.push(5000, 0, 2500, 0, 0, 0); // one more segment back round
    d.bulk(() => d.updateShape(s.id, { geo: 'path:' + n.join(',') }));
    expect(() => open(save(d))).not.toThrow();
  });
});

describe('a curved arrow edited in an opened file (issue 213, sibling of item 2)', () => {
  const ARROW = CURVE.replace('CurveType="0"', 'CurveType="8"');
  it('a bend moved is written', () => {
    const d = open(cdxml(ARROW));
    const r = [...d.arrows.values()][0];
    expect(r.bez?.length).toBeGreaterThan(1);
    const bez = r.bez!.map((p, i) => (i === 3 ? { ...p, y: p.y + 5 } : p));
    const before = curvePoints(save(open(cdxml(ARROW))));
    d.bulk(() => d.updateArrow(r.id, { bez }));
    expect(curvePoints(save(d))).not.toEqual(before);
  });
});

describe('a label changed in place keeps what the file wrote (issue 213, review fixes)', () => {
  const MULTI = '<s font="3" size="10" color="1" face="96">O</s><s font="4" size="9" color="1" face="96">Me</s>';
  const withFonts = (x: string) => x.replace('<font id="3" charset="iso-8859-1" name="Arial"/>', '<font id="3" charset="iso-8859-1" name="Arial"/><font id="4" charset="iso-8859-1" name="Times New Roman"/>');
  const fixture = (runs: string, extra = '') => withFonts(ethanol('LabelJustification="Left" LabelAlignment="Left"', runs).replace('Element="8" NumHydrogens="1"', `Element="8" NumHydrogens="0"${extra}`));

  it('keeps each run\'s font, size and colour, the text\'s id, and adds no NeedsClean', () => {
    const d = open(fixture(MULTI));
    d.bulk(() => d.updateAtom(label(d).id, { labelMarks: '.^.' }));
    const x = xmlOf(save(d));
    const t = x.getElementsByTagName('n')[2].getElementsByTagName('t')[0];
    const runs = [...t.getElementsByTagName('s')].map((e) => `${e.textContent}:${e.getAttribute('font')}:${e.getAttribute('size')}:${e.getAttribute('color')}:${e.getAttribute('face')}`);
    expect(runs).toEqual(['O:3:10:1:96', 'M:4:9:1:64', 'e:4:9:1:96']);
    expect(t.getAttribute('id')).toBe('6');
    expect(x.getElementsByTagName('n')[2].hasAttribute('NeedsClean')).toBe(false);
  });
  it('a nickname that moved and was marked moves its inner fragment too', () => {
    const body = '<fragment id="2"><n id="3" p="50 50"/><n id="4" p="62 57"/><n id="5" p="74 50" NodeType="Nickname" GenericNickname="OMe"><fragment id="20"><n id="21" p="74 50" Element="8"/><n id="22" p="84 50"/><n id="23" p="62 57" NodeType="ExternalConnectionPoint"/><b id="24" B="21" E="22"/><b id="25" B="23" E="21"/></fragment><t id="6" p="70 54" BoundingBox="70 46 86 54" LabelJustification="Left"><s font="3" size="10" color="0" face="96">OMe</s></t></n><b id="7" B="3" E="4"/><b id="8" B="4" E="5"/></fragment>';
    const d = open(cdxml(body));
    const a = label(d);
    expect(a.label).toBe('OMe');
    d.bulk(() => d.updateAtom(a.id, { x: a.x + 6, y: a.y + 3, labelMarks: '.^.' }));
    const x = xmlOf(save(d));
    const node = x.getElementsByTagName('n')[2];
    const inner = node.getElementsByTagName('fragment')[0];
    expect(inner).toBeTruthy();
    const first = inner.getElementsByTagName('n')[0].getAttribute('p')!.split(/\s+/).map(Number);
    expect(first[0]).toBeCloseTo(80, 1);
    expect(first[1]).toBeCloseTo(53, 1);
    expect(faceOfRun(node.getElementsByTagName('t')[0], 'M') & 96).toBe(64);
  });
  it('a CO2 label with a separate charge run keeps that run as the file wrote it', () => {
    const runs = '<s font="3" size="10" color="0" face="96">CO2</s><s font="3" size="10" color="0" face="96">\u2212</s>';
    const d = open(fixture(runs, ' Charge="-1"'));
    d.bulk(() => d.updateAtom(label(d).id, { labelMarks: '^..' }));
    const t = xmlOf(save(d)).getElementsByTagName('n')[2].getElementsByTagName('t')[0];
    const list = [...t.getElementsByTagName('s')].map((e) => e.textContent);
    expect(list[list.length - 1]).toBe('\u2212');
    expect(t.textContent).toBe('CO2\u2212');
    expect(faceOfRun(t, 'C') & 96).toBe(64);
  });
  it('a label typed here running left, with a raised character, is turned and the mark goes with its character', () => {
    const d = open(fixture('<s font="3" size="10" color="0" face="96">OMe</s>'));
    d.bulk(() => d.updateAtom(label(d).id, { just: 'left', labelMarks: '.^.', fileLabel: undefined }));
    const t = labelT(save(d));
    expect(t.textContent).toBe('MeO');
    expect(faceOfRun(t, 'M') & 96).toBe(64);
    expect(faceOfRun(t, 'eO') & 96).toBe(96);
  });
  it('a label with every character raised or lowered has a finite box', () => {
    for (const marks of ['^^^', '___', '^^^^^^^^^']) {
      const d = open(fixture('<s font="3" size="10" color="0" face="96">OMe</s>'));
      d.bulk(() => d.updateAtom(label(d).id, { labelMarks: marks }));
      const xml = save(d);
      expect(labelT(xml).getAttribute('BoundingBox')).not.toMatch(/Infinity|NaN/);
      const [x1, y1, x2, y2] = labelT(xml).getAttribute('BoundingBox')!.split(/\s+/).map(Number);
      expect(y2).toBeGreaterThan(y1);
      expect(x2).toBeGreaterThan(x1);
      expect(() => open(viaCdx(xml))).not.toThrow();
    }
  });
  it('a recoloured label has its colour in the runs too', () => {
    const d = open(fixture(MULTI));
    d.bulk(() => d.updateAtom(label(d).id, { color: '#cc0000' }));
    const x = xmlOf(save(d));
    const node = x.getElementsByTagName('n')[2];
    const nodeColor = node.getAttribute('color');
    expect(nodeColor).toBeTruthy();
    expect(nodeColor).not.toBe('1');
    for (const r of node.getElementsByTagName('s')) expect(r.getAttribute('color')).toBe(nodeColor);
    // and the run's own font and size stay
    expect(node.getElementsByTagName('s')[1].getAttribute('font')).toBe('4');
  });
  it('marks that mean the same are no change: padding, and supDigits undefined or false', () => {
    const d = open(fixture('<s font="3" size="10" color="0" face="96">OMe</s>'));
    d.bulk(() => d.updateAtom(label(d).id, { labelMarks: '.^.' }));
    const first = save(d);
    const again = open(first);
    expect(label(again).labelMarks?.slice(0, 2)).toBe('.^');
    again.bulk(() => again.updateAtom(label(again).id, { labelMarks: '.^', supDigits: undefined }));
    const t = (x: string) => new XMLSerializer().serializeToString(labelT(x));
    expect(t(save(again))).toBe(t(first));
    // and padding with plain marks, or supDigits false for undefined, leaves the runs alone
    again.bulk(() => again.updateAtom(label(again).id, { labelMarks: '.^....', supDigits: false }));
    expect(t(save(again))).toBe(t(first));
  });
  it('bold, italic and underline set on single characters are written', () => {
    const d = open(fixture('<s font="3" size="10" color="0" face="96">OMe</s>'));
    // (label-marks.ts: "/" italic; the table's other letters are read by readMark)
    d.bulk(() => d.updateAtom(label(d).id, { labelMarks: '.' + '/' + '.' }));
    const t = labelT(save(d));
    expect(faceOfRun(t, 'M') & 2).toBe(2);
    expect(faceOfRun(t, 'O') & 2).toBe(0);
  });
});
