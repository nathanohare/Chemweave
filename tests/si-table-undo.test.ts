// @vitest-environment jsdom
//
// The SI table's Table Design and Table Layout commands and Undo (si-table.ts): each command is one
// named step, what was typed in a cell just before is a step of its own (not taken back with the
// command), a Border Painter drag is one step, and a change the project refuses is said and leaves
// the table as it was.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json, type SiSection } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import { cellFormat } from '../src/si/table-format';
import type { BorderLine } from '../src/model';

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
const TABLE = 't-1ece4eb2';
const PEN: BorderLine = { style: 'single', w: 1, color: '#0000ff' };

async function open(): Promise<{ p: SiProject; j: JournalFolder; s: SiSection }> {
  const f = new MemoryFolder('Example');
  const walk = (dir: string): void => {
    for (const n of readdirSync(dir)) {
      const x = join(dir, n);
      if (statSync(x).isDirectory()) walk(x);
      else if (n !== 'README.md') f.files.set(relative(FIXTURE, x).split('\\').join('/'), new Uint8Array(readFileSync(x)));
    }
  };
  walk(FIXTURE);
  const j = new JournalFolder(f);
  const p = await SiProject.open(j);
  const s = p.sections.find((x) => x.name === 'Reaction Optimization')!;
  return { p, j, s };
}

async function editor(o: { p: SiProject; j: JournalFolder; s: SiSection }, opts: { pen?: BorderLine | null; refuse?: boolean } = {}) {
  const flashes: string[] = [];
  const host = {
    project: o.p, section: o.s,
    flash: (m: string) => { flashes.push(m); },
    label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {},
    textWidth: () => 468, painter: () => opts.pen ?? null, stopPainting: () => {},
    step: (label: string, f: () => Promise<void>) => (opts.refuse ? Promise.reject(new Error('The project was read again: try again.')) : o.j.step(label, f)),
  } as unknown as SiTableHost;
  const e = new SiTableEditor(host, TABLE, 'Table S1');
  document.body.replaceChildren(e.el);
  await e.load();
  return { e, flashes };
}

const read = async (o: { p: SiProject; s: SiSection }): Promise<Json[][]> => (await o.p.readTable(o.s, TABLE))!.rows as Json[][];
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('SI table commands and Undo', () => {
  it('takes back a command alone, not what was typed just before it', async () => {
    const o = await open();
    const { e } = await editor(o);
    const before = String((await read(o))[1][0].text);
    // typed in a cell, and Middle clicked before the typing is saved (700 ms)
    const box = e.el.querySelector<HTMLElement>('td[data-r="1"][data-c="0"] .si-rich')!;
    box.textContent = 'typed';
    box.dispatchEvent(new Event('input'));
    await e.command('valign-center');
    expect(cellFormat((await read(o))[1][0])).toEqual({});
    expect(cellFormat((await read(o))[0][0]).valign).toBe('center');
    expect(o.j.history(false)).toBe('Cell Alignment');
    expect(await o.j.undo()).toBe('Cell Alignment');
    const rows = await read(o);
    expect(cellFormat(rows[0][0]).valign).toBeUndefined();
    expect(rows[1][0].text).toBe('typed');
    // the typing is the step before
    await o.j.undo();
    expect((await read(o))[1][0].text).toBe(before);
  });

  it('says in the table which row is which as soon as something is typed, and keeps to it', async () => {
    const o = await open(), ids = async (): Promise<string[]> => ((await o.p.readTable(o.s, TABLE)) as { chemweave_ids?: { rows: string[] } }).chemweave_ids?.rows ?? [];
    const { e } = await editor(o), n = (await read(o)).length;
    const box = e.el.querySelector<HTMLElement>('td[data-r="1"][data-c="0"] .si-rich')!;
    box.textContent = 'typed';
    box.dispatchEvent(new Event('input'));
    box.dispatchEvent(new Event('blur'));
    for (let i = 0; i < 60 && !(await ids()).length; i++) await tick(20);
    const was = Array.from({ length: n }, (_, i) => String(i));
    expect(await ids()).toEqual(was);
    await e.command('row-above');
    expect([(await ids()).length, (await ids()).filter((x) => was.includes(x))]).toEqual([n + 1, was]);
    // (a row put in and taken back)
    await o.j.undo();
    expect(await ids()).toEqual(was);
  });

  it('keeps each command one step', async () => {
    const o = await open();
    const { e } = await editor(o);
    await e.command('select-table');
    await e.shade('#ffee00');
    await e.command('fit-window');
    await e.setColumnWidth(3);
    expect(await o.j.undo()).toBe('Column Width');
    expect(await o.j.undo()).toBe('AutoFit Window');
    expect(await o.j.undo()).toBe('Shading');
    expect(cellFormat((await read(o))[2][3]).fill).toBeUndefined();
  });

  it('keeps a Border Painter drag as one step', async () => {
    const o = await open();
    const { e } = await editor(o, { pen: PEN });
    const cell = (r: number, c: number) => e.el.querySelector<HTMLElement>(`td[data-r="${r}"][data-c="${c}"]`)!;
    cell(2, 0).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    for (const c of [1, 2]) cell(2, c).dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1 }));
    // (nothing is written while dragging)
    expect(o.j.history(false)).toBe(null);
    document.dispatchEvent(new MouseEvent('mouseup'));
    await tick(10);
    await e.settled();
    const rows = await read(o);
    for (const c of [0, 1, 2]) expect(cellFormat(rows[2][c]).borders).toBeTruthy();
    expect(await o.j.undo()).toBe('Border Painter');
    expect(o.j.history(false)).toBe(null);
    for (const c of [0, 1, 2]) expect(cellFormat((await read(o))[2][c]).borders).toBeUndefined();
  });

  it('changes nothing in a project open read-only, not even the table shown', async () => {
    const o = await open();
    o.p.readOnly = true;
    const { e, flashes } = await editor(o);
    await e.shade('#ffee00');
    await e.setColumnWidth(3);
    expect(flashes.filter((m) => m.includes('read-only')).length).toBe(2);
    expect(e.tableData()!.rows[0][0].fill).toBeUndefined();
    expect(e.tableData()!.autofit).toBe(true);
    expect(o.j.history(false)).toBe(null);
  });

  it('says so and leaves the table as it was when the project refuses the change', async () => {
    const o = await open();
    const { e, flashes } = await editor(o, { refuse: true });
    await e.shade('#ffee00');
    expect(flashes.some((m) => m.includes('read again'))).toBe(true);
    expect(e.tableData()!.rows[0][0].fill).toBeUndefined();
    expect(cellFormat((await read(o))[0][0]).fill).toBeUndefined();
  });
});

