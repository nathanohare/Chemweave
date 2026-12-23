// Slide backgrounds in PowerPoint files (ECMA-376 DrawingML fills inside p:bg): colours,
// gradients, pictures (stretched or tiled) and patterns, each see-through as set. Ours map onto
// PowerPoint's one to one, so they are PowerPoint's own backgrounds in a saved file, and
// PowerPoint's come in as they were (the theme's background fills included).

import { emu, fromEmuOr, hex6, kid, kids, rAttr } from './ooxml';
import { dmlDegrees, dmlFraction, opacityOf } from './dml-color';
import { maxOf } from './min-max';
import { blipEffectsXml, readPictureFx } from './picture-xml';
import {
  type Background, type GradientStop, type Sides, type TileAlign, type TileMirror,
  clamp01, isPatternId, pictureFrame, sortedStops,
} from '../deck/background';

const pc = (v: number) => Math.round(v * 100000);
const alphaXml = (transparency?: number) => (transparency ? `<a:alpha val="${pc(1 - clamp01(transparency))}"/>` : '');
const colourXml = (c: string, transparency?: number) => (transparency ? `<a:srgbClr val="${hex6(c)}">${alphaXml(transparency)}</a:srgbClr>` : `<a:srgbClr val="${hex6(c)}"/>`);
const sidesXml = (name: string, s: Sides) => (s.l || s.t || s.r || s.b ? `<a:${name} l="${pc(s.l)}" t="${pc(s.t)}" r="${pc(s.r)}" b="${pc(s.b)}"/>` : `<a:${name}/>`);

const positive = (v: number): number => (Number.isFinite(v) && v > 0 ? v : 1);

/** A picture's file in the package: its relationship id, and its SVG's when it is one. */
export interface BlipIds { id: string; svg: string | null }
const SVG_EXT = '{96DAC541-7B7A-43D3-8B79-37D633B846F1}';
const NS_SVG = 'http://schemas.microsoft.com/office/drawing/2016/SVG/main';

/** A background as a DrawingML fill, for a w × h slide (fill and fit become PowerPoint's cropping and offsets). */
export function fillXml(bg: Background, w: number, h: number, blip: BlipIds | null): string {
  switch (bg.kind) {
    case 'solid': return `<a:solidFill>${colourXml(bg.color, bg.transparency)}</a:solidFill>`;
    case 'gradient': {
      const stops = sortedStops(bg.stops).map((s) => `<a:gs pos="${pc(s.pos)}">${colourXml(s.color, s.transparency)}</a:gs>`).join('');
      const f = bg.focus ?? { x: 0.5, y: 0.5 };
      const how = bg.shape === 'linear'
        ? `<a:lin ang="${Math.round((((bg.angle % 360) + 360) % 360) * 60000)}" scaled="${bg.scaled ? 1 : 0}"/>`
        : `<a:path path="${bg.shape === 'radial' ? 'circle' : 'rect'}"><a:fillToRect l="${pc(f.x)}" t="${pc(f.y)}" r="${pc(1 - f.x)}" b="${pc(1 - f.y)}"/></a:path>`;
      return `<a:gradFill flip="none" rotWithShape="1"><a:gsLst>${stops}</a:gsLst>${how}</a:gradFill>`;
    }
    case 'picture': {
      if (!blip) return '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>';
      const ext = blip.svg ? `<a:extLst><a:ext uri="${SVG_EXT}"><asvg:svgBlip xmlns:asvg="${NS_SVG}" r:embed="${blip.svg}"/></a:ext></a:extLst>` : '';
      // (its corrections and color, as on a picture on the slide, with how see-through it is among them)
      const alpha = blipEffectsXml({ ...bg.fx, alpha: clamp01(bg.transparency) });
      const head = `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${blip.id}">${alpha}${ext}</a:blip>`;
      if (bg.fit === 'tile') {
        const t = { sx: 1, sy: 1, tx: 0, ty: 0, align: 'tl' as TileAlign, mirror: 'none' as TileMirror, ...bg.tile };
        // (a tile's crop, kept as PowerPoint had it)
        return `${head}${sidesXml('srcRect', bg.crop ?? { l: 0, t: 0, r: 0, b: 0 })}<a:tile tx="${emu(t.tx)}" ty="${emu(t.ty)}" sx="${pc(t.sx)}" sy="${pc(t.sy)}" flip="${t.mirror}" algn="${t.align}"/></a:blipFill>`;
      }
      const { crop, offsets } = pictureFrame(bg, w, h);
      return `${head}${sidesXml('srcRect', crop)}<a:stretch>${sidesXml('fillRect', offsets)}</a:stretch></a:blipFill>`;
    }
    case 'pattern':
      return `<a:pattFill prst="${bg.pattern}"><a:fgClr>${colourXml(bg.fg)}</a:fgClr><a:bgClr>${colourXml(bg.bg)}</a:bgClr></a:pattFill>`;
  }
}

