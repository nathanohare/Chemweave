// The smallest and largest of a list of numbers, for the readers and writers. Math.min(...list)
// passes every value as an argument, which overflows the stack past about 125,000 values (a
// spectrum's points, a big drawing's coordinates). These loop instead, and answer as Math.min and
// Math.max do: Infinity and -Infinity for an empty list, NaN when any value is NaN.
// tests/io-min-max.test.ts keeps src/io from spreading a list into Math.min or Math.max.

export function minOf(values: Iterable<number>): number {
  let m = Infinity;
  for (const v of values) {
    if (v !== v) return NaN;
    if (v < m) m = v;
  }
  return m;
}

export function maxOf(values: Iterable<number>): number {
  let m = -Infinity;
  for (const v of values) {
    if (v !== v) return NaN;
    if (v > m) m = v;
  }
  return m;
}

/**
 * Every value of `from` added to the end of `to`, as `to.push(...from)` does without passing each as
 * an argument (which overflows the stack past about 125,000 values: a file's runs, points or
 * records). tests/io-push-spread-lint.test.ts keeps src from gaining a spread into push.
 */
export function pushAll<T>(to: T[], from: Iterable<T>): T[] {
  // (a list added to itself is added once, as with the spread, not for ever)
  if (Array.isArray(from)) { const list = from as T[], n = list.length; for (let i = 0; i < n; i++) to.push(list[i]); }
  else for (const v of from) to.push(v);
  return to;
}
