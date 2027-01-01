// @vitest-environment jsdom
//
// The full code sweep of SI projects, the Smart Scheme pane and Check NMR Data (coordinators #2583).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NamerGraph } from '../src/chem/namer-graph';
import { ShiftTable } from '../src/chem/nmr/lookup';
import { plainMeasure } from '../src/chem/reaction';
import { insertSlot, makeSmart, readSmart } from '../src/chem/smart-scheme';
import { Doc } from '../src/model';
import { KNOWN_COMPOUND_SENTENCE } from '../src/si/fields';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, compoundsOf, valuesOf, type Json } from '../src/si/project';
import { parseMarkup } from '../src/si/markup';
import * as I from '../src/si/si-import';
import * as A from '../src/si/si-import-apply';
import * as Rd from '../src/si/si-import-read';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { NmrPanel, type NmrHost } from '../src/ui/nmr-panel';
import { closeSmartGallery, showSmartGallery } from '../src/ui/smart-gallery';
import { SmartPane, type SmartPaneHooks } from '../src/ui/smart-pane';

beforeAll(() => {
  if (document.createElement('div').isContentEditable === undefined) Object.defineProperty(HTMLElement.prototype, 'isContentEditable', { configurable: true, get(this: HTMLElement) { return this.contentEditable === 'true'; } });
});
afterEach(() => { closeSmartGallery(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); document.body.replaceChildren(); });
const settle = async (): Promise<void> => { for (let k = 0; k < 8; k++) await new Promise((r) => setTimeout(r, 0)); };

describe('An SI project', () => {
  // (the compound's data is made up)
  const para = (markup: string): Rd.Para => Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0].runs));
  it('keeps a sentence for the literature typed with no reference yet, when an SI is imported', async () => {
    const plan = () => I.analyse([para('**4-Methoxytoluene (5a).** Colorless oil (49.5 mg, 81%). The spectral data matched those reported in the literature.')]);
    const after = async (text: string) => {
      const p = await SiProject.create(new MemoryFolder('P'), 'P'), data = await p.addSection('data', 'Products');
      await p.setIdTable(data.id, ['5a']);
      const c = await p.addCompound(data.id, undefined, 'My name');
      await p.addField(c, { key: 'references' });
      valuesOf(c).references = { text, refs: [] };
      const merged = (await A.applyPlan(p, plan(), 'si.docx', { sectionId: data.id })).merged['5a'];
      return [(valuesOf(c).references as Json).text, merged.some((x) => x.startsWith('References'))];
    };
    expect(await after('Its melting point agrees with that given by the supplier.')).toEqual(['Its melting point agrees with that given by the supplier.', true]);
    // (the usual sentence, which the program fills in, and an empty one are not typed)
    for (const text of ['', KNOWN_COMPOUND_SENTENCE]) expect((await after(text))[1], text).toBe(false);
  });

  it('keeps every compound’s place when one is restored while another can’t be read', async () => {
    const f = new MemoryFolder('P'), p = await SiProject.create(f, 'P'), s = await p.addSection('data', 'Products');
    const made = [];
    for (const n of ['A', 'B', 'C', 'D']) made.push(await p.addCompound(s.id, undefined, n));
    const file = `${made[1].folder}/compound.json`, whole = (await f.readText(file))!;
    await f.writeText(file, '{');
    await p.reload();
    await p.deleteCompound(made[3].id);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    await f.writeText(file, whole);
    await p.reload();
    expect(compoundsOf(p.section(s.id)).map((c) => c.id)).toEqual(made.map((c) => c.id));
  });
  it('keeps the place of a compound beside the restored one that can’t be read or whose file isn’t there yet', async () => {
    for (const how of ['damaged', 'absent']) for (const [gone, other] of [[1, 2], [3, 1]]) {
      const f = new MemoryFolder('P'), p = await SiProject.create(f, 'P'), s = await p.addSection('data', 'Products');
      const made = [];
      for (const n of ['A', 'B', 'C', 'D']) made.push(await p.addCompound(s.id, undefined, n));
      await p.deleteCompound(made[gone].id);
      const file = `${made[other].folder}/compound.json`, whole = (await f.readText(file))!;
      if (how === 'damaged') await f.writeText(file, '{'); else await f.move(file, 'elsewhere.json');
      await p.reload();
      await restoreFromTrash(p, (await listTrash(p))[0].id);
      await f.writeText(file, whole);
      await p.reload();
      expect(compoundsOf(p.section(s.id)).map((c) => c.id), `${how} ${gone}`).toEqual(made.map((c) => c.id));
    }
  });

  it('does not delete a figure over a line another program added to the text meanwhile', async () => {
    const f = new MemoryFolder('P'), p = await SiProject.create(f, 'P'), s = await p.addSection('text', 'Notes');
    const id = await p.addTextFigure(s, new Uint8Array([1, 2, 3]), 'png');
    const file = `${s.folder}/content.txt`;
    await p.writeSectionText(s, `Before\n!figure{${id}}\nAfter`);
    const move = f.move.bind(f);
    f.move = async (a: string, b: string) => { await f.writeText(file, `Before\n!figure{${id}}\nAfter\nTheirs`); return move(a, b); };
    await expect(p.deleteTextObject(s, 'figure', id)).rejects.toThrow();
    expect(await f.readText(file)).toContain('Theirs');
  });
});

