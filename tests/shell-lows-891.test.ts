// @vitest-environment jsdom
//
// Batch 891, the app shell's low-severity fixes: minus signs in the Knowledge Base, a percent in
// Preflight, wording in the desktop app's messages and the wording check that now reads them, the
// Fixed Angles message, AI Model after a key is removed, the text box's touch pad, combo drop-downs
// in windows, the Diagram window's preview, Find in Files, the Font box, the Canvas ribbon, the
// File Types page, file: links and the Layers panel.
//
// Every drawing and table here is built in the test.

import { afterEach, describe, expect, it, vi } from 'vitest';
import * as kb from '../src/ui/knowledge-base';
import { SOLVENTS_TABLE } from '../src/kb/solvents';
import { journalById, preflight } from '../src/preflight';
import * as lint from '../scripts/lint-ui-text.mjs';
import * as askModule from '../src/ui/ask';
import * as ai from '../src/ai/link';
import { aiSettingsDialog } from '../src/ui/ai-settings';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import { makeCombo } from '../src/ui/combo';
import { colourButton } from '../src/ui/colour-picker';
import { askDiagram } from '../src/ui/diagram-dialog';
import { newDiagram, renderDiagramDoc, type DiagramData } from '../src/design/diagrams';
import { recordPicture, pictureSvg } from '../src/render/picture';
import { FindInFilesWindow, type FindInFilesHost } from '../src/ui/find-in-files';
import { FontBox } from '../src/ui/font-box';
import { CANVAS_TABS, buttonsOf, type RibbonCmd } from '../src/ui/canvas-ribbon';
import { keyBoard } from '../src/ui/key-board';
import { FILE_TYPES, fileTypesPage, type FileTypesHost } from '../src/ui/file-types-page';
import { describeLink, filePath } from '../src/links';
import { setLinkHost, wholePath } from '../src/ui/links-ui';
import { LayersPanel } from '../src/ui/layers-panel';
import { Doc, type Contents } from '../src/model';

const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
proto.showModal = proto.show = function (this: HTMLDialogElement) { this.open = true; };
proto.close = function (this: HTMLDialogElement) { if (!this.open) return; this.open = false; this.dispatchEvent(new Event('close')); };
HTMLElement.prototype.scrollIntoView ??= () => {};

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('Knowledge Base ▸ negative values kept as text', () => {
  it('shows a minus sign for a negative melting point, Hammett constant or pKa stored as text', () => {
    const minusSigns = (kb as unknown as { minusSigns: (t: string) => string }).minusSigns;
    expect(minusSigns('-94.3')).toBe('−94.3');
    expect(minusSigns('-0.17')).toBe('−0.17');
    expect(minusSigns('~-2')).toBe('~−2');
    expect(minusSigns('-5 to -3')).toBe('−5 to −3');
    // (a CAS RN, a range and a name keep their hyphens)
    expect(minusSigns('865-49-6')).toBe('865-49-6');
    expect(minusSigns('10-20')).toBe('10-20');
    expect(minusSigns('Chloroform-d')).toBe('Chloroform-d');
    // the built-in solvents table keeps its melting points as text, some of them negative
    const negative = SOLVENTS_TABLE.rows.map((r) => r.mp).filter((v): v is string => typeof v === 'string' && v.startsWith('-'));
    expect(negative.length).toBeGreaterThan(0);
    for (const v of negative) expect(minusSigns(v).startsWith('−'), v).toBe(true);
  });

  it('also after ≈, ≤ or ≥, after a word such as "ca.", and in an exponent', () => {
    const minusSigns = (kb as unknown as { minusSigns: (t: string) => string }).minusSigns;
    expect(minusSigns('≈-2')).toBe('≈−2');
    expect(minusSigns('≤-1.5')).toBe('≤−1.5');
    expect(minusSigns('≥ -3')).toBe('≥ −3');
    expect(minusSigns('ca. -40')).toBe('ca. −40');
    expect(minusSigns('-1.2e-5')).toBe('−1.2e−5');
    // (a range, a CAS RN and an enantiomer's name keep their hyphens)
    expect(minusSigns('5-10')).toBe('5-10');
    expect(minusSigns('64-17-5')).toBe('64-17-5');
    expect(minusSigns('(-)-menthol')).toBe('(-)-menthol');
  });
});

