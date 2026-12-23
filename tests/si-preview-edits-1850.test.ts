// @vitest-environment jsdom
//
// Several edits typed in the Live Preview within one save, near mentions and citations: the stored text is as if
// each had been saved on its own. The text is made up here. No chemistry values.
import { beforeEach, describe, expect, it } from 'vitest';
import { newDocument, type DocText } from '../src/document/document';
import { applyToRaw, editKind, printedOf } from '../src/si/preview-edit';
import type { SourceSpan } from '../src/si/source-map';
import { SiPreview } from '../src/ui/si-preview';
import './doc-mode-harness';

const SRC = 's:s-1|content|@text';
const LABELS: Record<string, string> = { '@{c-1}': '2e', '@{c-2}': '2f', '@cite{r-1}': '[1]', '^{@cite{r-2}}': '3' };
/** The text shown for stored text (each mention and citation as its label, the rest as it is), and which of it is the field's own. */
function shownOf(raw: string): { text: string; spans: SourceSpan[] } {
  let text = '';
  const spans: SourceSpan[] = [];
  for (const part of raw.split(/(\^\{@cite\{r-\d\}\}|@\{c-\d\}|@cite\{r-\d\}|\n)/)) {
    if (!part) continue;
    const label = LABELS[part] ?? (part === '\n' ? part : undefined);
    if (label === undefined) spans.push({ start: text.length, end: text.length + part.length, src: SRC });
    text += label ?? part;
  }
  return { text, spans };
}

describe('several edits in one save', () => {
  beforeEach(() => { document.body.innerHTML = ''; });
  /** The stored text after each edit (where in the text shown, and what goes there) is made in the preview, all in one save or each saved. */
  const edited = async (raw: string, edits: ((text: string) => [number, number, string])[], each = false): Promise<string> => {
    const host = document.createElement('div');
    document.body.append(host);
    let stored = raw;
    const said: string[] = [];
    const pv = new SiPreview(host, {
      flash: (m: string) => { said.push(m); }, labelOf: () => 'Text', read: async () => stored, write: async (_s: string, t: string) => { stored = t; }, refresh: () => {}, hoverSource: () => {}, pick: () => {},
    } as never);
    const { text, spans } = shownOf(raw);
    const doc = { ...newDocument(), runs: [{ text }], paras: text.split('\n').map(() => ({})) } as DocText;
    pv.show({ compiled: { doc, sources: spans, blocks: [], notes: [], custom: [] }, key: 'whole', owner: {}, editable: true } as never);
    const live = pv as never as { file: { ed: { text: string; select(a: number, b: number): void } }; ta: HTMLTextAreaElement; writeNow(): Promise<void> };
    for (const e of edits) {
      const [a, b, typed] = e(live.file.ed.text);
      live.file.ed.select(a, b);
      if (typed) for (const ch of typed) live.ta.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: ch, cancelable: true, bubbles: true }));
      else live.ta.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', cancelable: true, bubbles: true }));
      if (each) await live.writeNow();
    }
    await live.writeNow();
    expect(said).toEqual([]);
    return stored;
  };
  const cut = (words: string) => (t: string): [number, number, string] => { const a = t.indexOf(words); return [a, a + words.length, '']; };
  const last = (words: string) => (t: string): [number, number, string] => { const a = t.lastIndexOf(words); return [a, a + words.length, '']; };
  const put = (typed: string, after: string) => (t: string): [number, number, string] => { const a = t.indexOf(after) + after.length; return [a, a, typed]; };
  const both = async (raw: string, edits: ((text: string) => [number, number, string])[], want: string): Promise<void> => {
    expect(await edited(raw, edits, true)).toBe(want);
    expect(await edited(raw, edits)).toBe(want);
  };
  it('words deleted before a citation and at the end of the next paragraph leave the citation in its paragraph', () =>
    both('Intro.\nSee @cite{r-1}\nNext line.', [cut('See '), last('.')], 'Intro.\n@cite{r-1}\nNext line'));
  it('a letter deleted at the start and a space at the end leave every mention', () =>
    both('a@cite{r-1}\na@{c-1}^{@cite{r-2}} was\n@{c-2}See @cite{r-1} and ', [cut('a'), last(' ')], '@cite{r-1}\na@{c-1}^{@cite{r-2}} was\n@{c-2}See @cite{r-1} and'));
  it('a letter typed and deleted again with what follows it leaves the space after a mention', () =>
    both(', @{c-1} ', [put('Q', ''), cut('Q, ')], '@{c-1} '));
  it('a space typed over and taken back is that space deleted, not the same one past a mention', () =>
    both(' @{c-1} @{c-2}', [(t) => [t.lastIndexOf(' '), t.lastIndexOf(' ') + 1, 'x'], cut('x')], ' @{c-1}@{c-2}'));
  it('text typed after a citation goes after it when a mention before was deleted with its words', () =>
    both('x@{c-1}y / z@cite{r-1}w', [cut('y / z'), put('Q', '[1]')], 'x@{c-1}@cite{r-1}Qw'));
});

describe('Enter right after a mention', () => {
  it('in a caption, which holds one paragraph, is refused; at its end it starts text of the person\'s own', () => {
    const src = 's:s-1|caption|table:t-1', { text, spans } = shownOf('x@{c-1}a and');
    const of = (list: SourceSpan[]) => list.map((x) => ({ ...x, src }));
    expect(editKind(of(spans), 3, 3, '\n', text)).toEqual({ kind: 'locked', src });
    expect(editKind(of(spans), 3, 3, 'Q', text)).toEqual({ kind: 'field', src });
    expect(editKind(spans, 3, 3, '\n', text)).toEqual({ kind: 'field', src: SRC });
    // (also when it starts with a mention, after the words before it, or between two)
    const first = shownOf('@{c-1}a and'), two = shownOf('x@{c-1}@{c-1}y');
    expect(editKind(of(first.spans), 2, 2, '\n', first.text)).toEqual({ kind: 'locked', src });
    expect(editKind(of(two.spans), 3, 3, '\n', two.text)).toEqual({ kind: 'locked', src });
    const led = of(first.spans).map((x) => ({ ...x, start: x.start + 11, end: x.end + 11 }));
    expect(editKind(led, 11, 11, '\n', `Figure S1. ${first.text}`)).toEqual({ kind: 'custom', at: 11 });
    const end = shownOf('x@{c-1}\nNext');
    expect(editKind(of(end.spans), 3, 3, '\n', end.text)).toEqual({ kind: 'custom', at: 3 });
  });
});

describe('deleting beside a paragraph that holds only a mention or a space', () => {
  /** The stored text once the stretch from `from` up to (not with) `to` of the text shown is deleted: null when it is refused. */
  const without = (raw: string, a: number, b: number): string | null => {
    const { text, spans } = shownOf(raw), p = printedOf(text, spans, SRC);
    return applyToRaw(raw, p.printed, p.at(a), p.at(b), '', true);
  };
  it('never takes the mention with it', () => {
    for (const raw of ['One\n@{c-1}\nTwo', 'One\n@{c-1}', 'One\n@cite{r-1}\nTwo\nThree']) {
      const n = shownOf(raw).text.length;
      for (let a = 0; a < n; a++) for (let b = a + 1; b <= n; b++) expect(without(raw, a, b) ?? raw, `${JSON.stringify(raw)} without ${a} to ${b}`).toMatch(/@\{c-1\}|@cite\{r-1\}/);
    }
  });
  it('keeps the line of a paragraph with only a space when the next one is emptied', () => {
    expect(without('One\n \nTwo', 6, 9)).toBe('One\n \n');
  });
});
