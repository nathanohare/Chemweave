// @vitest-environment jsdom
//
// A Data section's page (SI Project tab) in tabs: Dashboard, ID Table, Default Fields and General
// Procedures; the project's Dashboard has Dashboard, ID Tables and Default Fields. The editors of
// the ID tables and the fields, and the project's Default Fields: what new Data sections start
// with, given to every Data section only when asked.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, defaultFieldsOf, projectDefaultFieldsOf, spareFieldsOf } from '../src/si/project';
import { DEFAULT_SECTION_FIELDS, type FieldEntry } from '../src/si/fields';
import { fieldsBody, idTableBody } from '../src/ui/si-dash-dialogs';
import { pinDashHeads, withTopScrollbar } from '../src/ui/si-dashboard';

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
function exampleFolder(): MemoryFolder {
  const f = new MemoryFolder('Example project');
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(FIXTURE, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(FIXTURE);
  return f;
}

const type = (input: HTMLInputElement, text: string): void => { input.value = text; input.dispatchEvent(new Event('input')); };

describe('the ID table editor', () => {
  it('gives back each table as typed, trimmed, with the empty rows at its end left off', () => {
    const body = idTableBody([
      { title: 'Products', ids: ['1a', '1b'], who: ['aspirin', 'benzoic acid', 'phenol'], warn: (i) => (i === 1 ? 'used twice' : '') },
      { title: 'Starting materials', ids: [], who: [], warn: () => '' },
    ]);
    expect([...body.el.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Products', 'Starting materials']);
    const grids = body.el.querySelectorAll('.si-idgrid');
    // (a row for each compound, and one empty row after the IDs; at least three)
    expect(grids[0].querySelectorAll('input').length).toBe(3);
    expect(grids[1].querySelectorAll('input').length).toBe(3);
    expect(grids[0].querySelector('.si-chip.warn')?.textContent).toBe('used twice');
    const first = grids[0].querySelectorAll('input');
    type(first[2], ' 1c ');
    expect(body.read()).toEqual([['1a', '1b', '1c'], []]);
    type(first[1], '');
    expect(body.read()[0]).toEqual(['1a', '', '1c']);
  });

  it('Enter goes to the next row (adding one after the last), Shift+Enter back, instead of saving', () => {
    const body = idTableBody([{ title: '', ids: ['1a', '1b'], who: [], warn: () => '' }]);
    document.body.append(body.el);
    const inputs = (): HTMLInputElement[] => [...body.el.querySelectorAll('input')];
    const enter = (i: HTMLInputElement, shiftKey = false): boolean => i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true, cancelable: true }));
    expect(enter(inputs()[0])).toBe(false);
    expect(document.activeElement).toBe(inputs()[1]);
    enter(inputs()[2]);
    expect(inputs().length).toBe(4);
    expect(document.activeElement).toBe(inputs()[3]);
    enter(inputs()[3], true);
    expect(document.activeElement).toBe(inputs()[2]);
    body.el.remove();
  });

  const mk = (ids: string[], onChange?: (t: string[][]) => void, pattern?: () => Promise<{ ids: string[] } | { problem: string } | null>) => {
    const body = idTableBody([{ title: '', ids, who: ['aspirin', 'phenol', 'benzoic acid'], compounds: ['c-1', 'c-2', 'c-3'], warn: () => '' }], { onChange, pattern });
    document.body.append(body.el);
    return body;
  };
  const boxes = (el: HTMLElement): HTMLInputElement[] => [...el.querySelectorAll<HTMLInputElement>('.si-idgrid input')];
  const btn = (el: HTMLElement, name: string): HTMLButtonElement => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!;

  it('Insert Row and Delete Row move the IDs under the row picked; the compounds stay', () => {
    const seen: string[][][] = [];
    const body = mk(['1a', '1b', '1c'], (t) => seen.push(t));
    expect(btn(body.el, 'Insert Row').disabled).toBe(true);
    boxes(body.el)[1].focus();
    expect(btn(body.el, 'Insert Row').disabled).toBe(false);
    btn(body.el, 'Insert Row').click();
    expect(body.read()).toEqual([['1a', '', '1b', '1c']]);
    btn(body.el, 'Delete Row').click();
    btn(body.el, 'Delete Row').click();
    expect(body.read()).toEqual([['1a', '1c']]);
    expect(seen.length).toBe(3);
    // (who has each row does not move)
    expect([...body.el.querySelectorAll('.si-idwho')].slice(0, 3).map((x) => x.textContent)).toEqual(['aspirin', 'phenol', 'benzoic acid']);
    body.el.remove();
  });

  it('Alt+↑ and Alt+↓ move a row’s ID, and a typed ID counts once it is left', () => {
    const seen: string[][][] = [];
    const body = mk(['1a', '1b', '1c'], (t) => seen.push(t));
    boxes(body.el)[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }));
    expect(body.read()).toEqual([['1a', '1c', '1b']]);
    expect(document.activeElement).toBe(boxes(body.el)[1]);
    boxes(body.el)[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    expect(body.read()).toEqual([['1a', '1b', '1c']]);
    const b0 = boxes(body.el)[0];
    type(b0, '2a');
    expect(seen.length).toBe(2);
    b0.dispatchEvent(new Event('blur'));
    expect(seen.at(-1)).toEqual([['2a', '1b', '1c']]);
    body.el.remove();
  });

  it('dragging a row’s handle gives its ID to the row it is let go on', () => {
    const body = mk(['1a', '1b', '1c']);
    const rows = boxes(body.el);
    rows.forEach((r, k) => { r.getBoundingClientRect = () => ({ top: k * 20, height: 20, bottom: k * 20 + 20, left: 0, right: 0, width: 0, x: 0, y: k * 20, toJSON: () => ({}) }) as DOMRect; });
    const grip = body.el.querySelectorAll<HTMLElement>('.si-idgrip')[0];
    const ev = (type: string, y: number): PointerEvent => Object.assign(new MouseEvent(type, { clientY: y, button: 0, bubbles: true, cancelable: true }), { pointerId: 1 }) as unknown as PointerEvent;
    grip.dispatchEvent(ev('pointerdown', 5));
    grip.dispatchEvent(ev('pointermove', 55));
    expect(rows[2].classList.contains('si-iddrop-below')).toBe(true);
    grip.dispatchEvent(ev('pointerup', 55));
    expect(body.read()).toEqual([['1b', '1c', '1a']]);
    body.el.remove();
  });

  it('Fill from Pattern fills the table from row 1, or says what is wrong with the pattern', async () => {
    let answer: { ids: string[] } | { problem: string } = { ids: ['S1', 'S2'] };
    const body = mk(['1a', '1b', '1c'], undefined, async () => answer);
    btn(body.el, 'Fill from Pattern…').click();
    await new Promise((ok) => setTimeout(ok, 0));
    expect(body.read()).toEqual([['S1', 'S2']]);
    answer = { problem: 'From must be a letter' };
    btn(body.el, 'Fill from Pattern…').click();
    await new Promise((ok) => setTimeout(ok, 0));
    expect(body.read()).toEqual([['S1', 'S2']]);
    expect(body.el.querySelector('.si-iddlg-problem')?.textContent).toBe('From must be a letter');
    body.el.remove();
  });

  it('a compound’s name is marked for the structure tooltip', () => {
    const body = mk(['1a']);
    expect((body.el.querySelector('.si-idwho') as HTMLElement).dataset.ref).toBe('c:c-1');
    body.el.remove();
  });

  it('gives one more empty row when the last is typed in', () => {
    const body = idTableBody([{ title: '', ids: [], who: [], warn: () => '' }]);
    expect(body.el.querySelector('h3')).toBeNull();
    const inputs = (): HTMLInputElement[] => [...body.el.querySelectorAll('input')];
    type(inputs()[2], 'S3');
    expect(inputs().length).toBe(4);
    type(inputs()[3], 'S4');
    expect(inputs().length).toBe(5);
    expect(body.read()).toEqual([['', '', 'S3', 'S4']]);
  });
});

