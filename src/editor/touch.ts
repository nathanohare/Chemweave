// Pen and touch on the drawing, for tablets (an iPad with Apple Pencil, a Surface pen):
//
// - Two fingers pan and pinch-zoom the drawing, whatever the tool.
// - Once a pen has touched or hovered over the drawing, a single finger pans instead of drawing,
//   so a palm or a resting finger never leaves a bond behind (as in Notes and GoodNotes). Before
//   that, a finger draws, for touchscreens with no pen.
// - While the pen is down or hovering just above the screen, touches are a resting palm: they
//   neither pan nor pinch.
//
// The pen itself already works as a mouse: the editor takes pointer events, so this only takes
// the touches away from it before they reach its own listeners. A long press is a right-click
// everywhere in the window (ui/touch-ui.ts).

import type { Vec } from '../geom';

export interface View { ox: number; oy: number; scale: number }

/** Where the view goes when two fingers that were at a0, b0 (with the view at v0) are now at a1, b1. */
export function pinchView(v0: View, a0: Vec, b0: Vec, a1: Vec, b1: Vec, min = 0.05, max = 64): View {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y), d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
  const scale = Math.min(max, Math.max(min, v0.scale * (d0 > 1 ? d1 / d0 : 1)));
  // the point of the drawing under the fingers' midpoint stays under their midpoint
  const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }, m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
  const k = scale / v0.scale;
  return { scale, ox: m1.x - (m0.x - v0.ox) * k, oy: m1.y - (m0.y - v0.oy) * k };
}

export interface TouchHost {
  overlay: HTMLElement;
  view: View;
  requestScene(ts?: number): void;
  /** Drop the editor's press (a finger's) as if it never happened: it was the start of a pinch. */
  abandonPress(): void;
}

/** How long after the pen was last seen hovering (in ms) a touch is still taken for the palm resting by it. */
export const PEN_NEAR_MS = 400;

