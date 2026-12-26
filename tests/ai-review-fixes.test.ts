// @vitest-environment jsdom
// AI settings, the Assistant and browser AI requests:
//  - Local only never follows a redirect off this computer
//  - only a block with an actions list is a proposal (backticks inside its text are fine)
//  - browser keys are matched by address throughout
//  - the Assistant never reads or writes the wrong tab or page, and never writes into an SI Project
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiAsk, aiKeyRemembered, hasAiKey, rememberAiKey, setAiKey, type AiPrefs } from '../src/ai/link';
import { parseAnswer, proposalTarget, readsDrawing, systemPrompt, type AssistantAction, type SendItem } from '../src/ai/assistant';
import { AssistantBar, type AssistantHost } from '../src/ui/assistant-bar';

const tick = () => new Promise((r) => setTimeout(r, 0));
const okReply = (text: string) => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200, headers: { 'content-type': 'application/json' } });

describe('Local only and redirects (browser)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const local: AiPrefs = { provider: 'compatible', model: 'm', base: 'http://localhost:11434/v1', localOnly: true, assistant: true };

  it('asks the browser to refuse a redirect when Local only is on', async () => {
    const fetch = vi.fn(async () => okReply('hi'));
    vi.stubGlobal('fetch', fetch);
    await aiAsk(local, { text: 'q' });
    expect((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].redirect).toBe('error');
  });

  it('leaves redirects alone when Local only is off', async () => {
    const fetch = vi.fn(async () => okReply('hi'));
    vi.stubGlobal('fetch', fetch);
    await aiAsk({ ...local, localOnly: false }, { text: 'q' });
    expect((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].redirect).toBeUndefined();
  });

  it('says so when a redirect stopped the request', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    await expect(aiAsk(local, { text: 'q' })).rejects.toThrow(/does not follow a redirect/);
  });
});

describe('what counts as a proposal', () => {
  const block = (v: unknown) => `\`\`\`json\n${JSON.stringify(v)}\n\`\`\``;

  it('is a block with an actions list; other JSON stays in the answer', () => {
    const table = block({ yields: [82, 91], note: 'average 86' });
    const a = parseAnswer(`The yields:\n\n${table}`);
    expect(a.actions).toEqual([]);
    expect(a.prose).toContain('"yields"');
    const nums = parseAnswer(`Counts:\n${block([1, 2, 3])}`);
    expect(nums.prose).toContain('[1,2,3]');
    // a proposal after such a block still counts, and the earlier block stays
    const both = parseAnswer(`${table}\nNow the change:\n${block({ actions: [{ type: 'text', text: 'x' }] })}`);
    expect(both.actions).toEqual([{ type: 'text', text: 'x', replace: false }]);
    expect(both.prose).toContain('"yields"');
    expect(both.prose).not.toContain('"actions"');
    // a bare list of typed actions is still read
    expect(parseAnswer(block([{ type: 'text', text: 'y' }])).actions).toEqual([{ type: 'text', text: 'y', replace: false }]);
  });

  it('reads a proposal whose text holds backticks and code fences', () => {
    const text = 'Run:\n```\nnpm test\n```\nand `x`.';
    for (const json of [JSON.stringify({ actions: [{ type: 'text', text, replace: true }] }), JSON.stringify({ actions: [{ type: 'text', text, replace: true }] }, null, 2)]) {
      const a = parseAnswer(`Here is the text.\n\n\`\`\`json\n${json}\n\`\`\`\nDone.`);
      expect(a.actions).toEqual([{ type: 'text', text, replace: true }]);
      expect(a.prose.replace(/\n+/g, ' ')).toBe('Here is the text. Done.');
    }
  });
});

