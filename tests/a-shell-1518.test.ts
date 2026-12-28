// @vitest-environment jsdom
//
// Window and focus fixes (coordinators #1518, #1525): pop-ups below the window's edge, a click lost
// to a window drawn again under it, text boxes in hidden panes, and closing handlers that read
// fields already taken out.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as ai from '../src/ai/link';
import * as askModule from '../src/ui/ask';
import { aiSettingsDialog } from '../src/ui/ai-settings';
import { colourButton } from '../src/ui/colour-picker';
import { getPalettes, paletteRows, renderPaletteEditor, setPalettes, useDrawingColours } from '../src/ui/palette-ui';
import { PALETTE_MAX } from '../src/palettes';
import { FeedbackDialog } from '../src/ui/feedback-dialog';
import { keyBoard, rowAction } from '../src/ui/key-board';
import { askLink } from '../src/ui/links-ui';
import { RibbonEditor } from '../src/ui/ribbon-editor';
import { RibbonLive } from '../src/ui/ribbon-live';
import { readRibbons } from '../src/ui/ribbon-custom';
import { Doc } from '../src/model';

const tick = () => new Promise((r) => setTimeout(r, 0));

beforeAll(async () => {
  const proto = HTMLDialogElement.prototype;
  proto.showModal = proto.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  Element.prototype.scrollIntoView ??= () => {};
  (globalThis as { CSS?: unknown }).CSS ??= { escape: (s: string) => s };
  (await import('../src/ui/modal-guard')).installModalGuard();
});
afterEach(() => {
  for (const d of document.querySelectorAll('dialog')) d.close();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  setPalettes([]);
});

const change = (el: HTMLInputElement | HTMLSelectElement, v: string) => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('pop-ups near the bottom of the window', () => {
  it('the Style panel’s color menu opens above a button low in the window', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(260);
    const b = colourButton(new Doc(), '#ff0000', () => {});
    document.body.append(b);
    b.getBoundingClientRect = () => new DOMRect(100, innerHeight - 50, 80, 24);
    b.click();
    const top = parseFloat(document.querySelector<HTMLElement>('.colour-pop')!.style.top);
    expect(top + 260).toBeLessThanOrEqual(innerHeight - 50);
    b.click();
  });
});

describe('the shapes and icons menu', () => {
  it('goes above its button once the icons have loaded and it no longer fits below', async () => {
    const { ShapeMenu } = await import('../src/ui/shape-menu');
    const { iconsLoaded, setIconData } = await import('../src/design/icons');
    expect(iconsLoaded()).toBe(false);
    let h = 60;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => h);
    const b = document.createElement('button');
    document.body.append(b);
    b.getBoundingClientRect = () => new DOMRect(100, innerHeight - 124, 80, 24);
    const menu = new ShapeMenu();
    menu.show(b, 'Pick one', () => {}, 'icons');
    const top = () => parseFloat(document.querySelector<HTMLElement>('.shape-pop')!.style.top);
    expect(top()).toBe(innerHeight - 96);
    h = 400;
    setIconData({ version: '1', groups: ['Lab'], icons: [['flask', [0], '', 'M0 0h1v1z']] } as never);
    expect(top() + h).toBeLessThanOrEqual(innerHeight - 124);
    menu.hide();
  });
});

describe('the Shape Styles gallery', () => {
  it('opens above a button low in the window', async () => {
    const { showStyleGallery } = await import('../src/ui/shape-styles');
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(260);
    const b = document.createElement('button');
    b.getBoundingClientRect = () => new DOMRect(100, innerHeight - 50, 80, 24);
    showStyleGallery(b, ['#4472c4'], () => {});
    expect(parseFloat(document.querySelector<HTMLElement>('.shape-style-pop')!.style.top) + 260).toBeLessThanOrEqual(innerHeight - 50);
    document.querySelector<HTMLElement>('.sst-swatch')!.click();
  });
});

describe('a click outside that closes the plate Description menu', () => {
  it('does not close the window too', async () => {
    const d = document.createElement('dialog');
    d.innerHTML = '<h2>TLC Plate</h2><div class="plate-menu"></div>';
    d.getBoundingClientRect = () => new DOMRect(300, 100, 400, 300);
    document.body.append(d);
    d.showModal();
    // (as plate-dialog.ts: a press off the menu closes it)
    d.addEventListener('pointerdown', () => d.querySelector('.plate-menu')?.remove(), true);
    const click = () => { for (const t of ['pointerdown', 'pointerup', 'click']) d.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })); };
    click();
    await tick();
    expect(d.querySelector('.plate-menu')).toBeNull();
    expect(d.open).toBe(true);
    click();
    await tick();
    expect(d.open).toBe(false);
  });
});

