// @vitest-environment jsdom

// NMR lists and shift columns, ligands between two metals, contracted labels, locked figures and small finds in keys, formulas and compound
// numbers. One describe for each line of changes/canvas-mediums-2709.md that is not about speed (those are in tests/growth-suite.ts), in its order.
// no source needed: each label is compared with the same compound written another way, or with the atoms its own text names. The shifts are round
// numbers inside the usual ranges (Pretsch, Structure Determination of Organic Compounds, 4th ed., 2009), of no measured compound.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parsePeakReport } from '../src/chem/nmr/check';
import { readPeaks } from '../src/si/nmr';
import { parseUserTable } from '../src/kb/tables';
import { structures } from '../src/cli/ops';
import { atomWarnings } from '../src/chem/warnings';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { countElectrons } from '../src/chem/electrons';
import { groupGraph } from '../src/chem/group-smiles';
import { addNicknames, removeNickname } from '../src/chem/labels';
import { graftGroup } from '../src/chem/rgroup-draw';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc, type Bond, type TextRun } from '../src/model';
import { withFrameMembers } from '../src/io/extract-drawing';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { Keymap, type KeyPress } from '../src/editor/keymap';
import { layoutText } from '../src/text/layout';
import { newDocument, type DocText } from '../src/document/document';
import { linkTypedIds, type SiView } from '../src/si/manuscript';
import { checkSpelling, spellingMenu } from '../src/ui/si-spell';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const C = '13C NMR (101 MHz, CDCl3) δ ';
const shifts = (text: string): number[] => parsePeakReport(text).lists[0].peaks.map((p) => p.value);

/** A label with a plain line to each of these elements, met at the label's characters `ends`. */
const labelOn = (label: string, on: number[], more: { charge?: number; group?: string; ends?: (number | undefined)[]; bond?: Partial<Bond> } = {}): { doc: Doc; id: number } => {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label, ...(more.charge ? { charge: more.charge } : {}), ...(more.group ? { group: more.group } : {}) });
    on.forEach((z, i) => doc.addBond(a.id, doc.addAtom(-14 + 28 * i, 7, z).id, 1, 'solid', { ...more.bond, ...(more.ends?.[i] !== undefined ? { beginAttach: more.ends[i] } : {}) }));
    return a.id;
  });
  return { doc, id };
};
const smiles = async (doc: Doc): Promise<string> => (await structures(doc)).map((s) => s.smiles).join('.');

describe('NMR lists: a pH, a literature list and a range', () => {
  it('reads the shifts after a buffer’s pH and its colon', () => {
    expect(shifts('13C NMR (D2O, δ 67.4) (101 MHz), pH 7.4: 171.4, 60.5, 14.1')).toEqual([171.4, 60.5, 14.1]);
    // (the pH with more conditions after it is still no list)
    expect(shifts('13C NMR (101 MHz, D2O) δ 171.4, 60.5, 14.1; pH 7.4')).toEqual([171.4, 60.5, 14.1]);
  });
  it('a literature list with δH before each shift is left out whole', () => {
    const text = '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 5H), 2.10 (s, 3H); lit. δH 7.25 (s, 5H), δH 2.11 (s, 3H)';
    expect(parsePeakReport(text).lists.map((l) => l.peaks.map((p) => p.value))).toEqual([[7.26, 2.1]]);
    expect(readPeaks(text).peaks.map((p) => p.shift)).toEqual([7.26, 2.1]);
  });
  it('a multiplet’s range at the start is no label because of a label further on', () => {
    const list = '13C NMR (101 MHz, CDCl3) δC20 – 22.5 (m), 14.1, C25: 60.5';
    // (the middle of the range in Check NMR Data, its start in an SI Project)
    expect(shifts(list)).toEqual([21.25, 14.1, 60.5]);
    expect(readPeaks(list).peaks.map((p) => p.shift)).toEqual([20, 14.1, 60.5]);
  });
  // (no source needed: made-up lists, whose shifts are read as typed)
  it.each([['δC1 – 14.0 (m, J(C,F) = 3 Hz), C2 – 22.5 (q), C3: 31.0', [14, 22.5, 31]], ['δC1 – 14.1 (m), 22.5, C2 – 60.5', [14.1, 22.5, 60.5]], ['δC20 – 22.5 (m), 14.1, C21 – 23.5 (m), C22 – 60.5', [22.5, 14.1, 23.5, 60.5]]])('%s keeps its labels', (text, want) => {
    expect(shifts(`${C.trim().replace(/δ$/, '')} ${text}`)).toEqual(want);
  });
  it('a list whose labels go on from the first still has labels', () => expect(shifts(`${C.trim()}C1 – 130.0 (m), C2 – 125.0 (m)`)).toEqual([130, 125]));
});