/** A slide, layout or master's background element. */
export const bgXml = (bg: Background, w: number, h: number, blip: BlipIds | null) => `<p:bg><p:bgPr>${fillXml(bg, w, h, blip)}<a:effectLst/></p:bgPr></p:bg>`;

// ---------------------------------------------------------------- reading

/** What reading a fill needs from the file: colours (through its theme) and pictures. */
export interface FillContext {
  /** The colour in a colour holder (solidFill, gs, fgClr…), with `ph` for the theme's placeholder colour. */
  color(el: Element | null, ph?: Element | null): string | null;
  /** The picture of a blipFill (its data URL, size and the part cut off). */
  picture(blipFill: Element): { src: string; px: { w: number; h: number }; crop?: Sides | null } | null;
  warn(w: string): void;
}

/** A color on its own, in a holder as a fill has it (a duotone holds two side by side). */
export function holderOf(clr: Element): Element {
  const holder = clr.ownerDocument.createElementNS(clr.namespaceURI, 'solidFill');
  holder.appendChild(clr.cloneNode(true));
  return holder;
}

/** How see-through the colour in a colour holder is (its alpha). */
function transparencyIn(el: Element | null, ph?: Element | null): number | undefined {
  const c = kids(el).find((k) => /Clr$/.test(k.localName));
  const val = c?.localName === 'schemeClr' && c.getAttribute('val') === 'phClr' ? kids(ph).find((k) => /Clr$/.test(k.localName)) : c;
  // (a theme fill style's placeholder color (phClr) is the color it is used with, see-through as that
  // one is, with the style's own alpha changes after: its alpha sets how opaque, its alphaMod multiplies)
  const t = 1 - opacityOf(c, val !== c ? opacityOf(val) : 1);
  return t > 0.001 ? clamp01(t) : undefined;
}

// (50000 or "50%": ECMA-376 Part 1, 20.1.10.40 ST_Percentage)
const fraction = (el: Element | null, k: string) => dmlFraction(el?.getAttribute(k), 0);
const sidesOf = (el: Element | null): Sides => ({ l: fraction(el, 'l'), t: fraction(el, 't'), r: fraction(el, 'r'), b: fraction(el, 'b') });
const ALIGN = new Set(['tl', 't', 'tr', 'l', 'ctr', 'r', 'bl', 'b', 'br']);
const near = (a: Sides, b: Sides) => Math.abs(a.l - b.l) + Math.abs(a.t - b.t) + Math.abs(a.r - b.r) + Math.abs(a.b - b.b) < 0.002;
const isZero = (s: Sides) => near(s, { l: 0, t: 0, r: 0, b: 0 });

/**
 * The background in a fill holder (bgPr, or a theme's background fill style): the first fill in
 * it. `ph` is the colour a theme fill's placeholder colour stands for. Null when there is none.
 */
