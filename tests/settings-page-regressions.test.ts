// @vitest-environment jsdom
import { METHOD_NAMES } from '../src/chem/energy-method';
import { sampleButane } from '../src/chem/torsion-sample';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterEach, expect, it, vi } from 'vitest';
import * as ai from '../src/ai/link';
import { newmanTextSize } from '../src/design/newman';
import { DEFAULT_NEWMAN_PREFS } from '../src/design/newman-prefs';
import { STYLE_PRESETS } from '../src/drawing-styles';
import type { Editor } from '../src/editor/editor';
import { PAPER, type PageSetup } from '../src/model';
import { NUDGE_MAX, NUDGE_MIN, nudgeStep } from '../src/editor/input-prefs';
import { DEFAULT_SETTINGS } from '../src/settings';
import { aiSettingsDialog } from '../src/ui/ai-settings';
import { ask } from '../src/ui/ask';
import { showDialog } from '../src/ui/dialog-host';
import { keyBoard } from '../src/ui/key-board';
import { newmanSettings } from '../src/ui/newman-settings';
import { SettingsWindow } from '../src/ui/settings-window';
import { editDrawingStyle } from '../src/ui/style-dialog';

vi.mock('../src/ui/ask', async (original) => ({
  ...(await original<typeof import('../src/ui/ask')>()),
  ask: vi.fn(),
}));

HTMLDialogElement.prototype.show = HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
HTMLElement.prototype.scrollIntoView ??= () => {};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.mocked(ask).mockReset();
  document.body.replaceChildren();
});

// Run the settings handlers with a small host, without booting the full app in jsdom.
const main = readFileSync(`${__dirname}/../src/main.ts`, 'utf8').replace(/\r\n/g, '\n');
function shellFunction(name: string): string {
  const start = main.indexOf(`function ${name}(`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  return main.slice(main.lastIndexOf('\n', start) + 1, main.indexOf('\n}\n', start) + 2);
}

/** A Settings page's Reset Page callback, by the function that opens the page. */
function pageReset(open: string): string {
  const at = main.indexOf(`open: ${open},`);
  expect(at, open).toBeGreaterThanOrEqual(0);
  const from = main.indexOf('reset: ', at) + 'reset: '.length;
  return main.slice(from, main.indexOf(',\n  },', from));
}

function shell<T>(source: string, result: string, globals: Record<string, unknown>): T {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(globals), `${js}\nreturn ${result};`)(...Object.values(globals)) as T;
}

it('Reset Page restores all AI and Online settings, including Live Link approvals', () => {
  const before = { ...DEFAULT_SETTINGS, pubchemNames: !DEFAULT_SETTINGS.pubchemNames,
    ai: { ...ai.DEFAULT_AI, provider: 'openai' as const, assistant: !ai.DEFAULT_AI.assistant }, live: { on: true, allowed: ['Example Assistant'] } };
  const applied = vi.fn();
  shell<() => void>(shellFunction('resetSettingsKeys'), pageReset('aiAndOnlineSettings'), {
    DEFAULT_SETTINGS, currentSettings: () => before, applySettings: applied, settingsSet: () => {}, storeSettings: () => {},
  })();
  // (the Assistant is switched on in Edit ▸ Assistant, not on this page)
  expect(applied).toHaveBeenCalledWith({ ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai, assistant: before.ai.assistant } });
});