describe('a decoupled 13C column', () => {
  const nucleus = (h: string) => parseUserTable(`Name\t${h}\nx\t1.5`, 'Mine', 'mine')!.columns[1].shift ?? null;
  it.each(['δ 13C decoupled', 'Shift, 13C decoupled', '13 C decoupled (ppm)', 'δ (ppm), 13C decoupled'])('%s is 13C', (h) => expect(nucleus(h)).toBe('13C'));
  it.each(['shift (13C-decoupled)', '1H shift (13C-decoupled)', 'OH shift, 13C decoupled', 'H (ppm), 13C decoupled', 'Methyl shift, 13C decoupled', 'Shift (ppm) with 13C decoupled'])('%s is 1H', (h) => expect(nucleus(h)).toBe('1H'));
});

describe('a carboxylate between two metals', () => {
  it.each(['O2CMe', 'OAc', 'O2CPh', 'OPiv', 'OCO2Me'])('%s has one metal on each oxygen', async (label) => {
    const { doc, id } = labelOn(label, [46, 46]);
    expect(await smiles(doc)).toMatch(/=\[O\]->\[Pd\]/);
    expect(await smiles(doc)).toMatch(/\[O\]\[Pd\]|\[Pd\]\[O\]/);
    expect(countElectrons(doc, id)[0]).toBeDefined();
  });
  // (no source needed: the same acetate bridge, its − on the oxygen that joins)
  // (no source needed: a symmetric paddlewheel's metals are alike, in whichever order its lines were drawn; Rh2(OAc)4 is Rh(II), Cotton, Murillo and
  // Walton, Multiple Bonds between Metal Atoms, 3rd ed., 2005, chapter 12)
  it.each(['O2CMe', 'O2CPh', 'O2CCH3', 'OCOCF3', 'O2CtBu', 'MeCO2', 'OAc'])('%s leaves the metals it bridges alike', (label) => {
    for (const order of ['one way', 'metal by metal', 'from the acetate']) {
      const states = (metals: number, each: number, z: number) => {
        const doc = new Doc();
        const first = doc.edit('Draw', () => {
          const m = Array.from({ length: metals }, (_, i) => doc.addAtom(i * 40, 0, z).id), lines: [number, number][] = [];
          for (const [p, q] of metals === 2 ? [[0, 1]] : m.map((_, i) => [i, (i + 1) % metals])) for (let i = 0; i < each; i++) {
            const a = doc.addAtom((p + q) * 20, 20 + 15 * i, 8, { label }).id;
            lines.push([m[p], a], [m[q], a]);
          }
          if (order === 'metal by metal') lines.sort((x, y) => x[0] - y[0]);
          for (const [x, y] of lines) if (order === 'from the acetate') doc.addBond(y, x, 1); else doc.addBond(x, y, 1);
          return m[0];
        });
        return countElectrons(doc, first).map((c) => c.oxidation);
      };
      expect([states(2, 4, 45), states(2, 2, 46), states(3, 1, 46), states(3, 2, 46)], order).toEqual([[2, 2], [1, 1], [1, 1, 1], [2, 2, 2]]);
    }
  });
  it('with a − it gives both a pair', async () => expect(await smiles(labelOn('O2CMe', [46, 46], { charge: -1 }).doc)).toBe('CC(=[O]->[Pd])[O-]->[Pd]'));
  // (no source needed: no carbon or fluorine of a carboxylate has a pair to give)
  it.each(['CH3COO', 'MeCOO', 'PhCOO', 'CF3COO'])('%s with a − has none on its carbon or fluorine', async (label) => expect(await smiles(labelOn(label, [46, 46], { charge: -1 }).doc)).not.toMatch(/\[(?:C|c|F)[^\]]*\](?:\([^)]*\))*(?:\(->|->)/));
  it.each(['O2CCO2', 'OCO2'])('%s with a −, which can be another oxygen\'s, gains no hydrogen', async (label) => expect(await smiles(labelOn(label, [46, 46], { charge: -1 }).doc)).not.toContain('H'));
  // (no source needed: one compound drawn in every order of its lines; an aluminum has three bonds of its own, and a pair for the fourth)
  it.each([
    ['[Me2Al(OAc)]2', [[13, 2], [13, 2]], 2, /\[Al-\].*\[Al-\]/], ['Me3Al(OAc)Pd', [[13, 3], [46, 0]], 1, /\[Al-\].*|.*\[Al-\]/], ['Me2Al(OAc)AlMe2', [[13, 2], [13, 2]], 1, /^(?!.*(?:H\]|H-)).*->\[Al\]/],
    ['Me2Al(OAc)Pd', [[13, 2], [46, 0]], 1, /->\[Pd\]/], ['Pd2(OAc)2', [[46, 0], [46, 0]], 2, /->|<-/], ['Li2(OAc)2', [[3, 0], [3, 0]], 2, /->|<-/],
  ] as [string, [number, number][], number, RegExp][])('%s is one structure, whichever line was drawn first', async (_, metals, bridges, has) => {
    const got = new Set<string>();
    for (let v = 0; v < 4 << bridges; v++) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const ms = metals.map(([z, methyls], i) => {
          const m = doc.addAtom(60 * i, 20 * i, z).id;
          for (let k = 0; k < methyls; k++) doc.addBond(m, doc.addAtom(60 * i + 14 * Math.cos(2 * k + 1), (i ? 34 : -14) + 14 * Math.sin(2 * k + 1)).id);
          return m;
        });
        const labels = Array.from({ length: bridges }, (_x, j) => doc.addAtom(30, 25 * j - 40, 8, { label: 'OAc' }).id);
        const lines = labels.flatMap((l, j) => ((v >> j) & 1 ? [[ms[1], l], [ms[0], l]] : [[ms[0], l], [ms[1], l]]));
        if ((v >> bridges) & 1) lines.reverse();
        for (const [m, l] of lines) if ((v >> (bridges + 1)) & 1) doc.addBond(m, l); else doc.addBond(l, m);
      });
      got.add(await smiles(doc));
    }
    expect([...got]).toHaveLength(1);
    expect([...got][0]).toMatch(has);
  });
  it.each(['OC(C)=O'])('a contracted OAc over %s has them as the typed one has', async (group) => expect(await smiles(labelOn('OAc', [46, 46], { group }).doc)).toBe(await smiles(labelOn('OAc', [46, 46]).doc)));
  // (no source needed: an acetate on one metal is joined by its O, as typed)
  it('on one metal, or between a metal and a carbon, it is as before', async () => {
    expect(await smiles(labelOn('O2CMe', [46]).doc)).toBe('CC(=O)[O][Pd]');
    expect(await smiles(labelOn('OAc', [46, 6]).doc)).toBe('CC(=O)[O](C)->[Pd]');
  });
});

