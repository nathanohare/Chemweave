// Small text readers that took the place of slow patterns (batch 1546): the digits and the charge a
// text ends in, and the part of a name in the name reader's message.
import { describe, expect, it } from 'vitest';
import { chargeAtEnd } from '../src/chem/formula';
import { unreadPart } from '../src/chem/name-error';
import { splitDigits } from '../src/text/digits';

describe('the end of a text', () => {
  it('its digits', () => {
    expect(splitDigits('S12')).toEqual(['S', '12']);
    expect(splitDigits('007')).toEqual(['', '007']);
    expect(splitDigits('Notes')).toEqual(['Notes', '']);
  });

  it('a charge at the end', () => {
    expect(chargeAtEnd('C8H11N4O2+')).toEqual({ body: 'C8H11N4O2', size: '', sign: '+' });
    expect(chargeAtEnd('C4H12N2 2+')).toEqual({ body: 'C4H12N2', size: '2', sign: '+' });
    expect(chargeAtEnd('SO4 2−')).toEqual({ body: 'SO4', size: '2', sign: '−' });
    expect(chargeAtEnd('C6H6')).toBeNull();
  });

  it('the part of a name the name reader stopped at', () => {
    const name = '2-foobaracetic acid';
    expect(unreadPart(name, `${name} is unparsable due to the following section of the name: foobar The following was parseable: 2-`)).toBe('foobar');
    expect(unreadPart(name, `${name} was not understandable in the context it was used: foobar.`)).toBe('foobar');
    expect(unreadPart(name, 'something else went wrong')).toBeUndefined();
  });

  it('takes no time to speak of after a very long run of one character', () => {
    const spaces = ' '.repeat(100_000), t = performance.now();
    chargeAtEnd(`C${spaces}x+`);
    splitDigits(`${'1'.repeat(100_000)}x`);
    unreadPart('x', `not understandable in the context it was used: a${spaces}x\u2028`);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});
