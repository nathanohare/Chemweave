// The Chairs tab of the Side Panel: both chairs of the cyclohexane ring that is selected (or in the
// structure that is), what each costs, and which there is more of. It follows the drawing. Expand
// moves it into a wide window of its own, with the Ring Flip table beside the costs.

import type { Doc } from '../model';
import { DEFAULT_CHAIR_PREFS, COLDEST, HOTTEST, MOST_COST, type ChairPrefs } from '../chem/chair-prefs';
import { chairRings, chairWork, cite, isAxial, labelPieces, percent, plusMinus, readChair, ringId, shareOf, type ChairRing, type ChairWork, type CostRow } from '../chem/chair-energy';
import { across, firstBond, pairsDown, viewOf, type RingBond, type SeenPair, type ViewSub } from '../chem/chair-view';
import { chairSvg, esc, firstChair, type ChairLook } from './chair-svg';
import { subscriptFormula } from '../chem/lab-calc';
import { conformerEnergyUnit, fromKcal } from '../energy-unit';
import { FloatBox } from './float-box';
import { closeOutside } from './popup-menu';
import { popTop, popupHost } from './popup-host';
import { showContextMenu } from './context-menu';
import { infoIcon, upgradeInfoIcons } from './info-tip';

export type ChairInsert = 'energies' | 'both' | 'stable' | 'newman';
/** What the projections beside the chairs show: a ring bond, or the whole ring down it and the one across from it. */
export type ChairSeen = RingBond & { whole: boolean };

export interface ChairPanelHooks {
  /** The drawing, or null where there is none (a sheet of cells). */
  doc(): Doc | null;
  /** Is there a drawing in view, whichever has the keys? */
  drawing: () => boolean;
  selected(): ReadonlySet<number>;
  /** With nothing selected: the structure last drawn on, if any. */
  last(): number | null;
  prefs: ChairPrefs;
  save(): void;
  /** The Analysis line may read differently now. */
  told(): void;
  /** R or S of an atom, where it is worked out. */
  rs(atom: number): string | undefined;
  insert(ring: ChairRing, what: ChairInsert, chairs: { order: [number, number]; work: ChairWork; celsius: number; seen: ChairSeen }): void;
  /** Paint a chair's projection, with an arc between two groups that are gauche. */
  paint(canvas: HTMLCanvasElement, ring: ChairRing, chair: number, seen: ChairSeen, mark?: SeenPair): void;
  /** The two atoms, front first, of a ring bond the drawing points at: the one bond selected, or the one a selected Newman projection looks down. */
  bond(): [number, number] | null;
  /** The Newman Projection window for this bond of the drawing, seen from its first atom. */
  newman(front: number, back: number): void;
  /** Bring its tab to the front of the Side Panel. */
  front(): void;
}

const LEVEL = { high: 'High', medium: 'Medium', low: 'Low' } as const;
const EXPAND = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3 5.5v7.5h7.5M7 2.5h6.5V9M13.5 2.5L7 9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const LOOKS = [['axialH', 'Axial H Atoms'], ['contacts', 'Contacts'], ['numbers', 'Atom Numbers'], ['rs', 'R/S Labels'], ['costs', 'Costs on Chairs']] as const;