describe('a contracted label on a metal', () => {
  it.each([['CH2CH2NH2', 'CCN', 'N'], ['CH2CH2OH', 'CCO', 'O'], ['CH2CH2PMe2', 'CCP(C)C', 'P']])('%s is saved as the typed label is', async (label, group, donor) => {
    const ends = [undefined, label.lastIndexOf(donor)], typed = labelOn(label, [6, 46], { ends }), contracted = labelOn(label, [6, 46], { ends, group });
    expect(await smiles(contracted.doc)).toBe(await smiles(typed.doc));
    expect(await smiles(contracted.doc)).toContain('->[Pd]');
    const dative = (d: Doc) => (writeCdxml(d).match(/Order="dative"/g) ?? []).length;
    expect(dative(contracted.doc)).toBe(dative(typed.doc));
    expect(dative(contracted.doc)).toBeGreaterThan(0);
    expect(countElectrons(contracted.doc)).toEqual(countElectrons(typed.doc));
  });
  it('one whose group is more than its text keeps its ordinary bond', async () => {
    expect(await smiles(labelOn('CH2CH2NH2', [6, 46], { ends: [undefined, 6], group: 'C(C)N' }).doc)).not.toContain('->');
  });
  it('and still is once Contract Label has made its name an abbreviation of the person\'s own', async () => {
    const saved = (more: { group?: string }) => smiles(labelOn('CH2CH2NH2', [46], { ends: [6], ...more }).doc), typed = await saved({});
    // (as Editor.contractLabel does)
    addNicknames({ CH2CH2NH2: 'CCN' });
    try {
      expect(await saved({})).toBe(typed);
      expect(await saved({ group: 'CCN' })).toBe(typed);
    } finally { removeNickname('CH2CH2NH2'); }
  });
});

