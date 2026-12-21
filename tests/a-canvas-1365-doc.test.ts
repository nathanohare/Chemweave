// @vitest-environment jsdom
//
// The document's right-click menu on a link while another link is selected (coordinators #1365, the same slip as in the
// Canvas's text boxes). Failed before the fix.
import { afterEach, describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';

afterEach(() => { document.body.innerHTML = ''; });

describe('Right-clicking a link in a document', () => {
  it('Remove Link takes off the link clicked, not the one selected', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Alpha', link: 'https://a.example.org' }, { text: ' and ' }, { text: 'Beta', link: 'https://b.example.org' }] });
    const inside = dm as unknown as { ed: { select(a: number, b: number): void }; contextMenu(offset: number, x: number, y: number): boolean };
    inside.ed.select(0, 5);
    expect(inside.contextMenu(12, 0, 0)).toBe(true);
    [...document.querySelectorAll<HTMLElement>('button, [role=menuitem]')].find((b) => b.textContent === 'Remove Link')!.click();
    expect(f.ed.t.runs.map((r) => r.link).filter(Boolean)).toEqual(['https://a.example.org']);
  }, 60_000);

  it('inside a selection of two links, keeps the selection for Cut and Copy and takes off only the one clicked', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Alpha', link: 'https://a.example.org' }, { text: ' and ' }, { text: 'Beta', link: 'https://b.example.org' }] });
    const inside = dm as unknown as { ed: { start: number; end: number; select(a: number, b: number): void }; contextMenu(offset: number, x: number, y: number): boolean };
    inside.ed.select(0, 14);
    inside.contextMenu(12, 0, 0);
    expect([inside.ed.start, inside.ed.end]).toEqual([0, 14]);
    [...document.querySelectorAll<HTMLElement>('button, [role=menuitem]')].find((b) => b.textContent === 'Remove Link')!.click();
    expect(f.ed.t.runs.map((r) => r.link).filter(Boolean)).toEqual(['https://a.example.org']);
  }, 60_000);
});
