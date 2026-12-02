// @vitest-environment jsdom
// Fixes in the SI Project screens: the Live Preview's custom text, figure captions split with
// Enter, the Font and Size boxes, the preview after an empty Spectra page, the HRMS fill and Undo,
// a save that fails, 2-D spectra of compounds numbered ...1d, a table named twice in a text, an
// Attachment section's caption on Save, the crystal structure's CCDC number, and Move Up on spectra.
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, SiProjectError, valuesOf, type Json, type SiCompound } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { SiMode, guessSpectrum } from '../src/ui/si-mode';
import { SiPreview } from '../src/ui/si-preview';
import { SiRichBox } from '../src/ui/si-rich';
import { SiXrayPage } from '../src/ui/si-xray';
import { customSrc } from '../src/si/preview-edit';
import { spectrumItems } from '../src/si/spectra';
import type { CustomText } from '../src/si/custom-text';

type Any = Record<string, unknown>;

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
async function openProject(): Promise<{ f: MemoryFolder; p: SiProject }> {
  const f = new MemoryFolder('Example');
  const walk = (dir: string): void => {
    for (const n of readdirSync(dir)) {
      const x = join(dir, n);
      if (statSync(x).isDirectory()) walk(x);
      else if (n !== 'README.md') f.files.set(relative(FIXTURE, x).split('\\').join('/'), new Uint8Array(readFileSync(x)));
    }
  };
  walk(FIXTURE);
  return { f, p: await SiProject.open(new JournalFolder(f)) };
}
function makeMode(): SiMode {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const base: Record<string, unknown> = {
    flash: () => {}, hint: () => {}, changed: () => {}, contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
  };
  return new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
}
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const show = (mode: SiMode, p: SiProject, pick: Json): Any => {
  const tab = { id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick } };
  mode.show(tab as never);
  return tab as never;
};

describe('Live Preview: new custom text emptied, then typed again before it was first saved', () => {
  it('saves the text typed again where it was put', async () => {
    const pv = Object.create(SiPreview.prototype) as Any;
    let stored: CustomText[] = [];
    const id = 'k-abc123';
    const src = customSrc(id);
    Object.assign(pv, {
      fresh: new Map([[id, { id, node: 'project', after: '', gap: '' }]]), gone: new Map(), writeLabel: null, waiting: null, failed: false,
      written: new Map(),
      api: { writeCustom: async (change: (x: CustomText[]) => CustomText[]) => { stored = change(stored); }, flash: () => {}, refresh: () => {} },
    });
    const writeEach = pv.writeEach as (text: string, spans: unknown[], srcs: string[], owner: unknown, doc: unknown) => Promise<boolean>;
    // typed, then all taken out again before the first write: a zero-length piece stays where it was
    await writeEach.call(pv, '', [{ start: 0, end: 0, src }], [src], 'o', { runs: [], objects: {} });
    expect(stored).toEqual([]);
    // typed again there
    await writeEach.call(pv, 'Hi', [{ start: 0, end: 2, src }], [src], 'o', { runs: [{ text: 'Hi' }], objects: {} });
    expect(stored).toEqual([{ id, node: 'project', after: '', gap: '', text: 'Hi' }]);
  });
});

describe('SI text: Enter on a figure caption line', () => {
  const host = { label: (r: string) => r, changed: () => {} };
  it('leaves one paragraph holding the figure, not a copy of it (Enter at the end of the line)', () => {
    const box = new SiRichBox('Some text.\n!figure{f-1} The caption.', host, true);
    document.body.replaceChildren(box.el);
    const cap = box.el.querySelector<HTMLElement>('[data-figure]')!;
    // (what a browser leaves after Enter at the line's end: a copy of the line's div with its attributes, empty)
    const copy = cap.cloneNode(false) as HTMLElement;
    copy.append(document.createElement('br'));
    cap.after(copy);
    box.el.dispatchEvent(new InputEvent('input', { inputType: 'insertParagraph' }));
    expect(box.el.querySelectorAll('[data-figure]')).toHaveLength(1);
    expect(box.text.match(/!figure\{/g) ?? []).toHaveLength(1);
    expect(box.text).toContain('!figure{f-1} The caption.');
  });
  it('keeps the figure with its caption (Enter at the start of the line)', () => {
    const box = new SiRichBox('!table{t-1} The caption.', host, true);
    document.body.replaceChildren(box.el);
    const cap = box.el.querySelector<HTMLElement>('[data-table]')!;
    const copy = cap.cloneNode(false) as HTMLElement;
    copy.append(document.createElement('br'));
    cap.before(copy);
    // (read without the input event too: the text as saved has the table once)
    expect(box.text.match(/!table\{/g) ?? []).toHaveLength(1);
    expect(box.text).toContain('!table{t-1} The caption.');
  });
});

describe('SI ribbon: the Font and Size boxes', () => {
  it('can be clicked into (their mousedown is not stopped), while the buttons keep the typing where it is', () => {
    makeMode();
    const font = document.querySelector<HTMLInputElement>('.rb-font-group input[data-si-fmt="font"]')!;
    const size = document.querySelector<HTMLInputElement>('.rb-font-group input[data-si-fmt="size"]')!;
    const bold = document.querySelector<HTMLButtonElement>('button[data-si-fmt="bold"]')!;
    expect(font && size && bold).toBeTruthy();
    const down = (e: HTMLElement): boolean => { const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true }); e.dispatchEvent(ev); return ev.defaultPrevented; };
    expect(down(font)).toBe(false);
    expect(down(size)).toBe(false);
    expect(down(bold)).toBe(true);
  });
});

