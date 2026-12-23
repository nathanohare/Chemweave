// Picture Format settings as PowerPoint and Word keep them, both ways. Brightness, contrast,
// recolouring, the see-through colour and the see-through amount are DrawingML's own picture
// effects on the blip, which Office applies as it shows the picture. Sharpening and Remove
// Background are Office 2010's: Office keeps the picture with them worked in, and the original
// beside it as a layer with the effects listed, so the effects can be changed again; we do the
// same. A picture cut to a shape is the picture's preset geometry.

import type { BackgroundRemoval, PictureFx } from '../model';
import { SEPIA_LIGHT, WASHOUT, isAdjustGd, knownShape, tidyFx } from '../render/picture-fx';
import { hex6, kid, kids, NS } from './ooxml';
import { applyColorMods, dmlFraction, opacityOf, partsColorHex, systemColorHex } from './dml-color';
import { presetColorHex } from '../css-colors';

/** Office 2010's drawing namespace, and the blip extension that holds a picture's layer and effects. */
export const NS_A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
export const IMG_PROPS_EXT = '{BEBA8EAE-BF5A-486C-A8C5-ECC9F3942E4B}';

const pct = (v: number) => Math.round(v * 100000);
const srgb = (c: string, more = '') => `<a:srgbClr val="${hex6(c)}">${more}</a:srgbClr>`;

/** The effects Office applies as it shows the picture, as children of a:blip (in the order it applies them). */
export function blipEffectsXml(fx: PictureFx | undefined): string {
  const f = tidyFx(fx);
  if (!f) return '';
  const out: string[] = [];
  if (f.clear) out.push(`<a:clrChange><a:clrFrom>${srgb(f.clear)}</a:clrFrom><a:clrTo>${srgb(f.clear, '<a:alpha val="0"/>')}</a:clrTo></a:clrChange>`);
  if (f.bright || f.contrast) out.push(`<a:lum${f.bright ? ` bright="${pct(f.bright)}"` : ''}${f.contrast ? ` contrast="${pct(f.contrast)}"` : ''}/>`);
  const rc = f.recolor;
  if (rc?.kind === 'grey') out.push('<a:grayscl/>');
  else if (rc?.kind === 'bw') out.push(`<a:biLevel thresh="${pct(rc.level ?? 0.5)}"/>`);
  else if (rc?.kind === 'washout') out.push(`<a:lum bright="${pct(WASHOUT.bright)}" contrast="${pct(WASHOUT.contrast)}"/>`);
  else if (rc?.kind === 'sepia') out.push(`<a:duotone><a:prstClr val="black"/>${srgb(SEPIA_LIGHT)}</a:duotone>`);
  else if (rc?.kind === 'tint') out.push(`<a:duotone>${srgb(rc.dark)}${srgb(rc.light)}</a:duotone>`);
  if (f.alpha) out.push(`<a:alphaModFix amt="${pct(1 - f.alpha)}"/>`);
  return out.join('');
}

/** A mark of Remove Background as Office keeps one: a short stroke, in thousandths of a percent of the picture. */
const markXml = (tag: string, [x, y]: [number, number]) => {
  const px = Math.round(x * 100000), py = Math.round(y * 100000);
  return `<a14:${tag} x1="${px}" y1="${py}" x2="${Math.min(100000, px + 1)}" y2="${py}"/>`;
};

/**
 * The extension listing the layer (the original picture, `layerId`) and the effects worked into
 * the blip: Remove Background (over the part shown, `crop`) and sharpening or softening.
 */
export function imgPropsXml(fx: PictureFx | undefined, layerId: string, crop?: { l: number; t: number; r: number; b: number } | null): string {
  const f = tidyFx(fx);
  if (!f || (!f.bg && !f.sharpen)) return '';
  const fxs: string[] = [];
  if (f.bg) {
    const c = crop ?? { l: 0, t: 0, r: 0, b: 0 };
    const marks = [...(f.bg.keep ?? []).map((p) => markXml('foregroundMark', p)), ...(f.bg.drop ?? []).map((p) => markXml('backgroundMark', p))];
    fxs.push(`<a14:imgEffect><a14:backgroundRemoval t="${pct(c.t)}" b="${pct(1 - c.b)}" l="${pct(c.l)}" r="${pct(1 - c.r)}">${marks.join('')}</a14:backgroundRemoval></a14:imgEffect>`);
  }
  if (f.sharpen) fxs.push(`<a14:imgEffect><a14:sharpenSoften amount="${pct(f.sharpen)}"/></a14:imgEffect>`);
  return `<a:ext uri="${IMG_PROPS_EXT}"><a14:imgProps xmlns:a14="${NS_A14}"><a14:imgLayer r:embed="${layerId}">${fxs.join('')}</a14:imgLayer></a14:imgProps></a:ext>`;
}

