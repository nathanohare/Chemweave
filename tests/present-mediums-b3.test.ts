// @vitest-environment jsdom
//
// PowerPoint reading and canvas slides (coordinators #232, #234): a slide on a second master shows
// that master's theme; a slide's own color map reaches its background; each slide keeps its own
// footer text; every equation in a text box comes in; and a canvas slide saved as a slide for each
// keyframe keeps Set Up Show's range, its custom shows (repeats included) and every comment.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck, showsFooter, footerText } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const CLRMAP = 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"';
const theme = (accent1: string, font: string) => `${H}<a:theme xmlns:a="${NS.a}" name="Example"><a:themeElements><a:clrScheme name="Example"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="0C2340"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="${accent1}"/></a:accent1><a:accent2><a:srgbClr val="0C2340"/></a:accent2></a:clrScheme>` +
  `<a:fontScheme name="Example"><a:majorFont><a:latin typeface="${font}"/></a:majorFont><a:minorFont><a:latin typeface="${font}"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`;
/** A shape filled with the theme's first accent color. */
const accentBox = (id: number, name: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 200, 100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;
const footer = (id: number, text: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Footer ${id}"/><p:cNvSpPr/><p:nvPr><p:ph type="ftr" sz="quarter" idx="11"/></p:nvPr></p:nvSpPr><p:spPr>${xf(300, 500, 360, 20)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;

interface SlideSpec { tree: string; after?: string; master?: 1 | 2; before?: string }

/**
 * A deck shaped like one PowerPoint saves: master 1 (theme accent1 orange, Georgia) and, when
 * asked, master 2 (its own theme: accent1 green, Courier New), each with a Blank layout.
 */
function powerPointDeck(slides: SlideSpec[], o: { masterBg?: string } = {}): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const masters = slides.some((s) => s.master === 2) ? [1, 2] : [1];
  const mIds = masters.map((k) => pkg.relate(P, REL.slideMaster, `slideMasters/slideMaster${k}.xml`));
  const sIds = slides.map((_, i) => pkg.relate(P, REL.slide, `slides/slide${i + 1}.xml`));
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst>${mIds.map((r, i) => `<p:sldMasterId id="${2147483648 + i * 10}" r:id="${r}"/>`).join('')}</p:sldMasterIdLst><p:sldIdLst>${sIds.map((r, i) => `<p:sldId id="${256 + i}" r:id="${r}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  for (const k of masters) {
    const M = `ppt/slideMasters/slideMaster${k}.xml`;
    pkg.relate(M, REL.theme, `../theme/theme${k}.xml`);
    pkg.add(`ppt/theme/theme${k}.xml`, k === 1 ? theme('E87722', 'Georgia') : theme('2E7D32', 'Courier New'), ct('theme'));
    const lRel = pkg.relate(M, REL.slideLayout, `../slideLayouts/slideLayout${k}.xml`);
    pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:bg><p:bgPr>${o.masterBg ?? '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>'}<a:effectLst/></p:bgPr></p:bg><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap ${CLRMAP}/><p:sldLayoutIdLst><p:sldLayoutId id="${2147483649 + k * 10}" r:id="${lRel}"/></p:sldLayoutIdLst>` +
      '<p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4000"><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2400"><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>', ct('presentationml.slideMaster'));
    pkg.relate(`ppt/slideLayouts/slideLayout${k}.xml`, REL.slideMaster, `../slideMasters/slideMaster${k}.xml`);
    pkg.add(`ppt/slideLayouts/slideLayout${k}.xml`, `${H}<p:sldLayout ${X} type="blank"><p:cSld name="Blank"><p:spTree>${GRP}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  }
  slides.forEach((s, i) => {
    const S = `ppt/slides/slide${i + 1}.xml`;
    pkg.relate(S, REL.slideLayout, `../slideLayouts/slideLayout${s.master ?? 1}.xml`);
    pkg.add(S, `${H}<p:sld ${X}><p:cSld>${s.before ?? ''}<p:spTree>${GRP}${s.tree}</p:spTree></p:cSld>${s.after ?? ''}</p:sld>`, ct('presentationml.slide'));
  });
  return pkg.build();
}

const fills = (s: { contents: { shapes: { fill?: string | null; color?: string; filled?: boolean }[] } }) => s.contents.shapes.map((x) => (x.fill ?? x.color ?? '').toLowerCase());

describe('a deck with two masters (coordinators #234)', () => {
  it('reads a slide on the second master\'s layout with that master\'s theme colors', () => {
    const got = readPptx(powerPointDeck([{ tree: accentBox(2, 'A') }, { tree: accentBox(2, 'B'), master: 2 }]));
    expect(got.slides).toHaveLength(2);
    expect(fills(got.slides[0]).join(' ')).toContain('e87722');
    expect(fills(got.slides[1]).join(' ')).toContain('2e7d32');
    expect(fills(got.slides[1]).join(' ')).not.toContain('e87722');
  });

  it('shows the second master\'s own background on its slides', () => {
    const bytes = powerPointDeck([{ tree: '' }, { tree: '', master: 2 }]);
    const z = unzipSync(bytes);
    const m2 = 'ppt/slideMasters/slideMaster2.xml';
    z[m2] = strToU8(strFromU8(z[m2]).replace('<a:srgbClr val="FFFFFF"/>', '<a:srgbClr val="C00000"/>'));
    const got = readPptx(zipSync(z));
    expect(JSON.stringify(got.slides[0].background ?? null).toLowerCase()).not.toContain('c00000');
    expect(JSON.stringify(got.slides[1].background ?? null).toLowerCase()).toContain('#c00000');
  });
});

describe('a slide\'s own color map (coordinators #234)', () => {
  const dark = `<p:clrMapOvr><a:overrideClrMapping bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:clrMapOvr>`;
  const bg = (b: unknown) => JSON.stringify(b ?? null).toLowerCase();

  it('reaches the slide\'s own background', () => {
    const got = readPptx(powerPointDeck([{ tree: '', before: '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>', after: dark }]));
    expect(bg(got.slides[0].background)).toContain('#000000');
  });

  it('reaches the master\'s background a slide shows through it', () => {
    const got = readPptx(powerPointDeck([{ tree: '', after: dark }, { tree: '' }], { masterBg: '<a:solidFill><a:schemeClr val="bg1"/></a:solidFill>' }));
    expect(bg(got.slides[0].background)).toContain('#000000');
    expect(bg(got.slides[1].background)).not.toContain('#000000');
  });
});

describe('each slide\'s own footer text (coordinators #234)', () => {
  it('keeps a footer whose text differs from the other slides\'', () => {
    const got = readPptx(powerPointDeck([{ tree: footer(3, 'Example Lab') }, { tree: footer(3, 'Draft') }, { tree: footer(3, 'Example Lab') }]));
    expect(got.master.footer).toBe('Example Lab');
    expect(got.slides[0].hf?.footerText).toBeUndefined();
    expect(got.slides[1].hf?.footerText).toBe('Draft');
    expect(footerText(got.master, got.slides[1].hf)).toBe('Draft');
    expect(showsFooter(got.master, got.slides[1].layout, got.slides[1].hf)).toBe(true);
  });

  it('takes the text most slides show for the master, and shows nothing for a slide whose footer is left empty', () => {
    const got = readPptx(powerPointDeck([{ tree: footer(3, 'Draft') }, { tree: footer(3, 'Example Lab') }, { tree: footer(3, 'Example Lab') }, { tree: footer(3, '') }]));
    expect(got.master.footer).toBe('Example Lab');
    expect(footerText(got.master, got.slides[0].hf)).toBe('Draft');
    expect(got.slides[1].hf?.footerText).toBeUndefined();
    expect(showsFooter(got.master, got.slides[3].layout, got.slides[3].hf)).toBe(false);
  });

  it('keeps a slide\'s own footer text through a save while its footer is turned off', async () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.addSlide('blank');
    d.setHeaderFooter({ ...d.master, footer: 'Example Lab' }, { number: false, footer: true, date: false });
    d.setHeaderFooter({ ...d.master, footer: 'Draft' }, { number: false, footer: false, date: false }, [1]);
    expect(showsFooter(d.master, d.slides[1].layout, d.slides[1].hf)).toBe(false);
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes, hf: s.hf })) }, opts);
    const back = readPptx(bytes);
    expect(showsFooter(back.master, back.slides[1].layout, back.slides[1].hf)).toBe(false);
    expect(back.slides[1].hf?.footerText).toBe('Draft');
  });

  it('Header & Footer > Apply puts typed footer text on the picked slide alone, as one undo step', () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.addSlide('blank');
    d.addSlide('blank');
    d.setHeaderFooter({ ...d.master, footer: 'Example Lab' }, { number: false, footer: true, date: false });
    d.setHeaderFooter({ ...d.master, footer: 'Draft' }, { number: false, footer: true, date: false }, [1]);
    expect(d.master.footer).toBe('Example Lab');
    expect(footerText(d.master, d.slides[0].hf)).toBe('Example Lab');
    expect(footerText(d.master, d.slides[1].hf)).toBe('Draft');
    expect(footerText(d.master, d.slides[2].hf)).toBe('Example Lab');
    d.undo();
    expect(footerText(d.master, d.slides[1].hf)).toBe('Example Lab');
  });

  it('saves a slide\'s own footer text in a PowerPoint file and reads it back', async () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.addSlide('blank');
    d.setHeaderFooter({ ...d.master, footer: 'Example Lab' }, { number: false, footer: true, date: false });
    d.setHeaderFooter({ ...d.master, footer: 'Draft' }, { number: false, footer: true, date: false }, [1]);
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes, hf: s.hf })) }, opts);
    const back = readPptx(bytes);
    expect(footerText(back.master, back.slides[0].hf)).toBe('Example Lab');
    expect(footerText(back.master, back.slides[1].hf)).toBe('Draft');
  });
});

describe('equations in a PowerPoint text box (coordinators #234)', () => {
  const NS_A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
  const NS_M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
  const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
  const eq = (v: string) => `<a:p><a14:m><m:oMathPara xmlns:m="${NS_M}"><m:oMath><m:r><a:rPr sz="2400"/><m:t>${v}</m:t></m:r></m:oMath></m:oMathPara></a14:m></a:p>`;
  const box = (paras: string) => `<mc:AlternateContent xmlns:mc="${NS_MC}"><mc:Choice xmlns:a14="${NS_A14}" Requires="a14"><p:sp><p:nvSpPr><p:cNvPr id="4" name="TextBox 3"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 300, 200)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="none"/><a:lstStyle/>${paras}</p:txBody></p:sp></mc:Choice><mc:Fallback/></mc:AlternateContent>`;

  it('reads every equation in the box, one under another, not just the first', () => {
    const got = readPptx(powerPointDeck([{ tree: box(eq('x') + eq('y')) }]));
    const maths = got.slides[0].contents.shapes.filter((s) => s.math);
    expect(maths.map((s) => s.math!.tex)).toEqual(['x', 'y']);
    expect(maths[0].y2).toBeLessThanOrEqual(maths[1].y1 + 1e-6);
  });
});

describe('canvas slides saved as a slide for each keyframe (coordinators #232)', () => {
  /** A deck of a plain slide, a canvas slide with three keyframes, and another plain slide. */
  function canvasDeck() {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.addCanvasSlide();
    host.edit('Atom', () => { host.addAtom(3000, 200); });
    d.setCanvas({ keys: [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 960, y: 0, zoom: 1 }, { id: 3, x: 1920, y: 0, zoom: 1 }] });
    d.addSlide('blank');
    return d;
  }
  const data = (d: Deck, settings: object, comments?: (i: number) => unknown) => ({
    size: d.size, master: d.master, settings,
    slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes, canvas: s.canvas, anims: s.anims, ...(comments?.(i) ? { comments: comments(i) } : {}) })),
  }) as never;

  it('saves From/To counting the keyframe slides, and reads it back counting the canvas as one', async () => {
    const d = canvasDeck();
    // slides 2 to 3 of the deck: the canvas (file slides 2 to 4) and the slide after it (file slide 5)
    const bytes = await writePptx(data(d, { show: { type: 'speaker', from: 2, to: 3 } }), opts);
    const props = strFromU8(unzipSync(bytes)['ppt/presProps.xml']);
    expect(props).toContain('<p:sldRg st="2" end="5"/>');
    const back = readPptx(bytes);
    expect(back.settings?.show).toMatchObject({ from: 2, to: 3 });
    // only the canvas slide: its three keyframe slides
    const only = await writePptx(data(d, { show: { type: 'speaker', from: 2, to: 2 } }), opts);
    expect(strFromU8(unzipSync(only)['ppt/presProps.xml'])).toContain('<p:sldRg st="2" end="4"/>');
    expect(readPptx(only).settings?.show).toMatchObject({ from: 2, to: 2 });
  });

  it('saves a custom show with every keyframe slide, and keeps a slide the show plays twice', async () => {
    const d = canvasDeck();
    const [a, canvas, c] = d.slides.map((s) => s.id!);
    const bytes = await writePptx(data(d, { customShows: [{ id: 0, name: 'Short', slides: [canvas, c, canvas, a] }] }), opts);
    const pres = strFromU8(unzipSync(bytes)['ppt/presentation.xml']);
    const list = /<p:custShow [^>]*><p:sldLst>(.*?)<\/p:sldLst>/.exec(pres)![1];
    expect(list.match(/<p:sld /g)).toHaveLength(3 + 1 + 3 + 1);
    const back = readPptx(bytes);
    expect(back.settings?.customShows?.[0].slides).toEqual([1, 2, 1, 0]);
    // the canvas twice running: twice still
    const twice = await writePptx(data(d, { customShows: [{ id: 0, name: 'Twice', slides: [canvas, canvas, a] }] }), opts);
    expect(readPptx(twice).settings?.customShows?.[0].slides).toEqual([1, 1, 0]);
  });

  it('numbers the comments of every keyframe slide afresh when they are joined again', async () => {
    const d = canvasDeck();
    const note = (text: string, x: number) => ({ id: 0, x, y: 10, author: 'Researcher', date: '2026-01-01T00:00:00.000Z', text });
    const bytes = await writePptx(data(d, {}, (i) => (i === 1 ? [note('First', 10), { ...note('Second', 40), id: 1 }] : undefined)), opts);
    // PowerPoint's comments put on the second keyframe slide too (as a person reviewing the file would)
    const z = unzipSync(bytes);
    const rels = strFromU8(z['ppt/slides/_rels/slide2.xml.rels']);
    const cmRel = /<Relationship [^>]*Type="[^"]*\/comments"[^>]*\/>/.exec(rels)![0];
    const r3 = 'ppt/slides/_rels/slide3.xml.rels';
    z[r3] = strToU8(strFromU8(z[r3]).replace('</Relationships>', cmRel.replace(/Id="[^"]*"/, 'Id="rId900"') + '</Relationships>'));
    const back = readPptx(zipSync(z));
    expect(back.slides).toHaveLength(3);
    const cms = back.slides[1].comments ?? [];
    expect(cms.map((c) => c.text)).toEqual(['First', 'Second', 'First', 'Second']);
    expect(new Set(cms.map((c) => c.id)).size).toBe(4);
  });
});
