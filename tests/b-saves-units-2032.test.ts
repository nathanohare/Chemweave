// @vitest-environment jsdom
//
// Small leftovers of saves in a browser, recovery copies, units, CSV files and HRMS lines (coordinators #2032).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import type { FileHandle } from '../src/io/files';
import { Recovery } from '../src/keep/recovery';
import { memoryStore } from '../src/keep/store';
import { bookFromText, csvText } from '../src/io/sheet-files';
import { parseDelimited } from '../src/sheet/csv';
import { parseCompound, parseData, parseHrms } from '../src/si/si-import';
import { paraText } from '../src/si/si-import-read';
import { sizeName } from '../src/deck/deck';
import { pageSizeFields, pageSizeOf } from '../src/ui/page-size-fields';
import { setLengthUnit } from '../src/ui/length-unit';
import { axialStyle } from '../src/chem/stereo';
import { StylePanel } from '../src/ui/style-panel';
import type { Selection } from '../src/editor/editor';
import { askNewman } from '../src/ui/newman-dialog';
import { analysisPrefs, setAnalysisPrefs } from '../src/chem/analysis-prefs';

const cdxml = (n: number) => `<?xml version="1.0"?><CDXML><page><fragment>${Array.from({ length: n }, (_, i) => `<n p="${i * 14} 0"/>`).join('')}</fragment></page></CDXML>`;

describe('a browser’s file opened while it is being saved', () => {
  const setUp = (siBytes?: (b: Uint8Array) => void) => {
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t, s) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
      ...(siBytes ? { si: { openBytes: async (b: Uint8Array) => { siBytes(b); return true; } } as unknown as WorkspaceHooks['si'] } : {}),
    };
    const host = new Doc(), ws = new Workspace(host, hooks), disk = { held: '' };
    // (the picker makes a new handle each time)
    const handle = (): FileHandle => ({
      name: 'Scheme.cdxml', isSameEntry: async () => true, createWritable: async () => ({ write: async () => {}, close: async () => {} }),
      getFile: async () => ({ lastModified: 7, size: disk.held.length, arrayBuffer: async () => new TextEncoder().encode(disk.held).buffer }) as unknown as File,
    });
    const open = (held = '', name = 'Scheme.cdxml') => ws.openBytes(new TextEncoder().encode(held), name, { kind: 'handle', handle: handle() }, name);
    return { host, ws, disk, handle, open };
  };
  const moment = () => new Promise((r) => setTimeout(r, 10));

  // (an export to it: the browser has emptied the file as it was chosen, File System Access API, showSaveFilePicker step 8)
  it('opens as the save leaves it, not as the browser emptied it', async () => {
    const { host, ws, disk, handle, open } = setUp();
    const saving = await ws.takeHandle(handle());
    const opened = open();
    await moment();
    disk.held = cdxml(3);
    saving.end();
    expect(await opened).toBe(true);
    expect(ws.active.name).toBe('Scheme.cdxml');
    expect(ws.active.stamp).toEqual({ modified: 7, size: disk.held.length });
    expect(host.atoms.size).toBe(3);
  });

  it('waits for a second save begun meanwhile', async () => {
    const { host, ws, disk, handle, open } = setUp();
    const first = await ws.takeHandle(handle());
    const opened = open();
    await moment();
    const second = ws.takeHandle(handle());
    first.end();
    const saving = await second;
    await moment();
    disk.held = cdxml(4);
    saving.end();
    expect(await opened).toBe(true);
    expect(host.atoms.size).toBe(4);
  });

  it('is read again when it was empty and the save is over by now', async () => {
    const { host, disk, open } = setUp();
    disk.held = cdxml(2);
    expect(await open()).toBe(true);
    expect(host.atoms.size).toBe(2);
  });

  it('opens what it held before, as a new file, when the save fails and leaves it empty', async () => {
    const { host, ws, handle, open } = setUp();
    const saving = await ws.takeHandle(handle());
    const opened = open(cdxml(5));
    await moment();
    saving.end();
    expect(await opened).toBe(true);
    expect(host.atoms.size).toBe(5);
    expect(ws.active.ref.kind).toBe('none');
    // (it is in no file now, so closing it asks)
    expect(ws.active.dirty).toBe(true);
  });

  it('is waited for when it is an SI project too', async () => {
    let got = '';
    const { ws, disk, handle, open } = setUp((b) => { got = new TextDecoder().decode(b); });
    const saving = await ws.takeHandle(handle());
    const opened = open('', 'Example.chemsi');
    await moment();
    disk.held = 'project';
    saving.end();
    expect(await opened).toBe(true);
    expect(got).toBe('project');
  });
});

