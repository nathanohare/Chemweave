// Drawing laid-out text on a canvas (or on the recording canvas that makes pictures for Word
// and PowerPoint).

import type { Glyphs, LaidLine, TextLayout } from './layout';
import { placeX, pieceX, stretchesAt } from './layout';
import { charStarts } from './clusters';
import { withFx } from './fx';
import type { TextFx } from '../model';

export const fontOf = (g: Glyphs): string => `${g.style}${g.size}px ${g.family}`;

/** Draw a text laid out by layoutText with its origin at (ox, oy) (or only its lines from `from` up to `to`). */
export function drawLayout(ctx: CanvasRenderingContext2D, lay: TextLayout, ox: number, oy: number, from = 0, to = lay.lines.length): void {
  for (let i = from; i < to; i++) {
    const l = lay.lines[i];
    // highlighter colours go under all the line's text
    for (const g of l.pieces) {
      if (!g.highlight || g.hidden) continue;
      ctx.fillStyle = g.highlight;
      const h = l.above !== undefined ? Math.min(l.above, l.ascent * 1.12) : l.ascent;
      ctx.fillRect(ox + g.x, oy + l.y - h, g.w, h + l.descent);
    }
    if (l.marker) drawGlyphs(ctx, lay, l, l.marker, ox, oy);
    for (const g of l.pieces) drawGlyphs(ctx, lay, l, g, ox, oy);
  }
  ctx.fillStyle = '#000';
}

function drawGlyphs(ctx: CanvasRenderingContext2D, lay: TextLayout, l: LaidLine, g: Glyphs, ox: number, oy: number): void {
  // figures are drawn by the document itself; a field shows its text
  if ((g.obj !== undefined && g.shown === undefined) || g.hidden) return;
  ctx.font = fontOf(g);
  ctx.fillStyle = g.color ?? '#000';
  // (a right-to-left piece drawn so, placed by its left end as every piece is)
  const c = ctx as { direction?: string };
  const dir = c.direction, align = ctx.textAlign;
  if (g.rtl) { c.direction = 'rtl'; ctx.textAlign = 'left'; }
  const y = oy + l.y + g.dy;
  // text effects: drawn in a state of their own
  const fx = !g.tab ? lookFx(g) : undefined;
  if (fx) ctx.save();
  const draw = fx ? withFx(ctx, fx, g.size) : (t: string, x: number, yy: number) => ctx.fillText(t, x, yy);
  // a soft hyphen draws nothing (a line broken at one gets a hyphen glyph of its own)
  const put = (t: string, x: number, yy: number) => { const u = t.includes('\u00ad') ? t.split('\u00ad').join('') : t; if (u) draw(u, x, yy); };
  if (g.tab) {
    // a tab shows nothing but its leader: dots, a dashed or a solid line along the baseline
    if (g.leader === 'underscore') ctx.fillRect(ox + g.x, oy + l.y + Math.max(1, g.size * 0.1), g.w, Math.max(0.5, g.size * 0.05));
    else if (g.leader) {
      const mark = g.leader === 'dot' ? '.' : '-';
      const step = Math.max(1, lay.measure(mark, g.size, g.family, g.style) * (g.leader === 'dot' ? 1.6 : 1.3));
      // dots line up from one line to the next (on a grid from the margin), as Word's do
      for (let x = Math.ceil((g.x + 0.5) / step) * step; x + step <= g.x + g.w + 0.01; x += step) ctx.fillText(mark, ox + x, y);
    }
  } else {
    /** The piece's text, each part where it goes (moved by dx, dy), put by `p`. */
    const pass = (p: (t: string, x: number, yy: number) => void, dx = 0, dy = 0) => {
      if (g.shown !== undefined) p(g.shown, ox + g.x + dx, y + dy);
      else if (g.spacing) {
        // (spaces alone draw nothing: an equation's room can be 10,000 of them, each measured from the piece's start)
        if (!g.text.trim()) return;
        // spaced out (or condensed): each whole character where the spacing puts it
        eachChar(g.text, (ch, k, end) => { if (ch !== ' ') p(ch, ox + g.x + (g.rtl ? g.w - pieceX(lay, g, end) : pieceX(lay, g, k)) + dx, y + dy); });
      } else if (g.wide) {
        // justified Chinese or Japanese: each stretch of text between the places the line is stretched at, the spaces left out
        for (let a = 0, b = 1; b <= g.text.length; b++) {
          if (b < g.text.length && g.text[b] !== ' ' && g.text[b - 1] !== ' ' && !stretchesAt(g.text, b)) continue;
          // (punctuation in a right-to-left line: from the piece's right end)
          const part = g.text.slice(a, b), left = g.rtl ? g.w - pieceX(lay, g, a) - lay.measure(part, g.size, g.family, g.style) : pieceX(lay, g, a);
          if (g.text[a] !== ' ') p(part, ox + g.x + left + dx, y + dy);
          a = b;
        }
      } else if (g.spread) {
        // justified: each word goes where the stretched spaces put it
        let k = 0;
        for (const word of g.text.split(' ')) {
          // (a right-to-left piece's words from its right end)
          if (word) p(word, ox + g.x + (g.rtl ? g.w - pieceX(lay, g, k + word.length) : pieceX(lay, g, k)) + dx, y + dy);
          k += word.length + 1;
        }
      } else p(g.text, ox + g.x + dx, y + dy);
    };
    if (g.look) drawUnder(ctx, g, pass);
    pass(put);
  }
  if (fx) {
    ctx.restore();
    ctx.font = fontOf(g);
    ctx.fillStyle = g.color ?? '#000';
  }
  if (g.rtl) { c.direction = dir; ctx.textAlign = align; }
  if (g.underline) {
    // from the text's own size (the line's height also takes in pictures set in the line)
    const base = g.size;
    const thick = Math.max(0.5, base * 0.05), top = oy + l.y + Math.max(1, base * 0.1);
    ctx.fillRect(ox + g.x, top, g.w, thick);
    if (g.twice?.under) ctx.fillRect(ox + g.x, top + 2 * thick, g.w, thick);
  }
  if (g.strike) {
    // through the middle of the small letters
    const thick = Math.max(0.5, g.size * 0.05), at = oy + l.y + g.dy - g.size * 0.27;
    if (g.twice?.through) for (const off of [-thick, thick]) ctx.fillRect(ox + g.x, at + off, g.w, thick);
    else ctx.fillRect(ox + g.x, at, g.w, thick);
  }
  if (g.look && !g.tab) drawOver(ctx, lay, g, ox + g.x, y);
}