/**
 * A preset geometry's adjust values (its avLst: a roundRect's corner radius, a star's depth, ECMA-376 Part 1
 * §20.1.9.5 and §20.1.9.11), kept as written back while the picture is still cut to that preset. Only a
 * plain `val` number under a plain name is kept; '' when there are none.
 */
export function readAdjustGd(geom: Element | null): string {
  const named = new Map<string, string>();
  for (const g of kids(kid(geom, 'avLst'), 'gd')) {
    const name = g.getAttribute('name') ?? '', f = g.getAttribute('fmla') ?? '';
    // (bounded: a crafted list is cut at 12 names)
    if (named.size < 12 && /^[A-Za-z0-9]{1,24}$/.test(name) && /^val [+-]?\d{1,10}$/.test(f) && !named.has(name)) named.set(name, f.replace('val +', 'val '));
  }
  return [...named].map(([n, f]) => `<a:gd name="${n}" fmla="${f}"/>`).join('');
}

/** An avLst element: empty as Office writes it when there are no adjust values. */
export const avLst = (gd: string): string => (gd ? `<a:avLst>${gd}</a:avLst>` : '<a:avLst/>');

/** The avLst content for a preset: the adjust values kept for that preset, else none. */
export function adjustGdFor(prst: string, adj: { prst: string; gd: string } | undefined): string {
  return adj && adj.prst === prst && isAdjustGd(adj.gd) ? adj.gd : '';
}

/** The picture's geometry: the shape it is cut to, else `fallback` (a rectangle, or its rounded corners). */
export function pictureGeomXml(fx: PictureFx | undefined, fallback: string): string {
  const t = tidyFx(fx);
  const s = t?.shape;
  // (only a shape this program knows: a name from a damaged or crafted file is not written into the XML)
  return s && knownShape(s) && s !== 'rect' ? `<a:prstGeom prst="${s}">${avLst(adjustGdFor(s, t?.shapeAdj))}</a:prstGeom>` : fallback;
}

// ---------------------------------------------------------------- reading

/** A colour inside a DrawingML element: sRGB or a preset (theme colours count as black or white by name), with its changes (lighter, darker...). */
function colourIn(el: Element | null): string | null {
  if (!el) return null;
  const v = el.getAttribute('val') ?? '';
  let hex: string | null = null;
  if (el.localName === 'srgbClr' && /^[0-9a-f]{6}$/i.test(v)) hex = v;
  else if (el.localName === 'prstClr') hex = presetColorHex(v);
  else if (el.localName === 'schemeClr') {
    if (/^(dk1|tx1)$/i.test(v)) hex = '000000';
    else if (/^(lt1|bg1)$/i.test(v)) hex = 'ffffff';
  } else if (el.localName === 'sysClr') hex = systemColorHex(el);
  else hex = partsColorHex(el);
  return hex ? applyColorMods(hex, kids(el)) : null;
}

/** What a read picture's settings came to, and what it had that isn't kept here. */
export interface ReadPictureFx {
  /** What Office applies as it shows the picture, and the shape it is cut to. */
  fx?: PictureFx;
  /** The settings on the picture itself, without those of its layer, which are worked into the picture shown already: for one shown without its layer. */
  live?: PictureFx;
  /** The layer: the original picture, when the blip has effects worked in (its relationship id). */
  layer?: string;
  /** The effects listed with the layer: the blip's picture has them worked in already, so they are settings only for the original (withLayerFx). */
  layerFx?: PictureFx;
  /** Effects Office has that aren't kept here (artistic effects, saturation, colour temperature…). */
  dropped: boolean;
  /** The picture is cut to a shape this program doesn't draw (a preset it doesn't know, or a shape drawn by hand): it shows as a rectangle. */
  reshaped?: boolean;
}

// (thousandths of a percent, or "50%" as Strict files write them: dmlFraction)
const num = (el: Element, name: string, dflt = 0) => dmlFraction(el.getAttribute(name), dflt);

/**
 * A picture's settings from its a:blip (and its geometry from spPr). `color` reads a duotone's
 * colors where the file's theme is at hand (theme colors otherwise count as black or white, by name).
 */