export function readFill(holder: Element | null, size: { w: number; h: number }, x: FillContext, ph?: Element | null): Background | null {
  for (const f of kids(holder)) {
    if (/Fill$/.test(f.localName)) return readOneFill(f, size, x, ph);
  }
  return null;
}

/** One DrawingML fill element (solidFill, gradFill, blipFill, pattFill, noFill) as a background. */
export function readOneFill(f: Element, size: { w: number; h: number }, x: FillContext, ph?: Element | null): Background | null {
  {
    switch (f.localName) {
      case 'noFill': return { kind: 'solid', color: '#ffffff' };
      case 'solidFill': {
        const color = x.color(f, ph);
        if (!color) return null;
        const t = transparencyIn(f, ph);
        return { kind: 'solid', color, ...(t ? { transparency: t } : {}) };
      }
      case 'gradFill': {
        const stops: GradientStop[] = [];
        for (const gs of kids(kid(f, 'gsLst'), 'gs')) {
          const color = x.color(gs, ph);
          if (!color) continue;
          const t = transparencyIn(gs, ph);
          stops.push({ pos: clamp01(dmlFraction(gs.getAttribute('pos'), 0)), color, ...(t ? { transparency: t } : {}) });
        }
        if (!stops.length) return null;
        const lin = kid(f, 'lin'), path = kid(f, 'path');
        if (path) {
          const r = kid(path, 'fillToRect');
          // the focus: the middle of the rectangle the gradient starts from
          const s = sidesOf(r);
          const focus = { x: clamp01((s.l + 1 - s.r) / 2), y: clamp01((s.t + 1 - s.b) / 2) };
          return { kind: 'gradient', shape: path.getAttribute('path') === 'circle' ? 'radial' : 'rect', angle: 0, focus, stops: sortedStops(stops) };
        }
        const angle = dmlDegrees(lin?.getAttribute('ang'));
        const scaled = lin?.getAttribute('scaled') === '1' || lin?.getAttribute('scaled') === 'true';
        return { kind: 'gradient', shape: 'linear', angle: +angle.toFixed(3), ...(scaled ? { scaled: true } : {}), stops: sortedStops(stops) };
      }
      case 'blipFill': {
        const pic = x.picture(f);
        if (!pic) return null;
        // its corrections, new color and how see-through it is (a layer's effects are worked into the picture already)
        const got = readPictureFx(kid(f, 'blip'), null, (c) => x.color(holderOf(c), ph));
        if (got.dropped) x.warn('Some effects on a background picture (artistic effects, saturation, color temperature) were left off.');
        const { alpha, ...fx } = got.fx ?? {};
        const transparency = { ...(alpha ? { transparency: clamp01(alpha) } : {}), ...(Object.keys(fx).length ? { fx } : {}) };
        const tile = kid(f, 'tile');
        if (tile) {
          const flip = tile.getAttribute('flip') ?? 'none';
          const algn = tile.getAttribute('algn') ?? 'tl';
          // (a tiled picture's crop is kept for the next save, and said: the slide here shows the whole picture tiled)
          const cut = pic.crop && !isZero(pic.crop) ? pic.crop : null;
          if (cut) x.warn('A tiled background picture that is cropped shows uncropped here; the crop is kept when the file is saved.');
          return {
            kind: 'picture', src: pic.src, px: pic.px, fit: 'tile', ...transparency, ...(cut ? { crop: cut } : {}),
            tile: {
              // (a scale of 0 or below, from a damaged file, is taken as 100%)
              sx: positive(dmlFraction(tile.getAttribute('sx'), 1)), sy: positive(dmlFraction(tile.getAttribute('sy'), 1)),
              tx: +fromEmuOr(tile.getAttribute('tx')).toFixed(2), ty: +fromEmuOr(tile.getAttribute('ty')).toFixed(2),
              align: (ALIGN.has(algn) ? algn : 'tl') as TileAlign, mirror: (['none', 'x', 'y', 'xy'].includes(flip) ? flip : 'none') as TileMirror,
            },
          };
        }
        const crop = pic.crop ?? { l: 0, t: 0, r: 0, b: 0 };
        const offsets = sidesOf(kid(f, 'stretch', 'fillRect'));
        const out: Extract<Background, { kind: 'picture' }> = { kind: 'picture', src: pic.src, px: pic.px, fit: 'stretch', ...transparency };
        // a picture cut or set in to keep its proportions was filling or fitting the slide
        for (const fit of ['fill', 'fit'] as const) {
          const want = pictureFrame({ ...out, fit }, size.w, size.h);
          if (!(isZero(crop) && isZero(offsets)) && near(want.crop, crop) && near(want.offsets, offsets)) return { ...out, fit };
        }
        if (!isZero(crop)) out.crop = crop;
        if (!isZero(offsets)) out.offsets = offsets;
        return out;
      }
      case 'pattFill': {
        const prst = f.getAttribute('prst') ?? 'pct5';
        const fg = x.color(kid(f, 'fgClr'), ph) ?? '#000000', bg = x.color(kid(f, 'bgClr'), ph) ?? '#ffffff';
        return { kind: 'pattern', pattern: isPatternId(prst) ? prst : 'pct50', fg, bg };
      }
      default: return null;
    }
  }
}

