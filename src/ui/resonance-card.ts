// Resonance structures on a small card beside the structure (Chemistry ▸ Resonance Structures):
// one structure at a time with the curved arrows that lead to the next, the arrow keys stepping
// through them, a strip of all of them to pick from, the hybrid, and Draw. Nothing is placed on the
// canvas until Draw. Practice has a card of its own, which stays while the student draws; and the
// setting to show the structures on hover uses the plain tooltip at the end of this file.

import type { Doc } from '../model';
import type { Rect } from '../geom';
import type { Measure } from '../editor/arrange';
import { hybridsOnPage } from '../chem/hybrid';
import { unionRect } from '../objects';
import { arrowsBetween, type Contributor, type Flow, type Resonance } from '../chem/resonance';
import { checkAttempt, checkRedrawn, hintFor, matchAtoms, type AtomMap, type Verdict } from '../chem/resonance-check';
import { contributorDrawing, extent, GRADE_WORD, hybridDrawing, layOutResonance, type LayoutOptions } from '../chem/resonance-draw';
import { closeTip, infoIcon, setInfo } from './info-tip';
import { popupHost } from './popup-host';

export interface CardHost {
  measure: (doc: Doc) => Measure;
  /** Paint a drawing on a canvas that is already scaled. */
  paint: (ctx: CanvasRenderingContext2D, doc: Doc) => void;
  /** Where the structure is on screen, for the card to go beside. */
  beside: Rect;
  /** The part of the window the card stays in. */
  room: Rect;
}

const HELP = 'Resonance structures differ only in where the π electrons, lone pairs and charges are. The atoms and single bonds never move, and the real molecule is a blend of them all (the hybrid).\n\nThe curved arrows show the electrons that move to give the next structure. Press ← and → to step through.\n\nBetter structures have, in this order: full octets, less charge separation, and negative charge on the more electronegative atom.';

let open: { el: HTMLElement; close: () => void } | null = null;

/** Close the resonance card, if it is showing. */
export function closeResonanceCard(): void { open?.close(); }
export const resonanceCardOpen = (): boolean => !!open;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};
const button = (text: string, title: string, run: () => void, className = ''): HTMLButtonElement => {
  const b = el('button', className, text);
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', run);
  return b;
};

/** Paint `doc` in a canvas of w × h CSS pixels, `box` of it filling the canvas. */
function paintIn(canvas: HTMLCanvasElement, w: number, h: number, box: Rect, doc: Doc, host: Pick<CardHost, 'paint'>, most = 2.4): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const pad = 4, k = Math.min(most, (w - 2 * pad) / (box.x2 - box.x1), (h - 2 * pad) / (box.y2 - box.y1));
  ctx.setTransform(k * dpr, 0, 0, k * dpr, (w / 2 - ((box.x1 + box.x2) / 2) * k) * dpr, (h / 2 - ((box.y1 + box.y2) / 2) * k) * dpr);
  host.paint(ctx, doc);
}

/** Beside `at`: to its right, else its left, else under it, kept in the room. */
function place(card: HTMLElement, at: Rect, room: Rect): void {
  const r = card.getBoundingClientRect(), gap = 14;
  const right = at.x2 + gap, left = at.x1 - gap - r.width;
  let x = right, y = (at.y1 + at.y2) / 2 - r.height / 2;
  if (right + r.width > room.x2) {
    if (left >= room.x1) x = left;
    else { x = (at.x1 + at.x2) / 2 - r.width / 2; y = at.y2 + gap + r.height <= room.y2 ? at.y2 + gap : at.y1 - gap - r.height; }
  }
  card.style.left = `${Math.max(room.x1 + 4, Math.min(x, room.x2 - r.width - 4))}px`;
  card.style.top = `${Math.max(room.y1 + 4, Math.min(y, room.y2 - r.height - 4))}px`;
}

function shell(title: string, help: string, onClose: () => void): { card: HTMLElement; info: HTMLElement } {
  closeResonanceCard();
  const card = el('div', 'reso-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', title);
  card.tabIndex = -1;
  const head = el('div', 'reso-head has-info');
  const info = infoIcon(help);
  head.append(el('span', '', title), info, button('×', 'Close (Esc)', () => open?.close(), 'reso-x'));
  card.append(head);
  open = { el: card, close: () => { closeTip(); card.remove(); open = null; onClose(); } };
  return { card, info };
}

export interface PreviewActions {
  draw: (picks: Contributor[], o: LayoutOptions) => void;
  practice: () => void;
  /** The card has gone (the keyboard goes back to the drawing). */
  closed: () => void;
}