describe('Preflight ▸ the width line', () => {
  it('writes the printed size as a percent with no space before the sign', () => {
    const r = preflight([], { x1: 0, y1: 0, x2: 100, y2: 50 }, journalById('acs')!, 'single', 'fill');
    const width = r.issues.find((i) => i.rule === 'width')!;
    expect(width.title).toMatch(/printed at \d+%\)/);
    expect(width.title).not.toContain(' %');
  });
});

describe('the wording check ▸ menu paths and the desktop app', () => {
  it('finds a menu path written with ">" instead of ▸ (S70)', () => {
    const found = lint.checkText('Add one in Edit > Settings > AI Model.').map((p: { rule: string }) => p.rule);
    expect(found).toContain('S70');
    expect(lint.checkText('Add one in Edit ▸ Settings ▸ AI and Online.')).toEqual([]);
    expect(lint.checkText('Turn it on in Chemistry > Stereo Labels.').map((p: { rule: string }) => p.rule)).toContain('S70');
    expect(lint.checkText('See References > Bibliography.').map((p: { rule: string }) => p.rule)).toContain('S70');
  });

  it("reads the desktop app's Rust messages, outside comments and tests", () => {
    const rsStrings = (lint as unknown as { rsStrings?: (s: string) => { text: string; line: number }[] }).rsStrings;
    expect(typeof rsStrings).toBe('function');
    const src = [
      '// "Cancelled." in a comment is not read',
      'fn f() -> Result<(), String> {',
      '    let c = \'"\';',
      '    let path = r"C:\\Users\\jdoe\\colour";',
      '    Err("Cancelled.".into())',
      '}',
      'fn g() -> String { format!("xtb finished without an optimised geometry: {}", 1) }',
      '#[cfg(test)]',
      'mod tests { const T: &str = "Organised test text"; fn t() { let _ = "Another organised line"; } }',
      'const B: &[u8] = br"C:\\colour\\"; const H: &str = r#"a "colour" here"#;',
      'fn h() -> &\'static str { "Analysed after the tests" }',
    ].join('\n');
    const got = rsStrings!(src);
    expect(got.map((s) => s.text)).toEqual(['Cancelled.', 'xtb finished without an optimised geometry: {}', 'Analysed after the tests']);
    expect(got.map((s) => s.line)).toEqual([5, 7, 11]);
    expect(got.flatMap((s) => lint.checkText(s.text).map((p: { found: string }) => p.found))).toEqual(['Cancelled', 'optimised', 'Analysed']);
    expect(lint.uiFiles()).toContain('src-tauri/src/ai.rs');
  });
});

describe('Settings ▸ keyboard shortcut chooser', () => {
  it('keeps the text typed in its search box out of the page, and still binds it', () => {
    const bound: [string, string, string | null][] = [];
    const kb = keyBoard({ mac: false, bind: (ctx, chord, action) => { bound.push([ctx, chord, action]); } });
    document.body.append(kb);
    const ctx = kb.querySelector<HTMLSelectElement>('.kb-bar select')!;
    ctx.value = 'atom';
    ctx.dispatchEvent(new Event('change', { bubbles: true }));
    kb.querySelector<HTMLButtonElement>('.kb-key[data-chord="q"]')!.click();
    const search = kb.querySelector<HTMLInputElement>('.kb-remap-search')!;
    const typed = 'OTBS';
    search.value = typed;
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const custom = kb.querySelector<HTMLButtonElement>('.kb-remap-item.kb-remap-custom')!;
    expect(custom).not.toBeNull();
    expect(kb.querySelector('[data-action]')).toBeNull();
    expect([...kb.querySelectorAll('*')].some((el) => [...el.attributes].some((a) => a.value.includes(`label ${typed}`)))).toBe(false);
    custom.click();
    expect(bound.at(-1)).toEqual(['atom', 'q', `label ${typed}`]);
  });
});