describe('the ID table editor saves', () => {
  it('a typed ID once it is left, once, and typing in the last row adds a row without drawing again', () => {
    const seen: string[][][] = [];
    const body = idTableBody([{ title: '', ids: ['1a'], who: [], warn: () => '' }], { onChange: (t) => seen.push(t) });
    document.body.append(body.el);
    const last = [...body.el.querySelectorAll('input')].at(-1)!;
    last.focus();
    type(last, '1');
    type(last, '1c');
    // (the same input is still there, one more row under it, nothing saved while typing)
    expect(body.el.contains(last)).toBe(true);
    expect(body.el.querySelectorAll('input').length).toBe(4);
    expect(seen.length).toBe(0);
    last.blur();
    expect(seen).toEqual([[['1a', '', '1c']]]);
    body.el.remove();
  });

  it('a typed ID not yet left, when the page asks (before a save or a command)', () => {
    const seen: string[][][] = [];
    const body = idTableBody([{ title: '', ids: ['1a'], who: [], warn: () => '' }], { onChange: (t) => seen.push(t) });
    type(body.el.querySelectorAll('input')[1], '1b');
    body.flush();
    expect(seen).toEqual([[['1a', '1b']]]);
  });

  it('Alt+↓ moves a row’s ID down, as one change', () => {
    const seen: string[][][] = [];
    const body = idTableBody([{ title: '', ids: ['1a', '1b', '1c'], who: [], warn: () => '' }], { onChange: (t) => seen.push(t) });
    document.body.append(body.el);
    body.el.querySelectorAll('input')[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    expect(seen.at(-1)).toEqual([['1b', '1a', '1c']]);
    body.el.remove();
  });

  it('a drag of a row’s handle drops it in the gap under the pointer, past the last row too, and not when locked', () => {
    const seen: string[][][] = [];
    const body = idTableBody([{ title: '', ids: ['1a', '1b', '1c'], who: [], warn: () => '' }], { onChange: (t) => seen.push(t) });
    document.body.append(body.el);
    const inputs = [...body.el.querySelectorAll('input')];
    // (rows 20 px high from the top: the middles at 10, 30, 50, 70)
    inputs.forEach((x, k) => { x.getBoundingClientRect = () => ({ top: k * 20, height: 20, bottom: k * 20 + 20, left: 0, right: 0, width: 0, x: 0, y: k * 20, toJSON: () => ({}) }) as DOMRect; });
    const drag = (row: number, y: number): void => {
      const grip = body.el.querySelectorAll<HTMLElement>('.si-idgrip')[row];
      const ev = (t: string, clientY: number): Event => Object.assign(new MouseEvent(t, { button: 0, clientY, bubbles: true, cancelable: true }), { pointerId: 1 });
      grip.dispatchEvent(ev('pointerdown', 0));
      grip.dispatchEvent(ev('pointermove', y));
      grip.dispatchEvent(ev('pointerup', y));
    };
    // (the first row dropped below the third row's middle: it goes after it)
    drag(0, 55);
    expect(seen.at(-1)).toEqual([['1b', '1c', '1a']]);
    const n = seen.length;
    for (const x of body.el.querySelectorAll('input')) x.disabled = true;
    drag(0, 55);
    expect(seen.length).toBe(n);
    body.el.remove();
  });
});

describe('the Default Fields editor', () => {
  const start: FieldEntry[] = [{ key: 'name', required: false }, { key: 'yield', required: true }, { key: 'nmr', required: true }];
  const rowsOf = (el: HTMLElement): string[] => [...el.querySelectorAll('.si-fieldgrid-name')].map((n) => n.textContent ?? '');
  const box = (el: HTMLElement, field: string, part: 'use' | 'required'): HTMLInputElement => el.querySelector<HTMLInputElement>(`input[aria-label="${field}: ${part === 'use' ? 'Use by Default' : 'Required'}"]`)!;
  const arrow = (el: HTMLElement, which: 'Move Up' | 'Move Down'): HTMLButtonElement => el.querySelector<HTMLButtonElement>(`button[aria-label="${which}"]`)!;
  const pick = (el: HTMLElement, field: string): void => [...el.querySelectorAll<HTMLElement>('.si-fieldgrid-name')].find((n) => n.textContent === field)!.click();
  const click = (b: HTMLInputElement, on: boolean): void => { b.checked = on; b.dispatchEvent(new Event('change')); };

  it('lists every field: the ones used first, in their order, each with Use and Required', () => {
    const body = fieldsBody(start, { addCustom: async () => null });
    const names = rowsOf(body.el);
    expect(names.slice(0, 3)).toEqual(['Name', 'Yield', 'NMR peak reports']);
    // (every other field there is, not used)
    expect(names).toContain('Physical state');
    expect(box(body.el, 'Physical state', 'use').checked).toBe(false);
    expect(box(body.el, 'Yield', 'use').checked).toBe(true);
    expect(box(body.el, 'Yield', 'required').checked).toBe(true);
    expect(box(body.el, 'Name', 'required').checked).toBe(false);
    // (one Move Up and Move Down, for the field selected: off until one is, and at the ends of the fields used)
    expect(body.el.querySelectorAll('button[aria-label="Move Up"]').length).toBe(1);
    expect(arrow(body.el, 'Move Up').disabled).toBe(true);
    expect(arrow(body.el, 'Move Up').title).toBe('Select a field first (its name)');
    pick(body.el, 'Name');
    expect(arrow(body.el, 'Move Up').disabled).toBe(true);
    expect(arrow(body.el, 'Move Down').disabled).toBe(false);
    pick(body.el, 'NMR peak reports');
    expect(arrow(body.el, 'Move Down').disabled).toBe(true);
    pick(body.el, 'Physical state');
    expect(arrow(body.el, 'Move Up').disabled).toBe(true);
    expect(body.read()).toEqual(start);
  });

  it('Use and Required are separate; Required uses the field, and a field not used is not required', () => {
    const seen: FieldEntry[][] = [];
    const body = fieldsBody(start, { addCustom: async () => null, onChange: (e) => seen.push(e) });
    click(box(body.el, 'Physical state', 'use'), true);
    expect(body.read().map((e) => e.key)).toEqual(['name', 'yield', 'nmr', 'physical_state']);
    expect(body.read()[3].required).toBe(false);
    click(box(body.el, 'Rf', 'required'), true);
    expect(body.read().at(-1)).toEqual({ key: 'rf', required: true });
    click(box(body.el, 'Yield', 'use'), false);
    expect(body.read().map((e) => e.key)).toEqual(['name', 'nmr', 'physical_state', 'rf']);
    // (used again, it is not required until ticked)
    click(box(body.el, 'Yield', 'use'), true);
    expect(body.read().at(-1)).toEqual({ key: 'yield', required: false });
    expect(seen.length).toBe(4);
    expect(seen[3]).toEqual(body.read());
  });

  it('read-only: the boxes and buttons stay off, even with a field selected', () => {
    const body = fieldsBody(start, { addCustom: async () => null, readOnly: true });
    expect(box(body.el, 'Name', 'use').disabled).toBe(true);
    pick(body.el, 'Name');
    expect(arrow(body.el, 'Move Down').disabled).toBe(true);
    expect(arrow(body.el, 'Move Down').title).toBe('The project is open read-only');
    expect([...body.el.querySelectorAll('button')].find((b) => b.textContent === 'Add Custom Field…')!.disabled).toBe(true);
  });

  it('Alt+↑ on the ▲ button moves the selected field, and goes no further than the editor', () => {
    const body = fieldsBody(start, { addCustom: async () => null });
    let leaked = false;
    const outer = document.createElement('div');
    outer.append(body.el);
    outer.addEventListener('keydown', () => { leaked = true; });
    pick(body.el, 'Yield');
    arrow(body.el, 'Move Up').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }));
    expect(body.read().map((e) => e.key)).toEqual(['yield', 'name', 'nmr']);
    expect(leaked).toBe(false);
  });

  it('an arrow off at the end of the list says why', () => {
    const body = fieldsBody(start, { addCustom: async () => null });
    pick(body.el, 'Name');
    expect(arrow(body.el, 'Move Up').title).toBe('Already the first field');
  });

  it('▲ and ▼ change the order of the fields used', () => {
    const body = fieldsBody(start, { addCustom: async () => null });
    pick(body.el, 'NMR peak reports');
    arrow(body.el, 'Move Up').click();
    pick(body.el, 'Name');
    arrow(body.el, 'Move Down').click();
    expect(body.read().map((e) => e.key)).toEqual(['nmr', 'name', 'yield']);
    // (Alt+↑ on a field's box moves it too)
    box(body.el, 'Yield', 'use').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }));
    expect(body.read().map((e) => e.key)).toEqual(['nmr', 'yield', 'name']);
    arrow(body.el, 'Move Down').click();
    expect(body.read().map((e) => e.key)).toEqual(['nmr', 'name', 'yield']);
    // (the list given is never changed itself)
    expect(start.map((e) => e.key)).toEqual(['name', 'yield', 'nmr']);
  });

  it('Add Custom Field adds one of the person’s own, used', async () => {
    let asked: string[] = [];
    let added!: () => void;
    const done = new Promise<void>((ok) => { added = ok; });
    const body = fieldsBody(start, {
      addCustom: async (have) => { asked = have.map((e) => e.key); return { key: 'custom_purity', custom: { label: 'Purity', type: 'short_text' } }; },
      onChange: () => added(),
    });
    [...body.el.querySelectorAll('button')].find((b) => b.textContent === 'Add Custom Field…')!.click();
    await done;
    expect(asked.slice(0, 3)).toEqual(['name', 'yield', 'nmr']);
    expect(body.read().map((e) => e.key)).toEqual(['name', 'yield', 'nmr', 'custom_purity']);
    expect(rowsOf(body.el)[3]).toBe('Purity (custom)');
  });

  it('a custom field not used is kept, as a spare, and listed again', () => {
    const purity: FieldEntry = { key: 'custom_purity', custom: { label: 'Purity', type: 'short_text' } };
    const seen: FieldEntry[][] = [];
    const body = fieldsBody([...start, { ...purity, required: false }], { addCustom: async () => null, onChange: (_e, spare) => seen.push(spare) });
    click(box(body.el, 'Purity', 'use'), false);
    expect(seen.at(-1)).toEqual([purity]);
    expect(body.read().map((e) => e.key)).toEqual(['name', 'yield', 'nmr']);
    // (drawn again from what was saved, it is still there, not used)
    const again = fieldsBody(body.read(), { addCustom: async () => null, spare: body.spare() });
    expect(rowsOf(again.el)).toContain('Purity (custom)');
    expect(box(again.el, 'Purity', 'use').checked).toBe(false);
    click(box(again.el, 'Purity', 'use'), true);
    expect(again.read().at(-1)?.key).toBe('custom_purity');
    expect(again.spare()).toEqual([]);
  });

  it('the project’s editor has Apply to Every Data Section', () => {
    let applied: FieldEntry[] | null = null;
    const body = fieldsBody(start, { addCustom: async () => null, applyAll: (e) => { applied = e; } });
    [...body.el.querySelectorAll('button')].find((b) => b.textContent === 'Apply to Every Data Section')!.click();
    expect(applied).toEqual(start);
    expect([...fieldsBody(start, { addCustom: async () => null }).el.querySelectorAll('button')].some((b) => b.textContent === 'Apply to Every Data Section')).toBe(false);
  });
});

