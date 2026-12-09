// @vitest-environment jsdom
//
// Presentation and Design low-severity fixes (coordination batch 931), the parts on the page: the
// Animations ribbon, Animate Reaction, the Action Button window, Outline View, the Notes Master,
// the Slide Master panel, the speaker notes box, Slide Sorter, Header and Footer and the slide
// list's pictures. No chemistry values: slides, text and plain shapes only.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc, type Caption } from '../src/model';
import { Deck, defaultMaster, defaultNotesHF } from '../src/deck/deck';
import { newAnim, type Anim } from '../src/deck/animation';
import { bulletEdits } from '../src/deck/notes-look';
import { AnimationUI } from '../src/ui/animation-ui';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { askActionButton } from '../src/ui/action-button-dialog';
import { OutlineView } from '../src/ui/outline-view';
import { editNotesMaster } from '../src/ui/notes-page-view';
import { MasterPanel } from '../src/ui/master-panel';
import { RichInput } from '../src/ui/rich-input';
import { editHeaderFooter } from '../src/ui/header-footer-dialog';
import { SlideList } from '../src/ui/slide-list';

beforeAll(() => {
  const proto = HTMLDialogElement.prototype as unknown as { showModal?: () => void; close?: () => void };
  proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});

const noSel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });

/** The app's page (its ribbon), with an Animations ribbon working on a blank presentation's first slide. */
function animationRibbon(anims: Anim[]): { deck: Deck; ui: AnimationUI } {
  const page = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
  // (read as HTML and its scripts taken out as elements, not by a pattern over the text)
  const parsed = new DOMParser().parseFromString(page, 'text/html');
  parsed.querySelectorAll('script').forEach((s) => s.remove());
  document.body.replaceChildren(...[...parsed.body.childNodes].map((n) => document.importNode(n, true)));
  const host = new Doc();
  const deck = Deck.blank(host);
  deck.attach();
  const noop = () => undefined;
  const ui = new AnimationUI(document.querySelector('#ribbon')!, document.querySelector('#anim-section')!, {
    deck: () => deck, doc: () => host, selection: noSel, select: noop, finishTyping: noop, flash: noop, repaint: noop, host: () => document.body, view: () => ({}) as never,
  } as never);
  deck.setAnims(anims);
  (ui as unknown as { picked: number | null }).picked = 0;
  ui.showTab('animations');
  return { deck, ui };
}

describe('Animations and Transitions ▸ number boxes emptied', () => {
  it('leaves the duration as it was instead of making it 0 seconds', () => {
    const { deck } = animationRibbon([{ ...newAnim({ kind: 'shape', id: 1 }, 'fade'), dur: 0.75 }]);
    const dur = document.querySelector<HTMLInputElement>('#an-dur')!;
    dur.value = '';
    dur.dispatchEvent(new Event('change'));
    expect(deck.current!.anims![0].dur).toBe(0.75);
    dur.value = '2';
    dur.dispatchEvent(new Event('change'));
    expect(deck.current!.anims![0].dur).toBe(2);
  });

  it('leaves the delay and the turn of a Spin as they were', () => {
    const { deck } = animationRibbon([{ ...newAnim({ kind: 'shape', id: 1 }, 'spin'), delay: 1.5, turn: 180 }]);
    const delay = document.querySelector<HTMLInputElement>('#an-delay')!;
    delay.value = '';
    delay.dispatchEvent(new Event('change'));
    expect(deck.current!.anims![0].delay).toBe(1.5);
    const amount = document.querySelector<HTMLInputElement>('#an-amount')!;
    amount.value = ' ';
    amount.dispatchEvent(new Event('change'));
    expect(deck.current!.anims![0].turn).toBe(180);
  });

  it('leaves the After time of a transition as it was', () => {
    const { deck } = animationRibbon([]);
    deck.setTransition({ kind: 'fade', dur: 1, advanceAfter: 4 }, [0], 'set');
    const after = document.querySelector<HTMLInputElement>('#tr-after')!;
    after.value = '';
    after.dispatchEvent(new Event('change'));
    expect(deck.slides[0].transition?.advanceAfter).toBe(4);
  });
});

