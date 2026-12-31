// @vitest-environment jsdom
//
// The full code sweep of SI Project's pages and saves (coordinators #2582). The project is the hand-written
// fixture (tests/fixtures/si-example); its compounds are textbook ones.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newDocument, type DocText } from '../src/document/document';
import { molFacts } from '../src/si/chem';
import { safeFilename } from '../src/si/ids';
import { FOUND_FROM_KEY, HRMS_DIR, chooseMatch, formatMz, updateFound, withFilledFrom, type ReportData } from '../src/si/ms-reports';
import { ChangedOutsideError, PRIVATE_DIR, valuesOf, type Json, type SiCompound, type SiProject } from '../src/si/project';
import { snapshotFiles } from '../src/si/snapshot';
import { packMemory } from '../src/si/unpack-memory';
import { SiAttachmentPage } from '../src/ui/si-attachment';
import { SiFigureEditor } from '../src/ui/si-figure';
import type { SiMode } from '../src/ui/si-mode';
import { SiPreview } from '../src/ui/si-preview';
import { flashes, makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';
import './doc-mode-harness';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { modalWindows(); RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
beforeEach(() => { flashes.length = 0; document.body.innerHTML = ''; });

describe('a file whose name starts with "~$"', () => {
  it('is kept under a name that saves and snapshots take in', async () => {
    expect(['~$notes.docx', '~$', 'a~$b.docx', '~x.docx'].map(safeFilename)).toEqual(['_$notes.docx', '_$', 'a~$b.docx', '~x.docx']);
    const { p, f } = await openProject();
    const c = p.compounds[0], bytes = new Uint8Array([1, 2, 3]);
    const own = await p.addPrivateFile(c, '~$notes.docx', bytes), other = await p.addAttachment(c, 'nmr', '~$fid.pdf', bytes);
    const paths = [`${c.folder}/${PRIVATE_DIR}/${own}`, `${c.folder}/nmr/${other}`];
    for (const path of paths) expect(f.files.get(path)).toEqual(bytes);
    expect(await snapshotFiles(p)).toEqual(expect.arrayContaining(paths));
    const { unzipSync } = await import('fflate');
    expect(Object.keys(unzipSync(packMemory(f)))).toEqual(expect.arrayContaining(paths));
  });
});

describe('the Found m/z filled from a report', () => {
  type Inner = { factsReady(): boolean; factsOf(): unknown; saveFound(c: SiCompound, p: SiProject): Promise<void> };
  const filled = async (): Promise<{ p: SiProject; c: SiCompound; value: Json; inner: Inner; facts: unknown; hold: (how: 'locked' | 'gone' | 'there') => void }> => {
    const { p, f } = await openProject();
    const mode = makeMode();
    const c = p.compounds.find((x) => x.folder.endsWith('c-1eebe878_1-4-chlorophen'))!;
    const value = valuesOf(c).hrms as Json, file = String((value[FOUND_FROM_KEY] as Json).file), path = `${c.folder}/${HRMS_DIR}/${file}`;
    const read = f.readBytes.bind(f), bytes = new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'ms-reports', 'example', '2d_HRMS_ESI.csv')));
    let locked = false;
    f.readBytes = async (x: string) => { if (locked && x === path) throw new DOMException('locked', 'NotReadableError'); return read(x); };
    const inner = mode as unknown as Inner;
    const facts = molFacts(RDKit, await p.readStructure(c));
    Object.assign(inner, { factsReady: () => true, factsOf: () => facts });
    return { p, c, value, inner, facts, hold: (how) => { locked = how === 'locked'; if (how === 'gone') f.files.delete(path); else f.files.set(path, bytes); } };
  };
  it('stays while the report can’t be read, and goes when it no longer fits', async () => {
    const { p, c, value, inner, hold, facts } = await filled();
    const found = value.found, from = structuredClone(value[FOUND_FROM_KEY]);
    expect(found).toBe(formatMz(Number((from as Json).mz)));
    for (const how of ['locked', 'gone', 'there'] as const) {
      hold(how);
      await inner.saveFound(c, p);
      expect([how, value.found, value[FOUND_FROM_KEY]]).toEqual([how, found, from]);
    }
    // (its structure can't be read either, or the chemistry engine gave nothing for it)
    p.hasStructure = () => true;
    const none = { mol: '', failed: 'M' };
    for (const mol of Object.values(none)) {
      const kept = (inner as unknown as { kept(p: SiProject): { mols: Map<string, string> }; factsFailed: Set<string> });
      kept.kept(p).mols.set(c.id, mol);
      kept.factsFailed.add('M');
      Object.assign(inner, { factsOf: () => null });
      await inner.saveFound(c, p);
      expect(value.found).toBe(found);
    }
    // (that report removed meanwhile, with another still there: its value goes with it)
    const reports = value.reports;
    value.reports = [{ file: 'other.csv' }];
    await inner.saveFound(c, p);
    expect([value.found, value[FOUND_FROM_KEY]]).toEqual(['', undefined]);
    Object.assign(value, { reports, found, [FOUND_FROM_KEY]: structuredClone(from) });
    Object.assign(inner, { factsOf: () => facts });
    // (shown rounded the other way: still the same value)
    // (no source needed: made-up peaks)
    const halfway = { found: '100.0937', [FOUND_FROM_KEY]: { file: 'a.csv', mz: 100.09375 } } as Record<string, unknown>;
    const report = (name: string, mz: number, more: Partial<ReportData> = {}): ReportData => ({ name, kind: 'CSV', mz: [mz], intensity: [1], measured: new Set(), calculated: [], message: '', readable: true, spectrum: true, profile: false, scans: 0, ...more });
    const peaks = [{ mz: 100.0937, mono: true }] as never;
    const locked = report('a.csv', 0, { mz: [], readable: false });
    expect(updateFound(halfway, chooseMatch(withFilledFrom([locked], halfway), peaks, 20))).toBe('');
    // (one the report did not mark as measured, or from a calibration sheet, gives way to a better one that can be read)
    for (const more of [{}, { aside: new Set([100.0941]) }]) {
      const v: Record<string, unknown> = {};
      updateFound(v, chooseMatch([report('a.csv', 100.0941, more)], peaks, 20));
      expect(v.found).toBe('100.0941');
      expect(chooseMatch(withFilledFrom([locked, report('b.csv', 100.0938)], v), peaks, 20)!.file).toBe('b.csv');
    }
    // (what the report says of the same m/z changed since: kept anew, once; a project saved before that was kept is not saved again for it)
    const marks = (from: Record<string, unknown>, more: Partial<ReportData>): unknown[] => {
      const v: Record<string, unknown> = { found: '100.0941', [FOUND_FROM_KEY]: { file: 'a.csv', mz: 100.0941, ...from } }, best = () => chooseMatch([report('a.csv', 100.0941, more)], peaks, 20);
      return [updateFound(v, best()), updateFound(v, best()), (v[FOUND_FROM_KEY] as Record<string, unknown>).measured, (v[FOUND_FROM_KEY] as Record<string, unknown>).aside];
    };
    const marked = { measured: new Set([100.0941]) };
    expect([marks({ measured: true }, {}), marks({}, {}), marks({}, marked), marks({ measured: false }, marked), marks({ measured: true }, { ...marked, aside: new Set([100.0941]) })])
      .toEqual([['filled', '', false, undefined], ['', '', undefined, undefined], ['', '', undefined, undefined], ['filled', '', true, undefined], ['filled', '', true, true]]);
    // (a project saved before that was kept: its value stays, closer unmarked peaks or not)
    const older = { found: '100.0941', [FOUND_FROM_KEY]: { file: 'a.csv', mz: 100.0941 } } as Record<string, unknown>;
    expect(chooseMatch(withFilledFrom([locked, report('b.csv', 100.0938)], older), peaks, 20)!.file).toBe('a.csv');
    hold('locked');
    // (another ion of it: far from the value read)
    value.adduct = '[M+H]+';
    await inner.saveFound(c, p);
    expect(value.found).toBe('');
  });
});

