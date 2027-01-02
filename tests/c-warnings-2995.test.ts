// @vitest-environment jsdom
//
// What was left of the one warning system (coordinators #2995).
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Doc, type BondDisplay } from '../src/model';
import FULL from '../src/chem/ligand-library-full.json';
import type { Template } from '../src/chem/templates';
import { StructureChecks } from '../src/chem/warnings';
import { fixWarning, ignoreWarnings } from '../src/warnings/drawing';
import { expandLigand, loadFullLigands } from '../src/chem/expand';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { countElectrons } from '../src/chem/electrons';
import { grammarIssues } from '../src/text/grammar';
import { changeCase } from '../src/richtext';
import * as typing from '../src/text/typing';
import { rowMolfiles } from '../src/chem/rgroup';
import type { Measure } from '../src/editor/arrange';

const m: Measure = { caption: () => ({ w: 20, h: 10 }), label: () => ({ w: 8, h: 8 }) } as unknown as Measure;
const main = readFileSync('src/main.ts', 'utf8');

describe('ligands drawn out in full', () => {
  // (SIPHOS's spiro rings and Me6TREN's three arms have no flat drawing without one crowded place)
  const CROWDED = new Set(['lig-siphos-full', 'me6tren-full']);
  it('none has atoms or bonds on top of each other', () => {
    const bad: string[] = [];
    for (const t of FULL as unknown as Template[]) {
      if (CROWDED.has(t.id)) continue;
      const doc = new Doc();
      doc.edit('Place', () => {
        const ids = t.atoms.map(([x, y, el, charge, label]) => doc.addAtom(x * 14.4, y * 14.4, 6, { label: label ?? (el === 'C' ? undefined : el), charge: charge ?? 0 }).id);
        for (const [a, b, order] of t.bonds) doc.addBond(ids[a], ids[b], order);
      });
      const checks = new StructureChecks(doc);
      checks.update();
      if (checks.list('list').some(({ found }) => found.some((f) => f.type === 'structure.atom-on-atom' || f.type === 'structure.atom-on-bond'))) bad.push(t.id);
    }
    expect(bad).toEqual([]);
  });
});

describe('a ligand drawn out on a metal', () => {
  const placed = async (label: string, angle: number) => {
    await loadFullLigands();
    const doc = new Doc(), x = Math.cos(angle) * 14.4, y = Math.sin(angle) * 14.4;
    let id = 0, pd = 0;
    doc.edit('Draw', () => {
      pd = doc.addAtom(0, 0, 46).id;
      id = doc.addAtom(x, y, 6, { label }).id;
      doc.addBond(pd, id);
      doc.addBond(pd, doc.addAtom(-x, -y, 17).id);
    });
    doc.edit('Expand', () => { expect(expandLigand(doc, id, true)).not.toBeNull(); });
    const checks = new StructureChecks(doc);
    checks.update();
    const p = doc.neighbors(pd).find((a) => a.z === 15)!;
    return { found: checks.list('list').flatMap(({ found }) => found.filter((f) => f.type === 'structure.atom-on-atom' || f.type === 'structure.atom-on-bond').map((f) => f.text)), at: [p.x - x, p.y - y],
      // (a bond of the P less than 40° from the one to the metal)
      pinched: doc.neighbors(p.id).some((a) => a.id !== pd && ((a.x - p.x) * -x + (a.y - p.y) * -y) / (Math.hypot(a.x - p.x, a.y - p.y) * 14.4) > Math.cos(40 * Math.PI / 180)) };
  };
  it('with one donor stays clear of the metal and of the ligand across it, its P where the label was', async () => {
    for (const label of ['JohnPhos', 'tBuDavePhos', 'DavePhos', 'RuPhos', 'XPhos', 'SPhos', 'BrettPhos', 'CPhos']) for (const angle of [0, 0.65, Math.PI / 2, 3]) {
      const { found, at, pinched } = await placed(label, angle);
      expect(found, `${label} at ${angle}`).toEqual([]);
      expect(Math.hypot(at[0], at[1]), label).toBeLessThan(0.51);
      expect(pinched, `${label} at ${angle}`).toBe(false);
    }
  });
});

