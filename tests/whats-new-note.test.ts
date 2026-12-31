// @vitest-environment jsdom
// What's New is never shown over the canvas (S86): after an update a note waits in the status bar,
// and the window opens from it, from Help ▸ What's New, or from an update on offer.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { UpdateUI as UI } from '../src/ui/update-ui';
import { RELEASES_PAGE } from '../src/updates';
import { CHANGELOG_URL } from '../src/whats-new';

const src = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
const fixed = (n: number, area = 'Canvas') => Array.from({ length: n }, (_, i) => [2, `${area}: fix number ${i + 1} works.`]);
const DATA = { versions: [
  { version: '1.4.0', date: '2026-12-29', highlights: ['Canvas: the best new thing.'], changes: [[0, 'Canvas: a new tool.'], ...fixed(30), ...fixed(20, 'Document'), [2, 'No area here.'], [4, 'Checks.']] },
  { version: '1.3.0', date: '2026-12-20', changes: [[2, 'Slides: an older fix.']] },
  { version: '1.2.0', date: '2026-12-10', changes: [[2, 'Slides: the oldest carried fix.']] },
] };
const LOG = '## 1.4.0 (2026-12-29)\n\n### Fixed\n\n- Canvas: x works.\n\n## 1.1.0 (2026-12-01)\n\n### Fixed\n\n- Canvas: a fix from long ago.\n';

/** What the app can read: its own list, and CHANGELOG.md (null: not there). */
function serve(data: unknown, log: string | null = null): ReturnType<typeof vi.fn> {
  const f = vi.fn(async (url: string) => {
    if (url === './whats-new.json' && data) return { ok: true, json: async () => data };
    if (url === CHANGELOG_URL && log !== null) return { ok: true, text: async () => log };
    throw new Error('offline');
  });
  vi.stubGlobal('fetch', f);
  return f;
}
let version = 'web';
/** The update windows, fresh: the app reads its own list once. */
async function make(opened: string[] = [], from: string | null = null): Promise<UI> {
  vi.resetModules();
  vi.doMock('../src/updates', async (orig) => ({ ...(await orig<typeof import('../src/updates')>()), appVersion: async () => version }));
  const { UpdateUI } = await import('../src/ui/update-ui');
  return new UpdateUI({ unkept: () => [], skipped: () => null, skip: () => {}, channel: () => 'latest' as const, updatedFrom: () => from, openPage: (u: string) => { opened.push(u); }, closing: async () => {} });
}
const win = () => document.querySelector<HTMLElement>('.whats-new');
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
const heads = () => [...win()!.querySelectorAll<HTMLButtonElement>('.wn-head')];
const head = (group: string, part?: string) => [...win()!.querySelectorAll<HTMLElement>('.wn-group')].find((g) => g.dataset.group === group)!
  .querySelectorAll<HTMLButtonElement>('.wn-head')[0].closest('.wn-group')!.querySelectorAll<HTMLButtonElement>(part ? '.wn-part .wn-head' : 'h3 .wn-head');
const button = (name: string, root: ParentNode = win()!) => [...root.querySelectorAll('button')].find((b) => b.textContent === name)!;
const lines = () => [...win()!.querySelectorAll<HTMLElement>('.wn-group li')].filter((l) => !l.closest('[hidden]')).map((l) => l.textContent);
const status = () => win()!.querySelector('.wn-status')!.textContent;

beforeEach(() => { version = '1.4.0'; document.body.innerHTML = '<footer id="status"><span id="hint"></span><button id="status-side"></button></footer>'; });
afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('../src/updates'); document.body.replaceChildren(); });