describe('Animations ▸ exit effects wording', () => {
  it('lists Fly Out\'s directions as "To" and does not say an exit Wipe uncovers', () => {
    animationRibbon([newAnim({ kind: 'shape', id: 1 }, 'fly', true)]);
    const from = document.querySelector<HTMLSelectElement>('#an-from')!;
    expect([...from.options].map((o) => o.text)).toEqual(['To Bottom', 'To Left', 'To Right', 'To Top']);
    const wipeOut = document.querySelector<HTMLButtonElement>('.an-effect[data-effect="wipe"][data-exit="true"]')!;
    expect(wipeOut.title).not.toContain('uncovered');
    expect(document.querySelector<HTMLButtonElement>('.an-effect[data-effect="wipe"][data-exit="false"]')!.title).toContain('uncovered');
  });

  it('lists an entrance Fly In\'s directions as "From"', () => {
    animationRibbon([newAnim({ kind: 'shape', id: 1 }, 'fly')]);
    expect(document.querySelector<HTMLSelectElement>('#an-from')!.options[0].text).toBe('From Bottom');
  });
});

describe('Animate Reaction ▸ Insert on Slide wording', () => {
  it('says the GIF is being made, not that it was added, when there is no video encoder', async () => {
    const said: string[] = [];
    const fake = {
      pause: () => undefined, video: async () => null, makeClip: () => null, clip: null, timing: { fps: 10 },
      // (the frames can't be drawn here: making the GIF stops there, after the message)
      frames: () => ({ n: 1, w: 1, h: 1, at: () => { throw new Error('no canvas'); } }),
      say: (t: string) => { said.push(t); }, hooks: { putOnSlide: () => undefined, flash: () => undefined }, close: () => undefined,
    };
    await (AnimateDialog.prototype as unknown as { putOnSlide(): Promise<void> }).putOnSlide.call(fake);
    expect(said[0]).toContain('animated GIF');
    expect(said[0]).not.toContain('was added');
  });

  it('says the Width box sets the MP4 too', () => {
    document.body.replaceChildren();
    const dlg = new AnimateDialog({ doc: () => null, selectedAtoms: () => new Set(), flash: () => undefined, onSlide: () => false, name: () => 'Scheme' } as never);
    (dlg as unknown as { build(): void }).build();
    const width = [...document.querySelectorAll<HTMLInputElement>('input[type=number]')].find((i) => i.title.startsWith('Width'))!;
    expect(width.title).toContain('MP4');
  });
});

describe('Action Button ▸ the navigation set\'s name', () => {
  it('has one "and" when Look around freely is in the set', async () => {
    document.body.replaceChildren();
    const got = askActionButton([{ link: '#slide=1', label: 'Slide 1' }], [{ link: '#key=1', label: 'Region 1' }]);
    const set = document.querySelector<HTMLButtonElement>('.ab-tile[data-geo="set"]')!;
    expect(set.title).toBe('Navigation set: Back, Home, Next, the slide picker and Look around freely together');
    document.querySelector('dialog')!.dispatchEvent(new Event('cancel'));
    document.querySelector<HTMLDialogElement>('dialog')?.close();
    void got;
  });
});

