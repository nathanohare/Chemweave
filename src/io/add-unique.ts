// Adding a name to a list of names (a paragraph's bookmarks) only when it is not there yet, in time that does not grow
// with the list: a file can name very many bookmarks in one paragraph, and a scan of the list for each is quadratic.

const seen = new WeakMap<string[], { names: Set<string>; length: number; last: string | undefined }>();

/** Add `name` at the end of `list` unless it is in it already. Only names added through here are tracked; a list that is replaced starts afresh. */
export function addUnique(list: string[], name: string): void {
  // (the set is as the list was when last seen here: a list changed another way, in its length or its last name, is read again)
  let c = seen.get(list);
  if (!c || c.length !== list.length || c.last !== list[list.length - 1]) { c = { names: new Set(list), length: list.length, last: list[list.length - 1] }; seen.set(list, c); }
  if (c.names.has(name)) return;
  c.names.add(name);
  list.push(name);
  c.length = list.length;
  c.last = name;
}