describe('an Attachment page’s heading and caption', () => {
  const page = async () => {
    const { p } = await openProject();
    const s = await p.addSection('file', 'Traces');
    Object.assign(s.data, { heading: 'HPLC', caption: 'Traces' });
    await p.saveSection(s);
    const x = new SiAttachmentPage({ project: p, section: s, flash: (m) => { flashes.push(m); }, pickFiles: async () => [], pdfPages: async () => null, redraw: () => {} });
    document.body.append(x.el);
    const [heading, caption] = [...x.el.querySelectorAll<HTMLInputElement>('.si-attach-row input')];
    const type = (box: HTMLInputElement, text: string): void => { box.value = text; box.dispatchEvent(new Event('change')); };
    return { p, s, x, heading, caption, type };
  };
  it('not typed in are not saved over another program’s text', async () => {
    const { s, x, caption, type, heading } = await page();
    s.data.heading = 'HPLC traces, from another computer';
    caption.value = 'Typed here';
    await x.commit();
    expect([s.data.heading, s.data.caption]).toEqual(['HPLC traces, from another computer', 'Typed here']);
    // (saved from here once, then changed there)
    type(heading, 'Mine');
    await x.settled();
    s.data.heading = 'Theirs';
    await x.commit();
    expect(s.data.heading).toBe('Theirs');
    // (typed back to what was there before, while the first is being saved)
    type(caption, 'B');
    caption.value = 'Typed here';
    await x.commit();
    expect(s.data.caption).toBe('Typed here');
  });
  it('that could not be saved are saved at the next Save, and never put back an older text over another program’s', async () => {
    const { p, s, x, heading, type } = await page();
    const save = vi.spyOn(p, 'saveSection').mockRejectedValueOnce(new Error('locked'));
    type(heading, 'Mine');
    await x.settled();
    expect(s.data.heading).toBe('HPLC');
    await x.commit();
    expect(s.data.heading).toBe('Mine');
    save.mockImplementationOnce(async () => { s.data.heading = 'Theirs'; throw new ChangedOutsideError('section.json', 'Changed there.'); });
    type(heading, 'Mine too');
    await x.settled();
    expect(s.data.heading).toBe('Theirs');
    // (nor at the next Save, until it is typed in again)
    await x.commit();
    expect(s.data.heading).toBe('Theirs');
    heading.dispatchEvent(new Event('input'));
    await x.commit();
    expect(s.data.heading).toBe('Mine too');
    // (nor by a second edit asked for before the first was refused)
    save.mockImplementationOnce(async () => { s.data.heading = 'Theirs again'; throw new ChangedOutsideError('section.json', 'Changed there.'); });
    type(heading, 'One');
    type(heading, 'Two');
    await x.settled();
    expect(s.data.heading).toBe('Theirs again');
  });
});