/** Show the card for a structure's resonance structures. */
export function showResonanceCard(r: Resonance, host: CardHost, act: PreviewActions): void {
  const { card, info } = shell('Resonance Structures', [HELP, ...r.notes].join('\n\n'), act.closed);
  void info;
  const n = r.list.length;
  const off = new Set<number>();
  // the hybrid is one more tile at the end, a picture only for now (chem/hybrid.ts, hybridsOnPage)
  let withHybrid = false, at = 0;
  const pics = r.list.map((c, k) => contributorDrawing(r, c, r.list[k + 1] ?? null, host.measure));
  const plain = r.list.map((c) => contributorDrawing(r, c, null, host.measure));
  const picked = () => r.list.filter((_c, k) => !off.has(k));
  const hybrid = () => hybridDrawing(r, picked(), host.measure);
  // (one frame for them all, so the atoms stay put from one to the next)
  const frame = [...pics, hybrid()].map((d) => extent(d, host.measure(d))).reduce((a, b) => unionRect(a, b));
  const W = 268, H = Math.round(Math.max(96, Math.min(190, (W * (frame.y2 - frame.y1)) / (frame.x2 - frame.x1) + 12)));

  const stage = el('div', 'reso-stage'), big = el('canvas');
  const prev = button('‹', 'Previous (←)', () => go(at - 1), 'reso-step'), next = button('›', 'Next (→)', () => go(at + 1), 'reso-step');
  prev.setAttribute('aria-label', 'Previous structure'); next.setAttribute('aria-label', 'Next structure');
  stage.append(prev, big, next);
  const cap = el('div', 'reso-cap'), count = el('span', 'reso-count'), grade = el('b'), why = infoIcon('');
  cap.setAttribute('aria-live', 'polite');
  cap.append(count, grade, why);
  const strip = el('div', 'reso-strip');

  const tiles: HTMLElement[] = [];
  const tile = (k: number, name: string, d: Doc, on: boolean, fixed: boolean, tick: ((on: boolean) => void) | null): void => {
    const t = el('div', 'reso-tile'), pic = el('canvas'), box = el('input');
    paintIn(pic, 58, 42, frame, d, host);
    const b = button('', name, () => go(k), 'reso-pic');
    b.setAttribute('aria-label', name);
    b.append(pic);
    strip.append(t);
    tiles.push(t);
    t.append(b);
    if (!tick) return; // (a picture only)
    box.type = 'checkbox'; box.checked = on; box.disabled = fixed;
    box.title = fixed ? 'The structure as drawn' : `Include ${name === 'Hybrid' ? 'the hybrid' : 'this structure'} in Draw`;
    box.setAttribute('aria-label', box.title);
    box.addEventListener('change', () => { tick(box.checked); refresh(); });
    t.append(box);
  };
  r.list.forEach((c, k) => tile(k, `${k + 1}: ${GRADE_WORD[c.grade]}${c.drawn ? ' (as drawn)' : ''}`, plain[k], true, !!c.drawn, (on) => { if (on) off.delete(k); else off.add(k); }));
  tile(n, 'Hybrid', hybrid(), false, false, hybridsOnPage.allowed ? (on) => { withHybrid = on; } : null);

  const labels = el('input');
  labels.type = 'checkbox';
  const lab = el('label', 'reso-check');
  lab.title = 'Write Major, Minor or Equivalent under each structure';
  lab.append(labels, 'Labels');
  const foot = el('div', 'reso-foot');
  const drawBtn = button('Draw', 'Draw the checked structures beside this one, with double-headed arrows and brackets (Enter)', () => draw(), 'primary');
  foot.append(lab, button('Practice', 'Draw the resonance structures yourself, with checks and hints', () => { open?.close(); act.practice(); }), drawBtn);
  const draw = () => { const p = picked(); if (p.length < 2) return; open?.close(); act.draw(p, { hybrid: withHybrid, labels: labels.checked }); };

  const refresh = () => {
    drawBtn.disabled = picked().length < 2;
    const pic = tiles[n].querySelector('canvas')!;
    paintIn(pic, 58, 42, frame, hybrid(), host);
    show();
  };
  const show = () => {
    const c = r.list[at] as Contributor | undefined;
    paintIn(big, W - 44, H, frame, c ? pics[at] : hybrid(), host);
    big.setAttribute('role', 'img');
    big.setAttribute('aria-label', c ? `Structure ${at + 1} of ${n}: ${GRADE_WORD[c.grade]}` : 'Resonance hybrid');
    count.textContent = c ? `${at + 1} of ${n}` : '';
    grade.textContent = c ? GRADE_WORD[c.grade] : 'Hybrid';
    grade.className = `reso-grade ${c?.grade ?? 'hybrid'}`;
    setInfo(why, c ? c.why : 'The real molecule: a blend of the checked structures. A dashed line is a partial double bond, δ• a share of an unpaired electron, and a charge outside brackets one the atoms share. Better structures count for more, which the drawing doesn’t show.');
    tiles.forEach((t, k) => t.classList.toggle('on', k === at));
    if (typeof tiles[at].scrollIntoView === 'function') tiles[at].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const go = (k: number) => { at = (k + n + 1) % (n + 1); closeTip(); show(); };

  card.append(stage, cap, strip, foot);
  card.addEventListener('keydown', (e) => {
    // (its own keys go no further: an arrow key would also move the selected structure. Commands, Ctrl+Z say, do)
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.stopPropagation();
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); go(at + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); go(at - 1); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(n); }
    else if (e.key === 'Escape') { e.preventDefault(); open?.close(); }
    else if (e.key === 'Enter' && e.target === card) { e.preventDefault(); draw(); }
  });
  popupHost().append(card);
  show();
  place(card, host.beside, host.room);
  card.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ practice

