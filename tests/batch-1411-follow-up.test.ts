import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { Doc } from '../src/model';
import { inPlaceSmiles } from '../src/chem/expand';
import { kekulize, parseSmiles } from '../src/chem/labels';
import { complexForDrawing } from '../src/chem/species';
import { getTextChecked, memoryStore, putText, type KeepStore } from '../src/keep/store';
import type { LibraryRefsHost } from '../src/ui/library-refs';

it('expands a metal label at its ordinary valence with a THF donor', () => {
  // Chemistry of the Elements, 2nd ed., chs. 7 and 10, Al(III) and Sn(IV).
  // THF (PubChem CID 8028) gives an oxygen lone pair, Inorganic Chemistry, 5th ed., ch. 9.
  for (const label of ['SnCl2(THF)', 'AlCl(THF)']) {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6, { label });
      doc.addBond(a.id, doc.addAtom(-20, 0).id);
      doc.addBond(a.id, doc.addAtom(20, 0).id);
      expect(inPlaceSmiles(doc, a), label).toContain('<-');
      doc.addBond(a.id, doc.addAtom(0, 20).id);
      expect(inPlaceSmiles(doc, a), label).toBeNull();
    });
  }
});

it('assigns alternating bonds to coordinated aromatic pyridine without moving the donor bond', () => {
  // Pyridine, PubChem CID 1049. Use its aromatic spelling in a stated-H tin label.
  // BIOVIA CTfile Formats (2020), V3000 bond type 9, donor first.
  const raw = parseSmiles('[SnH](Cl)(Cl)n1ccccc1');
  const g = complexForDrawing(raw, 'SnHCl2(py)', 1);
  const bonds = kekulize(g);
  expect(bonds[2]).toMatchObject({ a: 3, b: 0, order: 9 });
  for (let i = 3; i < g.atoms.length; i++) {
    const orders = bonds.filter((b) => b.order !== 9 && (b.a === i || b.b === i)).map((b) => b.order);
    expect(orders.sort()).toEqual([1, 2]);
  }
});

// Run the References window's actual storage hooks without starting the rest of main.ts.
function zoteroHost(store: KeepStore): LibraryRefsHost['zotero'] {
  const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
  const start = main.indexOf('  zotero: {', main.indexOf('const libraryRefs = libraryHolder('));
  const end = main.indexOf('  styleChanged:', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const source = `const host = {${main.slice(start, end)}};`;
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const make = new Function('keepStore', 'getTextChecked', 'putText', 'ZOTERO_KEY', `${js}\nreturn host.zotero;`);
  return make(() => store, getTextChecked, putText, 'library/zotero.json');
}

it('allows a damaged Zotero connection to be replaced and disconnected', async () => {
  const store = memoryStore();
  const zotero = zoteroHost(store);
  await expect(zotero.read()).resolves.toBeNull();
  for (const text of ['{"library":', '{"library":42}', '']) {
    await putText(store, 'library/zotero.json', text);
    await expect(zotero.read()).resolves.toBeNull();
  }
  const link = { library: 'users/12345', key: 'example', version: 7 };
  await zotero.write(link);
  await expect(zotero.read()).resolves.toEqual(link);
  await zotero.write(null);
  await expect(zotero.read()).resolves.toBeNull();
});

it('propagates a Zotero storage failure even when it is a SyntaxError', async () => {
  const failure = new SyntaxError('Storage unavailable');
  const store = { ...memoryStore(), async getChecked() { throw failure; } };
  await expect(zoteroHost(store).read()).rejects.toBe(failure);
});
