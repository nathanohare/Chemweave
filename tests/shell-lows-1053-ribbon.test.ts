// @vitest-environment jsdom
//
// Batch 1053: Customize the Ribbon, a command from the list on the left dropped back where it
// already is in a group of your own. The ribbon and the editor are built in the test; the drag
// itself is stood in for (its drop is called as the drag would call it).

import { beforeAll, describe, expect, it, vi } from 'vitest';

const drags: { drop(w: { kind: string; at?: number }): void; cancel?(): void }[] = [];
vi.mock('../src/ui/tile-drag', async (orig) => {
  const real = await orig<Record<string, unknown>>();
  return { ...real, dragTile: (_e: unknown, o: { drop(w: { kind: string; at?: number }): void; cancel?(): void }) => { drags.push(o); } };
});

beforeAll(() => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
  proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});

function docRibbon(): void {
  document.body.innerHTML = '<div id="doc-ribbon" class="ribbon"><div class="rb-tabs"><button data-doc-tab="home">Home</button><button data-doc-tab="insert">Insert</button></div>'
    + '<div class="rb-panel" data-doc-panel="home"><div class="rb-group"><div class="rb-row"><button data-doc="paste">Paste</button></div><div class="rb-label">Clipboard</div></div></div>'
    + '<div class="rb-panel" data-doc-panel="insert"><div class="rb-group"><div class="rb-row"><button data-doc="table">Table</button></div><div class="rb-label">Tables</div></div></div></div>';
}

describe('Customize the Ribbon ▸ a command dropped from the list back where it is in your group', () => {
  it('moves nothing and leaves no step for Undo', async () => {
    const { readRibbons } = await import('../src/ui/ribbon-custom');
    const { RibbonEditor } = await import('../src/ui/ribbon-editor');
    docRibbon();
    let prefs: Record<string, unknown> = { doc: { own: { x: { title: 'Mine', items: ['doc:paste', 'doc:table'] } } } };
    const set = vi.fn((p: Record<string, unknown>) => { prefs = p; });
    const ed = new RibbonEditor({ ribbons: () => readRibbons(['doc']), get: () => prefs, set, menus: () => [], jiggle: () => false } as never);
    ed.open('doc');
    const inside = ed as unknown as { group: string | null; draw(): void; press(e: unknown, key: string, from: number | null, el: HTMLElement): void };
    inside.group = 'own:x';
    inside.draw();
    // Paste, from the list on the left, dropped before itself (first) and after itself (before Table)
    for (const at of [0, 1]) {
      inside.press(new MouseEvent('pointerdown'), 'doc:paste', null, document.createElement('div'));
      drags.pop()!.drop({ kind: 'at', at });
    }
    expect(set).not.toHaveBeenCalled();
    // (dropped after Table, it does move)
    inside.press(new MouseEvent('pointerdown'), 'doc:paste', null, document.createElement('div'));
    drags.pop()!.drop({ kind: 'at', at: 2 });
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('a command put at the end where it is last already, or a tab dropped where it is, leaves no step either', async () => {
    const { readRibbons } = await import('../src/ui/ribbon-custom');
    const { RibbonEditor } = await import('../src/ui/ribbon-editor');
    docRibbon();
    let prefs: Record<string, unknown> = { doc: { own: { x: { title: 'Mine', items: ['doc:paste', 'doc:table'] } } } };
    const set = vi.fn((p: Record<string, unknown>) => { prefs = p; });
    const ed = new RibbonEditor({ ribbons: () => readRibbons(['doc']), get: () => prefs, set, menus: () => [], jiggle: () => false } as never);
    ed.open('doc');
    const inside = ed as unknown as { group: string | null; draw(): void; put(keys: string[]): boolean };
    inside.group = 'own:x';
    inside.draw();
    // (what the list's Add button puts for Table, last already)
    expect(inside.put(['doc:paste', 'doc:table'])).toBe(false);
    inside.group = null;
    inside.draw();
    // each tab dropped just before and just after itself
    const tabs = [...document.querySelectorAll<HTMLElement>('.rbe-tab')];
    expect(tabs.length).toBeGreaterThan(1);
    tabs[0].dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    drags.pop()!.drop({ kind: 'at', at: 0 });
    document.querySelectorAll<HTMLElement>('.rbe-tab')[1].dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    drags.pop()!.drop({ kind: 'at', at: 1 });
    expect(set).not.toHaveBeenCalled();
  });

  it('a drag of a tab or a command taken away (pointercancel) draws the editor again, changing nothing', async () => {
    // (batch 1455: the drag's cancel, which puts the grid back, was not tried)
    const { readRibbons } = await import('../src/ui/ribbon-custom');
    const { RibbonEditor } = await import('../src/ui/ribbon-editor');
    docRibbon();
    let prefs: Record<string, unknown> = { doc: { own: { x: { title: 'Mine', items: ['doc:paste'] } } } };
    const set = vi.fn((p: Record<string, unknown>) => { prefs = p; });
    const ed = new RibbonEditor({ ribbons: () => readRibbons(['doc']), get: () => prefs, set, menus: () => [], jiggle: () => false } as never);
    ed.open('doc');
    const inside = ed as unknown as { group: string | null; draw(): void; press(e: unknown, key: string, from: number | null, el: HTMLElement): void };
    inside.group = null;
    inside.draw();
    const draw = vi.spyOn(inside, 'draw');
    document.querySelector<HTMLElement>('.rbe-tab')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    drags.pop()!.cancel!();
    expect(draw).toHaveBeenCalledTimes(1);
    inside.group = 'own:x';
    inside.draw();
    draw.mockClear();
    inside.press(new MouseEvent('pointerdown'), 'doc:paste', 0, document.createElement('div'));
    drags.pop()!.cancel!();
    expect(draw).toHaveBeenCalledTimes(1);
    expect(set).not.toHaveBeenCalled();
  });
});