describe('Canvas ▸ Fixed Angles message', () => {
  it('names the angle increment chosen in Settings', async () => {
    // (the module is new with this fix: a static import would stop this whole file loading on the
    // code before it, so it is imported here by a name the build doesn't follow, and only this test fails there)
    const where = '../src/ui/fixed-options';
    const { fixedOptionText } = await import(/* @vite-ignore */ where) as typeof import('../src/ui/fixed-options');
    expect(fixedOptionText('fixedAngles', true, 30)).toContain('30° steps');
    expect(fixedOptionText('fixedAngles', true, 10)).toContain('10° steps');
    expect(fixedOptionText('fixedAngles', true, 15)).toContain('15° steps');
  });
});

describe('AI Model ▸ removing the saved key', () => {
  it('removes it without testing the service, so it never says the test did not work', async () => {
    const notes: string[] = [];
    let shown = 0;
    vi.spyOn(askModule, 'ask').mockImplementation((async (_title: string, fields: unknown[], o?: { note?: string }) => {
      if (!fields.length) { notes.push(o?.note ?? ''); return true; }
      // (the window once with Remove ticked; shown again, it is canceled, so this ends either way)
      return shown++ ? null : { provider: 'anthropic', key: '', model: '', base: '', localOnly: 'false', remember: 'false', look: 'bar', sendDocument: 'false', forget: 'true' };
    }) as never);
    vi.spyOn(ai, 'hasAiKey').mockResolvedValue(true);
    const setKey = vi.spyOn(ai, 'setAiKey').mockResolvedValue(undefined as never);
    const models = vi.spyOn(ai, 'aiModels').mockResolvedValue([]);
    const asked = vi.spyOn(ai, 'aiAsk').mockRejectedValue(new Error('No API key'));
    await aiSettingsDialog({ ...ai.DEFAULT_AI, provider: 'anthropic' }, () => {});
    expect(setKey).toHaveBeenCalledTimes(1);
    expect(setKey.mock.calls[0][1]).toBe('');
    expect(models).not.toHaveBeenCalled();
    expect(asked).not.toHaveBeenCalled();
    expect(notes.join('\n')).not.toContain('the test did not work');
    expect(notes.join('\n')).toContain('The saved key was removed.');
  });

  /** The settings shown once with `form` (the window shown again is canceled), with the service answering. */
  const saveOnce = async (now: ai.AiPrefs, form: Record<string, string>, extras?: Parameters<typeof aiSettingsDialog>[2]) => {
    const notes: string[] = [];
    let shown = 0;
    vi.spyOn(askModule, 'ask').mockImplementation((async (_title: string, fields: unknown[], o?: { note?: string }) => {
      if (!fields.length) { notes.push(o?.note ?? ''); return true; }
      return shown++ ? null : { key: '', model: '', base: '', localOnly: 'false', remember: 'false', look: 'bar', sendDocument: 'false', forget: 'false', ...form };
    }) as never);
    vi.spyOn(ai, 'hasAiKey').mockResolvedValue(true);
    vi.spyOn(ai, 'setAiKey').mockResolvedValue(undefined as never);
    vi.spyOn(ai, 'rememberAiKey').mockResolvedValue(undefined as never);
    const models = vi.spyOn(ai, 'aiModels').mockResolvedValue(['local-model']);
    const asked = vi.spyOn(ai, 'aiAsk').mockResolvedValue({ text: 'OK' } as never);
    await aiSettingsDialog(now, () => {}, extras);
    return { notes, models, asked };
  };

  it('still tests a service on this computer (Other), which needs no key', async () => {
    const local: ai.AiPrefs = { ...ai.DEFAULT_AI, provider: 'compatible', model: 'local-model', base: 'http://localhost:11434/v1' };
    const { notes, models } = await saveOnce(local, { provider: 'compatible', model: 'local-model', base: 'http://localhost:11434/v1', forget: 'true' });
    expect(models).toHaveBeenCalled();
    expect(notes.join('\n')).toContain('Linked');
  });

  it('asks no AI service when only the PubChem or Live Link boxes changed', async () => {
    const now: ai.AiPrefs = { ...ai.DEFAULT_AI, provider: 'anthropic' };
    const extras = { pubchem: true, setPubchem: vi.fn(), live: { on: false, allowed: [], apply: vi.fn(async () => {}) } };
    const { models, asked } = await saveOnce(now, { provider: 'anthropic', model: now.model, pubchem: 'false', liveOn: 'true' }, extras);
    expect(extras.setPubchem).toHaveBeenCalledWith(false);
    expect(extras.live.apply).toHaveBeenCalledWith(true, []);
    expect(models).not.toHaveBeenCalled();
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('a text box being typed in ▸ the touch-mode pad over it', () => {
  it('passes a right-click and the mouse wheel on to the drawing under it', () => {
    const host = document.createElement('div');
    const under = document.createElement('canvas');
    document.body.append(under, host);
    const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: () => {} };
    const ed = new CaptionEditor(h, { x: 0, y: 0 }, { runs: [{ text: 'ab' }] }, {}, () => {});
    const ta = host.querySelector('textarea')!;
    ta.classList.add('scribble-pad');
    const doc = document as unknown as { elementsFromPoint?: (x: number, y: number) => Element[] };
    const had = doc.elementsFromPoint;
    doc.elementsFromPoint = () => [ta, under];
    try {
      const got: string[] = [];
      under.addEventListener('contextmenu', (e) => got.push(`${e.type} ${(e as MouseEvent).clientX}`));
      under.addEventListener('wheel', (e) => got.push(`${e.type} ${(e as WheelEvent).deltaY}`));
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 8, button: 2 });
      ta.dispatchEvent(menu);
      const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 12, clientY: 8, deltaY: -100 });
      ta.dispatchEvent(wheel);
      expect(got).toEqual(['contextmenu 12', 'wheel -100']);
      expect(menu.defaultPrevented).toBe(true);
      expect(wheel.defaultPrevented).toBe(true);
    } finally {
      if (had) doc.elementsFromPoint = had; else delete doc.elementsFromPoint;
      ed.finish();
    }
  });
});

