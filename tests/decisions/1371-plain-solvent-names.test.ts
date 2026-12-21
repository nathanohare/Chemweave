// Decision (coordinators #1371, the maintainer 2026-12): an NMR header that names its solvent by a plain
// name, with the deuteration left out ("(101 MHz, acetone)", "(400 MHz, DMSO)", "(100 MHz, toluene)",
// "(400 MHz, chloroform)"), is read as the fully deuterated solvent (acetone-d6, DMSO-d6, toluene-d8, CDCl3),
// and plain acetone says so in a note for the person to check. MeOH and DCM count only inside a
// bracketed spectrometer header. CHCl3 (the protiated formula) was not read at first; the maintainer decided on
// 2026-12-16 to read it in a bracketed header as CDCl3 with a note (tests/decisions/1254-chcl3-dmso-d-copy.test.ts).
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../../src/chem/nmr/check';
import { headerSolvent } from '../../src/si/nmr';

const list = (head: string) => `1H NMR (${head}) δ 7.26 (s, 1H), 2.10 (s, 3H)`;

describe('decision: a plain solvent name in an NMR header is read as the deuterated solvent', () => {
  it.each([['101 MHz, acetone', 'acetone-d6'], ['400 MHz, DMSO', 'DMSO-d6'], ['100 MHz, toluene', 'toluene-d8'],
    ['400 MHz, chloroform', 'CDCl3'], ['400 MHz, MeOH', 'CD3OD'], ['400 MHz, DCM', 'CD2Cl2']])('(%s) is %s, in both readers', (head, solvent) => {
    expect(parsePeakLists(list(head))[0].solvent).toBe(solvent);
    expect(headerSolvent(list(head))?.name).toBe(solvent);
    expect(headerSolvent(list(head))?.plain).toBe(true);
  });
  it('says so in a note for plain acetone', () => {
    expect(headerSolvent(list('101 MHz, acetone'))?.note).toMatch(/acetone-d₆ was assumed/);
  });
  it('does not read MeOH and DCM outside a header', () => {
    expect(headerSolvent('Purified (DCM). 1H NMR δ 7.26 (s, 1H), 2.10 (s, 3H)')).toBeNull();
  });
});
