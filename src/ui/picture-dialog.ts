// Picture Format…: a picture's corrections (brightness, contrast, sharpen), colour (greyscale,
// sepia, washout, black and white, two colours of one's own, a colour made see-through), its
// see-through amount, Remove Background, and cropping to a shape or to proportions, as
// PowerPoint's and Word's Picture Format offer them. A preview shows the picture as it will
// look; nothing changes until Apply, and Undo puts it back. The picture's own data is never
// changed, so every setting can be taken off again later.

import type { Doc, PictureFx, Recolor, Shape } from '../model';
import { BG_TOL, makeFxCanvas, pictureShapesWith, tidyFx } from '../render/picture-fx';
import { titleCase } from './side-sections';
import { loadImage } from '../render/images';
import { addInfo, foldIntoInfo } from './info-tip';

type Crop = { l: number; t: number; r: number; b: number };

export interface PictureFormatOptions {
  src: string;
  fx?: PictureFx;
  crop?: Crop;
  /** Its size on the page, in points (for cropping to proportions). */
  w: number;
  h: number;
  /** How many pictures the settings go to. */
  count?: number;
}

export interface PictureFormatResult {
  fx?: PictureFx;
  crop?: Crop;
  /** The shown size's new width over height, when cropping to proportions changed it (or proportions were chosen that the shown size doesn't have). */
  aspect?: number;
  /** Proportions were chosen: each of several pictures is cropped to them ('own': shown whole, in its own). */
  ratio?: number | 'own';
  /** Reset Picture was pressed and no proportions were chosen since: each of several pictures goes back to whole, in its own proportions. */
  reset?: boolean;
}

const RECOLORS: [string, string][] = [
  ['none', 'No recolor'], ['grey', 'Grayscale'], ['sepia', 'Sepia'], ['washout', 'Washout'],
  ['bw', 'Black and white'], ['tint', 'Two colors (dark to light)'],
];

/** Proportions to crop to, as width over height ('' leaves the crop alone, 'own' the picture's own). */
export const ASPECTS: [string, string][] = [
  ['', 'Leave as cropped'], ['own', 'Whole picture'], ['1', 'Square (1:1)'], ['1.3333', '4:3'], ['0.75', '3:4'],
  ['1.7778', '16:9'], ['0.5625', '9:16'], ['1.5', '3:2'], ['0.6667', '2:3'], ['1.25', '5:4'], ['0.8', '4:5'],
];

/**
 * The crop that shows the largest part of a picture (iw × ih pixels) with these proportions
 * (width over height), centred.
 */
export function aspectCrop(iw: number, ih: number, aspect: number): Crop {
  if (!(iw > 0 && ih > 0 && aspect > 0)) return { l: 0, t: 0, r: 0, b: 0 };
  const own = iw / ih;
  if (own > aspect) {
    const cut = (1 - aspect / own) / 2;
    return { l: cut, t: 0, r: cut, b: 0 };
  }
  const cut = (1 - own / aspect) / 2;
  return { l: 0, t: cut, r: 0, b: cut };
}

/**
 * What Picture Format's choices change on one picture of a drawing (its opposite corners x1, y1 and
 * x2, y2, in either order). The first picture is the one the window showed; another
 * takes the same settings and proportions worked out from its own size in pixels (`own`; without
 * it, only the settings). Its width, its left and top edges and its corners' order stay.
 */
export function pictureFormatPatch(p: { x1: number; y1: number; x2: number; y2: number }, got: PictureFormatResult, first: boolean, own?: { w: number; h: number }):
{ fx: PictureFx | undefined; crop?: Crop | undefined; x1?: number; y1?: number; x2?: number; y2?: number } {
  let { crop, aspect } = got;
  if (!first) {
    crop = aspect = undefined;
    if (own && own.w > 0 && own.h > 0 && (got.reset || got.ratio)) {
      aspect = got.reset || typeof got.ratio !== 'number' ? own.w / own.h : got.ratio;
      crop = aspectCrop(own.w, own.h, aspect);
    }
  }
  const h = aspect ? Math.abs(p.x2 - p.x1) / aspect : 0;
  const top = Math.min(p.y1, p.y2);
  return {
    fx: got.fx && structuredClone(got.fx),
    ...(crop ? { crop: crop.l || crop.t || crop.r || crop.b ? crop : undefined } : {}),
    // (proportions chosen change the height even when the crop stays as it was)
    ...(aspect ? { x1: p.x1, x2: p.x2, ...(p.y2 < p.y1 ? { y1: top + h, y2: top } : { y1: top, y2: top + h }) } : {}),
  };
}

