// @vitest-environment jsdom
//
// SI Project lows (coordination batch 838), outside review round: pasting an inline structure that
// is left out, the Spectrum window's frequency and the Peak Report, an edited figure's original
// beside another figure, Live Link NMR reports (same text with a new label, several empty reports,
// "13C{H} NMR" and an escaped brace), an HRMS piece while the structure is read, a long run of
// backslashes, a linked SI's second path spelling, and the "Printed as" wording.
//
// The projects are made here, with textbook compounds (ethanol, acetanilide); every value typed
// into them is made up for the test, and nothing here checks a chemistry value the program works out.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, valuesOf, type Json, type SiCompound } from '../src/si/project';
import { linkProblems, planField, planNmr, type LiveSiContext } from '../src/si/live-si';
import { nmrSentence } from '../src/si/blocks';
import { SiRichBox } from '../src/ui/si-rich';
import { SiPreview } from '../src/ui/si-preview';
import { SpectrumWindow, sampleSpectrumData } from '../src/ui/nmr-spectrum';
import { allowSiRead, siReadAllowed } from '../src/ui/doc-si';

interface Made { f: MemoryFolder; p: SiProject; a: SiCompound; ctx: LiveSiContext }
async function made(): Promise<Made> {
  const f = new MemoryFolder('Example SI');
  const p = await SiProject.create(f, 'Example SI');
  const s = await p.addSection('data', 'Synthesis and Characterization');
  await p.setIdTable(s.id, ['2a']);
  const a = await p.addCompound(s.id, undefined, 'acetanilide');
  return { f, p, a, ctx: { p, ids: p.idReport() } };
}

// (an inline structure copied from a scheme's conditions: its text/plain still has its label)
const STRUCT_HTML = 'Then <span class="si-inline-struct" data-ref="struct:s-1">?</span> it';
const STRUCT_PLAIN = 'Then ? it';

describe('Pasting an inline structure left out, with no other formatting', () => {
  it('pastes the text without it into a text box, not the copied plain text', () => {
    const real = document.execCommand;
    const exec = vi.fn((_c: string, _u?: boolean, _v?: string) => true);
    document.execCommand = exec as never;
    try {
      const box = new SiRichBox('', { label: (r) => r, changed: () => {} }, false);
      document.body.append(box.el);
      const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
      Object.defineProperty(e, 'clipboardData', { value: { getData: (k: string) => (k === 'text/plain' ? STRUCT_PLAIN : k === 'text/html' ? STRUCT_HTML : ''), files: [], types: ['text/plain', 'text/html'] } });
      box.el.dispatchEvent(e);
      const pasted = exec.mock.calls.map((c) => String(c[2] ?? '')).join('');
      expect(pasted).toContain('Then');
      expect(pasted).not.toContain('?');
    } finally {
      document.execCommand = real;
    }
  });
  it('pastes the text without it into the Live Preview, not the copied plain text', async () => {
    const pasted: string[] = [];
    const pv = Object.create(SiPreview.prototype) as { file: unknown; pickedStructure: unknown; pasteText(t: string): void; pasteFormatted(h: string, t: string): Promise<void> };
    pv.file = { ed: {} };
    pv.pickedStructure = null;
    pv.pasteText = (t: string) => { pasted.push(t); };
    await pv.pasteFormatted(STRUCT_HTML, STRUCT_PLAIN);
    expect(pasted.join('')).toContain('Then');
    expect(pasted.join('')).not.toContain('?');
  });
});

describe('Spectrum window: a new spectrometer frequency', () => {
  afterEach(() => localStorage.removeItem('ci-nmr-mhz'));
  it('tells the NMR panel, so its Peak Report is shown again at it', () => {
    class RO { observe() {} disconnect() {} }
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
    globalThis.requestAnimationFrame ??= ((cb: FrameRequestCallback) => setTimeout(() => cb(0), 0)) as never;
    const mhzChanged = vi.fn();
    const host = { data: () => sampleSpectrumData(400, false), hover: vi.fn(), copyPicture: vi.fn(async () => {}), putOnCanvas: vi.fn(), flash: vi.fn(), closed: vi.fn(), mhzChanged };
    const win = new SpectrumWindow(host);
    win.open(null);
    const sel = win.el.querySelector<HTMLSelectElement>('.nmr-spec-mhz')!;
    sel.value = [...sel.options].map((o) => o.value).find((v) => v !== sel.value)!;
    sel.dispatchEvent(new Event('change'));
    expect(mhzChanged).toHaveBeenCalled();
    win.close();
  });
});

describe('Edited figure deleted beside a figure showing its original\'s vector copy', () => {
  it('leaves that other figure\'s file', async () => {
    const m = await made();
    const text = await m.p.addSection('text', 'Discussion');
    for (const n of ['orig.png', 'orig.emf', 'edit.png']) await m.f.writeBytes(`${text.folder}/${n}`, new Uint8Array([1]));
    text.data.figures = {
      'fig-a': { file: 'edit.png', chemweave_picture: { original: 'orig.png', copy: 'edit.png', rotate: 1, flip: false, crop: { l: 0, t: 0, r: 0, b: 0 } } },
      'fig-b': { file: 'orig.emf' },
    };
    await m.p.writeSectionText(text, 'Intro.\n!figure{fig-a}\n!figure{fig-b}');
    await m.p.deleteTextObject(text, 'figure', 'fig-a');
    expect(await m.f.exists(`${text.folder}/orig.emf`)).toBe(true);
    expect(await m.f.exists(`${text.folder}/edit.png`)).toBe(false);
  });
});

