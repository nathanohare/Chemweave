// Toolbar icons (24×24 SVG, drawn with the current text colour).

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** A ring's size written small in its middle, so the larger rings tell apart at a glance. */
const ringSize = (n: number) => `<text x="12" y="15.3" font-size="8.5" font-weight="600" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui, sans-serif">${n}</text>`;

/**
 * Hashes across a bond from (x1,y1) to (x2,y2), each `from` long at the start growing to `to`
 * at the end (equal for a hashed bond, growing for a hashed wedge).
 */
function hashes(n: number, from: number, to: number, x1 = 5, y1 = 18.5, x2 = 19, y2 = 5.5): string {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len, px = -uy, py = ux;
  let out = '';
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), w = (from + (to - from) * t) / 2;
    const cx = x1 + dx * t, cy = y1 + dy * t;
    out += `<line x1="${(cx - px * w).toFixed(2)}" y1="${(cy - py * w).toFixed(2)}" x2="${(cx + px * w).toFixed(2)}" y2="${(cy + py * w).toFixed(2)}"/>`;
  }
  return `<g stroke-width="1.4" stroke-linecap="butt">${out}</g>`;
}

/** A sine wave of `waves` whole waves and amplitude `amp` along the line from (x1,y1) to (x2,y2), as path data. */
function sineAlong(x1: number, y1: number, x2: number, y2: number, waves: number, amp: number): string {
  const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const steps = waves * 24;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, a = amp * Math.sin(t * waves * 2 * Math.PI);
    pts.push(`${(x1 + ux * len * t - uy * a).toFixed(2)} ${(y1 + uy * len * t + ux * a).toFixed(2)}`);
  }
  return 'M' + pts.join(' L');
}

/** sineAlong with the amplitude growing from nothing at the start to `amp` at the end (a wavy wedge). */
function growingSine(x1: number, y1: number, x2: number, y2: number, waves: number, amp: number): string {
  const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const steps = waves * 24;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, a = amp * t * Math.sin(t * waves * 2 * Math.PI);
    pts.push(`${(x1 + ux * len * t - uy * a).toFixed(2)} ${(y1 + uy * len * t + ux * a).toFixed(2)}`);
  }
  return 'M' + pts.join(' L');
}

function poly(n: number, r = 8, inner = false, flat = false, label = ''): string {
  const pts: [number, number][] = [];
  const start = flat ? -Math.PI / 2 + Math.PI / n : -Math.PI / 2;
  for (let i = 0; i < n; i++) {
    const a = start + (i * 2 * Math.PI) / n;
    pts.push([12 + r * Math.cos(a), 12.5 + r * Math.sin(a)]);
  }
  let s = `<polygon points="${pts.map((p) => p.map((v) => v.toFixed(2)).join(',')).join(' ')}"/>`;
  if (inner) {
    // alternate inner lines for the aromatic rings
    for (let i = 0; i < n - (n % 2); i += 2) {
      const a = pts[i], b = pts[(i + 1) % n];
      const k = 0.72;
      const ia: [number, number] = [12 + (a[0] - 12) * k, 12.5 + (a[1] - 12.5) * k];
      const ib: [number, number] = [12 + (b[0] - 12) * k, 12.5 + (b[1] - 12.5) * k];
      s += `<line x1="${ia[0].toFixed(2)}" y1="${ia[1].toFixed(2)}" x2="${ib[0].toFixed(2)}" y2="${ib[1].toFixed(2)}"/>`;
    }
  }
  return svg(s + label);
}