describe('The Smart Scheme pane', () => {
  it('adds a step on the branch selected, not on the first that leaves the same species', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    let id = 0;
    // A → B above and A → C below
    const at = [{ x: 100, y: 200 }, { x: 300, y: 100 }, { x: 300, y: 300 }];
    doc.edit('make', () => {
      const caps = ['A', 'B', 'C'].map((t, i) => doc.addCaption({ ...at[i], runs: [{ text: t }], justify: 'center' }));
      const arrows = [1, 2].map((b) => doc.addArrow({
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
        tail: { x: 150, y: 200 + (at[b].y - 200) * 0.25 }, head: { x: 250, y: 200 + (at[b].y - 200) * 0.75 },
        step: { reactants: ['c' + caps[0].id], products: ['c' + caps[b].id], above: [], below: [], manual: true },
      }));
      id = makeSmart(doc, m, { atoms: new Set(), bonds: new Set(), captions: new Set(caps.map((c) => c.id)), arrows: new Set(arrows.map((a) => a.id)), shapes: new Set() })!;
    });
    const names = (): string[] => { const r = readSmart(doc, m, id)!, name = (k: number) => doc.captions.get(r.slots[k].caption!)!.runs.map((x) => x.text).join(''); return r.links.map((l) => `${name(l.from)}→${name(l.to)}`).sort(); };
    const step = readSmart(doc, m, id)!.links.findIndex((l) => doc.captions.get(readSmart(doc, m, id)!.slots[l.to].caption!)!.runs[0].text === 'C');
    const hooks = new Proxy({
      doc: () => doc, measure: () => m, selected: () => id, screenRect: (r: unknown) => r, area: () => ({ x1: 0, y1: 0, x2: 1000, y2: 800 }), work: () => new DOMRect(0, 0, 1000, 800), picked: () => ({ step }),
      add: (frame: number, after: number, link?: number) => doc.edit('add', () => { insertSlot(doc, m, frame, after, 'N', link); }),
    } as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : () => undefined) });
    const pane = new SmartPane(hooks as unknown as SmartPaneHooks);
    pane.setOutlineOpen(true);
    pane.refresh();
    document.querySelector<HTMLButtonElement>('.sp-add-step')!.click();
    expect(names()).toEqual(['A→B', 'A→N', 'N→C']);
  });
  it('says in the gallery that the structures selected take the places of a cycle’s species', () => {
    const note = (selected: number) => { void showSmartGallery({ anchor: null, work: { left: 0, top: 0, right: 800 }, preview: () => '<svg xmlns="http://www.w3.org/2000/svg"/>', selected, canConvert: false, styleKey: 'test', initialTab: 'cycles' }); const p = document.querySelector<HTMLElement>('.sg-cust-taken')!, got = p.hidden ? '' : p.textContent; closeSmartGallery(); return got; };
    expect([note(0), note(1), note(2)]).toEqual(['', 'The structure selected on the page takes the place of Species 1.', 'The 2 structures selected on the page take the places of the first species, as many as the cycle has.']);
  });
});

