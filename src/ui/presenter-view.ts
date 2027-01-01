// Presenter view (Alt+F5, as in PowerPoint): the slides go full screen on the second screen (the
// projector) in a window of their own, while this window shows the presenter the slide on show,
// the next one, the speaker notes, a timer and the clock. With one screen the audience window
// opens as an ordinary window that can be dragged to a projector later, or closed to rehearse.
// The keys are the slide show's: → ↓ Space Enter Page Down N for next, ← ↑ Backspace Page Up P
// for back, a number then Enter to jump, B and W for a black or white screen, Esc to end.

import { slideLabels } from '../deck/behind';
import { showNotesIn } from '../deck/notes-look';
import { isTauri } from '@tauri-apps/api/core';
import { firstSlideNumber, type Deck } from '../deck/deck';
import { Player } from '../deck/playback';
import { paintSlide } from '../deck/slide-view';
import { ShowLink, AUDIENCE, deckData, newLabels, newLabelsBehind, clockText, type ShowMessage } from '../deck/show-link';
import { onImageReady } from '../render/images';
import { onStereoWorkedOut } from '../chem/off-screen-stereo';
import { labelledPaint, repaintWhenLabels, type LabelledPaint } from './labelled-paint';
import { followLink } from './links-ui';
import { ShowActions } from './show-actions';
import { ShowGrid } from './show-grid';
import { ShowInk, type Stroke } from './show-ink';
import { askKeepInk, systemShortcut, type ShowOptions } from './present';
import { shownDeck, type ShownDeck } from '../deck/shown-deck';
import { modalWindowOpen } from './window-drop';
import { wheelFactor } from '../editor/input-prefs';

/** Where the audience's slides went. */
type Audience = 'other-screen' | 'window' | 'none';

/** Open the audience window: full screen on another screen when there is one. */
export async function openAudience(show = ''): Promise<{ where: Audience; win: Window | null }> {
  if (isTauri()) {
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const { availableMonitors, currentMonitor } = await import('@tauri-apps/api/window');
    (await WebviewWindow.getByLabel(AUDIENCE))?.destroy();
    const [all, here] = await Promise.all([availableMonitors(), currentMonitor()]);
    // (when this window's screen isn't known, no screen can be told to be another one: the audience gets a window)
    const other = here ? all.find((m) => m.name !== here.name || m.position.x !== here.position.x || m.position.y !== here.position.y) : undefined;
    if (other) {
      const pos = other.position.toLogical(other.scaleFactor), sz = other.size.toLogical(other.scaleFactor);
      new WebviewWindow(AUDIENCE, { url: 'audience.html', title: 'Slide show', x: pos.x, y: pos.y, width: sz.width, height: sz.height, decorations: false, fullscreen: true, focus: false });
      return { where: 'other-screen', win: null };
    }
    new WebviewWindow(AUDIENCE, { url: 'audience.html', title: 'Slide show: drag to the projector', width: 960, height: 540 });
    return { where: 'window', win: null };
  }
  const win = window.open(show ? `audience.html?show=${encodeURIComponent(show)}` : 'audience.html', 'ci-audience', 'popup,width=960,height=560');
  return { where: win ? 'window' : 'none', win };
}

export class PresenterView {
  private root: HTMLDivElement | null = null;
  private deck: Deck | null = null;
  private player: Player | null = null;
  private link: ShowLink | null = null;
  /** This show's own name on the link (two shows in two browser tabs do not hear each other). */
  private showId = '';
  private audience: Audience = 'none';
  /** Where the audience window last opened (a window that says hello again after a reload is there). */
  private audienceWhere: Exclude<Audience, 'none'> = 'window';
  private audienceWin: Window | null = null;
  private blank: 'black' | 'white' | 'end' | null = null;
  /** The show stays on its last slide (Set Up Show). */
  private noEnd = false;
  /** The show is for a kiosk: the audience's window takes no clicks or keys to go on. */
  private kiosk = false;
  private typed = '';
  private started = 0;
  private pausedAt: number | null = null;
  private tick = 0;
  private notesSize = 20;
  private els!: { cur: HTMLDivElement; canvas: HTMLCanvasElement; keys: HTMLDivElement; keysLabel: HTMLElement; next: HTMLCanvasElement; nextBox: HTMLDivElement; nextLabel: HTMLElement; notes: HTMLDivElement; count: HTMLElement; timer: HTMLElement; clock: HTMLElement; pause: HTMLButtonElement; where: HTMLElement; blank: HTMLElement };
  private keyHandler = (e: KeyboardEvent) => this.onKey(e);
  /** What the show asked as it last ended, answered. */
  private asked: Promise<void> = Promise.resolve();
  private sizer = new ResizeObserver(() => this.layout());
  private wasFullscreen = false;