describe('a drop-down list in a window ▸ Esc', () => {
  it('closes only the list, not the window it is in', async () => {
    const d = document.createElement('dialog');
    const dl = document.createElement('datalist');
    dl.id = 'models-891';
    dl.append(new Option('model-a'), new Option('model-b'));
    const input = document.createElement('input');
    input.setAttribute('list', 'models-891');
    d.append(input, dl);
    document.body.append(d);
    d.showModal();
    makeCombo(input);
    input.focus();
    await tick();
    expect(document.querySelector('.combo-list:not([hidden])')).not.toBeNull();
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    input.dispatchEvent(esc);
    // (the browser's dialog cancel, which would close the window, follows only an Esc not prevented)
    expect(esc.defaultPrevented).toBe(true);
  });
  it('closes only the color palette, not the window it is in', () => {
    const d = document.createElement('dialog');
    const button = colourButton(new Doc(), '#FF0000', () => {});
    d.append(button);
    document.body.append(d);
    d.showModal();
    button.click();
    const pop = d.querySelector<HTMLElement>('.colour-pop')!;
    expect(pop).not.toBeNull();
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    (pop.querySelector('button') ?? pop).dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(d.querySelector('.colour-pop')).toBeNull();
    d.remove();
  });
});

describe('Diagram window ▸ a click on the preview', () => {
  const renderPreview = (d: DiagramData, structures?: Record<string, Contents>) => {
    const pic = recordPicture(renderDiagramDoc(d, structures), 2);
    return pic ? pictureSvg(pic) : '';
  };
  it('goes to the card of the shape clicked when a card before it is blank', async () => {
    const pending = askDiagram(newDiagram('process', 'Mix\nHeat\nQuench'), { preview: renderPreview, scale: 1 });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    // a blank card, added at the end and dragged to the top
    dlg.querySelector<HTMLButtonElement>('[data-act="add-row"]')!.click();
    const cards = () => [...dlg.querySelectorAll<HTMLElement>('.dg-card')];
    expect(cards()).toHaveLength(4);
    cards()[3].querySelector('.dg-grip')!.dispatchEvent(new Event('dragstart', { bubbles: true }));
    cards()[0].dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    await tick(200);
    const boxes = () => [...dlg.querySelectorAll<HTMLElement>('.dg-row')];
    expect(boxes().map((b) => b.textContent)).toEqual(['', 'Mix', 'Heat', 'Quench']);
    // the first shape drawn is Mix, the diagram's first line
    const hit = dlg.querySelector<Element>('.dg-preview [data-item="0"]')!;
    expect(hit).not.toBeNull();
    hit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(document.activeElement).toBe(boxes()[1]);
    dlg.querySelector<HTMLButtonElement>('[data-act="cancel"]')!.click();
    dlg.close();
    await pending;
  });
});

