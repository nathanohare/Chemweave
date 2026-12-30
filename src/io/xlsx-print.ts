// .xlsx parts for printing and for objects floating over the cells, following ECMA-376 part 1:
// page setup (18.3.1.62-64, printOptions, pageMargins, pageSetup, headerFooter, rowBreaks and
// colBreaks), the print area and print titles (the defined names _xlnm.Print_Area and
// _xlnm.Print_Titles, 18.2.5), and pictures, shapes and text boxes in the sheet's drawing part
// (SpreadsheetML drawing, 20.5).

import { xml, xmlAttr, hex6, kids, kid, rAttr, bareFormula, emuOf } from './ooxml';
import { applyColorMods, dmlFraction, opacityOf, partsColorHex, systemColorHex } from './dml-color';
import { adjustGdFor, avLst, readAdjustGd } from './picture-xml';
import { colName, quoteSheet, MAX_COLS, MAX_ROWS, Range, colIndex } from '../sheet/refs';
import { PageSetup, SHEET_PAPERS, paperFromCode, headerFooterText, readHeaderFooter, isDefaultSetup, DEFAULT_MARGINS, HeaderFooter } from '../sheet/page-setup';
import { inkGeomXml, inkLnXml, readInkXml } from './ink-xml';
import { inkAlt, inkXfrmXml, keptInksInOrder, type KeptInk, type OfficeInk } from './inkml';
import { inkFileName, inkTag, pagePenField } from '../design/ink';
import { isSheetInk, sheetInkLine } from '../sheet/sheet-ink';
import { SheetObject, ShapeKind, objectLook, isLine, newObjectId, pictureCrop, pictureClip } from '../sheet/sheet-objects';
import { presetColorHex } from '../css-colors';
import { lastStart } from '../text/paragraphs';
import { trimEndNewlines } from '../text/space-runs';

const isOn = (v: string | null | undefined) => v === '1' || v === 'true';
const num = (v: string | null | undefined, d: number) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));

// ---------------------------------------------------------------- page setup: writing

/** The sheet's page setup as the worksheet's elements, each in its place in the schema's order. */
export function pageSetupXml(ps: PageSetup | null): { fitToPage: boolean; printOptions: string; pageMargins: string; pageSetup: string; headerFooter: string; breaks: string } {
  const m = ps?.margins ?? DEFAULT_MARGINS;
  const pageMargins = `<pageMargins left="${m.left}" right="${m.right}" top="${m.top}" bottom="${m.bottom}" header="${m.header}" footer="${m.footer}"/>`;
  if (!ps || isDefaultSetup(ps)) return { fitToPage: false, printOptions: '', pageMargins, pageSetup: '', headerFooter: '', breaks: '' };
  const opts = `${ps.headings ? ' headings="1"' : ''}${ps.gridlines ? ' gridLines="1"' : ''}${ps.centerH ? ' horizontalCentered="1"' : ''}${ps.centerV ? ' verticalCentered="1"' : ''}`;
  const attrs: string[] = [];
  if (ps.paper) attrs.push(`paperSize="${SHEET_PAPERS[ps.paper].code}"`);
  else if (ps.paperCode) attrs.push(`paperSize="${ps.paperCode}"`);
  if (ps.paperOwn && !ps.paper && !ps.paperCode && ps.paperOwn.code !== undefined) attrs.push(`paperSize="${ps.paperOwn.code}"`);
  if (ps.paperOwn) attrs.push(`paperHeight="${xmlAttr(ps.paperOwn.height)}"`, `paperWidth="${xmlAttr(ps.paperOwn.width)}"`);
  if (ps.scale && ps.scale !== 100) attrs.push(`scale="${Math.round(ps.scale)}"`);
  // (a first page number of 1 from a file restarts the numbering at this sheet when the workbook is printed)
  if (ps.firstPage !== undefined) attrs.push(`firstPageNumber="${ps.firstPage}"`);
  if (ps.fit) attrs.push(`fitToWidth="${ps.fit.wide}"`, `fitToHeight="${ps.fit.tall}"`);
  if (ps.order === 'over') attrs.push('pageOrder="overThenDown"');
  if (ps.orientation) attrs.push(`orientation="${ps.orientation}"`);
  if (ps.firstPage !== undefined) attrs.push('useFirstPageNumber="1"');
  const hf = (tag: string, h: HeaderFooter | undefined) => {
    const t = headerFooterText(h);
    return t ? `<${tag}>${xml(t)}</${tag}>` : '';
  };
  const first = ps.differentFirst ? hf('firstHeader', ps.firstHeader) + hf('firstFooter', ps.firstFooter) : '';
  const even = (tag: string, t: string | undefined) => (t ? `<${tag}>${xml(t)}</${tag}>` : '');
  const body = hf('oddHeader', ps.header) + hf('oddFooter', ps.footer) + even('evenHeader', ps.even?.header) + even('evenFooter', ps.even?.footer) + first;
  const headerFooter = body || ps.differentFirst || ps.even ? `<headerFooter${ps.even ? ' differentOddEven="1"' : ''}${ps.differentFirst ? ' differentFirst="1"' : ''}>${body}</headerFooter>` : '';
  const brk = (tag: string, list: number[] | undefined, max: number) => list?.length
    ? `<${tag} count="${list.length}" manualBreakCount="${list.length}">${list.map((i) => `<brk id="${i}" max="${max}" man="1"/>`).join('')}</${tag}>`
    : '';
  return {
    fitToPage: !!ps.fit,
    printOptions: opts ? `<printOptions${opts}/>` : '',
    pageMargins,
    pageSetup: attrs.length ? `<pageSetup ${attrs.join(' ')}/>` : '',
    headerFooter,
    breaks: brk('rowBreaks', ps.rowBreaks, MAX_COLS - 1) + brk('colBreaks', ps.colBreaks, MAX_ROWS - 1),
  };
}

