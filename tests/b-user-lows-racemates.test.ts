// @vitest-environment jsdom
// A racemate said by its label or a Rac flag on PubChem, its name in an SI Project, and what is written of its enantiomer.
import { describe, expect, it } from 'vitest';
import { ask } from '../src/cli/engine';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { addLookups, lookupOf } from '../src/chem/lookup-smiles';
import { toMolfile, drawnOutMolfile } from '../src/chem/molfile';
import { askedAs, type Compound, type Fetch } from '../src/chem/pubchem';
import { Doc } from '../src/model';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import type { CompoundCard } from '../src/sheet/compound';
import { Workbook } from '../src/sheet/workbook';
import * as names from '../src/si/pubchem-name';
import { casRuns } from '../src/ui/cas-panel';
import { SheetCompounds } from '../src/ui/sheet-compound-ui';
import { pubchemRuns } from '../src/ui/pubchem-panel';

const analyze = (mols: { molblock: string; map: number[] }[]) => ask<'analyze'>({ type: 'analyze', mols });
/** Alanine drawn with a wedge, and a label under it. */
function alanine(label?: string, group?: { type: 'and' | 'or' | 'abs'; group: number }): Doc {
  const doc = new Doc();
  doc.bulk(() => {
    const c = doc.addAtom(0, 0, 6, group ? { enhStereo: group } as never : {}).id, acid = doc.addAtom(12.5, 7.2).id;
    doc.addBond(c, doc.addAtom(-12.5, 7.2).id, 1);
    doc.addBond(c, acid, 1);
    doc.addBond(acid, doc.addAtom(12.5, 21.6, 8).id, 2);
    doc.addBond(acid, doc.addAtom(25, 0, 8).id, 1);
    doc.addBond(c, doc.addAtom(0, -14.4, 7).id, 1, 'wedge');
    if (label) doc.addCaption({ x: 6, y: 42, runs: [{ text: label }], justify: 'center' });
  });
  return doc;
}
async function lookupKey(doc: Doc): Promise<string> {
  const m = toMolfile(doc, doc.atoms.keys()), [r] = (await analyze([{ molblock: m.molblock, map: m.map }])).results;
  await addLookups(doc, [{ r, atoms: doc.atoms.keys(), species: undefined }], [], analyze);
  return lookupOf(r);
}

describe('PubChem ▸ a racemate', () => {
  it('said by the label under it is looked up as one', async () => {
    for (const label of ['(±)-1', 'rac-1', '(rac)-1', '(+/-)-1', '±-1', '(−/+)-1', '(+/−)-alanine', 'rac-alanine, 92%', '(±)-1\n92%', 'Racemic alanine']) expect(await lookupKey(alanine(label)), label).toMatch(/ \|&1:\d+\|$/);
    expect(await lookupKey(alanine('rel-1'))).toMatch(/ \|o1:\d+\|$/);
    expect(askedAs(await lookupKey(alanine('rac-1')))[0]).toMatchObject({ as: 'without' });
    for (const label of ['1', 'racephedrine', '(+)-1', 'relay', 'Rac1', 'rel. 1.0', 'Rel 100%', 'REL-1017']) expect(await lookupKey(alanine(label)), label).not.toContain('|');
    // (not where the drawing says one enantiomer, by its center or its flag)
    expect(await lookupKey(alanine('rac-1', { type: 'abs', group: 1 }))).not.toContain('&');
    const abs = alanine('rac-1');
    abs.bulk(() => addChiralFlag(abs, [...abs.atoms.keys()], 'Absolute'));
    expect(await lookupKey(abs)).not.toContain('&');
  }, 60_000);
  it('said by a Rac flag is looked up as one', async () => {
    const doc = alanine();
    doc.bulk(() => addChiralFlag(doc, [...doc.atoms.keys()], 'Racemic'));
    expect(await lookupKey(doc)).toMatch(/\|&1:\d+\|$/);
  }, 60_000);
  it('has its enantiomer\'s name and number marked as that when they are put under it', () => {
    const c = { cid: 5950, title: 'L-alanine', iupac: '', cas: ['56-41-7'], hazards: { signal: null, pictograms: [], statements: [] }, meltingPoint: [], boilingPoint: [], density: [] } as Compound;
    const text = (...a: Parameters<typeof pubchemRuns>) => pubchemRuns(...a)?.map((r) => r.text).join('');
    expect([text('pcname', c, 'drawn'), text('pccas', c, 'drawn')]).toEqual(['L-alanine (enantiomer)', 'CAS RN 56-41-7 (enantiomer)']);
    expect([text('pcname', c, 'without'), text('pccas', c)]).toEqual(['L-alanine', 'CAS RN 56-41-7']);
    expect(casRuns('56-41-7', 'The enantiomer drawn.')[0].text).toBe('CAS RN 56-41-7 (enantiomer)');
    expect(casRuns('56-41-7')[0].text).toBe('CAS RN 56-41-7');
  });
});