describe('a full palette', () => {
  const full = () => Array.from({ length: PALETTE_MAX }, (_, i) => `#0000${(i + 16).toString(16)}`);
  it('offers no + that adds nothing, in the color menu or in Edit Palettes', () => {
    setPalettes([{ name: 'Lab', colors: full() }]);
    const rows = paletteRows('#ff0000', () => {}, () => {});
    const add = rows.querySelector<HTMLButtonElement>('.palette-add')!;
    expect(add.disabled).toBe(true);
    expect(add.title).toContain('full');
    add.click();
    expect(rows.querySelectorAll('.palette-row .colour-cell:not(.palette-add)')).toHaveLength(PALETTE_MAX);
    const box = document.createElement('div');
    renderPaletteEditor(box);
    expect(box.querySelector<HTMLInputElement>('.palette-add-colour input')!.disabled).toBe(true);
    expect(box.querySelector<HTMLInputElement>('.palette-hex')!.disabled).toBe(true);
  });
  it('one color short of full still takes one', () => {
    setPalettes([{ name: 'Lab', colors: full().slice(1) }]);
    paletteRows('#ff0000', () => {}, () => {}).querySelector<HTMLButtonElement>('.palette-add')!.click();
    expect(getPalettes()[0].colors).toHaveLength(PALETTE_MAX);
  });
  it('says how many colors had no room: several codes at once, or a drawing with more', () => {
    setPalettes([{ name: 'Lab', colors: full().slice(1) }]);
    const box = document.createElement('div');
    renderPaletteEditor(box);
    const hex = box.querySelector<HTMLInputElement>('.palette-hex')!;
    // (one already there, one that fits, one given twice, and one more)
    hex.value = `${full()[1]} #ff0000 #00ff00, #00ff00 #abcdef`;
    hex.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(getPalettes()[0].colors.at(-1)).toBe('#ff0000');
    expect(box.querySelector('[role=status]')!.textContent).toBe(`2 colors were left out: a palette holds up to ${PALETTE_MAX}.`);
    useDrawingColours(() => [...full(), '#ff0000']);
    [...box.querySelectorAll('button')].find((b) => b.textContent === 'New Palette from Drawing')!.click();
    expect(getPalettes()[1].colors).toHaveLength(PALETTE_MAX);
    expect(box.querySelector('[role=status]')!.textContent).toMatch(/^1 color was left out/);
    [...box.querySelectorAll('button')].find((b) => b.textContent === 'New Palette')!.click();
    expect(box.querySelector('[role=status]')).toBeNull();
    useDrawingColours(() => []);
  });
});

describe('Send Feedback, closed after the report went', () => {
  const setup = (relay: string) => {
    const dlg = new FeedbackDialog({
      openWebPage: () => {}, copyText: async () => {}, about: () => ({}), relay,
      send: async () => ({ number: 1, visibility: 'private' as const }),
    } as never);
    const open = () => { dlg.open('problem'); return document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!; };
    return open;
  };
  const title = (d: HTMLElement) => d.querySelector<HTMLInputElement>('input[type=text]')!;
  it('starts empty the next time, after Esc on the thank-you page', async () => {
    const open = setup('https://relay.example');
    const d = open();
    title(d).value = 'Wedge flips';
    d.querySelector('form')!.requestSubmit();
    await tick();
    expect(d.textContent).toContain('Thank you');
    d.dispatchEvent(new Event('cancel', { cancelable: true }));
    d.close();
    expect(title(open()).value).toBe('');
  });
  it('starts empty after Close when the text was too long for GitHub’s form, but keeps what is typed after that', async () => {
    const open = setup('');
    let d = open();
    title(d).value = 'Wedge flips';
    d.querySelector('textarea')!.value = 'x'.repeat(20000);
    d.querySelector('form')!.requestSubmit();
    // (what was written goes once the clipboard has it)
    await new Promise((r) => setTimeout(r));
    expect(d.open).toBe(true);
    const close = () => [...d.querySelectorAll('button')].find((b) => /^(Close|Cancel)$/.test(b.textContent!))!.click();
    close();
    d = open();
    expect(title(d).value).toBe('');
    title(d).value = 'Wedge flips';
    d.querySelector('textarea')!.value = 'x'.repeat(20000);
    d.querySelector('form')!.requestSubmit();
    await new Promise((r) => setTimeout(r));
    change(title(d), 'Another');
    close();
    d = open();
    expect(title(d).value).toBe('Another');
  });
});