it('saves PubChem without contacting the AI provider and tests an edited model', async () => {
  const prefs: ai.AiPrefs = { ...ai.DEFAULT_AI, provider: 'compatible', model: 'example-model', base: 'http://localhost:11434/v1' };
  const answer = { provider: prefs.provider, model: prefs.model, base: prefs.base, localOnly: 'false', key: '',
    remember: 'false', look: 'bar', sendDocument: 'false', forget: 'false', pubchem: 'false' };
  const models = vi.spyOn(ai, 'aiModels').mockResolvedValue([]);
  const question = vi.spyOn(ai, 'aiAsk').mockResolvedValue('OK');
  const save = vi.fn(), setPubchem = vi.fn();
  vi.mocked(ask).mockResolvedValueOnce(answer).mockResolvedValue(null);
  await aiSettingsDialog(prefs, save, { pubchem: true, setPubchem });
  expect(setPubchem).toHaveBeenCalledWith(false);
  expect(save).toHaveBeenCalledWith(prefs);
  expect(models).not.toHaveBeenCalled();
  expect(question).not.toHaveBeenCalled();

  vi.mocked(ask).mockResolvedValueOnce({ ...answer, model: 'other-model' });
  await aiSettingsDialog(prefs, save, { pubchem: false, setPubchem });
  expect(models).toHaveBeenCalledWith({ ...prefs, model: 'other-model' });
  expect(question).toHaveBeenCalledTimes(1);
});

it('tests the AI connection again on Save after a failed test, with nothing changed', async () => {
  const prefs: ai.AiPrefs = { ...ai.DEFAULT_AI, provider: 'compatible', model: 'example-model', base: 'http://localhost:11434/v1' };
  const answer = { provider: prefs.provider, model: 'other-model', base: prefs.base, localOnly: 'false', key: '',
    remember: 'false', look: 'bar', sendDocument: 'false', forget: 'false', pubchem: 'true' };
  const models = vi.spyOn(ai, 'aiModels').mockRejectedValueOnce(new Error('offline')).mockResolvedValue(['other-model']);
  vi.spyOn(ai, 'aiAsk').mockRejectedValue(new Error('offline'));
  // the form, Change after the failed test, the same form saved again, then the success note
  vi.mocked(ask).mockResolvedValueOnce(answer).mockResolvedValueOnce({}).mockResolvedValueOnce(answer).mockResolvedValue(null);
  await aiSettingsDialog(prefs, () => {}, { pubchem: true, setPubchem: () => {} });
  expect(models).toHaveBeenCalledTimes(2);
  expect(vi.mocked(ask).mock.calls.at(-1)![2]?.note).toMatch(/^Linked/);
});

/** What the page's wheel and arrow key rows use. */
const WHEEL_AND_NUDGE = { wheelPref: DEFAULT_SETTINGS.wheel, nudgePrefs: DEFAULT_SETTINGS.nudge, NUDGE_MAX, NUDGE_MIN, nudgeStep, setNudge: () => {}, macKeys: (t: string) => t };

it('disables fixed edge appearance controls while preserving their values', async () => {
  vi.mocked(ask).mockResolvedValueOnce(null);
  const open = shell<() => Promise<void>>(shellFunction('canvasViewSettings'), 'canvasViewSettings', {
    pageLook: DEFAULT_SETTINGS.pageLook, orientPrefs: DEFAULT_SETTINGS.orient, PAPER,
    defaultPage: null, rulerPrefs: { units: 'in' }, ask,
    docMode: null, showGuides: () => {}, setPageLook: () => {}, setOrient: () => {}, storeSettings: () => {},
    ...WHEEL_AND_NUDGE,
  });
  await open();
  const fields = vi.mocked(ask).mock.calls[0][1];
  const realAsk = (await vi.importActual<typeof import('../src/ui/ask')>('../src/ui/ask')).ask;
  const result = realAsk('Page Grid', fields);
  const dialog = document.querySelector('dialog.ask')!;
  const edges = dialog.querySelector<HTMLInputElement>('[data-field="edges"] input')!;
  const names = ['wallStyle', 'wallWidth', 'hatchSpacing', 'hatchLength', 'hatchWidth', 'hatchAngle', 'hatchCorner'];
  const controls = names.map((name) => dialog.querySelector<HTMLSelectElement>(`[data-field="${name}"] select`)!);
  const paste = dialog.querySelector<HTMLSelectElement>('[data-field="pasteAtWall"] select')!;
  const saved = controls.map((control) => control.value);

  expect(edges.checked).toBe(false);
  expect(controls.every((control) => control.disabled)).toBe(true);
  expect(paste.disabled).toBe(false);
  edges.checked = true;
  edges.dispatchEvent(new Event('change', { bubbles: true }));
  expect(controls.every((control) => !control.disabled)).toBe(true);
  controls[0].value = 'line';
  edges.checked = false;
  edges.dispatchEvent(new Event('change', { bubbles: true }));
  expect(controls.every((control) => control.disabled)).toBe(true);
  dialog.querySelector('form')!.requestSubmit();
  const values = await result;
  expect(names.map((name) => values![name])).toEqual(['line', ...saved.slice(1)]);
});