const absBlock = (R: Range) => `$${colName(R.c1)}$${R.r1 + 1}:$${colName(R.c2)}$${R.r2 + 1}`;

/** The print area and print titles as the workbook's defined names for a sheet. */
export function printNames(ps: PageSetup | null, sheetName: string, sheetIndex: number): string[] {
  if (!ps) return [];
  const q = quoteSheet(sheetName);
  const out: string[] = [];
  if (ps.printArea?.length) out.push(`<definedName name="_xlnm.Print_Area" localSheetId="${sheetIndex}">${xml(ps.printArea.map((R) => `${q}!${absBlock(R)}`).join(','))}</definedName>`);
  const titles: string[] = [];
  if (ps.titleCols) titles.push(`${q}!$${colName(ps.titleCols[0])}:$${colName(ps.titleCols[1])}`);
  if (ps.titleRows) titles.push(`${q}!$${ps.titleRows[0] + 1}:$${ps.titleRows[1] + 1}`);
  if (titles.length) out.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${sheetIndex}">${xml(titles.join(','))}</definedName>`);
  return out;
}

// ---------------------------------------------------------------- page setup: reading

/** The parts of a defined name's formula: each sheet!block, the sheet name unquoted. */
function refList(text: string): { sheet: string; ref: string }[] {
  const out: { sheet: string; ref: string }[] = [];
  let i = 0;
  while (i < text.length) {
    let sheet = '';
    if (text[i] === "'") {
      i++;
      while (i < text.length) {
        if (text[i] === "'" && text[i + 1] === "'") { sheet += "'"; i += 2; continue; }
        if (text[i] === "'") { i++; break; }
        sheet += text[i++];
      }
    } else {
      while (i < text.length && text[i] !== '!') sheet += text[i++];
    }
    if (text[i] !== '!') break;
    i++;
    let ref = '';
    while (i < text.length && text[i] !== ',') ref += text[i++];
    out.push({ sheet, ref: ref.trim() });
    i++;
  }
  return out;
}

/** A block like $A$1:$D$20, A1, $1:$2 (whole rows) or $A:$B (whole columns). */
export function readBlock(ref: string): Range | null {
  const t = ref.replace(/\$/g, '').toUpperCase();
  const [a, b = a] = t.split(':');
  const cell = /^([A-Z]{1,3})(\d+)$/;
  const ma = cell.exec(a), mb = cell.exec(b);
  // Excel never writes a row or column outside the sheet, so such a block is from a damaged file: drop it.
  const rowOk = (r: number) => Number.isInteger(r) && r >= 0 && r < MAX_ROWS;
  const colOk = (c: number) => c >= 0 && c < MAX_COLS;
  if (ma && mb) {
    const r1 = Number(ma[2]) - 1, r2 = Number(mb[2]) - 1, c1 = colIndex(ma[1]), c2 = colIndex(mb[1]);
    if (!rowOk(r1) || !rowOk(r2) || !colOk(c1) || !colOk(c2)) return null;
    return { r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) };
  }
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
    const r1 = Number(a) - 1, r2 = Number(b) - 1;
    if (!rowOk(r1) || !rowOk(r2)) return null;
    return { r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: 0, c2: MAX_COLS - 1 };
  }
  if (/^[A-Z]{1,3}$/.test(a) && /^[A-Z]{1,3}$/.test(b)) {
    const c1 = colIndex(a), c2 = colIndex(b);
    if (!colOk(c1) || !colOk(c2)) return null;
    return { r1: 0, r2: MAX_ROWS - 1, c1: Math.min(c1, c2), c2: Math.max(c1, c2) };
  }
  return null;
}

