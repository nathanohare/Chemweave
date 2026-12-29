// What clicks on things do in the slide show (the slide show and presenter view both use this):
// a link or an action button goes to its slide, to one of the show's jumps (next, previous,
// first, last, the last slide viewed, the end of the show) or opens a page or file outside the
// show; a zoom zooms into its slide, and comes back afterwards when it is set to; a click on a
// video or sound starts or pauses it.

import type { Deck } from '../deck/deck';
import type { Played, Player } from '../deck/playback';
import type { Rect } from '../geom';
import { keyOfLink, slideOfLink, SHOW_JUMPS } from '../links';

/** A zoom to come back from: the zoom's slide, its box when it was clicked and its shape (`id`), the animations the slide had played (`played`), the slides it zoomed into (`from` to `until`), and the last slide before coming back. */
interface Return { slide: number; rect: Rect; id?: number; played: Played; from: number; until: number }

export interface ShowActionHooks {
  /** Go to slide i (without its transition, as a link does). */
  go(i: number, pos?: number): void;
  /** The show's own next and back (the next animation or slide). */
  next(): void;
  prev(): void;
  /** End the show. */
  end(): void;
  /** Open something outside the show (a web page, a file, an e-mail). */
  open(link: string): void;
  /** A zoom in or out was played here (presenter view tells the audience's window); `at`: where the slide it was played from was (Player.slidePlace), which its box is on; `id`: the zoom come back to; `played`: the animations its slide had played. */
  zoomed?(i: number, rect: Rect, out: boolean, at: { x: number; y: number; k: number }, id?: number, played?: Played): void;
  /** A canvas slide's view flew to a keyframe: to look at it, or (`go`) to go on from there (presenter view tells the audience's window). */
  flew?(key: number, go: boolean): void;
  /** A video or sound was clicked (presenter view tells the audience's window), as fractions of the canvas. */
  tapped?(x: number, y: number): void;
  /** Every slide as pictures to pick (#grid). */
  grid?(): void;
  /** Look round the Canvas slide freely (#look). */
  look?(): void;
}

export class ShowActions {
  private returns: Return[] = [];
  /** A zoom is changing the slide (into one, or back out). */
  private zooming = false;
  /** Slides shown, most recent last (for "Last slide viewed"). */
  private seen: number[] = [];

  constructor(private deck: Deck, private player: Player, _canvas: HTMLCanvasElement, private hooks: ShowActionHooks) {
    player.beforeNextSlide = () => this.comeBack();
  }

  /** Note the slide showing now (after each change of slide). */
  noteSlide(i: number): void {
    // (back out of a zoom's slides with Previous, or on past them: nothing to come back from any more. Not while
    // a zoom itself changes the slide.)
    const r = this.returns[this.returns.length - 1];
    if (r && !this.zooming && (i < r.from || i > r.until)) this.unwind(i);
    if (this.seen[this.seen.length - 1] !== i) this.seen.push(i);
    if (this.seen.length > 200) this.seen.shift();
  }

  /** Whether something there takes a click (for the pointer). */
  clickable(px: number, py: number): boolean {
    return !!this.player.actionAt(px, py) || this.player.minimapKeyAt(px, py) >= 0 || (this.player.lookingRound && !!this.player.minimapPointAt(px, py)) || this.player.compoundAt(px, py) >= 0 || this.player.mediaAt(px, py) || this.player.triggerAt(px, py);
  }

  /** Tell the other window of a click that played something, as a point on the slide (its margins round the slide differ from this one's). */
  private tap(px: number, py: number): void {
    const at = this.player.slidePlace;
    if (at.k > 0) this.hooks.tapped?.((px - at.x) / at.k, (py - at.y) / at.k);
  }

  /** A click at a point on the canvas (CSS pixels): true when something there took it. */
  click(px: number, py: number): boolean {
    // a canvas slide's mini-map: while looking round, the view moves there; else the show goes on from the keyframe picked
    const mp = this.player.lookingRound ? this.player.minimapPointAt(px, py) : null;
    if (mp) { this.player.centreOn(mp); return true; }
    const mk = this.player.minimapKeyAt(px, py);
    if (mk >= 0) { this.fly(mk, true); return true; }
    const a = this.player.actionAt(px, py);
    if (a) { this.follow(a.link, a.zoom ? { back: !!a.zoom.back, to: a.zoom.to, rect: a.rect, id: a.id } : undefined); return true; }
    // a compound number on a canvas slide: a look back at where the compound was made
    const ck = this.player.compoundAt(px, py);
    if (ck >= 0) { this.fly(ck, false); return true; }
    if (this.player.clickMedia(px, py)) {
      this.tap(px, py);
      return true;
    }
    // an object with a trigger plays its animations (in the audience's window too)
    if (this.player.fireTrigger(px, py)) {
      this.tap(px, py);
      return true;
    }
    return false;
  }