describe('Change to Line', () => {
  it('keeps the line dashed and in its group', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0), b = doc.addAtom(20, 0);
      doc.updateAtom(a.id, { grp: 7 }); doc.updateAtom(b.id, { grp: 7 });
      id = doc.addBond(a.id, b.id, 1, 'dash').id;
    });
    const f = new StructureChecks(doc);
    f.update();
    const found = f.foundOn('bond', id)[0];
    expect(found.fix).toBe('line');
    doc.edit('Change to Line', () => { fixWarning(doc, { kind: 'bond', id, f: found }, m); });
    expect([...doc.shapes.values()][0]).toMatchObject({ kind: 'line', dashed: true, grp: 7 });
  });
});

describe('a repeat bracket whose warning was ignored', () => {
  it('counts as unread again once its label is another', () => {
    const doc = new Doc();
    let id = 0;
    const ids: number[] = [];
    doc.edit('Draw', () => {
      for (let k = 0; k < 4; k++) { ids.push(doc.addAtom(k * 14.4, 0).id); if (k) doc.addBond(ids[k - 1], ids[k]); }
      // (beside the chain and facing it, cutting no bond)
      id = doc.addShape({ kind: 'bracket', bracket: 'square', side: 'left', repeat: '2', x1: -12, y1: -12, x2: -8, y2: 12 } as never).id;
    });
    const row = () => rowMolfiles(doc, ids, [], [{ values: [] }])[0];
    expect(row()).toBeNull();
    const checks = new StructureChecks(doc);
    checks.update();
    doc.edit('Ignore', () => ignoreWarnings(doc, checks.foundOn('shape', id).map((f) => ({ kind: 'shape' as const, id, f })), (k, n) => checks.foundOn(k, n)));
    expect(row()).not.toBeNull();
    doc.edit('Label', () => doc.updateShape(id, { repeat: '3' }));
    expect(row()).toBeNull();
  });
});

describe('words left as written', () => {
  it('tell an open Warnings list', () => {
    const told = vi.fn();
    (typing as { onLeftAsWritten?(f: () => void): void }).onLeftAsWritten?.(told);
    (typing as { leaveAsWritten?(w: string): void }).leaveAsWritten?.('Examplol');
    expect(told).toHaveBeenCalledTimes(1);
    expect(typing.leftAsWritten.has('examplol')).toBe(true);
    expect(main).toContain('onLeftAsWritten(wordsChanged);');
  });
  it('check the document again when the dictionary changes', () => {
    // (a redraw on its own would draw the underlines it had already worked out)
    // (the settings are read before the document's mode has loaded: docMode may not be there yet)
    expect(main).toMatch(/function wordsChanged\(\)[^}]*docMode\?\.wordsChanged\(\)/);
  });
});

describe('the article check', () => {
  const fixes = (t: string) => grammarIssues(t).filter((x) => x.kind === 'article').map((x) => x.fix);
  it('finds a RNA and an p-tolyl', () => {
    expect(fixes('It binds a RNA strand.')).toEqual(['an']);
    expect(fixes('It has an p-tolyl group, an t-butyl group and an p-TsOH salt.')).toEqual(['a', 'a', 'a']);
    expect(fixes('It has an RNA strand, a p-tolyl group, an m-tolyl group, an n-butyl group and a pH of 7.')).toEqual([]);
  });
});

describe('Change Case', () => {
  const to = (text: string, mode: 'sentence' | 'title') => changeCase([{ text }], 0, text.length, mode).map((r) => r.text).join('');
  it('keeps a Greek symbol, and capitalizes a Greek word', () => {
    expect(to('λmax is 350 nm. α-pinene', 'sentence')).toBe('λmax is 350 nm. α-pinene');
    expect(to('the α-pinene', 'title')).toBe('The α-Pinene');
    expect(to('αβ-unsaturated', 'sentence')).toBe('αβ-unsaturated');
    expect(to('λόγος', 'sentence')).toBe('Λόγος');
    expect(to('ο λόγος', 'sentence')).toBe('Ο λόγος');
  });
});