it.each([false, true])('keeps all fixed page settings when changing ruler units (landscape %s)', async (wide) => {
  const letter = PAPER.find((p) => p.name === 'letter')!;
  const fixed: PageSetup = { name: letter.name, w: wide ? letter.h : letter.w, h: wide ? letter.w : letter.h,
    grow: false, across: 2, down: 3, walls: { l: -1, r: 0 } };
  const rulerPrefs = { units: 'in' };
  let newPaper: string | undefined;
  const save = shell<() => Promise<PageSetup | null>>(shellFunction('canvasViewSettings'),
    'async () => { await canvasViewSettings(); return defaultPage; }', {
      pageLook: DEFAULT_SETTINGS.pageLook, orientPrefs: DEFAULT_SETTINGS.orient, PAPER, defaultPage: fixed, rulerPrefs,
      ask: async (_title: string, fields: Parameters<typeof ask>[1]) => ({
        ...Object.fromEntries(fields.map((f) => [f.name, f.value])),
        ...(newPaper ? { defaultPaper: newPaper } : {}),
        rulerUnits: 'cm',
      }),
      docMode: null, showGuides: () => {}, setPageLook: () => {}, setOrient: () => {}, storeSettings: () => {}, ...WHEEL_AND_NUDGE,
    });
  expect(await save()).toBe(fixed);
  expect(rulerPrefs.units).toBe('cm');
  // choosing its paper size again (listed apart from the fixed page) makes it a plain growing page
  newPaper = wide ? 'letter-wide' : 'letter';
  expect(await save()).toEqual({ name: 'letter', w: fixed.w, h: fixed.h, grow: true });
  newPaper = 'a4';
  expect(await save()).toMatchObject({ name: 'a4', grow: true });
  newPaper = 'none';
  expect(await save()).toBeNull();
});

it('round-trips three-decimal ratios for captions, arrows, and linked text', async () => {
  const current = { ...STYLE_PRESETS[0].style, labelSize: 16, captionSize: 14, captionSizeRatio: 0.875,
    arrowTextSize: 10, arrowTextSizeRatio: 0.625, idLook: { sizeRatio: 0.875 }, tiedLook: { sizeRatio: 0.625 } };
  const choice = editDrawingStyle({ current, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false });
  const dialog = document.querySelector('dialog.style-dialog')!;
  const ratios = [...dialog.querySelectorAll<HTMLInputElement>('.md-ratio')];
  expect(ratios.map((i) => i.value)).toEqual(['0.875', '0.625', '0.875', '0.625']);
  // the + button still moves a ratio by 0.05, as before ratios kept three decimals
  ratios[0].parentElement!.querySelectorAll<HTMLButtonElement>('.num-step-btn')[1].click();
  expect(ratios[0].value).toBe('0.925');
  ratios[0].parentElement!.querySelectorAll<HTMLButtonElement>('.num-step-btn')[0].click();
  dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  expect((await choice)?.style).toMatchObject({
    captionSize: 14, captionSizeRatio: 0.875, arrowTextSize: 10, arrowTextSizeRatio: 0.625,
    idLook: { sizeRatio: 0.875 }, tiedLook: { sizeRatio: 0.625 },
  });
});

