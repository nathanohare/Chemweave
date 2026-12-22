// @vitest-environment jsdom
//
// RTF reading and writing: binary pictures, links, notes, text boxes, lists and explicit
// paragraph values (from an outside review of the RTF reader and writer). Every file is built
// here as text; none comes from another program.

import { describe, it, expect } from 'vitest';
import { newDocument, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { blankRef } from '../src/document/references';
import { readRtf, writeRtf, hyperlinkOf } from '../src/io/rtf';
import { fromDataUrl } from '../src/render/images';
import { listMarkers } from '../src/text/paragraphs';
import * as rt from '../src/richtext';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
/** One byte per character, as RTF's binary data is. */
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const text = (s: string) => new TextEncoder().encode(s);
const asText = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return s; };
const objectsOf = (d: DocText, kind: DocObject['kind']) => Object.values(d.objects).filter((o) => o.kind === kind);

/** A document of paragraphs, each its runs. */
function docOf(paras: { runs: Parameters<typeof rt.plainText>[0]; ps?: object }[]): DocText {
  const d = newDocument();
  const runs: DocText['runs'] = [];
  paras.forEach((p, i) => { runs.push(...p.runs); runs.push({ text: i < paras.length - 1 ? '\n' : '' }); });
  return { ...d, runs: runs.filter((r) => r.text !== '' || r.obj !== undefined), paras: paras.map((p) => ({ ...paraFromStyle(d.styles.Normal, {}), ...p.ps })) };
}

