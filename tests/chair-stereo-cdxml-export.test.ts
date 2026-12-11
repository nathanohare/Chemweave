// @vitest-environment jsdom
//
// A ring drawn in perspective (a chair, or fused chairs) shows its configuration by its shape,
// which other programs can't read: CDXML and CDX give them wedges for it, while Chemweave reads
// the bonds back plain (coordinators #388, the maintainer's choice).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml, CHAIR_WEDGE_NOTE } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';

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

/**
 * The structure as another program reads the file: only its atoms' places, elements and bonds,
 * wedges and hashes from their Display words (nothing of Chemweave's own: no depths, no tags,
 * no chair read from its shape), as a molfile for RDKit.
 */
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

describe('a structure drawn as chairs, saved as CDXML (#388)', () => {
  for (const [id, smi] of [['trans-hydrindane', TRANS_HYDRINDANE], ['b-glc-chair', BETA_GLUCOSE]] as const) {
    it(`gives another program wedges with the configuration its shape shows (${id})`, () => {
      expect(otherProgram(writeCdxml(template(id)))).toBe(canonical(smi));
    });
    it(`opens again in Chemweave as drawn, with plain bonds (${id})`, () => {
      const doc = template(id);
      const back = readCdxml(writeCdxml(doc)).doc;
      const looks = (d: Doc) => [...d.bonds.values()].map((b) => `${b.display}`).sort().join();
      expect(looks(back)).toBe(looks(doc));
      expect(smilesOf(back)).toBe(canonical(smi));
    });
  }

  it('gives the wedges to a file saved before, opened and saved again, and changes them with its depths (review)', () => {
    const doc = template('trans-hydrindane');
    // the file as saved before chairs gave wedges: plain bonds, depths in our tag
    const old = writeCdxml(doc).replace(/ Display="(Wedge|WedgedHash)(Begin|End)"/g, '').replace(/<objecttag[^>]*Name="Chem Illustrator bond look"[^>]*\/>/g, '');
    expect(old).not.toMatch(/Display="Wedge/);
    const opened = readCdxml(old).doc;
    expect(otherProgram(writeCdxml(opened))).toBe(canonical(TRANS_HYDRINDANE));
    // depths taken off after opening: no configuration shown, so no wedges left behind
    const again = readCdxml(writeCdxml(opened)).doc;
    again.bulk(() => { for (const a of again.atoms.values()) again.updateAtom(a.id, { depth: undefined }); });
    expect(writeCdxml(again)).not.toMatch(/Display="(Wedge|WedgedHash)/);
  });

  it('draws plain, with a note, a wedge another program changed in the file against the shape its depths keep (review; the maintainer\'s choice, #321 on #1148)', () => {
    const xml = writeCdxml(template('trans-hydrindane'));
    const m = xml.match(/Display="(Wedge|WedgedHash)(Begin|End)"/)!;
    const other = m[1] === 'Wedge' ? 'WedgedHash' : 'Wedge';
    const changed = xml.replace(m[0], `Display="${other}${m[2]}"`);
    const back = readCdxml(changed);
    // (so the drawing, the file saved again and the engine all show the configuration the depths give)
    expect([...back.doc.bonds.values()].some((b) => b.display === (other === 'Wedge' ? 'wedge' : 'hashWedge'))).toBe(false);
    expect(back.stats.notes ?? []).toContain(CHAIR_WEDGE_NOTE);
  });
});