  /** Fly a canvas slide's view to keyframe `key`: a look, or (`go`) on from there. */
  fly(key: number, go: boolean): void {
    this.player.flyTo(key, go);
    this.hooks.flew?.(key, go);
  }

  /** Follow a link or action; with `zoom`, as a zoom from a box on the slide. */
  follow(link: string, zoom?: { back: boolean; to?: string; rect?: Rect; id?: number }): void {
    const d = this.deck, cur = this.player.i;
    const id = slideOfLink(link);
    if (id !== null) {
      const i = d.slides.findIndex((s) => s.id === id);
      if (i < 0) return;
      if (zoom?.rect) {
        if (zoom.back) {
          const to = zoom.to ? slideOfLink(zoom.to) : null;
          const until = to !== null ? d.slides.findIndex((s) => s.id === to) : i;
          this.returns.push({ slide: cur, rect: zoom.rect, id: zoom.id, played: this.player.played, from: i, until: until >= i ? until : i });
        } else this.leaveReturns(i);
        const at = this.player.slidePlace;
        this.zoomed(() => this.player.zoom(i, zoom.rect!));
        this.hooks.zoomed?.(i, zoom.rect, false, at);
      } else this.goTo(i);
      return;
    }
    if (link === '#grid') { this.hooks.grid?.(); return; }
    if (link === '#look') { if (this.player.startLookRound()) this.hooks.look?.(); return; }
    const key = keyOfLink(link);
    if (key !== null) {
      // a look at a region of this Canvas slide (a keyframe), the show going on from where it was
      const k = this.deck.slides[cur]?.canvas?.keys.findIndex((x) => x.id === key) ?? -1;
      if (k >= 0) this.fly(k, false);
      return;
    }
    if (link in SHOW_JUMPS) {
      if (link === '#next') this.hooks.next();
      else if (link === '#prev') this.hooks.prev();
      else if (link === '#first') this.goTo(this.player.first);
      else if (link === '#last') this.goTo(this.player.last, this.player.lastPos);
      else if (link === '#end') this.hooks.end();
      else if (link === '#return') {
        // the slide before this one in the order they were shown
        const before = [...this.seen].reverse().find((i) => i !== cur);
        if (before !== undefined) this.goTo(before);
      }
      return;
    }
    if (!link.startsWith('#')) this.hooks.open(link);
  }

  /**
   * Go to slide i by a link or jump. A zoom to come back from is forgotten when this leaves the
   * slides it zoomed into: the next click then goes on from where the link led, not back out.
   */
  private goTo(i: number, pos?: number): void {
    this.leaveReturns(i);
    if (pos === undefined) this.hooks.go(i); else this.hooks.go(i, pos);
  }

  private zoomed(go: () => void): void {
    this.zooming = true;
    try { go(); } finally { this.zooming = false; }
  }

  /** Forget the zooms to come back from whose slides don't include slide i (a link or a zoom that stays there goes to it). */
  private leaveReturns(i: number): void {
    this.returns = this.returns.filter((r) => i >= r.from && i <= r.until);
  }

  /** Forget the zooms gone out of, from the last one entered to the first that has slide i: those round it stay. */
  private unwind(i: number): void {
    let n = this.returns.length;
    while (n > 0 && (i < this.returns[n - 1].from || i > this.returns[n - 1].until)) n--; // bounded: n goes down to 0
    this.returns = this.returns.slice(0, n);
  }

  /** Whether the next click comes back out of a zoom (the zoom's last slide has all played). */
  get returnDue(): boolean {
    const r = this.returns[this.returns.length - 1];
    return !!r && !this.player.busy && this.atZoomEnd(r) && this.player.done >= this.player.stepCount;
  }

  /**
   * At the last slide the zoom plays: its last slide, or one after which the show would leave the
   * zoom's slides (the slides after it to the zoom's end hidden, or not in a custom show's order).
   */
  private atZoomEnd(r: Return): boolean {
    const i = this.player.i;
    if (i >= r.until) return true;
    const next = this.player.after(i);
    return next < 0 || next > r.until || next < r.from;
  }

  /** Going on from the last slide of a zoom that comes back: back out to the zoom's slide. */
  private comeBack(): boolean {
    const r = this.returns[this.returns.length - 1];
    if (!r || !this.atZoomEnd(r)) return false;
    this.returns.pop();
    const at = this.player.slidePlace;
    this.zoomed(() => this.player.zoom(r.slide, r.rect, true, r.id, r.played));
    this.hooks.zoomed?.(r.slide, r.rect, true, at, r.id, r.played);
    return true;
  }

  /** Forget zooms to come back from (the show jumped somewhere else by number, Home or End). */
  forgetReturns(): void { this.returns = []; }
}