describe('a figure’s Label box', () => {
  it('not typed in is not saved over another program’s label', async () => {
    const { p } = await openProject();
    const s = p.sections.find((x) => x.type === 'text')!;
    await p.setFigureEntry(s, 'f-1', { file: '', label: 'Figure A' });
    const fig = new SiFigureEditor({ project: p, section: s, flash: (m: string) => { flashes.push(m); }, chosen: () => {} } as never, 'f-1');
    const box = fig.el.querySelector<HTMLInputElement>('.si-label-input')!;
    expect(box.value).toBe('Figure A');
    await p.setFigureEntry(s, 'f-1', { file: '', label: 'Theirs' });
    await fig.commit();
    const label = (): unknown => ((s.data.figures as Json)['f-1'] as Json).label;
    expect(label()).toBe('Theirs');
    box.value = 'Mine';
    await fig.commit();
    expect(label()).toBe('Mine');
    // (refused over another program's label: saved again only once it is typed in again)
    const set = vi.spyOn(p, 'setFigureEntry').mockRejectedValueOnce(new ChangedOutsideError('section.json', 'Changed there.'));
    box.value = 'Mine too';
    await fig.commit();
    await fig.commit();
    expect([label(), set.mock.calls.length]).toEqual(['Mine', 1]);
    box.dispatchEvent(new Event('input'));
    await fig.commit();
    expect(label()).toBe('Mine too');
  });
});