describe('Live Preview after an empty Spectra page', () => {
  it('shows the whole SI again when its page is chosen again', async () => {
    const m = Object.create(SiMode.prototype) as Any;
    const host = document.createElement('div');
    const empty = document.createElement('div');
    // (as an empty Spectra page left it: the preview hidden, "No spectra yet" shown, the whole SI still in it)
    host.hidden = true;
    empty.hidden = false;
    empty.textContent = 'No spectra yet: add them in each compound’s Spectra field.';
    const target = { kind: 'whole' };
    const preview = { setFocus: vi.fn() };
    Object.assign(m, {
      liveBusy: false, tab: { si: {} }, liveOn: true, spectraAllFor: null, pick: { kind: 'project' }, liveStay: false, liveDirty: false, preview,
      live: { host, empty, notice: document.createElement('div'), state: document.createElement('span'), shown: JSON.stringify(target) },
      liveTarget: () => target, liveNode: () => null,
    });
    await (m.liveUpdate as () => Promise<void>).call(m);
    expect(preview.setFocus).toHaveBeenCalled();
    expect(host.hidden).toBe(false);
    expect(empty.hidden).toBe(true);
  });
});

describe('HRMS: the found m/z filled from a report, and Undo', () => {
  it('Undo goes on past the fill to the change that caused it', async () => {
    const { p } = await openProject();
    const c = p.compounds.find((x) => fieldKeysOf(x).includes('hrms'))!;
    // (a report file's value, as the instrument's report gives it: placeholders, no chemistry is worked out)
    const hrms = valuesOf(c).hrms as Json;
    Object.assign(hrms, { found: '123.0801', found_from: { file: 'report.csv', mz: 123.0801 }, reports: [{ file: 'report.csv' }] });
    await p.saveCompound(c);
    const mode = makeMode();
    const inner = mode as unknown as Any;
    const match = (mz: number) => ({ mz, file: 'report.csv', peak: { mz, intensity: 100 }, ppm: 0, measured: true });
    let now = match(123.0801);
    inner.reportMatch = async () => now;
    show(mode, p, { kind: 'compound', id: c.id });
    await tick(50);
    await mode.saved();
    const name = (valuesOf(c).name as Json).text;
    // a change (as a new structure would) after which the reports give another value
    await (inner.act as (f: () => Promise<unknown>) => Promise<void>).call(mode, async () => { await p.setPart(c, 'name', 'text', 'Changed'); now = match(123.0900); });
    await tick(100);
    await mode.saved();
    const cur = (): SiCompound => p.compounds.find((x) => x.id === c.id)!;
    expect((valuesOf(cur()).hrms as Json).found).toBe('123.0900');
    // Undo takes the fill back; the page drawn again doesn't fill it again
    await mode.undo();
    await tick(100);
    await mode.saved();
    expect((valuesOf(cur()).hrms as Json).found).toBe('123.0801');
    // so the next Undo takes back the change itself
    now = match(123.0801);
    await mode.undo();
    await tick(100);
    await mode.saved();
    expect((valuesOf(cur()).name as Json).text).toBe(name);
    // and the found value stays one that can be typed over
    expect((valuesOf(cur()).hrms as Json).found).toBe('123.0801');
  }, 20000);
});

function fieldKeysOf(c: SiCompound): string[] {
  return (Array.isArray(c.data.fields) ? (c.data.fields as Json[]) : []).map((e) => String(e.key));
}

describe('SI page: a save that fails', () => {
  it('is not tried again and again while its box keeps the keys, and the box shows what is saved', async () => {
    const { p } = await openProject();
    const c = p.compounds[0];
    const mode = makeMode();
    show(mode, p, { kind: 'compound', id: c.id });
    await tick(50);
    const spy = vi.spyOn(p, 'setPart').mockRejectedValue(new SiProjectError('It could not be saved.'));
    const input = document.querySelector<HTMLInputElement>('.si-page .si-parts input')!;
    const was = input.value;
    input.focus();
    input.value = `${was}x`;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick(3000);
    await mode.saved();
    expect(spy).toHaveBeenCalledTimes(1);
    const again = document.querySelector<HTMLInputElement>('.si-page .si-parts input')!;
    expect(again.value).toBe(was);
    spy.mockRestore();
  }, 10000);
});

describe('Spectra: a 2-D spectrum of a compound numbered ...1d', () => {
  it('is a 2D NMR spectrum, and a "1D NOESY" is still a 1-D one', () => {
    for (const n of ['1d_HSQC.pdf', '11d_HMBC.pdf', 'S1d_COSY.pdf', '1d-NOESY.pdf']) expect(guessSpectrum(n), n).toBe('2D NMR');
    for (const n of ['3a 1D NOESY.pdf', '3a_1D-TOCSY.pdf', '1D NOESY 2b.pdf']) expect(guessSpectrum(n), n).toBe('1H');
  });
});

