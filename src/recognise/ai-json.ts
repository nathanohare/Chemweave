// JSON in an AI model's answer, which may have words or a code block round it.

/** How many "{" with no "}" of their own are passed over before the search for objects ends. */
const MAX_OPEN = 20;

/** Each JSON object in `text`, from each "{" not inside an earlier one to its matching "}" (strings and
 * their escaped quotes skipped, so a brace in a note doesn't end it). */
export function jsonObjects(text: string): string[] {
  const found: string[] = [];
  let from = 0, open = 0;
  for (;;) { // bounded: each search starts further on
    const start = text.indexOf('{', from);
    if (start < 0) return found;
    let depth = 0, inString = false, end = -1;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (c === '\\') i++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) { end = i; break; }
    }
    if (end < 0) {
      // (a "{" never closed, in the words before the answer or a first try broken off: the next one is
      // tried, at most MAX_OPEN times, as each looks through the rest of the text)
      if (++open >= MAX_OPEN) return found;
      from = start + 1;
      continue;
    }
    found.push(text.slice(start, end + 1));
    from = end + 1;
  }
}