/**
 * Picture Format's choices put on the pictures `pics` of a drawing, in one step of Undo. They are
 * as they were when the window opened: each is changed from where it is now, and one deleted since
 * is left out. `own`: each one's size in pixels, where known.
 */
export function applyPictureFormat(doc: Doc, pics: readonly Shape[], got: PictureFormatResult, own: readonly ({ w: number; h: number } | undefined)[]): void {
  doc.edit('Picture Format', () => pics.forEach((p, i) => {
    const now = doc.shapes.get(p.id);
    if (now) doc.updateShape(p.id, pictureFormatPatch(now, got, i === 0, own[i]));
  }));
}

const PREVIEW = 300;

export function pictureFormat(o: PictureFormatOptions): Promise<PictureFormatResult | null> {
  return new Promise((resolve) => {
    let fx: PictureFx = structuredClone(o.fx ?? {});
    let crop: Crop = { ...(o.crop ?? { l: 0, t: 0, r: 0, b: 0 }) };
    let aspect: number | undefined;
    // Reset Picture pressed (and no proportions chosen since)
    let wasReset = false;
    let small: HTMLCanvasElement | null = null;
    // the picture's own size (the small copy's is rounded to whole pixels, which changes the shape of a very wide or tall one)
    let size = { w: 1, h: 1 };
    // what a click on the preview does: nothing, mark to keep, mark to remove, or pick the see-through colour
    let clickDoes: 'none' | 'keep' | 'drop' | 'clear' = 'none';

    const d = document.createElement('dialog');
    d.className = 'master-dialog bg-dialog pic-dialog';
    const form = document.createElement('form');
    // (the settings are taken from what the boxes set, already kept in range: a box left holding a
    // number past its limits, or one in a hidden row, doesn't stop Apply without a word)
    form.noValidate = true;
    d.append(form);
    const h = document.createElement('h2');
    h.textContent = 'Picture Format';
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = (o.count ?? 1) > 1
      ? `Applies to the ${o.count} selected pictures. The originals are unchanged, so all of this can be removed later.`
      : 'The picture itself stays as it is, so any of this can be removed again. Saved as PowerPoint\'s and Word\'s own picture settings.';
    const preview = document.createElement('canvas');
    preview.className = 'bg-preview pic-preview';
    const hint = document.createElement('p');
    hint.className = 'muted pic-hint';
    form.append(h, note, preview, hint);
    // the help sits behind an "i" by the title, not on a line of its own
    foldIntoInfo(note, h);

    const grid = document.createElement('div');
    grid.className = 'md-grid';
    form.append(grid);
    const row = (parent: HTMLElement, label: string, ...els: HTMLElement[]) => {
      const l = document.createElement('label');
      l.className = 'md-row';
      const span = document.createElement('span');
      span.textContent = label;
      const box = document.createElement('span');
      box.className = 'md-controls';
      box.append(...els);
      l.append(span, box);
      parent.append(l);
      return l;
    };
    const unit = (s: string) => {
      const u = document.createElement('span');
      u.className = 'muted';
      u.textContent = s;
      return u;
    };
    const head = (text: string) => {
      const x = document.createElement('h3');
      x.textContent = text;
      grid.append(x);
    };
    /** A slider with its number beside it, from `min` to `max` percent. */
    const slider = (v: number, min: number, max: number, on: (v: number) => void, title: string) => {
      const box = document.createElement('span');
      box.className = 'bg-slider';
      box.title = title;
      const r = document.createElement('input');
      r.type = 'range';
      r.min = String(min);
      r.max = String(max);
      r.value = String(Math.round(v));
      const n = document.createElement('input');
      n.type = 'number';
      n.min = String(min);
      n.max = String(max);
      n.value = r.value;
      n.className = 'md-num';
      r.addEventListener('input', () => { n.value = r.value; on(Number(r.value)); });
      n.addEventListener('input', () => { const x = parseFloat(n.value); if (Number.isFinite(x)) { const c = Math.max(min, Math.min(max, x)); r.value = String(c); on(c); } });
      // (leaving the box shows the number used)
      n.addEventListener('change', () => { const x = parseFloat(n.value); n.value = Number.isFinite(x) ? String(Math.max(min, Math.min(max, x))) : r.value; });
      box.append(r, n, unit('%'));
      return Object.assign(box, { set: (x: number) => { r.value = n.value = String(Math.round(x)); } });
    };
    const button = (text: string, title: string, on: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', on);
      return b;
    };
    const color = (v: string, on: (v: string) => void) => {
      const i = document.createElement('input');
      i.type = 'color';
      i.value = /^#[0-9a-f]{6}$/i.test(v) ? v : '#000000';
      i.addEventListener('input', () => on(i.value));
      return i;
    };

    // ------------------------------------------------ corrections
    head('Corrections');
    const bright = slider((fx.bright ?? 0) * 100, -100, 100, (v) => { fx.bright = v / 100; draw(); }, 'Brighter or darker');
    const contrast = slider((fx.contrast ?? 0) * 100, -100, 100, (v) => { fx.contrast = v / 100; draw(); }, 'More or less difference between light and dark');
    const sharp = slider((fx.sharpen ?? 0) * 100, -100, 100, (v) => { fx.sharpen = v / 100; draw(); }, 'Sharper (above 0) or softer (below 0)');
    row(grid, 'Brightness', bright);
    row(grid, 'Contrast', contrast);
    row(grid, 'Sharpen / soften', sharp);

    // ------------------------------------------------ colour
    head('Color');
    const recolor = document.createElement('select');
    for (const [id, name] of RECOLORS) recolor.add(new Option(name, id, false, id === (fx.recolor?.kind ?? 'none')));
    row(grid, 'Recolor', recolor);
    const level = slider(((fx.recolor?.kind === 'bw' ? fx.recolor.level : undefined) ?? 0.5) * 100, 1, 99, (v) => { if (fx.recolor?.kind === 'bw') fx.recolor = { kind: 'bw', ...(v !== 50 ? { level: v / 100 } : {}) }; draw(); }, 'Lighter than this turns white, darker turns black');
    const levelRow = row(grid, 'Black below', level);
    const tint0 = fx.recolor?.kind === 'tint' ? fx.recolor : { kind: 'tint' as const, dark: '#1f3864', light: '#ddebf7' };
    let tint: Extract<Recolor, { kind: 'tint' }> = tint0;
    const dark = color(tint.dark, (v) => { tint = { ...tint, dark: v }; if (fx.recolor?.kind === 'tint') fx.recolor = tint; draw(); });
    const light = color(tint.light, (v) => { tint = { ...tint, light: v }; if (fx.recolor?.kind === 'tint') fx.recolor = tint; draw(); });
    const tintRow = row(grid, 'Dark and light', dark, light);
    recolor.addEventListener('change', () => {
      const k = recolor.value;
      fx.recolor = k === 'none' ? undefined : k === 'tint' ? tint : k === 'bw' ? { kind: 'bw' } : { kind: k as 'grey' | 'sepia' | 'washout' };
      if (k === 'bw') level.set(50);
      show();
      draw();
    });
    const swatch = document.createElement('span');
    swatch.className = 'pic-swatch';
    const pickClear = button('Choose in Picture', 'Click the color in the preview to make transparent (a white or colored background)', () => { clickDoes = clickDoes === 'clear' ? 'none' : 'clear'; show(); });
    const noClear = button('None', 'No transparent color', () => { fx.clear = undefined; clickDoes = clickDoes === 'clear' ? 'none' : clickDoes; show(); draw(); });
    row(grid, 'Transparent Color', swatch, pickClear, noClear);
    const alpha = slider((fx.alpha ?? 0) * 100, 0, 100, (v) => { fx.alpha = v / 100; draw(); }, 'Transparency: how much the whole picture lets show through');
    row(grid, 'Transparency', alpha);

    // ------------------------------------------------ remove background
    head('Remove Background');
    const bgOn = document.createElement('input');
    bgOn.type = 'checkbox';
    bgOn.checked = !!fx.bg;
    addInfo(row(grid, 'Remove Background', bgOn).querySelector('span'), 'Removes background regions matching the edge color.');
    const tol = slider((fx.bg?.tol ?? BG_TOL) * 100, 1, 60, (v) => { if (fx.bg) fx.bg = { ...fx.bg, tol: v / 100 }; draw(); }, 'Color similarity threshold for background removal: increase if background remains, decrease if parts of the subject are removed');
    const tolRow = row(grid, 'Tolerance', tol);
    const keepBtn = button('Mark Areas to Keep', 'Click areas in the preview to preserve', () => { clickDoes = clickDoes === 'keep' ? 'none' : 'keep'; show(); });
    const dropBtn = button('Mark Areas to Remove', 'Click areas in the preview to remove', () => { clickDoes = clickDoes === 'drop' ? 'none' : 'drop'; show(); });
    const clearMarks = button('Clear Marks', 'Remove all keep and remove marks', () => { if (fx.bg) fx.bg = { ...(fx.bg.tol !== undefined ? { tol: fx.bg.tol } : {}) }; show(); draw(); });
    const marksRow = row(grid, 'Marks', keepBtn, dropBtn, clearMarks);
    bgOn.addEventListener('change', () => {
      fx.bg = bgOn.checked ? { ...(Number(tol.querySelector('input')!.value) / 100 !== BG_TOL ? { tol: Number(tol.querySelector('input')!.value) / 100 } : {}) } : undefined;
      if (!bgOn.checked && (clickDoes === 'keep' || clickDoes === 'drop')) clickDoes = 'none';
      show();
      draw();
    });

    // ------------------------------------------------ crop
    head('Crop');
    const shape = document.createElement('select');
    for (const p of pictureShapesWith(fx.shape)) shape.add(new Option(titleCase(p.name), p.prst, false, p.prst === (fx.shape ?? 'rect')));
    shape.addEventListener('change', () => { fx.shape = shape.value === 'rect' ? undefined : shape.value; draw(); });
    row(grid, 'Crop to shape', shape);
    const ratio = document.createElement('select');
    for (const [v, name] of ASPECTS) ratio.add(new Option(name, v));
    const applyRatio = () => {
      wasReset = false;
      if (!ratio.value) { aspect = undefined; crop = { ...(o.crop ?? { l: 0, t: 0, r: 0, b: 0 }) }; draw(); return; }
      // (picked before the picture has loaded: it is applied as soon as it has, below)
      if (!small) return;
      const want = ratio.value === 'own' ? size.w / size.h : Number(ratio.value);
      crop = aspectCrop(size.w, size.h, want);
      aspect = want;
      draw();
    };
    ratio.addEventListener('change', applyRatio);
    addInfo(row(grid, 'Crop to proportions', ratio).querySelector('span'), 'Centered; drag the crop handles to move it.');

    // ------------------------------------------------ buttons
    const buttons = document.createElement('p');
    buttons.className = 'ask-buttons bg-buttons';
    const reset = button('Reset Picture', 'Remove every setting here (the crop too)', () => {
      fx = {};
      crop = { l: 0, t: 0, r: 0, b: 0 };
      aspect = small ? size.w / size.h : undefined;
      wasReset = true;
      for (const s of [bright, contrast, sharp, alpha]) s.set(0);
      // (the sliders and colors that only matter once a setting is turned on again start from their usual values)
      tol.set(BG_TOL * 100);
      level.set(50);
      tint = { kind: 'tint', dark: '#1f3864', light: '#ddebf7' };
      dark.value = tint.dark;
      light.value = tint.light;
      recolor.value = 'none';
      bgOn.checked = false;
      shape.value = 'rect';
      ratio.value = '';
      clickDoes = 'none';
      show();
      draw();
    });
    const cancel = button('Cancel', 'Close without changing anything', () => done(null));
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = 'primary';
    ok.textContent = 'Apply';
    const spacer = document.createElement('span');
    spacer.className = 'bg-spacer';
    buttons.append(reset, spacer, cancel, ok);
    form.append(buttons);

    function show(): void {
      levelRow.hidden = fx.recolor?.kind !== 'bw';
      tintRow.hidden = fx.recolor?.kind !== 'tint';
      tolRow.hidden = marksRow.hidden = !fx.bg;
      swatch.style.background = fx.clear ?? 'transparent';
      swatch.title = fx.clear ? `${fx.clear} is transparent` : 'None';
      swatch.classList.toggle('pic-none', !fx.clear);
      pickClear.setAttribute('aria-pressed', String(clickDoes === 'clear'));
      keepBtn.setAttribute('aria-pressed', String(clickDoes === 'keep'));
      dropBtn.setAttribute('aria-pressed', String(clickDoes === 'drop'));
      preview.style.cursor = clickDoes === 'none' ? '' : 'crosshair';
      hint.textContent = clickDoes === 'clear' ? 'Click the color in the picture to make transparent.'
        : clickDoes === 'keep' ? 'Click parts of the picture to keep (green dots). Click Mark Areas to Keep again to stop.'
          : clickDoes === 'drop' ? 'Click parts of the picture to remove (red dots). Click Mark Areas to Remove again to stop.'
            : '';
    }

    // the preview: the part shown, with the settings, on a checkerboard (so see-through parts show)
    let box = { x: 0, y: 0, w: PREVIEW, h: PREVIEW };
    function draw(): void {
      const dpr = window.devicePixelRatio || 1;
      const cw = (1 - crop.l - crop.r), ch = (1 - crop.t - crop.b);
      const shownAspect = aspect ?? (small ? (size.w * cw) / (size.h * ch) : o.w / Math.max(1e-6, o.h));
      const W = PREVIEW, H = Math.round(Math.max(80, Math.min(PREVIEW, W / Math.max(0.2, shownAspect))));
      preview.style.width = `${W}px`;
      preview.style.height = `${H}px`;
      preview.width = Math.round(W * dpr);
      preview.height = Math.round(H * dpr);
      const g = preview.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const k = Math.min(W / shownAspect, H) ;
      const bw = k * shownAspect, bh = k;
      box = { x: (W - bw) / 2, y: (H - bh) / 2, w: bw, h: bh };
      // checkerboard
      const sq = 8;
      for (let y = 0; y < H; y += sq) for (let x = 0; x < W; x += sq) { g.fillStyle = ((x + y) / sq) % 2 ? '#e6e6e6' : '#ffffff'; g.fillRect(x, y, sq, sq); }
      if (!small) return;
      const f = tidyFx(fx);
      const c = f ? makeFxCanvas(small, { crop }, f) : small;
      g.imageSmoothingEnabled = true;
      g.drawImage(c, crop.l * c.width, crop.t * c.height, Math.max(1, cw * c.width), Math.max(1, ch * c.height), box.x, box.y, box.w, box.h);
      // the marks
      for (const [list, colour] of [[fx.bg?.keep, '#1e9e3a'], [fx.bg?.drop, '#d23c3c']] as const) {
        for (const [mx, my] of list ?? []) {
          const px = box.x + ((mx - crop.l) / cw) * box.w, py = box.y + ((my - crop.t) / ch) * box.h;
          g.beginPath();
          g.arc(px, py, 4, 0, Math.PI * 2);
          g.fillStyle = colour;
          g.fill();
          g.strokeStyle = '#fff';
          g.lineWidth = 1.5;
          g.stroke();
        }
      }
    }

    preview.addEventListener('click', (e) => {
      if (clickDoes === 'none' || !small) return;
      const r = preview.getBoundingClientRect();
      const u = (e.clientX - r.left - box.x) / box.w, v = (e.clientY - r.top - box.y) / box.h;
      if (u < 0 || u > 1 || v < 0 || v > 1) return;
      // as a fraction of the whole picture
      const fxp = crop.l + u * (1 - crop.l - crop.r), fyp = crop.t + v * (1 - crop.t - crop.b);
      if (clickDoes === 'clear') {
        const px = small.getContext('2d')!.getImageData(Math.min(small.width - 1, Math.floor(fxp * small.width)), Math.min(small.height - 1, Math.floor(fyp * small.height)), 1, 1).data;
        fx.clear = '#' + [px[0], px[1], px[2]].map((x) => x.toString(16).padStart(2, '0')).join('');
        clickDoes = 'none';
      } else if (fx.bg) {
        const pt: [number, number] = [+fxp.toFixed(4), +fyp.toFixed(4)];
        fx.bg = clickDoes === 'keep' ? { ...fx.bg, keep: [...(fx.bg.keep ?? []), pt] } : { ...fx.bg, drop: [...(fx.bg.drop ?? []), pt] };
      }
      show();
      draw();
    });

    let finished = false;
    const done = (v: PictureFormatResult | null) => {
      if (finished) return;
      finished = true;
      if (d.open) d.close();
      d.remove();
      resolve(v);
    };
    const result = (): PictureFormatResult => {
      const tidy = tidyFx(fx);
      const changedCrop = JSON.stringify(crop) !== JSON.stringify(o.crop ?? { l: 0, t: 0, r: 0, b: 0 });
      // proportions chosen also give the shown size its shape when the crop needs no change (a
      // stretched picture whose own proportions were chosen), as the preview shows it
      // (and so does Reset Picture, whose preview shows the whole picture in its own proportions)
      const reshaped = (!!ratio.value || wasReset) && !!aspect && Math.abs(aspect / Math.max(1e-6, o.w / Math.max(1e-6, o.h)) - 1) > 0.001;
      return { fx: tidy, ...(changedCrop ? { crop } : {}), ...((changedCrop || reshaped) && aspect ? { aspect } : {}),
        ...(ratio.value ? { ratio: ratio.value === 'own' ? 'own' as const : Number(ratio.value) } : wasReset ? { reset: true } : {}) };
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (small || (!ratio.value && !wasReset)) { done(result()); return; }
      // (Apply pressed before the picture had loaded: what the proportions or Reset Picture make of it depends on
      // its own size, so the window waits for it, or goes on without it when the picture can't be read)
      const apply = form.querySelector<HTMLButtonElement>('button[type=submit]');
      if (apply) { apply.disabled = true; apply.title = 'Waiting for the picture to load'; }
      void loaded.then(() => done(result()));
    });
    d.addEventListener('close', () => done(null));
    document.body.append(d);
    d.showModal();
    show();
    draw();
    // the picture, made small enough to change at once as the sliders move
    const loaded = loadImage(o.src).then((img) => {
      const iw = img.naturalWidth || o.w, ih = img.naturalHeight || o.h;
      const k = Math.min(1, (PREVIEW * 2) / Math.max(iw, ih));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(iw * k));
      c.height = Math.max(1, Math.round(ih * k));
      c.getContext('2d', { willReadFrequently: true })!.drawImage(img, 0, 0, c.width, c.height);
      if (finished) return;
      small = c;
      size = { w: iw, h: ih };
      // (Reset Picture pressed before it had loaded: its own proportions are known now)
      if (wasReset) aspect = iw / ih;
      if (ratio.value) applyRatio(); else draw();
    }).catch(() => { hint.textContent = 'This picture could not be read.'; });
  });
}
