// Ids read from a file: new ones are counted on from the largest.

/** The next id to give once `id` was read from a file. A damaged file's 1e308 would leave every new one the same, and one near 2^53 those made after a few more: they don't count. */
export const idAfter = (next: number, id: number): number => (id >= next && Number.isInteger(id) && id < 2 ** 52 ? id + 1 : next);