// ---------------------------------------------------------------- a slide's own settings, as a print

const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';

/** Transition options' values when left out (ECMA-376 part 1, 19.7: ST_TransitionSideDirectionType and others), so writing one out prints the same. */
const TRANSITION_DEFAULTS: Record<string, string> = { dir: 'l', thruBlk: '0', option: 'byObject' };

/** How deep a print looks into an element (a damaged or hostile file nesting thousands deep is cut off there, never overflowing). */
const PRINT_DEPTH = 64;

/**
 * An element as a print: its name, its attributes (but extension lists, `id`s that only number
 * time nodes, and values left as their defaults), and its children, in order, to PRINT_DEPTH deep.
 */
function shapeOf(el: Element, defaults: Record<string, string>, depth = 0): string {
  const attrs = [...el.attributes]
    .filter((a) => !a.name.startsWith('xmlns') && !(a.localName === 'id' && el.localName === 'cTn') && defaults[a.localName] !== a.value && !(a.value === 'false' && defaults[a.localName] === '0'))
    .map((a) => `${a.localName}=${a.value}`).sort().join(',');
  const inside = depth >= PRINT_DEPTH ? '\u2026' : kids(el).filter((k) => k.localName !== 'extLst').map((k) => shapeOf(k, defaults, depth + 1)).join(';');
  return `${el.localName}(${attrs})[${inside}]`;
}

/** The ids of a slide's things (cNvPr), in the order its shape tree holds them (walked without recursion). */
function shapeIdsOf(sld: Element): string[] {
  const out: string[] = [];
  const tree = kid(kid(sld, 'cSld'), 'spTree');
  const stack: Element[] = tree ? [tree] : [];
  while (stack.length) {
    const el = stack.pop()!;
    if (el.localName === 'cNvPr') out.push(el.getAttribute('id') ?? '');
    for (let c = el.lastElementChild; c; c = c.previousElementSibling) stack.push(c);
  }
  return out;
}

/** The ids of the things (cNvPr) in a shape tree as written here, in order: the same list shapeIdsOf reads from it. */
export function shapeIdsInXml(xml: string): string[] {
  return [...xml.matchAll(/<(?:[\w.-]+:)?cNvPr\s(?:[^>]*?\s)?id="([^"]*)"/g)].map((m) => m[1]);
}

