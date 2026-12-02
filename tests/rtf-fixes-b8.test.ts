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
    const ref = { ...blankRef('article'), id: 'r-1', authors: ['Doe, Jane'], title: 'An Example', journal: 'J. Example', year: '2020', volume: '1', pages: '1–2' };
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
      { ...blankRef('article'), id: 'r-a', authors: ['Doe, Jane'], title: 'First Example', journal: 'J. Example', year: '2020', volume: '1', pages: '1–2' },
      { ...blankRef('article'), id: 'r-b', authors: ['Roe, Richard'], title: 'Second Example', journal: 'J. Example', year: '2021', volume: '2', pages: '3–4' },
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
    expect(doc.paras[5].startAt).toBe(4);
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
    const t: DocText = { ...d, runs: [{ ...N, text: 'Left\nJustified' }], paras: [{ align: 'left' }, {}] };
    const { doc } = readRtf(await writeRtf(t));
    expect(doc.paras[0].align).toBe('left');
    expect(doc.paras[1].align).toBe('justify');
    // no \q word: RTF's default, left
    const plain = readRtf(text(String.raw`{\rtf1\ansi\deff0 \pard\sa200 No alignment\par}`)).doc;
    expect(plain.paras[0].align).toBe('left');
  });
});