const html = (label: string): string => labelPieces(label).map((p) => (p.sub ? `<sub>${esc(p.text)}</sub>` : p.sup ? `<sup>${esc(p.text)}</sup>` : p.italic ? `<i>${esc(p.text)}</i>` : esc(p.text))).join('');
const tip = (text: string): string => `<span class="info-icon" title="${esc(text)}">i</span>`;
/** A number with a true minus sign. */
const num = (v: number, places: number): string => { const t = v.toFixed(places); return Number(t) === 0 ? '0' : t.replace('-', '−'); };
/** Half the width a chair's picture came out at. */
const svgHalf = (svg: string): number => -Number(/viewBox="(-?[\d.]+)/.exec(svg)?.[1] ?? 0);
/** An energy (kcal/mol) in the unit shown, written as finely as it is known. */
const energy = (kcal: number, fine = true): string => { const u = conformerEnergyUnit(); return num(fromKcal(kcal, u), (u === 'kcal/mol' ? 1 : 0) + (fine ? 1 : 0)); };

/** What the panel shows: a ring to go by, or why there is none. */
type Reading = { chair: ChairRing; rings: number[][]; at: number } | { why: string; rings: number[][]; at: number };

export class ChairPanel {
  private body = document.createElement('div');
  private float: FloatBox | null = null;
  /** The wide window is out of sight, on a tab with no drawing. */
  private away = false;
  /** A mouse button is down in it. */
  private pressed = false;
  /** The ring chosen of several (ringId), and the relation chosen where the drawing gives none: for that drawing, ring and groups only. */
  private chosen = '';
  private relation = new WeakMap<Doc, Map<string, 'cis' | 'trans'>>();
  private practice = false;
  /** In Practice: 0 or 1, the chair chosen (as shown, A or B), 2 for equal energy; null before that. */
  private guess: number | null = null;
  /** The projections are showing, and what of; `mark`: the groups (places in `groups`) they were opened for. */
  private newman = false;
  private seen: ChairSeen | null = null;
  private mark: number[] = [];
  /** In Practice: gauche or anti, as chosen for each chair. */
  private said: (string | undefined)[] = [];
  private pointed = '';
  private ringKey = '';
  private ringAt = '';
  private now: { chair: ChairRing; work: ChairWork; order: [number, number] } | null = null;
  private drawnKey = '';
  private timer = 0;

  constructor(private section: HTMLElement, private hooks: ChairPanelHooks) {
    this.body.className = 'chairs';
    const h = document.createElement('h2');
    h.textContent = 'Chairs';
    h.append(infoIcon('Both chairs of the selected cyclohexane ring, what each one costs, and which is more stable. It updates as you draw.'));
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'an-close';
    close.textContent = '×';
    close.title = 'Close Chairs';
    close.setAttribute('aria-label', 'Close Chairs');
    close.addEventListener('click', () => this.close());
    h.append(close);
    section.replaceChildren(h, this.body);
    section.hidden = !hooks.prefs.open;
    this.body.addEventListener('change', (e) => this.changed(e.target as HTMLElement));
    this.body.addEventListener('click', (e) => this.clicked(e.target as HTMLElement));
    const light = (on: boolean) => (e: Event) => this.light((e.target as Element).closest?.<HTMLElement>('[data-hl]') ?? null, on);
    this.body.addEventListener('pointerdown', () => { this.pressed = true; window.addEventListener('pointerup', () => { this.pressed = false; }, { once: true, capture: true }); });
    this.body.addEventListener('pointerover', light(true));
    this.body.addEventListener('pointerout', light(false));
    this.body.addEventListener('focusin', light(true));
    this.body.addEventListener('focusout', light(false));
  }

  get expanded(): boolean { return !!this.float?.open; }

  open(): void {
    if (this.expanded || this.away) { this.refresh(); return; }
    this.setOpen(true);
    this.refresh();
    this.hooks.front();
  }

  close(): void {
    if (this.expanded) { this.float!.close(); return; }
    this.setOpen(false);
  }

  private setOpen(on: boolean): void {
    this.section.hidden = !on;
    if (!on && this.practice) { this.practice = false; this.hooks.told(); }
    if (this.hooks.prefs.open === on) return;
    this.hooks.prefs.open = on;
    this.hooks.save();
  }

  /** Open on the ring in these atoms (a structure's line in Analysis). */
  show(of: ReadonlySet<number>): void {
    const doc = this.hooks.doc(), got = doc && this.read(doc, chairRings(doc, of));
    if (got && got.rings.length) this.chosen = ringId(got.rings[got.at]);
    this.open();
  }

  /** Into a wide window of its own, or back to the Side Panel. */
  expand(on: boolean): void {
    if (on === this.expanded) return;
    if (on) {
      this.float ??= this.window();
      this.float.body.append(this.body);
      this.section.hidden = true;
      this.float.show();
      this.refresh(true);
    } else {
      // (moving it isn't closing it: a question in Practice stays asked)
      const practice = this.practice;
      this.float!.close();
      if (practice) { this.practice = true; this.hooks.told(); }
      this.open();
    }
  }

  private window(): FloatBox {
    const f = new FloatBox('Chair Conformations', () => this.expand(false), () => {
      this.section.append(this.body);
      this.setOpen(false);
      this.drawnKey = '';
    });
    f.el.classList.add('chair-float');
    f.el.querySelector<HTMLElement>('.fb-pin')!.title = 'Move to the Side Panel';
    f.el.setAttribute('aria-label', 'Chair Conformations');
    return f;
  }

  /** The wide window is there only with a drawing: it goes out of sight on a tab with none, and comes back. */
  private place(): void {
    if (!this.expanded && !this.away) return;
    this.away = !this.hooks.drawing();
    this.float!.el.hidden = this.away;
  }

  /** Something else the pictures are drawn with changed (the Newman settings). */
  repaint(): void { this.drawnKey = ''; this.refreshSoon(); }

  /** The settings were read (as the program starts, or from another window). */
  settingsRead(): void {
    this.drawnKey = '';
    if (this.expanded) this.refresh();
    else if (!this.away) { this.section.hidden = !this.hooks.prefs.open; this.refreshSoon(); }
  }

  /** The drawing or the selection changed: draw again shortly, once however many changes come. */
  refreshSoon(): void {
    if (this.section.hidden && !this.expanded && !this.away) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.refresh(), 60);
  }

  /** The rings to choose from: the selection's; with nothing selected, those last drawn on, else any in the drawing. */
  private rings(doc: Doc): number[][] {
    const on = this.hooks.selected();
    if (on.size) return chairRings(doc, on);
    const last = this.hooks.last(), near = last === null ? [] : chairRings(doc, new Set([last]));
    return near.length ? near : chairRings(doc, new Set(doc.atoms.keys()));
  }

  /** What a cis or trans answer is kept for: these atoms with these groups. */
  private question(r: ChairRing): string { return JSON.stringify([ringId(r.atoms), r.groups.map((g) => [g.at, g.id, g.key]).sort((p, q) => Number(p[0]) - Number(q[0]))]); }

  private read(doc: Doc | null, rings = doc ? this.rings(doc) : []): Reading {
    if (!doc || !rings.length) return { why: 'Select a cyclohexane ring, or a structure that has one.', rings: [], at: 0 };
    let at = rings.findIndex((r) => ringId(r) === this.chosen), got = at < 0 ? null : readChair(doc, rings[at]);
    // (the first one there are chairs for: a piperidine beside it says nothing of the cyclohexane)
    for (let i = 0; at < 0 && i < rings.length; i++) { const x = readChair(doc, rings[i]); if ('chair' in x) { at = i; got = x; } else got ??= x; }
    at = Math.max(0, at);
    if (got && 'chair' in got && got.chair.unknown?.pair) {
      const said = this.relation.get(doc)?.get(this.question(got.chair));
      if (said) got = readChair(doc, rings[at], said);
    }
    return { ...got!, rings, at };
  }

  private workOf(chair: ChairRing): ChairWork {
    const { solvent, own } = this.hooks.prefs;
    return chairWork(chair, { solvent, own });
  }

  /** The line in Analysis: how the more stable chair of the ring in these atoms stands, as HTML; null when there is no ring it can say this of. */
  summary(of: ReadonlySet<number>): string | null {
    const doc = this.hooks.doc(), got = this.read(doc, doc ? chairRings(doc, of) : []);
    if (!('chair' in got) || !got.chair.groups.length || got.chair.unknown) return null;
    const r = got.chair, w = this.workOf(r);
    if (this.practice && this.guess === null) return 'Practice';
    if (w.diff === null) return `no value for ${w.missing.map(html).join(', ')}`;
    if (w.twist) return 'may be a twist-boat';
    if (Math.abs(w.diff) < 0.005) return 'equal energy';
    const win = w.diff > 0 ? 1 : 0;
    const side = (ax: boolean) => { const g = r.groups.filter((x) => isAxial(win, x.pos, x.up) === ax); return g.length ? `${g.length > 2 ? g.length : g.map((x) => html(x.label)).join(', ')} ${ax ? 'axial' : 'equatorial'}` : ''; };
    return `${[side(true), side(false)].filter(Boolean).join('; ')}, ${esc(percent(shareOf(Math.abs(w.diff), this.hooks.prefs.celsius)))}${w.measured || w.confidence !== 'low' ? '' : ' (low confidence)'}`;
  }

  refresh(again = false): void {
    clearTimeout(this.timer);
    this.place();
    if (this.section.hidden && !this.expanded) return;
    const got = this.read(this.hooks.doc()), wide = this.expanded, p = this.hooks.prefs;
    const rs = new Map<number, string>();
    if ('chair' in got) for (const g of got.chair.groups) { const s = this.hooks.rs(g.at); if (s) rs.set(g.pos, s); }
    // (a new structure is a new question)
    const ring = 'chair' in got ? JSON.stringify([got.chair.atoms, got.chair.groups.map((g) => [g.id, g.pos, g.like, g.label, g.up]), got.chair.relation]) : got.why;
    const where = 'chair' in got ? got.chair.atoms.join() : '';
    if (where && where !== this.ringAt) { this.ringAt = where; this.seen = null; }
    if (ring !== this.ringKey) { this.ringKey = ring; this.guess = null; this.said = []; this.mark = []; }
    if ('chair' in got) this.follow(got.chair); else this.pointed = '';
    const key = JSON.stringify([ring, 'chair' in got && [got.chair.drawn, got.chair.loc, got.chair.unknown], [...rs], got.rings, got.at, wide, p, conformerEnergyUnit(), this.practice, this.guess, this.newman && [this.seen, this.mark, this.said]]);
    if (key === this.drawnKey && !again) return;
    this.drawnKey = key;
    const held = this.body.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.at : undefined;
    this.now = null;
    this.body.innerHTML = this.pickers(got) + ('chair' in got ? got.chair.unknown ? this.askFaces(got.chair) : this.shown(got.chair, rs, wide) : `<p class="muted small">${esc(got.why)}</p>`);
    upgradeInfoIcons(this.body);
    this.paint();
    if (held) this.body.querySelector<HTMLElement>(`[data-at="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
  }

  /** Look down the bond the drawing points at, once each time it points at another. */
  private follow(r: ChairRing): void {
    const on = this.hooks.bond(), f = on ? r.atoms.indexOf(on[0]) : -1, b = on ? r.atoms.indexOf(on[1]) : -1, ok = f >= 0 && b >= 0 && ((f - b + 6) % 6 === 1 || (b - f + 6) % 6 === 1);
    const key = ok ? `${f},${b}` : '';
    if (key && key !== this.pointed) this.look({ f, b, whole: false });
    this.pointed = key;
  }

  private look(seen: ChairSeen, mark: number[] = []): void {
    this.newman = true;
    this.seen = seen;
    this.mark = mark;
    this.said = [];
  }

  /** The pair the projection of a chair is about: the two groups asked for, or the one asked for and the ring; else the first. */
  private pairOf(r: ChairRing, chair: number): SeenPair | undefined {
    if (!this.seen || this.seen.whole) return undefined;
    const pairs = pairsDown(r, chair, this.seen), has = (p: SeenPair) => this.mark.every((g) => p.front.group === g || p.back.group === g) && (this.mark.length !== 1 || p.front.kind === 'ring' || p.back.kind === 'ring');
    return pairs.find(has) ?? pairs[0];
  }

  /** With Whole Ring: the axial groups (none for a hydrogen) on the two front carbons or the two back ones: the end that has the groups asked for, else the one with more axial groups, else the front. */
  private axialPair(r: ChairRing, chair: number, v: RingBond): { on: (ChairRing['groups'][number] | undefined)[]; back: boolean } {
    const w = across(v), ends = [[v.f, w.f], [v.b, w.b]];
    const on = ends.map((end) => end.map((pos) => r.groups.find((g) => g.pos === pos && isAxial(chair, pos, g.up))));
    const asked = this.mark.length ? ends.findIndex((end) => this.mark.every((g) => end.includes(r.groups[g].pos))) : -1;
    const at = asked >= 0 ? asked : on[1].filter(Boolean).length > on[0].filter(Boolean).length ? 1 : 0;
    return { on: on[at], back: at === 1 };
  }

  private paint(): void {
    if (!this.now || !this.newman || !this.seen) return;
    const { chair, order } = this.now;
    for (const c of this.body.querySelectorAll<HTMLCanvasElement>('canvas[data-k]')) {
      const k = Number(c.dataset.k), pair = this.pairOf(chair, order[k]);
      this.hooks.paint(c, chair, order[k], this.seen, this.practice && !this.said[k] ? undefined : pair);
    }
  }

  /** The projections of the two chairs, down the same bond. */
  private projections(r: ChairRing, order: readonly [number, number]): string {
    const v = this.seen!, name = (s: ViewSub) => (s.group === undefined ? s.kind === 'ring' ? `C${r.loc[s.to!]}` : 'H' : html(r.groups[s.group].label));
    const ways = [1, 2, 3, 4, 5, 6].flatMap((n) => { const f = r.loc.indexOf(n); return [(f + 1) % 6, (f + 5) % 6].sort((p, q) => r.loc[p] - r.loc[q]).map((b) => ({ f, b })); });
    const says = (k: number): string => {
      if (v.whole) {
        if (this.practice && this.guess === null) return 'What is 1,3-diaxial here?';
        const { on, back } = this.axialPair(r, order[k], v), two = on.map((g) => (g ? html(g.label) : 'H')).join('/');
        return on.some(Boolean) ? `${two} 1,3-diaxial` : `H/H axial in ${back ? 'back' : 'front'}`;
      }
      const pair = this.pairOf(r, order[k]);
      if (!pair) return 'No groups here';
      const text = `${name(pair.front)}/${name(pair.back)}`, said = this.said[k];
      if (this.practice && !said) return `${text}<br>${['gauche', 'anti'].map((x) => `<button type="button" data-at="say${k}${x}">${x === 'gauche' ? 'Gauche' : 'Anti'}</button>`).join(' ')}`;
      return `${text} ${pair.name}${this.practice ? `<br><b>${said === pair.name ? 'Correct' : 'Not quite'}</b>` : ''}`;
    };
    return `<div class="chairs-newman"><div class="chairs-bar"><select data-at="bond" aria-label="Look down">${ways.map((w) => `<option value="${w.f},${w.b}"${w.f === v.f && w.b === v.b ? ' selected' : ''}>C${r.loc[w.f]} → C${r.loc[w.b]}</option>`).join('')}</select>`
      + `<button type="button" data-at="swap" title="Reverse Direction: looks down the bond from its other end" aria-label="Reverse Direction">⇄</button>`
      + `<label title="Shows this bond and the one across the ring side by side"><input type="checkbox" data-at="whole"${v.whole ? ' checked' : ''}> Whole Ring</label>`
      + tip('Newman projections of the two chairs down the same bond, from where the eye stands on each chair. Axial groups are red and equatorial ones blue. Click a bond of a chair, nearer the end to look from, or a cost in the table. Angles are drawn at exactly 60°; in a real ring they are a few degrees less.')
      + `<button type="button" class="chairs-out" data-at="newman-window" title="Opens the Newman Projection window for this bond of the drawing">Edit…</button></div>`
      + `<div class="chairs-pics">${order.map((_, k) => `<figure><canvas data-k="${k}" role="img" aria-label="Newman projection of chair ${'AB'[k]} down C${r.loc[v.f]} to C${r.loc[v.b]}"></canvas><figcaption>${'AB'[k]}: ${says(k)}</figcaption></figure>`).join('')}</div></div>`;
  }

  private pickers(got: Reading): string {
    if (got.rings.length < 2) return '';
    return `<div class="chairs-bar"><select data-at="ring" aria-label="Ring">${got.rings.map((_, i) => `<option value="${i}"${i === got.at ? ' selected' : ''}>Ring ${i + 1} of ${got.rings.length}</option>`).join('')}</select></div>`;
  }

  private askFaces(r: ChairRing): string {
    return r.unknown!.pair
      ? `<p class="small">The drawing doesn’t show cis or trans.</p><div class="chairs-bar"><button type="button" data-at="cis">Cis</button><button type="button" data-at="trans">Trans</button>${tip('Shows the chairs of the one you choose. The drawing stays as it is: add wedges to it to say which it is.')}</div>`
      : '<p class="muted small">The drawing doesn’t show which groups are up and which are down. Add a wedged or hashed bond to each one.</p>';
  }

  private shown(r: ChairRing, rs: ReadonlyMap<number, string>, wide: boolean): string {
    const p = this.hooks.prefs, w = this.workOf(r), a = firstChair(r), order: [number, number] = [a, 1 - a];
    this.now = { chair: r, work: w, order };
    const hide = this.practice && this.guess === null;
    const even = w.diff !== null && Math.abs(w.diff) < 0.005, win = w.diff === null || even ? -1 : order.indexOf(w.diff > 0 ? 1 : 0);
    const share = w.diff === null ? null : shareOf(w.diff, p.celsius);
    const cost = (i: number, c: number): string => { const v = w.rows.find((x) => x.kind === 'axial' && x.of[0] === i)?.cost[c]; return v === null || v === undefined ? '?' : energy(v); };
    if (this.newman && !this.seen) this.seen = { ...firstBond(r), whole: false };
    const base = { axialH: p.axialH, contacts: p.contacts && !hide, numbers: p.numbers, ...(p.rs ? { rs } : {}), ...(this.newman ? { seen: this.seen! } : {}), pick: !hide };
    const lookOf = (c: number): ChairLook => ({ ...base, ...(p.costs && !hide ? { cost: (i: number) => cost(i, c) } : {}) });
    // (both drawn at one size)
    const width = Math.max(...order.map((c) => svgHalf(chairSvg(r, c, lookOf(c), ''))));
    const card = (k: 0 | 1): string => {
      const c = order[k], ax = r.groups.filter((g) => isAxial(c, g.pos, g.up)), eq = r.groups.length - ax.length;
      const pic = chairSvg(r, c, lookOf(c),
        `Chair ${'AB'[k]}: ${ax.length ? `${ax.map((g) => g.label).join(', ')} axial` : 'nothing axial'}, ${eq} equatorial`, width);
      const pct = share === null || w.twist || hide ? '' : `<span class="chairs-pct${win === k ? ' on' : ''}">${esc(percent(c === 1 ? share : 1 - share))}</span>`;
      const inner = `<span class="chairs-cap">Chair ${'AB'[k]}</span>${pct}${pic}`;
      return hide ? `<button type="button" class="chairs-card" data-at="guess${k}">${inner}</button>` : `<div class="chairs-card${win === k ? ' on' : ''}">${inner}</div>`;
    };
    const bar = `<div class="chairs-bar"><button type="button" data-at="options" aria-haspopup="dialog">Options ▾</button><button type="button" data-at="insert" aria-haspopup="menu">Insert ▾</button>`
      + `<button type="button" data-at="newman" aria-pressed="${this.newman}" title="Shows each chair’s Newman projection down one of its bonds">Newman</button>`
      + `<label title="Hides the energies until you choose the more stable chair"><input type="checkbox" data-at="practice"${this.practice ? ' checked' : ''}> Practice</label>`
      + (r.relation ? `<select data-at="relation" aria-label="Cis or trans" title="The drawing doesn’t show which it is. Add wedges to it to say so."><option value="cis"${r.relation === 'cis' ? ' selected' : ''}>Cis</option><option value="trans"${r.relation === 'trans' ? ' selected' : ''}>Trans</option></select>` : '')
      + (w.solvents.length ? `<select data-at="solvent" aria-label="Solvent" title="Solvent">${w.solvents.map((s) => `<option${s === w.solvent ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>` : '')
      + (wide ? '' : `<button type="button" class="chairs-out" data-at="expand" title="Expand into a wide window" aria-label="Expand">${EXPAND}</button>`) + '</div>';
    return bar + `<div class="chairs-cards">${card(0)}${wide ? '<span class="chairs-flip" aria-hidden="true">⇌</span>' : ''}${card(1)}</div>${this.newman ? this.projections(r, order) : ''}${this.verdict(w, win, even, hide)}`
      + (hide ? '' : wide ? `<div class="chairs-tables">${this.costs(r, w, order)}${this.ringFlip(r, rs, order)}</div>` : this.costs(r, w, order));
  }

  private verdict(w: ChairWork, win: number, even: boolean, hide: boolean): string {
    if (hide) return '<div class="chairs-says"><b>Click the more stable chair, or</b><button type="button" data-at="guess2">Equal Energy</button></div>';
    const c = this.hooks.prefs.celsius, right = this.guess === (even ? 2 : win);
    const says = w.diff === null ? `No published A-value for ${w.missing.map(html).join(', ')}` : even ? w.equal ? 'The two chairs have equal energy' : 'The two chairs come out equal'
      : `Chair ${'AB'[win]} is more stable by ${energy(Math.abs(w.diff), !!w.measured || w.confidence === 'high')} ${conformerEnergyUnit()}`;
    const mark = this.practice && this.guess !== null && w.diff !== null ? `${right ? 'Correct.' : 'Not quite.'} ` : '';
    const chip = w.diff === null ? tip('Type a value for it in the table below to compare the chairs.') : w.measured ? '<span class="chairs-chip m">Measured</span>' : this.chip(w);
    const flag = w.twist ? `A twist-boat may be more stable than either chair ${tip(`${w.why[w.why.length - 1]} ${cite('pihlaja74')}${w.twistSeen ? ` For this compound, low-temperature NMR found more twist-boat than chair. ${cite('gill05')}` : ''}`)}`
      : w.disagrees ? `Adding A-values favors the other chair ${tip(w.why.join(' '))}` : '';
    return `<div class="chairs-says" role="status"><b>${mark}${says}</b>${w.diff === null || w.twist ? '' : `<span class="muted">${num(c, Number.isInteger(c) ? 0 : 1)} °C</span>`}${chip}</div>${flag ? `<div class="chairs-flag">${flag}</div>` : ''}`;
  }

  private chip(w: ChairWork): string {
    const pm = plusMinus(w.confidence);
    return `<span class="chairs-chip ${w.confidence}">${LEVEL[w.confidence]}${pm === null || w.equal ? '' : ` ±${energy(pm, false)}`}</span>${tip(`${LEVEL[w.confidence]} confidence in the sum. ${w.why.join(' ')}`)}`;
  }

  private rowTip(r: ChairRing, row: CostRow): string {
    const [i, j] = row.of, a = subscriptFormula(r.groups[i].label), b = j === undefined ? '' : subscriptFormula(r.groups[j].label), from = row.src ? ` ${cite(row.src)}` : '', typed = Object.prototype.hasOwnProperty.call(this.hooks.prefs.own, row.key) ? ' This is a custom value.' : '';
    const what = row.kind === 'axial' ? `The A-value of ${a}: what it costs axial, against the hydrogens on its side of the ring. Down either bond beside it, it is gauche to the ring; equatorial, it is anti.${a === 'CH₃' ? ' Each of the two is a gauche butane, worth half of the A-value.' : ''}${row.src ? '' : ' There is no published value here for it.'}`
      : row.kind === 'gauche' ? `${a} and ${b} are 60° apart and touch.${row.src ? '' : ' Nobody has measured what that costs, so nothing is added.'}`
      : `${a} and ${b} are both axial on the same side, which costs more than their two A-values.${row.src ? '' : ' There is no measured value for these two, so nothing is added.'}`;
    return what + typed + from;
  }

  private costs(r: ChairRing, w: ChairWork, order: readonly [number, number]): string {
    const unit = conformerEnergyUnit(), own = this.hooks.prefs.own;
    const name = (x: CostRow) => { const g = x.of.map((i) => `${this.carbon(r, i)} ${html(r.groups[i].label)}`); return x.kind === 'axial' ? `${g[0]} axial` : `${g[0]}/${g[1]} ${x.kind === 'gauche' ? 'gauche' : '1,3-diaxial'}`; };
    const cell = (x: CostRow, n: number, k: number) => {
      const v = x.cost[order[k]];
      // (a value typed as 0 is still typed in the chair it is for)
      const here = x.of.map((i) => isAxial(order[k], r.groups[i].pos, r.groups[i].up)), costs = x.kind === 'gauche' ? !here.every(Boolean) : here.every(Boolean);
      if (!costs) return '<td class="num muted">0</td>';
      const label = esc(`${x.of.map((i) => r.groups[i].label).join(' and ')}, ${x.kind}, chair ${'AB'[k]}, ${unit}`);
      return `<td class="num"><input data-at="v${n}${k}" data-key="${esc(x.key)}" inputmode="decimal" autocomplete="off" class="${v === null ? 'none' : Object.prototype.hasOwnProperty.call(own, x.key) ? 'own' : ''}" value="${v === null ? '' : energy(v)}" placeholder="?" aria-label="${label}"></td>`;
    };
    const m = w.measured, md = m ? (order[1] === 1 ? m.diff : -m.diff) : 0;
    return `<table class="chairs-t"><thead><tr><th>Cost, ${unit} ${tip('What each chair costs compared with every group equatorial and apart. Point at a row, or at one carbon’s number, to see it on the chairs. Type over a value to change it, for every structure; empty it to go back to the published one.')}</th><th class="num">A</th><th class="num">B</th></tr></thead><tbody>`
      + w.rows.map((x, n) => `<tr data-hl="${x.of.join(' ')}"><td><button type="button" class="chairs-see" data-at="see${n}" title="Show this in a Newman projection">${name(x)}</button> ${tip(this.rowTip(r, x))}</td>${cell(x, n, 0)}${cell(x, n, 1)}</tr>`).join('')
      + `<tr class="chairs-sum"><td>Sum ${m ? this.chip(w) : ''}</td>${order.map((c) => `<td class="num">${w.missing.length && w.rows.some((x) => x.kind === 'axial' && x.cost[c] === null) ? '?' : energy(w.total[c])}</td>`).join('')}</tr>`
      + (m ? `<tr class="chairs-m"><td>Measured${m.in ? ` in ${esc(m.in)}` : ''} ${tip(`${m.note} ${cite(m.src)}${` The percentages take it to be the same at ${this.hooks.prefs.celsius} °C.`}${m.pm ? ` The paper gives ±${m.pm} kcal/mol.` : ''}${w.disagrees ? ' The sum favors the other chair here, so the measured value is used.' : ''}`)}</td><td class="num">${energy(Math.max(0, md))}</td><td class="num">${energy(Math.max(0, -md))}</td></tr>` : '')
      + '</tbody></table>';
  }

  private ringFlip(r: ChairRing, rs: ReadonlyMap<number, string>, order: readonly [number, number]): string {
    return `<table class="chairs-t"><thead><tr><th>Ring Flip ${tip('A ring flip swaps axial and equatorial. A group that points up still points up, so cis stays cis, trans stays trans, and R and S do not change.')}</th><th>A</th><th>B</th><th>Both</th></tr></thead><tbody>`
      + r.groups.map((g, i) => `<tr data-hl="${i}"><td>${this.carbon(r, i)} ${html(g.label)}</td>${order.map((c) => (isAxial(c, g.pos, g.up) ? '<td class="ax">Axial</td>' : '<td class="eq">Equatorial</td>')).join('')}<td>${g.up ? 'Up' : 'Down'}${rs.get(g.pos) ? ` (<i>${esc(rs.get(g.pos)!)}</i>)` : ''}</td></tr>`).join('')
      + '</tbody></table>';
  }

  /** The number of a group's carbon in a table, which looks the same as on the chairs while it is pointed at. */
  private carbon(r: ChairRing, i: number): string { return `<span class="chairs-c" data-hl="${i}">C${r.groups[i].loc}</span>`; }

  /** Point at a cost, or at one carbon in it: its groups, their carbons' numbers and, for two that touch, the contact stand out on both chairs. */
  private light(row: HTMLElement | null, on: boolean): void {
    if (!row) return;
    const want = row.dataset.hl!.split(' ');
    for (const el of this.body.querySelectorAll<HTMLElement | SVGElement>('.cc-hit, .cc-lab, .cc-n, .chairs-c')) {
      const has = (el.dataset.g ?? el.dataset.hl!).split(' ');
      const hit = !el.classList.contains('cc-hit') ? has.some((x) => want.includes(x)) : want.every((x) => has.includes(x));
      el.classList.toggle('lit', on && hit);
    }
  }

  private changed(t: HTMLElement): void {
    const p = this.hooks.prefs;
    if (t instanceof HTMLSelectElement) {
      if (t.dataset.at === 'bond') { const [f, b] = t.value.split(',').map(Number); this.look({ f, b, whole: !!this.seen?.whole }); }
      else if (t.dataset.at === 'solvent') { p.solvent = t.value; this.hooks.save(); }
      else if (t.dataset.at === 'relation') this.say(t.value === 'cis' ? 'cis' : 'trans');
      else {
        const doc = this.hooks.doc(), ring = doc ? this.rings(doc)[Number(t.value)] : undefined;
        this.chosen = ring ? ringId(ring) : '';
        this.guess = null;
        this.hooks.told();
      }
    } else if (t instanceof HTMLInputElement && t.dataset.at === 'practice') { this.practice = t.checked; this.guess = null; this.said = []; this.hooks.told(); }
    else if (t instanceof HTMLInputElement && t.dataset.at === 'whole' && this.seen) this.look({ ...this.seen, whole: t.checked });
    else if (t instanceof HTMLInputElement && t.dataset.key) {
      this.type(t, t.dataset.key);
      // (typed, then a button pressed: drawn again once the press is over, or its click would find the button gone)
      if (this.pressed) { window.addEventListener('pointerup', () => window.setTimeout(() => this.refresh(true)), { once: true, capture: true }); return; }
    }
    this.refresh(true);
  }

  /** The ring shown is cis or trans, as the reader says. */
  private say(is: 'cis' | 'trans'): void {
    const doc = this.hooks.doc(), got = this.read(doc);
    if (!doc || !('chair' in got)) return;
    const said = this.relation.get(doc) ?? new Map<string, 'cis' | 'trans'>();
    this.relation.set(doc, said.set(this.question(got.chair), is));
    this.guess = null;
    this.hooks.told();
  }

  /** A value typed over a published one; emptied, the published one comes back. */
  private type(t: HTMLInputElement, key: string): void {
    const own = this.hooks.prefs.own, text = t.value.trim().replace(/−/g, '-').replace(',', '.'), v = Number(text) / fromKcal(1, conformerEnergyUnit());
    if (!text) delete own[key];
    else if (/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) && Math.abs(v) <= MOST_COST) own[key] = v;
    else return;
    this.hooks.save();
  }

  private clicked(t: HTMLElement): void {
    const half = t.closest<SVGElement>('.cc-pick');
    if (half) { this.look({ f: Number(half.dataset.f), b: Number(half.dataset.b), whole: !!this.seen?.whole }); this.refresh(true); return; }
    const b = t.closest<HTMLElement>('button[data-at]'), at = b?.dataset.at;
    if (!b || !at) return;
    if (at === 'expand') this.expand(true);
    else if (at === 'options') this.options(b);
    else if (at === 'insert') this.insertMenu(b);
    else if (at === 'newman') { this.newman = !this.newman; this.refresh(true); }
    else if (at === 'swap' && this.seen) { this.seen = { f: this.seen.b, b: this.seen.f, whole: this.seen.whole }; this.refresh(true); }
    else if (at === 'newman-window' && this.now && this.seen) this.hooks.newman(this.now.chair.atoms[this.seen.f], this.now.chair.atoms[this.seen.b]);
    else if (at.startsWith('say')) { this.said[Number(at[3])] = at.slice(4); this.refresh(true); }
    else if (at.startsWith('see') && this.now) {
      const r = this.now.chair, row = this.now.work.rows[Number(at.slice(3))], s = this.seen, same = (v: ChairSeen) => this.newman && !!s && this.mark.join() === row.of.join() && s.whole === v.whole && ((s.f === v.f && s.b === v.b) || (s.f === v.b && s.b === v.f));
      // (clicked again, an axial group is shown down the bond on its other side)
      const next = viewOf(r, row, same(viewOf(r, row)));
      if (!same(next)) this.look(next, row.of);
      this.refresh(true);
    }
    else if (at === 'cis' || at === 'trans') {
      this.say(at);
      this.refresh(true);
    } else if (at.startsWith('guess')) { this.guess = Number(at.slice(5)); this.hooks.told(); this.refresh(true); }
  }

  private insertMenu(b: HTMLElement): void {
    const now = this.now, r = b.getBoundingClientRect();
    if (!now) return;
    const put = (what: ChairInsert) => () => this.hooks.insert(now.chair, what, { order: now.order, work: now.work, celsius: this.hooks.prefs.celsius, seen: this.seen ?? { ...firstBond(now.chair), whole: false } });
    const none = this.practice && this.guess === null ? 'Choose the more stable chair first' : now.work.diff === null ? 'One of the groups has no A-value' : '', even = none || (Math.abs(now.work.diff!) < 0.005 ? 'The two chairs have equal energy' : '');
    showContextMenu(r.left, r.bottom + 2, [
      { label: 'Both Chairs with Energies', run: put('energies'), disabled: !!none, title: none || 'Adds both chairs with an equilibrium arrow, and the share of each' },
      { label: 'Both Chairs', run: put('both'), title: 'Adds both chairs with an equilibrium arrow' },
      { label: 'Both Chairs with Newman Projections', run: put('newman'), title: 'Adds both chairs, an eye on each, and what it sees down the bond' },
      { label: 'More Stable Chair', run: put('stable'), disabled: !!even, title: even || 'Adds the one chair there is more of' },
    ], { run: () => undefined });
  }

  private options(b: HTMLElement): void {
    const was = document.querySelector('.chairs-options');
    if (was) { was.remove(); return; }
    const p = this.hooks.prefs, m = document.createElement('div');
    m.className = 'popup-menu chairs-options';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-label', 'Options');
    const keep = () => { this.hooks.save(); this.refresh(true); };
    for (const [key, name] of LOOKS) {
      const l = document.createElement('label'), c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = p[key];
      c.addEventListener('change', () => { p[key] = c.checked; keep(); });
      l.append(c, ` ${name}`);
      m.append(l);
    }
    const t = document.createElement('label'), n = document.createElement('input');
    n.type = 'number';
    n.min = String(COLDEST);
    n.max = String(HOTTEST);
    n.value = String(p.celsius);
    n.addEventListener('change', () => { const v = n.valueAsNumber; if (v >= COLDEST && v <= HOTTEST) { p.celsius = v; keep(); } else n.value = String(p.celsius); });
    t.append('Temperature (°C) ', n, infoIcon('For the percentages. The costs themselves are kept as they are, though they change a little with temperature.'));
    m.append(t);
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = 'Reset Values';
    reset.disabled = !Object.keys(p.own).length && p.celsius === DEFAULT_CHAIR_PREFS.celsius;
    reset.title = reset.disabled ? 'No value has been changed' : 'Go back to the published values and 25 °C';
    reset.addEventListener('click', () => { p.own = {}; p.celsius = DEFAULT_CHAIR_PREFS.celsius; m.remove(); keep(); });
    m.append(reset);
    const r = b.getBoundingClientRect();
    popupHost(b).append(m);
    closeOutside(m);
    m.style.left = `${Math.max(4, Math.min(r.left, innerWidth - m.offsetWidth - 4))}px`;
    m.style.top = `${popTop(r, m.offsetHeight, 2)}px`;
    m.querySelector('input')?.focus();
  }
}