/** A sheet's page setup from its worksheet and the workbook's defined names (null: Excel's defaults). */
export function readPageSetup(ws: Element, names: Element[], sheetName: string, sheetIndex: number): PageSetup | null {
  const ps: PageSetup = {};
  const po = kid(ws, 'printOptions');
  if (po) {
    if (isOn(po.getAttribute('gridLines'))) ps.gridlines = true;
    if (isOn(po.getAttribute('headings'))) ps.headings = true;
    if (isOn(po.getAttribute('horizontalCentered'))) ps.centerH = true;
    if (isOn(po.getAttribute('verticalCentered'))) ps.centerV = true;
  }
  const pm = kid(ws, 'pageMargins');
  if (pm) {
    const m = {
      left: num(pm.getAttribute('left'), DEFAULT_MARGINS.left), right: num(pm.getAttribute('right'), DEFAULT_MARGINS.right),
      top: num(pm.getAttribute('top'), DEFAULT_MARGINS.top), bottom: num(pm.getAttribute('bottom'), DEFAULT_MARGINS.bottom),
      header: num(pm.getAttribute('header'), DEFAULT_MARGINS.header), footer: num(pm.getAttribute('footer'), DEFAULT_MARGINS.footer),
    };
    const same = (Object.keys(m) as (keyof typeof m)[]).every((k) => Math.abs(m[k] - DEFAULT_MARGINS[k]) < 1e-6);
    if (!same) ps.margins = m;
  }
  const setup = kid(ws, 'pageSetup');
  const fitOn = isOn(kid(ws, 'sheetPr', 'pageSetUpPr')?.getAttribute('fitToPage'));
  if (setup) {
    const code = num(setup.getAttribute('paperSize'), 1), paper = paperFromCode(code);
    if (setup.hasAttribute('paperSize')) {
      if (paper) ps.paper = paper;
      else if (Number.isInteger(code) && code > 0 && code < 2 ** 31) ps.paperCode = code;
    }
    // (18.18.57 ST_PositiveUniversalMeasure: a number and its unit)
    const width = setup.getAttribute('paperWidth') ?? '', height = setup.getAttribute('paperHeight') ?? '';
    const measure = /^\d{1,6}(?:\.\d{1,9})?(?:mm|cm|in|pt|pc|pi)$/;
    if (measure.test(width) && measure.test(height)) ps.paperOwn = { width, height, ...(!ps.paper && !ps.paperCode && code === 0 ? { code } : {}) };
    const o = setup.getAttribute('orientation');
    if (o === 'landscape' || o === 'portrait') ps.orientation = o;
    const scale = num(setup.getAttribute('scale'), 100);
    if (scale !== 100) ps.scale = Math.min(400, Math.max(10, scale));
    if (setup.getAttribute('pageOrder') === 'overThenDown') ps.order = 'over';
    if (isOn(setup.getAttribute('useFirstPageNumber'))) ps.firstPage = num(setup.getAttribute('firstPageNumber'), 1);
  }
  if (fitOn) ps.fit = { wide: num(setup?.getAttribute('fitToWidth'), 1), tall: num(setup?.getAttribute('fitToHeight'), 1) };
  const hf = kid(ws, 'headerFooter');
  if (hf) {
    ps.header = readHeaderFooter(kid(hf, 'oddHeader')?.textContent);
    ps.footer = readHeaderFooter(kid(hf, 'oddFooter')?.textContent);
    if (isOn(hf.getAttribute('differentOddEven'))) {
      const header = kid(hf, 'evenHeader')?.textContent, footer = kid(hf, 'evenFooter')?.textContent;
      ps.even = { ...(header ? { header } : {}), ...(footer ? { footer } : {}) };
    }
    if (isOn(hf.getAttribute('differentFirst'))) {
      ps.differentFirst = true;
      ps.firstHeader = readHeaderFooter(kid(hf, 'firstHeader')?.textContent);
      ps.firstFooter = readHeaderFooter(kid(hf, 'firstFooter')?.textContent);
    }
  }
  // (those Excel put in itself have no man, off by default: ECMA-376 Part 1, 18.3.1.3)
  const breaks = (tag: string) => {
    const list = kids(kid(ws, tag), 'brk').filter((b) => isOn(b.getAttribute('man'))).map((b) => num(b.getAttribute('id'), 0)).filter((i) => i > 0);
    return list.length ? [...new Set(list)].sort((a, b) => a - b) : undefined;
  };
  ps.rowBreaks = breaks('rowBreaks');
  ps.colBreaks = breaks('colBreaks');
  for (const d of names) {
    const name = d.getAttribute('name');
    if (name !== '_xlnm.Print_Area' && name !== '_xlnm.Print_Titles') continue;
    const local = d.getAttribute('localSheetId');
    const refs = refList(bareFormula(d.textContent).trimStart());
    if (local !== null ? Number(local) !== sheetIndex : !refs.some((r) => r.sheet === sheetName)) continue;
    const blocks = refs.filter((r) => local !== null || r.sheet === sheetName).map((r) => readBlock(r.ref)).filter((R): R is Range => !!R);
    if (name === '_xlnm.Print_Area') {
      if (blocks.length) ps.printArea = blocks;
    } else {
      for (const R of blocks) {
        if (R.c1 === 0 && R.c2 >= MAX_COLS - 1) ps.titleRows = [R.r1, R.r2];
        else if (R.r1 === 0 && R.r2 >= MAX_ROWS - 1) ps.titleCols = [R.c1, R.c2];
      }
    }
  }
  for (const k of Object.keys(ps) as (keyof PageSetup)[]) if (ps[k] === undefined) delete ps[k];
  return isDefaultSetup(ps) ? null : ps;
}

// ---------------------------------------------------------------- objects: writing

const PX = 9525;
const PRESET: Record<ShapeKind, string> = {
  rect: 'rect', roundRect: 'roundRect', ellipse: 'ellipse', triangle: 'triangle', diamond: 'diamond', pentagon: 'pentagon', hexagon: 'hexagon', star5: 'star5',
  rightArrow: 'rightArrow', leftArrow: 'leftArrow', upArrow: 'upArrow', downArrow: 'downArrow', line: 'line', arrow: 'straightConnector1',
};

type Corner = { col: number; colOff: number; row: number; rowOff: number };

const solid = (c: string) => `<a:solidFill><a:srgbClr val="${hex6(c)}"/></a:solidFill>`;

/** An anchor's corner: its cell, and how far into it. */
const corner = (tag: string, c: Corner) => `<xdr:${tag}><xdr:col>${c.col}</xdr:col><xdr:colOff>${Math.round(c.colOff * PX)}</xdr:colOff><xdr:row>${c.row}</xdr:row><xdr:rowOff>${Math.round(c.rowOff * PX)}</xdr:rowOff></xdr:${tag}>`;