  private actions: ShowActions | null = null;
  private ink: ShowInk | null = null;
  /** Every slide to pick from, over this window alone (the audience goes on seeing its slide). */
  private grid: ShowGrid | null = null;
  /** The audience's window was last told to look round a canvas slide. */
  private looked = false;
  /** A drag looking round: where the pointer was, and whether it has moved yet. */
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private dragged = false;

  /** Called when the show ends (with the slide it ended on, to edit next, and the presentation it showed). */
  onEnd: (index: number, shown: ShownDeck | null) => void = () => {};
  /** Called with the ink drawn in the show, by slide, when the presenter keeps it (on the presentation it showed, whichever is active by then). */
  onKeepInk: (ink: Map<number, Stroke[]>, shown: ShownDeck | null) => void = () => {};

  constructor() {
    onImageReady(() => { if (this.root) { this.player?.refresh(); this.paintNext(); } });
    repaintWhenLabels(() => true, () => (this.root && this.nextPicture ? [this.nextPicture] : []));
    onStereoWorkedOut(() => {
      if (!this.root) return;
      this.player?.labelsCame();
      // (they come in many answers for a large presentation: sent on together)
      this.labelsTimer ??= setTimeout(() => { this.labelsTimer = null; this.sendLabels(); }, 100);
    });
  }

  get running(): boolean {
    return this.root !== null;
  }