describe('a nitrate or hydrogen carbonate on aluminum or gallium', () => {
  it.each([[13, 'NO3-', 0], [31, 'NO3-', 0], [13, 'NO3', -1], [13, 'HCO3-', 0]])('on element %i, %s with charge %i is held by its oxygen', async (z, label, charge) => {
    const { doc, id } = labelOn(label, [z], { charge });
    doc.edit('Methyls', () => { const m = [...doc.atoms.values()].find((a) => a.z === z && a.id !== id)!; for (let i = 0; i < 3; i++) doc.addBond(m.id, doc.addAtom(30, 14 * i, 6).id, 1); });
    const got = await smiles(doc);
    expect(got).toMatch(/\[(?:Al|Ga)-\]\(\[CH3\]\)\(\[CH3\]\)\[O\]|\[O\]\[(?:Al|Ga)-\]/);
    expect(got).not.toContain('->');
  });
});

describe('tooltips of a phosphine and of a complex ion', () => {
  const tip = (label: string) => { const { doc, id } = labelOn(label, []), a = doc.atoms.get(id)!; return labelTip(label, labelTipBonds(doc, a), undefined, labelTipJoins(doc, a)); };
  // (counted from the groups named: tolyl C7H7, tert-butyl C4H9, phenyl C6H5; two thiocyanates or cyanides;
  // the pentaammines are [Co(NH3)5X]2+, six-coordinate: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 26)
  it.each([['TolPtBu2', 'C15H25P'], ['PtBuPh2', 'C16H19P'], ['o-TolPtBu2', 'C15H25P'], ['AgSCN2−', 'C2AgN2S2−'], ['VO2CN2−', 'C2N2O2V−'], ['Co(NH3)5CN2+', 'CH15CoN6 2+'], ['Co(NH3)5Cl2+', 'ClCoH15N5 2+']])('%s is %s, with no bond left open', (label, formula) => {
    expect(tip(label)?.formula).toBe(formula);
    expect(tip(label)?.smiles).not.toContain('*');
  });
});

describe('a plain line to a metal from one of several alike donors', () => {
  it('is said to be unclear where they differ farther away', () => {
    const { doc, id } = labelOn('O2NC6H4N=NPh', [46]);
    expect(atomWarnings(doc, doc.atoms.get(id)!).join(' ')).toMatch(/^The bond from .* could be from several of its atoms/);
  });
});

describe('an R group with too many bonds', () => {
  /** Whether a drawn group whose atom has this label is put on an R1 with these bonds to the core. */
  const put = (label: string, orders: number[]): boolean => {
    const drawing = new Doc(), doc = new Doc();
    drawing.edit('Draw', () => { drawing.addBond(drawing.addAtom(0, 0, 6, { attach: 'Wavy' }).id, drawing.addAtom(14, 0, 6, { label }).id, 1); });
    let r = 0, ok = false;
    doc.edit('Draw', () => { r = doc.addAtom(0, 0, 6, { label: 'R1' }).id; orders.forEach((o, i) => doc.addBond(r, doc.addAtom(14 * Math.cos(2 * i), 14 * Math.sin(2 * i), 6).id, o)); });
    const { atoms, bonds } = drawing;
    doc.edit('Put', () => { ok = graftGroup(doc, r, { drawing: { atoms: [...atoms.values()], bonds: [...bonds.values()], captions: [], arrows: [], shapes: [] } }, 14); });
    return ok;
  };
  it.each(['OMe', 'F', 'Cl', 'NMe2', 'NO2'])('%s is not put on two or three single bonds', (label) => { for (const orders of [[1, 1], [1, 1, 1], [2, 1]]) expect(put(label, orders), String(orders)).toBe(false); });
  it.each(['O2', 'NHCO', 'OCH2', 'NMe', 'O', 'NH'])('%s still links two atoms', (label) => expect(put(label, [1, 1])).toBe(true));
  // (no source needed: links by their free bonds, a sulfonyl's and a quaternary carbon's among them)
  it.each(['NHSO2', 'OSO2', 'OCMe2', 'OCF2', 'NHCMe2', 'OP(O)(OMe)', 'N(Me)SO2'])('%s links two atoms too', (label) => expect(put(label, [1, 1])).toBe(true));
  it.each(['OMe', 'F', 'NMe2', 'NO2'])('%s is still put on one', (label) => expect(put(label, [1])).toBe(true));
});

