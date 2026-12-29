import { describe, expect, it } from 'vitest';
import { delatex, parseBibtex } from '../src/document/references';

// What stands right after a LaTeX command (\alpha\ce{…}, \alpha_D, \textmu$m$) must not become part of the command's name.
// How a formula is written: Fe2O3 and SO4^2- as in the IUPAC Red Book (Nomenclature of Inorganic Chemistry, IUPAC Recommendations 2005), and a
// ligand's hapticity as a raised number with a hyphen after it, η⁵-C5H5 (IR-10.2.5.1). The rest is only text: no chemistry value is tested.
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
    ['x$^{\\alpha\\ce{2+}}$', 'xα²⁺'],
    // a space after what ended the name is still no space in math
    ['$\\alpha_ D$', 'αD'],
    ['$\\alpha_ 2$', 'α2'],
    ['$\\alpha\\ce{ Fe}$', 'αFe'],
    ['$\\ce{\\gamma} Al$', 'γAl'],
    ['25$^\\circ\\ce{ C}$', '25°C'],
    ['x$^{\\alpha\\ce{ 2+}}$', 'xα²⁺'],
    ['a\\textit\\ce{ Fe}', 'aFe'],
    ['a\\textendash\\ce{ Fe}', 'a–Fe'],
    // but it is one outside math
    ['\\textalpha\\ce{ Fe}', 'α Fe'],
    // a hyphen after a raised number is a hyphen before a ligand, and a charge elsewhere
    ['\\ce{Fe(\\eta^5-C5H5)2}', 'Fe(η⁵-C5H5)2'],
    ['\\ce{$\\eta^5$-C5H5}', 'η⁵-C5H5'],
    ['\\ce{SO4^2-}, \\ce{SO4^2-(aq)}, \\ce{SO4^2- + Ba^2+}', 'SO4²⁻, SO4²⁻(aq), SO4²⁻ + Ba²⁺'],
    ['\\ce{^-OH} and \\ce{SO4^2-->}', '⁻OH and SO4²⁻->'],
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

it('raises a charge before the next atom and not the hyphen after a hapticity', () => {
  for (const [tex, text] of [['\\ce{O^2-}', 'O²⁻'], ['\\ce{O^2-Ti}', 'O²⁻Ti'], ['\\ce{\\eta^5-C5H5}', 'η⁵-C5H5'], ['\\ce{\\kappa^2-O2CMe}', 'κ²-O2CMe']]) expect(delatex(tex), tex).toBe(text);
});
