// @vitest-environment jsdom
//
// The Thesaurus, the Spelling and Grammar pane and Leave as Written over a word with letters tracked as
// deleted: each works on the word as it reads, and leaves the deletion to be accepted or rejected.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { DocFile } from '../src/document/doc-file';
import { newDocument } from '../src/document/document';
import { DocProofingUI } from '../src/ui/doc-proofing-ui';
import { leftAsWritten } from '../src/text/typing';
import { plainText } from '../src/richtext';
import type { TextRun } from '../src/model';

const DEL = 'del|Researcher|2026-01-02T03:04:05Z';
const deleted = (runs: TextRun[]) => runs.filter((r) => /^del/.test(r.rev ?? '')).map((r) => r.text).join('|');
const readsNow = (runs: TextRun[]) => plainText(runs.filter((r) => !/^del/.test(r.rev ?? '')));
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function pane(runs: TextRun[], more: Record<string, unknown> = {}) {
  const f = new DocFile({ ...newDocument(), runs, paras: [{}] } as never);
  const host = { file: () => f, speller: () => null, checks: () => ({ spell: [], issues: [] }), addWord: vi.fn(), ignoreWord: vi.fn(), show() {}, flash: vi.fn(), focus() {}, ...more };
  return { f, host, ui: new DocProofingUI(host as never) };
}

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; leftAsWritten.clear(); });

describe('Thesaurus over letters tracked as deleted', () => {
  /** Looks the word at the caret (or the selection) up and picks "quick"; gives the words asked for. */
  async function pick(ui: DocProofingUI): Promise<string[]> {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => { asked.push(new URL(url).searchParams.get('rel_syn') ?? new URL(url).searchParams.get('ml') ?? ''); return { ok: true, json: async () => [{ word: 'quick' }] }; });
    await ui.lookUp();
    await settle();
    [...document.querySelectorAll<HTMLButtonElement>('.thesaurus .th-list button')].find((b) => b.textContent === 'quick')?.click();
    return [...new Set(asked)];
  }

  for (const track of [false, true]) {
    it(`looks up the word as it reads and keeps the deletion, with Track Changes ${track ? 'on' : 'off'}`, async () => {
      const cases: { runs: TextRun[]; at: [number, number]; asked: string; reads: string; gone: string }[] = [
        // letters deleted inside the word, the caret before them, after them and among them
        ...[5, 7, 9].map((x) => ({ runs: [{ text: 'A fa' }, { text: 'xyz', rev: DEL }, { text: 'st run' }], at: [x, x] as [number, number], asked: 'fast', reads: 'A quick run', gone: 'xyz' })),
        // a word replaced by another: the new word alone, the old one beside it with no space
        { runs: [{ text: 'A ' }, { text: 'slow', rev: DEL }, { text: 'fast run' }], at: [8, 8], asked: 'fast', reads: 'A quick run', gone: 'slow' },
        // a deleted space and word within it, and the word selected over them
        { runs: [{ text: 'A fa' }, { text: ' b c ', rev: DEL }, { text: 'st run' }], at: [3, 3], asked: 'fast', reads: 'A quick run', gone: ' b c ' },
        { runs: [{ text: 'A fa' }, { text: 'xyz', rev: DEL }, { text: 'st run' }], at: [2, 10], asked: 'fast', reads: 'A quick run', gone: 'xyz' },
        // nothing deleted: as ever
        { runs: [{ text: 'A fast run' }], at: [4, 4], asked: 'fast', reads: 'A quick run', gone: '' },
      ];
      for (const c of cases) {
        const { f, ui } = pane(c.runs);
        if (track) f.ed.track = () => ({ author: 'Researcher', date: '2026-02-02T00:00:00Z' }) as never;
        const before = f.t.runs;
        f.ed.select(...c.at);
        const name = JSON.stringify([c.runs, c.at]);
        expect(await pick(ui), name).toEqual([c.asked]);
        expect(readsNow(f.t.runs), name).toBe(c.reads);
        // (tracked, the word replaced is marked deleted too, round what was)
        if (track) expect(plainText(f.t.runs.filter((r) => r.rev === DEL)), name).toBe(c.gone);
        else expect(deleted(f.t.runs), name).toBe(c.gone);
        f.ed.undo();
        expect(f.t.runs, name).toEqual(before);
        document.body.innerHTML = '';
      }
    }, 60_000);
  }

  it('looks nothing up for a selection that is all deleted', async () => {
    const { f, ui, host } = pane([{ text: 'cat' }, { text: 'dog', rev: DEL }, { text: ' sat' }]);
    f.ed.select(3, 6);
    expect(await pick(ui)).toEqual([]);
    expect(host.flash).toHaveBeenCalled();
  });
});

describe('Spelling pane over letters tracked as deleted', () => {
  // "rea(c)tion" with its c deleted is flagged as "reation"
  const runs = (): TextRun[] => [{ text: 'The rea' }, { text: 'c', rev: DEL }, { text: 'tion ran.' }];
  const open = (speller: unknown) => {
    const p = pane(runs(), { checks: () => ({ spell: [[4, 12]], issues: [] }), speller: () => speller });
    p.ui.grammar = false;
    p.f.ed.select(0, 0);
    p.ui.spelling();
    const click = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.proof-pane button')].find((b) => b.textContent === label)!.click();
    return { ...p, click };
  };

  it('adds the word as it reads to the dictionary', () => {
    const { click, host } = open({ suggestions: () => [] });
    click('Add to Dictionary');
    expect(host.addWord.mock.calls).toEqual([['reation']]);
  });

  it('ignores the word as it reads', () => {
    const { click, host } = open({ suggestions: () => [] });
    click('Ignore All');
    expect(host.ignoreWord.mock.calls).toEqual([['reation']]);
  });

  it('suggests words for the word as it reads', () => {
    const suggestions = vi.fn((w: string) => (w === 'reation' ? ['reaction', 'relation'] : []));
    open({ suggestions });
    expect(suggestions.mock.calls.map((c) => c[0])).toEqual(['reation']);
    expect([...document.querySelectorAll('.proof-pane .pp-choices button')].map((b) => b.textContent)).toEqual(['reaction', 'relation']);
  });
});

describe('Leave as Written over letters tracked as deleted', () => {
  it('leaves the formula as it reads, and it is not underlined again', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Dry H' }, { text: 'xx', rev: DEL }, { text: '2O now.' }], paras: [{}] });
    const p = dm as never as { contextMenu(o: number, x: number, y: number): boolean; checksAll(): { issues: { start: number; end: number }[] } };
    f.ed.setCaret(0);
    expect(p.checksAll().issues.map((i) => [i.start, i.end])).toEqual([[4, 9]]);
    p.contextMenu(5, 10, 10);
    [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find((b) => b.textContent?.trim() === 'Leave as Written')!.click();
    expect([...leftAsWritten]).toEqual(['h2o']);
    expect(p.checksAll().issues).toEqual([]);
  }, 60_000);
});
