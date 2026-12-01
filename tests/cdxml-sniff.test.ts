// Telling CDXML text when a comment or processing instruction comes before <CDXML>, and mapping a
// ChemDraw text edit back onto a label with sub- and superscripts (coordinators #297).

import { describe, expect, it } from 'vitest';
import { startsAsCdxml } from '../src/io/cdxml-sniff';
import { remark } from '../src/io/cdxml';

describe('telling CDXML text', () => {
  it('takes a comment or processing instruction before <CDXML>', () => {
    expect(startsAsCdxml('<?xml version="1.0"?><!-- made elsewhere --><!DOCTYPE CDXML SYSTEM "x.dtd"><CDXML>')).toBe(true);
    expect(startsAsCdxml('<?xml version="1.0"?>\n<?xml-stylesheet href="a"?>\n<!DOCTYPE CDXML>\n<!-- a -->\n<CDXML BondLength="14.4">')).toBe(true);
    expect(startsAsCdxml('  <CDXML/>')).toBe(true);
    expect(startsAsCdxml('<?xml version="1.0"?><svg/>')).toBe(false);
    expect(startsAsCdxml('<!-- never closed <CDXML>')).toBe(false);
    expect(startsAsCdxml('<CDXMLX>')).toBe(false);
  });
});

describe('a ChemDraw text edit on a label with sub- and superscripts', () => {
  it('takes the whole mark when the change runs into or out of it', () => {
    expect(remark('σ_{2s}', 'σ2s', 'π2p')).toBe('π2p');
    expect(remark('H_{2}O', 'H2O', 'CO')).toBe('CO');
    // a change inside the mark keeps it, and letters added after it go after it
    expect(remark('H_{2}O', 'H2O', 'H3O')).toBe('H_{3}O');
    expect(remark('Li_{2}', 'Li2', 'Li2+')).toBe('Li_{2}+');
  });
});

