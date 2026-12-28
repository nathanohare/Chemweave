import { describe, expect, it } from 'vitest';
import { delatex, parseBibtex } from '../src/document/references';

// What stands right after a LaTeX command (\alpha\ce{…}, \alpha_D, \textmu$m$) must not become part of the command's name.
// The formulas are only text here: no chemistry value is tested.
describe('BibTeX: text right after a LaTeX command', () => {
  const cases: [string, string][] = [
    // a formula of mhchem after a command
    ['Phase $\\alpha\\ce{Fe2O3}$', 'Phase αFe2O3'],
    ['\\textit\\ce{Fe2O3} films', 'Fe2O3 films'],
    ['\\textalpha\\ce{Fe2O3}', 'αFe2O3'],
    ['$\\alpha\\ce{\\beta}\\ce{Fe}$', 'αβFe'],
    ['$\\alpha\\ce{}$D', 'αD'],
    // a command at the end of a formula
    ['\\ce{\\gamma}Al2O3', 'γAl2O3'],
    ['\\ce{\\gamma}\\ce{Al2O3}', 'γAl2O3'],
    // a subscript, math, a letter with a mark of its own and a named function
    ['$\\alpha_D$ and $\\lambda_max$', 'αD and λmax'],
    ['5 \\textmu$m$', '5 μm'],
    ['5 \\textmu\\ensuremath{m}', '5 μm'],
    ['5 \\textmu\\(m\\)', '5 μm'],
    ['\\textalpha\\=x', 'αx̄'],
    ['$\\rm$Fe', 'Fe'],
    // raised
    ['x$^{\\alpha\\ce{2+}}$', delatex('x$^{\\alpha{2+}}$')],
    // what was right before
    ['$\\alpha \\ce{Fe2O3}$', 'αFe2O3'],
    ['$\\alpha$-\\ce{Fe2O3}', 'α-Fe2O3'],
    ['$\\alpha{}$\\ce{Fe2O3}', 'αFe2O3'],
    ['\\ce{SO4^2-} at 25$^\\circ\\mathrm{C}$', 'SO4²⁻ at 25°C'],
    ['$\\alpha\\beta$-unsaturated', 'αβ-unsaturated'],
    ['\\textit\\textbf{trans}', 'trans'],
    ['na\\"\\i ve, na{\\"\\i}ve', 'naï ve, naïve'],
    ['\\textit\\\\', ''],
    ['', ''],
  ];
  for (const [tex, plain] of cases) it(`${tex} is ${plain}`, () => expect(delatex(tex)).toBe(plain));

  it('keeps the letter and the element in every field of an imported reference', () => {
    const [r] = parseBibtex('@article{a, author = {Researcher, A.}, title = {Phase $\\alpha\\ce{Fe2O3}$}, journal = {J. \\textit\\ce{Fe2O3}}, year = 2020}');
    expect(r.title).toBe('Phase αFe2O3');
    expect(r.journal).toBe('J. Fe2O3');
  });

  it('reads thousands in one title', () => {
    const words = delatex('$\\alpha\\ce{Fe2O3}$ '.repeat(3000)).split(' ');
    expect(words.length).toBe(3000);
    expect([...new Set(words)]).toEqual(['αFe2O3']);
  });
});
