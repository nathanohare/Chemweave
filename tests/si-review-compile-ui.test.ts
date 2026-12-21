// @vitest-environment jsdom
// A compound's spectra page keeps the spectrum files it has drawn, for each project open, by the
// file's path and its bytes: a file replaced under the same name is drawn again, and one that
// couldn't be read is read again next time.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { SiSpectraPage } from '../src/ui/si-spectra';

const ROOT = join(__dirname, 'fixtures', 'si-example');
function fixture(): MemoryFolder {
  const f = new MemoryFolder('si-example');
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(ROOT, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(ROOT);
  return f;
}
/** A PNG's first bytes for a picture of w × h pixels (enough to know its size). */
function png(w: number, h: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w); dv.setUint32(20, h);
  b[24] = 8; b[25] = 2;
  return b;
}
type Entry = { aspect: number; src: string | null };
async function shown(p: SiProject, pdfCalls: { n: number }): Promise<Entry[]> {
  const page = new SiSpectraPage({
    project: p, compound: p.compounds[0], section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
    pdfPages: async () => { pdfCalls.n++; return [{ src: 'data:image/png;base64,AAAA', w: 612, h: 792 }]; }, contentBox: async () => null, act: async (f) => { await f(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
  });
  const entries = (): Entry[] => (page as unknown as { entries: Entry[] }).entries;
  for (let i = 0; i < 100 && !entries().length; i++) await new Promise((r) => setTimeout(r, 5));
  return entries();
}

describe('the spectra page’s drawn files', () => {
  it('draws a file again when it is replaced under the same name, and keeps one that is unchanged', async () => {
    const f = fixture();
    const p = await SiProject.open(f);
    const c = p.compounds[0];
    const spectra = (c.data.values as { spectra: Record<string, unknown>[] }).spectra;
    spectra.splice(0, spectra.length, { file: 'scan.png', type: '1H' }, { file: 'scan.pdf', type: '13C' });
    const calls = { n: 0 };
    // missing at first: said, and not kept
    expect((await shown(p, calls))[0].src).toBeNull();
    f.files.set(`${c.folder}/spectra/scan.png`, png(100, 100));
    f.files.set(`${c.folder}/spectra/scan.pdf`, new Uint8Array([37, 80, 68, 70, 1]));
    const first = await shown(p, calls);
    expect(first[0].aspect).toBeCloseTo(1);
    expect(calls.n).toBe(1);
    // the same files: the PDF isn't drawn again
    await shown(p, calls);
    expect(calls.n).toBe(1);
    // replaced under the same names
    f.files.set(`${c.folder}/spectra/scan.png`, png(100, 300));
    f.files.set(`${c.folder}/spectra/scan.pdf`, new Uint8Array([37, 80, 68, 70, 2]));
    const second = await shown(p, calls);
    expect(second[0].aspect).toBeCloseTo(3);
    expect(calls.n).toBe(2);
  });
});

describe('the structure box put above a spectrum it fits no blank space on', () => {
  it('can still be dragged onto the spectrum (an HPLC trace has ink everywhere)', async () => {
    const f = fixture();
    const p = await SiProject.open(f);
    const c = p.compounds[0];
    const spectra = (c.data.values as { spectra: Record<string, unknown>[] }).spectra;
    spectra.splice(0, spectra.length, { file: 'trace.pdf', type: 'HPLC', layout: { struct_place: 'auto' } });
    f.files.set(`${c.folder}/spectra/trace.pdf`, new Uint8Array([37, 80, 68, 70, 3]));
    // ink in every cell: no blank space anywhere
    const full = { rows: 4, cols: 4, ink: new Uint8Array(16).fill(1) };
    const page = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [{ src: 'data:image/png;base64,AAAB', w: 792, h: 612 }], contentBox: async () => null, inkMap: async () => full,
      act: async (g) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    });
    const box = (): HTMLElement | null => page.el.querySelector('.si-spectra-box');
    for (let i = 0; i < 100 && !(box() && (page as unknown as { entries: { ink?: unknown }[] }).entries[0]?.ink); i++) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 5));
    expect(box()).not.toBeNull();
    // put above the spectrum (as Compile puts it), but not fixed there
    const view = page.el.querySelector<HTMLElement>('.si-spectra-view')!;
    expect(parseFloat(box()!.style.top) + parseFloat(box()!.style.height)).toBeLessThanOrEqual(parseFloat(view.style.top));
    expect(box()!.title).toMatch(/^Drag to move/);
  });

  it('can be dragged with any Place, and shows Place as Manual once dragged', async () => {
    const f = fixture();
    const p = await SiProject.open(f);
    const c = p.compounds[0];
    const spectra = (c.data.values as { spectra: Record<string, unknown>[] }).spectra;
    spectra.splice(0, spectra.length, { file: 'trace.pdf', type: 'HPLC', layout: { struct_place: 'above' } }, { file: 'moved.pdf', type: 'IR', layout: { struct_place: 'beside' }, pages: { 1: { x: 0.3, y: 0.4 } } });
    f.files.set(`${c.folder}/spectra/trace.pdf`, new Uint8Array([37, 80, 68, 70, 4]));
    f.files.set(`${c.folder}/spectra/moved.pdf`, new Uint8Array([37, 80, 68, 70, 5]));
    const page = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [{ src: 'data:image/png;base64,AAAC', w: 792, h: 612 }], contentBox: async () => null, inkMap: async () => null,
      act: async (g) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    });
    const box = (): HTMLElement | null => page.el.querySelector('.si-spectra-box');
    for (let i = 0; i < 100 && !box(); i++) await new Promise((r) => setTimeout(r, 5));
    const placeOf = (): string => [...page.el.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'beside'))!.value;
    const pick = (type: string): void => [...page.el.querySelectorAll<HTMLButtonElement>('.si-spectra-item')].find((x) => x.textContent?.startsWith(type))!.click();
    // Above the spectrum, as chosen: still draggable (its title says so), Place as chosen
    pick('HPLC');
    expect(box()!.title).toMatch(/^Drag to move/);
    expect(placeOf()).toBe('above');
    // the other, dragged on its page: Manual
    pick('IR');
    expect(placeOf()).toBe('manual');
    // its × puts the box back where Beside puts it
    const cell = [...page.el.querySelectorAll('select')].find((x) => x.value === 'manual')!.closest('label')!;
    cell.querySelector<HTMLButtonElement>('.si-spectra-reset')!.click();
    for (let i = 0; i < 50 && placeOf() === 'manual'; i++) await new Promise((r) => setTimeout(r, 5));
    expect(placeOf()).toBe('beside');
    expect(spectra[1].pages).toBeUndefined();
  });

  it('names each setting’s × as a command, with the setting’s name', async () => {
    const f = fixture();
    const p = await SiProject.open(f);
    const c = p.compounds[0];
    const spectra = (c.data.values as { spectra: Record<string, unknown>[] }).spectra;
    spectra.splice(0, spectra.length, { file: 'moved.pdf', type: 'IR', layout: { struct_place: 'beside' }, pages: { 1: { per_page: 2, x: 0.3, y: 0.4 } } });
    f.files.set(`${c.folder}/spectra/moved.pdf`, new Uint8Array([37, 80, 68, 70, 5]));
    const page = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [{ src: 'data:image/png;base64,AAAC', w: 792, h: 612 }], contentBox: async () => null, inkMap: async () => null,
      act: async (g) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    });
    const found = (): HTMLElement[] => [...page.el.querySelectorAll<HTMLElement>('.si-spectra-reset')];
    for (let i = 0; i < 100 && found().length < 2; i++) await new Promise((r) => setTimeout(r, 5));
    expect(found().map((x) => [x.getAttribute('aria-label'), x.title])).toEqual([
      ['Reset Per Page', 'Use the Spectra section’s setting'],
      ['Reset Place', 'Put the box back in its automatic position'],
    ]);
    // (every setting set for this spectrum: each × has a name of its own, in Title Case)
    spectra[0].pages = { 1: {
      per_page: 2, orientation: 'landscape', header_line: true, auto_crop: true, spectrum_frame: true, spectrum_frame_width: 1, spectrum_frame_color: '#111111',
      struct_box: true, struct_place: 'on', corner: 'top-left', struct_scale: 1, auto_shrink: true, auto_min_scale: 0.5, id_size: 9, id_bold: true,
      caption: true, caption_size: 9, struct_bg: '#ffffff', struct_frame: true, struct_frame_width: 1, struct_frame_color: '#111111',
    } };
    delete spectra[0].layout;
    (page as unknown as { renderSettings(): void }).renderSettings();
    const names = found().map((x) => x.getAttribute('aria-label')!);
    expect(names).toHaveLength(21);
    expect(new Set(names).size).toBe(21);
    for (const n of names) expect(n).toMatch(/^Reset [A-Z][A-Za-z]*(?:[ -](?:to|and|[A-Z][A-Za-z]*))*$/);
    expect(names).toEqual(expect.arrayContaining(['Reset Auto-Crop', 'Reset Frame Width', 'Reset Box Frame Width', 'Reset Frame Color', 'Reset Box Frame Color']));
  });
});

describe('the spectra page’s Go To Data Page button', () => {
  it('opens the compound’s data page', async () => {
    const p = await SiProject.open(fixture());
    let opened = 0;
    const page = new SiSpectraPage({
      project: p, compound: p.compounds[0], section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => null, contentBox: async () => null, inkMap: async () => null,
      act: async (g) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => { opened++; },
    });
    const b = [...page.el.querySelectorAll('button')].find((x) => x.textContent === 'Go To Data Page')!;
    b.click();
    expect(opened).toBe(1);
  });
});
