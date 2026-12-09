// @vitest-environment jsdom
//
// Batch 836: app shell, desktop and settings low-severity fixes. Each test runs the behavior that
// was wrong: ribbon galleries and copied buttons, the Quick Access Toolbar, ribbon and toolbox
// layouts kept in the settings, the Styles pane, tracing, the accessibility checker, format
// favorites, feedback, the settings file and import, the AI key kept in a browser, imported
// impurity tables, the Assistant's structure proposals, clipboard failures and PubMed messages.
//
// The contrast rule is WCAG 2.2's (success criterion 1.4.3): 4.5 to 1 for normal text; white on
// black is 21 to 1, black on #333333 about 1.7 to 1 (W3C, "Understanding SC 1.4.3"). The CXSMILES
// "|&1:1|" (an AND stereo group on atom 1) is from ChemAxon's "ChemAxon Extended SMILES and
// SMARTS - CXSMILES and CXSMARTS" documentation; L-alanine's SMILES, C[C@H](N)C(=O)O, is PubChem
// CID 5950. The impurity shifts in the made-up tables are only numbers to tell columns apart.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildSelectGalleries } from '../src/ui/select-gallery';
import { installRibbonFlyouts, closeRibbonFlyout } from '../src/ui/ribbon-flyout';
import { ownButton, type RibbonInfo } from '../src/ui/ribbon-custom';
import { topMenuEntry } from '../src/ui/context-menu';
import { RibbonLive, type RibbonLiveHooks } from '../src/ui/ribbon-live';
import type { RibbonsPrefs } from '../src/ui/ribbon-custom';
import { parseQuick, withQuick, QuickBar, MOST_ON_QUICK_BAR, type QuickHooks } from '../src/ui/quick-bar';
import { parseToolboxes, withoutGoneItems } from '../src/ui/toolboxes';
import { StylesPane, type StylesPaneHost } from '../src/ui/styles-pane';
import { newDocument, paraFromStyle, runStyleOf, type DocText, type NamedStyle } from '../src/document/document';
import type { ParaStyle, TextRun } from '../src/model';
import { Doc } from '../src/model';
import type * as rt from '../src/richtext';
import * as richtext from '../src/richtext';
import { traceImage } from '../src/ui/trace';
import { checkDrawing, checkDocument } from '../src/accessibility';
import { parseFavorites, favoriteCellLook } from '../src/favorites';
import { feedbackIssue, issueUrl, computerName } from '../src/feedback';
import { loadSettings, importSettings, exportText, parseSettings, settingsText, type SettingsStore } from '../src/settings';
import { hasAiKey, rememberAiKey, aiKeyRemembered, setAiKey, type AiPrefs } from '../src/ai/link';
import { importedPeaks } from '../src/chem/nmr/known-peaks';
import { parseUserTable } from '../src/kb/tables';
import { parseAnswer } from '../src/ai/assistant';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import type { KbTable } from '../src/kb/tables';
import { SiXrayPage } from '../src/ui/si-xray';
import { readCif } from '../src/chem/cif';
import { fetchPubmed } from '../src/library/online';

HTMLDialogElement.prototype.show ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };

afterEach(() => {
  closeRibbonFlyout();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------- ribbon galleries and copies

describe('Ribbon gallery keyboard ▸ a gallery laid out as tiles moves as a grid', () => {
  beforeAll(() => installRibbonFlyouts());
  const gallery = (gal?: string) => {
    const box = document.createElement('div');
    box.className = 'rb-fly rb-selgal';
    box.dataset.name = 'Themes';
    if (gal) box.dataset.gal = gal;
    box.innerHTML = '<select><option value="a">Office</option><option value="b">Facet</option><option value="c">Ion</option></select>';
    document.body.append(box);
    buildSelectGalleries(document);
    box.querySelector<HTMLButtonElement>('.rb-fly-btn')!.click();
    const items = [...box.querySelectorAll<HTMLButtonElement>('.gal-it')];
    const key = (k: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    return { items, key };
  };

  it('the right arrow goes to the next tile in a Themes gallery', () => {
    const { items, key } = gallery('grid');
    expect(document.activeElement).toBe(items[0]);
    key('ArrowRight');
    expect(document.activeElement).toBe(items[1]);
    key('ArrowLeft');
    expect(document.activeElement).toBe(items[0]);
  });

  it('a plain list still moves with the up and down arrows only', () => {
    const { items, key } = gallery();
    key('ArrowRight');
    expect(document.activeElement).toBe(items[0]);
    key('ArrowDown');
    expect(document.activeElement).toBe(items[1]);
  });
});

describe('Custom ribbon groups ▸ a copy of a menu command', () => {
  const info = (html: string): RibbonInfo => {
    const el = document.createElement('div');
    el.innerHTML = html;
    document.body.append(el);
    return { id: 'doc', title: 'Document', el, plan: {} as never, tabs: new Map(), groups: new Map(), own: new Map() };
  };

  it('is not greyed like the button it was copied from', () => {
    const run = vi.fn();
    const i = info('<button data-cmd="paste" disabled aria-disabled="true" data-cant-run="" data-can-run-title="Paste (Ctrl+V)" title="Nothing to paste.\n\nPaste (Ctrl+V)">Paste</button>');
    const b = ownButton(i, 'cmd:paste', { run } as never)! as HTMLButtonElement;
    expect(b.disabled).toBe(false);
    expect(b.hasAttribute('aria-disabled')).toBe(false);
    expect(b.hasAttribute('data-cant-run')).toBe(false);
    expect(b.title).toBe('Paste (Ctrl+V)');
    b.click();
    expect(run).toHaveBeenCalledWith('paste');
  });

  it('a copy of a Spreadsheet button keeps its state (its own updaters still reach it)', () => {
    const i = info('<button data-sh="merge" disabled>Merge</button>');
    const b = ownButton(i, 'sh:merge', { run: vi.fn() } as never)! as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.dataset.sh).toBe('merge');
  });

  it('a command name ending in a backslash is looked for without throwing', () => {
    info('<div class="menu-wrap"><button data-cmd="find"><span>Find…</span></button></div>');
    expect(() => topMenuEntry('find\\')).not.toThrow();
    expect(topMenuEntry('find\\')).toBeNull();
    expect(topMenuEntry('fi"nd')).toBeNull();
    expect(topMenuEntry('find')?.label).toBe('Find…');
    const i = info('');
    expect(() => ownButton(i, 'cmd:find\\', { run: vi.fn() } as never)).not.toThrow();
  });
});

describe('Customize the Ribbon ▸ Import takes a layout exported with nothing changed', () => {
  const setup = (file: string) => {
    const el = document.createElement('div');
    document.body.append(el);
    let prefs: RibbonsPrefs = { doc: { hiddenTabs: ['review'] } };
    const flash = vi.fn();
    const info: RibbonInfo = { id: 'doc', title: 'Document', el, plan: {} as never, tabs: new Map(), groups: new Map(), own: new Map() };
    const hooks: RibbonLiveHooks = {
      ribbons: () => [info], get: () => prefs, set: (p) => { prefs = p; }, customize: () => {},
      saveText: async () => {}, openText: async () => file, flash, menus: () => [],
    };
    const live = new RibbonLive(hooks);
    (live as unknown as { editing: RibbonInfo }).editing = info;
    return { live: live as unknown as { importLayout(): Promise<void>; decorate(): void }, flash, prefs: () => prefs };
  };

  it('the default layout puts the ribbon back as it comes', async () => {
    const { live, flash, prefs } = setup(JSON.stringify({ app: 'Chemweave', ribbon: 'doc', layout: {} }));
    live.decorate = () => {};
    await live.importLayout();
    expect(flash).not.toHaveBeenCalled();
    expect(prefs().doc).toBeUndefined();
  });

  it('a layout of nothing usable is still refused', async () => {
    const { live, flash, prefs } = setup(JSON.stringify({ app: 'Chemweave', ribbon: 'doc', layout: { tabs: [42] } }));
    live.decorate = () => {};
    await live.importLayout();
    expect(flash).toHaveBeenCalledWith('No valid ribbon layout was found in that file.');
    expect(prefs().doc).toEqual({ hiddenTabs: ['review'] });
  });
});

// ---------------------------------------------------------------- Quick Access Toolbar

describe('Quick Access Toolbar', () => {
  it('keeps every command added after a restart (more than 40)', () => {
    let list: string[] = [];
    for (let i = 0; i < 60; i++) list = withQuick(list, `cmd-${i}`, true);
    expect(list).toHaveLength(60);
    expect(parseQuick(JSON.parse(JSON.stringify(list)))).toEqual(list);
  });

  it('a full bar takes no more, so nothing added is lost when the settings are read', () => {
    const full = Array.from({ length: MOST_ON_QUICK_BAR }, (_, i) => `cmd-${i}`);
    expect(withQuick(full, 'one-more', true)).toEqual(full);
    expect(parseQuick([...full, 'one-more'])).toEqual(full);
    // (taking one off a full bar still works)
    expect(withQuick(full, 'cmd-0', false)).toHaveLength(MOST_ON_QUICK_BAR - 1);
  });

  it('a text button keeps "&" and "<" in the command name', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const hooks: QuickHooks = {
      get: () => ['find-replace', 'tags'], set: () => {}, run: () => {},
      label: (c) => (c === 'find-replace' ? 'Find & Replace…' : 'Insert <tag>'), key: () => undefined, icon: () => undefined,
      state: () => ({ enabled: true, on: null }), all: () => [],
    };
    new QuickBar(el, hooks);
    const texts = [...el.querySelectorAll('.qa-text')].map((s) => s.textContent);
    expect(texts).toEqual(['Find & Replace', 'Insert <tag>']);
    expect(el.querySelector('tag')).toBeNull();
  });
});

// ---------------------------------------------------------------- toolboxes and the Styles pane

describe('Customize Toolboxes ▸ a fly-out emptied on purpose', () => {
  it('stays empty after a restart', () => {
    const st = parseToolboxes({ flyouts: { 'ring-tools': [] } });
    const kept = withoutGoneItems(st, () => true, () => true);
    expect(kept.flyouts?.['ring-tools']).toEqual([]);
  });

  it('a fly-out left with nothing because its tools are gone still goes back to what it comes with', () => {
    const st = parseToolboxes({ flyouts: { 'ring-tools': ['old-tool'], 'bond-tools': ['bond-single', 'old-tool'] } });
    const kept = withoutGoneItems(st, () => true, (_, n) => n !== 'old-tool');
    expect(kept.flyouts?.['ring-tools']).toBeUndefined();
    expect(kept.flyouts?.['bond-tools']).toEqual(['bond-single']);
  });
});

describe('Styles pane ▸ Delete with no document text shown', () => {
  it('is turned off once the list goes blank', () => {
    const t0 = newDocument();
    const mine = { ...t0.styles.Normal, id: 'Mine', name: 'Mine', custom: true } as NamedStyle;
    const t: DocText = { ...t0, styles: { ...t0.styles, Mine: mine } };
    let open = true;
    const host = {
      doc: () => (open ? { t, para: { style: 'Mine' } as ParaStyle, look: {} as rt.RunStyle, at: '0' } : null),
      applyPara: vi.fn(), applyChar: vi.fn(), newStyle: vi.fn(), modify: vi.fn(), remove: vi.fn(), focus: vi.fn(),
    } satisfies StylesPaneHost;
    const pane = new StylesPane(host);
    document.body.append((pane as unknown as { box: { el: HTMLElement } }).box.el);
    pane.toggle();
    const del = [...document.querySelectorAll<HTMLButtonElement>('.sp-buttons button')].find((b) => b.textContent === 'Delete')!;
    [...document.querySelectorAll<HTMLButtonElement>('.sp-item')].find((b) => b.textContent?.startsWith('Mine'))!.click();
    pane.refresh();
    expect(del.disabled).toBe(false);
    open = false;
    pane.refresh();
    expect(document.querySelectorAll('.sp-item')).toHaveLength(0);
    expect(del.disabled).toBe(true);
    del.click();
    expect(host.remove).not.toHaveBeenCalled();
    pane.close();
  });
});

// ---------------------------------------------------------------- tracing

describe('Tracing ▸ two pictures alike at the end', () => {
  it('each gets its own tracing', () => {
    class FakeImage {
      complete = true; naturalWidth = 4; naturalHeight = 4; src = '';
      onload: (() => void) | null = null;
      addEventListener(): void {}
    }
    vi.stubGlobal('Image', FakeImage);
    const ctx = { drawImage: vi.fn(), getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: vi.fn(), clearRect: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    // (the same length and the same last 64 characters, different before them)
    const tail = 'A'.repeat(80);
    const a = `data:image/png;base64,QUJD${tail}`, b = `data:image/png;base64,WFla${tail}`;
    const look = { tint: 'gray', opacity: 0.4 } as never;
    const ta = traceImage(a, undefined, look, 10, 10, () => {});
    const tb = traceImage(b, undefined, look, 10, 10, () => {});
    expect(ta).not.toBeNull();
    expect(tb).not.toBeNull();
    expect(tb).not.toBe(ta);
    // (the same picture again is the tracing made before)
    expect(traceImage(a, undefined, look, 10, 10, () => {})).toBe(traceImage(a, undefined, look, 10, 10, () => {}));
    vi.unstubAllGlobals();
  });
});

// ---------------------------------------------------------------- accessibility checker

describe('Accessibility check ▸ fills and text colors', () => {
  it('reads text on a shape filled with its outline color (no fill color of its own)', () => {
    const d = new Doc();
    d.edit('draw', () => {
      d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 100, filled: true, color: '#000000', z: 0 } as never);
      d.addCaption({ x: 20, y: 50, runs: [{ text: 'dark on black', size: 10, color: '#333333' } as TextRun] });
    });
    expect(checkDrawing(d).filter((i) => i.rule === 'contrast')).toHaveLength(1);
  });

  it('reads text on a faded fill as the fill mixed with what is behind it', () => {
    const d = new Doc();
    d.edit('draw', () => {
      // (black at 40% transparency over white is a dark gray, #666666 (0.4 × 255 = 102): white text on it is
      // about 5.7 to 1, light gray #bbbbbb about 2.6 to 1)
      d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 100, filled: true, fillColor: '#000000', transparency: 0.4, z: 0 } as never);
      d.addCaption({ x: 20, y: 50, runs: [{ text: 'light gray', size: 10, color: '#bbbbbb' } as TextRun] });
    });
    d.background = '#ffffff';
    const issues = checkDrawing(d).filter((i) => i.rule === 'contrast');
    expect(issues).toHaveLength(1);
    expect(issues[0].detail).toContain('on #666666');
  });

  it('text in a faded shape is read against the mix too, and good contrast is not flagged', () => {
    const d = new Doc();
    d.background = '#ffffff';
    d.edit('draw', () => {
      d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 100, filled: true, fillColor: '#000000', transparency: 0.4, text: { runs: [{ text: 'white', color: '#ffffff' }] } } as never);
      d.addShape({ kind: 'rect', x1: 300, y1: 0, x2: 500, y2: 100, filled: true, fillColor: '#000000', transparency: 0.4, text: { runs: [{ text: 'gray', color: '#888888' }] } } as never);
    });
    const issues = checkDrawing(d).filter((i) => i.rule === 'contrast');
    expect(issues).toHaveLength(1);
    expect(issues[0].detail).toContain('#888888 on #666666');
  });

  const docWith = (runs: TextRun[], paras: number) => {
    const d = newDocument();
    const N = paraFromStyle(d.styles.Normal, {});
    return { ...d, runs: richtext.normalizeRuns(runs), paras: Array.from({ length: paras }, () => N) } as DocText;
  };

  it('text with no color of its own on a dark highlight is flagged', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const issues = checkDocument(docWith([{ ...n, color: undefined, text: 'hidden words', highlight: '#000080' } as TextRun], 1));
    expect(issues.map((i) => i.rule)).toContain('contrast');
    expect(issues[0].detail).toContain('#000000 on #000080');
    // (on white, the same text is fine)
    expect(checkDocument(docWith([{ ...n, color: undefined, text: 'plain words' } as TextRun], 1))).toEqual([]);
  });

  it('a run across paragraphs names the paragraph the faint words are in', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t = docWith([{ ...n, text: 'first\n' }, { ...n, text: 'second\nfaint words', color: '#dddddd' } as TextRun], 3);
    const issues = checkDocument(t).filter((i) => i.rule === 'contrast');
    expect(issues).toHaveLength(2);
    expect(issues.map((i) => i.place)).toEqual([{ kind: 'doc-para', para: 1 }, { kind: 'doc-para', para: 2 }]);
    expect(issues[1].where).toContain('faint words');
  });
});