export function installPenAndTouch(h: TouchHost): void {
  const el = h.overlay;
  // no text selection, magnifier or callout from a long press on the canvas (iPadOS)
  el.style.setProperty('-webkit-user-select', 'none');
  el.style.setProperty('-webkit-touch-callout', 'none');
  // Apple Pencil on Safari: iPadOS Scribble (handwriting into text) watches pencil touches on
  // the page and takes the stroke away from the drawing, sending pointercancel at the lift, and
  // slows the ink while it reads it. Turning down the pencil's touch events keeps its strokes
  // ours; its pointer events still come. Fingers keep the browser's usual handling.
  const stylus = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) if ((t as Touch & { touchType?: string }).touchType === 'stylus') { if (e.cancelable) e.preventDefault(); return; }
  };
  el.addEventListener('touchstart', stylus, { passive: false });
  el.addEventListener('touchmove', stylus, { passive: false });

  let penSeen = false;
  /** Whether the pen is down, and when it was last seen hovering over the drawing (until it leaves). */
  let penDown = false, hoverAt = -Infinity;
  const penNear = (t: number) => penDown || t - hoverAt < PEN_NEAR_MS;
  /** Touches taken for a palm resting by the pen: taken from the editor, and they neither pan nor pinch. */
  const palms = new Set<number>();
  /** Touches taken from the editor, where they are now (screen px, relative to the canvas). */
  const fingers = new Map<number, Vec>();
  /** A touch the editor was given (before a pen was seen), taken back if a second finger lands. */
  let given: { id: number; at: Vec } | null = null;
  let gesture: { v0: View; a0: Vec; b0: Vec; ids: [number, number] } | null = null;
  let pan: { v0: View; p0: Vec; id: number } | null = null;

  const local = (e: PointerEvent): Vec => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const take = (e: PointerEvent) => { e.stopImmediatePropagation(); e.preventDefault(); };
  /** The view as the fingers last left it. */
  let left: View | null = null;
  const leave = () => { left = { ...h.view }; };
  /** Something else moved the view with fingers down (a zoom command, Fit, a view restored): they go on from there. */
  const movedAway = () => !!left && (left.scale !== h.view.scale || left.ox !== h.view.ox || left.oy !== h.view.oy);
  // a palm already given to the editor as the first touch (before any pen) is taken back as the
  // pen comes: its press is dropped, and its moves and release no longer reach the editor to
  // drive the pen's stroke (coordinators #797, from #905)
  const takeBackGiven = () => {
    if (given === null) return;
    const g = given;
    given = null;
    h.abandonPress();
    fingers.set(g.id, g.at);
    // (the editor had captured the palm: the loss of that capture, when the palm lifts, must
    // not end the pen's stroke; #797 review)
    takenBack.add(g.id);
  };
  // the pen is down or hovering: touches there already, one taken back from the editor among them,
  // are a palm come to rest. They stop panning or pinching, and stay a palm till they lift, so they
  // never start a pinch with a later finger
  const restFingers = () => {
    takeBackGiven();
    for (const id of fingers.keys()) palms.add(id);
    fingers.clear();
    gesture = null;
    pan = null;
  };
  const startGesture = () => {
    const [ia, ib] = [...fingers.keys()];
    gesture = { v0: { ...h.view }, a0: fingers.get(ia)!, b0: fingers.get(ib)!, ids: [ia, ib] };
    pan = null;
    leave();
  };

  // touches taken back from the editor: their lost pointer capture is theirs, not the pen's
  const takenBack = new Set<number>();
  el.addEventListener('lostpointercapture', (e) => {
    // (a pen whose capture is lost is up, even when its pointerup never came)
    if (e.pointerType === 'pen') penDown = false;
    if (takenBack.delete(e.pointerId)) take(e);
  }, true);
  // (the window put away mid-stroke: the pen is neither down nor hovering when it comes back)
  window.addEventListener('blur', () => { penDown = false; hoverAt = -Infinity; });

  // capture phase, so these run before the editor's own listeners on the same element
  el.addEventListener('pointerdown', (e) => {
    // (a new press with an id kept from one whose capture was never lost starts afresh)
    takenBack.delete(e.pointerId);
    if (e.pointerType === 'pen') {
      penSeen = true;
      penDown = true;
      restFingers();
      return;
    }
    if (e.pointerType !== 'touch') return;
    const p = local(e);
    if (penNear(e.timeStamp)) {
      // a palm landing while the pen draws or hovers (two contacts or more, often): taken from the
      // editor, and it neither pans nor pinches (coordinators #1151)
      take(e);
      el.setPointerCapture?.(e.pointerId);
      takenBack.add(e.pointerId);
      palms.add(e.pointerId);
      return;
    }
    if (!penSeen && fingers.size === 0 && given === null) {
      // the first finger on a screen with no pen draws, like a mouse
      given = { id: e.pointerId, at: p };
      return;
    }
    take(e);
    el.setPointerCapture?.(e.pointerId);
    // (a touch this handles itself: its lost capture, when it lifts, is not the pen's; #797 review)
    takenBack.add(e.pointerId);
    if (given !== null) {
      // a second finger: the first one's press was the start of a pinch, not a drawing
      const g = given;
      given = null;
      h.abandonPress();
      fingers.set(g.id, g.at);
      // (its lost capture, when it lifts, is not the end of a later pen stroke either; #797 review)
      takenBack.add(g.id);
    }
    fingers.set(e.pointerId, p);
    if (fingers.size >= 2) startGesture();
    else { pan = { v0: { ...h.view }, p0: p, id: e.pointerId }; leave(); }
  }, true);

  el.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'pen') {
      // a pen hovering over the drawing (Apple Pencil hover, a Surface pen) is a pen there too: a
      // palm given to the editor before it is taken back, and a pan or pinch stops, as when the pen lands (coordinators #1151)
      penSeen = true;
      // (a pen moving with no button down is off the screen: its lift was missed, as when the
      // window lost it mid-stroke)
      if (penDown && e.buttons === 0) penDown = false;
      if (!penDown) hoverAt = e.timeStamp;
      restFingers();
      return;
    }
    if (e.pointerType !== 'touch') return;
    if (palms.has(e.pointerId)) { take(e); return; }
    if (e.pointerId === given?.id) { given.at = local(e); return; }
    if (!fingers.has(e.pointerId)) return;
    take(e);
    const p = local(e);
    if (movedAway()) {
      if (gesture) startGesture();
      else if (pan) { pan = { v0: { ...h.view }, p0: fingers.get(pan.id) ?? p, id: pan.id }; leave(); }
    }
    fingers.set(e.pointerId, p);
    if (gesture) {
      const a1 = fingers.get(gesture.ids[0]), b1 = fingers.get(gesture.ids[1]);
      if (!a1 || !b1) return;
      Object.assign(h.view, pinchView(gesture.v0, gesture.a0, gesture.b0, a1, b1));
      leave();
      h.requestScene(e.timeStamp);
    } else if (pan && pan.id === e.pointerId) {
      h.view.ox = pan.v0.ox + (p.x - pan.p0.x);
      h.view.oy = pan.v0.oy + (p.y - pan.p0.y);
      leave();
      h.requestScene(e.timeStamp);
    }
  }, true);

  const up = (e: PointerEvent) => {
    if (e.pointerType === 'pen') { penDown = false; return; }
    if (e.pointerType !== 'touch') return;
    if (palms.delete(e.pointerId)) { take(e); return; }
    if (e.pointerId === given?.id) { given = null; return; }
    if (!fingers.has(e.pointerId)) return;
    take(e);
    fingers.delete(e.pointerId);
    gesture = null;
    // two or more fingers still down (a third touched and lifted): they go on pinching from where they are
    // (not while the pen draws: they are resting there)
    if (penDown) pan = null;
    else if (fingers.size >= 2) startGesture();
    else {
      // the finger left behind after a pinch carries on panning from where it is
      const [rest] = [...fingers.entries()];
      pan = rest ? { v0: { ...h.view }, p0: rest[1], id: rest[0] } : null;
      leave();
    }
    h.requestScene(e.timeStamp);
  };
  el.addEventListener('pointerup', up, true);
  // (a pen gone out of range, or off the drawing, hovers there no longer)
  const gone = (e: PointerEvent) => { if (e.pointerType === 'pen') hoverAt = -Infinity; };
  el.addEventListener('pointerleave', gone, true);
  el.addEventListener('pointerout', gone, true);
  // a long press (ui/touch-ui.ts) ends the finger's pan; its cancel of the editor's press passes by
  el.addEventListener('pointercancel', (e) => { if (e.isTrusted || fingers.has(e.pointerId) || palms.has(e.pointerId) || e.pointerType === 'pen') up(e); else if (e.pointerId === given?.id) given = null; }, true);
}