describe('the project’s Default Fields', () => {
  it('are the built-in list until the project has its own, and leave out entries that aren’t fields', () => {
    expect(projectDefaultFieldsOf({})).toEqual(DEFAULT_SECTION_FIELDS);
    // (an empty list of its own is kept: new sections start with no fields)
    expect(projectDefaultFieldsOf({ default_fields: [] })).toEqual([]);
    expect(projectDefaultFieldsOf({ default_fields: [{ key: 'name' }, 'yield', { required: true }, null] })).toEqual([{ key: 'name' }]);
  });

  it('new Data sections start with them; existing ones change only when asked', async () => {
    const f = exampleFolder();
    const p = await SiProject.open(f);
    const before = p.dataSections.map((s) => JSON.stringify(defaultFieldsOf(s)));
    const mine: FieldEntry[] = [{ key: 'name', required: true }, { key: 'nmr', required: false }];
    await p.setProjectDefaultFields(mine, false);
    expect(p.dataSections.map((s) => JSON.stringify(defaultFieldsOf(s)))).toEqual(before);
    const made = await p.addSection('data', 'Example compounds');
    expect(defaultFieldsOf(made)).toEqual(mine);
    // (each keeps its own copy)
    mine[0].required = false;
    expect(defaultFieldsOf(made)[0].required).toBe(true);
    // kept in project.json, read again when the project is opened again
    const again = await SiProject.open(f);
    expect(projectDefaultFieldsOf(again.settings)).toEqual([{ key: 'name', required: true }, { key: 'nmr', required: false }]);
    await again.setProjectDefaultFields([{ key: 'yield', required: true }], true);
    for (const s of again.dataSections) expect(defaultFieldsOf(s)).toEqual([{ key: 'yield', required: true }]);
    const third = await SiProject.open(f);
    for (const s of third.dataSections) expect(defaultFieldsOf(s)).toEqual([{ key: 'yield', required: true }]);
  });
});