const num = (v: string | null | undefined): number | null => (v !== null && v !== undefined && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * A slide's animations as PowerPoint's Animations tab and Animation Pane set them, one line for
 * each effect: the thing it plays (by its place in the shape tree, and the paragraphs or part of it),
 * which sequence it is in (the main one, or one set off by a click on a thing), where it stands in
 * that sequence (its click, its group within the click, its place in the group: so On Click, With
 * Previous and After Previous), whether the first click starts by itself, the effect (presetID,
 * presetClass, presetSubtype), its delay, duration, repeats and rewind, and the values its Effect
 * Options set (a motion path, a turn, a size, a colour, a filter). Then each video and sound's
 * own playing settings.
 * Not what PowerPoint writes its own way when it saves a slide nobody changed (ECMA-376 Part 1,
 * 19.5.87 timing and on): the numbers of the time nodes (cTn id, and tn val naming them), the build
 * list (bldLst), grpId, nodeType (the place in the sequence says it), fill, the sequence's
 * prevCondLst and nextCondLst, the groups' delays (worked out from the effects' durations), and
 * shape ids (renumbered things keep their place in the shape tree).
 * Looked at only to PRINT_DEPTH deep, without recursion.
 */
function effectsOf(timing: Element, shapeIds: readonly string[]): string[] {
  const at = new Map<string, number>();
  shapeIds.forEach((id, k) => { if (!at.has(id)) at.set(id, k); });
  const place = (spid: string | null) => { const k = spid === null ? undefined : at.get(spid); return k !== undefined ? `#${k}` : `?${spid ?? ''}`; };
  // a target: the thing, and which part of it (paragraphs, characters, the background, a part of a chart or diagram)
  const targetOf = (tgtEl: Element | null): string => {
    if (!tgtEl) return '';
    const sp = kid(tgtEl, 'spTgt');
    if (!sp) return kids(tgtEl).map((k) => k.localName).join('+');
    const what = kid(sp, 'txEl') ?? kid(sp, 'bg') ?? kid(sp, 'subSp') ?? kid(sp, 'oleChartEl') ?? kid(sp, 'graphicEl');
    const range = what ? `${what.localName}${kids(what).map((r) => `${r.localName}:${[...r.attributes].map((a) => `${a.localName}=${a.value}`).sort().join(',')}`).join('')}${what.getAttribute('spid') ? `:${place(what.getAttribute('spid'))}` : ''}${what.getAttribute('type') ? `:${what.getAttribute('type')}:${what.getAttribute('lvl') ?? ''}` : ''}` : '';
    return `${place(sp.getAttribute('spid'))}${range ? `/${range}` : ''}`;
  };
  // the element's place among its parent's elements
  const indexOf = (el: Element) => { let k = 0; for (let c = el.previousElementSibling; c; c = c.previousElementSibling) k++; return k; };
  const startOf = (ctn: Element | null) => kids(kid(ctn, 'stCondLst'), 'cond').map((c) => `${c.getAttribute('evt') ?? ''}@${c.getAttribute('delay') ?? ''}${kid(c, 'tgtEl') ? `>${targetOf(kid(c, 'tgtEl'))}` : ''}`).join('|');
  const lines: string[] = [];
  const stack: { el: Element; depth: number }[] = [{ el: timing, depth: 0 }];
  while (stack.length) {
    const { el, depth } = stack.pop()!;
    if (el.localName === 'cTn' && (el.hasAttribute('presetClass') || el.hasAttribute('presetID'))) {
      // its sequence, and its place there: each par it is in, up to the sequence
      const path: number[] = [];
      let seq: Element | null = null, first: Element | null = null;
      for (let up: Element | null = el.parentElement; up && up !== timing; up = up.parentElement) {
        if (up.localName === 'seq') { seq = up; break; }
        if (up.localName === 'par') { path.unshift(indexOf(up)); first = up; }
      }
      // (the outer par, its click: whether it waits for a click or starts by itself)
      const firstStart = kids(kid(kid(first, 'cTn'), 'stCondLst'), 'cond');
      const starts = firstStart.some((c) => c.getAttribute('evt') === 'onBegin' || (c.getAttribute('delay') !== 'indefinite' && !c.getAttribute('evt'))) ? 'auto' : 'click';
      const seqCtn = kid(seq, 'cTn');
      const seqKey = seqCtn?.getAttribute('nodeType') === 'mainSeq' || !seqCtn ? 'main' : startOf(seqCtn);
      const durs: number[] = [];
      const looks: string[] = [];
      const targets = new Set<string>();
      const inner: Element[] = [el];
      while (inner.length) {
        const b = inner.pop()!;
        if (b !== el && b.localName === 'cTn') { const d = num(b.getAttribute('dur')); if (d !== null) durs.push(d * (b.getAttribute('autoRev') === '1' || b.getAttribute('autoRev') === 'true' ? 2 : 1)); }
        else if (b.localName === 'tgtEl') targets.add(targetOf(b));
        else if (b.localName === 'animMotion') looks.push(`path=${(b.getAttribute('path') ?? '').replace(/\s+/g, ' ').trim()}`);
        else if (b.localName === 'animRot') looks.push(`rot=${b.getAttribute('by') ?? ''}`);
        else if (b.localName === 'animEffect') looks.push(`fx=${b.getAttribute('transition') ?? ''}:${b.getAttribute('filter') ?? ''}`);
        else if (b.localName === 'by' || b.localName === 'to') {
          const c = kids(b).find((k) => /Clr$/.test(k.localName));
          looks.push(`${b.parentElement?.localName}.${b.localName}=${b.getAttribute('x') ?? ''},${b.getAttribute('y') ?? ''}${c ? `${c.localName}:${c.getAttribute('val') ?? ''}` : ''}${kid(b, 'strVal')?.getAttribute('val') ?? ''}`);
        }
        for (let c = b.lastElementChild; c; c = c.previousElementSibling) inner.push(c);
      }
      lines.push([
        `seq=${seqKey}`, `at=${path.join('.')}`, `start=${starts}`,
        `fx=${el.getAttribute('presetClass') ?? ''}:${el.getAttribute('presetID') ?? ''}:${el.getAttribute('presetSubtype') ?? '0'}`,
        `delay=${kids(kid(el, 'stCondLst'), 'cond').map((c) => c.getAttribute('delay') ?? '').join('|')}`,
        `dur=${durs.length ? maxOf(durs) : ''}`, `rep=${el.getAttribute('repeatCount') ?? ''}:${el.getAttribute('autoRev') ?? ''}`,
        `on=${[...targets].sort().join(',')}`, looks.sort().join(','),
      ].join(' '));
      continue;
    }
    if (el.localName === 'cMediaNode') {
      const tn = kid(el, 'cTn');
      const holder = el.parentElement;
      lines.push(`media=${holder?.localName ?? ''}:${holder?.getAttribute('fullScrn') ?? ''} ${[...el.attributes].map((a) => `${a.localName}=${a.value}`).sort().join(',')} rep=${tn?.getAttribute('repeatCount') ?? ''} show=${tn?.getAttribute('display') ?? ''} on=${targetOf(kid(el, 'tgtEl'))}`);
      continue;
    }
    if (depth < PRINT_DEPTH && el.localName !== 'bldLst' && el.localName !== 'extLst') for (let c = el.lastElementChild; c; c = c.previousElementSibling) stack.push({ el: c, depth: depth + 1 });
  }
  return lines;
}