describe('Find Structure in Files ▸ a compound with a long name', () => {
  it('reads the structure without its name after the box was edited', async () => {
    const toSmiles = vi.fn(async (t: string) => t);
    const host: FindInFilesHost = {
      flash: () => {}, pickFolder: async () => '/f',
      listFolder: async () => ({ files: [], complete: true }),
      selected: async () => 'nothing selected', toSmiles,
      deps: { read: async () => new Uint8Array(), found: async () => [], smiles: async (m) => m, contains: async (_q, s) => s.map(() => false) },
      index: { read: async () => ({ version: 1, files: {} }) as never, write: async () => {} },
      open: async () => {}, lastFolder: { get: () => '/f', set: () => {} },
    };
    const w = new FindInFilesWindow(host);
    await w.open({ smiles: 'c1ccccc1', label: 'Compound 4 (crude)' });
    const q = document.querySelector<HTMLInputElement>('input[aria-label=Structure]')!;
    expect(q.value).toBe('Compound 4 (crude): c1ccccc1');
    q.value = 'Compound 4 (crude): c1ccccc1C';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    await w.search();
    expect(toSmiles).toHaveBeenCalledWith('c1ccccc1C');
  });

  it('reads the structure without its name when the name was edited too', async () => {
    // (a structure reader that knows only SMILES: anything with a space in it is not one)
    const toSmiles = vi.fn(async (t: string) => (/\s/.test(t) ? { error: `"${t}" is not a structure.` } : t));
    const host: FindInFilesHost = {
      flash: () => {}, pickFolder: async () => '/f',
      listFolder: async () => ({ files: [], complete: true }),
      selected: async () => 'nothing selected', toSmiles,
      deps: { read: async () => new Uint8Array(), found: async () => [], smiles: async (m) => m, contains: async (_q, s) => s.map(() => false) },
      index: { read: async () => ({ version: 1, files: {} }) as never, write: async () => {} },
      open: async () => {}, lastFolder: { get: () => '/f', set: () => {} },
    };
    const w = new FindInFilesWindow(host);
    await w.open({ smiles: 'c1ccccc1C', label: 'Compound 4 (crude)' });
    const q = document.querySelector<HTMLInputElement>('input[aria-label=Structure]')!;
    q.value = 'Compound 5 (crude): c1ccccc1';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    await w.search();
    expect(toSmiles).toHaveBeenCalledWith('c1ccccc1');
    expect(await toSmiles.mock.results.at(-1)!.value).toBe('c1ccccc1');
  });
});

