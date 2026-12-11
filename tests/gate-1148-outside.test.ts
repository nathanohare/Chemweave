// @vitest-environment jsdom
//
// Fixes for the verified outside-review findings on chair stereo in CDXML and mirrored PowerPoint
// structures (coordinators #321 on #1148, from #388 and #393).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { MORE_TAG } from '../src/io/cdxml-more';
import { possibleStereocentres } from '../src/chem/stereo';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const canonical = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };

// (3aS,7aS)-octahydro-1H-indene (trans-hydrindane), PubChem CID 643588: the template draws this one of the pair
const TRANS_HYDRINDANE = 'C1CC[C@H]2CCC[C@@H]2C1';
// β-D-glucopyranose, PubChem CID 64689
const BETA_GLUCOSE = 'C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O';

function template(id: string): Doc {
  const doc = new Doc();
  doc.bulk(() => placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
  return doc;
}
const noDepths = (doc: Doc) => { doc.bulk(() => { for (const a of doc.atoms.values()) doc.updateAtom(a.id, { depth: undefined, xyz: undefined }); }); return doc; };

/** The structure as another program reads the file: places, elements, bonds and their wedge words only. */
function otherProgram(xml: string): string {
  const d = new DOMParser().parseFromString(xml, 'text/xml');
  const nodes = [...d.querySelectorAll('page > fragment > n')];
  const index = new Map(nodes.map((n, i) => [n.getAttribute('id')!, i + 1]));
  const bonds = [...d.querySelectorAll('page > fragment > b')].filter((b) => index.has(b.getAttribute('B')!) && index.has(b.getAttribute('E')!));
  const f = (v: number, w: number) => v.toFixed(4).padStart(w);
  const SYM: Record<number, string> = { 6: 'C', 7: 'N', 8: 'O' };
  const lines = ['', '  test', '', `${String(nodes.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`];
  for (const n of nodes) {
    const [x, y] = n.getAttribute('p')!.split(' ').map(Number);
    lines.push(`${f(x / 14.4, 10)}${f(-y / 14.4, 10)}${f(0, 10)} ${(SYM[Number(n.getAttribute('Element') ?? 6)] ?? 'C').padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`);
  }
  for (const b of bonds) {
    const disp = b.getAttribute('Display') ?? '';
    let [p, q] = [index.get(b.getAttribute('B')!)!, index.get(b.getAttribute('E')!)!];
    if (disp.endsWith('End')) [p, q] = [q, p];
    const st = disp.startsWith('WedgedHash') ? 6 : disp.startsWith('Wedge') ? 1 : 0;
    lines.push(`${String(p).padStart(3)}${String(q).padStart(3)}${String(Number(b.getAttribute('Order') ?? 1)).padStart(3)}${String(st).padStart(3)}`);
  }
  lines.push('M  END');
  const m = RDKit.get_mol(lines.join('\n'));
  try { return m.get_smiles(); } finally { m.delete(); }
}

describe('chair stereo in CDXML (#321 on #1148)', () => {
  it('gives wedges for a chair drawn with no depths (its shape alone shows its configuration)', () => {
    const doc = noDepths(template('b-glc-chair'));
    // (Chemweave reads it from the shape: the file says the same to another program)
    expect(smilesOf(doc)).toBe(canonical(BETA_GLUCOSE));
    const xml = writeCdxml(doc);
    expect(otherProgram(xml)).toBe(canonical(BETA_GLUCOSE));
    const back = readCdxml(xml).doc;
    expect([...back.bonds.values()].every((b) => b.display === 'solid')).toBe(true);
    expect(smilesOf(back)).toBe(canonical(BETA_GLUCOSE));
  });

  it('leaves no wedge behind when a bond it wedged was changed and the depths taken off', () => {
    const opened = readCdxml(writeCdxml(template('trans-hydrindane'))).doc;
    opened.bulk(() => {
      for (const b of opened.bonds.values()) opened.updateBond(b.id, { color: '#ff0000' });
      for (const a of opened.atoms.values()) opened.updateAtom(a.id, { depth: undefined, xyz: undefined });
    });
    expect(writeCdxml(opened)).not.toMatch(/Display="(Wedge|WedgedHash)/);
  });

  it('keeps the file\'s wedges where the drawing read no longer shows the configuration (its depths dropped elsewhere)', () => {
    const xml = writeCdxml(template('trans-hydrindane'));
    // (each of our settings tags on a structure taken out, as a program that drops what it doesn't know would)
    const dropped = xml.split('<objecttag').map((part, i) => (i && part.includes(`Name="${MORE_TAG}"`) ? part.slice(part.indexOf('/>') + 2) : (i ? '<objecttag' : '') + part)).join('');
    expect(dropped).not.toBe(xml);
    const back = readCdxml(dropped).doc;
    expect([...back.bonds.values()].some((b) => b.display === 'wedge' || b.display === 'hashWedge')).toBe(true);
    expect(smilesOf(back)).toBe(canonical(TRANS_HYDRINDANE));
  });

  it('finds the centres of an atom with a fractional charge from a damaged file without failing', () => {
    const doc = template('b-glc-chair');
    const c = [...doc.atoms.values()].find((a) => a.z === 6)!;
    doc.bulk(() => doc.updateAtom(c.id, { charge: 0.5 }));
    expect(() => possibleStereocentres(doc, new Set(doc.atoms.keys()))).not.toThrow();
    expect(() => writeCdxml(doc)).not.toThrow();
  });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const opts: PptxOptions = {
  async picture(doc) {
    const pts = [...doc.atoms.values()];
    if (!pts.length) return null;
    const xs = pts.map((a) => a.x), ys = pts.map((a) => a.y);
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', png: PNG, box: { x1: Math.min(...xs) - 5, y1: Math.min(...ys) - 5, x2: Math.max(...xs) + 5, y2: Math.max(...ys) + 5 } };
  },
  async svgToPng() { return PNG; },
};
/** A slide holding `doc`'s structure (as a picture, or a ChemDraw object), in a group flipped left to right; the warnings on opening it. */
async function flipped(make: (doc: Doc) => void, objects: boolean): Promise<string[]> {
  const d = Deck.blank(new Doc());
  d.attach();
  const doc = d.docOf(0);
  doc.edit('Draw', () => make(doc));
  const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, { ...opts, chemdrawObjects: objects });
  const files = unzipSync(bytes);
  let xml = strFromU8(files['ppt/slides/slide1.xml']);
  const was = xml.match(objects ? /<p:graphicFrame>[^]*?<\/p:graphicFrame>/ : /<p:pic>[^]*?<\/p:pic>/)![0];
  const [, x, y] = was.match(/<a:off x="(\d+)" y="(\d+)"\/>/)!;
  const [, cx, cy] = was.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/)!;
  const box = `<a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/>`;
  xml = xml.replace(was, `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="Group 1"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm flipH="1">${box}<a:chOff x="${x}" y="${y}"/><a:chExt cx="${cx}" cy="${cy}"/></a:xfrm></p:grpSpPr>${was}</p:grpSp>`);
  files['ppt/slides/slide1.xml'] = strToU8(xml);
  return readPptx(zipSync(files)).warnings;
}
const said = (w: string[]) => w.some((x) => /other enantiomer/.test(x));
/** Butan-2-ol's skeleton with C2's OH wedged. */
const wedged = (doc: Doc) => {
  const L = doc.style.bondLength;
  const c = [0, 1, 2, 3].map((k) => doc.addAtom(200 + k * L * 0.87, 200 + (k % 2) * L * 0.5, 6).id);
  for (let k = 0; k < 3; k++) doc.addBond(c[k], c[k + 1], 1);
  const o = doc.addAtom(200 + L * 0.87, 200 + L * 1.5, 8, { label: 'OH' }).id;
  doc.addBond(c[1], o, 1, 'wedge');
};

describe('a mirrored structure in a flipped PowerPoint group is noted (#321 on #1148)', () => {
  it('when it is a ChemDraw object', async () => {
    expect(said(await flipped(wedged, true))).toBe(true);
  });
  it('when its configuration is shown by a chair with plain bonds', async () => {
    expect(said(await flipped((doc) => placeTemplate(doc, templateById('b-glc-chair')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)), false))).toBe(true);
  });
});
