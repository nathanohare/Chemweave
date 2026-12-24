// @vitest-environment jsdom

// A figure flipped in a document as Find Structure in Files reads it, a charge typed in a label in a CDXML file, pale text of
// a dark table pasted with other text, and rings of bridged aluminums as a label (coordinators #1987).

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { docMode } from './doc-mode-harness';
import { Doc, type Contents } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { objectRun, type DocObject, type DocText } from '../src/document/document';
import { foundInDocument } from '../src/library/structures';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { htmlToRich } from '../src/text/html';
import { selectedGroup } from '../src/chem/group-smiles';
import { ACS_1996 } from '../src/style';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const smilesOf = (molblock: string): string => {
  const m = RDKit.get_mol(molblock);
  try { return m.get_smiles(); } finally { m?.delete(); }
};

describe('a figure flipped in a document, in Find Structure in Files', () => {
  /** Butan-2-ol with its OH on a wedge, and the number 7 under it, in a document's figure. */
  const butanol = (): Contents => {
    const d = new Doc();
    d.edit('p', () => {
      const [c1, c2, c3, c4] = [[0, 0], [12.5, -7.2], [25, 0], [37.4, -7.2]].map(([x, y]) => d.addAtom(x, y, 6).id);
      const o = d.addAtom(12.5, -21.6, 8).id;
      d.addBond(c1, c2, 1); d.addBond(c2, c3, 1); d.addBond(c3, c4, 1); d.addBond(c2, o, 1, 'wedge');
      d.addCaption({ x: 17, y: 22, runs: [{ text: '7' }] });
    });
    return d.contents();
  };
  const found = (flip: { flipH?: boolean; flipV?: boolean; rot?: number }) => {
    const fig: DocObject = { kind: 'drawing', contents: butanol(), ...flip };
    const t = { runs: [{ text: '\ufffc', obj: 1 }], paras: [{}], objects: { 1: fig }, drawingStyle: ACS_1996 } as unknown as DocText;
    const got = foundInDocument(t);
    expect(got.length).toBe(1);
    return { smiles: smilesOf(got[0].molblock), label: got[0].label, atoms: [...got[0].atoms].sort((a, b) => a - b) };
  };
  it('flipped one way it is the mirror image, with its number; flipped both ways or turned it is the same molecule', () => {
    const plain = found({});
    // (no source needed: the two enantiomers' SMILES differ in @ and @@ alone, OpenSMILES section 3.8)
    expect(plain.smiles).toMatch(/@/);
    const mirror = plain.smiles.includes('@@') ? plain.smiles.replace('@@', '@') : plain.smiles.replace('@', '@@');
    for (const flip of [{ flipH: true }, { flipV: true }, { flipV: true, rot: 90 }]) expect(found(flip), JSON.stringify(flip)).toEqual({ ...plain, smiles: mirror });
    for (const flip of [{ flipH: true, flipV: true }, { rot: 90 }]) expect(found(flip), JSON.stringify(flip)).toEqual(plain);
  });
  it('is copied to other programs as it is shown', async () => {
    const smiles: string[] = [];
    for (const flip of [{}, { flipH: true }, { flipH: true, flipV: true }]) {
      const copyDrawingTold = vi.fn(async (_c: Contents) => ({ message: 'Copied the structure.', onClipboard: true }));
      const { f, ta } = await docMode({ runs: [objectRun(5, {}), { text: ' here.' }], paras: [{}], objects: { 5: { kind: 'drawing', contents: butanol(), ...flip } } as never }, { copyDrawingTold, copyDrawing: copyDrawingTold, lastCopyStamp: () => 7, flash: vi.fn() });
      f.ed.select(0, 1);
      const e = new Event('copy', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { setData: vi.fn() } });
      ta.dispatchEvent(e);
      const d = new Doc();
      d.restoreContents(copyDrawingTold.mock.calls[0][0]);
      smiles.push(smilesOf(toMolfile(d, d.atoms.keys(), '').molblock));
    }
    expect(smiles).toEqual([found({}).smiles, found({ flipH: true }).smiles, found({}).smiles]);
  }, 60000);
});

