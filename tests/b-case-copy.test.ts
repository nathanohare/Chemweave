// @vitest-environment jsdom
//
// Letters outside Unicode's basic plane (two code units each), joiners and soft hyphens in a word: Change Case and a
// character style at the cursor; and a copy that draws nothing, made while another waits, on the desktop app.
import { describe, expect, it, vi } from 'vitest';

const during = vi.hoisted(() => ({ edit: null as (() => void) | null }));
vi.hoisted(() => Object.defineProperty(globalThis.navigator, 'userAgent', { value: 'Windows', configurable: true }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async () => null }));
vi.mock('../src/render/picture-fx', async (orig) => ({ ...(await orig<object>()), fxPicturesReady: async () => { during.edit?.(); } }));

import { docMode } from './doc-mode-harness';
import { wordAt } from '../src/text/layout';
import { newDocument } from '../src/document/document';
import { copyDrawing } from '../src/io/clipboard';
import { Doc } from '../src/model';
import { changeCase, plainText, type CaseMode } from '../src/richtext';
import { DocumentMode } from '../src/ui/doc-mode';

// (U+1D465, MATHEMATICAL ITALIC SMALL X, which has no capital; U+10428 and U+10400, DESERET SMALL and CAPITAL LETTER
// LONG I, a pair of cases: The Unicode Standard, UnicodeData.txt)
const X = '\u{1d465}', SMALL = '\u{10428}', CAPITAL = '\u{10400}';

describe('Change Case', () => {
  const cased = (text: string, mode: CaseMode, a = 0, b = text.length) => plainText(changeCase([{ text }], a, b, mode));
  it('takes a letter of two code units for one letter', () => {
    expect(cased(`${X}bar and ${X}`, 'title')).toBe(`${X}bar And ${X}`);
    expect(cased(`${X}bar. ${X}bar`, 'sentence')).toBe(`${X}bar. ${X}bar`);
    expect(cased(SMALL + SMALL, 'title')).toBe(CAPITAL + SMALL);
    expect(cased(SMALL, 'upper')).toBe(CAPITAL);
    expect(cased(CAPITAL + SMALL, 'toggle')).toBe(SMALL + CAPITAL);
    // (the part selected alone, and never half of a letter)
    expect(cased(SMALL + SMALL, 'upper', 2, 4)).toBe(SMALL + CAPITAL);
    expect(cased(SMALL + SMALL, 'upper', 0, 3)).toBe(CAPITAL + SMALL);
  });
  it('goes on with a word past a soft hyphen or a joiner', () => {
    expect(cased('re\u00adaction co\u200dop', 'title')).toBe('Re\u00adaction Co\u200dop');
    expect(cased('re\u00adaction', 'sentence')).toBe('Re\u00adaction');
    expect(cased('one. \u00adtwo', 'sentence')).toBe('One. \u00adTwo');
    expect(cased('don\'\u00adt a\u2060b', 'title')).toBe('Don\'\u00adt A\u2060b');
    for (const at of [1, 5]) expect(wordAt('a re\u00adaction b', at + 2)).toEqual([2, 11]);
  });
  it('is quick on a long text', () => {
    const t = performance.now();
    expect(cased(`a${'\u00ad'.repeat(200000)}b`, 'title')).toHaveLength(200002);
    expect(performance.now() - t).toBeLessThan(5000);
  });
});

describe('Change Case with changes tracked', () => {
  it('marks whole letters, which a saved document keeps', async () => {
    const { f } = await docMode({ runs: [{ text: `${SMALL} ab` }], paras: [{}] });
    f.ed.track = () => ({ author: 'Researcher', date: '2026-01-01T00:00:00Z' }) as never;
    f.ed.select(0, f.ed.text.length);
    f.ed.changeCase('upper');
    const texts = f.t.runs.map((r) => r.text);
    expect(texts.join('')).toBe(`${SMALL}${CAPITAL} abAB`);
    for (const t of texts) expect(t).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/);
  }, 60_000);
});

describe('a character style at the cursor', () => {
  it('is given to a word with letters of two code units', () => {
    const given = (text: string, at: number) => {
      const said: string[] = [], runs: string[] = [];
      const ed = { text, start: at, end: at, update: (t: { runs: { text: string; cstyle?: string }[] }) => runs.push(t.runs.filter((r) => r.cstyle).map((r) => r.text).join('')) };
      const t = { ...newDocument(), runs: [{ text }] };
      (DocumentMode.prototype as unknown as { applyCharStyle(id: string): void }).applyCharStyle.call({ file: { t, box: null }, ed, host: { flash: (m: string) => said.push(m) }, focus: () => {} } as never, 'Strong');
      return runs[0] ?? said[0];
    };
    const text = `if ${X}bar is`;
    for (const at of [3, 5, 6, 8]) expect(given(text, at)).toBe(`${X}bar`);
    for (const w of ['re\u00adaction', 'co\u200dop']) for (const at of [2, 4, 7]) expect(given(`a ${w}\u00ad`, Math.min(at, w.length + 2))).toContain(w);
    // (an emoji is no word)
    expect(given('a \u{1f600} b', 4)).toMatch(/^Select the text/);
  });
});

describe('Copy on the desktop app', () => {
  it('goes on when a stray carbon that draws nothing is copied meanwhile', async () => {
    const shown = new Doc(), stray = new Doc();
    shown.bulk(() => {
      shown.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'data:image/png;base64,iVBORw0KGgo=', px: { w: 4, h: 1 }, fx: { recolor: { kind: 'grey' } } } as never);
      shown.addCaption({ x: 0, y: 40, runs: [{ text: 'Shown' }], justify: 'left' });
    });
    stray.bulk(() => stray.addAtom(0, 0, 6, { bare: true }));
    let later: Promise<string> | null = null;
    during.edit = () => { during.edit = null; later = copyDrawing(stray, null); };
    const said = await copyDrawing(shown, null).catch(() => 'went on to the bitmap, which jsdom draws none of');
    expect(await later).toMatch(/nothing/i);
    expect(said).not.toMatch(/something else was copied/i);
  });
});