describe('SI table layout commands and Undo', () => {
  it('each is a step of its own, named for it, and leaves what was typed just before it', async () => {
    const commands: [string, string][] = [
      ['row-above', 'Insert Row Above'], ['row-below', 'Insert Row Below'], ['col-left', 'Insert Column Left'], ['col-right', 'Insert Column Right'],
      ['del-rows', 'Delete Rows'], ['del-cols', 'Delete Columns'], ['align-center', 'Center'], ['merge', 'Merge Cells'],
    ];
    for (const [cmd, label] of commands) {
      const o = await open();
      const { e } = await editor(o);
      const box = e.el.querySelector<HTMLElement>('td[data-r="1"][data-c="0"] .si-rich')!;
      box.textContent = 'typed';
      box.dispatchEvent(new Event('input'));
      if (cmd === 'merge') { await e.command('select-table'); }
      await e.command(cmd);
      expect(await o.j.undo(), cmd).toBe(label);
      expect((await read(o))[1][0].text, cmd).toBe('typed');
    }
  });

  it('Insert Row three times at once is three steps', async () => {
    const o = await open();
    const { e } = await editor(o);
    // (as the SI page's: the project's changes one after another)
    let queue: Promise<unknown> = Promise.resolve();
    (e as unknown as { host: SiTableHost }).host.step = ((label: string, f: () => Promise<void>) => (queue = queue.then(() => o.j.step(label, f)))) as never;
    const n = (await read(o)).length;
    await Promise.all([1, 2, 3].map(() => e.command('row-below')));
    expect((await read(o)).length).toBe(n + 3);
    await o.j.undo();
    expect((await read(o)).length).toBe(n + 2);
  });

  it('two pictures chosen one after the other each go in their own cell, and a width stays with its cell', async () => {
    const o = await open();
    const { e } = await editor(o);
    const cell = (r: number, c: number) => e.el.querySelector<HTMLElement>(`td[data-r="${r}"][data-c="${c}"]`)!;
    const focus = (r: number, c: number): void => { cell(r, c).querySelector<HTMLElement>('.si-rich')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); (e as unknown as { sel: unknown }).sel = { r, c, rows: 1, cols: 1 }; };
    // (the project's changes one after another, the first still waiting)
    let go = (): void => {};
    let queue: Promise<unknown> = new Promise<void>((r) => { go = r; });
    const host = (e as unknown as { host: Record<string, unknown> }).host;
    host.step = (label: string, f: () => Promise<void>) => (queue = queue.then(() => o.j.step(label, f)));
    const files = ['one.png', 'two.png'];
    host.pickFiles = async () => { const name = files.shift()!; return [{ name, bytes: new Uint8Array([name.length, name.charCodeAt(0)]) }]; };
    focus(1, 0);
    const a = e.command('picture');
    await tick(5);
    focus(2, 0);
    const b = e.command('picture');
    await tick(5);
    go();
    await Promise.all([a, b]);
    let rows = await read(o);
    expect([rows[1][0].image, rows[2][0].image].map((x) => String(x).split('/').pop())).toEqual(['one.png', 'two.png']);
    focus(1, 0);
    queue = new Promise<void>((r) => { go = r; });
    const w = e.setPictureWidth(4);
    focus(2, 0);
    go();
    await w;
    rows = await read(o);
    expect(rows[1][0].image_width).toBe(4);
    expect(rows[2][0].image_width).not.toBe(4);
  });

  it('Header Rows, and a compound’s structure with its ID, are one step each', async () => {
    const o = await open();
    const { e } = await editor(o);
    await e.setHeaderRows(2);
    expect(o.j.history(false)).toBe('Header Rows');
    const before = JSON.stringify(await read(o));
    const files = (await o.p.folder.list(`${o.s.folder}/images`).catch(() => [])).length;
    const host = (e as unknown as { host: Record<string, unknown> }).host;
    Object.assign(host, { pickCompound: async () => ({ id: o.p.compounds[0].id, mol: 'mol' }), contentsOf: () => ({}), drawingFiles: async () => ({ svg: '<svg/>', cdxml: '<CDXML/>' }) });
    await e.command('compound');
    expect(JSON.stringify(await read(o))).toContain('images/');
    expect(await o.j.undo()).toBe('Insert Compound');
    expect(JSON.stringify(await read(o))).toBe(before);
    // (its picture goes with it: nothing else to take back before the command before)
    expect((await o.p.folder.list(`${o.s.folder}/images`).catch(() => [])).length).toBe(files);
    expect(o.j.history(false)).toBe('Header Rows');
  });
});