/** A label on its own, or on a carbon. */
const labeled = (label: string, bonded = false): Doc => {
  const d = new Doc();
  d.edit('p', () => { const a = d.addAtom(50, 50, 6, { label }); if (bonded) d.addBond(d.addAtom(64.4, 50, 6).id, a.id, 1); });
  return d;
};

describe('a charge typed in a one-atom label, in a CDXML file', () => {
  // (no source needed: each charge is the one typed)
  it.each([['Cl−', 17, -1], ['Cl-', 17, -1], ['Na+', 11, 1], ['OH−', 8, -1], ['NH4+', 7, 1], ['Mg2+', 12, 2], ['Ca++', 20, 2], ['H+', 1, 1]] as const)('%s has the charge on its node', (label, z, charge) => {
    const xml = writeCdxml(labeled(label));
    expect(xml.match(/<n [^>]*>/g)!.map((n) => [/ Element="(\d+)"/.exec(n)?.[1], / Charge="(-?\d+)"/.exec(n)?.[1]])).toEqual([[String(z), String(charge)]]);
    const back = readCdxml(xml).doc;
    expect([...back.atoms.values()].map((a) => [a.z, a.charge, !!a.hideCharge])).toEqual([[z, charge, false]]);
    // (and shows the same text, once)
    const text = (x: string) => [...x.matchAll(/<s [^>]*>([^<]*)</g)].map((m) => m[1]).join('');
    expect(text(writeCdxml(back))).toBe(text(xml));
  });
  it('H+ has no hydrogen on it, and a label with none typed no charge', () => {
    expect(writeCdxml(labeled('H+'))).toContain('NumHydrogens="0"');
    expect(writeCdxml(labeled('OH', true))).not.toContain('Charge=');
    expect(writeCdxml(labeled('O−', true))).toContain('Charge="-1"');
    for (const label of ['D', 'T', 'D+']) expect(writeCdxml(labeled(label)), label).toContain('Element="1" NumHydrogens="0"');
  });
  it('an ion typed with no hydrogens has none when the file is opened again', () => {
    // (no source needed: the label says it has none)
    for (const label of ['O−', 'C−', 'N+', 'S2−', 'Cl−', 'OH−', 'NH4+']) {
      const of = (d: Doc) => smilesOf(toMolfile(d, d.atoms.keys(), '').molblock);
      expect(of(readCdxml(writeCdxml(labeled(label))).doc), label).toBe(of(labeled(label)));
    }
  });
});

describe('pale text of a dark table pasted together with other text', () => {
  const colors = (html: string) => htmlToRich(html)!.runs.flatMap((r) => r.text.split('\n').filter((t) => t.trim()).map((t) => [t.trim(), r.color ?? null]));
  const text = '<p>Before</p>';
  it('takes the usual color where the fill behind it is dark', () => {
    const td = '<span style="color:#ffffff">Yield</span>';
    for (const table of [
      `<table><tr><td style="background:#1f3864">${td}</td></tr></table>`,
      `<table><tr bgcolor="1F3864"><td>${td}</td></tr></table>`,
      `<table style="background-color:navy"><tr><td>${td}</td></tr></table>`,
      `<table><colgroup><col style="background:black"></colgroup><tr><td>${td}</td></tr></table>`,
      `<table style="background:#fff"><colgroup><col style="background:black"></colgroup><tr><td>${td}</td></tr></table>`,
      `<div style="background:#000"><table><tr><td>${td}</td></tr></table></div>`,
      `<table><tr><td style="background:#1f3864;color:white">Yield</td></tr></table>`,
    ]) expect(colors(text + table), table).toEqual([['Before', null], ['Yield', null]]);
    expect(colors(`<body style="background:#111"><p style="color:#eee">Yield</p></body>`)).toEqual([['Yield', null]]);
  });
  it('keeps any other color, and pale text on no fill, a pale one or a nearly see-through one', () => {
    expect(colors(`${text}<table><tr><td style="background:#1f3864"><span style="color:#c00000">Yield</span></td></tr></table>`)).toEqual([['Before', null], ['Yield', '#c00000']]);
    expect(colors('<p><span style="color:#ffff99">a</span></p>')).toEqual([['a', '#ffff99']]);
    expect(colors('<p style="background:transparent"><span style="color:#ffff99">a</span></p>')).toEqual([['a', '#ffff99']]);
    expect(colors('<p style="background:rgba(0,0,0,0.05)"><span style="color:#ffff99">a</span></p>')).toEqual([['a', '#ffff99']]);
    expect(colors('<div style="background:#000"><p style="background:#fff"><span style="color:#ffff99">a</span></p></div>')).toEqual([['a', '#ffff99']]);
  });
});