describe('Font box ▸ a number past its limits', () => {
  it('shows the number applied in the box being typed in', () => {
    const apply = vi.fn();
    const box = new FontBox({ look: () => ({}), apply, changeCase: () => {} });
    box.toggle(null);
    const spacing = document.querySelector<HTMLInputElement>('.fb-font input[type="number"]')!;
    spacing.focus();
    spacing.value = '500';
    spacing.dispatchEvent(new Event('change'));
    expect(apply).toHaveBeenLastCalledWith({ spacing: 100 });
    expect(spacing.value).toBe('100');
  });
});

describe('Canvas ribbon ▸ command names', () => {
  it('names R/S Preview apart from Stereo Labels', () => {
    const all = CANVAS_TABS.flatMap((t) => t.groups.flatMap((g) => buttonsOf(g))).filter((b): b is RibbonCmd => 'cmd' in b);
    const label = (cmd: string) => all.find((b) => b.cmd === cmd)!.label;
    expect(label('show-stereo')).toBe('R/S Preview');
    expect(label('stereo-labels')).toBe('Stereo Labels');
  });
});

describe('File Types and Explorer Integration on macOS and Linux', () => {
  for (const platform of ['mac', 'linux'] as const) {
    it(`lists every file type offered, SI projects included (${platform})`, async () => {
      const host: FileTypesHost = {
        platform, get: async () => [], set: async () => {}, openDefaults: async () => {},
        objects: { get: async () => false, set: async () => {} }, figures: { get: () => false, set: () => {} }, flash: () => {},
      };
      await fileTypesPage(host);
      // (the File Types help is behind the "i" beside its heading)
      const d = document.querySelector<HTMLDialogElement>('dialog.file-types')!;
      const text = [...d.querySelectorAll<HTMLElement>('.info-icon')].map((i) => i.dataset.tip ?? '').join('\n');
      expect(text).toContain('Open With');
      for (const t of FILE_TYPES) expect(text, t.ext).toContain(`.${t.ext}`);
    });
  }
});

describe('links ▸ file: with one slash', () => {
  it('is a path on this computer, as file:/// is', () => {
    expect(filePath('file:/home/jdoe/Example%20Lab/a.pdf')).toBe('/home/jdoe/Example Lab/a.pdf');
    expect(filePath('file:/C:/Users/jdoe/a.pdf')).toBe('C:/Users/jdoe/a.pdf');
    expect(filePath('file:///home/jdoe/a.pdf')).toBe('/home/jdoe/a.pdf');
    expect(describeLink('file:/home/jdoe/a.pdf')).toBe('/home/jdoe/a.pdf');
  });

  it('keeps a network path a network path, whichever way it is written', () => {
    expect(filePath('file://srv/share/a.pdf')).toBe('//srv/share/a.pdf');
    expect(filePath('file:////srv/share/a.pdf')).toBe('//srv/share/a.pdf');
    expect(filePath('file:\\\\srv\\share\\a.pdf')).toBe('\\\\srv\\share\\a.pdf');
    expect(filePath('file:/\\\\srv\\share\\a.pdf')).toBe('\\\\srv\\share\\a.pdf');
    expect(filePath('file://localhost/home/jdoe/a.pdf')).toBe('/home/jdoe/a.pdf');
    expect(describeLink('file://srv/share/a.pdf')).toBe('//srv/share/a.pdf');
  });

  it('reads file: with no slash: a drive path as it is, a name as beside the file', () => {
    expect(filePath('file:C:/Users/jdoe/a.pdf')).toBe('C:/Users/jdoe/a.pdf');
    expect(filePath('file:a.pdf')).toBe('a.pdf');
    expect(describeLink('file:C:/Users/jdoe/a.pdf')).toBe('C:/Users/jdoe/a.pdf');
  });

  it('opens each beside the file only when it was written beside the file', () => {
    setLinkHost({ goTo: () => false, flash: () => {}, folder: () => '/home/jdoe/Example Lab' });
    try {
      expect(wholePath(filePath('file://srv/share/a.pdf'))).toBe('//srv/share/a.pdf');
      expect(wholePath(filePath('file:\\\\srv\\share\\a.pdf'))).toBe('\\\\srv\\share\\a.pdf');
      expect(wholePath(filePath('file:C:/Users/jdoe/a.pdf'))).toBe('C:/Users/jdoe/a.pdf');
      expect(wholePath(filePath('file:/home/jdoe/a.pdf'))).toBe('/home/jdoe/a.pdf');
      expect(wholePath(filePath('file:a.pdf'))).toBe('/home/jdoe/Example Lab/a.pdf');
    } finally {
      setLinkHost({ goTo: () => false, flash: () => {} });
    }
  });
});