describe('a structure put on a compound’s page from the Canvas', () => {
  it('can go to each page of an ID that is there twice', async () => {
    const { p } = await openProject();
    const mode = makeMode(), tab = tabOf(p);
    const s = p.dataSections[0], [a, b] = p.compounds.filter((c) => c.sectionId === s.id);
    vi.spyOn(p, 'idReport').mockReturnValue({ ids: new Map([[a.id, '2b'], [b.id, '2B']]), compoundWarnings: new Map(), tableWarnings: new Map() });
    expect(mode.dataSectionsOf(tab as never)[0].ids.get('2b')).toEqual([{ id: a.id, name: expect.any(String) }, { id: b.id, name: expect.any(String) }]);
  });
});

describe('the Live Preview, when another project’s tab is shown', () => {
  const setUp = async () => {
    const mode = makeMode();
    const one = (await openProject('One')).p, two = (await openProject('Two')).p;
    const written: unknown[] = [];
    const inner = mode as unknown as { preview: SiPreview; live: { host: HTMLElement; empty: HTMLElement } } & SiMode;
    const pv = new SiPreview(inner.live.host, {
      flash: (m: string) => { flashes.push(m); }, labelOf: () => 'Text', read: async () => 'Text', write: async (_s: string, t: string, owner: unknown) => { written.push([t, owner]); }, refresh: () => {}, hoverSource: () => {}, pick: () => {},
    } as never);
    inner.preview = pv;
    const page = (owner: unknown): never => ({ compiled: { doc: { ...newDocument(), runs: [{ text: 'Text' }], paras: [{}] } as DocText, sources: [{ start: 0, end: 4, src: 's:s-1|content|@text' }], blocks: [], notes: [], custom: [] }, key: 'whole', owner, editable: true }) as never;
    const live = pv as never as { file: { ed: { select(a: number, b: number): void; text: string } }; ta: HTMLTextAreaElement; writeNow(): Promise<void> };
    const type = async (ch: string): Promise<void> => {
      live.file.ed.select(4, 4);
      live.ta.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: ch, cancelable: true, bubbles: true }));
      await live.writeNow();
    };
    return { mode, inner, pv, one, two, written, page, type };
  };
  it('is hidden and takes no typing until that project is compiled', async () => {
    const { mode, inner, pv, one, two, written, page, type } = await setUp();
    show(mode, tabOf(one, 1));
    pv.show(page(one));
    inner.live.host.hidden = false;
    show(mode, tabOf(two, 2));
    await tick();
    expect(inner.live.host.hidden).toBe(true);
    await type('x');
    expect(written).toEqual([]);
    expect(flashes.join(' ')).toContain('The Live Preview is not up to date yet');
    pv.show(page(two));
    await type('y');
    expect(written).toEqual([['Texty', two]]);
  });
  it('shows it though typing in the one left was saved meanwhile', async () => {
    const { mode, pv, one, two, page } = await setUp();
    show(mode, tabOf(one, 1));
    const compiled = (owner: unknown): never => ({ ...(page(owner) as object), gen: pv.generation }) as never;
    pv.show(compiled(one));
    show(mode, tabOf(two, 2));
    const late = compiled(two);
    // (an edit counted after that project's text was compiled)
    (pv as unknown as { editGen: number }).editGen++;
    pv.show(late);
    expect(pv.holds(two)).toBe(true);
    // (and it counts as up to date: nothing typed in the other project is waited for)
    const inside = pv as unknown as { shownGen: number; editGen: number };
    expect(inside.shownGen).toBe(inside.editGen);
  });
  it('stays as it is when the same project is shown again', async () => {
    const { mode, inner, pv, one, written, page, type } = await setUp();
    show(mode, tabOf(one, 1));
    pv.show(page(one));
    inner.live.host.hidden = false;
    show(mode, null);
    show(mode, tabOf(one, 1));
    expect(inner.live.host.hidden).toBe(false);
    await type('x');
    expect(written).toEqual([['Textx', one]]);
  });
});
