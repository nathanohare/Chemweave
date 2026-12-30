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
import { axialStyle, donorStereo } from '../chem/stereo';
import { stereoLook } from '../chem/stereo-look';
import type { Played } from './playback';
import { docsBehind } from './behind';
import type { DeckRefs, RefListSpec, RefLook } from './slide-refs';

/** A label worked out for an atom or bond (null: none); true at the end: the label ChemDraw's file came with still stands (StereoInfo.asFirst). */
type SentLabel = [number, string | null, true?];
/** The R/S and E/Z labels a slide shows, by atom and bond: the audience's window has no chemistry engine to work them out. */
export interface SentLabels { atoms: SentLabel[]; bonds: SentLabel[] }

function labelsOf(doc: Doc): { labels?: SentLabels } {
  const info = doc.stereo;
  if (!info) return {};
  // (one the engine has not answered for is left out: the label saved with the drawing shows, here as there)
  const known = <T extends { id: number; showStereo?: boolean; stereoLabel?: { fromFile?: boolean } }>(all: Iterable<T>, kind: 'a' | 'b', of: (id: number) => string | null | undefined) =>
    [...all].flatMap((x): SentLabel[] => {
      const l = x.showStereo || x.stereoLabel ? of(x.id) : undefined;
      return l === undefined ? [] : [x.stereoLabel?.fromFile && info.asFirst?.(kind, x.id) ? [x.id, l, true] : [x.id, l]];
    });
  const labels = { atoms: known(doc.atoms.values(), 'a', (id) => info.atom(id)), bonds: known(doc.bonds.values(), 'b', (id) => info.bond(id)) };
  return labels.atoms.length || labels.bonds.length ? { labels } : {};
}

/** The labels of the slides whose labels have changed since `seen` (each slide's stereo.version as last sent) was brought up to date. */
export function newLabels(deck: Deck, seen: Map<number, number>): [number, SentLabels][] {
  const out: [number, SentLabels][] = [];
  deck.slides.forEach((_, i) => {
    const doc = deck.docOf(i), v = doc.stereo?.version ?? 0;
    if (seen.get(i) === v) return;
    seen.set(i, v);
    const { labels } = labelsOf(doc);
    if (labels) out.push([i, labels]);
  });
  return out;
}

/** The labels of what the slide master and a layout draw behind the slides: the layout, which of its drawings (docsBehind), and its labels. */
export type LabelsBehind = [LayoutId, string, SentLabels];

/** The labels of the drawings behind the deck's slides that have changed since `seen` (each one's stereo.version as last sent) was brought up to date. */
export function newLabelsBehind(deck: Deck, seen = new Map<string, number>()): LabelsBehind[] {
  const out: LabelsBehind[] = [];
  for (const layout of new Set(deck.slides.map((s) => s.layout))) for (const [name, doc] of docsBehind(deck.master, layout)) {
    const key = `${layout}\n${name}`, v = doc.stereo?.version ?? 0;
    if (seen.get(key) === v) continue;
    seen.set(key, v);
    const { labels } = labelsOf(doc);
    if (labels) out.push([layout, name, labels]);
  }
  return out;
}

/** Give the drawings behind the audience's slides the labels sent for them. */
export function takeLabelsBehind(deck: Deck, sent: readonly LabelsBehind[]): void {
  for (const [layout, name, labels] of sent) {
    const doc = docsBehind(deck.master, layout).find(([n]) => n === name)?.[1];
    if (doc) giveLabels(doc, labels);
  }
}

/** Give a slide of the audience's deck the labels sent for it. */
export function takeLabels(deck: Deck, i: number, sent: SentLabels): void {
  if (deck.slides[i]) giveLabels(deck.docOf(i), sent);
}

function giveLabels(doc: Doc, sent: SentLabels): void {
  const atoms = new Map(sent.atoms.map((l) => [l[0], l])), bonds = new Map(sent.bonds.map((l) => [l[0], l]));
  const info: StereoInfo = {
    atom: (id) => atoms.get(id)?.[1],
    bond: (id) => bonds.get(id)?.[1],
    asFirst: (kind, id) => !!(kind === 'a' ? atoms : bonds).get(id)?.[2],
    version: (doc.stereo?.version ?? 0) + 1,
  };
  doc.stereo = info;
}