describe('Electron Count', () => {
  it('takes an isocyanide drawn with its atoms for an L ligand', () => {
    const doc = new Doc();
    let metal = 0;
    doc.edit('Draw', () => {
      metal = doc.addAtom(0, 0, 24).id;
      for (let k = 0; k < 6; k++) {
        const x = Math.cos((k * Math.PI) / 3) * 14.4, y = Math.sin((k * Math.PI) / 3) * 14.4;
        const c = doc.addAtom(x, y), n = doc.addAtom(2 * x, 2 * y, 7), me = doc.addAtom(3 * x, 3 * y);
        doc.addBond(metal, c.id); doc.addBond(c.id, n.id, 3); doc.addBond(n.id, me.id);
      }
    });
    // Isocyanides, CNR, are two-electron (L) ligands like CO, so Cr(CNMe)6 is ML6 with 18 electrons: Crabtree,
    // The Organometallic Chemistry of the Transition Metals, 6th ed., Wiley 2014, section 4.1.
    expect(countElectrons(doc, metal)[0]).toMatchObject({ l: 6, x: 0, electrons: 18, oxidation: 0 });
  });

  /** Fe–C≡N–X, its N with a label or joined to another atom. */
  const iron = (x: { label?: string; z?: number; display?: BondDisplay; end?: string }, reopen = false) => {
    let doc = new Doc();
    let fe = 0;
    doc.edit('Draw', () => {
      fe = doc.addAtom(0, 0, 26).id;
      const c = doc.addAtom(14, 0), n = doc.addAtom(28, 0, 7, x.label ? { label: x.label } : {});
      doc.addBond(fe, c.id); doc.addBond(c.id, n.id, 3);
      if (x.z) doc.addBond(n.id, doc.addAtom(42, 0, x.z, x.end ? { label: x.end } : {}).id, 1, x.display);
    });
    if (reopen) { doc = readCdxml(writeCdxml(doc)).doc; fe = [...doc.atoms.values()].find((a) => a.z === 26)!.id; }
    const r = countElectrons(doc, fe)[0];
    return [r.l, r.x];
  };
  it('takes a typed NMe the same way, and a cyanide, also a bridging one, for X', () => {
    // no source needed: cyanide is an X ligand and an isocyanide an L ligand (Crabtree, as above)
    expect(iron({ label: 'NMe' })).toEqual([1, 0]);
    expect(iron({ z: 6 })).toEqual([1, 0]);
    expect(iron({})).toEqual([0, 1]);
    for (const z of [5, 29]) expect(iron({ z }), String(z)).toEqual([0, 1]);
    expect(iron({ z: 8, display: 'hydrogen' })).toEqual([0, 1]);
    expect(iron({ z: 19, display: 'ionic' })).toEqual([0, 1]);
  });
  it('counts them the same after the file is saved and opened again', () => {
    // no source needed: the same drawing, before and after
    for (const reopen of [false, true]) {
      expect(iron({ label: 'NMe' }, reopen), `NMe ${reopen}`).toEqual([1, 0]);
      expect(iron({ z: 6, end: 'R' }, reopen), `R ${reopen}`).toEqual([1, 0]);
      expect(iron({ z: 6, end: 'tBu' }, reopen), `tBu ${reopen}`).toEqual([1, 0]);
      expect(iron({ z: 29, end: 'CuCl' }, reopen), `CuCl ${reopen}`).toEqual([0, 1]);
      for (const end of ['[Cu]', 'M', 'MLn']) expect(iron({ z: 6, end }, reopen), `${end} ${reopen}`).toEqual([0, 1]);
      expect(iron({ z: 5, end: 'BPh3' }, reopen), `BPh3 ${reopen}`).toEqual([0, 1]);
    }
  });
});