it('uses the stereochemistry of the sample in all three chiral Newman settings previews', async () => {
  const newmanPreview = vi.fn<Editor['newmanPreview']>();
  const show: typeof newmanSettings = async (prefs, previews) => {
    const canvas = () => document.createElement('canvas');
    previews.projections(prefs, { staggered: canvas(), sawhorse: canvas(), eclipsed: canvas(), ring: canvas() });
  };
  const open = shell<() => Promise<void>>(`${shellFunction('linkRs')}\n${shellFunction('newmanSettingsPage')}`,
    'newmanSettingsPage', {
      finishTyping: () => {}, doc: { shapes: new Map(), style: STYLE_PRESETS[0].style }, editor: { newmanPreview }, paintDocBox: () => {},
      newmanTextSize, newmanPrefs: { ...DEFAULT_NEWMAN_PREFS, look: { ...DEFAULT_NEWMAN_PREFS.look, rs: true } }, newmanSettings: show,
    });
  await open();
  const chiral = newmanPreview.mock.calls.filter(([data]) => data.centres);
  expect(chiral).toHaveLength(3);
  // IUPAC Blue Book (2013), P-92, CIP sequence rules. Applying them to the sample:
  // front: rear carbon > phenyl > methyl > hydrogen, with priority 1 away.
  // rear: hydroxyl > front carbon > methyl > hydrogen, with priority 2 toward the viewer.
  for (const [data, , labels] of chiral) {
    expect(data.centres?.map((centre) => centre.rs)).toEqual(['S', 'S']);
    expect(labels).toEqual(['S', 'S']);
  }
});

it('removes the Newman font picker scroll listener on every close', async () => {
  const add = vi.spyOn(window, 'addEventListener');
  const remove = vi.spyOn(window, 'removeEventListener');
  const done = newmanSettings(DEFAULT_NEWMAN_PREFS, { projections: () => {}, chart: () => {} }, () => {}, 0);
  const dialog = document.querySelector<HTMLDialogElement>('dialog.newman-settings')!;
  const font = dialog.querySelector<HTMLButtonElement>('.ns-font-btn')!;
  font.click();
  dialog.querySelector('.ns-font-pop')!.dispatchEvent(new Event('scroll'));
  expect(font.getAttribute('aria-expanded')).toBe('true');
  dialog.dispatchEvent(new Event('scroll'));
  expect(font.getAttribute('aria-expanded')).toBe('false');
  font.click();
  font.click();
  font.click();
  // Settings removes the previous page from its pane before closing it.
  dialog.remove();
  dialog.close();
  const added = add.mock.calls.filter(([type]) => type === 'scroll');
  expect(added).toHaveLength(3);
  expect(remove.mock.calls.filter(([type]) => type === 'scroll')).toEqual(added);
  await done;
});

it('clears shortcut search with Escape and then dismisses the chooser inside Settings', async () => {
  const settings = new SettingsWindow([{ id: 'keys', title: 'Keyboard Shortcuts', words: '', open: () => {
    const page = document.createElement('dialog');
    page.append(keyBoard({ mac: false, bind: () => {} }));
    showDialog(page);
  } }], null);
  settings.open();
  const dialog = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
  dialog.querySelector<HTMLButtonElement>('.kb-key[data-chord="q"]')!.click();
  const search = dialog.querySelector<HTMLInputElement>('.kb-remap-search')!;
  search.value = 'zoom';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  const escape = () => search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  escape();
  expect(search.value).toBe('');
  expect(search.isConnected).toBe(true);
  escape();
  expect(dialog.querySelector('.kb-remap')).toBeNull();
  expect(dialog.open).toBe(true);
  await settings.close();
});