/**
 * Is an object turned nearer to upright than to its own way round (from 45 up to 135 degrees, and from
 * 225 up to 315)? Excel then anchors it by its box turned a quarter: as wide as the object is high, about
 * the same center. ECMA-376 doesn't say so; LibreOffice's reader of Excel drawings takes the same angles.
 */
export function quarterTurned(rot: number | undefined): boolean {
  const a = (((rot ?? 0) % 180) + 180) % 180;
  return a >= 45 && a < 135;
}

/**
 * One object as a drawing anchor. `pic` is the relationship of a picture's image; `from` and
 * `to` are its corners in cells, `x`, `y` its place on the sheet in pixels (those of the box turned a
 * quarter, for an object quarterTurned). That box can start before the sheet's left or top edge, by `left` and `top`
 * (0 or less), where an anchor can't: the anchor is against the edge then, and the object's own place (its xfrm) says
 * where it is, for this program to read back (readObjects).
 */
export function objectAnchorXml(o: SheetObject, to: Corner, n: number, at: { x: number; y: number; left?: number; top?: number }, pic?: string): string {
  // (the object's own box, unturned, about the same center)
  const box = quarterTurned(o.rot) ? { w: o.h, h: o.w } : { w: o.w, h: o.h };
  const own = { x: at.x + (at.left ?? 0) + (box.w - o.w) / 2, y: at.y + (at.top ?? 0) + (box.h - o.h) / 2 };
  const look = objectLook(o);
  const placement = o.placement ?? (o.kind === 'picture' ? 'oneCell' : 'twoCell');
  const from: Corner = { col: o.at.col, colOff: o.at.dx, row: o.at.row, rowOff: o.at.dy };
  const flips = `${o.flipH ? ' flipH="1"' : ''}${o.flipV ? ' flipV="1"' : ''}`;
  const xfrm = `<a:xfrm${o.rot ? ` rot="${Math.round(o.rot * 60000)}"` : ''}${flips}><a:off x="${Math.round(own.x * PX)}" y="${Math.round(own.y * PX)}"/><a:ext cx="${Math.round(o.w * PX)}" cy="${Math.round(o.h * PX)}"/></a:xfrm>`;
  const name = xmlAttr(o.name ?? defaultName(o, n));
  const descr = o.descr ? ` descr="${xmlAttr(o.descr)}"` : '';
  const ln = look.line === 'none' ? '<a:ln><a:noFill/></a:ln>' : `<a:ln w="${Math.round(look.lineW * 12700)}">${solid(look.line)}${o.shape === 'arrow' ? '<a:tailEnd type="triangle"/>' : ''}</a:ln>`;
  let body: string;
  if (o.kind === 'picture') {
    const crop = pictureCrop(o);
    const prst = pictureClip(o) ?? 'rect';
    body = `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${n}" name="${name}"${descr}/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
      `<xdr:blipFill><a:blip r:embed="${pic}"/>${crop ? `<a:srcRect l="${Math.round(crop.l * 100000)}" t="${Math.round(crop.t * 100000)}" r="${Math.round(crop.r * 100000)}" b="${Math.round(crop.b * 100000)}"/>` : ''}<a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
      `<xdr:spPr>${xfrm}<a:prstGeom prst="${prst}">${avLst(adjustGdFor(prst, o.clipAdj))}</a:prstGeom>${look.line === 'none' ? '' : ln}</xdr:spPr></xdr:pic>`;
  } else if (isSheetInk(o)) {
    const line = sheetInkLine({ ...o, flipH: undefined, flipV: undefined });
    body = `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${n}" name="${inkFileName(o, n)}"${descr}/><xdr:cNvSpPr/></xdr:nvSpPr>` +
      `<xdr:spPr>${xfrm}${inkGeomXml(line.pts, o.w * 0.75, o.h * 0.75)}<a:noFill/>${inkLnXml(line.width, o.clear ?? 0, (inside) => `<a:srgbClr val="${hex6(look.line)}">${inside}</a:srgbClr>`)}</xdr:spPr></xdr:sp>`;
  } else if (isLine(o)) {
    body = `<xdr:cxnSp macro=""><xdr:nvCxnSpPr><xdr:cNvPr id="${n}" name="${name}"${descr}/><xdr:cNvCxnSpPr/></xdr:nvCxnSpPr>` +
      `<xdr:spPr>${xfrm}<a:prstGeom prst="${PRESET[o.shape!]}"><a:avLst/></a:prstGeom>${ln}</xdr:spPr></xdr:cxnSp>`;
  } else {
    const fill = look.fill === 'none' ? '<a:noFill/>' : solid(look.fill);
    // text boxes: top left; shapes: centred (as Excel starts them)
    const v = o.valign ?? (o.kind === 'text' ? 'top' : 'middle'), a = o.align ?? (o.kind === 'text' ? 'left' : 'center');
    const anchor = v === 'middle' ? 'ctr' : v === 'bottom' ? 'b' : 't';
    const algn = a === 'center' ? 'ctr' : a === 'right' ? 'r' : 'l';
    const rPr = `<a:rPr lang="en-US" sz="${Math.round((o.size ?? 11) * 100)}"${o.bold ? ' b="1"' : ''}${o.italic ? ' i="1"' : ''}>${solid(look.color)}${o.font ? `<a:latin typeface="${xmlAttr(o.font)}"/>` : ''}</a:rPr>`;
    const paras = (o.text ?? '').split('\n').map((line) => `<a:p><a:pPr algn="${algn}"/>${line ? `<a:r>${rPr}<a:t>${xml(line)}</a:t></a:r>` : `<a:endParaRPr lang="en-US" sz="${Math.round((o.size ?? 11) * 100)}"/>`}</a:p>`).join('');
    body = `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${n}" name="${name}"${descr}/><xdr:cNvSpPr${o.kind === 'text' ? ' txBox="1"' : ''}/></xdr:nvSpPr>` +
      `<xdr:spPr>${xfrm}<a:prstGeom prst="${PRESET[o.shape ?? 'rect']}"><a:avLst/></a:prstGeom>${fill}${ln}</xdr:spPr>` +
      `<xdr:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip" wrap="square" rtlCol="0" anchor="${anchor}"/><a:lstStyle/>${paras}</xdr:txBody></xdr:sp>`;
  }
  if (placement === 'absolute') {
    return `<xdr:absoluteAnchor><xdr:pos x="${Math.round(at.x * PX)}" y="${Math.round(at.y * PX)}"/><xdr:ext cx="${Math.round(box.w * PX)}" cy="${Math.round(box.h * PX)}"/>${body}<xdr:clientData/></xdr:absoluteAnchor>`;
  }
  return `<xdr:twoCellAnchor editAs="${placement}">${corner('from', from)}${corner('to', to)}${body}<xdr:clientData/></xdr:twoCellAnchor>`;
}