describe('spare custom fields', () => {
  it('are kept with the section and the project, and read again', async () => {
    const f = exampleFolder();
    const p = await SiProject.open(f);
    const s = p.dataSections[0];
    const purity: FieldEntry = { key: 'custom_purity', custom: { label: 'Purity', type: 'short_text' } };
    await p.setDefaultFields(s.id, [{ key: 'name', required: true }], [purity]);
    await p.setProjectDefaultFields([{ key: 'name', required: true }], false, [purity]);
    const again = await SiProject.open(f);
    expect(spareFieldsOf(again.dataSection(s.id).data)).toEqual([purity]);
    expect(spareFieldsOf(again.settings)).toEqual([purity]);
    // (none left: the key goes)
    await again.setDefaultFields(s.id, [{ key: 'name', required: true }], []);
    expect('spare_fields' in again.dataSection(s.id).data).toBe(false);
  });
});

describe('the dashboard’s column headers', () => {
  it('moves the column headers down with the page, no further than the grid’s end', () => {
    const page = document.createElement('div');
    page.innerHTML = '<div class="si-dash-wrap"><table class="si-dash"><thead><tr><th>ID</th><th>Name</th></tr></thead><tbody></tbody></table></div>';
    const table = page.querySelector('table')!;
    const th = [...page.querySelectorAll('th')];
    Object.defineProperty(table.tHead!.rows[0], 'offsetHeight', { value: 20 });
    const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    page.getBoundingClientRect = () => rect(100, 500);
    table.getBoundingClientRect = () => rect(150, 1000);
    pinDashHeads(page);
    expect(th.map((h) => h.style.transform)).toEqual(['', '']);
    table.getBoundingClientRect = () => rect(-200, 1000);
    pinDashHeads(page);
    expect(th.map((h) => h.style.transform)).toEqual(['translateY(300px)', 'translateY(300px)']);
    table.getBoundingClientRect = () => rect(-2000, 1000);
    pinDashHeads(page);
    expect(th[0].style.transform).toBe('translateY(960px)');
  });
});

describe('the dashboard’s second scroll bar', () => {
  it('sits over the grid and moves with the grid’s own, both ways', () => {
    const wrap = document.createElement('div');
    const table = document.createElement('table');
    wrap.append(table);
    const box = withTopScrollbar(wrap, table);
    const top = box.firstElementChild as HTMLElement;
    expect(top.className).toBe('si-dash-topbar');
    expect(box.lastElementChild).toBe(wrap);
    // (hidden until the grid is measured wider than its box)
    expect(top.hidden).toBe(true);
    top.scrollLeft = 40;
    top.dispatchEvent(new Event('scroll'));
    expect(wrap.scrollLeft).toBe(40);
    wrap.scrollLeft = 75;
    wrap.dispatchEvent(new Event('scroll'));
    expect(top.scrollLeft).toBe(75);
    // (a scroll that comes back with the value already there moves nothing)
    top.dispatchEvent(new Event('scroll'));
    expect(wrap.scrollLeft).toBe(75);
  });
});