/**
 * A print of a slide's own settings, as PowerPoint's Format Background, Transitions and Hide Slide
 * change them: its background (read as a background, so PowerPoint writing the same fill its own way
 * prints the same), its transition with its timing (as read here, and as written: its kind, options,
 * On Mouse Click and sound), its animations, and whether it is hidden or hides the master's
 * graphics. `picture` names a background picture or a sound by its bytes (its relationship id from the slide).
 * Written in a canvas keyframe slide's tag, so a change made to these in PowerPoint is seen on
 * reading, as one to what the slide holds is (coordinators #710). `legacy` gives the print files
 * were saved with before it told a background picture's crop (one with no "v2." in front).
 */
export function slideSettingsPrint(sld: Element, transition: (sld: Element) => { kind: string; dir?: string; dur: number; advanceAfter?: number } | undefined, picture: (embed: string) => string, shapeIds: readonly string[] = shapeIdsOf(sld), legacy = false): string {
  const yes = (v: string | null) => v !== null && /^(0|false)$/.test(v);
  const bits: string[] = [yes(sld.getAttribute('show')) ? 'hidden' : '', yes(sld.getAttribute('showMasterSp')) ? 'nomaster' : ''];
  const bg = kid(kid(sld, 'cSld'), 'bg');
  const pr = kid(bg, 'bgPr'), ref = kid(bg, 'bgRef');
  // (a color as the file names it: its value and every change made to it)
  const colorOf = (el: Element | null): string | null => {
    const c = kids(el).find((k) => /Clr$/.test(k.localName));
    return c ? `${c.localName}:${c.getAttribute('val') ?? c.getAttribute('lastClr') ?? ''}${kids(c).map((m) => `/${m.localName}=${m.getAttribute('val') ?? ''}`).join('')}` : null;
  };
  if (pr) {
    const fill = readFill(pr, { w: 1, h: 1 }, {
      color: colorOf,
      picture: (f) => {
        const blip = kid(f, 'blip');
        const src = picture(rAttr(blip, 'embed') ?? '');
        if (legacy) return { src, px: { w: 1, h: 1 }, crop: null };
        // (its crop beside the fill, not in it: readFill takes one and the offsets for Fill or Fit)
        const c = sidesOf(kid(f, 'srcRect'));
        if (!isZero(c)) bits.push(`crop:${[c.l, c.t, c.r, c.b].map((v) => v.toFixed(4)).join(' ')}`);
        return { src, px: { w: 1, h: 1 }, crop: null };
      },
      warn: () => undefined,
    });
    bits.push(fill ? JSON.stringify(fill) : 'bg');
  } else if (ref) bits.push(`ref:${ref.getAttribute('idx') ?? ''}:${colorOf(ref) ?? ''}`);
  const t = transition(sld);
  if (t && (t.kind !== 'none' || t.advanceAfter !== undefined)) {
    const dir = t.kind === 'push' || t.kind === 'wipe' || t.kind === 'cover' ? t.dir ?? 'left' : '';
    bits.push(`${t.kind}:${dir}:${Math.round(t.dur * 1000)}:${t.advanceAfter !== undefined ? Math.round(t.advanceAfter * 1000) : ''}`);
  }
  // and the transition as written: its kind and options as PowerPoint names them (a kind read here
  // as Fade is still another kind), On Mouse Click, and its sound (by the sound's bytes)
  const tr = sld.getElementsByTagNameNS(NS_P, 'transition')[0];
  if (tr) {
    const click = tr.getAttribute('advClick');
    if (click !== null && /^(0|false)$/.test(click)) bits.push('noclick');
    for (const k of kids(tr)) {
      if (k.localName === 'extLst') continue;
      if (k.localName === 'sndAc') {
        const st = kid(k, 'stSnd'), snd = kid(st, 'snd');
        bits.push(st ? `snd:${picture(rAttr(snd, 'embed') ?? '')}:${snd?.getAttribute('name') ?? ''}:${st.getAttribute('loop') ?? ''}` : kid(k, 'endSnd') ? 'endsnd' : 'snd');
      } else bits.push(`tr:${shapeOf(k, TRANSITION_DEFAULTS)}`);
    }
  }
  // and its animations, as PowerPoint's Animations tab sets them (not as the timing tree is
  // written, which PowerPoint writes its own way on saving)
  const timing = kids(sld).find((k) => k.localName === 'timing');
  const effects = timing ? effectsOf(timing, shapeIds) : [];
  if (effects.length) bits.push(`anim:${effects.join('\u0002')}`);
  let h = 0x811c9dc5;
  const s = bits.join('\u0001');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return (legacy ? '' : 'v2.') + h.toString(16);
}
