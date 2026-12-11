// @vitest-environment jsdom
//
// Document mode low-severity fixes (batch 980), the parts that need a page: Picture Format's
// proportions, the empty reference lists, and the side panels' typed values.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

let loaded!: (img: { naturalWidth: number; naturalHeight: number }) => void;
vi.mock('../src/render/images', () => ({
  loadImage: () => new Promise((r) => { loaded = r as typeof loaded; }),
}));
// (the picture's effects are drawn with a canvas, which jsdom lacks; what is drawn is not looked at here)
vi.mock('../src/render/picture-fx', async (orig) => ({ ...(await orig<typeof import('../src/render/picture-fx')>()), makeFxCanvas: (c: HTMLCanvasElement) => c }));

import { pictureFormat } from '../src/ui/picture-dialog';
import { chooseReferences } from '../src/ui/references-dialog';
import { newDocument } from '../src/document/document';
import { DocFile } from '../src/document/doc-file';
import { DocPanel, type DocPanelHost } from '../src/ui/doc-panel';
import { MasterPanel } from '../src/ui/master-panel';
import { Deck } from '../src/deck/deck';
import { Doc, type Caption } from '../src/model';
import { RefsBox } from '../src/ui/refs-box';
import { FontBox } from '../src/ui/font-box';
import { CITE_PRESETS } from '../src/document/cite-styles';