describe('Outline View ▸ Shift+Tab on a line four spaces in', () => {
  it('takes the line out a level instead of making it a new slide', () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.setLayout('title-content');
    const doc = d.docOf(0);
    const body = [...doc.captions.values()].find((c) => c.ph === 'body')!;
    doc.edit('fill', () => doc.updateCaption(body.id, { runs: [{ text: 'One\n    Two' }], paras: [{ list: 'bullet' }, { list: 'bullet' }] }));
    const parent = document.createElement('div');
    document.body.replaceChildren(parent);
    const view = new OutlineView(parent, { deck: () => d, go: () => undefined, focusSlide: () => undefined });
    view.show(true);
    const box = parent.querySelector<HTMLElement>('.ol-body')!;
    box.tabIndex = 0;
    box.focus();
    // the caret in "Two"
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let t: Text | null = null;
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.textContent!.includes('Two')) t = n as Text;
    const at = t!.textContent!.indexOf('Two') + 1;
    getSelection()!.setBaseAndExtent(t!, at, t!, at);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect(d.slides).toHaveLength(1);
    const now = [...d.docOf(0).captions.values()].find((c) => c.ph === 'body')!;
    expect(now.runs.map((r) => r.text).join('')).toBe('One\nTwo');
    view.show(false);
    parent.remove();
  });
});

