// @vitest-environment jsdom
// Editing and Document findings (coordinators #2995): the article check with a hyphen of another kind, a letter with a
// bar over it at the start of a sentence, Leave as Written and Ignore reaching every open tab, and what Change to Line
// draws. The text and structures are made up here; no chemistry values.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { grammarIssues } from '../src/text/grammar';
import { leftAsWritten, onTypingPrefs } from '../src/text/typing';
import { fixWarning } from '../src/warnings/drawing';
import { plainMeasure } from '../src/chem/reaction';

const NB = '\u2011', BAR = '\u0304';
const kinds = (text: string) => grammarIssues(text).map((i) => `${i.kind}: ${i.message}`);

describe('Spelling and chemistry check ▸ the article before a word', () => {
  it('reads a non-breaking hyphen as a hyphen', () => {
    expect(kinds(`We ran a X${NB}ray study.`)).toEqual(['article: “an” before a vowel sound']);
    expect(kinds(`We ran an X${NB}ray study.`)).toEqual([]);
    // (the same word with a plain hyphen, for comparison)
    expect(kinds('We ran a X-ray study.')).toEqual(['article: “an” before a vowel sound']);
  });

  it('reads R as the letter it is said as, like the other R groups', () => {
    // ("an R–X bond", said "an arr ex": R joins F, H, L, M, N, S and X, which the check already knew)
    expect(kinds('We made a R\u2013X bond.')).toEqual(['article: “an” before a vowel sound']);
    expect(kinds('We made an R\u2013X bond.')).toEqual([]);
  });

  it('still leaves a label written with such a hyphen alone', () => {
    // (the "a" of "2‑a" is part of the peak's name, not the article before "apple")
    expect(kinds(`The 2${NB}a apple smell was faint.`)).toEqual([]);
  });
});

describe('Spelling and chemistry check ▸ a sentence starting with a small letter', () => {
  it('leaves a letter with a bar over it, which stands for a mean', () => {
    expect(kinds(`Then the mean. x${BAR} was 5.`)).toEqual([]);
    // (the same letter and bar written as one character, as text that has been put together gives it)
    expect(kinds('Then the mean. ȳ was 5.')).toEqual([]);
  });

  it('still asks for a capital where the word is a word', () => {
    expect(kinds('Then the mean. values were higher.')).toEqual(['small-letter: A sentence starting with a small letter']);
  });
});

describe('Leave as Written ▸ in one place', () => {
  it('tells every open document, caption and project, not only the one it was chosen in', async () => {
    // (loaded here so that this file still runs on the code before the fix, where there is no such command)
    const { leaveAsWritten } = await import('../src/text/typing');
    const told: string[] = [];
    const off = onTypingPrefs(() => told.push('told'));
    try {
      const word = `Zz${Math.random().toString(36).slice(2, 8)}`;
      leaveAsWritten(word);
      expect(leftAsWritten.has(word.toLowerCase())).toBe(true);
      expect(told).toHaveLength(1);
      // (the same word again changes nothing, so nothing is checked again for it)
      leaveAsWritten(word.toUpperCase());
      expect(told).toHaveLength(1);
    } finally {
      off();
    }
  });
});

describe('Change to Line ▸ on a bond on its own', () => {
  /** A drawing of one bond, with these settings on its atoms and bond. */
  const oneBond = (extra: Record<string, unknown>) => {
    const d = new Doc();
    let id = 0;
    d.bulk(() => {
      const a = d.addAtom(0, 0, 6, extra as never), b = d.addAtom(30, 0, 6, extra as never);
      id = d.addBond(a.id, b.id, 1, (extra.display as never) ?? 'solid', extra as never).id;
    });
    d.begin('Change to Line');
    const made = fixWarning(d, { kind: 'bond', id, f: { type: 'structure.lone-bond', text: '', fix: 'line' } } as never, plainMeasure(d));
    d.commit();
    return made && d.shapes.get(made.shape)!;
  };

  it('draws a bold bond as a line of the same width', () => {
    const d = new Doc();
    expect(oneBond({ display: 'bold' })!.lineWidth).toBe(d.style.boldWidth);
  });

  it('keeps the width of a structure drawn at its own settings', () => {
    const d = new Doc();
    expect(oneBond({ s: 2 })!.lineWidth).toBe(d.style.lineWidth * 2);
  });

  it('draws a dashed bond as a dashed line', () => {
    expect(oneBond({ display: 'dash' })!.dashed).toBe(true);
  });

  it('leaves an ordinary bond to the drawing’s own line width', () => {
    expect(oneBond({})!.lineWidth).toBeUndefined();
  });
});