describe('the recovery copy of a tab', () => {
  it('goes as the tab is closed', async () => {
    const store = memoryStore(), r = new Recovery(store, 'me');
    const tab = (id: number) => ({ id, name: `${id}.cdxml`, mode: 'drawing' as const, path: null, stamp: null, dirty: true, token: 1, copy: async () => ({ name: 'x.cdxml', data: new TextEncoder().encode(cdxml(id)) }) });
    await r.copy([tab(1), tab(2)]);
    const files = async () => (await store.list('recovery/me')).map((f) => f.name).filter((n) => n.startsWith('tab-'));
    expect(await files()).toHaveLength(2);
    await r.closed(1);
    expect(await files()).toEqual(['tab-2.cdxml']);
    await r.closed(7);
    expect(await files()).toEqual(['tab-2.cdxml']);
  });
});

it('a CSV file with commas is read back in the same columns, whatever its fields hold', () => {
  for (const text of ['Name\nA; B\nC; D\n', 'x\n1\t2\n3\t4\n', 'a;b;c,d\ne;f;g,h\n']) {
    const wb = bookFromText('', 'Example');
    parseDelimited(text, ',').forEach((row, r) => row.forEach((v, c) => { if (v) wb.edit('Type', () => wb.sheet.setInput(r, c, v)); }));
    const csv = csvText(wb.sheet, ',');
    expect(parseDelimited(csv)).toEqual(parseDelimited(text, ','));
  }
  // (one read back right anyway stays as it was)
  const plain = bookFromText('Name,Note\nA,b; c\nD,e\n', 'Example');
  expect(csvText(plain.sheet, ',')).toBe('Name,Note\r\nA,b; c\r\nD,e\r\n');
});

describe('Import SI reads the formula of an ion printed with its charge of two', () => {
  const read = (name: string, line: string) => {
    const c = parseCompound('1', name, []);
    parseData(line, c);
    return [c.values.hrms?.adduct, c.values.hrms?.formula];
  };
  // (nicotine, C10H14N2, PubChem CID 89594, with two protons; masses from the atomic masses of AME2020)
  it('with its adduct', () => {
    expect(parseHrms('HRMS (ESI) m/z: [M+2H]²⁺ calcd for C10H16N2²⁺ 82.0651; found 82.0650.')[2]).toBe('C10H16N2²+');
    expect(parseHrms('HRMS (ESI) m/z: [M+H]⁺ calcd for C10H15N2⁺ 163.1230; found 163.1231.')[2]).toBe('C10H15N2+');
    // (succinate, C4H4O4²⁻, PubChem CID 160419, its charge with a hyphen)
    expect(parseHrms('HRMS (ESI) m/z: calcd for C4H4O4²- 58.0060; found 58.0061.')[2]).toBe('C4H4O4²−');
  });
  it('and with none, as an ion of two charges and never one', () => {
    for (const calcd of ['', ' 82.0651']) expect(read('Nicotine', `HRMS (ESI) m/z: found 82.0650, calcd for C10H16N2²⁺${calcd}.`)).toEqual(['[M+2H]2+', 'C10H14N2']);
    // (paraquat, C12H14N2²⁺, PubChem CID 15939)
    for (const calcd of ['', ' 93.0573']) expect(read('Paraquat dichloride salt', `HRMS (ESI) m/z: found 93.0571, calcd for C12H14N2²⁺${calcd}.`)).toEqual(['[M]2+', 'C12H14N2²⁺']);
  });
  it('in brackets or with an en dash, and not the number of a citation', () => {
    for (const f of ['[C10H16N2]²⁺', '(C10H16N2)²⁺', '[C10H16N2]²+']) expect(parseHrms(`HRMS (ESI) m/z: calcd for ${f} 82.0651; found 82.0650.`)[2]).toBe('C10H16N2²+');
    expect(parseHrms('HRMS (ESI) m/z: calcd for C4H4O4²– 58.0060; found 58.0061.')[2]).toBe('C4H4O4²−');
    // (a radical ion of two charges, its dot first)
    for (const [f, is] of [['[C10H16N2]²•⁺', '82.0651', 'C10H16N2²+'], ['C4H4O4²•–', '58.0060', 'C4H4O4²−']].map(([f, mz, is]) => [`${f} ${mz}`, is])) expect(parseHrms(`HRMS (ESI) m/z: calcd for ${f}; found 58.0061.`)[2]).toBe(is);
    for (const [f, is] of [['[C9H12NO]²', 'C9H12NO'], ['(C9H12NO)¹²', 'C9H12NO'], ['C9H12NO⁺²', 'C9H12NO+']]) expect(parseHrms(`HRMS (ESI) m/z: calcd for ${f} 150.0913; found 150.0915.`)[2]).toBe(is);
    expect(parseHrms('HRMS (MALDI-TOF, 10 µJ cm⁻²) m/z: found 150.0915.')[0].ionization).toBe('MALDI-TOF, 10 µJ cm⁻²');
    expect(parseHrms('HRMS (ESI) m/z: [M+2H]²+ calcd for [C10H16N2]²⁺ 82.0651; found 82.0650.')[0].adduct).toBe('[M+2H]2+');
  });
  it('also raised in a document, not as part of the last count', () => {
    const run = (text: string, valign?: 'super' | 'sub') => ({ text, ...(valign ? { valign } : {}) });
    expect(paraText({ runs: [run('calcd for C'), run('10', 'sub'), run('H'), run('16', 'sub'), run('N'), run('2', 'sub'), run('2+', 'super'), run(' 82.0651')] } as unknown as Parameters<typeof paraText>[0])).toBe('calcd for C10H16N2²+ 82.0651');
  });
});

