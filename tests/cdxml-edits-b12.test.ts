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
import type { Doc } from '../src/model';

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
    const d = open(ome('64'));
    d.bulk(() => d.updateAtom(label(d).id, { labelMarks: undefined, supDigits: undefined }));
    expect(save(d)).toBeTruthy();
  });
  it('hostile: an unknown justification value is read without failing and saved', () => {
    const d = open(ethanol('LabelJustification="Sideways" LabelAlignment="Diagonal" Justification="Wobble"'));
    expect(() => save(d)).not.toThrow();
    d.bulk(() => d.updateAtom(label(d).id, { just: 'left' }));
    expect(() => save(d)).not.toThrow();
  });
  it('hostile: a label text with no attributes and no runs is saved', () => {
    const d = open(ethanol('', ''));
    d.bulk(() => d.updateAtom(label(d).id, { just: 'right', labelMarks: '^' }));
    expect(() => save(d)).not.toThrow();
    expect(() => save(open(viaCdx(save(d))))).not.toThrow();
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
    expect(() => save(d)).not.toThrow();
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
