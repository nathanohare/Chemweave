// @vitest-environment jsdom
//
// SI projects open read-only (bug sweep, batch 4): the page's text boxes can be read and copied,
// the cover page's buttons lock when a project becomes read-only while open, navigation commands
// work, and a table resize from the Live Preview is not made under another project's tab.
import { beforeEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { JournalFolder, journalOf } from '../src/si/journal';
import { SiMode } from '../src/ui/si-mode';

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
function exampleFolder(name: string): MemoryFolder {
  const f = new MemoryFolder(name);
  const walk = (dir: string): void => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n !== 'README.md') f.files.set(relative(FIXTURE, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(FIXTURE);
  return f;
}
async function openProject(name = 'Example', readOnly = false): Promise<SiProject> {
  return SiProject.open(new JournalFolder(exampleFolder(name)), { readOnly });
}
const flashes: string[] = [];
function makeMode(): SiMode {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const base: Record<string, unknown> = {
    flash: (m: string) => { flashes.push(m); }, hint: () => {}, changed: () => {},
    contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null),
    sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
  };
  return new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
}
interface FakeTab { id: number; mode: string; name: string; si: SiProject; sheetState: unknown }
const tabOf = (p: SiProject, id = 1): FakeTab => ({ id, mode: 'si', name: p.title, si: p, sheetState: null });
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
beforeEach(() => { flashes.length = 0; });

describe('a read-only SI project’s page', () => {
  it('its text boxes are read-only, not disabled: their text can be selected and copied', async () => {
    const p = await openProject('ro', true);
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: p.compounds[0].id } };
    mode.show(tab as never);
    await tick(50);
    const inputs = [...document.querySelectorAll<HTMLInputElement>('.si-page .si-parts input')];
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.every((i) => i.readOnly && !i.disabled)).toBe(true);
  });

  it('a rich text box can be focused, so the ribbon’s Select All selects its text', async () => {
    const p = await openProject('ro2', true);
    const mode = makeMode();
    const tab = tabOf(p);
    mode.show(tab as never);
    await tick(80);
    const box = document.querySelector<HTMLElement>('.si-page .si-rich');
    expect(box).toBeTruthy();
    expect(box!.contentEditable).toBe('false');
    expect(box!.tabIndex).toBe(0);
    box!.textContent ||= 'Placeholder text';
    box!.focus();
    box!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await mode.run('select-all');
    const sel = getSelection()!;
    expect(sel.rangeCount).toBe(1);
    expect(box!.contains(sel.getRangeAt(0).startContainer)).toBe(true);
    expect(sel.toString()).toBe(box!.textContent);
    expect(flashes.some((m) => /Click in a text box/.test(m))).toBe(false);
  });

  it('navigation commands (Manuscript Check, Manage References, Page Setup) are not refused', async () => {
    const p = await openProject('ro3', true);
    const mode = makeMode();
    mode.show(tabOf(p) as never);
    await tick(50);
    for (const cmd of ['manuscript-check', 'manage-references', 'cover-page']) await mode.run(cmd);
    expect(flashes.filter((m) => /open read-only/.test(m))).toEqual([]);
  });

  it('a project that becomes read-only while it is shown locks its cover page’s buttons', async () => {
    const p = await openProject('ro4');
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'project' } };
    mode.show(tab as never);
    await tick(80);
    const cover = document.querySelector('.si-front')!;
    expect(cover).toBeTruthy();
    const buttons = [...cover.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.some((b) => !b.disabled)).toBe(true);
    p.readOnly = true;
    mode.readOnlyNow(p);
    await tick(30);
    expect([...cover.querySelectorAll<HTMLButtonElement>('button')].every((b) => b.disabled)).toBe(true);
  });
});