it('scales the style from the chosen preset\'s bond length when the bond length + button is used', async () => {
  const preset = STYLE_PRESETS[0].style;
  const current = { ...preset, name: 'Example Style', bondLength: preset.bondLength * 2, lineWidth: preset.lineWidth * 2 };
  const choice = editDrawingStyle({ current, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false });
  const dialog = document.querySelector('dialog.style-dialog')!;
  const pick = [...dialog.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'preset:' + preset.name))!;
  pick.value = 'preset:' + preset.name;
  pick.dispatchEvent(new Event('change', { bubbles: true }));
  const bond = dialog.querySelector<HTMLInputElement>('input[data-span="bondLength"]')!;
  bond.parentElement!.querySelectorAll<HTMLButtonElement>('.num-step-btn')[1].click();
  const k = Number(bond.value) / preset.bondLength;
  dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  expect((await choice)!.style.lineWidth).toBeCloseTo(preset.lineWidth * k, 3);
});

it('marks the butane torsion preview\'s minima and maxima where they are', async () => {
  const torsionPreview = vi.fn<Editor['torsionPreview']>();
  const show: typeof newmanSettings = async (prefs, previews) => {
    for (const method of ['xtb', 'mmff'] as const) previews.chart({ ...prefs, method }, document.createElement('canvas'));
  };
  const open = shell<() => Promise<void>>(`${shellFunction('linkRs')}\n${shellFunction('newmanSettingsPage')}`,
    'newmanSettingsPage', {
      finishTyping: () => {}, doc: { shapes: new Map(), style: STYLE_PRESETS[0].style }, editor: { torsionPreview }, paintDocBox: () => {},
      newmanTextSize, newmanPrefs: DEFAULT_NEWMAN_PREFS, newmanSettings: show, sampleButane, METHOD_NAMES,
    });
  await open();
  expect(torsionPreview).toHaveBeenCalledTimes(2);
  // Butane: anti at 180°, gauche minima at 60° and 300°, eclipsed maxima at 0°, 120° and 240°
  // (E. L. Eliel, S. H. Wilen, Stereochemistry of Organic Compounds, Wiley, 1994, section 10-1.a).
  for (const [data] of torsionPreview.mock.calls) {
    const kinds = Object.fromEntries(data.extrema.map((e) => [e.phi, e.kind]));
    expect(kinds).toEqual({ 0: 'max', 60: 'min', 120: 'max', 180: 'min', 240: 'max', 300: 'min' });
    const at = (phi: number) => data.extrema.find((e) => e.phi === phi)!.energy;
    expect(at(240)).toBe(at(120));
    expect(at(300)).toBe(at(60));
  }
});

