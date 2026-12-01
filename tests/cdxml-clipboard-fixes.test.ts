// @vitest-environment jsdom
//
// Small CDXML, print-record and clipboard fixes (coordinators #297): CDXML with a comment before
// <CDXML>, ChemDraw text edits on sub/superscript labels, damaged table cells, page tags in a
// grouped object, a contracted group's label as written, a very large custom page, and the
// browser paste order for an SVG that carries a drawing.

import { afterEach, describe, expect, it } from 'vitest';
import { startsAsCdxml } from '../src/io/cdxml-sniff';
import { readCdxml, remark, hoistOwnTags, GROUP_TAG } from '../src/io/cdxml';
import { macPrintInfo, paperOf } from '../src/io/cdxml-print';
import { writeCdxml } from '../src/io/cdxml-write';
import { svgWithDrawing } from '../src/io/picture-drawing';
import { readWebClipboard, forgetCopy } from '../src/io/clipboard';
import { Doc } from '../src/model';

describe('telling CDXML text', () => {
  it('takes a comment or processing instruction before <CDXML>', () => {
    expect(startsAsCdxml('<?xml version="1.0"?><!-- made elsewhere --><!DOCTYPE CDXML SYSTEM "x.dtd"><CDXML>')).toBe(true);
    expect(startsAsCdxml('<?xml version="1.0"?>\n<?xml-stylesheet href="a"?>\n<!DOCTYPE CDXML>\n<!-- a -->\n<CDXML BondLength="14.4">')).toBe(true);
    expect(startsAsCdxml('  <CDXML/>')).toBe(true);
    expect(startsAsCdxml('<?xml version="1.0"?><svg/>')).toBe(false);
    expect(startsAsCdxml('<!-- never closed <CDXML>')).toBe(false);
    expect(startsAsCdxml('<CDXMLX>')).toBe(false);
  });
});

describe('a ChemDraw text edit on a label with sub- and superscripts', () => {
  it('takes the whole mark when the change runs into or out of it', () => {
    expect(remark('σ_{2s}', 'σ2s', 'π2p')).toBe('π2p');
    expect(remark('H_{2}O', 'H2O', 'CO')).toBe('CO');
    // a change inside the mark keeps it, and letters added after it go after it
    expect(remark('H_{2}O', 'H2O', 'H3O')).toBe('H_{3}O');
    expect(remark('Li_{2}', 'Li2', 'Li2+')).toBe('Li_{2}+');
  });
});

const cdxml = (body: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">${body}</page></CDXML>`;

describe('damaged and grouped CDXML', () => {
  it('skips a table cell whose box is not numbers instead of failing the file', () => {
    const table = '<table id="5" BoundingBox="0 0 100 40"><page id="6" BoundingBox="0 0 50 20"><t><s font="3" size="10" face="0">a</s></t></page>'
      + '<page id="7" BoundingBox="50 y 100 20"><t><s font="3" size="10" face="0">b</s></t></page></table>';
    expect(() => readCdxml(cdxml(table))).not.toThrow();
  });
  it('finds page tags put on an object that ChemDraw then grouped', () => {
    const doc = new DOMParser().parseFromString(cdxml('<group id="2"><t id="3"><s>x</s><objecttag TagType="String" Name="Chem Illustrator guides" Value="[]"/></t></group>'), 'application/xml');
    hoistOwnTags(doc.documentElement);
    const page = doc.documentElement.querySelector('page')!;
    expect([...page.children].some((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === 'Chem Illustrator guides')).toBe(true);
    expect(page.querySelector('t > objecttag')).toBeNull();
  });
  it('keeps a contracted group whose label is written differently from how it was typed', () => {
    // OMe running left is written MeO; methoxy as SMILES OC (* the attachment)
    const n = `<fragment id="10"><n id="11" p="10 10" NodeType="Fragment"><objecttag TagType="String" Name="${GROUP_TAG}" Value="${JSON.stringify({ label: 'OMe', shown: 'MeO', smiles: '*OC' }).replace(/"/g, '&quot;')}"/><t><s font="3" size="10" face="96">MeO</s></t></n></fragment>`;
    const atoms = [...readCdxml(cdxml(n)).doc.atoms.values()];
    expect(atoms.some((a) => a.group === '*OC')).toBe(true);
  });
});

describe('the print record for a very large custom page', () => {
  it('keeps the paper size past what 600 dpi fits in 16 bits', () => {
    // 72 × 40 inches: 43 200 dots across at 600 dpi, more than 32 767
    for (const [w, h] of [[72 * 72, 40 * 72], [612, 792]]) {
      const back = paperOf(macPrintInfo(w, h, false))!;
      expect(back.w).toBeCloseTo(w, -1);
      expect(back.h).toBeCloseTo(h, -1);
    }
  });
});

describe('the browser Paste menu', () => {
  const nav = navigator as unknown as { clipboard?: unknown };
  const realClip = nav.clipboard;
  afterEach(() => { forgetCopy(); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip }); });
  it('reads the drawing inside an SVG even when its text has M  END in it (once read as a molfile)', async () => {
    const d = new Doc();
    d.bulk(() => {
      const c1 = d.addAtom(100, 100), c2 = d.addAtom(112.5, 92.8), o = d.addAtom(125, 100, 8);
      d.addBond(c1.id, c2.id);
      d.addBond(c2.id, o.id);
    });
    const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><text>M  END</text></svg>', writeCdxml(d, { name: 'Picture.cdxml', own: true }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => svg, read: async () => [] } });
    expect((await readWebClipboard()).kind).toBe('drawing');
  });
});
