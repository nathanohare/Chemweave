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
    expect(one('@string{sep = " and "}\n@article{a, author = "Ann Example" # sep # "Jo Sample", title = {x}}').authors).toEqual(['Example, Ann', 'Sample, Jo']);
  });
  it('leave a name the file does not define, and a # inside a value, as they are', () => {
    const r = one('@article{a, title = {C# and F#}, journal = joc, note = "no. # 5", year = 2011}');
    expect([r.journal, r.title, r.note, r.year]).toEqual(['joc', 'C# and F#', 'no. # 5', '2011']);
    expect(one('@string{x = {y}} @article{a, title = {x}, journal = constructor}')).toMatchObject({ title: 'x', journal: 'constructor' });
    expect(one('@misc{a, url = https://example.org/p#s, title = {x}}').url).toBe('https://example.org/p#s');
  });
  it('that hold each other twice over stay short', () => {
    const many = Array.from({ length: 40 }, (_, i) => `@string{s${i + 1} = s${i} # s${i}}`).join('\n');
    expect(one(`@string{s0 = {ab}}\n${many}\n@article{a, title = s40}`).title.length).toBeLessThan(5000);
    expect(one(`@string{s = {${'a'.repeat(2000)}}}\n@article{a, title = s${'#s'.repeat(5000)}}`).title.length).toBeLessThanOrEqual(100_000);
  });
});

describe('a name typed first name first', () => {
  it('has its family name from the “van” or “de la” on, and its Jr. last', () => {
    expect(one('@article{a, author = {Ludwig van Example and Maria de la Example and John Q. Example Jr. and Gregory R. Example and J.-p. Sample and Maria del Carmen Example}}').authors).toEqual(['van Example, Ludwig', 'de la Example, Maria', 'Example, John Q., Jr.', 'Example, Gregory R.', 'Sample, J.-p.', 'Example, Maria del Carmen']);
  });
});

describe('a book’s volume', () => {
  const chapter = '@incollection{a, author = {Example, Ann}, title = {Salts}, booktitle = {Example Handbook}, publisher = {Example Press}, year = 1991, volume = 3, pages = {481--520}}';
  it('is printed with its chapter and its book', () => {
    expect(print(chapter)).toBe('Example, A. Salts. In Example Handbook; Example Press, 1991; Vol. 3, pp 481–520.');
    expect(print(chapter, 'rsc')).toBe('A. Example, in Example Handbook, Example Press, 1991, vol. 3, pp. 481–520.');
    expect(print(chapter.replace(', volume = 3', ''))).toBe('Example, A. Salts. In Example Handbook; Example Press, 1991; pp 481–520.');
    expect(print('@book{a, author = {Example, Ann}, title = {Salts}, publisher = {Example Press}, year = 1991, volume = 3}')).toBe('Example, A. Salts; Example Press, 1991; Vol. 3.');
    expect(print(chapter.replace('volume = 3', 'volume = {Vol. 3}'))).toBe(print(chapter));
  });
});