describe('Notes Master ▸ Date as with a fixed date', () => {
  it('shows today\'s date in the form picked once Date as is changed', async () => {
    document.body.replaceChildren();
    const m = { ...defaultMaster(), notesHF: { ...defaultNotesHF(), date: true, dateFormat: 'datetime1' as const, dateFixed: 'Group meeting' } };
    const result = editNotesMaster(m);
    const dialog = document.querySelector('dialog')!;
    const format = dialog.querySelector<HTMLSelectElement>('[data-field="dateFormat"] select')!;
    format.value = 'datetime2';
    format.dispatchEvent(new Event('change', { bubbles: true }));
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const hf = (await result)!.notesHF!;
    expect(hf.dateFormat).toBe('datetime2');
    expect(hf.dateFixed).toBeUndefined();
  });

  it('keeps the fixed date when Date as is left as it was', async () => {
    document.body.replaceChildren();
    const m = { ...defaultMaster(), notesHF: { ...defaultNotesHF(), date: true, dateFormat: 'datetime1' as const, dateFixed: 'Group meeting' } };
    const result = editNotesMaster(m);
    document.querySelector('dialog form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect((await result)!.notesHF!.dateFixed).toBe('Group meeting');
  });

  it('says beside Date as that a fixed date is set, and keeps a kept form the list lacks', async () => {
    document.body.replaceChildren();
    const m = { ...defaultMaster(), notesHF: { ...defaultNotesHF(), date: true, dateFormat: 'datetime99' as never, dateFixed: 'Group meeting' } };
    const result = editNotesMaster(m);
    const tips = [...document.querySelectorAll<HTMLElement>('[data-field="dateFormat"] [data-tip]')].map((i) => i.dataset.tip);
    expect(tips.some((t) => t?.includes('fixed date'))).toBe(true);
    document.querySelector('dialog form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const hf = (await result)!.notesHF!;
    expect(hf.dateFixed).toBe('Group meeting');
    expect(hf.dateFormat).toBe('datetime99');
  });
});

describe('Slide Master panel ▸ placeholder W and H', () => {
  it('turns down a width or height under 0.5% or over 1000% of the slide', () => {
    document.body.replaceChildren();
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.openMasterView();
    const el = document.createElement('div');
    document.body.append(el);
    const title = [...d.host.captions.values()].find((c) => c.ph === 'title')!;
    let picked: Caption[] = [];
    const panel = new MasterPanel(el, { deck: () => d, doc: () => d.host, picked: () => picked, finishTyping: () => undefined, pickPicture: async () => null });
    picked = [title];
    panel.refresh();
    const before = { ...d.host.captions.get(title.id)! };
    for (const label of ['Width, % of the slide width', 'Height, % of the slide height']) {
      for (const v of ['-20', '0', '0.2', '5000']) {
        const box = el.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
        box.value = v;
        box.dispatchEvent(new Event('change'));
        const now = d.host.captions.get(title.id)!;
        expect(now.wrap).toBe(before.wrap);
        expect(now.boxH).toBe(before.boxH);
      }
    }
  });
});

describe('Speaker notes ▸ bullets on several lines', () => {
  it('are one Undo step in the notes box', () => {
    const box = new RichInput();
    document.body.replaceChildren(box.el);
    box.setText('One\nTwo\nThree');
    const edits = bulletEdits(box.value, 0, box.value.length);
    expect(edits).toHaveLength(3);
    box.setRangeTexts(edits);
    expect(box.value).toBe('• One\n• Two\n• Three');
    expect(box.step(false)).toBe(true);
    expect(box.value).toBe('One\nTwo\nThree');
  });
});

describe('Slide Sorter ▸ the floating Drawing Tools', () => {
  it('are hidden while Slide Sorter shows', () => {
    const css = readFileSync(join(__dirname, '..', 'src/app.css'), 'utf8');
    expect(css).toContain("body.sorter-view .toolbox[data-id='main'].floating { display: none !important; }");
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    const setSorter = main.slice(main.indexOf('function setSorter('), main.indexOf('\n}\n', main.indexOf('function setSorter(')));
    expect(setSorter).toContain("document.body.classList.toggle('sorter-view', on);");
    // (and off again when another tab takes Slide Sorter away)
    expect(main).toContain("sorterEl.hidden = true;\n    document.body.classList.remove('sorter-view');");
  });
});

describe('Insert ▸ Slide Number', () => {
  it('opens Header and Footer with Slide number ticked, as Date & Time does its box', async () => {
    document.body.replaceChildren();
    const m = { ...defaultMaster(), slideNumbers: false };
    const got = editHeaderFooter(m, { layout: 'title-content' }, 1, 'slide', false, true);
    const num = [...document.querySelectorAll<HTMLLabelElement>('dialog.hf-dialog .hf-check')].find((l) => l.textContent!.trim() === 'Slide number')!.querySelector('input')!;
    expect(num.checked).toBe(true);
    document.querySelector<HTMLButtonElement>('.hf-dialog .ask-buttons button')!.click();
    await got;
  });
});

describe('Slide list ▸ pictures of slides with long backgrounds', () => {
  it('are told apart when two backgrounds differ only in the middle', () => {
    const back = (c: string) => `data:image/png;base64,${'A'.repeat(100)}${c}${'A'.repeat(900)}`;
    // (the same slide and master each time: only the background differs)
    const doc = new Doc();
    const master = {};
    const stamp = (bg: string) => {
      const deck = { page: () => ({ size: { w: 960, h: 540 }, master, background: bg }), docOf: () => doc, size: { w: 960, h: 540 }, slides: [{ layout: 'blank' }] };
      const fake = { deck, wOf: () => 160, keyW: () => 0 };
      return (SlideList.prototype as unknown as { stampOf(i: number): string }).stampOf.call(fake, 0);
    };
    const a = back('B'), b = back('C');
    expect(a.length).toBe(b.length);
    expect(stamp(a)).not.toBe(stamp(b));
    expect(stamp(a)).toBe(stamp(a));
  });

  it('hashes a background once however many times its slide is stamped', () => {
    const doc = new Doc();
    const master = {};
    const own = { kind: 'picture', src: `data:image/png;base64,${'A'.repeat(5000)}` };
    const deck = { page: () => ({ size: { w: 960, h: 540 }, master, own }), docOf: () => doc, size: { w: 960, h: 540 }, slides: [{ layout: 'blank' }] };
    const fake = { deck, wOf: () => 160, keyW: () => 0 };
    const stamp = () => (SlideList.prototype as unknown as { stampOf(i: number): string }).stampOf.call(fake, 0);
    const first = stamp();
    const read = vi.spyOn(String.prototype, 'charCodeAt');
    try {
      expect(stamp()).toBe(first);
      expect(read.mock.calls.length).toBeLessThan(5000);
    } finally {
      read.mockRestore();
    }
  });
});
