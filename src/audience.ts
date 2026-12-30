// The audience's window in presenter view (audience.html): the slides, full screen on the
// projector, moving on as the presenter clicks. Keys and clicks here go back to the presenter,
// so the presenter's window always leads.

import { axialStyle, donorStereo } from './chem/stereo';
import { stereoLook } from './chem/stereo-look';
import './old-webkit';
import { isTauri } from '@tauri-apps/api/core';
import { Player } from './deck/playback';
import { ShowLink, deckFromData, takeLabels, takeLabelsBehind, type ShowMessage } from './deck/show-link';
import { registerBundledFonts } from './fonts';
import { onImageReady } from './render/images';
import { ShowInk } from './ui/show-ink';

const canvas = document.createElement('canvas');
document.body.append(canvas);
const wait = document.getElementById('wait')!;
let player: Player | null = null;
let blank: 'black' | 'white' | 'end' | null = null;
// the presenter's ink and laser, drawn over the slides
let ink: ShowInk | null = null;

// (fonts and pictures arriving late are drawn again, but not over a black or white screen)
const again = () => { player?.forget(); paint(); };
registerBundledFonts(again);
onImageReady(again);

function size(): void {
  player?.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  paint();
  ink?.paint();
}

function paint(): void {
  // (and the ink hides under it)
  ink?.cover(!!blank);
  // (the player paints the black or white screen itself, so nothing moving paints the slide over it)
  if (player) {
    if (!!player.cover !== !!blank) player.cover = blank ? paintBlank : null;
    player.paint();
  } else if (blank) paintBlank();
}

function paintBlank(): void {
  const dpr = window.devicePixelRatio || 1;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = blank === 'white' ? '#fff' : '#000';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
}

async function end(): Promise<void> {
  link.close();
  if (isTauri()) {
    const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    await getCurrentWebviewWindow().destroy();
  } else window.close();
}

const link = new ShowLink('audience', (m: ShowMessage) => {
  if (m.kind === 'deck') {
    player?.stop();
    // (its own window: the settings that say how stereo labels are written come with the slides)
    if (m.deck.stereo) {
      axialStyle.helicity = m.deck.stereo.helicity;
      donorStereo.free = m.deck.stereo.freeDonors;
      stereoLook.parens = m.deck.stereo.parens;
      stereoLook.size = m.deck.stereo.size;
    }
    const p = (player = new Player(canvas, deckFromData(m.deck)));
    // the show's order and settings, as the presenter's (Set Up Show)
    if (m.deck.play) Object.assign(p, m.deck.play);
    // the presenter's window leads: it sends every automatic advance as a click, so this one keeps no time of its own
    p.useTimings = false;
    ink?.remove();
    ink = new ShowInk(document.body, canvas, { slide: () => p.i, place: () => p.slidePlace }, false);
    p.onChange = () => ink?.paint();
    wait.hidden = true;
    size();
    // (straight to the steps the presenter has shown: clicking through them would only start every other one)
    player.show(m.i, { done: m.done, ...(m.pos !== undefined ? { pos: m.pos } : {}) });
  } else if (m.kind === 'labels') {
    for (const [i, labels] of player ? m.slides : []) takeLabels(player!.deck, i, labels);
    if (player && m.behind) takeLabelsBehind(player.deck, m.behind);
    player?.labelsCame();
  } else if (m.kind === 'next') player?.next();
  else if (m.kind === 'prev') player?.prev();
  else if (m.kind === 'go' && player) {
    const p = player;
    // the presenter's show went on by itself: to where it now is, whatever this window was in the middle of
    if (m.done !== undefined) p.follow(m.i, m.done, m.transition, m.pos);
    else p.show(m.i, { atEnd: m.atEnd, transition: m.transition, ...(m.pos !== undefined ? { pos: m.pos } : {}) });
  }
  else if (m.kind === 'blank') { blank = m.how; paint(); }
  else if (m.kind === 'zoom' && player) {
    const at = player.slidePlace;
    player.zoom(m.i, { x1: at.x + m.rect.x1 * at.k, y1: at.y + m.rect.y1 * at.k, x2: at.x + m.rect.x2 * at.k, y2: at.y + m.rect.y2 * at.k }, m.out, m.id, m.played);
  } else if (m.kind === 'tap' && player) {
    // (the slide's point placed where this window shows the slide)
    const at = player.slidePlace;
    const x = at.x + m.x * at.k, y = at.y + m.y * at.k;
    if (!player.clickMedia(x, y)) player.fireTrigger(x, y);
  }
  else if (m.kind === 'fly') player?.flyTo(m.key, m.go);
  else if (m.kind === 'look') player?.lookAt(m.view);
  else if (m.kind === 'ink') ink?.setSlideInk(m.i, m.strokes);
  else if (m.kind === 'laser') ink?.showLaser(m.p);
  else if (m.kind === 'bye') void end();
}, new URLSearchParams(window.location.search).get('show') ?? '');

window.addEventListener('resize', size);
window.addEventListener('keydown', (e) => {
  // in a browser, F11 or F fills the screen (the projector) from here: F11 by the browser itself, so it is left to it
  if (!isTauri() && e.key === 'F11') return;
  e.preventDefault();
  if (!isTauri() && (e.key === 'f' || e.key === 'F')) { void document.documentElement.requestFullscreen?.(); return; }
  // (with the keys held with it: Ctrl+P there picks the pen here, not P)
  link.send({ kind: 'key', key: e.key, ...(e.ctrlKey ? { ctrl: true } : {}), ...(e.shiftKey ? { shift: true } : {}), ...(e.altKey ? { alt: true } : {}), ...(e.metaKey ? { meta: true } : {}) });
});
canvas.addEventListener('click', () => link.send({ kind: 'key', key: 'click' }));
canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); link.send({ kind: 'key', key: 'ArrowLeft' }); });
let hide = 0;
window.addEventListener('pointermove', () => {
  document.body.classList.remove('no-cursor');
  clearTimeout(hide);
  hide = window.setTimeout(() => document.body.classList.add('no-cursor'), 2500);
});
window.addEventListener('beforeunload', () => link.send({ kind: 'bye' }));

void link.open().then(() => link.send({ kind: 'hello' }));