describe('a report, a patent or a program', () => {
  it('is printed with who published it or its number, and one space between', () => {
    const report = '@techreport{a, author = {Example, Ann}, title = {Salts}, institution = {Example Institute}, year = 2001}';
    expect(print(report)).toBe('Example, A. Salts. Example Institute, 2001.');
    expect(print(report, 'angewandte')).toBe('A. Example, Salts, Example Institute, 2001.');
    expect(print(report, 'nature')).toBe('Example, A. Salts. Example Institute (2001).');
    expect(print('@patent{a, author = {Example, Ann}, title = {Salts}, number = {US 1234567}, year = 2001}')).toBe('Example, A. Salts. US 1234567, 2001.');
    expect(one('@patent{a, author = {Example, Ann}, title = {Salts}, number = {US 1234567}, publisher = {Example Corp.}}')).toMatchObject({ publisher: 'Example Corp.', issue: 'US 1234567' });
    for (const tag of ['M1', 'IS']) expect(print(`TY  - PAT\nAU  - Example, A.\nTI  - Salts\n${tag}  - US 1234567\nPY  - 2001\nER  - `), tag).toBe('Example, A. Salts. US 1234567, 2001.');
    expect(print(report.replace('year', 'number = {TR-12}, year'))).toBe('Example, A. Salts. Example Institute, TR-12, 2001.');
    expect(print('@misc{a, author = {Example, Ann}, title = {Salts}, year = 2001}')).toBe('Example, A. Salts. 2001.');
  });
  it('has one mark between its parts whatever it lacks', () => {
    const page = String.raw`@misc{a, author = {Example, Ann}, title = {Salts}, howpublished = {\url{https://example.org/s}}, note = {Retrieved in May}}`;
    for (const [style, text] of [['acs', 'Example, A. Salts. https://example.org/s'], ['rsc', 'A. Example, Salts, https://example.org/s'], ['science', 'A. Example, Salts. https://example.org/s'], ['chemeurope', 'A. Example, “Salts,” https://example.org/s']]) expect(print(page, style), style).toBe(`${text} Retrieved in May.`);
    expect(print(page.replace('{Salts}', '{Which Salts?}'))).toBe('Example, A. Which Salts? https://example.org/s Retrieved in May.');
    expect(print('@misc{a, author = {Example, Ann}, title = {Which Salts?}, year = 2001}', 'angewandte')).toBe('A. Example, Which Salts? 2001.');
    const report = '@techreport{a, author = {Example, Ann}, title = {Salts}, institution = {Example Institute}, doi = {10.1000/182}}';
    expect(print(report)).toBe('Example, A. Salts. Example Institute. DOI: 10.1000/182.');
    expect(print(report.replace('doi = {10.1000/182}', 'pages = {12--20}'), 'elsevier')).toBe('A. Example, Salts, Example Institute, 12–20.');
    expect(print(page.replace('Retrieved in May', String.raw`\url{https://example.org/s}`))).toBe('Example, A. Salts. https://example.org/s');
  });
  it('keeps its web address and the day it was read', () => {
    expect(print(String.raw`@misc{a, author = {Example, Ann}, title = {Salts 4.0}, howpublished = {\url{https://example.org/a_b}}, urldate = {2021-03-04}, year = 2020}`)).toBe('Example, A. Salts 4.0. 2020. https://example.org/a_b (accessed 2021-03-04).');
    expect(one('@misc{a, title = {Salts}, howpublished = {Talk at a meeting}}').url).toBe('');
    expect(print('TY  - ELEC\nAU  - Example, A.\nTI  - Salts\nUR  - https://example.org\nY2  - 2021/03/04/\nER  - ')).toBe('Example, A. Salts. https://example.org (accessed 2021-03-04).');
    expect(print('TY  - COMP\nAU  - Example, A.\nTI  - Salts 4.0\nPB  - Example Software\nPY  - 2020\nUR  - https://example.org\nY2  - 2021/03/04/\nER  - ')).toBe('Example, A. Salts 4.0. Example Software, 2020. https://example.org (accessed 2021-03-04).');
    // (a conference's date, and the day a paper's page was read, which is not printed)
    expect(one('TY  - CONF\nTI  - Salts\nT2  - Example Meeting\nPY  - 2019\nY2  - 23 June 2019 through 27 June 2019\nER  - ').note).toBe('');
    expect(one('@inproceedings{a, title = {Salts}, booktitle = {Proc. Example}, url = {https://example.org/x}, urldate = {2021-03-04}}').note).toBe('');
    expect(one('TY  - JOUR\nTI  - Salts\nUR  - https://example.org\nY2  - 2021/03/04/\nER  - ').note).toBe('');
  });
});

it('a DOI given only as a web address is the DOI', () => {
  expect(one('TY  - JOUR\nTI  - Salts\nUR  - https://doi.org/10.1000/182\nER  - ').doi).toBe('10.1000/182');
  expect(one('@article{a, title = {Salts}, url = {http://dx.doi.org/10.1000/182}}').doi).toBe('10.1000/182');
  expect(one('@article{a, title = {Salts}, url = {https://example.org/10.1000/182}}').doi).toBe('');
  expect(one('@article{a, title = {Salts}, url = {http://dx.doi.org/10.1000/182%0Ahttp://example.org/x}}').doi).toBe('');
});