it('conformers listed in the Newman Projection window follow the energy unit as it changes', async () => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  const was = analysisPrefs(), use = (energy: 'kJ/mol' | 'kcal/mol') => setAnalysisPrefs({ ...was, units: { ...was.units, energy } });
  use('kcal/mol');
  const end = { atom: 2, angle: 0, label: 'H', size: 0 };
  const conf = { view: { front: [end], back: [{ ...end, atom: 3, angle: 60 }], frontAtom: 0, backAtom: 1, dihedral: 60 }, energy: 1, index: 0 };
  const got = askNewman(
    { reversed: false, kind: 'newman', source: 'stable', index: 0, turn: 0, method: 'mmff', mark: false, linked: false, ideal: true, wedges: true, rs: false, text: { auto: true } } as Parameters<typeof askNewman>[0],
    { xtb: false, hasStereo: () => false, list: async () => [conf], drawn: async () => conf, paint: () => {}, stop: () => {} } as unknown as Parameters<typeof askNewman>[1], false);
  const table = () => document.querySelector('dialog.newman-dialog .np-list')!.textContent!;
  await vi.waitFor(() => expect(table()).toContain('1.00'));
  use('kJ/mol');
  // (1 kcal is 4.184 kJ, ISO 80000-5)
  expect(table()).toContain('kJ/mol');
  expect(table()).toContain('4.18');
  document.querySelector<HTMLButtonElement>('dialog.newman-dialog [data-act=cancel]')!.click();
  await got;
  setAnalysisPrefs(was);
});

describe('lengths in centimeters', () => {
  afterEach(() => { setLengthUnit('in'); });
  it('Page Setup shows and reads its custom size in them, and a side left alone keeps its length', () => {
    setLengthUnit('cm');
    // (US Letter inside half-inch margins, 540 by 720 pt, on paper 8.5 by 11 in)
    const [w, h] = pageSizeFields(540, 720, 'custom');
    expect([w.value, w.unit, h.value]).toEqual(['21.59', 'cm', '27.94']);
    // (a page of 541.23 by 720 pt: 21.63 cm is not quite that)
    const odd = pageSizeFields(541.23, 720, 'custom');
    expect(pageSizeOf({ paper: 'custom', way: 'portrait', w: odd[0].value!, h: '25.4' }, { w: 541.23, h: 720 })).toEqual({ w: 541.23, h: 648 });
    expect(pageSizeOf({ paper: 'custom', way: 'landscape', w: odd[1].value!, h: odd[0].value! }, { w: 541.23, h: 720 })).toEqual({ w: 720, h: 541.23 });
  });
  it('a slide size with no name is told in them', () => {
    expect(sizeName({ w: 720, h: 720 }, 'cm')).toBe('25.4 × 25.4 cm');
    expect(sizeName({ w: 720, h: 720 })).toBe('10 × 10 in');
  });
});

describe('what the Style panel says of an axis', () => {
  afterEach(() => { axialStyle.helicity = false; });
  it('is P or M when Settings says so, as its label does', () => {
    const doc = new Doc();
    const id = doc.edit('make', () => doc.addAtom(0, 0, 6).id);
    doc.stereo = { atom: () => 'Ra', bond: () => null, settled: true } as unknown as Doc['stereo'];
    axialStyle.helicity = true;
    const section = document.createElement('section'), body = document.createElement('div');
    section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
    document.body.replaceChildren(section, body);
    const p = new StylePanel(section, body, doc, () => ({ atoms: new Set([id]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }) as Selection, () => {});
    p.refresh(true);
    // (Ra is M: IUPAC 2013, P-92.1.2.2.3, for a chirality axis)
    expect(body.textContent).toContain('Calculated: M');
  });
});
