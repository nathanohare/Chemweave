// @vitest-environment jsdom
//
// A group author with no comma inside its name is cited whole, not as a person's family name.
// EndNote writes a group's name with a comma at its end. Names are made up or placeholders.

import { describe, expect, it } from 'vitest';
import { authorShown, blankRef, cleanRef, findDuplicate, formatReference, fromCrossref, parseBibtex, parseRis, piecesText, shortLabel, type Reference } from '../src/document/references';
import { cslFromRef, endNoteRecord, fromBase64, fromEndNote, refFromCsl, withPeople, writeCite } from '../src/document/live-cites';
import { fromPubmed, fromZotero } from '../src/library/online';

const read = (...names: string[]): Reference => fromEndNote('<EndNote><Cite><RecNum>7</RecNum><record><rec-number>7</rec-number><contributors><authors>'
  + names.map((n) => `<author>${n}</author>`).join('')
  + '</authors></contributors><titles><title>T</title></titles><dates><year>2020</year></dates><abstract>Kept</abstract></record></Cite></EndNote>')!.items[0].ref;
const written = (r: Reference) => fromBase64(writeCite('endnote', [r], undefined, '(1)').data!);
const recordAuthors = (r: Reference) => [...endNoteRecord(r).matchAll(/<author>(.*?)<\/author>/g)].map((m) => m[1]);

describe('a group author from EndNote', () => {
  it('is named and cited whole', () => {
    for (const name of ['Example and Sample', 'Example and Sons', 'Example Chemicals', 'University of Example', 'IUPAC', 'Example']) {
      const r = read(`${name},`);
      expect(shortLabel(r), name).toBe(`${name} 2020`);
      expect(written(r), name).toContain(`<Author>${name}</Author>`);
      expect(piecesText(formatReference(r, 'acs')), name).toContain(name);
      expect(piecesText(formatReference(r, 'acs')), name).not.toMatch(/[{}]/);
    }
  });
  it('leaves people as they were', () => {
    expect(shortLabel(read('Doe, Jane'))).toBe('Doe 2020');
    expect(shortLabel(read('Jane Doe'))).toBe('Doe 2020');
    expect(shortLabel(read('Example and Sample,', 'Doe, Jane'))).toBe('Example and Sample & Doe 2020');
    expect(shortLabel(read())).toBe('T 2020');
  });
  it('goes back to EndNote as the group, changed here or not', () => {
    const r = read('Example and Sample,', 'Doe, Jane');
    expect(endNoteRecord(r)).toBe(r.live!.record);
    expect(recordAuthors({ ...r, title: 'Another' })).toEqual(['Example and Sample,', 'Doe, Jane']);
    expect(recordAuthors({ ...r, authors: ['Sample, Example', 'Doe, Jane'] })).toEqual(['Sample, Example', 'Doe, Jane']);
    // (the authors as the References window's box has them, one to a line)
    expect(cleanRef({ ...r, authors: r.authors.join('\n') }).authors).toEqual(r.authors);
  });
  it('kept without braces by a file saved before is still that group', () => {
    const old = { ...read('Example and Sample,', 'Doe, Jane'), authors: ['Example and Sample', 'Doe, Jane'] };
    expect(endNoteRecord(old)).toBe(old.live!.record);
    expect(recordAuthors({ ...old, title: 'Another' })).toEqual(['Example and Sample,', 'Doe, Jane']);
    const now = read('Example and Sample,', 'Doe, Jane');
    expect(findDuplicate([{ ...old, live: undefined }], now)?.id).toBe(old.id);
  });
});

