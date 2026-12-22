// @vitest-environment jsdom
//
// Fixes for the verified outside-review findings on chair stereo in CDXML and mirrored PowerPoint
// structures (coordinators #321 on #1148, from #388 and #393). The app no longer gives a chair
// wedges in a file (coordinators #1629): the files read here are made as earlier versions saved them.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml, CHAIR_WEDGE_NOTE } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { wedgedChairCdxml } from './chair-wedge-files';
import { MORE_TAG } from '../src/io/cdxml-more';
import { possibleStereocentres } from '../src/chem/stereo';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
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
  it('reads a chair drawn with no depths by its shape, from a file with wedges and from one saved now', () => {
    const doc = noDepths(template('b-glc-chair'));
    expect(smilesOf(doc)).toBe(canonical(BETA_GLUCOSE));
    const old = wedgedChairCdxml(doc);
    expect(otherProgram(old)).toBe(canonical(BETA_GLUCOSE));
    for (const xml of [old, writeCdxml(doc)]) {
      const back = readCdxml(xml).doc;
      expect([...back.bonds.values()].every((b) => b.display === 'solid')).toBe(true);
      expect(smilesOf(back)).toBe(canonical(BETA_GLUCOSE));
    }
  });

  it('leaves no wedge behind when a bond it wedged was changed and the depths taken off', () => {
    const opened = readCdxml(wedgedChairCdxml(template('trans-hydrindane'))).doc;
    opened.bulk(() => {
      for (const b of opened.bonds.values()) opened.updateBond(b.id, { color: '#ff0000' });
      for (const a of opened.atoms.values()) opened.updateAtom(a.id, { depth: undefined, xyz: undefined });
    });
    expect(writeCdxml(opened)).not.toMatch(/Display="(Wedge|WedgedHash)/);
  });

  it('keeps the file\'s wedges where the drawing read no longer shows the configuration (its depths dropped elsewhere)', () => {
    const xml = wedgedChairCdxml(template('trans-hydrindane'));
    // (each of our settings tags on a structure taken out, as a program that drops what it doesn't know would)
    const dropped = xml.split('<objecttag').map((part, i) => (i && part.includes(`Name="${MORE_TAG}"`) ? part.slice(part.indexOf('/>') + 2) : (i ? '<objecttag' : '') + part)).join('');
    expect(dropped).not.toBe(xml);
    const back = readCdxml(dropped).doc;
    expect([...back.bonds.values()].some((b) => b.display === 'wedge' || b.display === 'hashWedge')).toBe(true);
    expect(smilesOf(back)).toBe(canonical(TRANS_HYDRINDANE));
  });

  it('reads a chair turned half round with its depths dropped as its wedges show it and not as its mirror image', () => {
    for (const turn of [1.6, 2.6, 3.4]) {
      const doc = template('b-glc-chair');
      const ids = [...doc.atoms.keys()];
      const cx = ids.reduce((t, id) => t + doc.atoms.get(id)!.x, 0) / ids.length, cy = ids.reduce((t, id) => t + doc.atoms.get(id)!.y, 0) / ids.length;
      const c = Math.cos(turn), s = Math.sin(turn);
      doc.bulk(() => { for (const id of ids) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: cx + (a.x - cx) * c - (a.y - cy) * s, y: cy + (a.x - cx) * s + (a.y - cy) * c }); } });
      expect(smilesOf(doc)).toBe(canonical(BETA_GLUCOSE));
      const xml = wedgedChairCdxml(doc);
      expect(otherProgram(xml)).toBe(canonical(BETA_GLUCOSE));
      const dropped = xml.split('<objecttag').map((part, i) => (i && part.includes(`Name="${MORE_TAG}"`) ? part.slice(part.indexOf('/>') + 2) : (i ? '<objecttag' : '') + part)).join('');
      const back = readCdxml(dropped).doc;
      expect(smilesOf(back)).toBe(canonical(BETA_GLUCOSE));
      expect(otherProgram(wedgedChairCdxml(back))).toBe(canonical(BETA_GLUCOSE));
      // (saved again with nothing changed: its wedges come off, so its depths are written)
      const again = writeCdxml(back);
      expect(again).not.toMatch(/Display="(Wedge|WedgedHash)/);
      expect(smilesOf(readCdxml(again).doc)).toBe(canonical(BETA_GLUCOSE));
      expect(smilesOf(readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(readCdxml(cdxToCdxml(cdxmlToCdx(dropped))).doc)))).doc)).toBe(canonical(BETA_GLUCOSE));
    }
  });

  it('adds no second wedge to a centre of a chair whose bond the user wedged or hashed', () => {
    for (const display of ['wedge', 'hashWedge'] as const) {
      for (const k of [0, 1, 2, 3]) {
        const doc = noDepths(template('b-glc-chair'));
        const ring = [...possibleStereocentres(doc, new Set(doc.atoms.keys()))].sort((x, y) => x - y);
        const c = ring[k];
        const sub = (doc.adj.get(c) ?? []).map((b) => doc.bonds.get(b)!).find((b) => { const o = b.a1 === c ? b.a2 : b.a1; return doc.atoms.get(o)!.z === 8 && doc.degree(o) === 1; });
        if (!sub) continue;
        doc.bulk(() => doc.updateBond(sub.id, { display, ...(sub.a1 === c ? {} : { a1: sub.a2, a2: sub.a1 }) }));
        const d = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml');
        const ends = new Map<string, number>();
        for (const b of d.querySelectorAll('b')) {
          const w = b.getAttribute('Display') ?? '';
          if (!/^(Wedge|WedgedHash)(Begin|End)$/.test(w)) continue;
          const narrow = w.endsWith('Begin') ? b.getAttribute('B')! : b.getAttribute('E')!;
          ends.set(narrow, (ends.get(narrow) ?? 0) + 1);
        }
        expect(Math.max(0, ...ends.values())).toBe(1);
      }
    }
  });

  it('saves a structure with a huge charge from a damaged file without failing', () => {
    // (a nitrogen with three single bonds, as trimethylamine's)
    const doc = new Doc();
    let n = 0;
    doc.bulk(() => {
      n = doc.addAtom(200, 200, 7).id;
      for (const [dx, dy] of [[20, 0], [-10, 17], [-10, -17]]) doc.addBond(n, doc.addAtom(200 + dx, 200 + dy, 6).id, 1);
    });
    for (const charge of [1e10, -5e9, Infinity]) {
      doc.bulk(() => doc.updateAtom(n, { charge }));
      expect(() => possibleStereocentres(doc, new Set(doc.atoms.keys()))).not.toThrow();
      expect(() => writeCdxml(doc)).not.toThrow();
    }
  });

  it('wedges no side-chain centre whose configuration the drawing does not give (sec-butyl on a chair)', () => {
    // trans-1-methyl-4-sec-butylcyclohexane drawn flat, its methyl wedged, then drawn as a chair;
    // the sec-butyl CH has no configuration given
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    let ch = 0;
    doc.bulk(() => {
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + L * Math.cos(i * Math.PI / 3 + Math.PI / 6), 200 + L * Math.sin(i * Math.PI / 3 + Math.PI / 6)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1);
      const out = (i: number, k: number) => { const a = doc.atoms.get(ring[i])!; return { x: a.x + (a.x - 200) / L * L * k, y: a.y + (a.y - 200) / L * L * k }; };
      const me = out(0, 1);
      doc.addBond(ring[0], doc.addAtom(me.x, me.y).id, 1, 'wedge');
      const p = out(3, 1);
      ch = doc.addAtom(p.x, p.y).id;
      doc.addBond(ring[3], ch, 1);
      const m = doc.addAtom(p.x - 0.5 * L, p.y + 0.87 * L).id, e1 = doc.addAtom(p.x - L, p.y).id, e2 = doc.addAtom(p.x - 1.5 * L, p.y + 0.87 * L).id;
      doc.addBond(ch, m, 1); doc.addBond(ch, e1, 1); doc.addBond(e1, e2, 1);
    });
    const got = viewRingOf(doc, ring);
    if (!('ring' in got)) throw new Error(got.why);
    doc.edit('view', () => stepRing(doc, got.ring, 'chair'));
    expect(possibleStereocentres(doc, new Set(doc.atoms.keys())).has(ch)).toBe(true);
    const d = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml');
    const fileId = [...d.querySelectorAll('n')].find((n) => { const [x, y] = n.getAttribute('p')!.split(' ').map(Number); const a = doc.atoms.get(ch)!; return Math.hypot(x - a.x, y - a.y) < 0.5; })?.getAttribute('id');
    expect(fileId).toBeTruthy();
    const narrowAtCh = [...d.querySelectorAll('b')].filter((b) => { const w = b.getAttribute('Display') ?? ''; return /^(Wedge|WedgedHash)(Begin|End)$/.test(w) && (w.endsWith('Begin') ? b.getAttribute('B') : b.getAttribute('E')) === fileId; });
    expect(narrowAtCh).toHaveLength(0);
  });

  it('reads a turned chair from a file with none of our tags as its wedges show it', () => {
    for (const turn of [1.6, 2.6, 3.4]) {
      const doc = template('b-glc-chair');
      const ids = [...doc.atoms.keys()];
      const cx = ids.reduce((t, id) => t + doc.atoms.get(id)!.x, 0) / ids.length, cy = ids.reduce((t, id) => t + doc.atoms.get(id)!.y, 0) / ids.length;
      const c = Math.cos(turn), s = Math.sin(turn);
      doc.bulk(() => { for (const id of ids) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: cx + (a.x - cx) * c - (a.y - cy) * s, y: cy + (a.x - cx) * s + (a.y - cy) * c }); } });
      // (every objecttag taken out, as a program that keeps none would save it)
      const bare = wedgedChairCdxml(doc, false).split('<objecttag').map((part, i) => (i ? part.slice(part.indexOf('/>') + 2) : part)).join('');
      expect(bare).not.toContain('objecttag');
      expect(otherProgram(bare)).toBe(canonical(BETA_GLUCOSE));
      const back = readCdxml(bare).doc;
      expect(smilesOf(back)).toBe(canonical(BETA_GLUCOSE));
    }
  });

  it('finds the configuration of the ring fusion of puckered rings with no six-membered ring', () => {
    // cis ring fusions as the templates are named: cis-bicyclo[3.3.0]octane and
    // cis-perhydroazulene, written on the pattern of cis-hydrindane, PubChem CID 643587 (both
    // fusion atoms with the same mark)
    for (const [id, smi] of [['bicyclo330', 'C1C[C@H]2CCC[C@H]2C1'], ['perhydroazulene', 'C1CC[C@H]2CCC[C@H]2CC1']]) {
      const doc = template(id);
      expect(smilesOf(doc)).toBe(canonical(smi));
      expect(otherProgram(wedgedChairCdxml(doc))).toBe(canonical(smi));
      // (saved as drawn, and read again with the same configuration)
      expect(writeCdxml(doc)).not.toMatch(/Display="(Wedge|WedgedHash)/);
      expect(smilesOf(readCdxml(writeCdxml(doc)).doc)).toBe(canonical(smi));
    }
  });

  it('draws plain and notes a chair wedge changed in another program that disagrees with the chair kept with its depths', () => {
    const xml = wedgedChairCdxml(template('b-glc-chair'));
    // (one wedge word turned to its hash, as another program would save a changed wedge; its tag kept)
    const k = xml.search(/Display="Wedge(Begin|End)"/);
    expect(k).toBeGreaterThan(-1);
    const changed = xml.slice(0, k) + xml.slice(k).replace(/Display="Wedge(Begin|End)"/, 'Display="WedgedHash$1"');
    const back = readCdxml(changed);
    expect(back.stats.notes ?? []).toContain(CHAIR_WEDGE_NOTE);
    expect(readCdxml(xml).stats.notes ?? []).not.toContain(CHAIR_WEDGE_NOTE);
    // (the conflicting wedge drawn plain: the drawing, the file saved again and the engine agree)
    expect([...back.doc.bonds.values()].every((b) => b.display === 'solid')).toBe(true);
    expect(smilesOf(back.doc)).toBe(canonical(BETA_GLUCOSE));
    const again = writeCdxml(back.doc);
    expect(smilesOf(readCdxml(again).doc)).toBe(canonical(BETA_GLUCOSE));
    // (saved as drawn, so it opens with nothing to say)
    expect(again).not.toContain('Display=');
    expect(readCdxml(again).stats.notes ?? []).not.toContain(CHAIR_WEDGE_NOTE);
  });

  it('reads a turned chair marked with hollow wedges and none of our tags as its wedges show it', () => {
    const doc = template('b-glc-chair');
    const ids = [...doc.atoms.keys()];
    const cx = ids.reduce((t, id) => t + doc.atoms.get(id)!.x, 0) / ids.length, cy = ids.reduce((t, id) => t + doc.atoms.get(id)!.y, 0) / ids.length;
    const c = Math.cos(2.6), sn = Math.sin(2.6);
    doc.bulk(() => { for (const id of ids) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: cx + (a.x - cx) * c - (a.y - cy) * sn, y: cy + (a.x - cx) * sn + (a.y - cy) * c }); } });
    const bare = wedgedChairCdxml(doc, false).split('<objecttag').map((part, i) => (i ? part.slice(part.indexOf('/>') + 2) : part)).join('').replace(/Display="Wedge(Begin|End)"/g, 'Display="HollowWedge$1"');
    expect(bare).toContain('HollowWedge');
    expect(smilesOf(readCdxml(bare).doc)).toBe(canonical(BETA_GLUCOSE));
  });

  it('finds the configuration of a chair structure scaled very small', () => {
    const doc = template('trans-hydrindane');
    const k = 0.1;
    doc.bulk(() => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { x: 200 + (a.x - 200) * k, y: 200 + (a.y - 200) * k, ...(a.depth !== undefined ? { depth: a.depth * k } : {}), s: (a.s ?? 1) * k }); });
    expect(smilesOf(doc)).toBe(canonical(TRANS_HYDRINDANE));
    expect(otherProgram(wedgedChairCdxml(doc))).toBe(canonical(TRANS_HYDRINDANE));
    expect(smilesOf(readCdxml(writeCdxml(doc)).doc)).toBe(canonical(TRANS_HYDRINDANE));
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
  it('when its configuration is shown by a Haworth ring\'s plain bold edge', async () => {
    for (const id of ['b-glc', 'b-rib']) expect(said(await flipped((doc) => placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)), false))).toBe(true);
  });
  it('but not for a ChemDraw object whose own frame is flipped (the flip is not applied to its drawing)', async () => {
    const d = Deck.blank(new Doc());
    d.attach();
    const doc = d.docOf(0);
    doc.edit('Draw', () => wedged(doc));
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((sl, i) => ({ layout: sl.layout, doc: d.docOf(i), notes: sl.notes })) }, { ...opts, chemdrawObjects: true });
    const files = unzipSync(bytes);
    const xml = strFromU8(files['ppt/slides/slide1.xml']);
    const flippedXml = xml.replace(/<p:graphicFrame>([^]*?)<p:xfrm>/, '<p:graphicFrame>$1<p:xfrm flipH="1">');
    expect(flippedXml).not.toBe(xml);
    files['ppt/slides/slide1.xml'] = strToU8(flippedXml);
    expect(said(readPptx(zipSync(files)).warnings)).toBe(false);
  });
  it('but not for a bold bond that is only a line weight', async () => {
    expect(said(await flipped((doc) => {
      const L = doc.style.bondLength;
      const c = [0, 1, 2].map((k) => doc.addAtom(200 + k * L * 0.87, 200 + (k % 2) * L * 0.5, 6).id);
      doc.addBond(c[0], c[1], 1, 'bold');
      doc.addBond(c[1], c[2], 1);
    }, false))).toBe(false);
  });
  it('when its configuration is shown by a chair with plain bonds', async () => {
    expect(said(await flipped((doc) => placeTemplate(doc, templateById('b-glc-chair')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)), false))).toBe(true);
  });
});