it('enables Apply when the Newman Bold or Italic button is pressed', async () => {
  const settings = new SettingsWindow([{ id: 'newman', title: 'Newman Projections', words: '', open: () => {
    void newmanSettings(DEFAULT_NEWMAN_PREFS, { projections: () => {}, chart: () => {} }, () => {}, 0);
  } }], null);
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => setTimeout(() => run(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  settings.open();
  const dialog = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
  // (the page notes how it stood a frame after it opens, which a busy machine makes late: a click before that is part of how it stood)
  await vi.waitFor(() => expect(settings['start']).toBeTruthy(), { timeout: 5000 });
  const apply = dialog.querySelector<HTMLButtonElement>('.sw-apply')!;
  expect(apply.disabled).toBe(true);
  dialog.querySelector<HTMLButtonElement>('.ns-face[data-face="bold"]')!.click();
  await new Promise((done) => setTimeout(done, 0));
  expect(apply.disabled).toBe(false);
  dialog.querySelector<HTMLButtonElement>('.ns-face[data-face="bold"]')!.click();
  await new Promise((done) => setTimeout(done, 0));
  expect(apply.disabled).toBe(true);
  await settings.close();
});

it('Reset Page on Structure Drawing keeps the depth shading colors and the Distribute choice set elsewhere', () => {
  const before = { ...DEFAULT_SETTINGS,
    depthShade: { ...DEFAULT_SETTINGS.depthShade, on: !DEFAULT_SETTINGS.depthShade.on, near: '#123456', far: '#abcdef' },
    focal: { ...DEFAULT_SETTINGS.focal, look: 'dot' as const, distribute: 'focal' as const, tipShown: true } };
  const applied = vi.fn();
  shell<() => void>(shellFunction('resetSettingsKeys'), pageReset('drawingPreferences'), {
    DEFAULT_SETTINGS, currentSettings: () => before, applySettings: applied, settingsSet: () => {}, storeSettings: () => {},
  })();
  const s = applied.mock.calls[0][0] as typeof DEFAULT_SETTINGS;
  expect(s.depthShade).toEqual({ ...before.depthShade, on: DEFAULT_SETTINGS.depthShade.on });
  expect(s.focal).toEqual({ ...before.focal, look: DEFAULT_SETTINGS.focal.look });
});

it('Reset Page writes the fields it resets over another tab\'s, and leaves the rest of their group alone', () => {
  const set: { keys: string[]; parts: Record<string, readonly string[]> }[] = [];
  shell<() => void>(shellFunction('resetSettingsKeys'), pageReset('drawingPreferences'), {
    DEFAULT_SETTINGS, currentSettings: () => DEFAULT_SETTINGS, applySettings: () => {}, storeSettings: () => {},
    settingsSet: (keys: string[], parts: Record<string, readonly string[]> = {}) => set.push({ keys, parts }),
  })();
  // (the Structure Drawing page resets only some fields of these two: those fields are saved over another tab's, the others are not)
  expect(set[0].keys).not.toContain('depthShade');
  expect(set[0].keys).not.toContain('focal');
  expect(set[0].parts.depthShade).toContain('on');
  expect(set[0].parts.focal).toContain('look');
  expect(set[0].parts.focal).not.toContain('distribute');
});

/** Run a main.ts function with `vars` as its globals and a harmless stand-in for every other name it uses. */
function scoped<T>(name: string, vars: Record<string, unknown>, also: string[] = []): T {
  const any: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.iterator ? function* () {} : k === Symbol.toPrimitive ? () => 0
      : k === 'then' ? (done?: (v: unknown) => void) => { done?.(undefined); return any; } : any),
    apply: () => any,
  });
  const builtIn = new Set(['Object', 'Math', 'String', 'Number', 'JSON', 'Array', 'Promise', 'structuredClone', 'isFinite', 'undefined']);
  const scope = new Proxy(vars, {
    has: (_t, k) => typeof k === 'string' && !builtIn.has(k),
    get: (t, k) => (k in t ? t[k as string] : k === Symbol.unscopables ? undefined : any),
    set: (t, k, v) => { t[k as string] = v; return true; },
  });
  const js = ts.transpileModule([name, ...also].map(shellFunction).join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function('scope', `with (scope) { ${js}; return ${name}; }`)(scope) as T;
}

it('does not give an open drawing the default page when a Settings page is reset', () => {
  const doc = { page: null as PageSetup | null, source: null, atoms: new Map(), captions: new Map([[1, {}]]) };
  const applySettings = scoped<(s: unknown) => void>('applySettings', { doc, deckNow: () => null });
  applySettings({ ...DEFAULT_SETTINGS, page: { name: 'letter', w: 612, h: 792, grow: true } });
  expect(doc.page).toBeNull();
});

it('keeps the File Types choice to offer figures when the page that opened it is applied', async () => {
  const vars: Record<string, unknown> = {
    offerFigures: true, platform: 'web',
    // File Types and Explorer Integration turns the offer off while the page is open
    ask: async (_title: string, fields: Parameters<typeof ask>[1]) => {
      vars.offerFigures = false;
      return Object.fromEntries(fields.map((f) => [f.name, f.value]));
    },
  };
  await scoped<() => Promise<void>>('officeExportPreferences', vars)();
  expect(vars.offerFigures).toBe(false);
});