  /** `opts`: how the show plays (Set Up Show): its slides in order, animations, narration, timings, looping. */
  async start(deck: Deck, from = 0, opts: ShowOptions = {}): Promise<void> {
    if (this.root) return;
    this.deck = deck;
    this.sentLabels = null;
    this.showId = Math.random().toString(36).slice(2, 10);
    this.blank = null;
    this.typed = '';
    const root = (this.root = document.createElement('div'));
    root.className = 'present presenter-view';
    root.tabIndex = -1;
    root.innerHTML = `
      <div class="pv-top">
        <span class="pv-timer" title="Time since the show started">0:00</span>
        <button type="button" data-pv="pause" title="Pause or resume the timer">Pause</button>
        <button type="button" data-pv="reset" title="Start the timer again from 0:00">Reset</button>
        <span class="pv-clock" title="The time now"></span>
        <span class="pv-where"></span>
        <span class="pv-gap"></span>
        <button type="button" data-pv="audience" title="Open the audience's window again (full screen on the second screen when there is one)">Audience Window</button>
        <button type="button" data-pv="black" title="Show a black screen for the audience (B); press again to resume">Black Screen</button>
        <button type="button" data-pv="end" title="End the show (Esc)">End Show</button>
      </div>
      <div class="pv-body">
        <div class="pv-cur"><canvas></canvas><div class="pv-blank" hidden></div></div>
        <div class="pv-side">
          <div class="pv-label pv-next-label">Next</div>
          <div class="pv-next"><canvas></canvas></div>
          <div class="pv-label pv-keys-label" hidden>Keyframes</div>
          <div class="pv-keys" hidden title="Jump to a keyframe and continue from there"></div>
          <div class="pv-label">Notes
            <span class="pv-gap"></span>
            <button type="button" data-pv="smaller" title="Smaller notes" aria-label="Smaller notes">A−</button>
            <button type="button" data-pv="bigger" title="Bigger notes" aria-label="Bigger notes">A+</button>
          </div>
          <div class="pv-notes"></div>
        </div>
      </div>
      <div class="pv-bottom">
        <button type="button" data-pv="prev" title="Back (←)">◀ Back</button>
        <span class="pv-count"></span>
        <button type="button" data-pv="next" title="Next (→, Space or a click on the slide)">Next ▶</button>
      </div>`;
    const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
    this.els = {
      cur: q('.pv-cur'), canvas: q('.pv-cur canvas'), keys: q('.pv-keys'), keysLabel: q('.pv-keys-label'), next: q('.pv-next canvas'), nextBox: q('.pv-next'), nextLabel: q('.pv-next-label'),
      notes: q('.pv-notes'), count: q('.pv-count'), timer: q('.pv-timer'), clock: q('.pv-clock'), pause: q('[data-pv="pause"]'), where: q('.pv-where'), blank: q('.pv-blank'),
    };
    this.els.notes.style.fontSize = `${this.notesSize}px`;
    document.body.append(root);
    root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-pv]');
      if (b) { this.button(b.dataset.pv!); return; }
      const kb = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-pv-key]');
      if (kb) { if (!this.blank) this.actions?.fly(Number(kb.dataset.pvKey), true); return; }
      if ((e.target as HTMLElement).closest('.show-tools')) return;
      if ((e.target as HTMLElement).closest('.pv-cur')) {
        if (this.dragged) { this.dragged = false; return; }
        const r = this.els.canvas.getBoundingClientRect();
        if (!this.blank && this.actions?.click(e.clientX - r.left, e.clientY - r.top)) return;
        this.next();
      }
    });
    this.els.cur.addEventListener('pointermove', (e) => {
      const r = this.els.canvas.getBoundingClientRect();
      this.els.canvas.style.cursor = !this.blank && this.actions?.clickable(e.clientX - r.left, e.clientY - r.top) ? 'pointer' : '';
    });
    this.lookByHand();
    this.els.cur.addEventListener('contextmenu', (e) => { e.preventDefault(); this.prev(); });
    const player = (this.player = new Player(this.els.canvas, deck, '#111317'));
    player.order = opts.order ?? null;
    player.presenter = true;
    player.noAnimation = !!opts.noAnimation;
    player.noNarration = !!opts.noNarration;
    player.useTimings = !opts.manual;
    this.noEnd = !!opts.noEndScreen;
    this.kiosk = !!opts.kiosk;
    player.onAuto = (i, done) => this.link?.send({ kind: 'go', i, done, transition: true, ...(player.position >= 0 ? { pos: player.position } : {}) });
    player.onPastEnd = () => { if (opts.loop || opts.kiosk) { player.show(player.first, { transition: true }); this.link?.send({ kind: 'go', i: player.first, transition: true, ...(player.order ? { pos: 0 } : {}) }); } else if (!opts.noEndScreen) this.setBlank('end'); };
    // (a zoom's box goes to the audience in points on the slide it was played from, as taps do: its window may be another shape)
    const inSlide = (r: { x1: number; y1: number; x2: number; y2: number }, at: { x: number; y: number; k: number }) => {
      const k = at.k || 1;
      return { x1: (r.x1 - at.x) / k, y1: (r.y1 - at.y) / k, x2: (r.x2 - at.x) / k, y2: (r.y2 - at.y) / k };
    };
    const actions = (this.actions = new ShowActions(deck, player, this.els.canvas, {
      go: (i, pos) => this.go(i, false, pos), next: () => this.next(), prev: () => this.prev(), end: () => this.stop(), open: (link) => void followLink(link),
      zoomed: (i, rect, out, at, id, played) => this.link?.send({ kind: 'zoom', i, rect: inSlide(rect, at), out, ...(id !== undefined ? { id } : {}), ...(played ? { played } : {}) }),
      tapped: (x, y) => this.link?.send({ kind: 'tap', x, y }),
      flew: (key, go) => this.link?.send({ kind: 'fly', key, go }),
      grid: () => this.openGrid(),
      look: () => this.sendLook(),
    }));
    const ink = (this.ink = new ShowInk(this.els.cur, this.els.canvas, {
      slide: () => player.i, place: () => player.slidePlace,
      changed: (i, strokes) => this.link?.send({ kind: 'ink', i, strokes }),
      laser: (p) => this.link?.send({ kind: 'laser', p }),
    }));
    player.onChange = () => { actions.noteSlide(player.i); ink.paint(); this.sendLook(); this.update(); };
    window.addEventListener('keydown', this.keyHandler, true);
    this.sizer.observe(this.els.cur);
    this.sizer.observe(this.els.nextBox);
    root.focus();
    await this.fullscreen(true);
    // the show may have been ended while the window went full screen
    if (this.root !== root) { void this.fullscreen(false); return; }
    this.started = performance.now();
    this.pausedAt = null;
    this.tick = window.setInterval(() => this.clock(), 500);
    this.clock();
    this.layout();
    const first = player.order && !player.order.includes(from) ? player.first : from;
    // the sound of videos comes from the audience's window, which opens next: quiet until it says
    // whether there is one, so the first slide's media aren't heard here meanwhile
    player.quiet = true;
    player.show(Math.max(0, Math.min(deck.slides.length - 1, first)), { transition: true });
    const link = (this.link = new ShowLink('presenter', (m) => this.heard(m), this.showId));
    await link.open();
    if (this.root !== root) { link.close(); return; }
    await this.openAudience();
    if (this.root !== root) { this.closeAudience(); return; }
    void document.fonts?.ready.then(() => { if (this.player === player) { player.refresh(); this.paintNext(); } });
  }

  stop(): void {
    if (!this.root) return;
    // (what the show ends with goes to the presentation it showed, though another show may start meanwhile)
    const shown = shownDeck(this.deck);
    // (taken off first: a stroke still being drawn as the show ends is kept with the rest, as in present.ts)
    this.ink?.remove();
    const ink = this.ink?.any ? this.ink.all() : null;
    this.ink = null;
    this.actions = null;
    this.grid?.remove();
    this.grid = null;
    this.drag = null;
    this.looked = this.dragged = false;
    window.removeEventListener('keydown', this.keyHandler, true);
    this.sizer.disconnect();
    clearInterval(this.tick);
    const i = this.player?.i ?? 0;
    this.player?.stop();
    this.player = null;
    this.link?.send({ kind: 'bye' });
    this.link?.close();
    this.link = null;
    this.closeAudience();
    this.root.remove();
    this.root = null;
    void this.fullscreen(false);
    this.onEnd(i, shown);
    // (a show ended while the last one still asks: a quit waits for both)
    const before = this.asked;
    this.asked = ink ? Promise.all([before, askKeepInk().then((keep) => { if (keep) this.onKeepInk(ink, shown); })]).then(() => undefined).catch((e: unknown) => console.error('Ending the show:', e)) : before;
  }

  /** End the show and wait for what it asks as it ends (keep the ink): before quitting. */
  async finish(): Promise<void> {
    this.stop();
    await this.asked;
  }

  private closeAudience(): void {
    this.audienceWin?.close();
    this.audienceWin = null;
    if (isTauri()) void import('@tauri-apps/api/webviewWindow').then(async ({ WebviewWindow }) => (await WebviewWindow.getByLabel(AUDIENCE))?.destroy());
  }

  private async openAudience(): Promise<void> {
    try {
      const got = await openAudience(this.showId);
      this.audience = got.where;
      if (got.where !== 'none') this.audienceWhere = got.where;
      this.audienceWin = got.win;
      // the sound of videos comes from the audience's window
      if (this.player) this.player.quiet = got.where !== 'none';
    } catch {
      this.audience = 'none';
      if (this.player) this.player.quiet = false;
    }
    this.update();
  }

  /** The labels each slide was last sent to the audience's window with (its stereo.version); null: no presentation sent yet. */
  private sentLabels: Map<number, number> | null = null;
  /** The same of what is drawn behind the slides. */
  private sentBehind = new Map<string, number>();
  private labelsTimer: ReturnType<typeof setTimeout> | null = null;
  /** The labels that came after the presentation was sent, to the audience's window: it has no chemistry engine of its own. */
  private sendLabels(): void {
    if (!this.root || !this.deck || !this.sentLabels) return;
    const slides = newLabels(this.deck, this.sentLabels), behind = newLabelsBehind(this.deck, this.sentBehind);
    if (slides.length || behind.length) this.link?.send({ kind: 'labels', slides, ...(behind.length ? { behind } : {}) });
  }

  /** A message from the audience's window. */
  private heard(m: ShowMessage): void {
    if (!this.deck || !this.player) return;
    if (m.kind === 'hello') {
      // (an audience window loaded again after a reload: its sound is heard there again, and it is
      // shown as open again, where it was)
      this.player.quiet = true;
      if (this.audience === 'none') { this.audience = this.audienceWhere; this.update(); }
      // (it opens with nothing moving, so this one stops moving too: one click then does the same in both)
      this.player.settle();
      newLabels(this.deck, (this.sentLabels = new Map()));
      newLabelsBehind(this.deck, (this.sentBehind = new Map()));
      this.link?.send({ kind: 'deck', deck: deckData(this.deck, { order: this.player.order, noAnimation: this.player.noAnimation, useTimings: this.player.useTimings, noNarration: this.player.noNarration }), i: this.player.i, done: this.player.reached, ...(this.player.showPos >= 0 ? { pos: this.player.showPos } : {}) });
      if (this.blank) this.link?.send({ kind: 'blank', how: this.blank });
      if (this.player.lookingRound) this.link?.send({ kind: 'look', view: { ...this.player.freeView! } });
      for (const [i, strokes] of this.ink?.all() ?? []) this.link?.send({ kind: 'ink', i, strokes });
    } else if (m.kind === 'key') {
      // (at a kiosk only Esc does anything there, as in a show in one window)
      if (this.kiosk && m.key !== 'Escape') return;
      if (m.key === 'click') this.next();
      else this.onKey(new KeyboardEvent('keydown', { key: m.key, ctrlKey: !!m.ctrl, shiftKey: !!m.shift, altKey: !!m.alt, metaKey: !!m.meta }));
    } else if (m.kind === 'bye') {
      this.audience = 'none';
      // (a window reloading says bye too and stays: kept, so the show's end still closes it)
      if (this.audienceWin?.closed) this.audienceWin = null;
      // the audience's window is gone: the sound comes from here again
      this.player.quiet = false;
      this.update();
    }
  }

  private button(what: string): void {
    if (what === 'next') this.next();
    else if (what === 'prev') this.prev();
    else if (what === 'end') this.stop();
    else if (what === 'black') this.setBlank(this.blank === 'black' ? null : 'black');
    else if (what === 'audience') void this.openAudience();
    else if (what === 'pause') {
      if (this.pausedAt === null) this.pausedAt = performance.now();
      else { this.started += performance.now() - this.pausedAt; this.pausedAt = null; }
      this.clock();
    } else if (what === 'reset') {
      this.started = performance.now();
      if (this.pausedAt !== null) this.pausedAt = this.started;
      this.clock();
    } else if (what === 'bigger' || what === 'smaller') {
      this.notesSize = Math.max(10, Math.min(48, this.notesSize + (what === 'bigger' ? 2 : -2)));
      this.els.notes.style.fontSize = `${this.notesSize}px`;
    }
  }

  private setBlank(how: 'black' | 'white' | 'end' | null): void {
    this.blank = how;
    // under a black or white screen the show does not go on by itself
    this.player?.hold(how === 'black' || how === 'white');
    // (and the presenter's own videos hide under its black or white screen, as the audience's do)
    this.player?.hideMedia(!!how);
    // (its ink hides too, and the pen draws nothing on the screen)
    this.ink?.cover(!!how);
    this.link?.send({ kind: 'blank', how });
    this.update();
  }

  private next(): void {
    if (this.blank === 'black' || this.blank === 'white') { this.setBlank(null); return; }
    if (this.blank === 'end') { this.stop(); return; }
    // coming back out of a zoom: the audience is told of the zoom itself
    if (this.actions?.returnDue) { this.player?.next(); return; }
    this.link?.send({ kind: 'next' });
    this.player?.next();
  }

  private prev(): void {
    if (this.blank) { this.setBlank(null); return; }
    this.link?.send({ kind: 'prev' });
    this.player?.prev();
  }

  /** Go to a slide; `jump` (a number typed, Home, End) forgets zooms to come back from. */
  private go(i: number, jump = true, pos?: number): void {
    if (jump) this.actions?.forgetReturns();
    const n = this.deck!.slides.length;
    i = Math.max(0, Math.min(n - 1, i));
    if (this.blank) this.setBlank(null);
    this.link?.send({ kind: 'go', i, ...(pos !== undefined ? { pos } : {}) });
    this.player?.show(i, pos !== undefined ? { pos } : {});
  }

  /** Tell the audience's window what a canvas slide is being looked round at here, or (once) that the show is back. */
  private sendLook(): void {
    const view = this.player?.lookingRound ? this.player.freeView : null;
    if (!view && !this.looked) return;
    this.looked = !!view;
    this.link?.send({ kind: 'look', view: view ? { ...view } : null });
  }

  /** While looking round a canvas slide (a Look Around button): a drag moves the view and the wheel zooms, as in the slide show. */
  private lookByHand(): void {
    const cur = this.els.cur;
    cur.addEventListener('pointerdown', (e) => {
      this.dragged = false;
      if (e.button !== 0 || this.blank || !this.player?.lookingRound || (e.target as HTMLElement).closest('.show-tools')) return;
      if (this.ink && this.ink.tool !== 'arrow' && this.ink.tool !== 'laser') return;
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
    });
    cur.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || !(e.buttons & 1)) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 5) return;
      this.drag = { x: e.clientX, y: e.clientY, moved: true };
      this.player?.panBy(dx, dy);
    });
    const end = () => { if (this.drag?.moved) this.dragged = true; this.drag = null; };
    cur.addEventListener('pointerup', end);
    cur.addEventListener('pointercancel', end);
    cur.addEventListener('wheel', (e) => {
      if (this.blank || !this.player?.lookingRound) return;
      e.preventDefault();
      const r = this.els.canvas.getBoundingClientRect();
      this.player.zoomAt(wheelFactor(e), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
  }

  /** Every slide in the show as a picture to pick (a Slide Picker button, G), over this window: the audience sees the slide picked. */
  private openGrid(): void {
    if (!this.root || !this.deck || !this.player || this.grid) return;
    this.grid = new ShowGrid(this.root, this.deck, this.player, (i, pos) => {
      this.go(i, true, pos);
      // (a Canvas slide picked opens to look round it freely, as in the slide show)
      this.player?.startLookRound();
    }, () => { this.grid = null; this.root?.focus(); });
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.root || systemShortcut(e)) return;
    // (but a question over the show, whether to open a link's file, has the keys until it is answered;
    // a tool window left open behind the show has none of them)
    if (modalWindowOpen()) return;
    e.preventDefault();
    e.stopPropagation();
    if (this.grid) { this.grid.key(e); return; }
    if (this.ink?.key(e)) return;
    const k = e.key;
    if (/^[0-9]$/.test(k)) { this.typed += k; return; }
    if (k === 'Enter' && this.typed) { this.go(Number(this.typed) - firstSlideNumber(this.deck?.settings)); this.typed = ''; return; }
    this.typed = '';
    if (k === 'Escape') {
      // (looking round a canvas slide: back to the show first, as in the slide show; the audience's window glides back with this one)
      if (this.player?.lookBack()) this.sendLook(); else this.stop();
    }
    else if (['ArrowRight', 'ArrowDown', ' ', 'Enter', 'PageDown', 'n', 'N'].includes(k)) this.next();
    else if (['ArrowLeft', 'ArrowUp', 'Backspace', 'PageUp', 'p', 'P'].includes(k)) this.prev();
    else if (k === 'Home') this.go(this.player!.first);
    // (End: the last place of a custom show, which may play that slide earlier too; Home's first
    // place is the slide's first; a number typed is a slide's number, at its first place)
    else if (k === 'End') this.go(this.player!.last, true, this.player!.lastPos);
    else if (k === 'b' || k === 'B' || k === '.') this.setBlank(this.blank === 'black' ? null : 'black');
    else if (k === 'w' || k === 'W' || k === ',') this.setBlank(this.blank === 'white' ? null : 'white');
    else if (k === 'g' || k === 'G') this.openGrid();
    else if (this.blank) return;
    else if (k === 'l' || k === 'L') this.player?.startLookRound();
    else if (k === '+' || k === '=') this.player?.zoomAt(1.25);
    else if (k === '-' || k === '_') this.player?.zoomAt(0.8);
  }

  private clock(): void {
    if (!this.root) return;
    const now = this.pausedAt ?? performance.now();
    this.els.timer.textContent = clockText((now - this.started) / 1000);
    this.els.pause.textContent = this.pausedAt === null ? 'Pause' : 'Resume';
    this.els.timer.classList.toggle('paused', this.pausedAt !== null);
    this.els.clock.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  /** After a change of slide or step: the counter, the notes and the next slide. */
  private update(): void {
    if (!this.root || !this.deck || !this.player) return;
    const i = this.player.i, n = this.deck.slides.length;
    const steps = this.player.stepCount, done = this.player.done;
    const keys = this.deck.slides[i].canvas?.keys.length ?? 0;
    this.els.count.textContent = `Slide ${i + 1} of ${n}${keys ? ` · keyframe ${this.player.key + 1} of ${keys}` : ''}${steps ? ` · animation ${done} of ${steps}` : ''}`;
    this.keyMap();
    const s = this.deck.slides[i];
    if (s.notes) showNotesIn(this.els.notes, s.notes, s.notesLook);
    else this.els.notes.textContent = 'No notes for this slide.';
    this.els.notes.classList.toggle('muted', !this.deck.slides[i].notes);
    this.els.where.textContent = this.audience === 'other-screen' ? 'Audience: full screen on the second screen'
      : this.audience === 'window' ? 'Audience: in its own window (drag it to the projector; F fills the screen in a browser)'
        : 'Audience window closed';
    const b = this.els.blank;
    b.hidden = !this.blank;
    b.textContent = this.blank === 'end' ? 'End of slide show. Click Next to exit.' : this.blank === 'white' ? 'White screen (press W or click to resume)' : 'Black screen (press B or click to resume)';
    b.className = `pv-blank ${this.blank ?? ''}`;
    this.paintNext();
  }

  /** On a canvas slide, a button for each keyframe (the one showing lit): a click flies the show there. */
  private keyMap(): void {
    const keys = this.deck!.slides[this.player!.i].canvas?.keys ?? [];
    const box = this.els.keys;
    // (not on the end-of-show screen, where there is no keyframe to fly to)
    box.hidden = this.els.keysLabel.hidden = keys.length < 2 || this.blank === 'end';
    const id = `${this.player!.i}:${keys.map((k) => `${k.id} ${k.title ?? ''}`).join('|')}`;
    if (box.dataset.for !== id) {
      box.dataset.for = id;
      box.replaceChildren(...keys.map((k, n) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.pvKey = String(n);
        b.textContent = k.title ? `${n + 1}. ${k.title}` : String(n + 1);
        b.title = `Fly to keyframe ${n + 1}${k.title ? `: ${k.title}` : ''}${k.detour ? ' (a detour)' : ''}`;
        return b;
      }));
    }
    const on = this.player!.key;
    box.querySelectorAll<HTMLButtonElement>('button').forEach((b, n) => b.classList.toggle('on', n === on));
  }

  private layout(): void {
    if (!this.root || !this.deck) return;
    const r = this.els.cur.getBoundingClientRect();
    this.player?.resize(Math.max(1, r.width), Math.max(1, r.height), window.devicePixelRatio || 1);
    this.ink?.paint();
    this.paintNext();
  }

  /** The next slide's picture as last painted (none past the last slide). */
  private nextPicture: LabelledPaint | null = null;

  private paintNext(): void {
    this.nextPicture = null;
    if (!this.root || !this.deck || !this.player) return;
    // the next slide the show plays (hidden slides are skipped)
    const d = this.deck, now = this.player.i;
    // on a canvas slide, the keyframe the next click moves to comes first
    const after = this.player.keyAfter(this.player.done + 1);
    const nextKey = d.slides[now].canvas && this.player.done < this.player.stepCount && after !== this.player.key ? after : -1;
    const i = nextKey >= 0 ? now : this.player.after(now);
    const box = this.els.nextBox.getBoundingClientRect();
    const w = Math.max(1, box.width), h = Math.max(1, Math.min(box.height, (box.width * d.size.h) / d.size.w));
    const c = this.els.next;
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    const more = this.player.done < this.player.stepCount;
    this.els.nextLabel.textContent = nextKey >= 0 ? 'Next: on to keyframe' : more ? 'Next: more of this slide, then' : 'Next';
    if (i < 0) {
      const ctx = c.getContext('2d')!;
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#bbb';
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(this.noEnd ? 'Last slide' : 'End of slide show', 12, 24);
      return;
    }
    this.nextPicture = labelledPaint(() => slideLabels(d, i), () => paintSlide(c, w, h, window.devicePixelRatio || 1, d.page(i, Math.max(0, nextKey)), d.docOf(i), '#111317'));
    this.nextPicture();
  }

  private async fullscreen(on: boolean): Promise<void> {
    try {
      if (isTauri()) {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const w = getCurrentWindow();
        if (on) {
          this.wasFullscreen = await w.isFullscreen();
          if (!this.wasFullscreen) await w.setFullscreen(true);
        } else if (!this.wasFullscreen) await w.setFullscreen(false);
      }
      // in a browser the presenter's window stays as it is, so the audience window can be moved
    } catch {
      // carries on in the window as it is
    }
  }
}
