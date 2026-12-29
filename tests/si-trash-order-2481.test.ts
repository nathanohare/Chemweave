// @vitest-environment jsdom
//
// What comes back from an SI project's Trash goes among those it stood between, not to the number it had, when the others were moved
// since (coordinators #2481); a drawing printed over very many pages is looked through once (#2243); and links in the cells of
// the Live Preview (#2229). No chemistry values.
import { describe, expect, it } from 'vitest';
import './doc-mode-harness';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { itemsToSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';
import { emptyTable } from '../src/table';
import { SiPreview } from '../src/ui/si-preview';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { listTrash, restoreFromTrash } from '../src/si/trash';

async function project(): Promise<{ p: SiProject; data: string }> {
  const f = new MemoryFolder('Example');
  f.files.set('project.json', new TextEncoder().encode(JSON.stringify({ format_version: 1, title: 'Example', section_tree: [] })));
  const p = await SiProject.open(f);
  const s = await p.addSection('data', 'Compounds');
  return { p, data: s.id };
}

describe('something restored from the Trash after the others were moved', () => {
  it('goes back between its old neighbors: a compound', async () => {
    const { p, data } = await project(), ids: string[] = [];
    for (const n of ['A', 'B', 'C', 'D']) ids.push((await p.addCompound(data, undefined, n)).id);
    const names = (): string => p.section(data).items.map((x) => 'ABCD'[ids.indexOf(x.id)]).join('');
    await p.deleteCompound(ids[2]);
    await p.moveCompound(ids[3], data, 0);
    expect(names()).toBe('DAB');
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    // (after B; its number, 2, would put it before B)
    expect(names()).toBe('DABC');
  });
  it('goes back between its old neighbors: a general procedure', async () => {
    const { p, data } = await project(), ids: string[] = [];
    for (const n of ['A', 'B', 'C', 'D']) { const gp = await p.addGeneralProcedure(data); await p.updateGeneralProcedure(String(gp.id), { name: n }); ids.push(String(gp.id)); }
    const names = (): string => p.generalProcedures(p.section(data)).map((x) => String(x.name)).join('');
    await p.deleteGeneralProcedure(ids[2]);
    await p.moveGeneralProcedure(ids[3], -2);
    expect(names()).toBe('DAB');
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(names()).toBe('DABC');
  });
  it('goes before the first of its old neighbors when it was the first of them, not to the top', async () => {
    const { p, data } = await project(), ids: string[] = [];
    for (const n of ['A', 'B', 'C']) ids.push((await p.addCompound(data, undefined, n)).id);
    await p.deleteCompound(ids[0]);
    await p.moveCompound(ids[1], data, 1);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    ids.push((await p.addCompound(data, undefined, 'D')).id);
    await p.moveCompound(ids[3], data, 0);
    await p.deleteCompound(ids[0]);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(p.section(data).items.map((x) => 'ABCD'[ids.indexOf(x.id)]).join('')).toMatch(/^D.*AB/);
  });
  it('goes back between its old neighbors: a section', async () => {
    const { p } = await project(), ids: Record<string, string> = {};
    for (const n of ['A', 'B', 'C', 'D']) ids[n] = (await p.addSection('text', n)).id;
    await p.deleteSection(ids.C);
    await p.moveSection(ids.D, 0, null);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    const names = p.top.map((s) => s.name).filter((n) => n in ids).join('');
    expect(names).toBe('DABC');
  });
});

describe('a drawing of very many shapes printed on very many pages', () => {
  it('has on each page what is there, in step with the pages and not with all the shapes on each', () => {
    const across = 200, down = 200, size = 100;
    // (40,000 crosses, 20 points apart, on 400 pages of 100 by 100)
    const items: Item[] = Array.from({ length: across * down }, (_, i) => {
      const x = (i % across) * 20 + 5, y = Math.floor(i / across) * 20 + 5;
      return { kind: 'path', segs: Array.from({ length: 12 }, (_, k) => ({ k: k % 2 ? 'L' : 'M', x: x + (k % 5), y: y + (k % 3) })), stroke: { color: '#000000', width: 1, cap: 'butt', join: 'round' } } as unknown as Item;
    });
    const t = performance.now(), counts: number[] = [];
    for (let r = 0; r < 20; r++) for (let c = 0; c < 20; c++) counts.push(itemsToSvg(items, { x1: c * size, y1: r * size, x2: (c + 1) * size, y2: (r + 1) * size }, true).split('<path').length - 1);
    expect(performance.now() - t).toBeLessThan(2500);
    // (5 by 5 on a page, and none of the next page's, which start 5 points in)
    expect(new Set(counts)).toEqual(new Set([25]));
  }, 60_000);
});

describe('a link in a cell of a table in the Live Preview', () => {
  it('has a menu to open or copy it, and a tooltip', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const pv = new SiPreview(host, { flash: () => {}, labelOf: () => 'Text', read: async () => '', write: async () => {}, refresh: () => {}, hoverSource: () => {}, pick: () => {} } as never);
    const table = emptyTable(1, 1, 10);
    table.rows[0][0].runs = [{ text: 'data deposit', link: 'https://example.org/' }];
    const doc = { ...newDocument(), runs: [{ text: 'Above\n' }, objectRun(1), { text: '\nBelow' }], paras: [{}, {}, {}], objects: { 1: { kind: 'table', table } } } as unknown as DocText;
    pv.show({ compiled: { doc, sources: [], blocks: [], notes: [], custom: [] }, key: 'whole', owner: {}, editable: true } as never);
    const priv = pv as never as { file: { layout(): { tables: Map<number, { rows: { x: number; y: number }[] }> } }; view: { toDoc(x: number, y: number): { x: number; y: number } }; linkAtPointer(e: MouseEvent): string | null; textMenu(e: MouseEvent): void };
    const at = priv.file.layout().tables.get(1)!.rows[0];
    priv.view.toDoc = () => ({ x: at.x + 15, y: at.y + 8 });
    const e = new MouseEvent('contextmenu', { clientX: 5, clientY: 5, cancelable: true });
    expect(priv.linkAtPointer(e)).toBe('https://example.org/');
    priv.textMenu(e);
    expect(e.defaultPrevented).toBe(true);
    // (its text isn't changed here, so neither is its link)
    const lines = [...document.querySelectorAll('button')].map((b) => b.textContent ?? '').filter((x) => x.includes('Link'));
    expect(lines).toEqual(['Open Link', 'Copy Link']);
  });
});