describe('Layers ▸ a rename finished after the panel shows another drawing', () => {
  it('names nothing in the drawing now showing', () => {
    const rectIn = (doc: Doc) => doc.edit('Rect', () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, color: '#000000' }).id);
    const a = new Doc(), b = new Doc();
    const idA = rectIn(a), idB = rectIn(b);
    let current = a;
    const section = document.createElement('section');
    document.body.append(section);
    const panel = new LayersPanel(section, { select: () => {}, selected: () => [], edit: (label, f) => current.edit(label, f) });
    panel.show(a);
    section.querySelector<HTMLElement>(`.layer[data-id="${idA}"] .layer-name`)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = section.querySelector<HTMLInputElement>('input.layer-rename')!;
    input.value = 'Renamed';
    // a tab switched from the keyboard: the panel shows the other drawing before the box loses the focus
    current = b;
    panel.show(b);
    input.dispatchEvent(new FocusEvent('blur'));
    expect(b.shapes.get(idB)!.name).toBeUndefined();
    expect(a.shapes.get(idA)!.name).toBeUndefined();
    expect(section.querySelector('input.layer-rename')).toBeNull();
  });

  const rect = (doc: Doc) => doc.edit('Rect', () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, color: '#000000' }).id);
  /** A panel showing `doc` with the name of shape `id` being typed as "Renamed". */
  const typing = (doc: Doc, id: number) => {
    const section = document.createElement('section');
    document.body.append(section);
    const panel = new LayersPanel(section, { select: () => {}, selected: () => [], edit: (label, f) => doc.edit(label, f) });
    panel.show(doc, true);
    section.querySelector<HTMLElement>(`.layer[data-id="${id}"] .layer-name`)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = section.querySelector<HTMLInputElement>('input.layer-rename')!;
    input.value = 'Renamed';
    return { panel, input };
  };

  it('keeps the name when the panel is only shown again for the same drawing', () => {
    const doc = new Doc();
    const id = rect(doc);
    const { panel, input } = typing(doc, id);
    panel.show(doc, true);
    input.dispatchEvent(new FocusEvent('blur'));
    expect(doc.shapes.get(id)!.name).toBe('Renamed');
  });

  it('names nothing when another slide is swapped into the same drawing', () => {
    const doc = new Doc(), slide2 = new Doc();
    const id = rect(doc);
    // (the other slide's rectangle has the same id, as each slide's drawing counts from the start)
    const id2 = rect(slide2);
    expect(id2).toBe(id);
    const { input } = typing(doc, id);
    doc.swap(slide2);
    input.dispatchEvent(new FocusEvent('blur'));
    expect(doc.shapes.get(id)!.name).toBeUndefined();
    expect(slide2.shapes.get(id)!.name).toBeUndefined();
  });

  it('names nothing when the object was deleted meanwhile', () => {
    const doc = new Doc();
    const id = rect(doc);
    const { input } = typing(doc, id);
    doc.edit('Delete', () => doc.removeShape(id));
    let thrown: unknown = null;
    try { input.dispatchEvent(new FocusEvent('blur')); } catch (e) { thrown = e; }
    expect(thrown).toBeNull();
    expect(doc.shapes.has(id)).toBe(false);
    expect(doc.undoLabel).toBe('Delete');
  });
});
