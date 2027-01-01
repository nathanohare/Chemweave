// References: entries of BibTeX and RIS files as reference managers write them, and how the styles print them.
import { describe, expect, it } from 'vitest';
import { formatReference, parseReferenceText, piecesText, type Reference } from '../src/document/references';

const one = (text: string): Reference => { const refs = parseReferenceText(text); expect(refs).toHaveLength(1); return refs[0]; };
const print = (text: string, style = 'acs'): string => piecesText(formatReference(one(text), style));

describe('a BibTeX file’s own abbreviations', () => {
  it('stand for the text @string gives them, and # joins the parts of a value', () => {
    const r = one(String.raw`@string{jacs = {J. Am. Chem. Soc.}} @STRING(press = "Example" # " Press")
@article{a, author = {Example, Ann}, title = "Salts" # { of } # "{\"U}bung", journal = JACS, publisher = press, month = 10 # "~" # jan, volume = 133, year = 2011}`);
    expect([r.journal, r.publisher, r.title, r.volume, r.year]).toEqual(['J. Am. Chem. Soc.', 'Example Press', 'Salts of Übung', '133', '2011']);
  });
  it('leave a name the file does not define, and a # inside a value, as they are', () => {
    const r = one('@article{a, title = {C# and F#}, journal = joc, note = "no. # 5", year = 2011}');
    expect([r.journal, r.title, r.note, r.year]).toEqual(['joc', 'C# and F#', 'no. # 5', '2011']);
    expect(one('@string{x = {y}} @article{a, title = {x}, journal = constructor}')).toMatchObject({ title: 'x', journal: 'constructor' });
  });
  it('that hold each other twice over stay short', () => {
    const many = Array.from({ length: 40 }, (_, i) => `@string{s${i + 1} = s${i} # s${i}}`).join('\n');
    expect(one(`@string{s0 = {ab}}\n${many}\n@article{a, title = s40}`).title.length).toBeLessThan(5000);
  });
});

describe('a name typed first name first', () => {
  it('has its family name from the “van” or “de la” on, and its Jr. last', () => {
    expect(one('@article{a, author = {Ludwig van Example and Maria de la Example and John Q. Example Jr. and Gregory R. Example and J.-p. Sample}}').authors).toEqual(['van Example, Ludwig', 'de la Example, Maria', 'Example, John Q., Jr.', 'Example, Gregory R.', 'Sample, J.-p.']);
  });
});

describe('a book’s volume', () => {
  const chapter = '@incollection{a, author = {Example, Ann}, title = {Salts}, booktitle = {Example Handbook}, publisher = {Example Press}, year = 1991, volume = 3, pages = {481--520}}';
  it('is printed with its chapter and its book', () => {
    expect(print(chapter)).toBe('Example, A. Salts. In Example Handbook; Example Press, 1991; Vol. 3, pp 481–520.');
    expect(print(chapter, 'rsc')).toBe('A. Example, in Example Handbook, Example Press, 1991, vol. 3, pp. 481–520.');
    expect(print(chapter.replace(', volume = 3', ''))).toBe('Example, A. Salts. In Example Handbook; Example Press, 1991; pp 481–520.');
    expect(print('@book{a, author = {Example, Ann}, title = {Salts}, publisher = {Example Press}, year = 1991, volume = 3}')).toBe('Example, A. Salts; Example Press, 1991; Vol. 3.');
  });
});

describe('a report, a patent or a program', () => {
  it('is printed with who published it or its number, and one space between', () => {
    const report = '@techreport{a, author = {Example, Ann}, title = {Salts}, institution = {Example Institute}, year = 2001}';
    expect(print(report)).toBe('Example, A. Salts. Example Institute, 2001.');
    expect(print(report, 'angewandte')).toBe('A. Example, Salts, Example Institute, 2001.');
    expect(print(report, 'nature')).toBe('Example, A. Salts. Example Institute (2001).');
    expect(print('@patent{a, author = {Example, Ann}, title = {Salts}, number = {US 1234567}, year = 2001}')).toBe('Example, A. Salts. US 1234567, 2001.');
    expect(print('@misc{a, author = {Example, Ann}, title = {Salts}, year = 2001}')).toBe('Example, A. Salts. 2001.');
  });
  it('keeps its web address and the day it was read', () => {
    expect(print(String.raw`@misc{a, author = {Example, Ann}, title = {Salts 4.0}, howpublished = {\url{https://example.org/a_b}}, urldate = {2021-03-04}, year = 2020}`)).toBe('Example, A. Salts 4.0. 2020. https://example.org/a_b (accessed 2021-03-04).');
    expect(one('@misc{a, title = {Salts}, howpublished = {Talk at a meeting}}').url).toBe('');
    expect(print('TY  - ELEC\nAU  - Example, A.\nTI  - Salts\nUR  - https://example.org\nY2  - 2021/03/04/\nER  - ')).toBe('Example, A. Salts. https://example.org (accessed 2021-03-04).');
    expect(one('TY  - JOUR\nTI  - Salts\nUR  - https://example.org\nY2  - 2021/03/04/\nER  - ').note).toBe('');
  });
});

it('a DOI given only as a web address is the DOI', () => {
  expect(one('TY  - JOUR\nTI  - Salts\nUR  - https://doi.org/10.1000/182\nER  - ').doi).toBe('10.1000/182');
  expect(one('@article{a, title = {Salts}, url = {http://dx.doi.org/10.1000/182}}').doi).toBe('10.1000/182');
  expect(one('@article{a, title = {Salts}, url = {https://example.org/10.1000/182}}').doi).toBe('');
});