const hundredth = (v: number) => Math.round(v * 100) / 100;
/** Excel 2010's drawing elements ([MS-ODRAWXML] 2.20). */
const XDR14 = 'http://schemas.microsoft.com/office/excel/2010/spreadsheetDrawing';

/**
 * The Excel ink objects still whole among a sheet's objects, each by the place of its first line; `pos`
 * gives where an object is on the sheet, in pixels, and `asRead` where the row heights it was read with
 * put it (rows that grew since between its lines moved them apart, though nobody moved any).
 */
export function sheetKeptInks(objects: SheetObject[], pos: (o: SheetObject) => { x: number; y: number }, asRead = pos): Map<number, KeptInk> {
  const out = new Map<number, KeptInk>();
  if (!objects.some((o) => isSheetInk(o) && inkTag(o.geo))) return out;
  for (const place of new Set([asRead, pos])) {
    const got = keptInksInOrder(objects.map((o) => {
      if (!isSheetInk(o) || o.rot || o.flipH || o.flipV || o.name || o.descr) return null;
      const at = place(o);
      return { geo: o.geo, x: at.x * 0.75, y: at.y * 0.75, w: o.w * 0.75, h: o.h * 0.75, color: o.line ?? '#000000', transparency: o.clear ?? 0 };
    }));
    for (const [i, k] of got) {
      if (k.lines.some((n) => objects[n].placement !== objects[i].placement)) continue;
      const at = pos(objects[i]), first = k.ink.pieces[0];
      out.set(i, { ...k, x: at.x * 0.75 - first.x, y: at.y * 0.75 - first.y });
    }
  }
  return out;
}

/** The cells of a sheet by their place on it: measured from its first row and column as far as is asked, once. */
export function cellFinder(colPx: (c: number) => number, rowPx: (r: number) => number): { place(c: Corner): { x: number; y: number }; cell(x: number, y: number): SheetObject['at'] } {
  const axis = (size: (i: number) => number, most: number) => {
    const from = [0]; // (where each begins, and at the end where the next would)
    return {
      start(i: number) { while (from.length <= Math.min(i, most)) from.push(from[from.length - 1] + size(from.length - 1)); return from[Math.min(i, most)]; }, // bounded: by the sheet's cells
      find(at: number) {
        while (from.length <= most && from[from.length - 1] <= at) from.push(from[from.length - 1] + size(from.length - 1)); // bounded: by the sheet's cells
        const i = lastStart(from, Math.max(0, at));
        // (past the sheet's last row or column, as a damaged file can say: at the end of that one)
        return { i, off: hundredth(Math.min(size(i), Math.max(0, at - from[i]))) };
      },
    };
  };
  const cols = axis(colPx, MAX_COLS - 1), rows = axis(rowPx, MAX_ROWS - 1);
  return {
    place: (c) => ({ x: cols.start(c.col) + c.colOff, y: rows.start(c.row) + c.rowOff }),
    cell: (x, y) => { const c = cols.find(x), r = rows.find(y); return { row: r.i, col: c.i, dx: c.off, dy: r.off }; },
  };
}

