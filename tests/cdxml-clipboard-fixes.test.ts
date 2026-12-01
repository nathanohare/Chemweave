// @vitest-environment jsdom
//
// Small CDXML, print-record and clipboard fixes (coordinators #297): damaged table cells, page tags
// in a grouped object, a contracted group's label as written, a very large custom page, and the
// browser paste order for an SVG that carries a drawing. (Only modules that existed before the fix
// are imported, so these run on the code before it; tests/cdxml-sniff.test.ts has the rest.)

import { afterEach, describe, expect, it } from 'vitest';
import { readCdxml, hoistOwnTags, GROUP_TAG } from '../src/io/cdxml';
import { macPrintInfo, paperOf } from '../src/io/cdxml-print';
import { writeCdxml } from '../src/io/cdxml-write';
import { svgWithDrawing, drawingInSvg, drawingInPdf } from '../src/io/picture-drawing';
import { readWebClipboard, forgetCopy, looksLikeCdxml } from '../src/io/clipboard';
import { Doc } from '../src/model';
import { fillRings } from '../src/chem/ring-fill';
import { readPasteEvent } from '../src/io/clipboard';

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

describe('ring fills saved as CDXML', () => {
  it('keep their name, hidden state and animation step', () => {
    const d = new Doc();
    let id = 0;
    d.bulk(() => {
      // benzene: six atoms in a ring, alternating double bonds
      const at = [0, 1, 2, 3, 4, 5].map((k) => d.addAtom(100 + 20 * Math.cos((k * Math.PI) / 3), 100 + 20 * Math.sin((k * Math.PI) / 3)));
      const bonds = at.map((a, k) => d.addBond(a.id, at[(k + 1) % 6].id, k % 2 ? 1 : 2).id);
      id = fillRings(d, bonds)[0];
      d.updateShape(id, { name: 'Ring A', hidden: true, piece: 3 });
    });
    const back = readCdxml(writeCdxml(d, { name: 'x.cdxml', own: true })).doc;
    const fill = [...back.shapes.values()].find((s) => s.kind === 'ring')!;
    expect(fill).toMatchObject({ name: 'Ring A', hidden: true, piece: 3 });
  });
});

describe('a molfile with a tab in it, pasted', () => {
  it('is a structure, not a table', async () => {
    // methanol, with a tab in its comment line
    const mol = 'methanol\n  test\nmade\twith a tab\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.3000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0\nM  END\n';
    const e = { clipboardData: { getData: (t: string) => (t === 'text/plain' ? mol : ''), files: [], types: ['text/plain'] } } as unknown as ClipboardEvent;
    expect((await readPasteEvent(e)).kind).not.toBe('table');
  });
});

describe('a ChemDraw file with a comment before its content', () => {
  const text = '<?xml version="1.0" encoding="UTF-8" ?><!-- made elsewhere --><!DOCTYPE CDXML SYSTEM "x.dtd"><CDXML><page id="1"/></CDXML>';
  it('is still told as CDXML, and comes back from a picture that keeps it', () => {
    expect(looksLikeCdxml(text)).toBe(true);
    expect(drawingInSvg(svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', text))).toBe(text);
  });
});

describe('a PDF saved again with its attached drawing replaced', () => {
  it('gives the newer drawing, the one appended after the old one', () => {
    const older = cdxml('<t id="2"><s>old</s></t>'), newer = cdxml('<t id="2"><s>new</s></t>');
    const obj = (n: number, body: string) => `${n} 0 obj\n<< /Type /EmbeddedFile /Length ${body.length} >>\nstream\n${body}\nendstream\nendobj\n`;
    // an incremental save appends the changed objects, and a new trailer, after the original file
    const pdf = new TextEncoder().encode(`%PDF-1.7\n${obj(1, older)}trailer\n<< >>\n%%EOF\n${obj(2, newer)}trailer\n<< >>\n%%EOF\n`);
    expect(drawingInPdf(pdf)).toBe(newer);
  });
});
