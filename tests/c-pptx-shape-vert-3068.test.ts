// @vitest-environment jsdom
//
// A shape's text direction saved back to PowerPoint, and Joback estimates for a radical drawn on a
// sulfur (coordinators #3068). Every file here is built in the test itself, as PowerPoint writes one
// (ECMA-376 Part 1: 21.1.2.1.1 bodyPr and its `vert`, 20.1.10.82 ST_TextVerticalType). Nothing was
// made by PowerPoint.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Package, NS, REL as PREL } from '../src/io/ooxml';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { Deck, byBox } from '../src/deck/deck';
import { Doc, type Caption } from '../src/model';
import { joback } from '../src/chem/analysis';

const EMU = 12700;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const S1 = 'ppt/slides/slide1.xml';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;

/** A one-slide deck with one layout, each built here. */
function pptDeck(body: string, layoutTree = '', masterTree = ''): Uint8Array {
  const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.relate('', PREL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, PREL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, PREL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  pkg.relate(M, PREL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}${masterTree}</p:spTree></p:cSld>`
    + `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`
    + `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, PREL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="titleOnly" preserve="1"><p:cSld name="Title Only"><p:spTree>${GRP}${layoutTree}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S1, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(S1, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${body}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

// 20.1.10.82 ST_TextVerticalType: a shape's own text direction, which this program shows running across
describe('a filled shape whose text runs down or is stacked', () => {
  const shape = (vert: string) => `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(40, 40, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr><p:txBody><a:bodyPr vert="${vert}" wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>Stacked</a:t></a:r></a:p></p:txBody></p:sp>`;
  const saved = async (vert: string): Promise<string> => {
    const got = readPptx(pptDeck(shape(vert)));
    const doc = new Doc();
    doc.style = { ...got.master.drawing };
    doc.restoreContents(got.slides[0].contents);
    const again = await writePptx({ size: Deck.blank(new Doc()).size, master: got.master, slides: [{ id: 1, layout: got.slides[0].layout, doc, notes: '' }] } as DeckData, opts);
    return strFromU8(unzipSync(again)[S1]);
  };

  it('keeps the direction when the file is saved again', async () => {
    for (const vert of ['wordArtVert', 'wordArtVertRtl', 'vert', 'vert270', 'eaVert', 'mongolianVert']) expect(await saved(vert), vert).toContain(`vert="${vert}"`);
  });

  it('says that a turned direction it shows across is saved back', () => {
    const said = (vert: string): string[] => [...readPptx(pptDeck(shape(vert))).warnings];
    for (const vert of ['vert', 'vert270', 'eaVert']) expect(said(vert).join(' '), vert).toMatch(/turned a quarter in a shape/);
    expect(said('wordArtVert').join(' ')).toMatch(/stacked letter under letter/);
    expect(said('horz').join(' ')).not.toMatch(/turned a quarter/);
  });

  it('writes no direction for a shape whose text ran across', async () => {
    expect(await saved('horz')).not.toMatch(/<a:bodyPr[^>]*vert="/);
  });

  it('gives the shape the direction its file had', () => {
    const got = readPptx(pptDeck(shape('wordArtVert')));
    const doc = new Doc();
    doc.style = { ...got.master.drawing };
    doc.restoreContents(got.slides[0].contents);
    expect([...doc.shapes.values()].find((s) => s.text)!.textDir).toBe('wordArtVert');
  });
});

// Joback and Reid, Chem. Eng. Commun. 1987, 57, 233: the method's groups are for molecules with no unpaired electron
describe('Joback estimates for a radical drawn on a sulfur', () => {
  // (the RDKit build has no types of its own)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
  const jsonOf = (smiles: string): string => { const m = RDKit.get_mol(smiles) as { get_json(): string; delete(): void }; try { return m.get_json(); } finally { m.delete(); } };
  /** The structure with an unpaired electron on its first atom of that element, as the radical dot draws one. */
  const withDot = (smiles: string, z: number): string => {
    const j = JSON.parse(jsonOf(smiles)) as { defaults?: { atom?: { z?: number } }; molecules: { atoms: { z?: number; nRad?: number }[] }[] };
    const at = j.molecules[0].atoms.find((a) => (a.z ?? j.defaults?.atom?.z ?? 6) === z);
    at!.nRad = 1;
    return JSON.stringify(j);
  };

  it('gives none for a dot on a sulfur that has its two bonds', () => {
    const out = joback(withDot('CSC', 16));
    expect([out.tb, out.tm]).toEqual([null, null]);
    expect(out.missing).toMatch(/without unpaired electrons/);
  });

  it('still calls a sulfur with one bond and no hydrogen a sulfur radical', () => {
    expect(joback(jsonOf('C[S]')).missing).toMatch(/sulfur radical/);
  });

  it('gives none for a dot on a sulfur that keeps its hydrogen', () => {
    // (a thiol's S with a dot on it: one bond, one hydrogen and an unpaired electron, which is no thiyl radical)
    expect(joback(withDot('CS', 16)).missing).toMatch(/without unpaired electrons/);
  });

  it('leaves a sulfide with no dot on it estimated', () => {
    // (no source needed: nothing here is compared with a measured value; the test only checks that the estimate is not refused)
    expect(joback(jsonOf('CSC')).missing ?? '').toBe('');
    expect(joback(jsonOf('CSC')).tb).not.toBeNull();
  });
});