beforeAll(() => {
  (HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
  (HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
  // jsdom has no canvas: every drawing call does nothing
  HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => undefined, set: () => true })) as never;
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('Document ▸ Picture Format proportions on a stretched picture', () => {
  it('gives the picture the proportions chosen when its crop needs no change', async () => {
    document.body.replaceChildren();
    // shown square, though the picture itself is twice as wide as it is tall
    const got = pictureFormat({ src: 'picture.png', w: 200, h: 200 });
    const d = document.querySelector<HTMLDialogElement>('dialog')!;
    loaded({ naturalWidth: 400, naturalHeight: 200 });
    await tick();
    const row = [...d.querySelectorAll<HTMLElement>('.md-row')].find((r) => r.textContent!.startsWith('Crop to proportions'))!;
    const ratio = row.querySelector('select')!;
    ratio.value = 'own'; // Whole picture: 2 to 1, no crop
    ratio.dispatchEvent(new Event('change', { bubbles: true }));
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    const r = (await got)!;
    expect(r.crop).toBeUndefined();
    expect(r.aspect).toBe(2);
  });
});

describe('Document ▸ Insert Citation with no references', () => {
  it('says only "No references." with how to add one behind an "i"', () => {
    document.body.replaceChildren();
    void chooseReferences(newDocument(), [], async () => null);
    const d = document.querySelector<HTMLDialogElement>('dialog.cite-pick')!;
    const p = [...d.querySelectorAll<HTMLElement>('p.muted')].find((x) => x.textContent!.startsWith('No references'))!;
    const tip = p.querySelector<HTMLElement>('.info-icon');
    expect(tip?.dataset.tip).toContain('Manage References');
    expect(p.textContent!.replace(tip?.textContent ?? '', '')).toBe('No references.');
  });

  it('hides the "i" once there are references', () => {
    document.body.replaceChildren();
    const t = { ...newDocument(), references: [{ id: 'r1', type: 'article', authors: ['Researcher, A.'], title: 'An example', journal: 'Example Journal', year: '2020', volume: '', issue: '', pages: '', doi: '' }] };
    void chooseReferences(t as never, [], async () => null);
    const d = document.querySelector<HTMLDialogElement>('dialog.cite-pick')!;
    const tip = [...d.querySelectorAll<HTMLElement>('p.muted .info-icon')].find((x) => x.dataset.tip?.includes('Manage References'))!;
    expect(tip.hidden).toBe(true);
    // (its own display would keep it showing: a rule hides an "i" that is hidden)
    const css = readFileSync(join(__dirname, '..', 'src/app.css'), 'utf8');
    expect(css).toContain(':is(.info-icon, .info-i)[hidden], .has-info > .info-icon[hidden] { display: none; }');
  });
});

describe('Document ▸ a refused value in the side panel', () => {
  it('is replaced by the page setting after Enter', () => {
    document.body.replaceChildren();
    const f = new DocFile(newDocument());
    const host = { file: () => f, picked: () => null, focus: () => {}, run: () => false } as unknown as DocPanelHost;
    const body = document.createElement('div');
    document.body.append(body);
    const panel = new DocPanel(body, host);
    panel.update();
    // the Page Setup box's Top margin (1 inch on a new document)
    const field = [...document.querySelectorAll<HTMLLabelElement>('label')].find((l) => l.textContent!.startsWith('Top margin'))!.querySelector('input')!;
    const was = field.value;
    expect(was).toBe('1');
    field.focus();
    field.value = '-2';
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(f.t.page.top).toBe(72);
    expect(field.value).toBe(was);
  });
});

describe('Slides ▸ a refused value in the Slide Master panel', () => {
  it('is replaced by the master setting', () => {
    document.body.replaceChildren();
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.openMasterView();
    const el = document.createElement('div');
    document.body.append(el);
    let picked: Caption[] = [];
    const panel = new MasterPanel(el, { deck: () => d, doc: () => d.host, picked: () => picked, finishTyping: () => undefined, pickPicture: async () => null });
    d.go(0);
    panel.refresh();
    const sub = el.querySelector<HTMLInputElement>('input[aria-label="Subtitle size"]')!;
    const was = sub.value;
    sub.focus();
    sub.value = '0';
    sub.dispatchEvent(new Event('change'));
    expect(sub.value).toBe(was);
    // (nor one past the box's own limits, or too large to be a number)
    for (const v of ['500', '1e400']) {
      sub.value = v;
      sub.dispatchEvent(new Event('change'));
      expect(sub.value).toBe(was);
    }
    // the title placeholder's font Size
    picked = [[...d.host.captions.values()].find((c) => c.ph === 'title')!];
    panel.refresh();
    const size = el.querySelector<HTMLInputElement>('input[aria-label="Size"]')!;
    const font = size.value;
    size.focus();
    size.value = '1e400';
    size.dispatchEvent(new Event('change'));
    expect(size.value).toBe(font);
    // (a value taken as typed stays as typed, not rounded)
    size.value = '19.25';
    size.dispatchEvent(new Event('change'));
    expect(size.value).toBe('19.25');
  });
});

describe('SI Project ▸ the References page with no references', () => {
  it('says only "No references." with how to add one behind an "i"', async () => {
    const { SiMode } = await import('../src/ui/si-mode');
    const out = document.createElement('div');
    const me = { project: { references: [], referenceUses: async () => new Map() }, refPicked: null };
    (SiMode.prototype as unknown as { referencesPage(this: unknown, out: HTMLElement): void }).referencesPage.call(me, out);
    const p = [...out.querySelectorAll<HTMLElement>('p')].find((x) => x.textContent!.startsWith('No references'))!;
    const tip = p.querySelector<HTMLElement>('.info-icon');
    expect(tip?.dataset.tip).toContain('Add by DOI');
    expect(p.textContent!.replace(tip?.textContent ?? '', '')).toBe('No references.');
  });
});

describe('Slides ▸ the References box on a slide with no references', () => {
  it('says only "No references." with how to add one behind an "i"', () => {
    document.body.replaceChildren();
    const box = new RefsBox({
      state: () => ({ list: [], ticked: [], cited: new Set(), style: 'acs', format: CITE_PRESETS.acs.format }),
      library: () => [], tick: () => {}, cite: () => {}, setStyle: () => {}, addFromLibrary: () => {}, addWithZotero: () => {}, look: () => {},
    });
    box.open({ left: 10, top: 300, bottom: 340, width: 200 });
    const none = document.querySelector<HTMLElement>('.refs-box .rfb-none')!;
    const tip = none.querySelector<HTMLElement>('.info-icon');
    expect(tip?.dataset.tip).toContain('Add from Library');
    expect(none.textContent!.replace(tip?.textContent ?? '', '')).toBe('No references.');
    box.close();
  });
});

describe('Document and Slides ▸ a blank number in the Font box', () => {
  it('shows the text\'s own value again', () => {
    document.body.replaceChildren();
    const fb = new FontBox({ look: () => ({ spacing: 2 }), apply: () => {}, changeCase: () => {} });
    fb.toggle(null);
    const spacing = document.querySelector<HTMLInputElement>('.fb-font input[type=number]')!;
    expect(spacing.value).toBe('2');
    spacing.focus();
    spacing.value = '';
    spacing.dispatchEvent(new Event('change'));
    expect(spacing.value).toBe('2');
    fb.close();
  });
});
