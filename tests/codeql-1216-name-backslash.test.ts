// A backslash typed into a compound name in the Live Preview, beside a typed italic asterisk
// (code scanning alert on src/si/preview-edit.ts: names escape * but have no escape for \).
import { describe, expect, it } from 'vitest';
import { applyToRaw } from '../src/si/preview-edit';
import { namePlainWithPlaces, nameRuns } from '../src/si/chem-names';

/** The name typed into at printed [pa, pb), and how it then prints. */
function typeInto(raw: string, pa: number, pb: number, typed: string): { raw: string; plain: string; italic: string } {
  const out = applyToRaw(raw, namePlainWithPlaces(raw).plain, pa, pb, typed, 'name')!;
  return { raw: out, plain: namePlainWithPlaces(out).plain, italic: nameRuns(out).filter((r) => r.italic).map((r) => r.text).join('|') };
}

describe('a backslash typed into a compound name keeps its italics', () => {
  it('typed just before the end of an italic word: the italics still end there', () => {
    const got = typeInto('*tert*-butylbenzene', 4, 4, '\\');
    expect(got.plain).toBe('tert\\-butylbenzene');
    expect(got.italic).toBe('tert');
  });

  it('typed in place of a whole italic word: the empty italics go', () => {
    const got = typeInto('*tert*-butylbenzene', 0, 4, '\\');
    expect(got.raw).toBe('\\-butylbenzene');
    expect(got.plain).toBe('\\-butylbenzene');
  });

  it('a stereo asterisk later in the name still prints', () => {
    const got = typeInto('*tert*-butyl (1R*)-ester', 4, 4, '\\');
    expect(got.plain).toBe('tert\\-butyl (1R*)-ester');
    expect(got.italic).toBe('tert');
  });

  it('a backslash and an asterisk typed together both print', () => {
    const got = typeInto('*tert*-butylbenzene', 4, 4, 'a\\*');
    expect(got.plain).toBe('terta\\*-butylbenzene');
    expect(got.italic).toBe('terta\\*');
  });
});