describe('browser AI keys are matched by address', () => {
  const at = (base: string): AiPrefs => ({ provider: 'compatible', model: 'm', base, localOnly: false, assistant: false });
  const A = at('http://a.example/v1'), B = at('http://b.example/v1');
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  it('a tab key for another address does not hide the remembered key for this one', async () => {
    await setAiKey(B, 'key-b', true);
    await setAiKey(A, 'key-a', false);
    expect(await hasAiKey(A)).toBe(true);
    expect(await hasAiKey(B)).toBe(true);
  });

  it('Remember is for the address: a key remembered for another address is not this one\'s', async () => {
    await setAiKey(A, 'key-a', true);
    await setAiKey(B, 'key-b', false);
    expect(aiKeyRemembered(A)).toBe(true);
    expect(aiKeyRemembered(B)).toBe(false);
    // keeping B's key in the tab does not take away A's remembered one
    expect(await hasAiKey(A)).toBe(true);
    await rememberAiKey(B, true);
    expect(aiKeyRemembered(B)).toBe(true);
    expect(aiKeyRemembered(A)).toBe(false);
  });

  it('forgetting a key for one address leaves the other address\'s key', async () => {
    await setAiKey(A, 'key-a', true);
    await setAiKey(B, 'key-b', false);
    await setAiKey(B, '');
    expect(await hasAiKey(B)).toBe(false);
    expect(await hasAiKey(A)).toBe(true);
  });

  it('forgetting with no address takes away the key whatever address it was kept for', async () => {
    await setAiKey(A, 'key-a', true);
    await setAiKey(B, 'key-b', false);
    await setAiKey(at(''), '');
    expect(await hasAiKey(A)).toBe(false);
    expect(await hasAiKey(B)).toBe(false);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });
});

describe('the AI settings window: removing a key needs no address', () => {
  afterEach(() => { vi.resetModules(); vi.doUnmock('../src/ui/ask'); vi.doUnmock('../src/ai/link'); });

  it('is not refused for an empty address', async () => {
    const notes: string[] = [];
    const saved: unknown[] = [];
    const answers: Array<Record<string, string> | null> = [
      { provider: 'compatible', key: '', model: 'm', base: '', localOnly: 'false', look: 'bar', sendDocument: 'false', forget: 'true', remember: 'false' },
      null, // the note that follows
    ];
    vi.doMock('../src/ui/ask', () => ({ ask: async (_t: string, _f: unknown[], o: { note?: string }) => { if (o?.note) notes.push(o.note); return answers.shift() ?? null; } }));
    vi.doMock('../src/ai/link', async (orig) => ({
      ...(await orig<typeof import('../src/ai/link')>()),
      hasAiKey: async () => true,
      setAiKey: async (p: { base: string }, key: string) => { saved.push(['key', p.base, key]); },
    }));
    const { aiSettingsDialog } = await import('../src/ui/ai-settings');
    await aiSettingsDialog({ provider: 'compatible', model: 'm', base: 'http://a.example/v1', localOnly: false, assistant: false }, (p) => saved.push(['prefs', p.base]));
    expect(saved).toEqual([['key', '', ''], ['prefs', '']]);
    expect(notes.some((n) => /type the service's address/.test(n) && !/removed/.test(n))).toBe(false);
    expect(notes.some((n) => /saved key was removed/.test(n))).toBe(true);
  });
});

describe('the Assistant and the page it was asked about', () => {
  afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); sessionStorage.clear(); });

  function setup(opts: { items?: () => Promise<SendItem[] | null>; mode?: AssistantHost['mode'] } = {}) {
    const prefs: AiPrefs = { provider: 'compatible', model: 'qwen3', base: 'http://localhost:11434/v1', localOnly: true, assistant: true };
    let page = 'slide 1';
    const tab = {};
    const applied: AssistantAction[] = [];
    const host: AssistantHost = {
      prefs: () => prefs, savePrefs: () => {}, mode: opts.mode ?? (() => 'drawing'),
      items: opts.items ?? (async () => [{ id: 'selection', label: 'the selected structure as SMILES', text: 'CCO', on: true }]),
      apply: async (a) => { applied.push(a); return 'Drew the structure.'; },
      markStep: () => true, undo: () => {}, position: () => [], openSettings: async () => {}, area: () => new DOMRect(0, 0, 1000, 700),
      tab: () => tab, page: () => [tab, page],
    };
    return { bar: new AssistantBar(host), applied, go: (p: string) => { page = p; } };
  }
  const click = (bar: AssistantBar, label: string) => [...bar.el.querySelectorAll('button')].find((x) => x.textContent === label)!.click();

  it('sends nothing when the page changed while it was being read, and keeps the question', async () => {
    const fetch = vi.fn(async () => okReply('x'));
    vi.stubGlobal('fetch', fetch);
    const s = setup({ items: async () => null });
    await s.bar.show();
    const ta = s.bar.el.querySelector('textarea')!;
    ta.value = 'What is this?';
    click(s.bar, 'Send');
    await tick();
    expect(fetch).not.toHaveBeenCalled();
    expect(ta.value).toBe('What is this?');
    expect(s.bar.el.textContent).toMatch(/nothing was sent/);
  });

  it('sends nothing when another slide came to the front while the page was read', async () => {
    const fetch = vi.fn(async () => okReply('x'));
    vi.stubGlobal('fetch', fetch);
    let s!: ReturnType<typeof setup>;
    s = setup({ items: async () => { s?.go('slide 2'); return [{ id: 'selection', label: 'the selected structure as SMILES', text: 'CCO', on: true }]; } });
    await s.bar.show();
    s.go('slide 1');
    s.bar.el.querySelector('textarea')!.value = 'Hi';
    click(s.bar, 'Send');
    await tick();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not accept a proposal on another slide of the same tab', async () => {
    const answer = 'Here.\n\n```json\n{"actions":[{"type":"structure","smiles":"CCO"}]}\n```';
    vi.stubGlobal('fetch', vi.fn(async () => okReply(answer)));
    const s = setup();
    await s.bar.show();
    s.bar.el.querySelector('textarea')!.value = 'Draw ethanol';
    click(s.bar, 'Send');
    await vi.waitFor(() => expect(s.bar.el.querySelector('.ai-prop')).not.toBeNull());
    s.go('slide 2');
    click(s.bar, 'Accept');
    await tick();
    expect(s.applied).toEqual([]);
    expect(s.bar.el.textContent).toMatch(/another slide or page/);
    s.go('slide 1');
    click(s.bar, 'Accept');
    await tick();
    expect(s.applied).toHaveLength(1);
  });
});