// ---------------------------------------------------------------- format favorites and feedback

describe('Format favorites', () => {
  it('two names alike in their first 60 characters are one favorite', () => {
    const long = 'Bold blue heading for the results section of every report kept';
    expect(long.length).toBeGreaterThan(60);
    const list = parseFavorites([{ name: `${long} A`, look: {} }, { name: `${long} B`, look: {} }, { name: 'Short', look: {} }]);
    expect(list.map((f) => f.name)).toEqual([long.slice(0, 60), 'Short']);
  });

  it('a shape filled with its outline color fills cells with that color', () => {
    expect(favoriteCellLook({ shape: { filled: true, color: '#336699' } } as never)?.patch.fill).toBe('#336699');
    expect(favoriteCellLook({ shape: { filled: true, fillColor: '#ffcc00', color: '#336699' } } as never)?.patch.fill).toBe('#ffcc00');
    expect(favoriteCellLook({ shape: { filled: false, color: '#336699' } } as never)?.patch.fill).toBeUndefined();
  });
});

describe('Send Feedback', () => {
  it('a title cut from the details never ends in half an emoji', () => {
    const details = `${'a'.repeat(59)}\u{1F600} and more words after it`;
    const issue = feedbackIssue({ kind: 'problem', title: '', details });
    expect(() => issueUrl(issue)).not.toThrow();
    expect(issue.title).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('an iPhone or iPad is iOS, a Mac is macOS', () => {
    expect(computerName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')).toBe('iOS');
    expect(computerName('Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148')).toBe('iOS');
    expect(computerName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15')).toBe('macOS');
  });
});

// ---------------------------------------------------------------- the settings file

describe('Settings file ▸ an empty settings.json', () => {
  const store = (text: string | null, backup: string | null): SettingsStore => ({
    read: async () => text, readBackup: async () => backup, writeBackup: async () => {}, setAside: async () => 'settings.damaged.json',
  });

  it('is restored from the backup', async () => {
    const backup = settingsText({ ...parseSettings(null), reviewName: 'Researcher' });
    const notice = vi.fn();
    const s = await loadSettings(notice, store('  \n', backup));
    expect(s.reviewName).toBe('Researcher');
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('last good copy was restored'));
  });

  it('with no backup, or no file at all, the defaults are used without a message', async () => {
    const notice = vi.fn();
    expect((await loadSettings(notice, store('', null))).reviewName).toBe('');
    expect((await loadSettings(notice, store(null, settingsText({ ...parseSettings(null), reviewName: 'Researcher' })))).reviewName).toBe('');
    expect(notice).not.toHaveBeenCalled();
  });
});

describe('Settings file ▸ Import Settings and the AI model', () => {
  it('keeps the AI service, address, model and Local only linked on this computer', () => {
    const now = { ...parseSettings(null), ai: { provider: 'compatible' as const, model: 'llama3', base: 'http://localhost:11434/v1', localOnly: true, assistant: false } };
    const other = { ...parseSettings(null), reviewName: 'Researcher', ai: { provider: 'compatible' as const, model: 'big-model', base: 'https://models.example.org/v1', localOnly: false, assistant: true } };
    const r = importSettings(exportText(other), now)!;
    expect(r.settings.reviewName).toBe('Researcher');
    expect(r.settings.ai.provider).toBe('compatible');
    expect(r.settings.ai.base).toBe('http://localhost:11434/v1');
    expect(r.settings.ai.model).toBe('llama3');
    expect(r.settings.ai.localOnly).toBe(true);
    // (how the Assistant shows comes from the file)
    expect(r.settings.ai.assistant).toBe(true);
  });

  it('a file with no AI settings leaves them as they are', () => {
    const now = { ...parseSettings(null), ai: { provider: 'anthropic' as const, model: '', base: '', localOnly: false, assistant: true } };
    const r = importSettings(JSON.stringify({ app: 'Chem Illustrator', kind: 'settings', reviewName: 'Researcher' }), now)!;
    expect(r.settings.ai).toEqual(now.ai);
  });
});

// ---------------------------------------------------------------- the AI key in a browser

describe('AI key in a browser', () => {
  const KEYS = 'chem-illustrator.ai-keys';
  afterEach(() => { sessionStorage.clear(); localStorage.clear(); });

  it('a key kept before its address was recorded is tied to the address in the settings as they load', async () => {
    sessionStorage.setItem(KEYS, JSON.stringify({ compatible: 'sk-test-legacy' }));
    const saved = settingsText({ ...parseSettings(null), ai: { provider: 'compatible', model: 'm', base: 'http://localhost:1234/v1', localOnly: false, assistant: false } });
    const s = await loadSettings(() => {}, { read: async () => saved, readBackup: async () => null, writeBackup: async () => {}, setAside: async () => '' });
    // an import (or anything else) pointing Other at another address afterwards
    const elsewhere: AiPrefs = { ...s.ai, base: 'https://models.example.org/v1' };
    expect(await hasAiKey(elsewhere)).toBe(false);
    expect(await hasAiKey(s.ai)).toBe(true);
  });

  it('a legacy key for Other with no address known is never sent anywhere', async () => {
    sessionStorage.setItem(KEYS, JSON.stringify({ compatible: 'sk-test-legacy' }));
    await loadSettings(() => {}, { read: async () => null, readBackup: async () => null, writeBackup: async () => {}, setAside: async () => '' });
    expect(await hasAiKey({ provider: 'compatible', model: 'm', base: 'https://models.example.org/v1', localOnly: false, assistant: false })).toBe(false);
    // (kept, not lost: typing the address it was for and the key again works as before)
    expect(JSON.parse(sessionStorage.getItem(KEYS)!).compatible).toBe('sk-test-legacy');
  });

  const claude: AiPrefs = { provider: 'anthropic', model: '', base: '', localOnly: false, assistant: false };

  it('Remember the key keeps the tab’s key when this browser refuses to store it', async () => {
    await setAiKey(claude, 'sk-test-1', false);
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (this === localStorage) throw new DOMException('full', 'QuotaExceededError');
      set.call(this, k, v);
    });
    await expect(rememberAiKey(claude, true)).rejects.toThrow(/didn’t keep the key/);
    expect(await hasAiKey(claude)).toBe(true);
    expect(aiKeyRemembered(claude)).toBe(false);
  });

  it('Remember the key moves it when storing works', async () => {
    await setAiKey(claude, 'sk-test-2', false);
    await rememberAiKey(claude, true);
    expect(aiKeyRemembered(claude)).toBe(true);
    expect(sessionStorage.getItem(KEYS)).toBeNull();
    expect(await hasAiKey(claude)).toBe(true);
  });
});

// ---------------------------------------------------------------- imported impurity tables

describe('Check NMR Data ▸ an imported table with a column per solvent', () => {
  const t = parseUserTable('Compound\tProton\t1H CDCl3\t1H DMSO-d6\nEthyl acetate\tCH3CO\t2.05\t1.99\nAcetone\tCH3\t2.17\t2.09', 'My impurities', 'user-1')!;

  it('gives nothing for a solvent it has no column for', () => {
    expect(importedPeaks(JSON.stringify([t]), 'C6D6', '1H')).toEqual([]);
    expect(importedPeaks(JSON.stringify([t]), 'CDCl3', '1H')).toEqual([{ name: 'Ethyl acetate', shift: 2.05 }, { name: 'Acetone', shift: 2.17 }]);
  });

  it('a table whose shift columns name no solvent still gives them all', () => {
    const plain = parseUserTable('Compound,1H\nEthyl acetate,2.05\nAcetone,2.17', 'Mine', 'user-2')!;
    expect(importedPeaks(JSON.stringify([plain]), 'C6D6', '1H')).toEqual([{ name: 'Ethyl acetate', shift: 2.05 }, { name: 'Acetone', shift: 2.17 }]);
  });
});

// ---------------------------------------------------------------- the Assistant

describe('Assistant ▸ a structure proposed as a CXSMILES', () => {
  const answer = (smiles: string) => `Here it is.\n\n\`\`\`json\n${JSON.stringify({ actions: [{ type: 'structure', smiles }] })}\n\`\`\``;

  it('is offered, with its extras', () => {
    const r = parseAnswer(answer('C[C@H](N)C(=O)O |&1:1|'));
    expect(r.actions).toEqual([{ type: 'structure', smiles: 'C[C@H](N)C(=O)O |&1:1|', replace: false }]);
    expect(r.prose).toBe('Here it is.');
  });

  it('text that is neither a SMILES nor a CXSMILES is still left out', () => {
    expect(parseAnswer(answer('C C')).actions).toEqual([]);
    expect(parseAnswer(answer('CCO <script>')).actions).toEqual([]);
  });
});

// ---------------------------------------------------------------- copying when the clipboard is refused

describe('Copy Table ▸ the clipboard refused', () => {
  const mine: KbTable = {
    id: 'user-test', title: 'My table', about: 'A made-up table', personal: true,
    columns: [{ key: 'name', label: 'Name' }, { key: 'bp', label: 'bp', numeric: true }],
    rows: [{ name: 'Alpha', bp: '120' }],
  };

  it('the Knowledge Base says nothing was copied, not that it was', async () => {
    const flash = vi.fn();
    const host: KnowledgeBaseHost = {
      flash, readImported: async () => JSON.stringify([mine]), writeImported: async () => {}, pickTable: async () => null,
      copyText: async () => false, openUrl: () => {}, canonical: async () => null, layout: { get: () => undefined, set: () => {} },
    };
    const w = new KnowledgeBaseWindow(host);
    await w.open();
    const win = w as unknown as { current: KbTable; copy(): Promise<void> };
    win.current = w.allTables.find((t) => t.id === 'user-test')!;
    await win.copy();
    expect(flash).not.toHaveBeenCalledWith(expect.stringContaining('Copied'));
    // (copied: it says so)
    host.copyText = async () => true;
    await win.copy();
    expect(flash).toHaveBeenCalledWith(expect.stringContaining('Copied 1 row'));
  });

  it('the SI crystal page says nothing was copied, not that it was', async () => {
    const block = readCif('data_test\n_cell_length_a 5.0\n_cell_length_b 6.0\n_cell_length_c 7.0\n')[0];
    const flash = vi.fn();
    const fake = { block, data: {}, host: { flash, copyRich: async () => false } };
    const copyTable = (SiXrayPage.prototype as unknown as { copyTable(this: typeof fake): Promise<void> }).copyTable;
    await copyTable.call(fake);
    expect(flash).not.toHaveBeenCalled();
    fake.host.copyRich = async () => true;
    await copyTable.call(fake);
    expect(flash).toHaveBeenCalledWith(expect.stringContaining('Copied the crystal data table'));
  });
});

// ---------------------------------------------------------------- PubMed

describe('Add by PubMed ID ▸ messages', () => {
  it('the reason and "Are you online?" are separate sentences', async () => {
    await expect(fetchPubmed(['31234567'], async () => { throw new TypeError('Failed to fetch'); })).rejects.toThrow('Could not reach PubMed: Failed to fetch. Are you online?');
    await expect(fetchPubmed(['31234567'], async () => { throw new Error('The connection was reset.'); })).rejects.toThrow('Could not reach PubMed: The connection was reset. Are you online?');
  });

  it('says ID, as the window does', async () => {
    await expect(fetchPubmed([], async () => '{}')).rejects.toThrow('Type a PubMed ID (PMID), such as 31234567.');
    await expect(fetchPubmed(['1'], async () => JSON.stringify({ result: { uids: [] } }))).rejects.toThrow('PubMed has no article with that ID (1).');
  });
});
