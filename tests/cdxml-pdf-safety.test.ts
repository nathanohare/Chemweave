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
import { pdfAttachments } from '../src/io/pdf-attached';
import { chemFormatOf, readScene, sceneToDoc } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';

const cdxml = (body: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1">${body}</page></CDXML>`;

describe('a file\'s contracted group and the person\'s own abbreviation of the same name', () => {
  it('keeps the person\'s abbreviation, keeps the file\'s group on its own atom, and says so', () => {
    // made-up name, so no built-in abbreviation is in the way; ethoxy *OCC (the person's) and
    // methoxy *OC (the file's), as SMILES with * where the group joins (ethoxy –OCH2CH3 and
    // methoxy –OCH3: IUPAC Nomenclature of Organic Chemistry, 2013 Recommendations)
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

describe('a molfile saved here whose contracted group has the name of the person\'s own abbreviation', () => {
  it('keeps the file\'s atoms when the person\'s abbreviation is a different group', () => {
    // ethoxyethane drawn as CH3–Qzx with Qzx contracted over its O, C and C (ethoxy, –OCH2CH3:
    // IUPAC Nomenclature of Organic Chemistry, 2013 Recommendations); the person's Qzx is methoxy
    const name = 'Qzx';
    const mol = ['', '  Chemweave         2D', '', '  4  3  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    0.8660    0.5000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.7320    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    2.5980    0.5000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0', '  2  3  1  0', '  3  4  1  0',
      'M  STY  1   1 SUP', 'M  SAL   1  3   2   3   4', `M  SMT   1 ${name}`, 'M  END', ''].join('\n');
    const open = () => sceneToDoc(readScene(chemFormatOf('x.mol', mol)!, mol)!, ACS_1996).doc;
    addNicknames({ [name]: '*OC' });
    try {
      const doc = open();
      expect([...doc.atoms.values()].some((a) => a.label === name)).toBe(false);
      expect(doc.atoms.size).toBe(4);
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

  it('unpack only the enhanced metafile when a picture has both, and the note counts pictures', () => {
    // six pictures, each with a 30 MB enhanced and a 30 MB Windows metafile (zeros): only the
    // enhanced ones are unpacked, four fit the file's budget, and two pictures are left out
    const packed = zlibSync(new Uint8Array(30 * 1024 * 1024));
    let hex = '';
    for (const b of packed) hex += b.toString(16).padStart(2, '0');
    const body = (n: number) => {
      let out = '';
      for (let k = 0; k < n; k++) out += `<embeddedobject id="${20 + k}" BoundingBox="${k * 50} 0 ${k * 50 + 40} 40" CompressedEnhancedMetafile="${hex}" CompressedWindowsMetafile="${hex}"/>`;
      return out;
    };
    expect(readCdxml(cdxml(body(4))).stats.notes ?? []).toEqual([]);
    const notes = readCdxml(cdxml(body(6))).stats.notes ?? [];
    expect(notes.some((n) => n.startsWith('2 pictures'))).toBe(true);
  }, 60_000);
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

  // the file of the first test above: a attached, b attached in a later save and removed in the next
  const removed = () => new TextDecoder('latin1').decode(pdfBuilder()
    .section({ 1: catalog('(a) 3 0 R'), 2: PAGES, 3: spec(4), 4: stream(a) }, 1)
    .section({ 1: catalog('(a) 3 0 R (b) 5 0 R'), 5: spec(6), 6: stream(b) }, 1)
    .section({ 1: catalog('(a) 3 0 R') }, 1)
    .bytes());
  const latin1 = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0));

  it('reads the catalog when bytes are written after the end of the file', () => {
    expect(drawingInPdf(latin1(removed() + ' '.repeat(5000)))).toBe(a);
  });

  it('in a hybrid file, looks up an object its table marks free in the cross-reference stream (ISO 32000-1, 7.5.8.4)', () => {
    // the catalog (1) and pages (2) are in object stream 5, which only the cross-reference stream
    // 6 lists; the table marks 1 and 2 free; drawing b is still in the file, no longer listed
    let text = '%PDF-1.5\n';
    const at: Record<number, number> = {};
    const put = (n: number, body: string) => { at[n] = text.length; text += `${n} 0 obj\n${body}\nendobj\n`; };
    put(3, spec(4)); put(4, stream(a)); put(7, spec(8)); put(8, stream(b));
    const o1 = catalog('(a) 3 0 R'), head = `1 0 2 ${o1.length + 1} `, objs = head + o1 + ' ' + PAGES;
    put(5, `<< /Type /ObjStm /N 2 /First ${head.length} /Length ${objs.length} >>\nstream\n${objs}\nendstream`);
    const rows = String.fromCharCode(2, 0, 5, 0, 2, 0, 5, 1);
    put(6, `<< /Type /XRef /Size 9 /W [1 2 1] /Index [1 2] /Length ${rows.length} >>\nstream\n${rows}\nendstream`);
    const x = text.length;
    const e = (n: number) => `${String(at[n]).padStart(10, '0')} 00000 n \n`;
    text += `xref\n0 9\n0000000000 65535 f \n0000000000 00000 f \n0000000000 00000 f \n${e(3)}${e(4)}${e(5)}${e(6)}${e(7)}${e(8)}trailer\n<< /Size 9 /Root 1 0 R /XRefStm ${at[6]} >>\nstartxref\n${x}\n%%EOF\n`;
    expect(drawingInPdf(latin1(text))).toBe(a);
  });

  it('gives a drawing well past what is looked at in the file as a whole (20 MB, packed small), and not a removed one', () => {
    const big = cdxml(`<t id="2"><s>${'x'.repeat(20_000_000)}</s></t>`);
    const packed = zlibSync(latin1(big));
    let bin = '';
    for (const x of packed) bin += String.fromCharCode(x);
    const pdf = pdfBuilder()
      .section({ 1: catalog('(a) 3 0 R'), 2: PAGES, 3: spec(4), 4: `<< /Type /EmbeddedFile /Filter /FlateDecode /Length ${packed.length} >>\nstream\n${bin}\nendstream` }, 1)
      .section({ 1: catalog('(a) 3 0 R (b) 5 0 R'), 5: spec(6), 6: stream(b) }, 1)
      .section({ 1: catalog('(a) 3 0 R') }, 1)
      .bytes();
    expect(drawingInPdf(pdf)).toBe(big);
  }, 30_000);

  it('finds a drawing attached first behind forty other attachments, or only through a page\'s annotation or /AF', () => {
    const objs: Record<number, string> = { 2: PAGES, 3: spec(4), 4: stream(a) };
    let pairs = '(a) 3 0 R ';
    for (let k = 0; k < 40; k++) { objs[10 + 2 * k] = spec(11 + 2 * k); objs[11 + 2 * k] = stream(`note ${k}`); pairs += `(n${k}) ${10 + 2 * k} 0 R `; }
    objs[1] = catalog(pairs);
    expect(drawingInPdf(pdfBuilder().section(objs, 1).bytes())).toBe(a);
    const annot = pdfBuilder().section({ 1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [5 0 R] /Count 1 >>', 5: '<< /Type /Page /Parent 2 0 R /Annots [6 0 R] >>', 6: '<< /Type /Annot /Subtype /FileAttachment /FS 3 0 R /Rect [0 0 10 10] >>', 3: spec(4), 4: stream(a) }, 1).bytes();
    expect(drawingInPdf(annot)).toBe(a);
    const af = pdfBuilder().section({ 1: '<< /Type /Catalog /Pages 2 0 R /AF [3 0 R] >>', 2: PAGES, 3: spec(4), 4: stream(a) }, 1).bytes();
    expect(drawingInPdf(af)).toBe(a);
  });

  it('is quick with name trees that share their arrays, many cross-reference sections and many large attachments', () => {
    const quick = (pdf: Uint8Array) => {
      const t0 = performance.now();
      expect(() => drawingInPdf(pdf)).not.toThrow();
      expect(performance.now() - t0).toBeLessThan(2000);
    };
    // 4000 tree nodes all naming one /Kids array of 40 000 kids, and one /Names array of 80 000 pairs
    for (const key of ['Kids', 'Names']) {
      const objs: Record<number, string> = { 2: PAGES };
      let kids = '';
      for (let k = 0; k < 4000; k++) { kids += `${10 + k} 0 R `; objs[10 + k] = `<< /${key} 5 0 R >>`; }
      objs[1] = `<< /Type /Catalog /Names << /EmbeddedFiles 4 0 R >> >>`;
      objs[4] = `<< /Kids [${kids}] >>`;
      objs[5] = key === 'Kids' ? '[' + '4 0 R '.repeat(40000) + ']' : '[' + '(n) 6 0 R '.repeat(80000) + ']';
      objs[6] = spec(7);
      quick(pdfBuilder().section(objs, 1).bytes());
    }
    // 40 000 empty subsections in each of four tables, and 80 000 references to objects none lists
    let text = '%PDF-1.7\n', kids = '';
    for (let k = 0; k < 80000; k++) kids += `${100 + k} 0 R `;
    const a1 = text.length;
    text += `1 0 obj\n<< /Names << /EmbeddedFiles << /Kids [${kids}] >> >> >>\nendobj\n`;
    let prev = -1, xAt = 0;
    for (let s = 0; s < 4; s++) {
      xAt = text.length;
      text += 'xref\n' + '0 0\n'.repeat(39999) + (prev < 0 ? `1 1\n${String(a1).padStart(10, '0')} 00000 n \n` : '0 0\n') + `trailer\n<< /Root 1 0 R ${prev < 0 ? '' : `/Prev ${prev}`} >>\n`;
      prev = xAt;
    }
    quick(latin1(text + `startxref\n${xAt}\n%%EOF\n`));
    // sixty attachments of 31 MB each (zeros, packed small), and the same cut short
    const zeros = zlibSync(new Uint8Array(31 * 1024 * 1024), { level: 9 });
    let zbin = '';
    for (const x of zeros) zbin += String.fromCharCode(x);
    for (const cut of [0, 6]) {
      const objs: Record<number, string> = { 2: PAGES };
      let pairs = '';
      const body = zbin.slice(0, zbin.length - cut);
      for (let k = 0; k < 60; k++) { objs[10 + 2 * k] = spec(11 + 2 * k); objs[11 + 2 * k] = `<< /Type /EmbeddedFile /Filter /FlateDecode /Length ${body.length} >>\nstream\n${body}\nendstream`; pairs += `(n${k}) ${10 + 2 * k} 0 R `; }
      objs[1] = catalog(pairs);
      quick(pdfBuilder().section(objs, 1).bytes());
    }
  }, 60_000);

  it('finds a drawing attached first behind large attachments that are not drawings', () => {
    // three 25 MB attachments of the letter A, stored unpacked inside a zlib stream (level 0),
    // listed and written after the drawing: unpacked whole, they would use up the file's budget
    const big = zlibSync(new Uint8Array(25 * 1024 * 1024).fill(65), { level: 0 });
    let bin = '';
    for (let k = 0; k < big.length; k += 8192) bin += String.fromCharCode(...big.subarray(k, k + 8192));
    const flate = `<< /Type /EmbeddedFile /Filter /FlateDecode /Length ${big.length} >>\nstream\n${bin}\nendstream`;
    const pdf = pdfBuilder().section({ 1: catalog('(a) 3 0 R (b) 5 0 R (c) 7 0 R (d) 9 0 R'), 2: PAGES, 3: spec(4), 4: stream(a), 5: spec(6), 6: flate, 7: spec(8), 8: flate, 9: spec(10), 10: flate }, 1).bytes();
    const t0 = performance.now();
    expect(drawingInPdf(pdf)).toBe(a);
    expect(performance.now() - t0).toBeLessThan(2000);
  }, 60_000);

  it('still finds a drawing past what is read of the catalog: the 1101st attachment listed, or one on the last of 25 000 pages', () => {
    const objs: Record<number, string> = { 2: PAGES, 3: spec(4), 4: stream(a) };
    let pairs = '';
    for (let k = 0; k < 1100; k++) { objs[100 + 2 * k] = spec(101 + 2 * k); objs[101 + 2 * k] = stream(`note ${k}`); pairs += `(n${String(k).padStart(4, '0')}) ${100 + 2 * k} 0 R `; }
    objs[1] = catalog(pairs + '(zzz) 3 0 R');
    expect(drawingInPdf(pdfBuilder().section(objs, 1).bytes())).toBe(a);
    const n = 25000, pages: Record<number, string> = { 1: '<< /Type /Catalog /Pages 2 0 R >>', 3: spec(4), 4: stream(a), 6: '<< /Type /Annot /Subtype /FileAttachment /FS 3 0 R >>', 7: '<< /Type /Annot /Subtype /Link >>' };
    pages[2] = `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, p) => `${10 + p} 0 R`).join(' ')}] /Count ${n} >>`;
    for (let p = 0; p < n; p++) pages[10 + p] = `<< /Type /Page /Parent 2 0 R /Annots [${p === n - 1 ? 6 : 7} 0 R] >>`;
    expect(drawingInPdf(pdfBuilder().section(pages, 1).bytes())).toBe(a);
  }, 30_000);

  it('is quick, and keeps nothing much, for a file of millions of objects with no cross-reference data', () => {
    const parts: string[] = ['%PDF-1.7\n'];
    for (let k = 0; k < 3_000_000; k++) parts.push(`${k} 0 obj `);
    parts.push('<< /Type /Catalog /Pages 5 0 R >>');
    const pdf = latin1(parts.join(''));
    const t0 = performance.now();
    expect(drawingInPdf(pdf)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(2000);
  }, 60_000);

  const flated = (data: Uint8Array) => {
    let bin = '';
    for (let k = 0; k < data.length; k += 8192) bin += String.fromCharCode(...data.subarray(k, k + 8192));
    return `<< /Type /EmbeddedFile /Filter /FlateDecode /Length ${data.length} >>\nstream\n${bin}\nendstream`;
  };

  it('finds a drawing attached first behind attachments that start as CDXML but unpack to more than a drawing may', () => {
    // three 40 MB attachments: a CDXML start, then spaces
    const bomb = new Uint8Array(40 * 1024 * 1024).fill(32);
    bomb.set(latin1('<?xml version="1.0"?><CDXML><page id="1">'));
    const b = flated(zlibSync(bomb, { level: 1 }));
    const pdf = pdfBuilder().section({ 1: catalog('(a) 3 0 R (b) 5 0 R (c) 7 0 R (d) 9 0 R'), 2: PAGES, 3: spec(4), 4: stream(a), 5: spec(6), 6: b, 7: spec(8), 8: b, 9: spec(10), 10: b }, 1).bytes();
    expect(drawingInPdf(pdf)).toBe(a);
  }, 60_000);

  it('reads a drawing whose prolog is longer than the first 64 KB looked at, packed or not', () => {
    const long = `<?xml version="1.0" encoding="UTF-8" ?><!-- ${'c'.repeat(200_000)} -->${a.slice(a.indexOf('<CDXML'))}`;
    expect(drawingInPdf(pdfBuilder().section({ 1: catalog('(a) 3 0 R'), 2: PAGES, 3: spec(4), 4: stream(long) }, 1).bytes())).toBe(long);
    expect(drawingInPdf(pdfBuilder().section({ 1: catalog('(a) 3 0 R'), 2: PAGES, 3: spec(4), 4: flated(zlibSync(latin1(long))) }, 1).bytes())).toBe(long);
  });

  it('is quick with an attachment of nothing but empty stored blocks', () => {
    // 20 MB of empty stored deflate blocks (RFC 1951, 3.2.4: 00 0000 FFFF) after a zlib header
    const n = 4 * 1024 * 1024, empty = new Uint8Array(2 + 5 * n);
    empty[0] = 0x78; empty[1] = 0x01;
    for (let k = 0; k < n; k++) empty.set([0, 0, 0, 0xff, 0xff], 2 + 5 * k);
    const pdf = pdfBuilder().section({ 1: catalog('(a) 3 0 R (b) 5 0 R'), 2: PAGES, 3: spec(4), 4: stream(a), 5: spec(6), 6: flated(empty) }, 1).bytes();
    const t0 = performance.now();
    expect(drawingInPdf(pdf)).toBe(a);
    expect(performance.now() - t0).toBeLessThan(1500);
  }, 60_000);

  it('gives up reading the catalog quickly on huge dictionaries, arrays and cross-reference runs, and still finds the drawing', () => {
    const quick = (pdf: Uint8Array) => {
      const t0 = performance.now();
      expect(drawingInPdf(pdf)).toBe(a);
      expect(performance.now() - t0).toBeLessThan(1500);
    };
    const keys = Array.from({ length: 300_000 }, (_, k) => `/K${k} 1 0 R`).join(' ');
    quick(pdfBuilder().section({ 1: catalog('(a) 3 0 R').replace(' >>', ` /D << ${keys} >> >>`), 2: PAGES, 3: spec(4), 4: stream(a) }, 1).bytes());
    quick(pdfBuilder().section({ 1: catalog('(a) 3 0 R').replace(' >>', ` /AF [${'5 0 R '.repeat(300_000)}] >>`), 2: PAGES, 3: spec(4), 4: stream(a) }, 1).bytes());
    // 300 000 one-entry runs in a shuffled order
    let text = '%PDF-1.7\n';
    const at: number[] = [];
    for (const [n, body] of [[1, catalog('(a) 3 0 R')], [2, PAGES], [3, spec(4)], [4, stream(a)]] as [number, string][]) { at[n] = text.length; text += `${n} 0 obj\n${body}\nendobj\n`; }
    const runs: string[] = [];
    for (let k = 0; k < 300_000; k++) runs.push(`${1000 + ((k * 7919) % 300_000)} 1\n0000000000 00000 f \n`);
    const x = text.length;
    text += `xref\n${runs.join('')}1 4\n${[1, 2, 3, 4].map((n) => `${String(at[n]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
    quick(latin1(text));
  }, 60_000);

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

describe('a PDF whose object stream entry for an attachment cannot be read', () => {
  const a = cdxml('<t id="2"><s>first</s></t>');
  const latin1 = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0));
  it('looks through the file\'s bytes instead of finding nothing', () => {
    // the catalog (1), pages (2) and file specification (3) are in object stream 5, where 3's
    // entry is no value (a damaged file); the cross-reference stream 6 says 3 is in it
    let text = '%PDF-1.5\n';
    const at: Record<number, number> = {};
    const put = (n: number, body: string) => { at[n] = text.length; text += `${n} 0 obj\n${body}\nendobj\n`; };
    put(4, stream(a));
    const o1 = catalog('(a) 3 0 R'), o3at = o1.length + 1 + PAGES.length + 1;
    const head = `1 0 2 ${o1.length + 1} 3 ${o3at} `, objs = head + o1 + ' ' + PAGES + ' ' + 'endobj';
    put(5, `<< /Type /ObjStm /N 3 /First ${head.length} /Length ${objs.length} >>\nstream\n${objs}\nendstream`);
    const rows = String.fromCharCode(2, 0, 5, 0, 2, 0, 5, 1, 2, 0, 5, 2);
    put(6, `<< /Type /XRef /Size 7 /W [1 2 1] /Index [1 3] /Length ${rows.length} >>\nstream\n${rows}\nendstream`);
    const x = text.length;
    const e = (n: number) => `${String(at[n]).padStart(10, '0')} 00000 n \n`;
    text += `xref\n0 7\n0000000000 65535 f \n0000000000 00000 f \n0000000000 00000 f \n0000000000 00000 f \n${e(4)}${e(5)}${e(6)}trailer\n<< /Size 7 /Root 1 0 R /XRefStm ${at[6]} >>\nstartxref\n${x}\n%%EOF\n`;
    expect(pdfAttachments(latin1(text), text)).toBeNull();
    expect(drawingInPdf(latin1(text))).toBe(a);
  });
});