describe('ozonide in brackets', () => {
  it.each(['O3⁻', '[O3]⁻', 'O3–', '[O3]–'])('%s keeps its unpaired electron, so no group is made of it', (label) => {
    const doc = new Doc(), id = doc.edit('d', () => doc.addAtom(0, 0, 8, { label }).id), why: { join?: string } = {};
    expect(groupGraph(doc, new Set([id]), id, why as never)).toBeNull();
  });
});

describe('Show Stereo Labels and locked structures', () => {
  it('leaves out a locked figure’s structures', () => {
    const doc = new Doc();
    let free = 0;
    doc.edit('m', () => {
      const a = doc.addAtom(0, 0, 6).id, b = doc.addAtom(20, 0, 8).id;
      doc.addBond(a, b, 1);
      free = doc.addAtom(200, 200, 6).id;
      doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 50, y2: 30, energy: {} as never, locked: true, frame: { atoms: [a], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    expect(new Editor(doc, new Renderer(document.createElement('canvas'), document.createElement('canvas')), document.createElement('div')).shownAtoms()).toEqual([free]);
    expect(main).toMatch(/function toggleStereoLabels\(\)[\s\S]{0,300}editor\.structuresLocked\) \{ flash\(LOCKED_WHY[\s\S]{0,500}: editor\.shownAtoms\(\);/);
  });
});

describe('Copy as SMILES of a selected frame', () => {
  it('takes the structures the frame holds', () => {
    const body = main.slice(main.indexOf('function chemistryInSelection()'), main.indexOf('/** The drawing those atoms are written from'));
    expect(body).toContain('pickedWithFrames().atoms');
    expect(body).not.toContain('editor.sel.atoms');
  });
  it('without what is hidden in it', () => {
    const doc = new Doc();
    const [a, h, c, k, f] = doc.edit('Draw', () => {
      const at = [doc.addAtom(0, 0, 7).id, doc.addAtom(20, 0, 8).id, doc.addCaption({ x: 0, y: 20, runs: [{ text: 'Cl−' }], justify: 'left' }).id, doc.addCaption({ x: 20, y: 20, runs: [{ text: 'Br−' }], justify: 'left', hidden: true }).id];
      doc.updateAtom(at[1], { ole: { id: 'o', hidden: true } } as never);
      return [...at, doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 50, y2: 30, frame: { atoms: at.slice(0, 2), captions: at.slice(2), arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never).id];
    });
    const sel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set([f]) };
    const got = (shown: boolean) => { const s = withFrameMembers(doc, sel, shown); return [[...s.atoms], [...s.captions]]; };
    expect(got(true)).toEqual([[a], [c]]);
    // (Copy keeps them)
    expect(got(false)).toEqual([[a, h], [c, k]]);
  });
  it('and the Analysis panel weighs all of it, the drawn cation with the chloride typed beside it', () => {
    const run = main.slice(main.indexOf('async function runAnalysis('), main.indexOf('const key = analysisRunKey('));
    expect(run).toContain('pickedWithFrames().atoms');
    expect(run).not.toContain('editor.sel.atoms');
  });
});

describe('Standard Key on a German keyboard', () => {
  it('Ctrl+/ put back leaves Ctrl+- its own action', () => {
    const minus = { key: '-', code: 'Slash', ctrlKey: true, altKey: false, metaKey: false, shiftKey: false } as KeyPress;
    const km = new Keymap({ command: { 'Ctrl+,': 'command preferences', 'Ctrl+/': 'command print' } });
    km.resetAction('command', 'command print');
    expect(km.lookup('command', 'Ctrl+-', minus)).toBe(new Keymap({}).lookup('command', 'Ctrl+-', minus));
  });
  it('nor when another key has a shortcut of its own', () => {
    const minus = { key: '-', code: 'Slash', ctrlKey: true, altKey: false, metaKey: false, shiftKey: false } as KeyPress;
    const km = new Keymap({ command: { 'Ctrl+[': 'command cut', 'Ctrl+/': 'command print' } });
    km.resetAction('command', 'command print');
    expect(km.lookup('command', 'Ctrl+-', minus)).toBe(new Keymap({}).lookup('command', 'Ctrl+-', minus));
  });
});

describe('Make Compound Numbers with a deleted word hidden', () => {
  it('leaves two numbers with a deleted word between them as typed', () => {
    const view = { targets: [{ key: 'c-1', kind: 'compound', label: '1', caption: '' }, { key: 'c-2', kind: 'compound', label: '2', caption: '' }, { key: 'c-12', kind: 'compound', label: '12', caption: '' }], pages: new Map() } as unknown as SiView;
    const del = ' and ', runs: TextRun[] = [{ text: 'Esters ' }, { text: '1', bold: true }, { text: del, bold: true, rev: 'del|Researcher|2026-01-01T00:00:00Z' }, { text: '2', bold: true }, { text: ' were made.' }];
    const t = { ...newDocument(), runs, paras: [{}] } as DocText;
    expect(linkTypedIds(t, view, (r: TextRun) => r.text === del).t.runs).toEqual(runs);
  });
  it('links them with a comma typed between in its place', () => {
    const view = { targets: [{ key: 'c-1', kind: 'compound', label: '1', caption: '' }, { key: 'c-2', kind: 'compound', label: '2', caption: '' }], pages: new Map() } as unknown as SiView;
    const by = '|Researcher|2026-01-01T00:00:00Z', del = ' and ', runs: TextRun[] = [{ text: 'Esters ' }, { text: '1', bold: true }, { text: del, rev: `del${by}` }, { text: ', ', rev: `ins${by}` }, { text: '2', bold: true }, { text: ' were made.' }];
    const t = { ...newDocument(), runs, paras: [{}] } as DocText;
    expect(linkTypedIds(t, view, (r: TextRun) => r.text === del).t.runs.filter((r) => r.xref ?? r.obj).length).toBe(2);
  });
});

describe('Fix All in This Text over a line break', () => {
  it('keeps a subscript that was right', () => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.CSS = { highlights: new Map() };
    g.Highlight = class extends Set<Range> {};
    Range.prototype.getClientRects = function (this: Range) { return (this.toString() === 'K2CO3' ? [{ left: 0, right: 10, top: 0, bottom: 10 }] : []) as unknown as DOMRectList; };
    // (as a browser does it: a command on text that has the format already takes it off)
    document.execCommand = ((command: string) => {
      const r = getSelection()!.getRangeAt(0), up = r.startContainer.parentElement!, tag = command === 'subscript' ? 'SUB' : command === 'superscript' ? 'SUP' : 'I';
      if (command === 'insertHTML') return false;
      if (up.tagName === tag) { up.replaceWith(...up.childNodes); return true; }
      const el = document.createElement(tag); el.append(r.extractContents()); r.insertNode(el);
      return true;
    }) as typeof document.execCommand;
    const box = document.createElement('div');
    box.className = 'si-rich'; box.contentEditable = 'true'; box.tabIndex = 0;
    box.innerHTML = 'DMSO-d<sub>6</sub><br>K2CO3';
    document.body.append(box);
    checkSpelling(box);
    expect(spellingMenu(box, new MouseEvent('contextmenu', { clientX: 5, clientY: 5, cancelable: true }))).toBe(true);
    [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent!.startsWith('Fix All'))!.click();
    expect(box.innerHTML.toLowerCase()).toBe('dmso-<i>d</i><sub>6</sub><br>k<sub>2</sub>co<sub>3</sub>');
  });
});

describe('a very long word of soft hyphens', () => {
  const measure = (s: string, size: number) => s.length * size * 0.5;
  it('breaks at the last hyphen that fits, in a text box and in a document', () => {
    for (const boxes of [false, true]) {
      const l = layoutText({ runs: [{ text: 'ab\u00ad'.repeat(400) }], justify: 'left', wrap: 103, ...(boxes ? { boxes } : {}) } as never, 10, measure as never);
      // (5 points a character: 9 pairs and a hyphen are 95, 10 would be 105)
      expect(l.lines.length).toBe(Math.ceil(400 / 9));
    }
  });
});