/** An Excel ink object as its file had it, given its lines as anchors of their own (objectAnchorXml), which programs that don't know ink show instead (several as the group with id `group`). */
export function inkAnchorXml(kept: KeptInk, lines: string[], from: Corner, to: Corner, n: number, group: number, rid: string, placement: SheetObject['placement']): string {
  const { box } = kept.ink;
  const shapes = lines.map((l) => l.slice(l.indexOf('<xdr:sp '), l.indexOf('<xdr:clientData/>'))).join('');
  const e = (pt: number) => Math.round(pt * 12700);
  const off = (tag: string) => `<a:${tag} x="${e(kept.x)}" y="${e(kept.y)}"/>`, ext = (tag: string) => `<a:${tag} cx="${e(box.w)}" cy="${e(box.h)}"/>`;
  const plain = lines.length === 1 ? shapes : `<xdr:grpSp><xdr:nvGrpSpPr><xdr:cNvPr id="${group}" name="Ink ${n}"/><xdr:cNvGrpSpPr/></xdr:nvGrpSpPr><xdr:grpSpPr><a:xfrm>${off('off')}${ext('ext')}${off('chOff')}${ext('chExt')}</a:xfrm></xdr:grpSpPr>${shapes}</xdr:grpSp>`;
  const body = `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:xdr14="${XDR14}" Requires="xdr14"><xdr:contentPart bwMode="auto" r:id="${rid}">` +
    `<xdr14:nvContentPartPr><xdr14:cNvPr id="${n}" name="${xmlAttr(box.name ?? `Ink ${n}`)}"${inkAlt(box)}/><xdr14:cNvContentPartPr/></xdr14:nvContentPartPr><xdr14:nvPr macro=""/>${inkXfrmXml('xdr14:xfrm', box, kept.x, kept.y)}</xdr:contentPart></mc:Choice><mc:Fallback>${plain}</mc:Fallback></mc:AlternateContent>`;
  if (placement === 'absolute') return `<xdr:absoluteAnchor><xdr:pos x="${e(kept.x)}" y="${e(kept.y)}"/><xdr:ext cx="${e(box.w)}" cy="${e(box.h)}"/>${body}<xdr:clientData/></xdr:absoluteAnchor>`;
  return `<xdr:twoCellAnchor editAs="${placement ?? 'twoCell'}">${corner('from', from)}${corner('to', to)}${body}<xdr:clientData/></xdr:twoCellAnchor>`;
}

function defaultName(o: SheetObject, n: number): string {
  return `${o.kind === 'picture' ? 'Picture' : o.kind === 'text' ? 'TextBox' : isLine(o) ? 'Straight Connector' : 'Shape'} ${n}`;
}

// ---------------------------------------------------------------- objects: reading

const KIND_OF: Record<string, ShapeKind> = Object.fromEntries(Object.entries(PRESET).map(([k, v]) => [v, k as ShapeKind]));
// connectors Excel draws for lines and arrows
KIND_OF.straightConnector1 = 'line';
KIND_OF.flowChartProcess = 'rect';
KIND_OF.flowChartAlternateProcess = 'roundRect';
KIND_OF.flowChartConnector = 'ellipse';
KIND_OF.flowChartDecision = 'diamond';
KIND_OF.rtTriangle = 'triangle';

const SCHEME: Record<string, number> = { lt1: 0, bg1: 0, dk1: 1, tx1: 1, lt2: 2, bg2: 2, dk2: 3, tx2: 3, accent1: 4, accent2: 5, accent3: 6, accent4: 7, accent5: 8, accent6: 9, hlink: 10, folHlink: 11 };

/** A DrawingML colour (srgbClr, schemeClr, sysClr, prstClr, with its changes: lumMod, tint, shade, satMod…) as #rrggbb. */
export function drawingColour(el: Element | null, theme: string[]): string | undefined {
  if (!el) return undefined;
  let hex: string | undefined;
  const v = el.getAttribute('val');
  if (el.localName === 'srgbClr') hex = v ?? undefined;
  else if (el.localName === 'schemeClr') hex = v && SCHEME[v] !== undefined ? theme[SCHEME[v]] : undefined;
  else if (el.localName === 'sysClr') hex = systemColorHex(el);
  // (every preset ECMA-376 names: ST_PresetColorVal, Part 1, 20.1.10.48)
  else if (el.localName === 'prstClr') hex = presetColorHex(v ?? '') ?? undefined;
  else hex = partsColorHex(el) ?? undefined;
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return undefined;
  return applyColorMods(hex, kids(el));
}

/** The colour of a fill or line element's content (solidFill → colour, noFill → 'none'). */
function fillOf(el: Element | null, theme: string[]): string | undefined {
  if (!el) return undefined;
  if (kid(el, 'noFill')) return 'none';
  const sf = kid(el, 'solidFill');
  return sf ? drawingColour(sf.firstElementChild, theme) : undefined;
}

/** As fillOf, for a shape's fill or outline: a wholly see-through color is none. */
function shownFill(el: Element | null, theme: string[]): string | undefined {
  const c = kid(el, 'solidFill')?.firstElementChild;
  return c && opacityOf(c) === 0 ? 'none' : fillOf(el, theme);
}

export interface ReadAnchor {
  /** The top-left corner in cells, offsets in pixels. */
  from: Corner;
  /** Size in pixels. */
  w: number;
  h: number;
  placement: 'twoCell' | 'oneCell' | 'absolute';
}

/**
 * The objects of a drawing part that are pictures, shapes, text boxes or lines (not charts, and
 * not our structures' pictures). `image` gives a picture's data: URL from its relationship;
 * `place` turns an anchor element into a corner and size (`turned`: those of its box turned a quarter
 * about its center, `left` and `top` how far that box starts before the sheet's edges, 0 or less). Counts what can't be shown.
 */
