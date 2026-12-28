export function deepEqual(x: unknown, y: unknown): boolean {
  if (x === y) return true;
  if (typeof x !== 'object' || typeof y !== 'object' || !x || !y) return false;
  if (Array.isArray(x) !== Array.isArray(y)) return false;
  const kx = Object.keys(x).filter((k) => (x as any)[k] !== undefined), ky = Object.keys(y).filter((k) => (y as any)[k] !== undefined);
  if (kx.length !== ky.length) return false;
  return kx.every((k) => deepEqual((x as any)[k], (y as any)[k]));
}

/** Whether two objects say the same, apart from the settings named in `skip`. */
export function sameExcept(a: object, b: object, skip: string[]): boolean {
  // (which group a thing is in is written by writeGroups, as the file's group elements)
  // (and its name with the object's other settings: cdxml-more's tag)
  const ka = Object.keys(a).filter((k) => k !== 'grp' && k !== 'grpName' && !skip.includes(k) && (a as any)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => k !== 'grp' && k !== 'grpName' && !skip.includes(k) && (b as any)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!deepEqual((a as any)[k], (b as any)[k])) return false;
  return true;
}