describe("What's New (S86)", () => {
  it('puts a note in the status bar instead of a window, and the window opens from the note, with no connection', async () => {
    serve(DATA);
    const ui = await make();
    await ui.whatsNewNote('1.2.0', '1.4.0');
    expect(win()).toBeNull();
    const note = document.getElementById('status-whats-new')!;
    expect(note.textContent).toBe('Updated to 1.4.0: What’s New');
    expect(note.nextElementSibling!.id).toBe('status-side');
    note.click();
    await settle();
    expect(document.getElementById('status-whats-new')).toBeNull();
    // both versions passed over, as one list, each change saying its version
    expect(status()).toBe('54 changes');
    expect(lines()).toContain('Slides: An older fix. 1.3.0');
    expect(win()!.textContent).not.toContain('oldest carried');
  });
  it('a version with highlights only has its note too', async () => {
    serve({ versions: [{ version: '1.4.0', date: '2026-01-02', highlights: ['Canvas: a highlight.'], changes: [] }] });
    await (await make()).whatsNewNote('1.3.0', '1.4.0');
    expect(document.getElementById('status-whats-new')).not.toBeNull();
  });
  it('no note when nothing changed for people to read, or the app carries no list', async () => {
    serve(DATA);
    await (await make()).whatsNewNote('1.4.0', '1.4.0');
    serve(null);
    await (await make()).whatsNewNote('1.3.0', '1.4.0');
    expect(document.getElementById('status-whats-new')).toBeNull();
  });
  it('the start-up path uses the note, keeps the version before, and Help has the command', () => {
    const main = src('src/main.ts');
    expect(main).toContain('setTimeout(() => void updates.whatsNewNote(before, now), 2500);');
    expect(main).toContain('if (before) updatedFrom = before;');
    expect(main).toContain("'whats-new': () => void updates.whatsNew(),");
    expect(src('index.html')).toContain('data-cmd="whats-new"');
  });
  it('Help ▸ What\'s New shows the changes since the version run before, and only the newest when none is known', async () => {
    serve(DATA);
    await (await make([], '1.2.0')).whatsNew();
    expect(status()).toBe('54 changes');
    document.querySelector('.whats-new')!.remove();
    await (await make()).whatsNew();
    expect(status()).toBe('53 changes');
    // going back to an older version is no update
    document.querySelector('.whats-new')!.remove();
    await (await make([], '1.9.0')).whatsNew();
    expect(status()).toBe('53 changes');
  });
  it('the web version has the window too', async () => {
    version = 'web';
    const opened: string[] = [];
    serve({ versions: [{ version: '', date: '2026-12-30', changes: [[0, 'Canvas: only here.']] }, ...DATA.versions] });
    await (await make(opened)).whatsNew();
    expect(opened).toEqual([]);
    expect(win()!.querySelector('.gw-title')!.textContent).toBe('What’s New in Chemweave');
    expect(lines()).toEqual(['Only here.']);
  });
  it('opens the release notes page only when no list can be read at all', async () => {
    const opened: string[] = [];
    serve(null);
    await (await make(opened)).whatsNew();
    expect(opened).toEqual([RELEASES_PAGE]);
    expect(win()).toBeNull();
    serve(null, LOG);
    await (await make(opened)).whatsNew();
    expect(opened).toHaveLength(1);
    expect(lines()).toEqual(['x works.']);
  });
});

