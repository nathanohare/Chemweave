// @vitest-environment jsdom
//
// The ID Table and Default Fields buttons in a dashboard's header (SI Project tab): the windows
// they open edit a copy and give it back only when saved, and the project's Default Fields are
// what new Data sections start with, given to every Data section only when that box is checked.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, defaultFieldsOf, projectDefaultFieldsOf } from '../src/si/project';
import { DEFAULT_SECTION_FIELDS, type FieldEntry } from '../src/si/fields';
import { fieldsBody, idTableBody } from '../src/ui/si-dash-dialogs';
import { dashButton, pinDashHeads, sectionDashboard } from '../src/ui/si-dashboard';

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

describe('the ID Table window', () => {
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

describe('the Default Fields window', () => {
  const start: FieldEntry[] = [{ key: 'name', required: false }, { key: 'yield', required: true }, { key: 'nmr', required: true }];

  it('edits a copy: required, order, remove and add, read back when saved', async () => {
    let asked: string[] = [];
    const body = fieldsBody(start, async (have) => { asked = have.map((e) => e.key); return { key: 'rf' }; });
    const rows = (): HTMLElement[] => [...body.el.querySelectorAll<HTMLElement>('.si-fieldrow')];
    expect(rows().length).toBe(3);
    const box = rows()[0].querySelector('input')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    rows()[2].querySelectorAll('button')[0].click(); // NMR up, above yield
    rows()[0].querySelectorAll('button')[1].click(); // name removed
    let answered!: () => void;
    const done = new Promise<void>((ok) => { answered = ok; });
    const asking = body.el;
    asking.addEventListener('click', () => setTimeout(answered, 0));
    [...body.el.querySelectorAll('button')].find((b) => b.textContent === 'Add Field…')!.click();
    await done;
    expect(asked).toEqual(['nmr', 'yield']);
    expect(body.read()).toEqual({ entries: [{ key: 'nmr', required: true }, { key: 'yield', required: true }, { key: 'rf', required: false }], everySection: false });
    // (the list given is never changed itself)
    expect(start).toEqual([{ key: 'name', required: false }, { key: 'yield', required: true }, { key: 'nmr', required: true }]);
    expect(body.el.textContent).not.toContain('every Data section');
  });

  it('the first field cannot move up', () => {
    const body = fieldsBody(start, async () => null);
    expect(body.el.querySelector<HTMLButtonElement>('.si-fieldrow button')!.disabled).toBe(true);
  });

  it('the project’s window has the box for every Data section', () => {
    const body = fieldsBody(start, async () => null, true);
    const all = [...body.el.querySelectorAll<HTMLInputElement>('.si-fielddlg-all input')];
    expect(all.length).toBe(1);
    expect(body.read().everySection).toBe(false);
    all[0].checked = true;
    expect(body.read().everySection).toBe(true);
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

describe('the dashboard’s header', () => {
  it('has its buttons at the right end, each an icon and a name', () => {
    let clicked = 0;
    const b = dashButton('ID Table', '<svg></svg>', 'The section’s ID table', () => { clicked++; });
    expect(b.textContent).toBe('ID Table');
    expect(b.querySelector('svg')).not.toBeNull();
    b.click();
    expect(clicked).toBe(1);
  });

  it('a section dashboard with no compounds still shows its buttons', async () => {
    const p = await SiProject.open(exampleFolder());
    const s = await p.addSection('data', 'Empty');
    const { sectionScope } = await import('../src/si/dashboard');
    const card = sectionDashboard({ project: p, scope: sectionScope(s), rows: [], colors: {} as never, showSection: false, picture: () => null, open: () => {} }, false, [dashButton('ID Table', '', '', () => {}), dashButton('Default Fields', '', '', () => {})]);
    expect([...card.querySelectorAll('.si-card-head .si-dash-acts button')].map((x) => x.textContent)).toEqual(['ID Table', 'Default Fields']);
  });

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