describe('a column border resized in the Live Preview while another tab is shown', () => {
  it('is not written or put under the other project’s Undo', async () => {
    const a = await openProject('A');
    const b = await openProject('B');
    const mode = makeMode();
    mode.show(tabOf(a, 1) as never);
    await tick(50);
    const s = a.sections.find((x) => x.name === 'Reaction Optimization')!;
    const before = await a.folder.readText(`${s.folder}/tables/t-1ece4eb2.json`);
    const resize = (mode as unknown as { resizeColumns(p: SiProject, ref: unknown, c: unknown): Promise<void> }).resizeColumns(a, { obj: 1, folder: s.folder, id: 't-1ece4eb2' }, { widths: [100, 100, 100, 100, 100, 100], shift: { col: 0, by: 10 } });
    // (another project's tab is shown while the resize waits for the text boxes to be saved)
    mode.show(tabOf(b, 2) as never);
    await resize;
    await tick(50);
    expect(await a.folder.readText(`${s.folder}/tables/t-1ece4eb2.json`)).toBe(before);
    expect(journalOf(b.folder)?.history(false) ?? null).toBeNull();
  });
});

import { fieldKeys, valuesOf } from '../src/si/project';
import { journalOf as journalOfFolder } from '../src/si/journal';

describe('Insert commands on a compound page', () => {
  it('Add NMR Report keeps the reports the field starts with', async () => {
    const p = await openProject('nmr');
    const c = p.compounds[0];
    await p.removeField(c, 'nmr');
    delete valuesOf(c).nmr;
    await p.saveCompound(c);
    expect(fieldKeys(c)).not.toContain('nmr');
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: c.id } };
    mode.show(tab as never);
    await tick(50);
    await mode.run('add-nmr-report');
    await tick(20);
    const nuclei = (valuesOf(c).nmr as { nucleus: string }[]).map((r) => r.nucleus);
    // (the usual 1H and 13C, then one more)
    expect(nuclei.length).toBe(3);
    expect(nuclei.slice(0, 2)).toEqual(['1H', '13C']);
  });

  it('Insert Spectra adds no field when no file is chosen', async () => {
    const p = await openProject('spectra');
    const c = p.compounds[0];
    await p.removeField(c, 'spectra');
    const before = JSON.stringify(valuesOf(c));
    const steps = journalOfFolder(p.folder)?.history(false) ?? null;
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: c.id } };
    mode.show(tab as never);
    await tick(50);
    await mode.run('add-spectra');
    await tick(20);
    expect(fieldKeys(c)).not.toContain('spectra');
    expect(JSON.stringify(valuesOf(c))).toBe(before);
    expect(journalOfFolder(p.folder)?.history(false) ?? null).toBe(steps);
  });
});

describe('the cover page’s Extra text and General Information', () => {
  it('are saved again after a save that failed, when the box is left', async () => {
    const p = await openProject('front');
    let writes = 0, fail = true;
    const real = p.writeFrontText.bind(p);
    p.writeFrontText = async (which: 'cover' | 'general', text: string) => { writes++; if (fail) throw new Error('Disk full'); return real(which, text); };
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'project' } };
    mode.show(tab as never);
    await tick(80);
    const box = [...document.querySelectorAll<HTMLElement>('.si-front .si-rich')].at(-1)!;
    expect(box).toBeTruthy();
    box.textContent = 'Placeholder text for the general information.';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new FocusEvent('blur'));
    await tick(50);
    expect(writes).toBe(1);
    expect(flashes.some((m) => /Not saved/.test(m))).toBe(true);
    // (left again, the disk working: it is tried again, not skipped as "already saved")
    fail = false;
    box.dispatchEvent(new FocusEvent('blur'));
    await tick(50);
    expect(writes).toBe(2);
  });
});

import { formulaNode } from '../src/ui/si-mode';

describe('the HRMS calculation line’s formula', () => {
  it('shows an isotope’s mass number high, not low', () => {
    const node = formulaNode('C8[13C]H10O2') as HTMLElement;
    expect(node.querySelectorAll('sup').length).toBe(1);
    expect(node.querySelector('sup')!.textContent).toBe('13');
    expect([...node.querySelectorAll('sub')].map((x) => x.textContent)).toEqual(['8', '10', '2']);
    expect(node.textContent).toBe('C813CH10O2');
  });
});

import { guessSpectrum } from '../src/ui/si-mode';