describe("What's New: a large update", () => {
  const open = async (from: string | null = null) => { const ui = await make([], from); await ui.whatsNew(); await settle(); return ui; };

  it('lists the areas with their numbers, what was added open and long lists of fixes folded', async () => {
    serve(DATA);
    await open();
    expect([...win()!.querySelectorAll('.gw-list button')].map((b) => b.textContent)).toEqual(['Highlights', 'Canvas31', 'Document20', 'General1', 'Under the Hood1', 'All Release Notes']);
    expect(win()!.querySelector('.wn-highlights li')!.textContent).toBe('Canvas: the best new thing.');
    expect(lines()).toEqual(['A new tool.', 'No area here.']);
    expect(heads().map((h) => [h.textContent, h.getAttribute('aria-expanded')])).toContainEqual(['Fixed30', 'false']);
    head('Canvas', 'Fixed')[1].click();
    expect(lines()).toHaveLength(32);
  });
  it('reaches every change with Expand All, and Collapse All folds them', async () => {
    serve(DATA);
    await open();
    button('Expand All').click();
    expect(lines()).toHaveLength(53);
    button('Collapse All').click();
    expect(lines()).toHaveLength(0);
    expect(button('Expand All')).toBeTruthy();
  });
  it('a small update opens with everything but Under the Hood showing', async () => {
    serve({ versions: [{ version: '1.4.0', date: '', changes: [...fixed(12), [4, 'Checks.']] }] });
    await open();
    expect(lines()).toHaveLength(12);
  });
  it('filters by kind, groups by kind, and keeps the count honest', async () => {
    serve(DATA);
    await open();
    const box = [...win()!.querySelectorAll<HTMLLabelElement>('.wn-types label')].find((l) => l.textContent!.startsWith('Fixed'))!.querySelector('input')!;
    box.click();
    expect(status()).toBe('2 of 53 changes');
    button('Type').click();
    expect([...win()!.querySelectorAll('.gw-list button')].map((b) => b.textContent)).toEqual(['Highlights', 'Added1', 'Under the Hood1', 'All Release Notes']);
    expect(button('Type').getAttribute('aria-checked')).toBe('true');
  });
  it('a search opens what it finds, marks the words, and says so when nothing is found', async () => {
    serve(DATA);
    await open();
    const search = win()!.querySelector<HTMLInputElement>('.gw-search')!;
    const type = async (t: string) => { search.value = t; search.dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 160)); };
    await type('NUMBER 17 canvas');
    expect(lines()).toEqual(['Fix number 17 works.']);
    expect([...win()!.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['number', '17']);
    await type('<img src=x>');
    expect(win()!.querySelector('.wn-page')!.textContent).toContain('No changes match “<img src=x>”.');
    expect(win()!.querySelector('img')).toBeNull();
    button('Clear Search').click();
    expect(status()).toBe('53 changes');
  });
  it("shows a change's text as text, never as part of the page", async () => {
    serve({ versions: [{ version: '1.4.0', date: '', highlights: ['<b>x</b> is here'], changes: [[2, 'Canvas: <img src=x onerror=alert(1)> is kept.']] }] });
    await open();
    expect(win()!.querySelector('img')).toBeNull();
    expect(lines()).toEqual(['<img src=x onerror=alert(1)> is kept.']);
  });
  it('goes back through older versions, read from GitHub when asked for', async () => {
    const f = serve(DATA, LOG);
    await open();
    expect(f.mock.calls.flat()).not.toContain(CHANGELOG_URL);
    const since = win()!.querySelector('select')!;
    expect([...since.options].map((o) => o.textContent)).toEqual(['1.3.0, Dec 20', '1.2.0, Dec 10', 'Older Versions…']);
    since.value = '1.2.0'; since.dispatchEvent(new Event('change'));
    expect(status()).toBe('54 changes');
    since.value = 'older'; since.dispatchEvent(new Event('change'));
    await settle();
    expect([...since.options].map((o) => o.textContent)).toEqual(['1.3.0, Dec 20', '1.2.0, Dec 10', '1.1.0, Dec 1', 'All Versions']);
    expect(since.value).toBe('1.2.0');
  });
  it('a person who skipped more versions than the app carries gets them all, or is told and can try again', async () => {
    serve(DATA);
    await open('1.0.0');
    expect(status()).toBe('55 changes. Older versions couldn’t be loaded from GitHub. Try Again');
    serve(null, LOG);
    button('Try Again').click();
    await settle();
    expect(status()).toBe('56 changes');
    button('Expand All').click();
    expect(lines()).toContain('A fix from long ago. 1.1.0');
  });
  it('a search that finds a great many shows the first of each list, and the rest when asked', async () => {
    serve({ versions: [{ version: '1.4.0', date: '', changes: fixed(300) }] });
    await open();
    const search = win()!.querySelector<HTMLInputElement>('.gw-search')!;
    search.value = 'fix'; search.dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 160));
    expect(status()).toBe('300 changes');
    expect(lines()).toHaveLength(51);
    button('Show 250 More').click();
    expect(lines()).toHaveLength(300);
    expect(document.activeElement!.textContent).toBe('Fix number 51 works.');
  });
  it('marks each highlight with its version when there are several', async () => {
    serve({ versions: [{ version: '1.4.0', date: '', highlights: ['Canvas: `one`.'], changes: fixed(1) }, { version: '1.3.0', date: '', highlights: ['Canvas: two.'], changes: fixed(1) }, { version: '1.2.0', date: '', changes: fixed(1) }] });
    await open('1.2.0');
    expect([...win()!.querySelectorAll('.wn-highlights li')].map((l) => l.textContent)).toEqual(['Canvas: one. 1.4.0', 'Canvas: two. 1.3.0']);
  });
  it('keeps the window as the person left it when what GitHub has adds nothing to it', async () => {
    let done = (): void => {};
    const wait = new Promise<void>((r) => { done = r; });
    vi.stubGlobal('fetch', async (url: string) => { if (url === './whats-new.json') return { ok: true, json: async () => DATA }; await wait; return { ok: true, text: async () => LOG }; });
    await open();
    const since = win()!.querySelector('select')!;
    since.value = 'older'; since.dispatchEvent(new Event('change'));
    const h = head('Canvas', 'Fixed')[1];
    h.focus();
    done(); await settle();
    expect(document.activeElement).toBe(h);
    expect([...since.options].map((o) => o.textContent)).toContain('1.1.0, Dec 1');
  });
  it('Esc still closes it after Clear Search or Try Again, whose buttons go away', async () => {
    serve(DATA);
    await open('1.0.0');
    button('Try Again').focus(); button('Try Again').click(); await settle();
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(win()!.hidden).toBe(true);
  });
  it('reads its list again after a read that failed', async () => {
    serve(null);
    const ui = await open();
    expect(win()).toBeNull();
    serve(DATA);
    await ui.whatsNew();
    expect(win()!.hidden).toBe(false);
  });
  it('is a window of its own: what is pasted or pressed in it is not for the drawing behind', async () => {
    const { keyNotForPage } = await import('../src/ui/window-drop');
    serve(DATA);
    await open();
    let not = false;
    window.addEventListener('paste', (e) => { not = keyNotForPage(e); }, { once: true });
    expect(win()!.contains(document.activeElement)).toBe(true);
    document.activeElement!.dispatchEvent(new Event('paste', { bubbles: true }));
    expect(not).toBe(true);
  });
  it('comes back onto the screen when the app is made narrower', async () => {
    serve(DATA);
    await open();
    const w = win()!, was = window.innerWidth;
    w.style.left = '1300px';
    w.getBoundingClientRect = () => ({ left: parseFloat(w.style.left), top: 70, width: 400, height: 300 }) as DOMRect;
    try {
      window.innerWidth = 1000; window.dispatchEvent(new Event('resize'));
      expect(w.style.left).toBe('600px');
    } finally { window.innerWidth = was; }
  });
  it('shows every version there is, once GitHub has been read, and reads it once however often it is asked', async () => {
    const f = serve(DATA, LOG);
    await open();
    const since = win()!.querySelector('select')!;
    for (let i = 0; i < 3; i++) { since.value = 'older'; since.dispatchEvent(new Event('change')); }
    await settle();
    expect(f.mock.calls.flat().filter((u) => u === CHANGELOG_URL)).toHaveLength(1);
    expect([...since.options].at(-1)!.textContent).toBe('All Versions');
    since.value = '0'; since.dispatchEvent(new Event('change'));
    expect(status()).toBe('56 changes');
    expect(since.selectedOptions[0].textContent).toBe('All Versions');
  });
  it('closes with Esc, and opens again as new', async () => {
    serve(DATA);
    const ui = await open();
    head('Canvas')[0].click();
    win()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(win()!.hidden).toBe(true);
    await ui.whatsNew();
    expect(win()!.hidden).toBe(false);
    expect(document.querySelectorAll('.whats-new')).toHaveLength(1);
    expect(head('Canvas')[0].getAttribute('aria-expanded')).toBe('true');
  });
});

