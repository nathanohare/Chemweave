// The R8 check (scripts/smiles-citation-check.mjs): an expected SMILES or mass that a branch adds to
// a test needs a source near it. (The SMILES strings below are test input for the check, not
// chemistry facts: no source needed: they only have to read as SMILES.)
import { describe, expect, it } from 'vitest';
import { addedLines, chemistryValue, cited, literals, looksLikeSmiles, problems } from '../scripts/smiles-citation-check.mjs';

describe('R8: expected SMILES and masses in tests have a source', () => {
  it('reads SMILES and leaves words, paths and short ambiguous strings alone', () => {
    for (const s of ['c1ccccc1', 'CC(=O)O', 'OCCCCCC', 'C1CC1', 'N#CC(C)C', '[NH4+].[Cl-].CCO', 'C/C=C/C', 'CC%10CCCCC%10']) expect(looksLikeSmiles(s), s).toBe(true);
    for (const s of ['CCO', 'noon', 'cocoon', 'SCOPE', 'ICON', 'Cl', 'C=C', 'A1:B2', 'm/z', 'tests/a.ts', '1CC', 'hello world', '[x]CC']) expect(looksLikeSmiles(s), s).toBe(false);
  });

  it('finds the string literals on a line, not interpolated templates', () => {
    expect(literals(`f('a', "b\\"c", \`d\`, \`\${e}\`)`)).toEqual(['a', 'b\\"c', 'd']);
  });

  it('asks only about values a test expects', () => {
    // (no source needed: these are inputs to the check, not chemistry facts)
    expect(chemistryValue("expect(smilesOf(doc)).toBe('CC(=O)O');")).toBe('the SMILES CC(=O)O');
    expect(chemistryValue("const doc = parse('CC(=O)O');")).toBeNull();
    expect(chemistryValue('expect(monoisotopicMass(f)).toBeCloseTo(46.0419, 3);')).toBe('the mass 46.0419');
    expect(chemistryValue('expect(x.width).toBeCloseTo(46.0419, 3);')).toBeNull();
    expect(chemistryValue("expect(t).toBe('x'); // 'CC(=O)O' in a comment")).toBeNull();
    // what is passed in is the input; only the matcher's argument is expected
    expect(chemistryValue("expect(smilesOf(read('c1ccccc1O'))).toBe(3);")).toBeNull();
    // a table of cases checked below, and a mass word just above
    expect(chemistryValue("  ['phenol', 'c1ccccc1O'],", ['const cases = ['])).toBe('the SMILES c1ccccc1O');
    expect(chemistryValue("  ['phenol', 'c1ccccc1O'],", ['const inputs = ['])).toBeNull();
    expect(chemistryValue('expect(p.x).toBe(46.0419);', ['const mass = monoisotopic(m);'])).toBe('the mass 46.0419'); // (no source needed: an input to the check)
    // colors and words that are no SMILES
    expect(chemistryValue("expect(fill).toBe('FFC000');")).toBeNull();
    expect(chemistryValue("expect(cell.color).toBe('CCCCCC');")).toBeNull();
    expect(chemistryValue("expect(x).toBe('CCCCCC');")).toBe('the SMILES CCCCCC'); // (no source needed: an input to the check)
    expect(chemistryValue("expect(s).toBe('NO-OP');")).toBeNull();
  });

  it('takes a source on the line or within eight lines above, and a stated reason for none', () => {
    // (no source needed: inputs to the check)
    const lines = ['// acetic acid, PubChem CID 176', ...Array(7).fill('x;'), "expect(s).toBe('CC(=O)O');", "expect(s).toBe('CC(=O)O');"];
    expect(cited(lines, 8)).toBe(true);
    expect(cited(lines, 9)).toBe(false);
    // only a comment cites: code such as a ref: type or an XML namespace doesn't
    expect(cited(['const ref: Drawing = load();', "expect(s).toBe('CC(=O)O');"], 1)).toBe(false);
    expect(cited(["const ns = 'http://www.w3.org/2000/svg';", "expect(s).toBe('CC(=O)O');"], 1)).toBe(false);
    expect(cited(["expect(s).toBe('CC(=O)O'); // https://pubchem.ncbi.nlm.nih.gov/compound/176"], 0)).toBe(true);
    expect(cited(["expect(s).toBe('CC(=O)O'); // no source needed: the reader's own output read back"], 0)).toBe(true);
    for (const c of ['// doi 10.1021/x', '// Miessler, Inorganic Chemistry, ch. 9', '// Source: NIST WebBook', '// https://pubchem.ncbi.nlm.nih.gov/compound/176']) expect(cited([c, "expect(s).toBe('CC(=O)O');"], 1), c).toBe(true);
  });

  it('reports only added lines, with their file and line number', () => {
    // (no source needed: inputs to the check)
    const text = "it('a', () => {\n  expect(s).toBe('CC(=O)O');\n  expect(s).toBe('c1ccccc1'); // benzene, PubChem CID 241\n});";
    expect(problems('tests/x.test.ts', text, [2, 3])).toEqual(['tests/x.test.ts:2: the SMILES CC(=O)O has no source within eight lines above it (R8: a PubChem CID, DOI, book or "no source needed: <why>")']);
    expect(problems('tests/x.test.ts', text, [3])).toEqual([]);
  });

  it('reads the added line numbers of a -U0 diff, new files included', () => {
    const diff = [
      'diff --git a/tests/a.test.ts b/tests/a.test.ts', '--- a/tests/a.test.ts', '+++ b/tests/a.test.ts',
      '@@ -3 +3 @@', '-old', '+new', '@@ -10,0 +11,2 @@', '+one', '+two', '@@ -20,2 +22,0 @@', '-gone', '-gone',
      'diff --git a/tests/b.test.ts b/tests/b.test.ts', 'new file mode 100644', '--- /dev/null', '+++ b/tests/b.test.ts', '@@ -0,0 +1,2 @@', '+a', '+b',
      'diff --git a/tests/c.test.ts b/tests/c.test.ts', 'deleted file mode 100644', '--- a/tests/c.test.ts', '+++ /dev/null', '@@ -1 +0,0 @@', '-x',
    ].join('\n');
    expect(Object.fromEntries(addedLines(diff))).toEqual({ 'tests/a.test.ts': [3, 11, 12], 'tests/b.test.ts': [1, 2] });
  });
});