export const ICONS: Record<string, string> = {
  // a radical's dot with a small + or −
  'sym-radical-cation': svg('<circle cx="7" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M12.5 12h8M16.5 8v8"/>'),
  'sym-radical-anion': svg('<circle cx="7" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M12.5 12h8"/>'),
  'sym-dagger': svg('<path d="M12 3.5v17M7.5 8.5h9"/>'),
  select: svg('<rect x="4" y="5" width="16" height="14" stroke-dasharray="2.5 2"/>'),
  lasso: svg('<path d="M7 17c-3.5-1.5-4-6 0-9s11-3.5 13 0-2 8.5-8 8.5c-2 0-3.5-.3-5-.5" stroke-dasharray="2.5 2"/><path d="M7 17c0 1.5 1 3 2.5 3.5"/>'),
  'ink-pen': svg('<path d="M4 20l1-4.2L16.5 4.3a1.8 1.8 0 0 1 2.6 0l.6.6a1.8 1.8 0 0 1 0 2.6L8.2 19z"/><path d="M14.5 6.3l3.2 3.2"/><path d="M12 20.5c2-1.8 3 .8 5-.6s2.5-.4 3.5.1"/>'),
  'ink-highlighter': svg('<path d="M9 13l7.5-8.5 4 3.5L13 16.5z"/><path d="M9 13l-1.5 3.2 2.3 2 3.2-1.7"/><path d="M3 21h18" stroke-width="3" stroke-opacity=".35"/>'),
  'ink-convert': svg('<path d="M3 17c2-5 3.5-5 4 0s2 3 3.5-1"/><path d="M16 5l4.3 2.5v5L16 15l-4.3-2.5v-5z"/><path d="M5 5v4M3 7h4"/>'),
  'ink-eraser': svg('<path d="M13.5 4.5l5 5-7 7H8l-3-3z"/><path d="M9.5 8.5l5 5"/><path d="M3 20.5c2-2 3.5 1.5 5.5 0s3.5 1 5.5 0"/>'),
  eraser: svg('<path d="M14.5 4.5l5 5-9 9H6l-2.5-2.5z"/><path d="M10 9l5 5"/><path d="M11 18.5h9"/>'),
  'bond-single': svg('<line x1="5" y1="18" x2="19" y2="6"/>'),
  'bond-double': svg('<line x1="4" y1="16" x2="17" y2="5"/><line x1="7" y1="19" x2="20" y2="8"/>'),
  'bond-double-dash': svg('<line class="a" x1="4" y1="16" x2="17" y2="5"/><line class="a" x1="7" y1="19" x2="20" y2="8" stroke-dasharray="2.4 2"/>'),
  'bond-triple-dash': svg('<line class="a" x1="5.5" y1="17.5" x2="18" y2="7"/><line class="a" x1="3.5" y1="15" x2="15.5" y2="4.5"/><line class="a" x1="8.5" y1="19.5" x2="20.5" y2="9" stroke-dasharray="2.4 2"/>'),
  'bond-double-bold': svg('<line class="a" x1="4" y1="15.5" x2="17" y2="4.5"/><line class="a" x1="7.5" y1="19" x2="20" y2="8.5" stroke-width="3.4" stroke-linecap="butt"/>'),
  'bond-double-hash': svg('<line class="a" x1="4" y1="15" x2="17" y2="4"/><line class="a" x1="8" y1="19.5" x2="20.5" y2="9" stroke-width="4.4" stroke-linecap="butt" stroke-dasharray="1.4 1.6"/>'),
  'bond-either': svg('<line x1="4" y1="16.5" x2="20" y2="7.5"/><line x1="6" y1="19.5" x2="18" y2="4.5"/>'),
  'bond-aromatic': svg('<polygon points="12,3 19.8,7.5 19.8,16.5 12,21 4.2,16.5 4.2,7.5" stroke-opacity=".35"/><line x1="19.8" y1="7.5" x2="19.8" y2="16.5"/><line x1="16.4" y1="8.5" x2="16.4" y2="15.5" stroke-dasharray="2 1.7"/>'),
  'bond-triple': svg('<line x1="3.5" y1="15" x2="15.5" y2="4.5"/><line x1="5.5" y1="17.5" x2="18" y2="7"/><line x1="8.5" y1="19.5" x2="20.5" y2="9"/>'),
  'bond-wedge': svg('<path d="M5 18L18.4 4.6 20 6.4z" fill="currentColor"/>'),
  // the hashed wedge widens from a point like the wedge beside it; the hashed bond stays narrow
  'bond-hashWedge': svg(hashes(6, 0.6, 8.5)),
  'bond-hash': svg(hashes(6, 3.2, 3.2)),
  'bond-bold': svg('<line x1="5" y1="18" x2="19" y2="6" stroke-width="4" stroke-linecap="butt"/>'),
  'bond-dash': svg('<line x1="5" y1="18" x2="19" y2="6" stroke-dasharray="2 2.2"/>'),
  // the outline of a wedge
  'bond-hollowWedge': svg('<path d="M4.5 18.8L17.4 4.2 20.6 7.3z" stroke-width="1.4" stroke-linejoin="miter"/>'),
  // a wave that widens from the stereocenter
  'bond-wavyWedge': svg(`<path d="${growingSine(4, 19, 20, 5, 3, 3)}" stroke-width="1.4"/>`),
  // a hydrogen bond: H, then dots to the acceptor
  'bond-hydrogen': svg('<text x="5" y="20.5" font-size="8.5" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui, sans-serif">H</text><line x1="9.5" y1="14" x2="20" y2="4.5" stroke-width="2.2" stroke-dasharray="0.01 3.4"/>'),
  // an ionic bond: dashed, from + to −
  'bond-ionic': svg('<line x1="7" y1="16" x2="17" y2="7" stroke-dasharray="2 2.2"/><path d="M2.5 19.5h4.5M4.75 17.25v4.5M17.5 3h4.5" stroke-width="1.3"/>'),
  // a group bonded into a ring's middle, any of the ring's atoms
  'bond-variable': svg('<polygon points="15,5 21,8.5 21,15.5 15,19 9,15.5 9,8.5"/><line x1="2" y1="12" x2="15" y2="12"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/>'),
  // a bond forming in a transition state: dashed between two atoms, marked ‡
  'bond-partial': svg('<line x1="5" y1="18.5" x2="15" y2="9.5" stroke-dasharray="2 2"/><circle cx="4.2" cy="19.2" r="1.7" fill="currentColor" stroke="none"/><circle cx="15.8" cy="8.8" r="1.7" fill="currentColor" stroke="none"/><path d="M19.5 2.5v9M17 5h5M17 8.8h5" stroke-width="1.4"/>'),
  // the Ligand Library: a metal held by a chelate ring, beside the lines of a list
  'ligand-library-open': svg('<circle cx="7" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M7 12l4-4M7 12l4 4M11 8c2.5 1 2.5 7 0 8"/><path d="M15.5 5h5M15.5 9.5h5M15.5 14h5M15.5 18.5h5" stroke-width="1.4"/>'),
  'own-template-add': svg('<polygon points="12,3 19,7 19,15 12,19 5,15 5,7" stroke-dasharray="2 2"/><path d="M12 8v7M8.5 11.5h7"/>'),
  // a chain cut in two, the pieces moving apart
  fragment: svg('<polyline points="2.5,17 6,13 9.5,17"/><polyline points="14.5,12 18,8 21.5,12"/><line x1="12" y1="3" x2="12" y2="21" stroke-dasharray="2 2"/><path d="M9 7.5l-2.5 2M15 16.5l2.5-2" stroke-width="1.3"/>'),
  // a ring tipped back into the page, and the way it turns
  perspective: svg('<polygon points="3.5,15 8,11.5 16,11.5 20.5,15 16,18.5 8,18.5"/><path d="M5 8.5C8 4.5 16 4.5 19 8.5"/><path d="M19.4 4.6l-.4 3.9-3.8-.7" stroke-width="1.4"/>'),
  // an eye, front on, with a dotted arrow coming out of it (the Newman Projection tool)
  newman: svg('<path d="M2.5 9c2.4-3.6 5.2-5.3 8-5.3s5.6 1.7 8 5.3c-2.4 3.6-5.2 5.3-8 5.3S4.9 12.6 2.5 9z"/><circle cx="10.5" cy="9" r="2.3"/><path d="M13.5 13.2l5.6 5.6" stroke-dasharray="2 1.7"/><path d="M15.6 19.4h3.9v-3.9"/>'),
  // two rings at right angles (a biaryl seen in 3-D), and the way they turn
  'perspective-3d': svg('<polygon points="7,10.5 10.5,12.5 10.5,16.5 7,18.5 3.5,16.5 3.5,12.5"/><line x1="10.5" y1="14.5" x2="14" y2="14.5"/><polygon points="14,14.5 16,10.5 19.5,11.5 21,15.5 19,19.5 15.5,18.5"/><path d="M5 7C8 3 16 3 19 7"/><path d="M19.4 3.1l-.4 3.9-3.8-.7" stroke-width="1.4"/>'),
  element: svg('<rect x="3" y="4" width="5" height="5"/><rect x="3" y="9" width="5" height="5"/><rect x="8" y="9" width="5" height="5"/><rect x="16" y="4" width="5" height="5"/><rect x="16" y="9" width="5" height="5"/><rect x="8" y="16" width="8" height="4"/>'),
  'bond-quadruple': svg('<line class="a" x1="3" y1="14" x2="14" y2="4"/><line class="a" x1="5" y1="16.3" x2="16.3" y2="6"/><line class="a" x1="7.5" y1="18.5" x2="18.8" y2="8"/><line class="a" x1="10" y1="20.5" x2="21" y2="10.5"/>'),
  'bond-dative': svg('<line x1="4" y1="19" x2="17" y2="7"/><path d="M20 4l-7.2 2.3 4.8 5z" fill="currentColor"/>'),
  // a ring bonded through its middle to a metal, M
  'bond-hapto': svg('<polygon points="12,2.8 17.4,6.3 15.3,11.5 8.7,11.5 6.6,6.3"/><line x1="12" y1="7.8" x2="12" y2="15"/><text x="12" y="22.2" font-size="8" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui, sans-serif">M</text>'),
  // a smooth sine wave along the bond, three waves long
  'bond-wavy': svg(`<path d="${sineAlong(3.5, 18.5, 20.5, 5.5, 3, 1.7)}"/>`),
  // a zig-zag chain with the drawing's real 120° angles (each bond 30° off level)
  chain: svg('<polyline points="3,13.3 7.5,10.7 12,13.3 16.5,10.7 21,13.3"/>'),
  'ring-3': poly(3),
  'ring-4': poly(4, 8, false, true),
  'ring-5': poly(5),
  'ring-6': poly(6),
  'ring-7': poly(7, 8.5, false, false, ringSize(7)),
  'ring-8': poly(8, 8.5, false, true, ringSize(8)),
  // the Large rings palette's button, on the same grid as the rings above it
  'tpl-ring9': poly(9, 8.5, false, false, ringSize(9)),
  'ring-benzene': poly(6, 8, true),
  'ring-cp': poly(5, 8, true),
  text: svg('<path d="M6 19L12 5l6 14"/><path d="M8.4 14h7.2"/>'),
  arrow: svg('<line x1="3" y1="12" x2="18" y2="12"/><path d="M15 8.5l5 3.5-5 3.5z" fill="currentColor"/>'),
  'arrow-dashed': svg('<line x1="3" y1="12" x2="17" y2="12" stroke-dasharray="2.6 2.2"/><path d="M15 8.5l5 3.5-5 3.5z" fill="currentColor"/>'),
  'arrow-hollow': svg('<line x1="3" y1="12" x2="14" y2="12"/><path d="M14 8l6.5 4-6.5 4z"/>'),
  'arrow-bold': svg('<line x1="3" y1="12" x2="15" y2="12" stroke-width="3.4" stroke-linecap="butt"/><path d="M14.5 7l6.5 5-6.5 5z" fill="currentColor"/>'),
  'arrow-open': svg('<path d="M3 12h16.5M14 6.5l6 5.5-6 5.5"/>'),
  'arrow-double': svg('<line x1="6" y1="12" x2="18" y2="12"/><path d="M15 8.5l5 3.5-5 3.5zM9 8.5L4 12l5 3.5z" fill="currentColor"/>'),
  'arrow-equilibrium': svg('<path d="M3 9.5h17l-5-3.5M21 14.5H4l5 3.5"/>'),
  'arrow-retro': svg('<path d="M3 9.8h13.5M3 14.2h13.5M14 6.5l6 5.5-6 5.5"/>'),
  'arrow-nogo': svg('<line x1="3" y1="12" x2="18" y2="12"/><path d="M15 8.5l5 3.5-5 3.5z" fill="currentColor"/><path d="M8.5 8.5l4 7M12.5 8.5l-4 7"/>'),
  'arrow-nogo-hash': svg('<line x1="3" y1="12" x2="18" y2="12"/><path d="M15 8.5l5 3.5-5 3.5z" fill="currentColor"/><path d="M7.5 16l3-8M10.5 16l3-8"/>'),
  'arrow-dipole': svg('<line x1="3" y1="12" x2="18" y2="12"/><path d="M15 8.5l5 3.5-5 3.5z" fill="currentColor"/><path d="M6.5 8.5v7"/>'),
  'shape-freeform': svg('<path d="M4 18C5 9 9 6 12 10s5 7 8-4"/><path d="M3 16.5l2 3M4 15l2.5 4" stroke-width="0" /><circle cx="4" cy="18" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="10" r="1.4" fill="currentColor" stroke="none"/><circle cx="20" cy="6" r="1.4" fill="currentColor" stroke="none"/>'),
  'arrow-curved': svg('<path d="M4 17A8 8 0 0 1 20 16"/><path d="M20 19.5l-2.9-5.6h5.8z" fill="currentColor" stroke="none"/>'),
  'arrow-fishhook': svg('<path d="M4 17A8 8 0 0 1 20 16"/><path d="M20 19.5l2.9-5.6H20z" fill="currentColor" stroke="none"/>'),
  'arrow-s': svg('<path d="M3 16C4.5 6 10.5 6 12 12S19.6 19 20 10.6"/><path d="M20 5l2.9 5.6h-5.8z" fill="currentColor" stroke="none"/>'),
  'arrow-s-fishhook': svg('<path d="M3 16C4.5 6 10.5 6 12 12S19.6 19 20 10.6"/><path d="M20 5l2.9 5.6H20z" fill="currentColor" stroke="none"/>'),
  // (wide and slightly rounded, so a box never reads as cyclobutane)
  'shape-rect': svg('<rect x="2.5" y="6.5" width="19" height="11" rx="1.5"/>'),
  'shape-rect-rounded': svg('<rect x="2.5" y="6.5" width="19" height="11" rx="4"/>'),
  'shape-rect-shadow': svg('<rect x="3.5" y="5" width="15" height="12"/><path d="M20 7.2v11.8H6" stroke-width="2.4" opacity="0.45" stroke-linecap="butt"/>'),
  'shape-rect-rounded-shadow': svg('<rect x="3.5" y="5" width="15" height="12" rx="3"/><path d="M20 8.5v7.5a3 3 0 0 1-3 3H7.5" stroke-width="2.4" opacity="0.45" stroke-linecap="butt"/>'),
  'shape-rect-dashed': svg('<rect x="2.5" y="6.5" width="19" height="11" rx="1.5" stroke-dasharray="2.6 2"/>'),
  /** Insert Structure (Document and Spreadsheet): the dashed "+" box a reaction arrow shows on hover, where a structure can go. */
  'insert-structure': svg('<rect x="3.5" y="5.5" width="17" height="13" stroke-dasharray="3 2.4"/><path d="M12 8.6v6.8M8.6 12h6.8" stroke-width="1.7"/>'),
  'shape-circle': svg('<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>'),
  'shape-circle-filled': svg('<circle cx="12" cy="12" r="5" fill="currentColor"/>'),
  'shape-oval': svg('<ellipse cx="12" cy="12" rx="9" ry="6"/>'),
  'shape-oval-shadow': svg('<path d="M19.5 9.5c1.6 1.2 2 2.6 2 3.6 0 3.3-4 6-9 6-2.4 0-4.5-.6-6.1-1.7" stroke-width="2.4" opacity="0.45" stroke-linecap="butt"/><ellipse cx="11" cy="11" rx="8.5" ry="5.8"/>'),
  'shape-line': svg('<line x1="4" y1="19" x2="20" y2="5"/>'),
  'shape-line-dashed': svg('<line x1="4" y1="19" x2="20" y2="5" stroke-dasharray="2.6 2.2"/>'),
  'shape-line-dotted': svg('<line x1="4" y1="19" x2="20" y2="5" stroke-width="2.2" stroke-dasharray="0.01 3.5"/>'),
  'shape-line-bold': svg('<line x1="5" y1="18" x2="19" y2="6" stroke-width="3.4"/>'),
  'bracket-square': svg('<path d="M8.5 4H5.5v16h3M15.5 4h3v16h-3"/>'),
  'bracket-round': svg('<path d="M8.5 4c-4.5 4-4.5 12 0 16M15.5 4c4.5 4 4.5 12 0 16"/>'),
  'bracket-ts': svg('<path d="M7 5H4v15h3M14 5h3v15h-3"/><path d="M20.5 1.5v8M18.3 3.6h4.4M18.3 6.8h4.4" stroke-width="1.3"/>'),
  'bracket-left': svg('<path d="M14 4H9v16h5"/>'),
  'bracket-right': svg('<path d="M10 4h5v16h-5"/>'),
  'bracket-round-left': svg('<path d="M14 4c-5 4-5 12 0 16"/>'),
  'bracket-round-right': svg('<path d="M10 4c5 4 5 12 0 16"/>'),
  'bracket-curly-left': svg('<path d="M14.5 4c-2 0-2.5 1-2.5 3v2.5c0 1.5-.8 2.5-2.5 2.5 1.7 0 2.5 1 2.5 2.5V17c0 2 .5 3 2.5 3"/>'),
  'bracket-curly-right': svg('<path d="M9.5 4c2 0 2.5 1 2.5 3v2.5c0 1.5.8 2.5 2.5 2.5-1.7 0-2.5 1-2.5 2.5V17c0 2-.5 3-2.5 3"/>'),
  // a point of attachment, each kind at the end of a bond: a numbered diamond, a star, a polymer bead, a wavy line
  'attach-point-numbered': svg('<line x1="2.5" y1="12" x2="8" y2="12"/><path d="M14.5 5l7 7-7 7-7-7z" fill="currentColor" stroke="none"/><path d="M13 10.3l1.8-1.3v6" stroke="var(--panel, #fff)" stroke-width="1.5"/>'),
  'attach-point-star': svg('<line x1="2.5" y1="12" x2="10" y2="12"/><path d="M16.5 7v10M12.2 9.5l8.6 5M20.8 9.5l-8.6 5"/>'),
  'attach-point-bead': svg('<line x1="2.5" y1="12" x2="8.5" y2="12"/><circle cx="15" cy="12" r="6.3" fill="currentColor" fill-opacity=".3"/><path d="M11.8 10.8a3.6 3.6 0 0 1 2.6-2.4" stroke-width="1.3"/>'),
  'attach-point-wavy': svg('<line x1="3" y1="12" x2="15" y2="12"/><path d="M15 3c3 1.5 3 3 0 4.5s-3 3 0 4.5 3 3 0 4.5-3 3 0 4.5"/>'),
  // two rings fused, the hydrogen on the shared carbon a dot (toward you) or two short bars (away)
  'sym-hdot': svg('<path d="M12 13v7M12 13L4.5 8.5M12 13l7.5-4.5"/><circle cx="12" cy="13" r="3.2" fill="currentColor" stroke="none"/>'),
  'sym-hdash': svg('<path d="M12 11V3.5M12 11l-7.5 4.5M12 11l7.5 4.5"/><path d="M9 15.8h6M9 19.3h6" stroke-width="2" stroke-linecap="butt"/>'),
  'sym-plain-plus': svg('<path d="M6.5 12h11M12 6.5v11"/>'),
  'sym-plain-minus': svg('<path d="M6.5 12h11"/>'),
  'sym-ddagger': svg('<path d="M12 3v18M7 7.5h10M7 14h10" stroke-width="1.8"/>'),
  // a single orbital lobe, shaded like the default phase (its point at the bottom, on the atom)
  'sym-lobe': svg('<path d="M12 21C9.6 18.6 6 15.4 6 10.6 6 6.6 8.6 3.5 12 3.5s6 3.1 6 7.1c0 4.8-3.6 8-6 10.4z" fill="currentColor" fill-opacity=".38"/>'),
  'sym-lonepair': svg('<text x="12" y="19" font-size="13" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial, sans-serif">O</text><circle cx="9.5" cy="4.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="14.5" cy="4.5" r="1.3" fill="currentColor" stroke="none"/>'),
  'sym-lonepairbar': svg('<text x="12" y="20" font-size="13" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial, sans-serif">O</text><path d="M8 5h8" stroke-width="2"/>'),
  'sym-radical': svg('<text x="11" y="19" font-size="13" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial, sans-serif">C</text><circle cx="18.5" cy="7" r="1.5" fill="currentColor" stroke="none"/>'),
  'sym-plus': svg('<circle cx="12" cy="12" r="6.5"/><path d="M8.5 12h7M12 8.5v7"/>'),
  'sym-minus': svg('<circle cx="12" cy="12" r="6.5"/><path d="M8.5 12h7"/>'),
  'sym-delta-plus': svg('<text x="10" y="18" font-size="13" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial, sans-serif">δ</text><path d="M15 7h5M17.5 4.5v5"/>'),
  'sym-delta-minus': svg('<text x="10" y="18" font-size="13" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial, sans-serif">δ</text><path d="M15 7h5"/>'),
  'bracket-curly': svg('<path d="M9.5 4C7.5 4 7 5 7 7v2.5c0 1.5-.8 2.5-2.5 2.5C6.2 12 7 13 7 14.5V17c0 2 .5 3 2.5 3M14.5 4c2 0 2.5 1 2.5 3v2.5c0 1.5.8 2.5 2.5 2.5-1.7 0-2.5 1-2.5 2.5V17c0 2-.5 3-2.5 3"/>'),
};