const H1 = '1H NMR (400 MHz, CDCl3) δ 7.50 (d, 2H).';

describe('Live Link: app_add_si_nmr with the text a report has already', () => {
  it('sets a new label on it instead of saying it is there already', async () => {
    const m = await made();
    await m.p.setValue(m.a, 'nmr', [{ id: 'r-00000001', nucleus: '1H', label: '', text: H1 }]);
    const plan = planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', text: H1, label: 'major isomer' });
    expect(plan.write).not.toBeNull();
    await plan.write!();
    expect((valuesOf(m.a).nmr as Json[]).map((r) => r.label)).toEqual(['major isomer']);
  });
  it('fills the report named by its id, though another one has that text', async () => {
    const m = await made();
    await m.p.setValue(m.a, 'nmr', [{ id: 'r-00000001', nucleus: '1H', label: '', text: H1 }, { id: 'r-00000002', nucleus: '1H', label: 'in C6D6', text: '' }]);
    const plan = planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', text: H1, id: 'r-00000002' });
    expect(plan.write).not.toBeNull();
    await plan.write!();
    expect((valuesOf(m.a).nmr as Json[]).map((r) => r.text)).toEqual([H1, H1]);
  });
});

describe('Live Link: several empty reports of one nucleus with labels of their own', () => {
  it('asks for the id of the one to fill', async () => {
    const m = await made();
    await m.p.setValue(m.a, 'nmr', [{ id: 'r-00000001', nucleus: '1H', label: 'major isomer', text: '' }, { id: 'r-00000002', nucleus: '1H', label: 'minor isomer', text: '' }]);
    expect(() => planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', text: H1 })).toThrow(/give the "id"/);
    const plan = planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', text: H1, id: 'r-00000002' });
    await plan.write!();
    expect((valuesOf(m.a).nmr as Json[]).map((r) => r.text)).toEqual(['', H1]);
  });
});

describe('NMR headings with a decoupled nucleus written without its mass number', () => {
  it('prints "13C{H} NMR" as the heading, without a second one, and Live Link reads it and an escaped brace', async () => {
    const runs = nmrSentence({ nucleus: '13C', text: '13C{H} NMR (101 MHz, CDCl3) δ 168.5' }, {});
    expect(runs.map((r) => r.text).join('').match(/NMR/g)).toHaveLength(1);
    const m = await made();
    expect(() => planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', text: '13C{H} NMR (101 MHz, CDCl3) δ 168.5.' })).toThrow(/starts with/);
    expect(() => planNmr(m.ctx, { compound: m.a.id, nucleus: '1H', text: '13C{1H\\} NMR (101 MHz, CDCl3) δ 168.5.' })).toThrow(/starts with/);
  });
});

describe('Live Link: an HRMS piece while the structure is still being read', () => {
  it('is refused, with when to try again', async () => {
    const m = await made();
    await m.p.addField(m.a, { key: 'hrms' });
    const ctx = { ...m.ctx, speciesKeys: () => null };
    expect(() => planField(ctx, { compound: m.a.id, field: 'hrms', value: { species: 'frag:anything' } })).toThrow(/try again/);
    expect(planField(ctx, { compound: m.a.id, field: 'hrms', value: { species: '' } })).toBeTruthy();
  });
});

describe('Live Link: a long run of backslashes in a text', () => {
  it('is checked for mentions quickly', async () => {
    const m = await made();
    const t0 = Date.now();
    expect(linkProblems(m.ctx, 'Notes', '\\'.repeat(60_000) + 'x')).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(1000);
    // (and mentions next to each other, or after an even run, are still checked)
    expect(linkProblems(m.ctx, 'Notes', '@{c-00000000}@{c-00000001} \\\\@cite{r-0}').length).toBe(3);
  });
});

describe('Linked SI: allowed under a second spelling of its path', () => {
  it('is read without asking again', () => {
    allowSiRead('C:\\Example\\Project.chemsi');
    expect(siReadAllowed({ path: 'c:/Example/Project.chemsi' } as never, { open: () => [] } as never)).toBe(true);
    expect(siReadAllowed({ path: 'D:/Example/Open.chemsi' } as never, { open: () => [{ path: 'd:\\Example\\Open.chemsi' }] } as never)).toBe(true);
  });
});

describe('Live Link: an HRMS ion label set', () => {
  it('names the box as the page does, "Printed as"', async () => {
    const m = await made();
    await m.p.addField(m.a, { key: 'hrms' });
    expect(() => planField(m.ctx, { compound: m.a.id, field: 'hrms', value: { ion_label: '[M+Na]+' } })).toThrow(/“Printed as”/);
  });
});
