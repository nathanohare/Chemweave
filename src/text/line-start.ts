// Where the line a caret is on begins, in a text with "\n" between lines.

/** The offset where the line that `at` is on starts (0 for the first line). */
export function lineStart(text: string, at: number): number {
  // (lastIndexOf takes a negative start as 0, so a caret at the very start would find a newline at 0 and be taken for the second line)
  return at <= 0 ? 0 : text.lastIndexOf('\n', at - 1) + 1;
}
