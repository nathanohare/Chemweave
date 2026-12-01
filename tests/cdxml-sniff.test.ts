// Telling CDXML text when a comment or processing instruction comes before <CDXML>, and mapping a
// ChemDraw text edit back onto a label with sub- and superscripts (coordinators #297).

import { describe, expect, it } from 'vitest';
import { startsAsCdxml, cdxmlRootAt } from '../src/io/cdxml-sniff';
import { remark } from '../src/io/cdxml';

describe('telling CDXML text', () => {
  it('takes a comment or processing instruction before <CDXML>', () => {
    expect(startsAsCdxml('<?xml version="1.0"?><!-- made elsewhere --><!DOCTYPE CDXML SYSTEM "x.dtd"><CDXML>')).toBe(true);
    expect(startsAsCdxml('<?xml version="1.0"?>\n<?xml-stylesheet href="a"?>\n<!DOCTYPE CDXML>\n<!-- a -->\n<CDXML BondLength="14.4">')).toBe(true);
    expect(startsAsCdxml('  <CDXML/>')).toBe(true);
    expect(startsAsCdxml('<?xml version="1.0"?><svg/>')).toBe(false);
    expect(startsAsCdxml('<!-- never closed <CDXML>')).toBe(false);
    expect(startsAsCdxml('<CDXMLX>')).toBe(false);
    // the root is found after a comment that mentions <CDXML itself
    const t = '<?xml version="1.0"?><!-- was <CDXML BondLength="10"> --><CDXML>';
    expect(cdxmlRootAt(t)).toBe(t.lastIndexOf('<CDXML'));
  });
});

describe('a ChemDraw text edit on a label with sub- and superscripts', () => {
  it('takes the whole mark when the change runs into or out of it', () => {
    expect(remark('σ_{2s}', 'σ2s', 'π2p')).toBe('π2p');
    expect(remark('H_{2}O', 'H2O', 'CO')).toBe('CO');
    // a change inside the mark keeps it, and letters added after it go after it
    expect(remark('H_{2}O', 'H2O', 'H3O')).toBe('H_{3}O');
    expect(remark('Li_{2}', 'Li2', 'Li2+')).toBe('Li_{2}+');
    // a change that starts or ends inside a mark keeps the letters the mark held
    expect(remark('H_{23}', 'H23', 'C3')).toBe('C3');
    expect(remark('a_{bc}d', 'abcd', 'abY')).toBe('abY');
    expect(remark('σ_{2s}x', 'σ2sx', 'σ2py')).toBe('σ2py');
  });
});