describe('where an accepted proposal lands', () => {
  it('never in an SI Project\'s hidden drawing, and its drawing is never sent', () => {
    expect(proposalTarget('si')).toBe('copy');
    expect(proposalTarget('sheet')).toBe('copy');
    expect(proposalTarget('document')).toBe('document');
    for (const m of ['drawing', 'slides', 'design'] as const) { expect(proposalTarget(m)).toBe('drawing'); expect(readsDrawing(m)).toBe(true); }
    for (const m of ['si', 'sheet', 'document'] as const) expect(readsDrawing(m)).toBe(false);
    expect(systemPrompt('si')).toMatch(/SI Project/);
  });

  // main.ts is too large to run in a test: its Assistant functions are checked as written (as the other main.ts guards are)
  const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
  const fn = (head: string) => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(-1); return main.slice(i, main.indexOf('\n}\n', i)); };

  it('text is pasted as plain text, with a check that it landed in the same drawing', () => {
    const b = fn('async function applyAssistantAction(');
    expect(b).toContain('await pasteText(a.text, undefined, true);');
    expect(b).not.toMatch(/pasteText\(a\.text\);/);
    expect(b.indexOf('doc.contentsKey !== drawing')).toBeGreaterThan(b.indexOf('await pasteText('));
    expect(b).toContain("target === 'copy'");
  });

  it('reading the page for the question stops when another page comes to the front', () => {
    const b = fn('async function assistantItems(');
    expect(b).toContain('readsDrawing(mode)');
    const first = b.indexOf('await smilesOf(chemistryLeft(from, picked), from)');
    expect(first).toBeGreaterThan(-1);
    expect(b.slice(first)).toMatch(/if \(gone\(\)\) return null;/);
    // (after each wait: the selection, a step's species, a polymer in it, and the whole drawing)
    expect(b.match(/if \(gone\(\)\) return null;/g)!.length).toBe(4);
  });
});