export interface PracticeHost {
  /** The drawing as it is now. */
  doc: () => Doc;
  /** Add a copy of the starting structure to change: the copy's atoms by the start's. */
  addCopy: (now: Resonance) => AtomMap;
  /** The starting structure as it is now, or null when it has been changed or deleted. */
  fresh: () => Resonance | null;
  /** Say that it has changed: the card has closed. */
  changed: () => void;
  /** Draw a hint's curved arrows on the starting structure. */
  hint: (flows: readonly Flow[]) => void;
  /** Light up these atoms (the ones a message is about). */
  point: (atoms: number[]) => void;
  /** The card with all the answers. */
  answers: (now: Resonance) => void;
  room: Rect;
  closed: () => void;
}

const PRACTICE_HELP = 'Change the copy beside your structure into another resonance structure, with the usual bond and charge tools, then choose Check.\n\nMove only π bonds, lone pairs, unpaired electrons and charges. Every atom and single bond stays where it is, and the total charge stays the same.';

/** The practice card: a copy to change on the canvas, checked when asked. */
export function showPracticeCard(start: Resonance, host: PracticeHost): void {
  let r = start;
  /** Reads the starting structure again, or ends the practice where it has changed. */
  const ready = (): boolean => { const now = host.fresh(); if (now) { r = now; return true; } open?.close(); host.changed(); return false; };
  const { card } = shell('Practice Resonance Structures', PRACTICE_HELP, host.closed);
  card.classList.add('practice');
  const want = r.list.length - 1;
  const found = new Set<number>();
  let extra = 0;
  let map: AtomMap | null = host.addCopy(r);
  let hinted = 0, done = false;
  const count = el('div', 'reso-count'), say = el('div', 'reso-say');
  say.setAttribute('role', 'status');
  const check = button('Check', 'Check the structure you drew', () => { if (ready()) { if (done) another(); else judge(); } }, 'primary');
  const hintBtn = button('Hint', 'Say which electrons to move first; choose it again to see the curved arrows', () => { if (ready()) hint(); });
  const foot = el('div', 'reso-foot');
  foot.append(button('Show Answers', 'Show all the resonance structures', () => { if (ready()) { open?.close(); host.answers(r); } }), hintBtn, check);
  card.append(count, say, foot);
  const tell = (text: string, kind: '' | 'right' | 'wrong' = '') => { say.textContent = text; say.className = `reso-say ${kind}`; };
  const tally = () => { count.textContent = `Found ${found.size} of ${want}${extra ? `, and ${extra} more` : ''}`; };

  const judge = () => {
    const doc = host.doc();
    let redrawn: Verdict | null = null;
    // (deleted, or drawn again by hand: whatever is selected or left with the same skeleton will do)
    if (!map || [...map.values()].every((id) => !doc.atoms.has(id))) {
      const start = new Set(r.base.atoms.keys());
      const other = doc.fragments().filter((x) => ![...x].some((id) => start.has(id))).reverse().find((x) => matchAtoms(r.base, only(doc, x)));
      map = null;
      redrawn = other ? checkRedrawn(r, doc, only(doc, other)) : null;
      if (!redrawn) { done = true; check.textContent = 'New Copy'; tell('The copy is gone. Choose New Copy to try again.', 'wrong'); return; }
    }
    const v = redrawn ?? checkAttempt(r, doc, map!);
    // (with nothing to point at, the selection stays on the copy)
    if (v.atoms.length) host.point(v.atoms);
    if (!v.ok) { tell(v.text, 'wrong'); return; }
    if (v.match !== undefined && found.has(v.match)) { tell('Right, but you have already found this one. Try to move the electrons further.', 'wrong'); return; }
    if (v.match !== undefined) found.add(v.match); else extra++;
    tally();
    if (found.size === want) { tell(`Right. ${v.text} You have found them all.`, 'right'); check.disabled = hintBtn.disabled = true; return; }
    tell(`Right. ${v.text}`, 'right');
    done = true;
    check.textContent = 'Next';
    check.title = 'Add another copy to change';
  };
  const another = () => {
    map = host.addCopy(r);
    done = false; hinted = 0;
    check.textContent = 'Check'; check.title = 'Check the structure you drew';
    tell('Now find another one.');
  };
  const hint = () => {
    // the missing one that is the fewest arrows from the start
    let best: { flows: Flow[]; k: number } | null = null;
    r.list.forEach((c, k) => {
      if (!k || found.has(k)) return;
      const flows = arrowsBetween(r.frame, r.list[0], c);
      if (flows && (!best || flows.length < best.flows.length)) best = { flows, k };
    });
    const b = best as { flows: Flow[]; k: number } | null;
    if (!b) { tell('Move a lone pair or π bond next to the last one you moved.'); return; }
    if (hinted) { host.hint(b.flows); tell('The curved arrows on the first structure lead to one you haven’t found.'); }
    else tell(hintFor(r, b.flows));
    hinted = (hinted + 1) % 2;
  };
  card.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); open?.close(); } });
  tally();
  tell('Change the copy into another resonance structure, then choose Check.');
  popupHost().append(card);
  const b = card.getBoundingClientRect();
  card.style.left = `${Math.max(host.room.x1 + 4, host.room.x2 - b.width - 12)}px`;
  card.style.top = `${host.room.y1 + 12}px`;
}