describe('an update on offer', () => {
  const offer = (ui: UI, notes: string) => (ui as unknown as { offer(r: unknown): void }).offer({ version: '1.5.0', notes, install: async () => {} });
  it("has What's New, with every change since the version running, the notes' own left-out ones too", async () => {
    serve(DATA, '## 1.5.0 (2026-12-31)\n\n### Fixed\n\n- Canvas: one works.\n- Canvas: two works.\n\n' + LOG);
    offer(await make(), '### Highlights\n\n- Canvas: the main thing.\n\n### Fixed\n\n- Canvas: one works.\n- …and 1 more (every one is in CHANGELOG.md)');
    const card = document.querySelector('.update-box')!;
    expect(card.querySelector('p')!.textContent).toContain('Canvas: the main thing.');
    expect(card.querySelector('p')!.textContent).not.toMatch(/^Highlights/);
    button('What’s New', card).click();
    await settle();
    expect(win()!.querySelector('.gw-title')!.textContent).toBe('What’s New in Chemweave 1.5.0');
    expect(lines()).toEqual(['One works.', 'Two works.']);
    // the offer, which would lie over the window, waits and is back when it closes
    expect((card as HTMLElement).hidden).toBe(true);
    button('×').click();
    expect(card.isConnected && !(card as HTMLElement).hidden).toBe(true);
  });
  it('shows what the notes have, and says how many are missing, when GitHub cannot be reached', async () => {
    serve(DATA);
    offer(await make(), '### Fixed\n\n- Canvas: one works.\n- …and 7 more (every one is in CHANGELOG.md)');
    button('What’s New', document.querySelector('.update-box')!).click();
    await settle();
    expect(status()).toBe('1 change. 7 more changes couldn’t be loaded from GitHub. Try Again');
  });
  it('says that the versions in between are missing, not older ones, when GitHub cannot be reached', async () => {
    serve(DATA);
    offer(await make(), '### Fixed\n\n- Canvas: one works.');
    button('What’s New', document.querySelector('.update-box')!).click();
    await settle();
    expect(status()).toBe('1 change. Any versions between 1.4.0 and 1.5.0 couldn’t be loaded from GitHub. Try Again');
  });
  it("says so when GitHub's list is behind the update, whose skipped versions it can't know", async () => {
    serve(DATA, LOG);
    const ui = await make();
    (ui as unknown as { offer(r: unknown): void }).offer({ version: '1.6.0', notes: '### Fixed\n\n- Canvas: one works.', install: async () => {} });
    button('What’s New', document.querySelector('.update-box')!).click();
    await settle();
    expect(status()).toBe('1 change. Any versions between 1.4.0 and 1.6.0 aren’t listed on GitHub yet. Try Again');
    // and the list is read again, now with both
    serve(DATA, '## 1.6.0 (2026-12-31)\n\n### Fixed\n\n- Canvas: one works.\n\n## 1.5.0 (2026-12-30)\n\n### Fixed\n\n- Canvas: a skipped one works.\n\n' + LOG);
    button('Try Again').click();
    await settle();
    expect(status()).toBe('2 changes');
    expect(lines()).toContain('A skipped one works. 1.5.0');
  });
  it('a failed install keeps its card, with the reason, in sight beside the window', async () => {
    serve(DATA);
    const ui = await make();
    (ui as unknown as { offer(r: unknown): void }).offer({ version: '1.5.0', notes: '', install: async () => { throw new Error('no disk space'); } });
    const card = document.querySelector<HTMLElement>('.update-box')!;
    button('Install and Restart', card).click();
    await settle();
    await ui.whatsNew();
    window.dispatchEvent(new Event('resize'));
    expect(card.hidden).toBe(false);
    expect(card.textContent).toContain('no disk space');
  });
});

describe('where the list comes from', () => {
  it("the desktop app's security policy lets it read CHANGELOG.md, and nothing else there", () => {
    const csp = JSON.parse(src('src-tauri/tauri.conf.json')).app.security.csp['connect-src'] as string;
    expect(csp.split(' ').filter((s) => s.includes('github'))).toEqual([CHANGELOG_URL]);
  });
  it('every build that people get makes the list first, with the whole history', () => {
    for (const f of ['desktop-build.yml', 'pages.yml', 'ios.yml']) {
      const wf = src(`.github/workflows/${f}`);
      expect(wf, f).toContain('node scripts/changelog.mjs app public/whats-new.json');
      expect(wf.split('actions/checkout@v7')[1].slice(0, 60), f).toContain('fetch-depth: 0');
    }
  });
});
