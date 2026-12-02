// @vitest-environment jsdom
// App shell medium fixes from the outside review, second batch. main.ts runs the whole app when
// imported, so its checks read its source (the pattern of triage-app-shell.test.ts); the rest are
// tested for real.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const answers: ('save' | 'discard' | 'cancel')[] = [];
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  askSaveChanges: async () => answers.shift() ?? 'cancel',
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';
import { htmlToRich } from '../src/text/html';
import { plainText } from '../src/richtext';
import { planOf } from '../src/morph/clip';
import { schemeCopy } from '../src/morph/scheme-clip';
import { withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The text of a top-level function of main.ts, to its closing brace. */
function body(start: string): string {
  const at = main.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
}

/** HTML as Chemweave copies it: our own copy of the runs in the attribute, the HTML for other programs. */
const ownHtml = (own: unknown, html = '<p>Example text</p>') => `<div data-chem-illustrator-text="${JSON.stringify(own).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">${html}</div>`;

describe('pasted HTML carrying our own copy of the text', () => {
  it('reads an own copy whose runs are not text as the HTML instead', () => {
    for (const own of [
      { runs: [{ text: 5 }] },
      { runs: [{ text: 'Example', size: 'huge' }] },
      { runs: [{ text: 'Example', size: 1e308 }] },
      { runs: [{ text: 'Example', bold: 'yes' }] },
      { runs: [{ text: 'Example', obj: -1 }] },
      { runs: [{ text: 'Example' }], paras: [{ level: 1e9, list: 'bullet' }] },
      { runs: [{ text: 'Example' }], paras: [{ tabs: 'left' }] },
      { runs: [{ text: 'Example' }], paras: { list: 'bullet' } },
    ]) {
      const r = htmlToRich(ownHtml(own));
      expect(r, JSON.stringify(own)).not.toBeNull();
      expect(plainText(r!.runs), JSON.stringify(own)).toBe('Example text');
      for (const run of r!.runs) expect(typeof run.text).toBe('string');
    }
  });

  it('still reads a good own copy, with its styles and paragraphs', () => {
    const r = htmlToRich(ownHtml({ runs: [{ text: 'H' }, { text: '2', sub: true }, { text: 'O\nnext', bold: true }], paras: [{ list: 'bullet', level: 1 }, { align: 'center', tabs: [{ pos: 36, kind: 'left' }] }] }));
    expect(plainText(r!.runs)).toBe('H2O\nnext');
    expect(r!.runs.find((x) => x.text === '2')?.sub).toBe(true);
    expect(r!.paras[0]).toMatchObject({ list: 'bullet', level: 1 });
    expect(r!.paras[1]).toMatchObject({ align: 'center', tabs: [{ pos: 36, kind: 'left' }] });
  });
});

describe('a web SI project keeps its file name when its title is edited', () => {
  it('Save writes to the file name kept for the project, not the tab\'s title', () => {
    const b = body('async function saveSiWeb(');
    expect(b).toContain('let name = st.name;');
    expect(b).toContain('name = st.name; }');
    expect(b).not.toMatch(/name = tab\.name/);
  });
  it('Reload reads the project file again by its file name', () => {
    const b = body('async function reloadSiWeb(');
    expect(b).toContain('const name = st.name;');
    expect(b).toContain('await openSiWeb(bytes, name, ref);');
  });
});

describe('Add Numbered to the Compound Library', () => {
  it('reads every slide\'s drawing before waiting for the weights', () => {
    const b = body('async function numberedForLibrary(');
    expect(b).toContain('await Promise.all(docs.map((d) => structuresFor(');
    expect(b).not.toContain('for (const d of docs) out.push(...await structuresFor(');
  });
});

describe('closing the window', () => {
  const measure = (t: string, s: number) => t.length * s * 0.5;
  function workspace(discarded: Tab[]) {
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure,
      sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
      si: {
        dirty: () => false, save: async () => true, saveAs: async () => true, open: async () => {}, flush: async () => {},
        discarded: (t: Tab) => { discarded.push(t); },
      } as unknown as WorkspaceHooks['si'],
    };
    return new Workspace(new Doc(), hooks);
  }

  it('Don\'t Save on one tab and then Cancel on a later one discards nothing', async () => {
    const discarded: Tab[] = [];
    const ws = workspace(discarded);
    const a = ws.active, b = ws.newDrawing();
    a.dirty = true; b.dirty = true;
    answers.length = 0;
    answers.push('discard', 'cancel');
    expect(await ws.closeAll()).toBe(false);
    expect(discarded).toEqual([]);
  });

  it('Don\'t Save on every tab discards them once all are answered', async () => {
    const discarded: Tab[] = [];
    const ws = workspace(discarded);
    const a = ws.active, b = ws.newDrawing();
    a.dirty = true; b.dirty = true;
    answers.length = 0;
    answers.push('discard', 'discard');
    expect(await ws.closeAll()).toBe(true);
    expect(discarded).toEqual([a, b]);
  });
});

describe('Whole Scheme', () => {
  const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);
  /**
   * The acid-catalysed dehydration of ethanol to ethene, sulfuric acid drawn above the arrow
   * (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford, 2012, ch. 17: E1
   * elimination of alcohols with H2SO4).
   */
  function dehydration() {
    const doc = new Doc();
    const B = doc.style.bondLength, lw = doc.style.lineWidth;
    return doc.edit('build', () => {
      const at = (x: number, y: number, z = 6) => doc.addAtom(x * B, y * B, z).id;
      const c1 = at(0, 0), c2 = at(0.87, -0.5), o = at(1.73, 0, 8);
      doc.addBond(c1, c2); doc.addBond(c2, o);
      doc.addArrow({ tail: { x: 3 * B, y: 0 }, head: { x: 8 * B, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
      const e1 = at(9.5, 0), e2 = at(10.37, -0.5);
      doc.addBond(e1, e2, 2);
      // H2SO4 above the arrow: S with two OH and two =O
      const s = at(5.5, -1.6, 16);
      const acid = [s];
      for (const [dx, dy, order] of [[-0.9, 0, 1], [0.9, 0, 1], [0, -0.9, 2], [0, 0.7, 2]] as const) {
        const ox = at(5.5 + dx, -1.6 + dy, 8);
        doc.addBond(s, ox, order);
        acid.push(ox);
      }
      return { doc, acid, ethanol: [c1, c2, o], ethene: [e1, e2] };
    });
  }

  it('keeps the structure drawn above the arrow', arial(() => {
    const { doc, acid, ethanol, ethene } = dehydration();
    const plan = planOf(doc);
    expect(plan.groups).toEqual([ethanol, ethene]);
    const copy = schemeCopy(doc, plan);
    for (const id of [...ethanol, ...ethene, ...acid]) expect(copy.atoms.has(id), `atom ${id}`).toBe(true);
    expect(copy.atoms.get(acid[0])!.z).toBe(16);
  }));
});
