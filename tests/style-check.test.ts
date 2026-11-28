// @vitest-environment jsdom
// Developer ▸ Style Check: the rules it applies to the window as drawn. Title Case follows the
// Chicago Manual of Style, 17th ed., 8.159 (short conjunctions, articles and prepositions lower case
// unless first or last); spellings are the UI text lint's own list (scripts/ui-text-spelling.mjs).
import { afterEach, describe, expect, it } from 'vitest';
import { BRITISH as LINT_BRITISH, checkText } from '../scripts/lint-ui-text.mjs';
import { britishIn, findProblems, notTitleCase, problemsText } from '../src/ui/style-check';

afterEach(() => { document.body.innerHTML = ''; });

describe('Title Case', () => {
  it('finds the words that should start with a capital', () => {
    expect(notTitleCase('Insert new slide')).toEqual(['new', 'slide']);
    expect(notTitleCase('Save as Template…')).toEqual([]);
    expect(notTitleCase('Structure to Name')).toEqual([]);
    // first and last words always take a capital
    expect(notTitleCase('Zoom in')).toEqual(['in']);
    // written as they are: pH, m/z, 3-D, iPad
    expect(notTitleCase('Show pH and m/z in 3-D on iPad')).toEqual([]);
  });
});

describe('British spellings', () => {
  it('uses the same list as the UI text lint, so the two never disagree', async () => {
    const { BRITISH } = await import('../scripts/ui-text-spelling.mjs');
    expect(BRITISH).toBe(LINT_BRITISH);
    for (const w of ['Colour', 'centre', 'Analyse', 'greyed', 'labelled']) {
      expect(britishIn(`The ${w} here`)).toEqual([w]);
      expect(checkText(`The ${w} here`).some((p: { rule: string }) => p.rule === 'UI rule 2')).toBe(true);
    }
    expect(britishIn('Color, center, analyze, gray, labeled')).toEqual([]);
  });
});

describe('findProblems', () => {
  function shows(): void {
    // jsdom has no layout: give every element a size inside the window
    for (const el of Array.from(document.querySelectorAll('*'))) {
      el.getBoundingClientRect = () => ({ left: 10, top: 10, width: 80, height: 20, right: 90, bottom: 30, x: 10, y: 10, toJSON: () => ({}) }) as DOMRect;
      el.getClientRects = () => [el.getBoundingClientRect()] as unknown as DOMRectList;
    }
  }

  it('marks a British spelling and a command not in Title Case in the ribbon, but not in a drawing or a text box', () => {
    document.body.innerHTML = `<div class="ribbon"><button id="a" title="Fill colour">Fill</button><button id="b">Insert new slide</button></div>
      <svg><text>colour</text></svg><input value="colour">`;
    shows();
    const p = findProblems();
    expect(p.map((x) => [x.el.id, x.rule])).toEqual(expect.arrayContaining([['a', 'UI rule 1'], ['b', 'S70']]));
    expect(p.every((x) => x.el.id === 'a' || x.el.id === 'b')).toBe(true);
    expect(problemsText(p, 'ctx')).toMatch(/^ctx\n\n1\. \[/);
  });

  it('says so when there is nothing to fix', () => {
    expect(problemsText([], 'ctx')).toBe('ctx\n\nNo style problems found.');
  });
});