describe('the shortcut chooser', () => {
  const board = (mac = false) => {
    const bind = vi.fn();
    const kb = keyBoard({ mac, bind });
    document.body.append(kb);
    return { kb, bind, key: (c: string) => [...kb.querySelectorAll<HTMLButtonElement>('.kb-key')].find((k) => k.dataset.chord === c)! };
  };
  const search = (word: string, cat?: string) => {
    const { kb, bind, key } = board();
    key('q').click();
    if (cat) kb.querySelector<HTMLButtonElement>(`.kb-cat-pill[data-cat=${cat}]`)!.click();
    const box = kb.querySelector<HTMLInputElement>('.kb-remap-search')!;
    box.value = word;
    box.dispatchEvent(new Event('input'));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    kb.remove();
    return bind.mock.calls[0]?.[2] as string;
  };
  it('Enter after a search takes the command, and a new label only when no command matches', () => {
    expect(search('wedge')).toBe('atom wedge');
    expect(search('phenyl')).toBe('atom phenyl');
    expect(search('OTBS2x')).toBe('label OTBS2x');
  });
  it('Enter binds the group typed, not a command or label its letters are in', () => {
    for (const g of ['Cy', 'Bz', 'OH', 'Ar', 'Nu', 'E', 'Me', 'Tr', 'Ph', 'iPr', 'Pr', 'CO2', 'CO2H', 'Bn', 'Al', 'OTBS']) expect(search(g), g).toBe(`label ${g}`);
    // (with a category chosen too, where the label's own row isn't listed)
    for (const g of ['Cy', 'Me']) expect(search(g, 'ring'), g).toBe(`label ${g}`);
  });
  it('Enter takes a command by its name, whole or the start of a word of it', () => {
    for (const [word, action] of [['Phenyl', 'phenyl'], ['cyclob', 'cyclobutyl'], ['carbonyl', 'carbonyl'], ['hashed', 'hash-wedge'], ['tbu', 'tbu'], ['Alkyne', 'alkyne'], ['attach', 'attach']]) expect(search(word), word).toBe(`atom ${action}`);
    expect(search('boc')).toBe('label Boc');
    // (part of a word names nothing)
    expect(search('utyl')).toBe('label utyl');
  });
  it('lists the label first when Enter takes it, and last when a command does', () => {
    const { kb, key } = board();
    key('q').click();
    const box = kb.querySelector<HTMLInputElement>('.kb-remap-search')!;
    const rows = (word: string) => { box.value = word; box.dispatchEvent(new Event('input')); return [...kb.querySelectorAll('.kb-remap-item')]; };
    const cy = rows('Cy');
    expect(rowAction(cy[0])).toBe('label Cy');
    expect(cy[0].classList.contains('kb-active')).toBe(true);
    expect(cy.length).toBeGreaterThan(1);
    expect(rowAction(rows('wedge').at(-1)!)).toBe('label wedge');
  });
  it('names keys as the rest of the window does', () => {
    const { kb, key } = board(true);
    [...kb.querySelectorAll<HTMLButtonElement>('.kb-mod')].find((b) => b.textContent!.includes('Cmd'))!.click();
    expect(key('Ctrl+Z').title).toMatch(/^⌘\+/);
    expect(key('Ctrl+Z').getAttribute('aria-label')).toMatch(/^⌘\+/);
    kb.remove();
    const pc = board();
    expect(pc.key('ArrowLeft').title).toMatch(/^←: /);
    [...pc.kb.querySelectorAll<HTMLButtonElement>('.kb-mod')].find((b) => b.textContent === 'Shift')!.click();
    expect(pc.key('A').title).toMatch(/^Shift\+A: /);
  });
});

