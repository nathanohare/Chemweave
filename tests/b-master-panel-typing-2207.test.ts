// @vitest-environment jsdom
//
// Slide Master view's panel while a placeholder is typed in: the first press on its Font, Size or Color box or its Bullets list
// ended the typing, which drew the panel again under the pointer, and did nothing else.
import { afterEach, describe, expect, it } from 'vitest';
import { Doc, type Caption } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { Deck } from '../src/deck/deck';
import { MasterPanel } from '../src/ui/master-panel';

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

let last: Editor | null = null;
afterEach(() => { if (last) last.paused = true; document.body.replaceChildren(); });

describe('a press in the Slide Master panel while a placeholder is typed in', () => {
  it('ends the typing before the box pressed gets it, which is still there', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.openMasterView('title-content' as never);
    const el = document.createElement('div');
    document.body.append(el);
    const title = () => [...d.host.captions.values()].find((c) => c.ph === 'title')!;
    let typing = true, picked: Caption[] = [];
    const panel = new MasterPanel(el, { deck: () => d, doc: () => d.host, picked: () => (typing ? [title()] : picked), pickTyped: () => { if (typing) { picked = [title()]; typing = false; panel.refresh(); } }, finishTyping: noop, pickPicture: async () => null } as ConstructorParameters<typeof MasterPanel>[1]);
    panel.refresh();
    const size = el.querySelector<HTMLInputElement>('input[aria-label="Size"]')!;
    let endedFirst = false;
    size.addEventListener('pointerdown', () => { endedFirst = !typing; });
    size.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(endedFirst).toBe(true);
    expect(size.isConnected).toBe(true);
    size.value = '30';
    size.dispatchEvent(new Event('change'));
    expect(title().runs.every((r) => r.size === 30)).toBe(true);
  });
  it('leaves the text box selected, never nothing on the way', () => {
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const doc = new Doc(), ed = new Editor(doc, new Renderer(scene, overlay), host);
    last = ed;
    ed.setTool('select');
    doc.textStyles = { title: { size: 36 }, subtitle: { size: 24 }, body: { size: 24 } } as never;
    const id = doc.edit('Title', () => doc.addCaption({ x: 50, y: 50, runs: [{ text: 'Title' }], justify: 'left', ph: 'title', wrap: 200, boxH: 50 })).id;
    ed.typeInto(id);
    expect(ed.typedCaptionId).toBe(id);
    const seen: number[][] = [];
    ed.onChange = () => { seen.push(ed.typedCaptionId !== null ? [ed.typedCaptionId] : [...ed.sel.captions]); };
    ed.pickTypedCaption();
    expect(ed.typedCaptionId).toBeNull();
    expect([...ed.sel.captions]).toEqual([id]);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s.join() === String(id))).toBe(true);
  });
  it('an emptied text box, which is then gone, is not left selected', () => {
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const doc = new Doc(), ed = new Editor(doc, new Renderer(scene, overlay), host);
    last = ed;
    ed.setTool('select');
    const id = doc.edit('Text', () => doc.addCaption({ x: 50, y: 50, runs: [{ text: 'Note' }], justify: 'left' })).id;
    ed.typeInto(id);
    ed.typingCaption!.ed.selectAll();
    ed.typingCaption!.ed.backspace();
    ed.pickTypedCaption();
    expect([doc.captions.has(id), [...ed.sel.captions]]).toEqual([false, []]);
  });
});