describe('RTF fixes (batch 8)', () => {
  it('opens a picture whose data is binary (\\bin)', () => {
    // data with the characters RTF itself uses ({ } \) and a hex-looking part, as binary data may hold
    const data = String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x7b, 0x7d, 0x5c, 0x0d, 0x0a, 0x00, 0xff, 0x41, 0x42);
    const src = `{\\rtf1\\ansi\\deff0 Before {\\pict\\pngblip\\picw10\\pich10\\picwgoal200\\pichgoal100\\bin${data.length} ${data}} after.\\par}`;
    const { doc } = readRtf(latin1(src));
    const pic = objectsOf(doc, 'picture')[0];
    expect(pic).toMatchObject({ kind: 'picture', w: 10, h: 5 });
    expect(asText(fromDataUrl((pic as { src: string }).src).bytes)).toBe(data);
    expect(rt.plainText(doc.runs)).toContain('Before ');
    expect(rt.plainText(doc.runs)).toContain(' after.');
  });

  it('opens a HYPERLINK field as a link', () => {
    const src = String.raw`{\rtf1\ansi\deff0{\colortbl;\red5\green99\blue193;}See {\field{\*\fldinst{HYPERLINK "https://example.org/a?b=1"}}{\fldrslt{\cf1\ul the page}}} and {\field{\*\fldinst HYPERLINK \\l "Results"}{\fldrslt here}}, then {\field{\*\fldinst PAGE}{\fldrslt 1}} done.\par}`;
    const { doc } = readRtf(text(src));
    expect(rt.plainText(doc.runs)).toBe('See the page and here, then 1 done.');
    expect(doc.runs.find((r) => r.text === 'the page')).toMatchObject({ link: 'https://example.org/a?b=1', underline: true });
    expect(doc.runs.find((r) => r.text === 'here')?.link).toBe('#Results');
    expect(doc.runs.filter((r) => r.link).map((r) => r.text)).toEqual(['the page', 'here']);
    expect(hyperlinkOf('HYPERLINK "C:\\x\\y.docx" \\l "top" \\o "tip"')).toBe('C:\\x\\y.docx#top');
    expect(hyperlinkOf('REF a')).toBeUndefined();
  });

  it('saves links as HYPERLINK fields that open again as links', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t = docOf([
      { runs: [{ ...N, text: 'Read ' }, { ...N, link: 'https://example.org/x?q=a b', text: 'the ' }, { ...N, link: 'https://example.org/x?q=a b', bold: true, text: 'paper' }, { ...N, text: ', or ' }, { ...N, link: '#Methods', text: 'Methods' }, { ...N, text: '.' }] },
    ]);
    const out = asText(await writeRtf(t));
    expect(out).toContain('HYPERLINK "https://example.org/x?q=a b"');
    expect(out).toContain('HYPERLINK \\\\l "Methods"');
    const { doc } = readRtf(latin1(out));
    expect(rt.plainText(doc.runs)).toBe('Read the paper, or Methods.');
    expect(doc.runs.filter((r) => r.link).map((r) => [r.text, r.link])).toEqual([['the ', 'https://example.org/x?q=a b'], ['paper', 'https://example.org/x?q=a b'], ['Methods', '#Methods']]);
    expect(doc.runs.find((r) => r.text === 'paper')?.bold).toBe(true);
    expect(doc.runs.find((r) => r.text === ', or ')?.link).toBeUndefined();
  });

  it('saves a footnote\'s picture and citation, and opens them again', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const ref = { ...blankRef('article'), id: 'r-1', authors: ['Researcher, Example'], title: 'An Example', journal: 'J. Example Lab', year: '2020', volume: '1', pages: '1–2' };
    const t: DocText = {
      ...docOf([{ runs: [{ ...N, text: 'Claim' }, { ...N, obj: 1, text: '￼' }, { ...N, text: ' made.' }] }]),
      references: [ref],
      objects: {
        1: { kind: 'note', runs: [{ ...N, text: 'See ' }, { ...N, obj: 2, text: '￼' }, { ...N, text: ' and ' }, { ...N, obj: 3, text: '￼' }, { ...N, text: '.' }] },
        2: { kind: 'cite', refs: ['r-1'] },
        3: { kind: 'picture', src: PNG, w: 30, h: 15, px: { w: 1, h: 1 } },
      },
    };
    const { doc } = readRtf(await writeRtf(t));
    const note = objectsOf(doc, 'note')[0] as Extract<DocObject, { kind: 'note' }>;
    expect(note).toBeTruthy();
    const inner = rt.plainText(note.runs);
    expect(inner).toContain('See ');
    expect(inner).toContain(' and ');
    // the citation as the text it shows, the picture as a picture inside the note
    expect(inner.replace(/￼/g, '')).toMatch(/See .+ and \.$/);
    expect(inner.replace(/￼/g, '').length).toBeGreaterThan('See  and .'.length);
    const pic = note.runs.find((r) => r.obj !== undefined && doc.objects[r.obj]?.kind === 'picture');
    expect(pic).toBeTruthy();
    expect(doc.objects[pic!.obj!]).toMatchObject({ kind: 'picture', w: 30, h: 15, src: PNG });
  });

  it('keeps the entries of a bibliography on separate lines', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const refs = [
      { ...blankRef('article'), id: 'r-a', authors: ['Researcher, Example'], title: 'First Example', journal: 'J. Example Lab', year: '2020', volume: '1', pages: '1–2' },
      { ...blankRef('article'), id: 'r-b', authors: ['Lab, Example'], title: 'Second Example', journal: 'J. Example Lab', year: '2021', volume: '2', pages: '3–4' },
    ];
    const t: DocText = {
      ...docOf([{ runs: [{ ...N, obj: 1, text: '￼' }, { ...N, obj: 2, text: '￼' }] }, { runs: [{ ...N, obj: 3, text: '￼' }] }]),
      references: refs,
      objects: { 1: { kind: 'cite', refs: ['r-a'] }, 2: { kind: 'cite', refs: ['r-b'] }, 3: { kind: 'bib' } },
    };
    const { doc } = readRtf(await writeRtf(t));
    const lines = rt.plainText(doc.runs).split('\n');
    const all = lines.join('\n');
    expect(all).toContain('First Example');
    expect(all).toContain('Second Example');
    // each reference starts its own line, not run on after the one before it
    expect(lines.find((l) => l.includes('First Example'))).not.toContain('Second Example');
    expect(lines.find((l) => l.includes('Second Example'))).not.toContain('First Example');
  });

  it('opens a text box (a shape with \\shptxt) with its text and place', () => {
    const src = String.raw`{\rtf1\ansi\deff0 Before {\shp{\*\shpinst\shpleft1440\shptop720\shpright4320\shpbottom1440\shpbxpage\shpbypage\shpwr3\shpfblwtxt0\shpz1{\sp{\sn shapeType}{\sv 202}}{\shptxt \pard\qc\b Boxed\b0 note\par Second line\par}}{\*\shprslt {\pict\wmetafile8 0102}}} after.\par}`;
    const { doc } = readRtf(text(src));
    const box = objectsOf(doc, 'textbox')[0] as Extract<DocObject, { kind: 'textbox' }>;
    expect(box).toBeTruthy();
    expect(rt.plainText(box.runs)).toBe('Boxednote\nSecond line');
    expect(box.runs[0]).toMatchObject({ text: 'Boxed', bold: true });
    expect(box.paras?.[0].align).toBe('center');
    expect(box).toMatchObject({ w: 144, float: { wrap: 'front', x: 72, y: 36, xFrom: 'page', yFrom: 'page' } });
    // the box's text is not in the body
    expect(rt.plainText(doc.runs).replace(/￼/g, '')).toBe('Before  after.');
  });

  it('saves a text box and opens it again', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...docOf([{ runs: [{ ...N, text: 'Body ' }, { ...N, obj: 1, text: '￼' }, { ...N, text: 'text.' }] }]),
      objects: {
        1: { kind: 'textbox', w: 150, h: 60, float: { wrap: 'square', x: 100, y: 20, xFrom: 'page', yFrom: 'margin' }, runs: [{ ...N, italic: true, text: 'Caution' }, { ...N, text: '\n' }, { ...N, text: 'Keep cold' }], paras: [{ align: 'center' }, {}] },
      },
    };
    const out = await writeRtf(t);
    expect(asText(out)).toContain('\\shptxt');
    const { doc } = readRtf(out);
    const box = objectsOf(doc, 'textbox')[0] as Extract<DocObject, { kind: 'textbox' }>;
    expect(box).toBeTruthy();
    expect(rt.plainText(box.runs)).toBe('Caution\nKeep cold');
    expect(box.runs.find((r) => r.text === 'Caution')?.italic).toBe(true);
    expect(box.paras?.[0].align).toBe('center');
    expect(box.w).toBe(150);
    expect(box.float).toMatchObject({ wrap: 'square', x: 100, y: 20, xFrom: 'page', yFrom: 'margin' });
    expect(rt.plainText(doc.runs).replace(/￼/g, '')).toBe('Body text.');
  });

  it('opens a list from the list table (\\ls, \\ilvl, level formats and start)', () => {
    const src = String.raw`{\rtf1\ansi\deff0
{\*\listtable
{\list\listtemplateid1{\listlevel\levelnfc23\levelnfcn23\leveljc0\levelstartat1{\leveltext\'01\u8226 ?;}{\levelnumbers;}\fi-360\li720}{\listlevel\levelnfc23\levelstartat1{\leveltext\'01o;}{\levelnumbers;}\fi-360\li1440}\listid101}
{\list\listtemplateid2{\listlevel\levelnfc4\levelnfcn4\levelstartat3{\leveltext\'02\'00.;}{\levelnumbers\'01;}\fi-360\li720}{\listlevel\levelnfc2\levelstartat1{\leveltext\'02\'01.;}{\levelnumbers\'01;}\fi-360\li1440}\listid102}
}
{\*\listoverridetable{\listoverride\listid101\listoverridecount0\ls1}{\listoverride\listid102\listoverridecount0\ls2}}
\pard\ls1\ilvl0\li720\fi-360 Bullet one\par
\pard\ls1\ilvl1\li1440\fi-360 Bullet nested\par
\pard\ls2\ilvl0\li720\fi-360 Step\par
\pard\ls2\ilvl1\li1440\fi-360 Sub step\par
\pard Plain\par}`;
    const { doc } = readRtf(text(src));
    expect(rt.plainText(doc.runs)).toBe('Bullet one\nBullet nested\nStep\nSub step\nPlain');
    expect(doc.paras[0]).toMatchObject({ list: 'bullet', level: 0 });
    expect(doc.paras[1]).toMatchObject({ list: 'bullet', level: 1 });
    expect(doc.paras[2]).toMatchObject({ list: 'number', level: 0, startAt: 3 });
    expect(doc.paras[3]).toMatchObject({ list: 'number', level: 1 });
    expect(doc.paras[2].scheme).toBeTruthy();
    expect(doc.paras[4].list).toBeUndefined();
  });

  it('saves lists in a list table and opens their levels, numbering and start again', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const li = (extra: object) => ({ ...paraFromStyle(d.styles.Normal, {}), ...extra });
    const t: DocText = {
      ...d,
      runs: [{ ...N, text: 'one\ntwo\nthree\nfour\nfive\nsix\nplain' }],
      paras: [li({ list: 'bullet' }), li({ list: 'bullet', level: 1 }), li({ list: 'number', scheme: 'roman' }), li({ list: 'number', scheme: 'roman', level: 1 }), li({ list: 'number', startAt: 4 }), li({ list: 'number', startAt: 4 }), li({})],
    };
    const out = await writeRtf(t);
    const s = asText(out);
    expect(s).toContain('\\listtable');
    expect(s).toContain('\\listoverridetable');
    const { doc } = readRtf(out);
    expect(rt.plainText(doc.runs)).toBe('one\ntwo\nthree\nfour\nfive\nsix\nplain');
    expect(doc.paras.map((p) => [p.list, p.level ?? 0])).toEqual([['bullet', 0], ['bullet', 1], ['number', 0], ['number', 1], ['number', 0], ['number', 0], [undefined, 0]]);
    expect(doc.paras[2].scheme).toBe('roman');
    expect(doc.paras[3].scheme).toBe('roman');
    expect(doc.paras[4].startAt).toBe(4);
    // (the next item counts on from it, so it needs no start of its own: the numbers are the same)
    expect(listMarkers(doc.paras)).toEqual(listMarkers(t.paras));
    expect(doc.paras[2].startAt).toBeUndefined();
  });

  it('keeps a paragraph\'s own left alignment where its style says otherwise', () => {
    const d = newDocument();
    // Title is centered; Heading 1 has space above it (the precondition)
    expect(d.styles.Title.align).toBe('center');
    expect(d.styles.Heading1.spaceBefore).toBeGreaterThan(0);
    const src = String.raw`{\rtf1\ansi\deff0{\stylesheet{\s0 Normal;}{\s1\outlinelevel0 heading 1;}{\s15 Title;}}
\pard\s15 Centered title\par
\pard\s15\ql Left title\par
\pard\s1\sb0\sa0 Tight heading\par
\pard\s1 Roomy heading\par
\pard\ql Plain left\par}`;
    const { doc } = readRtf(text(src));
    expect(doc.paras[0].align).toBeUndefined();
    expect(doc.paras[1]).toMatchObject({ style: 'Title', align: 'left' });
    expect(doc.paras[2]).toMatchObject({ style: 'Heading1', spaceBefore: 0, spaceAfter: 0 });
    expect(doc.paras[3].spaceBefore).toBeUndefined();
    // (Normal is justified here: left is the paragraph's own)
    expect(doc.paras[4].align).toBe('left');
  });

  it('keeps a paragraph\'s own left alignment through a save, and opens one with no alignment word as left', async () => {
    const d = newDocument();
    expect(d.styles.Normal.align).toBe('justify');
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, text: 'Left\nJustified' }], paras: [{ align: 'left' }, { align: 'justify' }] };
    const { doc } = readRtf(await writeRtf(t));
    expect(doc.paras[0].align).toBe('left');
    expect(doc.paras[1].align).toBe('justify');
    // no \q word: RTF's default, left
    const plain = readRtf(text(String.raw`{\rtf1\ansi\deff0 \pard\sa200 No alignment\par}`)).doc;
    expect(plain.paras[0].align).toBe('left');
  });

  // ------------------------------------------------------------ review fixes

  const pngHex = Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  const box = (doc: DocText) => objectsOf(doc, 'textbox')[0] as Extract<DocObject, { kind: 'textbox' }>;
  const lsOf = (s: string) => [...s.matchAll(/\\ls(\d+)\\ilvl(\d)/g)].map((m) => Number(m[1]));
  const item = (d: DocText, extra: object) => ({ ...paraFromStyle(d.styles.Normal, {}), ...extra });

  it('writes each separate list under its own list number, and a level under an item in the item\'s list', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      runs: [{ ...N, text: 'a\nb\nc\nplain\nd\ne\nf' }],
      paras: [item(d, { list: 'number' }), item(d, { list: 'number', level: 1 }), item(d, { list: 'number' }), item(d, {}), item(d, { list: 'number' }), item(d, { list: 'bullet' }), item(d, { list: 'number', startAt: 7 })],
    };
    const s = asText(await writeRtf(t));
    expect(lsOf(s)).toEqual([1, 1, 1, 2, 3, 4]);
    // and each reads back as the list it was
    const { doc } = readRtf(latin1(s));
    expect(doc.paras.map((p) => p.list)).toEqual(['number', 'number', 'number', undefined, 'number', 'bullet', 'number']);
    expect(doc.paras[6].startAt).toBe(7);
    expect(doc.paras[4].startAt).toBeUndefined();
  });

  it('writes where each level\'s numbers are in its text (\\levelnumbers), and the old-style marking beside the list', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, text: 'one\ntwo' }], paras: [item(d, { list: 'number', scheme: 'outline' }), item(d, { list: 'number', scheme: 'outline', level: 1 })] };
    const s = asText(await writeRtf(t));
    // level 2 is "%1.%2.": its text is 4 characters long, with the numbers at 1 and 3 (0 is the length)
    expect(s).toContain("{\\leveltext\\'04\\'00.\\'01.;}{\\levelnumbers\\'01\\'03;}");
    expect(s).toContain("{\\leveltext\\'02\\'00.;}{\\levelnumbers\\'01;}");
    expect(s).toContain('{\\*\\pn\\pnlvlbody\\pndec}');
  });

  it('writes lists in table cells and text boxes too', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      runs: [{ ...N, obj: 1, text: '￼' }, { ...N, text: '\n' }, { ...N, text: 'Body ' }, { ...N, obj: 2, text: '￼' }],
      paras: [{}, {}],
      objects: {
        1: { kind: 'table', table: { cols: [200], head: 0, lines: 'grid', rows: [[{ runs: [{ ...N, text: 'x\ny' }], paras: [{ list: 'bullet' }, { list: 'bullet' }] }]] } },
        2: { kind: 'textbox', w: 150, float: { wrap: 'square', x: 0, y: 0 }, runs: [{ ...N, text: 'p\nq' }], paras: [{ list: 'number' }, { list: 'number' }] },
      },
    };
    const out = await writeRtf(t);
    expect(lsOf(asText(out))).toEqual([1, 1, 2, 2]);
    const { doc } = readRtf(out);
    const cell = (objectsOf(doc, 'table')[0] as Extract<DocObject, { kind: 'table' }>).table.rows[0][0];
    expect(cell.paras?.map((p) => p.list)).toEqual(['bullet', 'bullet']);
    expect(box(doc).paras?.map((p) => p.list)).toEqual(['number', 'number']);
  });

  it('starts a list again where a list override says so, and counts on past plain paragraphs as Word does', () => {
    const table = String.raw`{\*\listtable{\list\listtemplateid1{\listlevel\levelnfc0\levelstartat1{\leveltext\'02\'00.;}{\levelnumbers\'01;}\fi-360\li720}\listid5}}
{\*\listoverridetable{\listoverride\listid5\listoverridecount0\ls1}{\listoverride\listid5\listoverridecount1{\lfolevel\listoverridestartat\levelstartat5}\ls2}}`;
    const src = String.raw`{\rtf1\ansi\deff0 ${table}
\pard\ls1\ilvl0 a\par
\pard\ls1\ilvl0 b\par
\pard Plain\par
\pard\ls1\ilvl0 c\par
\pard\ls2\ilvl0 d\par
\pard\ls2\ilvl0 e\par}`;
    const { doc } = readRtf(text(src));
    expect(doc.paras.map((p) => p.startAt)).toEqual([undefined, undefined, undefined, 3, 5, undefined]);
    expect(doc.paras.map((p) => p.list)).toEqual(['number', 'number', undefined, 'number', 'number', 'number']);
  });

  it('keeps the typed number of a list item whose list isn\'t in the file', () => {
    const src = String.raw`{\rtf1\ansi\deff0 \pard\ls9\ilvl0{\listtext\pard\plain 3.\tab}Third step\par}`;
    const { doc } = readRtf(text(src));
    expect(rt.plainText(doc.runs)).toBe('3.\tThird step');
    expect(doc.paras[0].list).toBeUndefined();
  });

  it('keeps a text box whose text holds a footnote, and a text box in a text box', () => {
    const src = String.raw`{\rtf1\ansi\deff0 Before {\shp{\*\shpinst\shpleft0\shptop0\shpright2880\shpbottom720{\shptxt Boxed{\super\chftn}{\footnote\pard\plain{\super\chftn} Note text} more{\shp{\*\shpinst\shpleft0\shptop0\shpright1440\shpbottom360{\shptxt Inner\par}}}\par}}} after.\par}`;
    const { doc } = readRtf(text(src));
    const boxes = objectsOf(doc, 'textbox') as Extract<DocObject, { kind: 'textbox' }>[];
    expect(boxes).toHaveLength(2);
    const outer = boxes.find((b) => rt.plainText(b.runs).includes('Boxed'))!;
    expect(rt.plainText(outer.runs).replace(/￼/g, '')).toContain('Boxed');
    expect(rt.plainText(outer.runs).replace(/￼/g, '')).toContain(' more');
    expect(outer.runs.some((r) => r.obj !== undefined && doc.objects[r.obj]?.kind === 'note')).toBe(true);
    expect(rt.plainText(doc.runs).replace(/￼/g, '')).toBe('Before  after.');
  });

  it('keeps a text box that comes right after a table after the table', () => {
    const src = String.raw`{\rtf1\ansi\deff0 \trowd\trgaph108\cellx2000\pard\intbl A\cell\row
\pard {\shp{\*\shpinst\shpleft0\shptop0\shpright1440\shpbottom360{\shptxt Hi\par}}} end\par}`;
    const { doc } = readRtf(text(src));
    const order = doc.runs.filter((r) => r.obj !== undefined).map((r) => doc.objects[r.obj!].kind);
    expect(order).toEqual(['table', 'textbox']);
  });

  it('reads a table inside a text box as its text, with a warning, not as a table in the body', () => {
    const src = String.raw`{\rtf1\ansi\deff0 {\shp{\*\shpinst\shpleft0\shptop0\shpright2880\shpbottom720{\shptxt \trowd\cellx1000\cellx2000\pard\intbl A\cell B\cell\row\pard After\par}}} body\par}`;
    const { doc, warnings } = readRtf(text(src));
    expect(objectsOf(doc, 'table')).toHaveLength(0);
    expect(rt.plainText(box(doc).runs)).toContain('A\tB\t');
    expect(rt.plainText(box(doc).runs)).toContain('After');
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('reads a line break in a text box as the next line of its paragraph, and its height', () => {
    const src = String.raw`{\rtf1\ansi\deff0 {\shp{\*\shpinst\shpleft0\shptop720\shpright2880\shpbottom1440{\shptxt One\line Two\par}}}\par}`;
    const b = box(readRtf(text(src)).doc);
    expect(rt.plainText(b.runs)).toBe('One\nTwo');
    expect(b.paras?.[1]?.soft).toBe(true);
    expect(b.h).toBe(36);
  });

  it('reads the picture of a shape with no text, and says when it is a metafile', () => {
    const shape = (pict: string) => String.raw`{\rtf1\ansi\deff0 A {\shp{\*\shpinst\shpleft0\shptop0\shpright720\shpbottom720{\sp{\sn shapeType}{\sv 75}}}{\*\shprslt ${pict}}} B\par}`;
    const ok = readRtf(text(shape(String.raw`{\pict\pngblip\picw1\pich1\picwgoal720\pichgoal720 ${pngHex}}`)));
    expect(objectsOf(ok.doc, 'picture')).toHaveLength(1);
    expect(rt.plainText(ok.doc.runs).replace(/￼/g, '')).toBe('A  B');
    const meta = readRtf(text(shape(String.raw`{\pict\wmetafile8 0102}`)));
    expect(objectsOf(meta.doc, 'picture')).toHaveLength(0);
    expect(meta.warnings.length).toBeGreaterThan(0);
  });

  it('keeps what was read of a note or a text box that the file ends inside', () => {
    const note = readRtf(text(String.raw`{\rtf1\ansi\deff0 Text{\super\chftn}{\footnote\pard\plain{\super\chftn} Unclosed note`)).doc;
    expect(objectsOf(note, 'note')).toHaveLength(1);
    const b = readRtf(text(String.raw`{\rtf1\ansi\deff0 Text {\shp{\*\shpinst\shpleft0\shptop0\shpright1440\shpbottom360{\shptxt Unclosed box`)).doc;
    expect(rt.plainText(box(b).runs)).toBe('Unclosed box');
  });

  it('writes a text box\'s paragraphs left aligned with no space round them, as a box has them', async () => {
    const d = newDocument();
    expect(d.styles.Normal.align).toBe('justify');
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...docOf([{ runs: [{ ...N, text: 'Body ' }, { ...N, obj: 1, text: '￼' }] }]),
      objects: { 1: { kind: 'textbox', w: 150, float: { wrap: 'square', x: 0, y: 0 }, runs: [{ text: 'Plain box text' }] } },
    };
    const out = await writeRtf(t);
    const inBox = asText(out).slice(asText(out).indexOf('\\shptxt'));
    expect(inBox).toContain('\\ql');
    expect(inBox).not.toContain('\\qj');
    expect(inBox).not.toContain('\\sa');
    // (and in the document's size, 11 points, which a run with none of its own has there)
    expect(inBox).toContain(`\\fs${d.styles.Normal.size * 2}`);
    expect(box(readRtf(out).doc).paras?.[0]?.align).not.toBe('justify');
  });

  it('reads bookmarks onto their paragraphs, and writes them so links to a place work', async () => {
    const read = readRtf(text(String.raw`{\rtf1\ansi\deff0 \pard {\*\bkmkstart Results}Results text{\*\bkmkend Results}\par \pard Other\par}`)).doc;
    expect(read.paras[0].marks).toEqual(['Results']);
    expect(read.paras[1].marks).toBeUndefined();
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t = docOf([{ runs: [{ ...N, text: 'Methods' }], ps: { marks: ['Methods', '_Heading42'] } }, { runs: [{ ...N, link: '#Methods', text: 'see Methods' }] }]);
    const out = asText(await writeRtf(t));
    expect(out).toContain('{\\*\\bkmkstart Methods}');
    expect(out).toContain('{\\*\\bkmkend Methods}');
    expect(out).toContain('{\\*\\bkmkstart _Heading42}');
    const back = readRtf(latin1(out)).doc;
    expect(back.paras[0].marks).toEqual(['Methods', '_Heading42']);
    expect(back.runs.find((r) => r.link)?.link).toBe('#Methods');
  });

  it('keeps the link on a field inside a link\'s text, and on nothing from a stray field code', () => {
    const nested = readRtf(text(String.raw`{\rtf1\ansi\deff0 {\field{\*\fldinst HYPERLINK "https://example.org/"}{\fldrslt{see {\field{\*\fldinst PAGEREF x}{\fldrslt 4}} now}}} plain\par}`)).doc;
    expect(nested.runs.filter((r) => r.link).map((r) => r.text).join('')).toBe('see 4 now');
    expect(nested.runs.find((r) => r.text.includes('plain'))?.link).toBeUndefined();
    const stray = readRtf(text(String.raw`{\rtf1\ansi\deff0 A {\fldinst HYPERLINK "https://example.org/z"}{\fldrslt oops} B\par}`)).doc;
    expect(stray.runs.some((r) => r.link)).toBe(false);
  });

  it('reads a file link\'s address with its backslashes as field codes double them, and writes it as an address', async () => {
    const read = readRtf(text(String.raw`{\rtf1\ansi\deff0 {\field{\*\fldinst HYPERLINK "C:\\\\Lab\\\\notes.docx"}{\fldrslt file}}\par}`)).doc;
    expect(read.runs.find((r) => r.link)?.link).toBe('C:\\Lab\\notes.docx');
    const d = newDocument();
    const t = docOf([{ runs: [{ ...runStyleOf(d.styles.Normal), link: 'C:\\Lab\\notes.docx', text: 'file' }] }]);
    const out = asText(await writeRtf(t));
    // (a file link as an address, as other Office files have it)
    expect(out).toContain('file:///C:/Lab/notes.docx');
    expect(readRtf(latin1(out)).doc.runs.find((r) => r.link)?.link).toBe('file:///C:/Lab/notes.docx');
  });

  it('writes a link without baking a color and underline into its runs', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t = docOf([{ runs: [{ ...N, link: 'https://example.org/', text: 'plain link' }, { ...N, text: ' ' }, { ...N, link: 'https://example.org/', color: '#c00000', text: 'red link' }] }]);
    const { doc } = readRtf(await writeRtf(t));
    expect(doc.runs.find((r) => r.text === 'plain link')).toMatchObject({ link: 'https://example.org/' });
    expect(doc.runs.find((r) => r.text === 'plain link')?.color).toBeUndefined();
    expect(doc.runs.find((r) => r.text === 'plain link')?.underline).toBeUndefined();
    expect(doc.runs.find((r) => r.text === 'red link')?.color).toBe('#c00000');
  });

  it('uses the alignment of a paragraph\'s style in the file\'s stylesheet, and left only where nothing says', () => {
    const src = String.raw`{\rtf1\ansi\deff0{\stylesheet{\qj\snext0 Normal;}{\s20\qc Notice;}{\s21\ql Plain left;}}
\pard Normal paragraph\par
\pard\s20 Notice paragraph\par
\pard\s20\qr Own right\par
\pard\s21 Left style\par
\pard\s0\ql Own left\par}`;
    const { doc } = readRtf(text(src));
    expect(doc.paras.map((p) => p.align)).toEqual(['justify', 'center', 'right', 'left', 'left']);
    const bare = readRtf(text(String.raw`{\rtf1\ansi\deff0{\stylesheet{\s0 Normal;}}\pard Nothing says\par}`)).doc;
    expect(bare.paras[0].align).toBe('left');
  });

  it('reads binary picture data past a count that is too large without swallowing the rest', () => {
    const data = String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x41);
    const src = `{\\rtf1\\ansi\\deff0 {\\pict\\pngblip\\picw1\\pich1\\bin99999 ${data}}\\par After the picture.\\par}`;
    const { doc } = readRtf(latin1(src));
    expect(rt.plainText(doc.runs)).toContain('After the picture.');
    expect(asText(fromDataUrl((objectsOf(doc, 'picture')[0] as { src: string }).src).bytes)).toBe(data);
    // and a large picture's bytes come through as they are
    const big = Uint8Array.from({ length: 1 << 20 }, (_, i) => (i * 7 + 3) & 0xff);
    const head = latin1(`{\\rtf1\\ansi\\deff0 {\\pict\\pngblip\\picw1\\pich1\\bin${big.length} `);
    const tail = latin1('}\\par}');
    const whole = new Uint8Array(head.length + big.length + tail.length);
    whole.set(head); whole.set(big, head.length); whole.set(tail, head.length + big.length);
    const got = fromDataUrl((objectsOf(readRtf(whole).doc, 'picture')[0] as { src: string }).src).bytes;
    expect(got.length).toBe(big.length);
    expect(got[12345]).toBe(big[12345]);
  });

  it('keeps a picture in a footnote in a table cell in the footnote', () => {
    const src = String.raw`{\rtf1\ansi\deff0 \trowd\trgaph108\cellx3000\pard\intbl Cell{\super\chftn}{\footnote\plain Note {\pict\pngblip\picw1\pich1\picwgoal720\pichgoal720 ${pngHex}}}\cell\row\pard After\par}`;
    const { doc } = readRtf(text(src));
    const table = objectsOf(doc, 'table')[0] as Extract<DocObject, { kind: 'table' }>;
    const cellRuns = table.table.rows[0][0].runs;
    expect(cellRuns.some((r) => r.obj !== undefined && doc.objects[r.obj]?.kind === 'picture')).toBe(false);
    const note = objectsOf(doc, 'note')[0] as Extract<DocObject, { kind: 'note' }>;
    expect(note.runs.some((r) => r.obj !== undefined && doc.objects[r.obj]?.kind === 'picture')).toBe(true);
  });

  it('writes the links in a bibliography\'s entries, and a link on a picture', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const ref = { ...blankRef('article'), id: 'r-a', authors: ['Researcher, Example'], title: 'First Example', journal: 'J. Example Lab', year: '2020' };
    const t: DocText = {
      ...docOf([{ runs: [{ ...N, obj: 1, text: '￼' }, { ...N, obj: 3, link: 'https://example.org/picture', text: '￼' }] }, { runs: [{ ...N, obj: 2, text: '￼' }] }]),
      references: [ref],
      objects: {
        1: { kind: 'cite', refs: ['r-a'] },
        2: { kind: 'bib', live: { for: 'r-a', entries: [{ label: '[1]', pieces: [{ text: 'First Example. ' }, { text: 'doi:10.1000/example', link: 'https://doi.org/10.1000/example' }] }] } },
        3: { kind: 'picture', src: PNG, w: 30, h: 15, px: { w: 1, h: 1 } },
      },
    };
    const { doc } = readRtf(await writeRtf(t));
    expect(doc.runs.find((r) => r.text.includes('doi:10.1000/example'))?.link).toBe('https://doi.org/10.1000/example');
    expect(doc.runs.find((r) => r.text.includes('First Example'))?.link).toBeUndefined();
    const pic = doc.runs.find((r) => r.obj !== undefined && doc.objects[r.obj]?.kind === 'picture');
    expect(pic?.link).toBe('https://example.org/picture');
  });

  it('says so when a note, a text box or a table inside another is left out', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const inner = { kind: 'textbox' as const, w: 50, float: { wrap: 'square' as const, x: 0, y: 0 }, runs: [{ ...N, text: 'inner' }] };
    const cases: Record<string, DocText['objects']> = {
      'a note in a text box': { 1: { kind: 'textbox', w: 100, float: { wrap: 'square', x: 0, y: 0 }, runs: [{ ...N, text: 'x' }, { ...N, obj: 2, text: '￼' }] }, 2: { kind: 'note', runs: [{ ...N, text: 'n' }] } },
      'a text box in a note': { 1: { kind: 'note', runs: [{ ...N, text: 'x' }, { ...N, obj: 2, text: '￼' }] }, 2: inner },
      'a text box in a text box': { 1: { kind: 'textbox', w: 100, float: { wrap: 'square', x: 0, y: 0 }, runs: [{ ...N, text: 'x' }, { ...N, obj: 2, text: '￼' }] }, 2: inner },
      'a table in a note': { 1: { kind: 'note', runs: [{ ...N, text: 'x' }, { ...N, obj: 2, text: '￼' }] }, 2: { kind: 'table', table: { cols: [50], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 't' }] }]] } } },
    };
    for (const [name, objects] of Object.entries(cases)) {
      const warned: string[] = [];
      const t: DocText = { ...docOf([{ runs: [{ ...N, text: 'Text' }, { ...N, obj: 1, text: '￼' }] }]), objects };
      await writeRtf(t, { warn: (m) => warned.push(m) });
      expect(warned.length, name).toBeGreaterThan(0);
    }
  });
});