export function readObjects(dr: Document, image: (rid: string) => string | null, place: (anchor: Element, turned?: { left: number; top: number }) => ReadAnchor | null, theme: string[], skip: (name: string, el: Element) => boolean, ink?: (el: Element, at: () => ReadAnchor | null) => { ink: OfficeInk; at: SheetObject['at'][]; placement: ReadAnchor['placement'] } | null): { objects: SheetObject[]; skipped: number; reshaped: number } {
  const objects: SheetObject[] = [];
  let skipped = 0, reshaped = 0;
  for (const anchor of kids(dr.documentElement)) {
    if (!/Anchor$/.test(anchor.localName)) continue;
    const el = kids(anchor).find((k) => ['pic', 'sp', 'cxnSp', 'grpSp', 'graphicFrame', 'AlternateContent', 'contentPart'].includes(k.localName));
    // charts are read with the charts (a newer chart's frame is in an AlternateContent)
    if (!el || el.localName === 'graphicFrame') continue;
    if (el.localName === 'AlternateContent' || el.localName === 'contentPart') {
      // ink drawn in Excel: each of its lines, over the cell it is over
      const got = ink?.(el, () => place(anchor));
      if (got) {
        got.ink.pieces.forEach((p, k) => {
          objects.push({
            id: newObjectId(), kind: 'shape', geo: p.geo, at: got.at[k], w: hundredth(p.w / 0.75), h: hundredth(p.h / 0.75),
            line: p.color, ...(p.transparency ? { clear: p.transparency } : {}), ...pagePenField(p.highlighter ? 'highlighter' : 'pen', p.transparency), ...(got.placement !== 'twoCell' ? { placement: got.placement } : {}),
          });
        });
        continue;
      }
      if (!Array.from(el.getElementsByTagName('*')).some((x) => x.localName === 'graphicFrame')) skipped++;
      continue;
    }
    // (in the object's first element, nvSpPr, nvPicPr or another: ECMA-376 Part 1, 20.5.2; not looked for through every point of a drawn line)
    const nv = kid(el.firstElementChild, 'cNvPr');
    const name = nv?.getAttribute('name') ?? '';
    if (skip(name, el)) continue;
    if (el.localName === 'grpSp') { skipped++; continue; }
    const placed = place(anchor);
    if (!placed) { skipped++; continue; }
    const spPr = kid(el, 'spPr');
    const xf = kid(spPr, 'xfrm');
    const turn = Number(xf?.getAttribute('rot') ?? 0) / 60000, rot = Number.isFinite(turn) ? Math.round(turn * 100) / 100 : 0;
    // (an object turned about 90 or 270 degrees is anchored by its box turned a quarter, quarterTurned; not one whose
    // anchor is as big as the object itself, as this program's files had it before: Excel keeps the two in step)
    const ext = kid(xf, 'ext'), size = (k: string) => emuOf(ext?.getAttribute(k) ?? NaN) / PX;
    const near = (a: number, b: number) => Math.abs(a - b) < 1.5;
    const asIs = near(size('cx'), placed.w) && near(size('cy'), placed.h) && !near(placed.w, placed.h);
    // (where its turned box starts by its own place, when that is before the sheet's edge and the box still reaches the sheet)
    const off = kid(xf, 'off'), w = size('cx'), h = size('cy');
    const before = (k: string, own: number, box: number) => { const v = emuOf(off?.getAttribute(k) ?? NaN) / PX + (own - box) / 2; return v < 0 && v > -box ? v : 0; };
    const at = quarterTurned(rot) && !asIs ? place(anchor, { left: before('x', w, h), top: before('y', h, w) }) ?? placed : placed;
    const o: SheetObject = {
      id: newObjectId(), kind: 'shape', at: { row: at.from.row, col: at.from.col, dx: Math.round(at.from.colOff), dy: Math.round(at.from.rowOff) },
      w: Math.max(1, Math.round(at.w)), h: Math.max(1, Math.round(at.h)),
    };
    if (name) o.name = name;
    const descr = nv?.getAttribute('descr');
    if (descr) o.descr = descr;
    if (rot) o.rot = rot;
    if (isOn(xf?.getAttribute('flipV'))) o.flipV = true;
    if (isOn(xf?.getAttribute('flipH'))) o.flipH = true;
    if (at.placement !== (el.localName === 'pic' ? 'oneCell' : 'twoCell')) o.placement = at.placement;
    const ln = kid(spPr, 'ln');
    const styleEl = kid(el, 'style');
    // (one of the theme's lines or fills in a color, or none with an idx of 0: ECMA-376 Part 1, 20.1.4.2.19 and 20.1.4.2.10, whose fills count 1000 as none too;
    // a gradient of the shape's own, which isn't drawn here, shows as the style's color)
    const styled = (tag: 'lnRef' | 'fillRef') => {
      const ref = styleEl && kid(styleEl, tag), idx = ref?.getAttribute('idx')?.trim();
      return !ref ? undefined : idx && (Number(idx) === 0 || (tag === 'fillRef' && Number(idx) === 1000)) && !['gradFill', 'pattFill', 'blipFill'].some((own) => kid(tag === 'lnRef' ? ln : spPr, own)) ? 'none' : drawingColour(ref.firstElementChild, theme);
    };
    const lineCol = shownFill(ln, theme) ?? styled('lnRef');
    const wide = ln?.getAttribute('w')?.trim() ? emuOf(ln.getAttribute('w')) / 12700 : NaN, lineW = Number.isFinite(wide) ? wide : undefined;
    if (el.localName === 'pic') {
      const blip = el.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'blip')[0];
      const src = blip ? image(rAttr(blip, 'embed') ?? '') : null;
      if (!src) { skipped++; continue; }
      o.kind = 'picture';
      o.src = src;
      // cropped in Excel (Picture Format > Crop): the part of the picture shown, in 1000ths of a percent
      // or written with a % sign (dmlFraction); a negative side is an inset, kept as it is
      const sr = kid(kid(el, 'blipFill'), 'srcRect');
      if (sr) {
        const f = (k: string) => dmlFraction(sr.getAttribute(k));
        // kept only as pictureCrop checks it, so no side is ever left non-finite in the model
        const crop = pictureCrop({ ...o, crop: { l: f('l'), t: f('t'), r: f('r'), b: f('b') } });
        if (crop) o.crop = crop;
      }
      // cut to a shape in Excel (Picture Format ▸ Crop to Shape, a:prstGeom)
      const prst = kid(spPr, 'prstGeom')?.getAttribute('prst');
      const clip = prst ? pictureClip({ ...o, clip: prst }) : null;
      if (clip) {
        o.clip = clip;
        // (its adjust values, written back while the picture is still cut to the shape: a rounded corner's size, a star's depth)
        const gd = readAdjustGd(kid(spPr, 'prstGeom'));
        if (gd) o.clipAdj = { prst: clip, gd };
      } else if ((prst && prst !== 'rect') || kid(spPr, 'custGeom')) {
        // (a shape this program doesn't draw, or one drawn by hand: shown as a rectangle, and said so)
        reshaped++;
      }
      if (ln && lineCol && lineCol !== 'none') { o.line = lineCol; if (lineW) o.lineW = lineW; }
      objects.push(o);
      continue;
    }
    // ink drawn here, as Excel has it now
    const drawnInk = readInkXml(name, spPr, at.w * 0.75, at.h * 0.75, (f) => drawingColour(f.firstElementChild, theme));
    if (drawnInk) {
      delete o.name;
      objects.push({ ...o, geo: drawnInk.geo, at: { ...o.at, dx: hundredth(at.from.colOff), dy: hundredth(at.from.rowOff) }, w: hundredth(at.w), h: hundredth(at.h), line: drawnInk.look.color, ...(drawnInk.look.transparency ? { clear: drawnInk.look.transparency } : {}), ...(drawnInk.pen ? { pen: drawnInk.pen } : {}) });
      continue;
    }
    const prst = kid(spPr, 'prstGeom')?.getAttribute('prst') ?? (kid(spPr, 'custGeom') ? null : 'rect');
    let kind = prst ? KIND_OF[prst] : undefined;
    if (!kind) { skipped++; continue; }
    if (el.localName === 'cxnSp' || kind === 'line') {
      // (a line end with no type is none, the schema's default: ECMA-376 Part 1, 20.1.8.38 and 20.1.8.57)
      const head = (name: string) => (kid(ln, name)?.getAttribute('type') ?? 'none') !== 'none';
      kind = head('tailEnd') || head('headEnd') ? 'arrow' : 'line';
      // an arrow head at the start only: the line turned round
      if (kind === 'arrow' && !head('tailEnd')) { o.flipH = !o.flipH; o.flipV = !o.flipV; }
    }
    o.shape = kind;
    const txBox = isOn(kid(el, 'nvSpPr', 'cNvSpPr')?.getAttribute('txBox'));
    if (txBox) o.kind = 'text';
    const fill = shownFill(spPr, theme) ?? styled('fillRef');
    const dflt = objectLook({ ...o, fill: undefined, line: undefined, lineW: undefined, color: undefined });
    if (!isLine(o)) {
      // a text box drawn by Excel has no fill or line given: none
      const f = fill ?? (txBox ? 'none' : undefined);
      if (f && f !== dflt.fill) o.fill = f;
    }
    const lc = lineCol ?? (txBox && !ln ? 'none' : undefined);
    if (lc && lc !== dflt.line) o.line = lc;
    if (lineW !== undefined && Math.abs(lineW - dflt.lineW) > 0.01) o.lineW = Math.round(lineW * 100) / 100;
    // the text: paragraphs joined by new lines, the look of the first run
    const tx = kid(el, 'txBody');
    if (tx) {
      const paras = kids(tx, 'p');
      const text = paras.map((p) => kids(p).filter((r) => r.localName === 'r' || r.localName === 'fld' || r.localName === 'br').map((r) => (r.localName === 'br' ? '\n' : kid(r, 't')?.textContent ?? '')).join('')).join('\n');
      if (text.trim()) {
        o.text = trimEndNewlines(text);
        const rPr = tx.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'rPr')[0];
        if (rPr) {
          const sz = rPr.getAttribute('sz');
          if (sz && Number(sz) / 100 !== 11) o.size = Number(sz) / 100;
          if (isOn(rPr.getAttribute('b'))) o.bold = true;
          if (isOn(rPr.getAttribute('i'))) o.italic = true;
          const font = kid(rPr, 'latin')?.getAttribute('typeface');
          if (font && !font.startsWith('+')) o.font = font;
        }
        // the run's own colour, else the shape style's text colour (style/fontRef: Excel writes a run's
        // size and language with no fill, and its shape styles' text colour there)
        const col = fillOf(rPr ?? null, theme) ?? (styleEl ? drawingColour(kid(styleEl, 'fontRef')?.firstElementChild ?? null, theme) : undefined);
        if (col && col !== 'none' && col !== dflt.color) o.color = col;
        const algn = kid(paras[0], 'pPr')?.getAttribute('algn');
        const a = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'l' ? 'left' : undefined;
        if (a && a !== (o.kind === 'text' ? 'left' : 'center')) o.align = a;
        if (!a && o.kind !== 'text') o.align = 'left';
        const anchorV = kid(tx, 'bodyPr')?.getAttribute('anchor');
        const v = anchorV === 'ctr' ? 'middle' : anchorV === 'b' ? 'bottom' : 'top';
        if (v !== (o.kind === 'text' ? 'top' : 'middle')) o.valign = v;
      }
    }
    objects.push(o);
  }
  return { objects, skipped, reshaped };
}
