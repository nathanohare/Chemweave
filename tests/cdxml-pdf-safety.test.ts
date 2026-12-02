// @vitest-environment jsdom
//
// Opening files safely: a file's contracted group never replaces an abbreviation the person
// defined; a CDXML file's compressed pictures unpack within one budget for the whole file; and a
// PDF gives only the drawing its current catalog still lists as attached (ISO 32000-1, 7.5.6
// incremental updates, 7.9.6 name trees, 7.11.4 embedded files). Every file here is built in the
// test itself.

import { describe, expect, it } from 'vitest';
import { zlibSync } from 'fflate';
import { readCdxml, GROUP_TAG } from '../src/io/cdxml';
import { NICKNAMES, addNicknames, removeNickname } from '../src/chem/labels';
import { drawingInPdf } from '../src/io/picture-drawing';

const cdxml = (body: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">${body}</page></CDXML>`;

describe('a file\'s contracted group and the person\'s own abbreviation of the same name', () => {
  it('keeps the person\'s abbreviation, keeps the file\'s group on its own atom, and says so', () => {
    // made-up name, so no built-in abbreviation is in the way; ethoxy *OCC (the person's) and
    // methoxy *OC (the file's), as SMILES with * where the group joins (ethoxy –OCH2CH3 and
    // methoxy –OCH3: IUPAC Nomenclature of Organic Chemistry, 2013 Recommendations, P-63.2.2)
    const name = 'Qzx';
    addNicknames({ [name]: '*OCC' });
    try {
      const tag = JSON.stringify({ label: name, smiles: '*OC' }).replace(/"/g, '&quot;');
      const { doc, stats } = readCdxml(cdxml(`<fragment id="10"><n id="11" p="10 10"/><n id="12" p="24 10" NodeType="Fragment"><objecttag TagType="String" Name="${GROUP_TAG}" Value="${tag}"/><t><s font="3" size="10" face="96">${name}</s></t></n><b id="13" B="11" E="12"/></fragment>`));
      expect(NICKNAMES[name]).toBe('*OCC');
      expect([...doc.atoms.values()].some((a) => a.group === '*OC')).toBe(true);
      expect((stats.notes ?? []).some((n) => n.includes(name))).toBe(true);
    } finally { removeNickname(name); }
  });
});

describe('compressed pictures in a CDXML file', () => {
  it('unpack within one budget for the whole file, the rest left out with a note', () => {
    // five pictures of 30 MB each (zeros, which pack small): together past the file's budget
    const packed = zlibSync(new Uint8Array(30 * 1024 * 1024));
    let hex = '';
    for (const b of packed) hex += b.toString(16).padStart(2, '0');
    let body = '';
    for (let k = 0; k < 5; k++) body += `<embeddedobject id="${20 + k}" BoundingBox="${k * 50} 0 ${k * 50 + 40} 40" CompressedEnhancedMetafile="${hex}"/>`;
    const { stats } = readCdxml(cdxml(body));
    expect((stats.notes ?? []).some((n) => /not unpacked/.test(n))).toBe(true);
  }, 30_000);
});

/** A PDF built by hand: the original file, then incremental updates, each with its own cross-reference table and trailer. */
function pdfBuilder() {
  let text = '%PDF-1.7\n';
  let prev: number | undefined;
  return {
    section(objs: Record<number, string>, root: number) {
      const offsets: [number, number][] = [];
      for (const [n, body] of Object.entries(objs)) {
        offsets.push([Number(n), text.length]);
        text += `${n} 0 obj\n${body}\nendobj\n`;
      }
      const xrefAt = text.length;
      text += 'xref\n';
      if (prev === undefined) text += '0 1\n0000000000 65535 f \n';
      // (one subsection for each run of consecutive object numbers)
      const sorted = offsets.sort((x, y) => x[0] - y[0]);
      for (let i = 0; i < sorted.length;) {
        let j = i;
        while (j + 1 < sorted.length && sorted[j + 1][0] === sorted[j][0] + 1) j++;
        text += `${sorted[i][0]} ${j - i + 1}\n`;
        for (let k = i; k <= j; k++) text += `${String(sorted[k][1]).padStart(10, '0')} 00000 n \n`;
        i = j + 1;
      }
      const size = sorted[sorted.length - 1][0] + 1;
      text += `trailer\n<< /Size ${size} /Root ${root} 0 R${prev === undefined ? '' : ` /Prev ${prev}`} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
      prev = xrefAt;
      return this;
    },
    bytes: () => Uint8Array.from(text, (c) => c.charCodeAt(0)),
  };
}

const stream = (s: string) => `<< /Type /EmbeddedFile /Length ${s.length} >>\nstream\n${s}\nendstream`;
const spec = (f: number) => `<< /Type /Filespec /F (a.cdxml) /EF << /F ${f} 0 R >> >>`;
const catalog = (pairs: string) => `<< /Type /Catalog /Pages 2 0 R${pairs ? ` /Names << /EmbeddedFiles << /Names [${pairs}] >> >>` : ''} >>`;
const PAGES = '<< /Type /Pages /Kids [] /Count 0 >>';

describe('a PDF saved again with an attached drawing removed', () => {
  const a = cdxml('<t id="2"><s>first</s></t>'), b = cdxml('<t id="2"><s>second</s></t>');

  it('gives the drawing still attached, not the one a later save removed', () => {
    const pdf = pdfBuilder()
      .section({ 1: catalog('(a) 3 0 R'), 2: PAGES, 3: spec(4), 4: stream(a) }, 1)
      // drawing b attached in an incremental save…
      .section({ 1: catalog('(a) 3 0 R (b) 5 0 R'), 5: spec(6), 6: stream(b) }, 1)
      // …and removed in the next: the catalog lists only a again
      .section({ 1: catalog('(a) 3 0 R') }, 1)
      .bytes();
    expect(drawingInPdf(pdf)).toBe(a);
  });

  it('gives nothing when every attachment was removed', () => {
    const pdf = pdfBuilder()
      .section({ 1: catalog('(a) 3 0 R'), 2: PAGES, 3: spec(4), 4: stream(a) }, 1)
      .section({ 1: catalog('') }, 1)
      .bytes();
    expect(drawingInPdf(pdf)).toBeNull();
  });

  it('still gives a drawing replaced in a later save, and one listed through the name tree\'s kids', () => {
    const pdf = pdfBuilder()
      .section({ 1: catalog('(a) 3 0 R'), 2: PAGES, 3: spec(4), 4: stream(a) }, 1)
      .section({ 1: '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles 7 0 R >> >>', 7: '<< /Kids [8 0 R] >>', 8: '<< /Limits [(b) (b)] /Names [(b) 5 0 R] >>', 5: spec(6), 6: stream(b) }, 1)
      .bytes();
    expect(drawingInPdf(pdf)).toBe(b);
  });

  it('reads a catalog kept in an object stream, through a cross-reference stream with a predictor', () => {
    // the original file: objects 3 and 4 written plainly; the catalog (1) and pages (2) inside
    // object stream 5; cross-reference stream 6 with W [1 4 2] and PNG Up rows (Predictor 12)
    let text = '%PDF-1.7\n';
    const at: Record<number, number> = {};
    const put = (n: number, body: string) => { at[n] = text.length; text += `${n} 0 obj\n${body}\nendobj\n`; };
    put(3, spec(4));
    put(4, stream(a));
    const o1 = catalog('(a) 3 0 R'), o2 = PAGES;
    const head = `1 0 2 ${o1.length + 1} `;
    const objText = head + o1 + ' ' + o2;
    const objData = zlibSync(Uint8Array.from(objText, (c) => c.charCodeAt(0)));
    at[5] = text.length;
    let bin = '';
    for (const x of objData) bin += String.fromCharCode(x);
    text += `5 0 obj\n<< /Type /ObjStm /N 2 /First ${head.length} /Filter /FlateDecode /Length ${objData.length} >>\nstream\n${bin}\nendstream\nendobj\n`;
    at[6] = text.length;
    // rows: type, field 2 (offset or object stream), field 3 (generation or index)
    const rows: number[][] = [[0, 0, 0xffff], [2, 5, 0], [2, 5, 1], [1, at[3], 0], [1, at[4], 0], [1, at[5], 0], [1, at[6], 0]];
    const raw: number[] = [];
    let last = [0, 0, 0, 0, 0, 0, 0];
    for (const [t, f2, f3] of rows) {
      const row = [t, (f2 >>> 24) & 255, (f2 >>> 16) & 255, (f2 >>> 8) & 255, f2 & 255, (f3 >>> 8) & 255, f3 & 255];
      raw.push(2, ...row.map((x, i) => (x - last[i]) & 255));
      last = row;
    }
    const xref = zlibSync(Uint8Array.from(raw));
    bin = '';
    for (const x of xref) bin += String.fromCharCode(x);
    text += `6 0 obj\n<< /Type /XRef /Size 7 /W [1 4 2] /Root 1 0 R /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 7 >> /Length ${xref.length} >>\nstream\n${bin}\nendstream\nendobj\nstartxref\n${at[6]}\n%%EOF\n`;
    // then b is attached and removed again in classic incremental saves
    const base = Uint8Array.from(text, (c) => c.charCodeAt(0));
    expect(drawingInPdf(base)).toBe(a);
    let more = '';
    const put2 = (n: number, body: string, off: number) => { at[n] = off + more.length; more += `${n} 0 obj\n${body}\nendobj\n`; };
    const off = text.length;
    put2(1, catalog('(a) 3 0 R (b) 7 0 R'), off);
    put2(7, spec(8), off);
    put2(8, stream(b), off);
    const xAt = off + more.length;
    more += `xref\n1 1\n${String(at[1]).padStart(10, '0')} 00000 n \n7 2\n${String(at[7]).padStart(10, '0')} 00000 n \n${String(at[8]).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 9 /Root 1 0 R /Prev ${at[6]} >>\nstartxref\n${xAt}\n%%EOF\n`;
    const withB = Uint8Array.from(text + more, (c) => c.charCodeAt(0));
    expect(drawingInPdf(withB)).toBe(b);
    // b removed: a newer catalog lists only a
    const off2 = text.length + more.length;
    const cat = catalog('(a) 3 0 R');
    const tail = `1 0 obj\n${cat}\nendobj\nxref\n1 1\n${String(off2).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 9 /Root 1 0 R /Prev ${xAt} >>\nstartxref\n${off2 + `1 0 obj\n${cat}\nendobj\n`.length}\n%%EOF\n`;
    expect(drawingInPdf(Uint8Array.from(text + more + tail, (c) => c.charCodeAt(0)))).toBe(a);
  });

  it('falls back to looking through the bytes when the cross-reference table is damaged', () => {
    const good = pdfBuilder().section({ 1: catalog('(a) 3 0 R'), 2: PAGES, 3: spec(4), 4: stream(a) }, 1).bytes();
    const text = new TextDecoder('latin1').decode(good).replace(/startxref\n\d+/, 'startxref\n12');
    expect(drawingInPdf(Uint8Array.from(text, (c) => c.charCodeAt(0)))).toBe(a);
  });

  it('is quick with a long run of digits and in a large file', () => {
    const digits = '9'.repeat(4_000_000);
    const hostile = [
      // a long digit run where the cross-reference offset and an object number go
      `%PDF-1.7\n${digits} 0 obj\n<< >>\nendobj\nstartxref\n${digits}\n%%EOF\n`,
      // a catalog whose name tree is one long run of digits, and a name tree that points at itself
      `%PDF-1.7\n1 0 obj\n<< /Names << /EmbeddedFiles << /Names [${'1 '.repeat(1_000_000)}] >> >> >>\nendobj\nxref\n0 2\n0000000000 65535 f \n0000000009 00000 n \ntrailer\n<< /Root 1 0 R >>\nstartxref\n${2_000_000 + 60}\n%%EOF\n`,
    ];
    let loop = '%PDF-1.7\n';
    const at1 = loop.length;
    loop += '1 0 obj\n<< /Names << /EmbeddedFiles 2 0 R >> >>\nendobj\n';
    const at2 = loop.length;
    loop += '2 0 obj\n<< /Kids [2 0 R 2 0 R 2 0 R] >>\nendobj\n';
    const xAt = loop.length;
    loop += `xref\n0 3\n0000000000 65535 f \n${String(at1).padStart(10, '0')} 00000 n \n${String(at2).padStart(10, '0')} 00000 n \ntrailer\n<< /Root 1 0 R >>\nstartxref\n${xAt}\n%%EOF\n`;
    hostile.push(loop);
    for (const h of hostile) {
      const t0 = performance.now();
      expect(drawingInPdf(Uint8Array.from(h, (c) => c.charCodeAt(0)))).toBeNull();
      expect(performance.now() - t0).toBeLessThan(2000);
    }
    // a large file: many objects, with the drawing attached at the end
    const objs: Record<number, string> = { 1: catalog('(a) 3 0 R'), 2: PAGES, 3: spec(4), 4: stream(a) };
    for (let n = 10; n < 200_000; n++) objs[n] = `<< /Filler ${n} /Text (${'x'.repeat(100)}) >>`;
    const big = pdfBuilder().section(objs, 1).bytes();
    const t0 = performance.now();
    expect(drawingInPdf(big)).toBe(a);
    expect(performance.now() - t0).toBeLessThan(3000);
  }, 30_000);
});