describe('Insert Link: the Email pane', () => {
  const open = (link?: string) => {
    const got = askLink({ link, text: 'write' });
    const d = document.querySelector<HTMLDialogElement>('dialog.link-dialog')!;
    return { got, d, ok: () => d.querySelector<HTMLButtonElement>('button[type=submit]')!.click() };
  };
  it('keeps a link to several addresses when only its text changes', async () => {
    const { got, ok } = open('mailto:a@example.org,b@example.org');
    ok();
    expect(await got).toEqual({ link: 'mailto:a@example.org,b@example.org', text: 'write' });
  });
  it('a half-typed address left in the hidden pane stops nothing', async () => {
    const { got, d, ok } = open();
    d.querySelector<HTMLInputElement>('input[type=email]')!.value = 'jdoe';
    d.querySelector<HTMLInputElement>('input[placeholder^="URL"]')!.value = 'https://example.org';
    ok();
    expect(await got).toMatchObject({ link: 'https://example.org' });
  });
  it('takes no text that isn’t an address, alone or among several, and says so in the window', async () => {
    const { got, d, ok } = open('mailto:a@example.org');
    const box = d.querySelector<HTMLInputElement>('input[type=email]')!, note = d.querySelector<HTMLElement>('.link-error')!;
    for (const bad of ['', 'jdoe', 'John Doe', 'a@example.org, jdoe', 'a@example.org b@example.org', '@example.org', 'a@', ',']) {
      note.hidden = true;
      box.value = bad;
      ok();
      expect(d.isConnected, bad).toBe(true);
      expect(note.hidden, bad).toBe(false);
      expect(note.textContent).toContain('email address');
    }
    box.value = 'mailto:a@example.org , b.c+d@mail.example.org';
    ok();
    expect(await got).toMatchObject({ link: 'mailto:a@example.org,b.c+d@mail.example.org' });
  });
});

const DOC_RIBBON = '<div id="doc-ribbon" class="ribbon"><div class="rb-tabs"><button data-doc-tab="home">Home</button><button data-doc-tab="insert">Insert</button></div>'
  + '<div class="rb-panel" data-doc-panel="home"><div class="rb-group"><div class="rb-row"><button data-doc="paste">Paste</button></div><div class="rb-label">Clipboard</div></div></div>'
  + '<div class="rb-panel" data-doc-panel="insert"><div class="rb-group"><div class="rb-row"><button data-doc="table">Table</button></div><div class="rb-label">Tables</div></div></div></div>';

describe('Customize the Ribbon: the click that leaves a name box', () => {
  let prefs: Record<string, any>;
  const q = <T extends HTMLElement>(s: string) => document.querySelector<T>(`dialog.rbe ${s}`)!;
  beforeEach(() => {
    document.body.innerHTML = DOC_RIBBON;
    prefs = {};
    new RibbonEditor({ ribbons: () => readRibbons(['doc']), get: () => prefs, set: (p: object) => { prefs = p; }, menus: () => [], jiggle: () => false } as never).open('doc');
  });
  it('adds the command whose + was pressed, with the group’s new name kept', () => {
    q('[data-act=new]').click();
    const add = q<HTMLButtonElement>('.tbe-row[data-key="doc:table"] .tbe-add');
    // (the press leaves the box: its change comes before the click)
    change(q<HTMLInputElement>('[data-act=group-name]'), 'Mine');
    expect(add.isConnected).toBe(true);
    add.click();
    expect(Object.values(prefs.doc.own)).toEqual([{ title: 'Mine', items: ['doc:table'] }]);
    q('[data-act=undo]').click();
    q('[data-act=undo]').click();
    expect(q<HTMLInputElement>('[data-act=group-name]').value).toBe('My Commands');
  });
  it('a tab’s new name shows on its tile, which is still the one pressed', () => {
    const tiles = [...document.querySelectorAll<HTMLElement>('.rbe-tab')];
    change(q<HTMLInputElement>('[data-act=tab-name]'), 'Start');
    expect(tiles.every((t) => t.isConnected)).toBe(true);
    expect(tiles[0].textContent).toBe('Start');
    expect(tiles[0].title).toMatch(/^Start\. /);
    expect(q<HTMLButtonElement>('[data-act=undo]').disabled).toBe(false);
    q('[data-act=undo]').click();
    expect(document.querySelector('.rbe-tab')!.textContent).toBe('Home');
  });
});

