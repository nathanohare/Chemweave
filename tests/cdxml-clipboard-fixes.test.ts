// @vitest-environment jsdom
//
// Small CDXML, print-record and clipboard fixes (coordinators #297): damaged table cells, page tags
// in a grouped object, a contracted group's label as written, a very large custom page, and the
// browser paste order for an SVG that carries a drawing. (Only modules that existed before the fix
// are imported, so these run on the code before it; tests/cdxml-sniff.test.ts has the rest.)

import { afterEach, describe, expect, it } from 'vitest';
import { readCdxml, hoistOwnTags, GROUP_TAG, remark } from '../src/io/cdxml';
import { NICKNAMES, removeNickname } from '../src/chem/labels';
import { macPrintInfo, paperOf } from '../src/io/cdxml-print';
import { writeCdxml } from '../src/io/cdxml-write';
import { svgWithDrawing, drawingInSvg, drawingInPdf, isPictureFile } from '../src/io/picture-drawing';
import { drawingStructures } from '../src/si/si-import-structures';
import { readFile } from '../src/si/ms-read';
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

// From the outside reviews of the fixes above
describe('outside reviews: CDXML labels and groups', () => {
  it('a ChemDraw edit from one mark into the next takes both marks (H_{2}SO_{4} edited to HNO3)', () => {
    expect(remark('H_{2}SO_{4}', 'H2SO4', 'HNO3')).toBe('HNO3');
    // (a subscript and a superscript are not fused into one subscript)
    expect(remark('a_{12}b^{34}', 'a12b34', 'aX4')).toBe('aX4');
    expect(remark('SO_{4}^{2−}', 'SO42−', 'SO3−')).not.toContain('_{3−}');
  });

  it('a group saved again keeps its structure when its label kept the file\'s own text (CO2− with a minus sign)', () => {
    // carboxylate, *C(=O)[O-]; the label as ChemDraw writes it, with U+2212
    const tag = JSON.stringify({ label: 'CO2', shown: 'CO2\u2212', smiles: '*C(=O)[O-]' }).replace(/"/g, '&quot;');
    const file = cdxml(`<fragment id="10"><n id="11" p="10 10"/><n id="12" p="24 10" NodeType="Fragment" Charge="-1"><objecttag TagType="String" Name="${GROUP_TAG}" Value="${tag}"/><t p="20 14"><s font="3" size="10" face="96">CO2\u2212</s></t></n><b id="13" B="11" E="12"/></fragment>`);
    const { doc } = readCdxml(file);
    expect([...doc.atoms.values()].some((a) => a.group === '*C(=O)[O-]')).toBe(true);
    const other = [...doc.atoms.values()].find((a) => !a.group)!;
    doc.edit('move', () => doc.moveAtoms([other.id], 5, 0));
    const back = readCdxml(writeCdxml(doc)).doc;
    expect([...back.atoms.values()].some((a) => a.group === '*C(=O)[O-]')).toBe(true);
  });

  it('a group written differently from how it was typed adds its nickname under the typed name only', () => {
    // a made-up name, so no built-in nickname is in the way; ethoxy, *OCC
    const tag = JSON.stringify({ label: 'OQz', shown: 'zQO', smiles: '*OCC' }).replace(/"/g, '&quot;');
    try {
      readCdxml(cdxml(`<fragment id="10"><n id="11" p="10 10" NodeType="Fragment"><objecttag TagType="String" Name="${GROUP_TAG}" Value="${tag}"/><t><s font="3" size="10" face="96">zQO</s></t></n></fragment>`));
      expect(NICKNAMES['zQO']).toBeUndefined();
      expect(NICKNAMES['OQz']).toBe('*OCC');
    } finally { removeNickname('zQO'); removeNickname('OQz'); }
  });
});

describe('outside reviews: page tags and table cells', () => {
  it('leaves page tags inside a table cell where they are (a cell is a page of its own)', () => {
    const doc = new DOMParser().parseFromString(cdxml('<table id="5"><page id="6" BoundingBox="0 0 50 20"><t id="7"><s>x</s><objecttag TagType="String" Name="Chem Illustrator guides" Value="[]"/></t></page></table>'), 'application/xml');
    hoistOwnTags(doc.documentElement);
    const page = doc.documentElement.querySelector('page')!;
    expect([...page.children].some((k) => k.nodeName === 'objecttag')).toBe(false);
    expect(page.querySelector('table t > objecttag')).not.toBeNull();
  });

  it('reads a table cell from its other box when its BoundingBox is damaged', () => {
    const table = '<table id="5" BoundingBox="0 0 100 40"><page id="6" BoundingBox="0 0 50 20"><t><s font="3" size="10" face="0">a</s></t></page>'
      + '<page id="7" BoundingBox="50 y 100 20" BoundsInParent="50 0 100 20"><t><s font="3" size="10" face="0">b</s></t></page></table>';
    const texts = (d: Doc) => [...d.shapes.values()].flatMap((s) => s.table?.rows.flat().map((c) => c.runs.map((r) => r.text).join('')) ?? []);
    expect(texts(readCdxml(cdxml(table)).doc)).toContain('b');
  });

  it('keeps a prolog whose DOCTYPE has an internal subset, and tells it as CDXML', () => {
    const text = '<?xml version="1.0" encoding="UTF-8" ?><!-- made elsewhere --><!DOCTYPE CDXML [ <!ELEMENT CDXML ANY> ]><CDXML><page id="1"><fragment id="2"><n id="3" p="10 10"/></fragment></page></CDXML>';
    expect(looksLikeCdxml(text)).toBe(true);
    const { doc } = readCdxml(text);
    const a = [...doc.atoms.values()][0];
    doc.edit('move', () => doc.moveAtoms([a.id], 5, 0));
    expect(writeCdxml(doc)).toContain('<!-- made elsewhere -->');
  });
});

describe('outside reviews: PDF attachments', () => {
  const obj = (n: number, body: string, type = '') => `${n} 0 obj\n<<${type} /Length ${body.length} >>\nstream\n${body}\nendstream\nendobj\n`;
  const spec = (n: number, f: number) => `${n} 0 obj\n<< /Type /Filespec /F (a.cdxml) /EF << /F ${f} 0 R >> >>\nendobj\n`;
  it('gives the replaced attachment when an incremental save redefines the same object without /Type', () => {
    const older = cdxml('<t id="2"><s>old</s></t>'), newer = cdxml('<t id="2"><s>new</s></t>');
    const pdf = new TextEncoder().encode(`%PDF-1.7\n${spec(4, 5)}${obj(5, older)}trailer\n<< >>\n%%EOF\n${obj(5, newer)}trailer\n<< >>\n%%EOF\n`);
    expect(drawingInPdf(pdf)).toBe(newer);
  });
  it('still finds a drawing attached first, ahead of many other attachments', () => {
    const drawing = cdxml('<t id="2"><s>only</s></t>');
    let body = spec(3, 4) + obj(4, drawing);
    for (let k = 0; k < 40; k++) body += spec(10 + 2 * k, 11 + 2 * k) + obj(11 + 2 * k, `note ${k}`);
    expect(drawingInPdf(new TextEncoder().encode(`%PDF-1.7\n${body}trailer\n<< >>\n%%EOF\n`))).toBe(drawing);
  });
});

describe('outside reviews: pasted tables and structure text', () => {
  const paste = (text: string, html = '') => ({ clipboardData: { getData: (t: string) => (t === 'text/plain' ? text : t === 'text/html' ? html : ''), files: [], types: html ? ['text/plain', 'text/html'] : ['text/plain'] } } as unknown as ClipboardEvent);
  it('pastes cells as a table when one holds M  END', async () => {
    expect((await readPasteEvent(paste('M  END\tterminator\n'))).kind).toBe('table');
    const html = '<table><tr><td>M  END</td><td>10.5</td></tr><tr><td>a</td><td>b</td></tr></table>';
    expect((await readPasteEvent(paste('M  END\t10.5\na\tb\n', html))).kind).toBe('table');
  });
  it('pastes a CXSMILES with a tab before its extras as a structure', async () => {
    // ethanol with an atom label (CXSMILES $…$)
    expect((await readPasteEvent(paste('CCO\t|$;;tag$|'))).kind).not.toBe('table');
  });
});

describe('outside reviews of the fixes: a PDF built to be slow', () => {
  it('is read quickly when it has a long run of digits (each object number read once)', () => {
    const pdf = new TextEncoder().encode(`%PDF-1.7\n1 0 obj\n<< /EF << /F 5 0 R >> >>\nendobj\n${'7'.repeat(150_000)}\ntrailer\n<< >>\n%%EOF\n`);
    const t0 = performance.now();
    expect(drawingInPdf(pdf)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe('outside reviews of the fixes: which PDF attachments are tried', () => {
  const obj = (n: number, body: string) => `${n} 0 obj\n<< /Length ${body.length} >>\nstream\n${body}\nendstream\nendobj\n`;
  const spec = (n: number, f: number) => `${n} 0 obj\n<< /Type /Filespec /F (a) /EF << /F ${f} 0 R >> >>\nendobj\n`;
  it('finds a drawing that is the eleventh of 41 attachments', () => {
    const drawing = cdxml('<t id="2"><s>tenth</s></t>');
    let body = '';
    for (let k = 0; k < 41; k++) body += spec(10 + 2 * k, 11 + 2 * k) + obj(11 + 2 * k, k === 10 ? drawing : `note ${k}`);
    expect(drawingInPdf(new TextEncoder().encode(`%PDF-1.7\n${body}trailer\n<< >>\n%%EOF\n`))).toBe(drawing);
  });
  it('finds the drawing when a later unpacked attachment has "5 0 obj" in its own text many times', () => {
    const drawing = cdxml('<t id="2"><s>real</s></t>');
    const copies = Array.from({ length: 6 }, () => '\n5 0 obj\n<< /Length 3 >>\nstream\nnot\nendstream').join('');
    const pdf = `%PDF-1.7\n${spec(4, 5)}${obj(5, drawing)}${obj(6, 'a note' + copies)}trailer\n<< >>\n%%EOF\n`;
    expect(drawingInPdf(new TextEncoder().encode(pdf))).toBe(drawing);
  });
  it('finds the drawing when a later unpacked attachment has "5 0 obj" in its own text', () => {
    const drawing = cdxml('<t id="2"><s>real</s></t>');
    const pdf = `%PDF-1.7\n${spec(4, 5)}${obj(5, drawing)}${obj(6, 'a note\n5 0 obj\n<< /Length 3 >>\nstream\nnot\nendstream')}trailer\n<< >>\n%%EOF\n`;
    expect(drawingInPdf(new TextEncoder().encode(pdf))).toBe(drawing);
  });
});

describe('outside reviews of the fixes: a DOCTYPE before the drawing', () => {
  it('is skipped quickly however many there are', () => {
    const t0 = performance.now();
    expect(looksLikeCdxml('<!DOCTYPE>'.repeat(200_000) + '<x/>')).toBe(false);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
  it('is skipped whole with a ] in an entity value or a comment, or a [ in its system name', () => {
    expect(looksLikeCdxml('<!DOCTYPE CDXML [ <!ENTITY x "a]b"> ]><CDXML/>')).toBe(true);
    expect(looksLikeCdxml('<!DOCTYPE CDXML [ <!-- ] > --> <!ELEMENT CDXML ANY> ]><CDXML/>')).toBe(true);
    expect(looksLikeCdxml('<!DOCTYPE CDXML SYSTEM "cdxml[1].dtd"><CDXML/>')).toBe(true);
  });
  const subset = '<?xml version="1.0" encoding="UTF-8" ?><!DOCTYPE CDXML [ <!ELEMENT CDXML ANY> ]>';
  it('is skipped whole when an SI project reads a drawing\'s structures, and when a manuscript check reads a drawing', async () => {
    const d = `${subset}<CDXML><page id="1"><fragment id="2"><n id="3" p="10 10"/><n id="4" p="24 10"/><b id="5" B="3" E="4"/></fragment></page></CDXML>`;
    expect(drawingStructures(d, { molfileOf: () => 'mol' }).length).toBe(1);
    const src = await readFile('scheme.cdxml', new TextEncoder().encode(d), {});
    expect(src.error).toBeFalsy();
  });
  it('is skipped whole when telling an SVG file', () => {
    expect(isPictureFile(new TextEncoder().encode('<!DOCTYPE svg [ <!ENTITY a "b"> ]><svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(true);
  });
});

describe('outside reviews of the fixes: structure text and tables on the clipboard', () => {
  const nav = navigator as unknown as { clipboard?: unknown };
  const realClip = nav.clipboard;
  afterEach(() => { forgetCopy(); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip }); });
  // methanol, no tab in it
  const mol = 'methanol\n  test\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.3000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0\nM  END\n';
  const listing = `<table><tr><td><pre>1\n2\n3</pre></td><td><pre>${mol}</pre></td></tr></table>`;
  const paste = (text: string, html = '') => ({ clipboardData: { getData: (t: string) => (t === 'text/plain' ? text : t === 'text/html' ? html : ''), files: [], types: html ? ['text/plain', 'text/html'] : ['text/plain'] } } as unknown as ClipboardEvent);
  it('pastes a molfile with a blank line or other text before it, and a tab in it, as a structure', async () => {
    const tabbed = mol.replace('\n  test\n', '\n  test\twith a tab\n');
    expect((await readPasteEvent(paste('\n' + tabbed))).kind).not.toBe('table');
    expect((await readPasteEvent(paste('copied from a notebook\n' + tabbed))).kind).not.toBe('table');
  });
  it('pastes a column of Excel cells that each hold a molfile as cells', async () => {
    // methanol and the same with its title changed; Excel quotes a cell with line breaks in its text
    const other = mol.replace('methanol', 'second');
    const cell = (m: string) => `<td style="white-space:normal">${m.replace(/\n$/, '').split('\n').join('<br>')}</td>`;
    const html = `<table><tr>${cell(mol)}</tr><tr>${cell(other)}</tr></table>`;
    expect((await readPasteEvent(paste(`"${mol}"\n"${other}"\n`, html))).kind).toBe('table');
  });
  it('pastes a molfile with no tab as a structure even when a code listing\'s table is around it in the HTML', async () => {
    expect((await readPasteEvent(paste(mol, listing))).kind).not.toBe('table');
    const item = { types: ['text/html'], getType: async () => ({ text: async () => listing }) };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => mol, read: async () => [item] } });
    expect((await readWebClipboard()).kind).not.toBe('table');
  });
  it('pastes a molfile without a V2000 stamp as a structure, and cells starting with M  END and V2000 as cells', async () => {
    // an old molfile: its counts line ends without the version (CTfile formats)
    const old = 'methane\n  test\n\x09\n  1  0  0  0  0  0  0  0  0  0  1\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';
    expect((await readPasteEvent(paste(old))).kind).not.toBe('table');
    expect((await readPasteEvent(paste('M  END\tV2000\nx\ty\n'))).kind).toBe('table');
  });
  it('pastes a reaction SMILES whose CXSMILES extras follow a tab as a structure', async () => {
    expect((await readPasteEvent(paste('CC>>CCO\t|$;;;;tag$|'))).kind).not.toBe('table');
  });
});

describe('outside reviews of the fixes: an older group tag', () => {
  it('adds its nickname under the label turned back, not as written running left (ClS for SCl)', () => {
    // a tag from before labels were kept in it: only the SMILES (ethoxy, *OCC, a stand-in group)
    const x = cdxml('<fragment id="10"><n id="11" p="40 10"/><n id="12" p="24 10" NodeType="Fragment" LabelDisplay="Right"><objecttag TagType="String" Name="Chem Illustrator group" Value="*OCC"/><t p="20 14"><s font="3" size="10" face="96">ClS</s></t></n><b id="13" B="11" E="12"/></fragment>');
    try {
      const atom = [...readCdxml(x).doc.atoms.values()].find((a) => a.group)!;
      expect(atom.label).toBe('SCl');
      expect(NICKNAMES['ClS']).toBeUndefined();
      expect(NICKNAMES['SCl']).toBe('*OCC');
    } finally { removeNickname('ClS'); removeNickname('SCl'); }
  });
});
