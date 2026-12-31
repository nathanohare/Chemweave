// @vitest-environment jsdom
//
// Small faults of references and PubMed IDs, a window's title and a tool tip (coordinators #2669, #2764). Names are made up or placeholders.

import { describe, expect, it } from 'vitest';
import { groupLike, surname, type Reference } from '../src/document/references';
import { cslFromRef, endNoteRecord, fromEndNote, refFromCsl, withPeople } from '../src/document/live-cites';
import { parsePmids } from '../src/library/online';
import { fileTypesPage } from '../src/ui/file-types-page';
import { CANVAS_TABS } from '../src/ui/canvas-ribbon';

describe('a short PubMed ID in a list marked PMIDs', () => {
  it('is kept with a note after its colon, and before the list’s full stop', () => {
    expect(parsePmids('PMIDs: 31234567, 123: notes')).toEqual(['31234567', '123']);
    expect(parsePmids('PMIDs: 1234 5678.')).toEqual(['1234', '5678']);
    expect(parsePmids('PubMed IDs: 1234,\n5678 123.')).toEqual(['1234', '5678', '123']);
    // the number of the next record is still none
    for (const t of ['PMIDs: 31234567, 2019: a review', 'PMIDs: 31234567, 300: Doe J. Title', 'PMIDs: 31234567, 301: van Doe JA', 'PMIDs: 31234567, 300: Doe, Jane', 'PMIDs: 31234567, 2: Doe J', 'PMIDs: 31234567 2.', 'PMID: 31234567 2.']) expect(parsePmids(t), t).toEqual(['31234567']);
    expect(parsePmids('PMIDs: 1234 5678 2.')).toEqual(['1234', '5678']);
  });
});

describe('a person with the family name Hospital', () => {
  it('is no institution', () => {
    for (const a of ['Hospital F.', 'Hospital J. A.', 'Hospital JA', 'L’Hospital G.', 'L’Hôpital G.', "L'Hôpital GF"]) expect(groupLike(a), a).toBe(false);
    expect(surname('Hospital F.')).toBe(surname('Hospital, F.'));
    for (const a of ['Hospital de Example', 'Hospital Example', 'L’Hôpital Example', 'Hospital EXA']) expect(groupLike(a), a).toBe(true);
  });
});

describe('authors shown alike, when a group beside them becomes a person', () => {
  it('each keep the record their reference manager has', () => {
    const group = { literal: 'Example, Jane' }, literal = { literal: 'van Lee' }, person = { family: 'Lee', 'non-dropping-particle': 'van' };
    const item = { id: '1', type: 'article-journal', title: 'T', author: [group, literal, person] };
    // (kept as they show, by a file saved before names were read with braces or a comma)
    const read = refFromCsl(item), ref: Reference = { ...read, authors: [read.authors[0], 'van Lee', 'van Lee'], live: { app: 'zotero', id: '1', item } };
    const now = (authors: string[]) => cslFromRef(withPeople(ref, { ...ref, authors })).author;
    const jane = { family: 'Example', given: 'Jane' }, [, two, three] = ref.authors;
    expect(now(['Example, Jane', two, three])).toEqual([jane, literal, person]);
    // (moved, too, and with another beside them)
    expect(now([two, three, 'Example, Jane'])).toEqual([literal, person, jane]);
    expect(now(['Roe, R.', 'Example, Jane', two, three])).toEqual([{ family: 'Roe', given: 'R.' }, jane, literal, person]);
    // (the group taken out: the person, told apart by its braces, stays a person)
    const full: Reference = { ...ref, authors: [read.authors[0], '{van Lee}', 'van Lee'] };
    expect(cslFromRef(withPeople(full, { ...full, authors: ['Example, Jane', 'van Lee'] })).author).toEqual([jane, person]);
  });
});

describe('a person put in the place of an institution of EndNote named for the same word', () => {
  const changed = (was: string, now: string): string => {
    const r = fromEndNote(`<EndNote><Cite><RecNum>7</RecNum><record><rec-number>7</rec-number><contributors><authors><author>${was}</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>`)!.items[0].ref;
    return /<author>(.*?)<\/author>/.exec(endNoteRecord({ ...r, authors: [now] }))![1];
  };
  it('is written as a person', () => {
    expect(changed('University of Example,', 'Jane Example')).toBe('Jane Example');
    expect(changed('University of New Example,', 'Jane Example')).toBe('Jane Example');
    expect(changed('Université d’Example,', 'Jane Example')).toBe('Jane Example');
    // a new name for the same group is still a group's
    expect(changed('Example Chemicals,', 'Sample Chemicals')).toBe('Sample Chemicals,');
    expect(changed('University of Example,', 'Example University')).toBe('Example University,');
    for (const [was, now] of [['Department of Example,', 'Public Example'], ['Museum of Example,', 'Museums Example'], ['University of Medicine,', 'Sample Medicine']]) expect(changed(was, now), now).toBe(`${now},`);
  });
});

describe('the window opened by File Types and Explorer Integration…', () => {
  it('has the name of its button', async () => {
    const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    await fileTypesPage({ platform: 'windows', get: async () => [], set: async () => {}, openDefaults: async () => {}, objects: { get: async () => false, set: async () => {} }, figures: { get: () => true, set: () => {} }, flash: () => {} });
    expect(document.querySelector('.file-types h2')!.textContent).toBe('File Types and Explorer Integration');
  });
});

describe('the Energy Diagram button’s tool tip', () => {
  it('says how the window works', () => {
    expect(JSON.stringify(CANVAS_TABS)).not.toContain('from a table of energies');
    expect(JSON.stringify(CANVAS_TABS)).toContain('drag its levels into place or type their energies');
  });
});