export function readPictureFx(blip: Element | null, spPr: Element | null, color: (clr: Element) => string | null = colourIn): ReadPictureFx {
  const fx: PictureFx = {}, layerFx: PictureFx = {};
  let dropped = false;
  let layer: string | undefined;
  for (const el of kids(blip)) {
    switch (el.localName) {
      case 'lum': {
        const b = num(el, 'bright'), c = num(el, 'contrast');
        if (Math.abs(b - WASHOUT.bright) < 0.005 && Math.abs(c - WASHOUT.contrast) < 0.005) fx.recolor = { kind: 'washout' };
        else { if (b) fx.bright = b; if (c) fx.contrast = c; }
        break;
      }
      case 'grayscl': fx.recolor = { kind: 'grey' }; break;
      case 'biLevel': fx.recolor = { kind: 'bw', ...(num(el, 'thresh', 0.5) !== 0.5 ? { level: num(el, 'thresh', 0.5) } : {}) }; break;
      case 'duotone': {
        const [a, b] = kids(el).map((k) => (color(k) ?? colourIn(k))?.toLowerCase());
        if (a && b) fx.recolor = a === '#000000' && b === SEPIA_LIGHT ? { kind: 'sepia' } : { kind: 'tint', dark: a, light: b };
        else dropped = true;
        break;
      }
      case 'alphaModFix': {
        const a = +(1 - num(el, 'amt', 1)).toFixed(5);
        if (a > 0.001) fx.alpha = Math.min(1, a);
        break;
      }
      case 'clrChange': {
        // Set Transparent Color: the color made see-through (its clrTo with alpha 0, as Office writes it).
        // A color changed to another opaque one, or made only partly see-through, as other programs may write,
        // isn't that: not kept here
        const c = kids(kid(el, 'clrFrom'))[0], from = c ? (color(c) ?? colourIn(c))?.toLowerCase() : null;
        const to = kids(kid(el, 'clrTo'))[0] ?? null;
        if (from && opacityOf(to) < 0.01) fx.clear = from;
        else dropped = true;
        break;
      }
      case 'extLst': {
        for (const ext of kids(el, 'ext')) {
          const props = kid(ext, 'imgProps');
          const lay = kid(props, 'imgLayer');
          if (!lay) continue;
          layer = lay.getAttributeNS(NS.r, 'embed') ?? undefined;
          for (const e of kids(lay, 'imgEffect')) {
            const it = kids(e)[0];
            if (!it) continue;
            if (it.localName === 'sharpenSoften') { const v = num(it, 'amount'); if (v) layerFx.sharpen = Math.max(-1, Math.min(1, v)); }
            else if (it.localName === 'brightnessContrast') { const b = num(it, 'bright'), c = num(it, 'contrast'); if (b) layerFx.bright = b; if (c) layerFx.contrast = c; }
            else if (it.localName === 'backgroundRemoval') {
              const bg: BackgroundRemoval = {};
              const pts = (tag: string) => kids(it, tag).map((m) => [num(m, 'x1'), num(m, 'y1')] as [number, number]);
              const keep = pts('foregroundMark'), drop = pts('backgroundMark');
              if (keep.length) bg.keep = keep;
              if (drop.length) bg.drop = drop;
              layerFx.bg = bg;
            } else dropped = true;
          }
        }
        break;
      }
      case 'alphaBiLevel': case 'alphaCeiling': case 'alphaFloor': case 'alphaInv': case 'alphaMod': case 'alphaRepl':
      case 'blur': case 'clrRepl': case 'fillOverlay': case 'hsl': case 'tint':
        dropped = true;
        break;
    }
  }
  const prst = kid(spPr, 'prstGeom')?.getAttribute('prst');
  if (prst && prst !== 'rect' && prst !== 'roundRect' && knownShape(prst)) {
    fx.shape = prst;
    // (its adjust values, kept to write back: a star's depth, an arrow's head)
    const gd = readAdjustGd(kid(spPr, 'prstGeom'));
    if (gd) fx.shapeAdj = { prst, gd };
  }
  const reshaped = !!spPr && (!!kid(spPr, 'custGeom') || (!!prst && prst !== 'rect' && prst !== 'roundRect' && !knownShape(prst)));
  const tidy = tidyFx(fx), worked = tidyFx(layerFx);
  return { ...(tidy ? { fx: tidy } : {}), ...(layer ? { layer } : {}), ...(worked ? { layerFx: worked } : {}), dropped, ...(reshaped ? { reshaped } : {}) };
}

/**
 * A picture's settings when the original (its layer) is shown in place of the picture with the
 * effects worked in: the live ones and the layer's. Null when both change brightness or contrast,
 * which one setting can't hold: the picture is then shown as Office stored it, with the live ones.
 */
export function withLayerFx(got: Pick<ReadPictureFx, 'fx' | 'layerFx'>): PictureFx | null {
  const { fx, layerFx } = got;
  if ((fx?.bright || fx?.contrast) && (layerFx?.bright || layerFx?.contrast)) return null;
  return { ...fx, ...layerFx };
}
