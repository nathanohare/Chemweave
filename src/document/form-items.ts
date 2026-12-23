// The items of a Drop-Down Form Field as typed one to a line in its settings window.

/**
 * The items typed (one to a line), given the items the field had: a blank line is a blank entry, as Word's list can have one, and the
 * blank lines at the end are only a typed Enter, except as many as the field already had at its end and the user left there (one
 * deleted from the end of the list is gone, and one typed into is an item, not a blank). A list with all its text taken out is empty. At most 25 items, as Word's list.
 */
export function itemsFromText(text: string, had: string[] | undefined): string[] {
  const lines = text.split('\n').map((x) => x.trim());
  const old = had ?? [];
  if (!text.trim() && old.some((x) => x.trim())) return [];
  let kept = 0;
  for (let i = old.length - 1; i >= 0 && !old[i]; i--) kept++;
  let left = 0;
  while (lines.length && !lines[lines.length - 1]) { lines.pop(); left++; }
  for (let i = 0; i < Math.min(kept, left); i++) lines.push('');
  return lines.slice(0, 25);
}
