// How a Word EQ field is read (src/io/eq-field.ts; ECMA-376 Part 1, 17.16.5). The fields are written here.

import { describe, expect, it } from 'vitest';
import { eqFieldTex, withLooks } from '../src/io/eq-field';
import { mathProblems, mathText } from '../src/document/math';

const HALF = 'EQ \\f(1,2)', half = '(1)/(2)';

describe('A Word EQ field', () => {
  it('is read, whichever switches it has', () => {
    const of = (s: string) => { const tex = eqFieldTex(s); expect(mathProblems(tex), s).toEqual({ unknown: [], braces: false }); return tex && mathText(tex); };
    expect([HALF, 'EQ \\r(3,x)', 'EQ \\r(x)', 'EQ \\b \\bc\\{ (\\r(3,x))', 'EQ \\b(\\f(a,b))', 'EQ \\b\\lc\\[(a)', 'EQ k = \\f(ln 2,t) \\* MERGEFORMAT'].map(of)).toEqual([half, '√[3](x)', '√(x)', '{√[3](x)}', '((a)/(b))', '[a', 'k = (ln 2)/(t)']);
    expect(['EQ \\a \\al \\co2 \\vs3 \\hs3(Axy,Bxy,A,B)', 'EQ \\i \\su(1,5,3)', 'EQ \\i(0,1,f(x,y))', 'EQ \\l(A,B)', 'EQ \\x\\le\\ri(x)', 'EQ \\x(5)'].map(of)).toEqual(['[Axy, Bxy; A, B]', '∑_1^5 3', '∫_0^1 f(x,y)', 'A, B', '|x|', '5']);
    // (a comma that is the decimal sign, and one that is text)
    expect(['EQ \\f(1,5;2)', 'EQ \\f(a\\,b,c)', 'EQ \\s\\up8(UB)\\s\\do8(2)'].map(of)).toEqual(['(1,5)/(2)', '(a,b)/(c)', '_2^UB']);
    // (what can't be read as one, and other fields)
    for (const no of ['EQ \\f(1)', 'EQ \\f(1,2', 'EQ \\q(1)', `EQ ${'\\r('.repeat(60)}x${')'.repeat(60)}`, `EQ \\r(${'x'.repeat(30_000)})`, 'PAGE', '']) expect(eqFieldTex(no), no.slice(0, 20)).toBe('');
  });
  it('has a comma as the decimal sign throughout where semicolons part its arguments', () => {
    const of = (s: string) => mathText(eqFieldTex(s));
    expect(['EQ \\f(1;\\b(1,5))', 'EQ \\r(\\f(1,5;2,5))', 'EQ \\b(1,5)', 'EQ \\f(f(x;y),2)'].map(of)).toEqual(['(1)/((1,5))', '√((1,5)/(2,5))', '(1,5)', '(f(x;y))/(2)']);
  });
  it('has its raised text as a superscript', () => {
    expect(withLooks('EQ \\f(1,10-3)', [{ at: 10, pos: 'up' }, { at: 12 }])).toBe('EQ \\f(1,10\\s\\up5(-3))');
  });
});