/** Everything the audience window needs to show the slides. */
export interface DeckData {
  size: SlideSize;
  master: Master;
  slides: { layout: LayoutId; contents: Contents; transition?: Transition; anims?: Anim[]; background?: Background; hideGraphics?: boolean; hidden?: boolean; hf?: SlideHF; canvas?: CanvasData; ownItems?: boolean; labels?: SentLabels; refs?: string[]; refLook?: Partial<RefLook>; refList?: RefListSpec }[];
  /** The labels of what is drawn behind the slides (newLabelsBehind). */
  behind?: LabelsBehind[];
  /** The presentation's references, for the reference lines at the foot of slides and the References slide. */
  refs?: DeckRefs;
  /** The number of the first slide, where it isn't 1 (DeckSettings.firstNumber). */
  firstNumber?: number;
  /** How the show plays, as the presenter's player does (Set Up Show): its slides in order, without animations, by its timings. */
  play?: { order: number[] | null; noAnimation: boolean; useTimings: boolean; noNarration?: boolean };
  /** How stereo labels are written (Settings ▸ Structure Drawing), as in the presenter's window. */
  stereo?: { helicity: boolean; freeDonors: boolean; parens: boolean; size: number };
}

export type ShowMessage =
  | { kind: 'hello' } // audience → presenter: ready, send the slides
  | { kind: 'deck'; deck: DeckData; i: number; done: number; pos?: number } // done: steps shown, one still playing counted; pos: the place in a custom show's order
  | { kind: 'labels'; slides: [number, SentLabels][]; behind?: LabelsBehind[] } // R/S and E/Z labels that were not known when the deck was sent, by slide, and those behind the slides
  | { kind: 'next' }
  | { kind: 'prev' }
  | { kind: 'go'; i: number; atEnd?: boolean; done?: number; transition?: boolean; pos?: number } // `done`: the animation steps played; `transition`: the slide comes in as a click would bring it; `pos`: its place in a custom show's order
  | { kind: 'blank'; how: 'black' | 'white' | 'end' | null }
  | { kind: 'zoom'; i: number; rect: { x1: number; y1: number; x2: number; y2: number }; out: boolean; id?: number; played?: Played } // a zoom, its box in the slide's points; back out of one, the animations its slide had played
  | { kind: 'tap'; x: number; y: number } // a click on a video, sound or trigger, in the slide's points (each window has its own margins round the slide)
  | { kind: 'fly'; key: number; go: boolean } // a canvas slide's view flown to a keyframe: to look (back on the next click), or to go on from there
  | { kind: 'look'; view: { x1: number; y1: number; x2: number; y2: number } | null } // a canvas slide looked round by hand: the part in view (canvas points), or null: back to the show
  | { kind: 'ink'; i: number; strokes: { tool: 'pen' | 'highlighter'; color: string; width: number; pts: { x: number; y: number }[] }[] }
  | { kind: 'laser'; p: { x: number; y: number } | null }
  | { kind: 'key'; key: string; ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean } // audience → presenter: a key pressed (with Ctrl, Shift, Alt or Cmd held) or a click there
  | { kind: 'bye' }; // either way: the show is over, or the window was closed

export const AUDIENCE = 'audience';
const EVENT = 'slide-show';
const CHANNEL = 'chem-illustrator-slide-show';

/** The deck as plain data (speaker notes stay with the presenter). */
export function deckData(deck: Deck, play?: DeckData['play']): DeckData {
  const behind = newLabelsBehind(deck);
  return {
    size: { ...deck.size },
    master: deck.master,
    slides: deck.slides.map((s, i) => ({ layout: s.layout, contents: deck.docOf(i).contents(), transition: s.transition, anims: s.anims, background: s.background, hideGraphics: s.hideGraphics, hidden: s.hidden, hf: s.hf, canvas: s.canvas, ...(s.ownItems ? { ownItems: true } : {}), ...labelsOf(deck.docOf(i)), ...(s.refs ? { refs: s.refs } : {}), ...(s.refLook ? { refLook: s.refLook } : {}), ...(s.refList ? { refList: s.refList } : {}) })),
    ...(behind.length ? { behind } : {}),
    ...(deck.settings.refs ? { refs: structuredClone(deck.settings.refs) } : {}),
    ...(deck.settings.firstNumber !== undefined ? { firstNumber: deck.settings.firstNumber } : {}),
    ...(play ? { play } : {}),
    stereo: { helicity: axialStyle.helicity, freeDonors: donorStereo.free, ...stereoLook },
  };
}

/** A deck to play, made from the data sent. */
export function deckFromData(d: DeckData): Deck {
  const deck = new Deck(new Doc());
  deck.load(d.slides.map((s) => deck.makeSlide(s.layout, s.contents, '', { transition: s.transition, anims: s.anims, background: s.background, hideGraphics: s.hideGraphics, hidden: s.hidden, hf: s.hf, canvas: s.canvas, ownItems: s.ownItems, refs: s.refs, refLook: s.refLook, refList: s.refList })), d.size, d.master, undefined, { ...(d.refs ? { refs: d.refs } : {}), ...(d.firstNumber !== undefined ? { firstNumber: d.firstNumber } : {}) });
  d.slides.forEach((s, i) => {
    if (s.labels) takeLabels(deck, i, s.labels);
  });
  if (d.behind) takeLabelsBehind(deck, d.behind);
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
