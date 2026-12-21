// ChemAxon Extended SMILES and SMARTS. A comma can separate fields or
// indices, but inside coordinates and $...$ labels it belongs to the field.
export function cxFields(extras: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i <= extras.length; i++) {
    const c = extras[i];
    if (i === start && /\s/.test(c)) { start++; continue; }
    if (i === start && (c === '$' || c === '(')) {
      const end = extras.indexOf(c === '$' ? '$' : ')', i + 1);
      if (end < 0 || (c === '(' && extras.slice(i, end).includes('|'))) return [];
      i = end;
      continue;
    }
    if (c === '|') return [];
    if (i < extras.length && c !== ',') continue;
    const token = extras.slice(start, i).trim();
    if (token.startsWith('$') || token.startsWith('(')) {
      if (!token.endsWith(token[0] === '$' ? '$' : ')')) return [];
    } else if (!/^(?:[A-Za-z][A-Za-z0-9]*|&\d+|\^\d+):/.test(token)
      && !/^(?:r|rac|rel)$/.test(token) && !(out.length && /^\d/.test(token))) return [];
    out.push(token);
    start = i + 1;
  }
  return out;
}

/** Only a SMILES list allows a name after the closing bar. */
export function cxRecord(text: string, named = false): { smiles: string; extras: string; name: string } | null {
  const t = text.trim();
  if (/[\r\n]/.test(t)) return null;
  const head = /^([^\s|]+)\s+\|/.exec(t);
  const end = t.lastIndexOf('|');
  if (!head || end <= head[0].length) return null;
  const tail = t.slice(end + 1);
  if (tail && (!named || !/^\s/.test(tail))) return null;
  const extras = t.slice(head[0].length, end);
  return cxFields(extras).length ? { smiles: head[1], extras, name: tail.trim() } : null;
}
