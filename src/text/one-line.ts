/**
 * Text of several lines on one: each line break, with the spaces round it and any empty lines, as one space. (Line by line, not with
 * a pattern such as \s*\n\s*, which tries again from each space of a long run and stalls on a cell of 80,000 of them.)
 */
export function onOneLine(text: string): string {
  const lines = text.split('\n');
  if (lines.length < 2) return text;
  return [lines[0].trimEnd(), ...lines.slice(1, -1).map((l) => l.trim()).filter((l) => l), lines[lines.length - 1].trimStart()].join(' ');
}