describe('Check NMR Data', () => {
  /** The panel's section for ethane, open. */
  const open = async (more: Partial<NmrHost> = {}) => {
    localStorage.setItem('ci-nmr-auto', '1');
    localStorage.setItem('ci-nmr-open', '1');
    const head = new TextEncoder().encode(JSON.stringify({ version: 1, scale: { '13C': 50, '1H': 1000 }, params: { '13C': { maxr: 5, depth: 0 }, '1H': { maxr: 4, depth: 0 } }, sections: [] }));
    const table = new Uint8Array(12 + head.length + ((8 - ((12 + head.length) % 8)) % 8));
    table.set(new TextEncoder().encode('NMRH'));
    new DataView(table.buffer).setUint32(4, 1, true);
    new DataView(table.buffer).setUint32(8, head.length, true);
    table.set(head, 12);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => table.buffer })));
    // (made-up shifts: every carbon and hydrogen alike)
    const hit = (value: number) => ({ value, spread: 0.1, radius: 3, n: 12 });
    vi.spyOn(ShiftTable.prototype, 'predictAll').mockImplementation((g) => g.atoms.map((a, i) => ({ atom: i, c13: hit(20 * a.h), h1: hit(a.h), hCount: a.h })) as never);
    // (ethane)
    const graph = { atoms: [0, 1].map(() => ({ el: 'C', q: 0, iso: 0, legacy: null, cip: null, tag: null, arom: false, xh: 0, h: 3, rad: 0, deg: 1 })), bonds: [{ u: 0, v: 1, o: 1, ez: null, ring: false }] } as unknown as NamerGraph;
    const mol = ['', '', '', '  2  1  0  0  0  0  0  0  0  0999 V2000', '    0.0000    0.0000    0.0000 C   0  0', '    1.0000    0.0000    0.0000 C   0  0', '  1  2  1  0', 'M  END'].join('\n');
    const nmr = new NmrPanel({ url: 'nmr.bin', graph: async () => ({ graph }), redraw: () => {}, copy: async () => {}, flash: () => {}, ...more } as unknown as NmrHost);
    const root = document.createElement('div');
    root.innerHTML = '<div class="frag"><div class="an-buttons"></div></div>';
    document.body.append(root);
    nmr.attach(root, [{ molblock: mol, map: [0, 1] }]);
    await settle();
    return { nmr, section: root.querySelector<HTMLDetailsElement>('details.nmr')! };
  };
  it('compares the list as it is when typing goes on while it is read', async () => {
    const gates: (() => void)[] = [];
    let wait = false;
    const { nmr, section } = await open({ importedTables: async () => { if (wait) await new Promise<void>((r) => { gates.push(r); }); return null; } });
    section.querySelector<HTMLButtonElement>('.nmr-check')!.click();
    const paste = (text: string): void => { const ta = section.querySelector<HTMLTextAreaElement>('.ck-box textarea')!; ta.value = text; ta.dispatchEvent(new Event('input', { bubbles: true })); };
    paste('1H NMR (400 MHz, CDCl3) δ 3.00 (s, 6H)');
    wait = true;
    section.querySelector<HTMLButtonElement>('.ck-run')!.click();
    await settle();
    paste('1H NMR (400 MHz, CDCl3) δ 9.00 (s, 6H)');
    wait = false;
    for (const go of gates.splice(0)) go();
    await settle();
    const st = nmr.checkState(0, false) as unknown as { checked: string; text: string };
    expect([gates.length, st.checked]).toEqual([0, st.text]);
    expect(st.text).toContain('9.00');
  });
  it('takes the spectrum of the earlier solvent out of the Spectrum window at once', async () => {
    const { nmr, section } = await open();
    const refresh = vi.fn();
    Object.assign(nmr, { win: { refresh, visible: true, mark: () => {} } });
    const solvent = section.querySelector<HTMLSelectElement>('select.nmr-solvent')!;
    solvent.value = [...solvent.options].find((o) => o.value !== solvent.value)!.value;
    solvent.dispatchEvent(new Event('change'));
    // (not only when the new prediction is there)
    expect(refresh).toHaveBeenCalled();
  });
});
