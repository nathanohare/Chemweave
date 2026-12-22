// @vitest-environment jsdom
//
// References ▸ Compound Number, SI Compound and SI Reference where they can't go, in a header or a
// footer: greyed with the reason (style guide S15), through Document mode's own commands and ribbon,
// and at work in a table cell (coordination batch 1456, review).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { docMode as mode } from './doc-mode-harness';

type Field = { name: string; value?: string };
const asked: string[] = [];
vi.mock('../src/ui/ask', async (load) => ({
  ...(await load<object>()),
  ask: vi.fn(async (title: string, fields: Field[]) => { asked.push(title); return Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])); }),
}));

/** The mode, with what the page's double-click on a header calls. */
type Mode = Omit<Awaited<ReturnType<typeof mode>>, 'dm'> & { dm: { run(cmd: string): boolean; cannotRun(cmd: string): string | null | undefined; startHf(page: number, kind: 'header' | 'footer'): boolean } };
const docMode = async (...a: Parameters<typeof mode>): Promise<Mode> => await mode(...a) as unknown as Mode;

const { allowSiRead } = await import('../src/ui/doc-si');
const path = '/example/si.chemsi';
const view = { title: 'Example SI', targets: [{ key: 'kA', kind: 'compound', label: '1', caption: 'acetanilide', mark: '' }], pages: new Map(), data: new Map() };
const flashes: string[] = [];
const calls = { siPicture: async () => null, flash: (m: string) => { flashes.push(m); }, si: () => ({ open: () => [], pick: async () => null, view: async () => view }) };
const COMMANDS = ['compound-number', 'si-compound', 'si-reference'];
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const button = (cmd: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(`#doc-ribbon button[data-doc="${cmd}"], .ribbon button[data-doc="${cmd}"]`)!;
const siLink = { path, title: 'Example SI' };
const table = (id: number): Record<number, unknown> => ({ [id]: { kind: 'table', table: { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]] } } });

beforeEach(() => { flashes.length = 0; asked.length = 0; allowSiRead(path); });

describe('compound numbers and SI references in a header or footer', () => {
  it('are greyed with the reason, and pressing one leaves the header and the text as they are', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }], siLink } as never, calls);
    for (const c of COMMANDS) { expect(dm.cannotRun(c)).toBeNull(); expect(button(c).getAttribute('aria-disabled')).toBeNull(); }
    const tips = COMMANDS.map((c) => button(c).title);
    for (const kind of ['header', 'footer'] as const) {
      expect(dm.startHf(0, kind)).toBe(true);
      const t = f.t, box = f.box;
      for (const c of COMMANDS) {
        expect(button(c).getAttribute('aria-disabled')).toBe('true');
        expect(button(c).title).toContain(dm.cannotRun(c)!);
        flashes.length = 0;
        button(c).click();
        await tick();
        expect(flashes).toEqual([dm.cannotRun(c)]);
        expect(flashes[0]).toMatch(/can’t go in a header or footer/);
      }
      expect(asked).toEqual([]);
      expect(f.t).toBe(t);
      expect(f.box).toBe(box);
      dm.run('hf-close');
      expect(f.box).toBeNull();
      expect(COMMANDS.map((c) => [button(c).title, button(c).getAttribute('aria-disabled')])).toEqual(tips.map((x) => [x, null]));
    }
  }, 30_000);

  it('are refused in the cell of a table in a header, and not in one of the text', async () => {
    const made = await docMode({ runs: [{ text: '\uFFFC', obj: 5 }, { text: ' Body' }], objects: { ...table(5), ...table(6) }, siLink } as never, calls);
    const { dm, f } = made;
    f.ed.update({ ...f.t, hf: { ...f.t.hf, bodies: { header: { runs: [{ text: '\uFFFC', obj: 6 }] } } } } as never, null);
    f.editCell(6, 0, 0);
    for (const c of COMMANDS) expect(dm.cannotRun(c)).toMatch(/header or footer/);
    f.editCell(5, 0, 1);
    for (const c of COMMANDS) expect(dm.cannotRun(c)).toBeNull();
  }, 30_000);

  it('go into a table cell being typed in, from the ribbon', async () => {
    for (const c of COMMANDS) {
      const { f } = await docMode({ runs: [{ text: 'Body ' }, { text: '\uFFFC', obj: 5 }], objects: table(5), siLink } as never, calls);
      expect(f.editCell(5, 0, 1)).toBeTruthy();
      button(c).click();
      for (let i = 0; i < 10; i++) await tick();
      const o = f.t.objects[5];
      const cell = o.kind === 'table' ? o.table.rows[0][1].runs : [];
      expect([c, cell.some((r) => r.obj !== undefined)]).toEqual([c, true]);
      expect(f.t.runs.filter((r) => r.obj !== undefined).map((r) => r.obj)).toEqual([5]);
      expect(f.box?.cell).toEqual({ r: 0, c: 1 });
    }
  }, 30_000);
});