describe('Custom section: a table named twice in the text', () => {
  it('has one editor, so the two never save their own copies over each other', async () => {
    const { p } = await openProject();
    const s = p.sections.find((x) => x.type === 'text')!;
    const tid = 't-1ece4eb2';
    await p.writeSectionText(s, `!table{${tid}} First mention.\nSome text.\n!table{${tid}} Second mention.`);
    const mode = makeMode();
    show(mode, p, { kind: 'section', id: s.id });
    await vi.waitFor(() => expect((mode as unknown as { tables: unknown[] }).tables.length).toBeGreaterThan(0), { timeout: 3000 });
    await tick(100);
    expect((mode as unknown as { tables: { id: string }[] }).tables.map((t) => t.id)).toEqual([tid]);
  });
});

describe('Attachment section: the heading and caption still being typed', () => {
  it('are saved by Save (what is typed is written first), without leaving the box', async () => {
    const { p } = await openProject();
    const s = await p.addSection('file', 'HPLC traces');
    const mode = makeMode();
    show(mode, p, { kind: 'section', id: s.id });
    await vi.waitFor(() => expect(document.querySelector('.si-attach-fields input')).toBeTruthy(), { timeout: 3000 });
    const [heading, caption] = [...document.querySelectorAll<HTMLInputElement>('.si-attach-fields input')];
    heading.focus();
    heading.value = 'HPLC traces of the products';
    caption.value = 'Traces at 254 nm.';
    await mode.saved();
    const saved = JSON.parse(new TextDecoder().decode(await p.folder.readBytes(`${s.folder}/section.json`) ?? new Uint8Array())) as Json;
    expect(saved.heading).toBe('HPLC traces of the products');
    expect(saved.caption).toBe('Traces at 254 nm.');
  });
});

describe('Crystal structure: the CCDC number in the automatic caption', () => {
  it('follows a number typed in the table, shown and kept when Automatic caption is unticked', async () => {
    const { p } = await openProject();
    const s = await p.addSection('xray', 'X-ray');
    // two carbon atoms 1.54 Å apart (the C–C single bond of ethane: CRC Handbook of Chemistry and
    // Physics, Bond Lengths in Organic Compounds) in a 10 Å cubic P1 cell, with no CCDC number in it
    await p.folder.writeText(`${s.folder}/x.cif`, `data_x
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'x,y,z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.5 0.5 0.5
C2 C 0.654 0.5 0.5
`);
    s.data.file = 'x.cif';
    await p.saveSection(s);
    document.body.innerHTML = '';
    const page = new SiXrayPage({
      project: p, section: s, flash: () => {}, pickFiles: async () => [], label: (r) => r, mentionable: () => [], compounds: () => [], idOf: () => '??', redraw: () => {}, copyRich: async () => {},
    });
    document.body.append(page.el);
    await vi.waitFor(() => expect(page.el.querySelector('input[aria-label="CCDC deposition number"]')).toBeTruthy(), { timeout: 3000 });
    const ccdc = page.el.querySelector<HTMLInputElement>('input[aria-label="CCDC deposition number"]')!;
    // (a placeholder number)
    ccdc.value = '1234567';
    ccdc.dispatchEvent(new Event('change'));
    expect(page.el.querySelector('.si-xray-caption')!.textContent).toContain('CCDC 1234567');
    const auto = page.el.querySelector<HTMLInputElement>('.si-xray-caprow input[type="checkbox"]')!;
    auto.checked = false;
    auto.dispatchEvent(new Event('change'));
    await tick(50);
    expect(String(s.data.caption)).toContain('CCDC 1234567');
  });
});

describe('Spectra field: Move up with an order set by hand', () => {
  it('moves the spectrum up in the order it prints in', async () => {
    const { p } = await openProject();
    const c = p.compounds.find((x) => fieldKeysOf(x).includes('spectra'))!;
    valuesOf(c).spectra = [{ file: 'a_1H.pdf', type: '1H' }, { file: 'b_13C.pdf', type: '13C' }];
    c.data.spectra_order = [['spectra', 'b_13C.pdf'], ['spectra', 'a_1H.pdf']];
    await p.saveCompound(c);
    const files = (): string[] => spectrumItems(p.compounds.find((x) => x.id === c.id)!).map(([, i]) => String(i.file));
    expect(files()).toEqual(['b_13C.pdf', 'a_1H.pdf']);
    const mode = makeMode();
    show(mode, p, { kind: 'compound', id: c.id });
    await tick(50);
    const row = [...document.querySelectorAll<HTMLElement>('.si-att')].find((r) => r.querySelector('.si-att-name')?.textContent === 'a_1H.pdf')!;
    const up = [...row.querySelectorAll<HTMLButtonElement>('.si-att-tools button')].find((b) => b.textContent === '▲')!;
    up.click();
    await tick(50);
    await mode.saved();
    expect(files()).toEqual(['a_1H.pdf', 'b_13C.pdf']);
  });
});