it('Reset Page on Documents, Sheets and Export keeps the SI Live Preview ruler, switched from View ▸ Ruler', () => {
  const before = { ...DEFAULT_SETTINGS, siPreview: { ...DEFAULT_SETTINGS.siPreview, dim: !DEFAULT_SETTINGS.siPreview.dim, ruler: !DEFAULT_SETTINGS.siPreview.ruler } };
  const applied = vi.fn();
  shell<() => void>(shellFunction('resetSettingsKeys'), pageReset('officeExportPreferences'), {
    DEFAULT_SETTINGS, currentSettings: () => before, applySettings: applied, settingsSet: () => {}, storeSettings: () => {},
  })();
  expect(applied.mock.calls[0][0].siPreview).toEqual({ ...DEFAULT_SETTINGS.siPreview, ruler: before.siPreview.ruler });
});

it('Import Settings still gives an empty drawing never saved the imported default page', async () => {
  const page: PageSetup = { name: 'a4', w: 523, h: 770, grow: true };
  const doc = { page: null as PageSetup | null, source: null, atoms: new Map() };
  const vars: Record<string, unknown> = { doc, deckNow: () => null, defaultPage: null,
    openFileDialog: async () => ({ name: 'example.json', text: '{}' }),
    importSettings: () => ({ settings: DEFAULT_SETTINGS }),
    applySettings: () => { vars.defaultPage = page; }, storeSettings: () => {} };
  await scoped<(say: (text: string) => void) => Promise<void>>('importSettingsFile', vars, ['emptyDrawingTakesDefaultPage'])(() => {});
  expect(doc.page).toEqual(page);
});

it('clears the Settings search with Esc before Esc closes Settings', async () => {
  const settings = new SettingsWindow([{ id: 'a', title: 'Example Page', words: 'example', open: () => {} }], null);
  settings.open();
  const dialog = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
  const search = dialog.querySelector<HTMLInputElement>('.sw-search')!;
  search.value = 'example';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  const escape = () => search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  escape();
  expect(search.value).toBe('');
  expect(dialog.open).toBe(true);
  escape();
  await new Promise((done) => setTimeout(done, 0));
  expect(dialog.open).toBe(false);
});

it('scales the style from the last bond length after the bond length box was cleared', async () => {
  const current = { ...STYLE_PRESETS[0].style };
  const choice = editDrawingStyle({ current, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false });
  const dialog = document.querySelector('dialog.style-dialog')!;
  const bond = dialog.querySelector<HTMLInputElement>('input[data-span="bondLength"]')!;
  const type = (v: string) => { bond.value = v; bond.dispatchEvent(new Event('change', { bubbles: true })); };
  type('');
  type(String(current.bondLength * 2));
  dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  expect((await choice)!.style.lineWidth).toBeCloseTo(current.lineWidth * 2, 3);
});

it('keeps Keyboard Shortcuts in the wide Settings window, and does not split words on its keys', async () => {
  const settings = new SettingsWindow([
    { id: 'a', title: 'Example Page', words: 'example', open: () => {} },
    { id: 'keys', title: 'Keyboard Shortcuts', words: '', open: () => {}, wide: true },
  ], null);
  settings.open('keys');
  const dialog = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
  expect(dialog.classList.contains('sw-wide')).toBe(true);
  dialog.querySelector<HTMLButtonElement>('.sw-list button[data-page="a"]')!.click();
  await new Promise((done) => setTimeout(done, 0));
  expect(dialog.classList.contains('sw-wide')).toBe(false);
  await settings.close();
  expect(main).toMatch(/id: 'hotkeys'[^}]*wide: true/);
  const css = readFileSync(`${__dirname}/../src/app.css`, 'utf8');
  expect(css).toContain('dialog.settings-window:is(.with-preview, .sw-wide) { width: min(1120px, calc(100vw - 32px));');
  expect(css).toMatch(/\.kb-act \{[^}]*overflow-wrap: break-word;/);
});