/** One structure of a drawing, as a drawing (its atoms keep their ids). */
function only(doc: Doc, atoms: Set<number>): Doc {
  return {
    atoms: new Map([...atoms].map((id) => [id, doc.atoms.get(id)!])), adj: doc.adj,
    bonds: new Map([...doc.bonds].filter(([, b]) => atoms.has(b.a1) && atoms.has(b.a2))),
    neighbors: (id: number) => doc.neighbors(id), bondBetween: (a: number, b: number) => doc.bondBetween(a, b),
  } as unknown as Doc;
}

// ------------------------------------------------------------------ on hover

/** The structures in a small tooltip while the pointer rests on one (a setting, off by default). */
export class ResonanceTip {
  enabled = false;
  private el: HTMLElement;
  private timer = 0;
  private key = '';

  constructor(private find: (atom: number) => Promise<Resonance | null>, private host: Pick<CardHost, 'measure' | 'paint'>) {
    this.el = el('div', 'label-tip reso-tip');
    this.el.hidden = true;
    this.el.setAttribute('role', 'tooltip');
    popupHost().append(this.el);
  }

  /** The pointer is over this atom, or over nothing. `key`: the same while the same structures would be shown. */
  over(at: { atom: number; key: string; x: number; y: number } | null): void {
    if (!this.enabled || !at || open) { this.hide(); return; }
    if (at.key === this.key) return;
    this.hide();
    this.key = at.key;
    this.timer = window.setTimeout(() => void this.show(at), 700);
  }

  hide(): void {
    window.clearTimeout(this.timer);
    this.key = '';
    this.el.hidden = true;
  }

  private async show(at: { atom: number; key: string; x: number; y: number }): Promise<void> {
    const r = await this.find(at.atom).catch(() => null);
    // (the pointer has moved on, or a card has opened, while the engine worked)
    if (this.key !== at.key || open) return;
    if (!r) { this.el.hidden = true; return; }
    const most = 8, more = r.list.length - most;
    const set = layOutResonance(r, r.list.slice(0, most), { first: true, labels: true, plain: true }, this.host.measure);
    const box = extent(set.add, this.host.measure(set.add)), pic = el('canvas');
    const k = Math.min(1.1, 380 / (box.x2 - box.x1));
    paintIn(pic, Math.round((box.x2 - box.x1) * k) + 8, Math.round((box.y2 - box.y1) * k) + 8, box, set.add, this.host, k);
    this.el.replaceChildren(pic, ...(more > 0 ? [el('div', 'reso-count', `${more} more structure${more > 1 ? 's' : ''} in Chemistry ▸ Resonance Structures`)] : []));
    this.el.hidden = false;
    const b = this.el.getBoundingClientRect();
    let x = at.x + 14, y = at.y + 18;
    if (x + b.width > window.innerWidth - 4) x = Math.max(4, at.x - b.width - 10);
    if (y + b.height > window.innerHeight - 4) y = Math.max(4, at.y - b.height - 10);
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
  }
}

