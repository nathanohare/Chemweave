// The number a text ends in ("S12", "Entry 9", "image3"). As a pattern, ^(.*?)(\d+)$, finding it takes
// time that grows with the square of a long run of digits that something else follows; read from the
// end it is one pass.

/** A text and the digits it ends in, apart: "S12" → ["S", "12"], "Notes" → ["Notes", ""]. */
export function splitDigits(text: string): [head: string, digits: string] {
  let i = text.length;
  while (i > 0 && text[i - 1] >= '0' && text[i - 1] <= '9') i--;
  return [text.slice(0, i), text.slice(i)];
}
