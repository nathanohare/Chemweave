// @vitest-environment jsdom
// A cis-bicyclo[3.2.0]heptane from the templates, whose rings stand only a little off flat, keeps its
// ring-fusion configuration through a Chem4Word drawing (coordinators #2199). A ring turned as a flat
// sheet still shows none by its depths.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { drawnDepthWedges } from '../src/chem/ring-views';
import { toMolfile } from '../src/chem/molfile';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { readCml, writeCml } from '../src/io/cml';

interface Mol { get_smiles(): string; delete(): void }
const loading: Promise<{ get_mol(m: string): Mol | null }> = createRequire(import.meta.url)('@rdkit/rdkit')();
async function engine(doc: Doc): Promise<string> {
  const m = (await loading).get_mol(toMolfile(doc, doc.atoms.keys()).molblock)!;
  const smiles = m.get_smiles();
  m.delete();
  return smiles;
}
const placed = (id: string): Doc => {
  const doc = new Doc();
  doc.bulk(() => { placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, 14.4)); });
  return doc;
};
const throughCml = (doc: Doc): Doc => { const back = new Doc(); back.restoreContents(readCml(writeCml(doc.contents(), 'g'))!); return back; };

describe('bicyclo[3.2.0]heptane in a Chem4Word drawing', () => {
  it('keeps the ring-fusion configuration, its bonds plain', async () => {
    const doc = placed('bicyclo320'), back = throughCml(doc);
    const before = await engine(doc);
    expect(before.match(/@+/g)).toHaveLength(2);
    expect(await engine(back)).toBe(before);
    expect([...back.bonds.values()].every((b) => b.display === 'solid')).toBe(true);
  });

  it('reads no configuration from flat fused rings turned as a sheet, their atoms a little off it', () => {
    const doc = placed('bicyclo320');
    // (laid in one plane tilted from the page, each atom 0.08 of a bond in front of or behind it)
    doc.bulk(() => { let k = 0; for (const a of doc.atoms.values()) a.depth = 0.6 * (a.x - 200) + (k++ % 2 ? 1 : -1) * 0.08 * doc.style.bondLength; });
    expect(drawnDepthWedges(doc, new Set(doc.atoms.keys())).size).toBe(0);
  });
});
