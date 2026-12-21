// Presenter view: the slides go to a second window (the audience's, on the projector) while the
// presenter's screen shows notes, the next slide and a timer. The two windows talk through this
// link: the presenter sends the deck once, then every click, so both play the same animations.
// In the desktop app the link is Tauri's events between windows; in a browser, a BroadcastChannel.

import { isTauri } from '@tauri-apps/api/core';
import { Doc, type Contents, type StereoInfo } from '../model';
import { Deck, type LayoutId, type Master, type SlideSize, type SlideHF } from './deck';
import type { Anim, Transition } from './animation';
import type { Background } from './background';
import type { CanvasData } from './canvas';
import type { DeckRefs, RefListSpec, RefLook } from './slide-refs';

/** The R/S and E/Z labels a slide shows, by atom and bond: the audience's window has no chemistry engine to work them out. */
interface SentLabels { atoms: [number, string][]; bonds: [number, string][] }

function labelsOf(doc: Doc): { labels?: SentLabels } {
  const info = doc.stereo;
  if (!info) return {};
  const known = <T extends { id: number; showStereo?: boolean; stereoLabel?: unknown }>(all: Iterable<T>, of: (id: number) => string | null | undefined) =>
    [...all].flatMap((x): [number, string][] => { const l = x.showStereo || x.stereoLabel ? of(x.id) : null; return l ? [[x.id, l]] : []; });
  const labels = { atoms: known(doc.atoms.values(), (id) => info.atom(id)), bonds: known(doc.bonds.values(), (id) => info.bond(id)) };
  return labels.atoms.length || labels.bonds.length ? { labels } : {};
}

/** Everything the audience window needs to show the slides. */
export interface DeckData {
  size: SlideSize;
  master: Master;
  slides: { layout: LayoutId; contents: Contents; transition?: Transition; anims?: Anim[]; background?: Background; hideGraphics?: boolean; hidden?: boolean; hf?: SlideHF; canvas?: CanvasData; ownItems?: boolean; labels?: SentLabels; refs?: string[]; refLook?: Partial<RefLook>; refList?: RefListSpec }[];
  /** The presentation's references, for the reference lines at the foot of slides and the References slide. */
  refs?: DeckRefs;
  /** How the show plays, as the presenter's player does (Set Up Show): its slides in order, without animations, by its timings. */
  play?: { order: number[] | null; noAnimation: boolean; useTimings: boolean; noNarration?: boolean };
}

export type ShowMessage =
  | { kind: 'hello' } // audience → presenter: ready, send the slides
  | { kind: 'deck'; deck: DeckData; i: number; done: number; pos?: number } // done: steps shown, one still playing counted; pos: the place in a custom show's order
  | { kind: 'next' }
  | { kind: 'prev' }
  | { kind: 'go'; i: number; atEnd?: boolean; done?: number; transition?: boolean; pos?: number } // `done`: the animation steps played; `transition`: the slide comes in as a click would bring it; `pos`: its place in a custom show's order
  | { kind: 'blank'; how: 'black' | 'white' | 'end' | null }
  | { kind: 'zoom'; i: number; rect: { x1: number; y1: number; x2: number; y2: number }; out: boolean } // a zoom, its box in the slide's points
  | { kind: 'tap'; x: number; y: number } // a click on a video, sound or trigger, in the slide's points (each window has its own margins round the slide)
  | { kind: 'fly'; key: number; go: boolean } // a canvas slide's view flown to a keyframe: to look (back on the next click), or to go on from there
  | { kind: 'ink'; i: number; strokes: { tool: 'pen' | 'highlighter'; color: string; width: number; pts: { x: number; y: number }[] }[] }
  | { kind: 'laser'; p: { x: number; y: number } | null }
  | { kind: 'key'; key: string; ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean } // audience → presenter: a key pressed (with Ctrl, Shift, Alt or Cmd held) or a click there
  | { kind: 'bye' }; // either way: the show is over, or the window was closed

export const AUDIENCE = 'audience';
const EVENT = 'slide-show';
const CHANNEL = 'chem-illustrator-slide-show';

/** The deck as plain data (speaker notes stay with the presenter). */
export function deckData(deck: Deck, play?: DeckData['play']): DeckData {
  return {
    size: { ...deck.size },
    master: deck.master,
    slides: deck.slides.map((s, i) => ({ layout: s.layout, contents: deck.docOf(i).contents(), transition: s.transition, anims: s.anims, background: s.background, hideGraphics: s.hideGraphics, hidden: s.hidden, hf: s.hf, canvas: s.canvas, ...(s.ownItems ? { ownItems: true } : {}), ...labelsOf(deck.docOf(i)), ...(s.refs ? { refs: s.refs } : {}), ...(s.refLook ? { refLook: s.refLook } : {}), ...(s.refList ? { refList: s.refList } : {}) })),
    ...(deck.settings.refs ? { refs: structuredClone(deck.settings.refs) } : {}),
    ...(play ? { play } : {}),
  };
}

/** A deck to play, made from the data sent. */
export function deckFromData(d: DeckData): Deck {
  const deck = new Deck(new Doc());
  deck.load(d.slides.map((s) => deck.makeSlide(s.layout, s.contents, '', { transition: s.transition, anims: s.anims, background: s.background, hideGraphics: s.hideGraphics, hidden: s.hidden, hf: s.hf, canvas: s.canvas, ownItems: s.ownItems, refs: s.refs, refLook: s.refLook, refList: s.refList })), d.size, d.master, undefined, d.refs ? { refs: d.refs } : {});
  d.slides.forEach((s, i) => {
    if (!s.labels) return;
    const atoms = new Map(s.labels.atoms), bonds = new Map(s.labels.bonds);
    const info: StereoInfo = { atom: (id) => atoms.get(id), bond: (id) => bonds.get(id) };
    deck.docOf(i).stereo = info;
  });
  return deck;
}

/** One end of the link: `side` is who this window is. */
export class ShowLink {
  private channel: BroadcastChannel | null = null;
  private unlisten: (() => void) | null = null;

  /** `show` names this show: in a browser two shows in two tabs each have their own channel and do not hear each other. */
  constructor(private side: 'presenter' | 'audience', private got: (m: ShowMessage) => void, private show = '') {}

  async open(): Promise<void> {
    if (isTauri()) {
      const { listen } = await import('@tauri-apps/api/event');
      const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      const me = getCurrentWebviewWindow().label;
      this.unlisten = await listen<{ to: string; m: ShowMessage }>(EVENT, (e) => { if (e.payload.to === me) this.got(e.payload.m); });
    } else if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(this.show ? `${CHANNEL}-${this.show}` : CHANNEL);
      this.channel.onmessage = (e: MessageEvent<{ from: string; m: ShowMessage }>) => { if (e.data.from !== this.side) this.got(e.data.m); };
    }
  }

  send(m: ShowMessage): void {
    if (isTauri()) {
      void import('@tauri-apps/api/event').then(({ emit }) => emit(EVENT, { to: this.side === 'presenter' ? AUDIENCE : 'main', m }));
    } else {
      this.channel?.postMessage({ from: this.side, m });
    }
  }

  close(): void {
    this.unlisten?.();
    this.unlisten = null;
    this.channel?.close();
    this.channel = null;
  }
}

/** Seconds as a clock: 75 → "1:15", 3725 → "1:02:05". */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}