/** Go through a text by whole characters (an emoji or a letter with its accents is one), each with where it starts and ends. */
function eachChar(text: string, f: (ch: string, start: number, end: number) => void): void {
  const starts = charStarts(text);
  const n = starts?.length ?? text.length;
  for (let i = 0; i < n; i++) {
    const a = starts ? starts[i] : i, b = starts ? starts[i + 1] ?? text.length : i + 1;
    f(text.slice(a, b), a, b);
  }
}

/** A piece's text effects, with Word's hollow letters (its outline in the text's colour, nothing inside). */
function lookFx(g: Glyphs): TextFx | undefined {
  if (!g.look?.hollow) return g.fx;
  return { ...g.fx, outline: g.fx?.outline ?? g.color ?? '#000', noFill: true };
}

/** Word's effects under a piece's letters: its glow, and the grey copy of raised or pressed-in letters. */
function drawUnder(ctx: CanvasRenderingContext2D, g: Glyphs, pass: (p: (t: string, x: number, yy: number) => void, dx?: number, dy?: number) => void): void {
  const look = g.look!;
  const put = (t: string, x: number, yy: number) => { const u = t.split('\u00ad').join(''); if (u) ctx.fillText(u, x, yy); };
  if (look.glow && 'shadowColor' in ctx && typeof ctx.getTransform === 'function') {
    // a halo of the glow's colour (shadows are in screen pixels: scaled by the canvas's own)
    ctx.save();
    const m = ctx.getTransform(), k = Math.hypot(m.a, m.b) || 1;
    ctx.shadowColor = rgba(look.glow.color, look.glow.alpha);
    ctx.shadowBlur = look.glow.r * 2 * k;
    ctx.shadowOffsetX = ctx.shadowOffsetY = 0;
    ctx.fillStyle = rgba(look.glow.color, look.glow.alpha);
    pass(put);
    ctx.restore();
  }
  if (look.emboss || look.imprint) {
    // a grey copy below and to the right (raised) or above and to the left (pressed in)
    const d = Math.max(0.4, g.size * 0.05) * (look.emboss ? 1 : -1);
    ctx.save();
    ctx.fillStyle = '#9a9a9a';
    pass(put, d, d);
    ctx.restore();
  }
}

