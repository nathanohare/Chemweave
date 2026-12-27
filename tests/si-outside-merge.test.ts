// What two programs changed in one file of an SI project, put together (src/si/outside-change.ts).
import { describe, expect, it } from 'vitest';
import { mergeTrees, orderOf, takeOutside } from '../src/si/outside-change';
import { parsePyJson } from '../src/si/pyjson';

type Json = Record<string, unknown>;

describe('values changed on both sides', () => {
  it('puts single values together, by their names and IDs, as they are written', () => {
    const base = parsePyJson('{"a": 1, "b": {"c": 5.0, "d": 1}, "l": [1, 2]}'), mine = parsePyJson('{"a": 2, "b": {"c": 5.0, "d": 1}, "l": [1, 2]}'), theirs = parsePyJson('{"a": 1, "b": {"c": 6.0}, "l": [1, 3], "n": true}');
    expect(takeOutside(base, mine, theirs)).toEqual({ clashes: [], took: true });
    expect(mine).toEqual({ a: 2, b: { c: 6 }, l: [1, 3], n: true });
    const names = (b: unknown, m: unknown, t: unknown): string[] => takeOutside(b, m, t).clashes.map((x) => x.name);
    expect(names({ l: [1] }, { l: [1, 2] }, { l: [1, 3] })).toEqual(['l']);
    expect(names([{ id: 'x', t: 1 }], [], [{ id: 'x', t: 2 }])).toEqual(['x']);
    // (names in another order, and an entry with no ID, are told for what they are)
    expect(names({ l: [{ a: 1, b: 2 }] }, { l: [] }, { l: [{ b: 2, a: 1 }] })).toEqual([]);
    expect(names({ l: [{ id: 'a' }] }, { l: [{ id: 'a' }, { id: 'b' }] }, { l: [{ id: 'a' }, { t: 1 }] })).toEqual(['l']);
    // (a name every object has is a name like any other)
    const odd = parsePyJson('{"__proto__": {"x": 1}}') as object, own: Json = {};
    takeOutside({}, own, odd);
    expect([Object.hasOwn(own, '__proto__'), (own as { x?: unknown }).x]).toEqual([true, undefined]);
  });

  it('puts orders and trees of sections together, losing none', () => {
    expect(orderOf(['a', 'b', 'c'], ['a', 'b', 'x', 'c'], ['c', 'a', 'b', 'y'])).toEqual(['c', 'a', 'b', 'x', 'y']);
    expect(orderOf(['a', 'b', 'c'], ['a', 'c'], ['a', 'n', 'b', 'c'])).toEqual(['a', 'n', 'c']);
    expect(orderOf(['a', 'b', 'c'], ['b', 'a', 'c'], ['a', 'c', 'b'])).toBeNull();
    const t = (...l: (string | [string, ...string[]])[]): Json[] => l.map((x) => (typeof x === 'string' ? { id: x } : { id: x[0], children: x.slice(1).map((id) => ({ id })) }));
    expect(mergeTrees(t('a', 'b', 'c'), t('a', ['b', 'c']), t('c', 'a', 'b', 'n'))).toEqual(t('a', ['b', 'c'], 'n'));
    expect(mergeTrees(t('a', 'b', 'c'), t('a', 'c'), t('a', 'b', 'c', 'n'))).toEqual(t('a', 'c', 'n'));
    // (each put under the other)
    expect(JSON.stringify(mergeTrees(t('a', 'b'), t(['a', 'b']), t(['b', 'a']))).match(/"id"/g)).toHaveLength(2);
  });
});