describe('Escape while a ribbon is left in customize mode', () => {
  const start = () => {
    document.body.innerHTML = DOC_RIBBON;
    const live = new RibbonLive({ ribbons: () => readRibbons(['doc']), get: () => ({}), set: () => {}, customize: () => {}, saveText: async () => {}, openText: async () => null, flash: () => {}, menus: () => [] } as never);
    live.start('doc');
    return live;
  };
  const esc = (on: EventTarget) => { const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); on.dispatchEvent(e); return e; };
  it('reaches the page in another mode, and the customizing ends', () => {
    const live = start();
    document.getElementById('doc-ribbon')!.hidden = true;
    const heard = vi.fn();
    document.body.addEventListener('keydown', heard, { once: true });
    expect(esc(document.body).defaultPrevented).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(live.active).toBe(false);
  });
  it('still ends customizing on the ribbon showing, but not from a window over it', () => {
    const live = start();
    const d = document.createElement('dialog');
    document.body.append(d);
    d.showModal();
    expect(esc(d).defaultPrevented).toBe(false);
    expect(live.active).toBe(true);
    // (nor with the focus fallen to the page behind the window)
    expect(esc(document.body).defaultPrevented).toBe(false);
    expect(live.active).toBe(true);
    d.close();
    expect(esc(document.body).defaultPrevented).toBe(true);
    expect(live.active).toBe(false);
  });
});

describe('AI Model settings', () => {
  const claude: ai.AiPrefs = { ...ai.DEFAULT_AI, provider: 'anthropic' };
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
  const field = (label: string) => [...document.querySelectorAll('dialog.ask .ask-row, dialog.ask label')].find((n) => n.textContent!.trim().startsWith(label))!;
  const remember = () => field('Remember the key').querySelector<HTMLInputElement>('input')!;
  const service = () => field('AI service').querySelector('select')!;
  const openIt = async () => {
    vi.spyOn(ai, 'aiModels').mockResolvedValue([ai.aiModel({ ...claude, provider: 'openai' })]);
    const done = aiSettingsDialog(claude, () => {});
    await tick(); await tick();
    const save = async () => {
      document.querySelector<HTMLFormElement>('dialog.ask form')!.requestSubmit();
      await tick(); await tick();
      document.querySelector<HTMLFormElement>('dialog.ask form')?.requestSubmit();
      await done;
    };
    return { save };
  };
  it('the Remember box follows the service, so its key stays where it was', async () => {
    const gpt: ai.AiPrefs = { ...claude, provider: 'openai' };
    await ai.setAiKey(claude, 'one', false);
    await ai.setAiKey(gpt, 'two', true);
    const { save } = await openIt();
    expect(remember().checked).toBe(false);
    change(service(), 'openai');
    expect(remember().checked).toBe(true);
    await save();
    expect(ai.aiKeyRemembered(gpt)).toBe(true);
  });
  it('a box the person changed is left as they set it', async () => {
    await openIt();
    remember().click();
    change(service(), 'openai');
    expect(remember().checked).toBe(true);
  });
  const testOf = async (model: string, names: string[], answers: boolean) => {
    vi.spyOn(askModule, 'ask').mockResolvedValueOnce({ provider: 'compatible', key: '', model, base: 'http://localhost:11434/v1', localOnly: 'false', remember: 'false', look: 'bar', sendDocument: 'false', forget: 'false' }).mockResolvedValue(null);
    vi.spyOn(ai, 'aiModels').mockResolvedValue(names);
    const asked = vi.spyOn(ai, 'aiAsk');
    if (answers) asked.mockResolvedValue('OK' as never); else asked.mockRejectedValue(new Error('no such model'));
    await aiSettingsDialog({ ...ai.DEFAULT_AI, provider: 'compatible', base: 'http://localhost:11434/v1' }, () => {});
    return { note: vi.mocked(askModule.ask).mock.calls.at(-1)![2]!.note!, asked: asked.mock.calls.length };
  };
  it('takes a model typed without its tag, and one the service answers with though it isn’t listed', async () => {
    expect(await testOf('llama3.2', ['llama3.2:latest'], false)).toMatchObject({ note: expect.stringContaining('Linked'), asked: 0 });
    vi.restoreAllMocks();
    expect(await testOf('llama3.2', ['other:7b'], true)).toMatchObject({ note: expect.stringContaining('Linked'), asked: 1 });
    vi.restoreAllMocks();
    expect((await testOf('llama3.2', ['other:7b'], false)).note).toContain('doesn\'t offer a model called "llama3.2"');
  });
});