/** Word's effects over a piece: a box round it, and emphasis marks at its characters. */
function drawOver(ctx: CanvasRenderingContext2D, lay: TextLayout, g: Glyphs, x: number, y: number): void {
  const look = g.look!;
  ctx.save();
  if (look.border) {
    ctx.strokeStyle = look.border.color ?? g.color ?? '#000';
    ctx.lineWidth = look.border.w;
    ctx.strokeRect(x, y - g.size * 0.86, g.w, g.size * 1.1);
  }
  if (look.em) {
    ctx.fillStyle = ctx.strokeStyle = g.color ?? '#000';
    ctx.lineWidth = Math.max(0.3, g.size * 0.04);
    const r = Math.max(0.5, g.size * 0.07);
    // above the letters, or (underDot) below the line
    const my = look.em === 'underDot' ? y + g.size * 0.3 : y - g.size * 0.95;
    eachChar(g.text, (ch, k, end) => {
      // (none at spaces and soft hyphens; one for a letter with its accents or an emoji)
      if (/^[\s\u00ad]/.test(ch)) return;
      // (at the middle of the letter, not of the letter and the spacing after it)
      const mid = g.wide ? pieceX(lay, g, k) + lay.measure(ch, g.size, g.family, g.style) / 2 : (pieceX(lay, g, k) + pieceX(lay, g, end) + (g.rtl ? 1 : -1) * (g.spacing ?? 0)) / 2;
      // (in right-to-left text, from the piece's right end)
      const cx = x + (g.rtl ? g.w - mid : mid);
      ctx.beginPath();
      if (look.em === 'circle') { ctx.arc(cx, my, r * 1.4, 0, Math.PI * 2); ctx.stroke(); return; }
      ctx.arc(cx, my, r, 0, Math.PI * 2);
      ctx.fill();
      // (a comma: a dot with a tail)
      if (look.em === 'comma') { ctx.beginPath(); ctx.moveTo(cx + r * 0.6, my); ctx.quadraticCurveTo(cx + r * 0.8, my + r * 2, cx - r * 0.6, my + r * 2.6); ctx.stroke(); }
    });
  }
  ctx.restore();
}

/** A colour (#rrggbb) at an opacity. */
function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.round(a * 1000) / 1000})`;
}

/** The color formatting marks are drawn in (Home > Show/Hide ¶): a muted blue, as Word's are on screen. */
export const MARK_COLOR = '#5b78a8';

/**
 * Formatting marks over a laid-out text (Home > Show/Hide ¶, as Word's): a raised dot for each
 * space, an arrow across each tab, and ¶ where each paragraph ends (or ¤ at the end of a table
 * cell's text, `cell`). Only for the screen: never in a picture, a print or a file.
 */
export function drawMarks(ctx: CanvasRenderingContext2D, lay: TextLayout, ox: number, oy: number, from = 0, to = lay.lines.length, cell = false): void {
  ctx.save();
  ctx.fillStyle = MARK_COLOR;
  ctx.textAlign = 'center';
  for (let i = from; i < to; i++) {
    const l = lay.lines[i];
    let end = l.x, last: Glyphs | undefined;
    for (const g of l.pieces) {
      if (g.hidden || g.decor) continue;
      last = g;
      end = Math.max(end, g.x + g.w);
      if (g.obj !== undefined && !g.tab) continue;
      const y = oy + l.y + g.dy;
      if (g.tab) {
        ctx.font = `${g.size}px ${g.family}`;
        ctx.fillText('→', ox + g.x + g.w / 2, y);
        continue;
      }
      // a space's dot sits at its middle, as high as the middle of the small letters
      for (let k = g.text.indexOf(' '); k >= 0; k = g.text.indexOf(' ', k + 1)) {
        const a = placeX(lay, g, k), b = placeX(lay, g, k + 1);
        const r = Math.max(0.45, g.size * 0.055);
        ctx.beginPath();
        ctx.arc(ox + g.x + (a + b) / 2, y - g.size * 0.27, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (!l.last) continue;
    const size = last?.size ?? l.size ?? 12;
    ctx.font = `${size}px ${last?.family ?? 'serif'}`;
    // (at the paragraph's end: its left, where it runs right to left)
    const leftEnd = !!last?.rtl;
    ctx.textAlign = leftEnd ? 'right' : 'left';
    const start = Math.min(l.x, ...l.pieces.filter((g) => !g.hidden && !g.decor).map((g) => g.x));
    ctx.fillText(cell && i === lay.lines.length - 1 ? '¤' : '¶', leftEnd ? ox + start - size * 0.08 : ox + end + size * 0.08, oy + l.y);
    ctx.textAlign = 'center';
  }
  ctx.restore();
}