describe('Contract Label on aluminums bridged by a ligand', () => {
  /** A ring of two metals and two bridges, each a label or an element, with the charges drawn or not. */
  const ring = (metal: string, x: [number, string?], charged = false): Doc => {
    const d = new Doc();
    d.edit('p', () => {
      const at = [[0, 0], [14, 10], [28, 0], [14, -10]];
      const ids = at.map(([px, py], i) => (i % 2 ? d.addAtom(px, py, x[0], { ...(x[1] ? { label: x[1] } : {}), charge: charged ? 1 : 0 }) : d.addAtom(px, py, 6, { label: metal, charge: charged ? -1 : 0 })).id);
      ids.forEach((a, i) => d.addBond(a, ids[(i + 1) % 4], 1));
    });
    return d;
  };
  const said = (d: Doc) => selectedGroup(d, d.atoms.keys());
  it('is refused where a bridge gives an aluminum or boron its lone pair', () => {
    for (const x of [[17], [17, 'Cl'], [8, 'OMe']] as [number, string?][]) for (const metal of ['AlMe2', 'BMe2']) expect(said(ring(metal, x)), `${metal} ${x}`).toEqual({ error: 'A ligand in the group gives a metal its lone pair, which a label can\'t keep. Leave the group drawn out.' });
  });
  it('is made of a Lewis acid on a donor left outside the group, but not of an aluminate', () => {
    // no source needed: which bond gives a pair, drawn or typed (OEt2, NMe3), and none does in AlCl3 on a carbon
    const on = (rest: [number, string?], more: number) => {
      const d = new Doc(), ids: number[] = [];
      d.edit('p', () => {
        const o = d.addAtom(0, 0, rest[0], rest[1] ? { label: rest[1] } : {}).id, al = d.addAtom(14, 0, 13).id;
        d.addBond(o, al, 1); ids.push(al);
        for (const [x, y] of [[28, 0], [14, 14], [14, -14]]) { const cl = d.addAtom(x, y, 17).id; d.addBond(al, cl, 1); ids.push(cl); }
        for (let k = 0; k < more; k++) d.addBond(o, d.addAtom(-14, 20 * k - 10, 6).id, 1);
      });
      return 'error' in selectedGroup(d, ids);
    };
    expect([on([8], 2), on([7], 3), on([8, 'OEt2'], 0), on([7, 'NMe3'], 0)]).toEqual([false, false, false, false]);
    expect([on([6], 3), on([6, 'Me'], 0), on([8], 1)]).toEqual([true, true, true]);
  });
  it('is made where the charges are drawn, and for a metal with room, by a SMILES the engine reads', () => {
    for (const d of [ring('AlMe2', [17], true), ring('ZnMe', [17]), labeled('AlMe2', true)]) {
      const g = said(d);
      expect(g).not.toHaveProperty('error');
      const m = RDKit.get_mol((g as { smiles: string }).smiles);
      expect(m?.is_valid(), (g as { smiles: string }).smiles).toBe(true);
      m?.delete();
    }
  });
});