describe('SI Project ▸ Name from PubChem for a racemate', () => {
  const v3000 = (doc: Doc) => drawnOutMolfile(doc, [...doc.atoms.keys()], { enhanced: true }, []).molblock;
  // InChIKeys of L-alanine and DL-alanine: https://pubchem.ncbi.nlm.nih.gov/compound/5950 and .../602
  const L = 'QNAYBMKLOCPYGJ-REOHCLBHSA-N', DL = 'QNAYBMKLOCPYGJ-UHFFFAOYSA-N';
  it('asks for the record without its configuration first', async () => {
    const flat = names.withoutRacemicCenters(v3000(alanine(undefined, { type: 'and', group: 1 })))!;
    expect(flat).toContain('V3000');
    const r = await ask<'siFacts'>({ type: 'siFacts', mols: [flat] });
    expect(r.results[0]?.inchikey).toBe(DL);
    const asked: string[] = [];
    const fetchFn = ((has: string[]) => (async (url: string) => {
      const k = has.find((x) => url.includes(x));
      asked.push(url);
      return k ? new Response(JSON.stringify({ PropertyTable: { Properties: [{ CID: k === DL ? 602 : 5950, IUPACName: k === DL ? '2-aminopropanoic acid' : '(2S)-2-aminopropanoic acid', Title: 'Alanine' }] } })) : new Response('{}', { status: 404 });
    }) as unknown as Fetch);
    expect(await names.lookupName(L, 1, fetchFn([DL, L]), true, DL)).toMatchObject({ status: 'found', cid: 602, name: '2-aminopropanoic acid' });
    expect(asked).toHaveLength(1);
    // (PubChem has only the enantiomer: said, as before)
    expect(await names.lookupName(L, 1, fetchFn([L]), true, DL)).toMatchObject({ status: 'no_stereo', cid: 5950 });
    expect(await names.lookupName(L, 1, fetchFn([DL, L]))).toMatchObject({ status: 'found', cid: 5950 });
  }, 60_000);
  it('keeps a configuration that says more', () => {
    expect(names.withoutRacemicCenters(v3000(alanine()))).toBeNull();
    expect(names.withoutRacemicCenters(v3000(alanine(undefined, { type: 'or', group: 1 })))).toBeNull();
    const two = v3000(alanine(undefined, { type: 'and', group: 1 })).replace(/ATOMS=\(1 (\d+)\)/, 'ATOMS=(2 $1 2)');
    expect(names.withoutRacemicCenters(two)).toBeNull();
  });
});

describe('a compound card made from a racemate', () => {
  it('says so, after a save too', async () => {
    const wb = new Workbook(['Sheet1']);
    // (ids and names: https://pubchem.ncbi.nlm.nih.gov/compound/5950 and .../602)
    const card = (cid: number, as?: 'drawn') => ({ cid, name: 'alanine', fields: { Formula: 'C3H7NO2' }, ...(as ? { as } : {}) }) as unknown as CompoundCard;
    wb.edit('cards', () => { wb.sheet.setInput(0, 0, 'a'); wb.sheet.setCompound(0, 0, card(5950, 'drawn')); wb.sheet.setInput(1, 0, 'b'); wb.sheet.setCompound(1, 0, card(602)); });
    const back = (await readXlsx(await writeXlsx(wb, {} as never))).book.sheet;
    const shown = [0, 1].map((r) => {
      const ui = new SheetCompounds({ view: { wb, sheet: back } as never, flash: () => {}, edit: () => undefined, editSheet: () => true } as never);
      return ui.card(back.cell(r, 0)!.compound!, r, 0).map((e) => e.textContent).join(' ').includes('enantiomer drawn');
    });
    expect(shown).toEqual([true, false]);
  });
});