describe('the type guessed for a spectrum file added to a compound', () => {
  it('a silicon spectrum is another NMR, not a proton one', () => {
    expect(guessSpectrum('29Si.pdf')).toBe('Other NMR');
    expect(guessSpectrum('compound 3 77Se NMR.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_1H.pdf')).toBe('1H');
    expect(guessSpectrum('3a_13C.pdf')).toBe('13C');
    expect(guessSpectrum('3a spectrum.pdf')).toBe('1H');
  });
  it('2h and 2H are a compound’s number unless the name says deuterium', () => {
    expect(guessSpectrum('2h_IR.pdf')).toBe('IR');
    expect(guessSpectrum('2h_HPLC.pdf')).toBe('HPLC/SFC');
    expect(guessSpectrum('2H-chromene IR.pdf')).toBe('IR');
    expect(guessSpectrum('2h_13C.pdf')).toBe('13C');
    expect(guessSpectrum('2h.pdf')).toBe('1H');
    expect(guessSpectrum('2H-chromene.pdf')).toBe('1H');
    expect(guessSpectrum('3a 2H NMR.pdf')).toBe('Other NMR');
    expect(guessSpectrum('3a_2H{1H}.pdf')).toBe('Other NMR');
    expect(guessSpectrum('2h_29Si.pdf')).toBe('Other NMR');
  });
});

import { frontSrc } from '../src/si/source-map';

describe('the Live Preview’s writes to the project', () => {
  it('a write that failed is not taken for saved', async () => {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    const p = await openProject('pv');
    p.writeFrontText = async () => { throw new Error('Disk full'); };
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'project' } };
    mode.show(tab as never);
    await tick(50);
    const pv = await (mode as unknown as { livePreview(): Promise<{ api: { write(src: string, text: string, owner: unknown): Promise<void> } }> }).livePreview();
    // (act says what went wrong and goes on; the preview is told it was not saved)
    await expect(pv.api.write(frontSrc('general'), 'Placeholder text', p)).rejects.toThrow(/Not saved/);
    expect(flashes.some((m) => /Disk full/.test(m))).toBe(true);
  });
});

describe('text boxes whose save failed are saved again when they are next left', () => {
  async function shown(name: string, prepare: (p: SiProject) => Promise<void>): Promise<{ p: SiProject; mode: SiMode }> {
    const p = await openProject(name);
    await prepare(p);
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: p.compounds[0].id } };
    mode.show(tab as never);
    await tick(80);
    return { p, mode };
  }
  const typeInto = (box: HTMLElement, text: string): void => {
    box.textContent = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new FocusEvent('blur'));
  };

  it('the references text', async () => {
    const { p } = await shown('refs', async (q) => { await q.setValue(q.compounds[0], 'references', { text: '', refs: [] }); });
    const box = document.querySelector<HTMLElement>('.si-fbody > .si-rich:has(+ .si-chips)');
    expect(box?.classList.contains('si-rich')).toBe(true);
    const was = p.setValue.bind(p);
    let calls = 0, fail = true;
    p.setValue = async (...a: Parameters<SiProject['setValue']>) => { calls += 1; if (fail) throw new Error('Disk full'); return was(...a); };
    typeInto(box!, 'Placeholder text');
    await tick(50);
    expect(calls).toBe(1);
    expect(flashes.some((m) => /Disk full/.test(m))).toBe(true);
    // the same text, the box left again: saved again, not taken for saved
    fail = false;
    box!.dispatchEvent(new FocusEvent('blur'));
    await tick(50);
    expect(calls).toBe(2);
  });

  it('an NMR report’s text', async () => {
    const { p } = await shown('nmr', async (q) => { await q.setValue(q.compounds[0], 'nmr', [{ nucleus: '1H', text: '' }]); });
    const box = document.querySelector<HTMLElement>('.si-nmr .si-rich');
    expect(box).toBeTruthy();
    const was = p.setValue.bind(p);
    let calls = 0, fail = true;
    p.setValue = async (...a: Parameters<SiProject['setValue']>) => { calls += 1; if (fail) throw new Error('Disk full'); return was(...a); };
    typeInto(box!, 'Placeholder text');
    await tick(50);
    expect(calls).toBe(1);
    fail = false;
    box!.dispatchEvent(new FocusEvent('blur'));
    await tick(50);
    expect(calls).toBe(2);
  });
});