describe('a group author from elsewhere', () => {
  const NAME = 'Example and Sample';
  const label = (authors: string[]) => shortLabel({ ...blankRef(), authors, year: '2020' });
  it('is cited whole too', () => {
    const creators = (c: object) => fromZotero({ key: 'A', data: { itemType: 'journalArticle', title: 'T', creators: [{ creatorType: 'author', ...c }] } }, new Map()).authors;
    const from: Record<string, string[]> = {
      literal: refFromCsl({ author: [{ literal: NAME }] }).authors,
      // (Mendeley's way: a family name with an empty given one)
      family: refFromCsl({ author: [{ family: NAME, given: '' }] }).authors,
      crossref: fromCrossref({ author: [{ name: NAME }] }).authors,
      crossrefFamily: fromCrossref({ author: [{ family: NAME }] }).authors,
      pubmed: fromPubmed('1', { title: 'T', authors: [{ name: NAME, authtype: 'CollectiveName' }] }).authors,
      zotero: creators({ name: NAME }),
      zoteroFamily: creators({ lastName: NAME, firstName: '' }),
      bibtex: parseBibtex(`@article{k, author = {{${NAME}}}}`)[0].authors,
    };
    for (const [k, a] of Object.entries(from)) expect([k, label(a)]).toEqual([k, `${NAME} 2020`]);
  });
  it('a family name with no given one is whole, and full names are as before', () => {
    expect(label(refFromCsl({ author: [{ 'non-dropping-particle': 'van der', family: 'Example' }] }).authors)).toBe('van der Example 2020');
    expect(refFromCsl({ author: [{ family: 'Doe', given: 'Jane' }, { family: 'Doe' }, { family: 'Roe', given: 'R.', suffix: 'Jr.' }] }).authors).toEqual(['Doe, Jane', 'Doe', 'Roe, Jr., R.']);
    expect(fromCrossref({ author: [{ family: 'Doe', given: 'Jane' }, { family: 'Doe' }] }).authors).toEqual(['Doe, Jane', 'Doe']);
  });
  it('goes back to Zotero and Mendeley as it came, from a file saved before too', () => {
    for (const author of [[{ literal: NAME }], [{ family: NAME, given: '' }]]) {
      const item = { type: 'article-journal', title: 'T', author };
      const r: Reference = { ...refFromCsl(item), live: { app: 'zotero', id: '1', item } };
      expect(cslFromRef(r).author).toEqual(author);
      expect(cslFromRef({ ...r, authors: [NAME] }).author).toEqual(author);
      expect(cslFromRef(withPeople(r, { ...r, title: 'Another' })).author).toEqual(author);
      expect(cslFromRef({ ...r, authors: ['Doe, Jane'] }).author).toEqual([{ family: 'Doe', given: 'Jane' }]);
    }
  });
  it('goes back as it came where only some names were kept without braces', () => {
    const inc = { literal: 'Example, Inc.' }, people = { family: 'Example', 'non-dropping-particle': 'van', given: 'V.', 'parse-names': false };
    const linked = (author: object[], authors: string[]): Reference => {
      const item = { type: 'article-journal', title: 'T', author };
      return { ...refFromCsl(item), authors, live: { app: 'zotero', id: '1', item } };
    };
    for (const group of [{ literal: NAME, id: 1 }, { family: NAME, given: '', id: 1 }]) {
      const author = [group, inc, people], saved = linked(author, [NAME, '{Example, Inc.}', 'van Example, V.']);
      expect(cslFromRef(saved).author).toEqual(author);
      // (another author changed is a change)
      expect(cslFromRef({ ...saved, authors: [NAME, '{Example, Inc.}', 'Doe, Jane'] }).author).not.toEqual(author);
      expect(cslFromRef({ ...saved, authors: saved.authors.slice(0, 2) }).author).toHaveLength(2);
      // (a group made a person by hand leaves the others as they came)
      const person = withPeople(saved, { ...saved, authors: [NAME, 'Example, Inc.', 'van Example, V.'] });
      expect(cslFromRef(person).author).toEqual([group, { family: 'Example', given: 'Inc.' }, people]);
    }
  });
  it('a family name with initials in it is named without them', () => {
    const all = (family: string) => [fromCrossref({ author: [{ family }] }).authors, refFromCsl({ author: [{ family }] }).authors,
      fromZotero({ key: 'A', data: { itemType: 'journalArticle', title: 'T', creators: [{ creatorType: 'author', lastName: family, firstName: '' }] } }, new Map()).authors];
    for (const name of ['Doe J', 'Doe JA', 'Doe J. A.', 'J. Doe']) for (const a of all(name)) expect([a, label(a)]).toEqual([[name], 'Doe 2020']);
    for (const a of all('van der Example J')) expect(label(a)).toBe('van der Example 2020');
    for (const a of all('Example Example')) expect(label(a)).toBe('Example Example 2020');
  });
  it('a family name of several words is a person\'s still, not a group in braces', () => {
    const r: Reference = { ...blankRef(), title: 'T', authors: fromCrossref({ author: [{ family: 'Example Roe' }, { family: 'Doe', given: 'Jane' }] }).authors };
    expect(r.authors).toEqual(['Example Roe,', 'Doe, Jane']);
    expect(authorShown(r.authors[0])).toBe('Example Roe');
    expect(cleanRef({ ...r, authors: r.authors.join('\n') }).authors).toEqual(r.authors);
    for (const style of ['acs', 'nature', 'rsc'] as const) expect(piecesText(formatReference(r, style)), style).toMatch(/Example Roe(?:[;,] | and | & )(?:Doe|J)/);
    expect(cslFromRef(r).author).toEqual([{ family: 'Example Roe', given: '' }, { family: 'Doe', given: 'Jane' }]);
    // (EndNote has a comma after a last name of several words with no first name, as after a group's)
    expect(recordAuthors(r)).toEqual(['Example Roe,', 'Doe, Jane']);
    expect(findDuplicate([{ ...r, authors: ['Example Roe', 'Doe, Jane'] }], { ...r, id: 'other' })).not.toBeNull();
  });
  it('reads and writes thousands of them in step', () => {
    const names = Array.from({ length: 2000 }, (_, i) => `Example and Partner${i}`);
    const r = read(...names.map((n) => `${n},`));
    expect(r.authors).toEqual(names.map((n) => `{${n}}`));
    expect(recordAuthors({ ...r, title: 'Another' })).toEqual(names.map((n) => `${n},`));
  });
});

it('a group in a RIS file is cited whole', () => {
  const read = (name: string) => shortLabel(parseRis(`TY  - JOUR\nAU  - ${name}\nTI  - T\nPY  - 2020\nER  - \n`)[0]);
  for (const name of ['Example and Sample', 'University of Example', 'van der Example']) expect(read(name), name).toBe(`${name} 2020`);
  expect(read('Doe, Jane')).toBe('Doe 2020');
  expect(read('Jane Doe')).toBe('Doe 2020');
});
