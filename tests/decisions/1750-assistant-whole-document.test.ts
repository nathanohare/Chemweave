// @vitest-environment jsdom
//
// Decision (#1750): the Assistant's whole document is off after each question unless Settings, or the list
// beside it for the file in front, says otherwise: off after each question, on until turned off, or on whenever no text
// is selected, as Settings has it or as set in the Assistant for the file in front.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssistantBar, type AssistantHost } from '../../src/ui/assistant-bar';
import { clearRequestLog, type SendItem } from '../../src/ai/assistant';
import { DEFAULT_AI, parseAiPrefs, wholeDocumentOf, wholeDocumentPrefs, type AiPrefs, type WholeDocument } from '../../src/ai/link';

afterEach(() => { vi.unstubAllGlobals(); clearRequestLog(); document.body.replaceChildren(); });

const LABEL = "the whole document's text";

function setup(whole: WholeDocument) {
  const sent: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.stringify(init.body).includes('WHOLE BODY') ? 'whole' : 'no');
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Fine.' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const prefs: AiPrefs = { provider: 'compatible', model: 'qwen3', base: 'http://localhost:11434/v1', localOnly: true, assistant: true, ...wholeDocumentPrefs(whole) };
  const at = { tab: {} as object, selected: false };
  const host: AssistantHost = {
    prefs: () => prefs, savePrefs: () => {}, mode: () => 'document',
    items: async (): Promise<SendItem[]> => [
      ...(at.selected ? [{ id: 'text' as const, label: 'the selected text', text: 'SOME WORDS', on: true }] : []),
      { id: 'document', label: LABEL, text: 'WHOLE BODY', on: false },
    ],
    apply: async () => '', markStep: () => true, undo: () => {}, openSettings: async () => {}, area: () => new DOMRect(0, 0, 1000, 700), tab: () => at.tab,
  };
  const bar = new AssistantBar(host);
  const chip = () => [...bar.el.querySelectorAll<HTMLButtonElement>('.ai-chip')].find((c) => c.textContent === LABEL)!;
  const on = () => chip().getAttribute('aria-pressed') === 'true';
  const list = () => bar.el.querySelector<HTMLSelectElement>('.ai-whole')!;
  const ask = async () => {
    const n = sent.length;
    bar.el.querySelector('textarea')!.value = 'Summarize it';
    [...bar.el.querySelectorAll('button')].find((b) => b.textContent === 'Send')!.click();
    await vi.waitFor(() => expect(sent.length).toBe(n + 1));
  };
  const choose = async (v: WholeDocument) => {
    list().value = v;
    list().dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 0));
  };
  return { bar, at, sent, chip, on, list, ask, choose };
}

describe('decision: Assistant ▸ whole document', () => {
  it('off after each question: sent with the one it was turned on for only', async () => {
    const s = setup('once');
    await s.bar.show();
    s.chip().click();
    await s.ask();
    await s.ask();
    expect(s.sent).toEqual(['whole', 'no']);
  });

  it('stays on until turned off', async () => {
    const s = setup('stay');
    await s.bar.show();
    expect(s.on()).toBe(false);
    s.chip().click();
    await s.ask();
    await s.ask();
    s.chip().click();
    await s.ask();
    expect(s.sent).toEqual(['whole', 'whole', 'no']);
  });

  it('on when no text is selected, unless turned off', async () => {
    const s = setup('always');
    await s.bar.show();
    await s.ask();
    s.at.selected = true;
    await s.ask();
    s.at.selected = false;
    await s.ask();
    s.chip().click();
    await s.ask();
    expect(s.sent).toEqual(['whole', 'no', 'whole', 'no']);
  });

  it('is set in the Assistant for the file in front only', async () => {
    const s = setup('once');
    await s.bar.show();
    const first = s.at.tab;
    expect([...s.list().options].map((o) => o.text)).toEqual(['Off after each question', 'Stays on until turned off', 'On when no text is selected']);
    expect(s.list().value).toBe('once');
    await s.choose('always');
    expect(s.on()).toBe(true);
    await s.ask();
    s.at.tab = {};
    await s.ask();
    expect(s.list().value).toBe('once');
    s.at.tab = first;
    await s.ask();
    expect(s.list().value).toBe('always');
    expect(s.sent).toEqual(['whole', 'no', 'whole']);
  });

  it('is not turned off by choosing that it stays on, and the list keeps the keys', async () => {
    const s = setup('always');
    document.body.append(s.bar.el);
    await s.bar.show();
    s.list().focus();
    await s.choose('stay');
    expect(document.activeElement).toBe(s.list());
    await s.ask();
    expect(s.sent).toEqual(['whole']);
  });

  it('is kept in the settings, one that sent it with every question still doing so', () => {
    expect(wholeDocumentOf(DEFAULT_AI)).toBe('once');
    for (const v of ['once', 'stay', 'always'] as const) expect(wholeDocumentOf(parseAiPrefs(JSON.parse(JSON.stringify({ provider: 'openai', ...wholeDocumentPrefs(v) }))))).toBe(v);
    expect(wholeDocumentOf(parseAiPrefs({ provider: 'openai', sendDocument: true }))).toBe('always');
    expect(wholeDocumentOf(parseAiPrefs({ keepDocument: 'yes' }))).toBe('once');
  });
});
