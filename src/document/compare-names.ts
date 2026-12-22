// Review ▸ Compare and Combine: the names of the new document, and the one status line they end with.

/** A document's name without its extension (any document type that opens in Document mode), for the tab named after it: showDocument adds .docx. */
export function documentStem(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot < 0 || !['docx', 'docm', 'dotx', 'dotm', 'rtf', 'odt', 'doc'].includes(name.slice(dot + 1).toLowerCase())) return name;
  // (a file named only by its extension has no name of its own to show)
  return dot === 0 ? 'Document' : name.slice(0, dot);
}

/** The name of the new document after Compare or Combine: from the file's own name (`file`), not the tab's label, which has a window's number after it when the document is open in more than one window. */
export function compareTitle(combine: boolean, a: { name: string; file?: string }, b: { name: string; file?: string }): string {
  return combine ? `Combined ${documentStem(a.file ?? a.name)}` : `Compared ${documentStem(b.file ?? b.name)}`;
}

/** The status line after a comparison: the result, then what reading each chosen file had to say (pictures it left out, and the like), so neither hides the other. */
export function compareMessage(changes: number, readNotes: { name: string; warnings?: string[] }[]): string {
  const notes = readNotes.filter((d) => d.warnings?.length).map((d) => `${d.name}: ${d.warnings!.join(' ')}`);
  // (when reading a file left something out, the documents are not said to be the same: only that nothing was found in what was read)
  const result = changes ? `${changes} change${changes === 1 ? '' : 's'} found. Go through them with Review ▸ Next, Accept and Reject.`
    : notes.length ? 'No changes found in what could be read of the documents.' : 'The documents read the same: no changes found.';
  return notes.length ? `${result} ${notes.join(' ')}` : result;
}

/** Said after Combine when both copies list a reference under different titles, as a list of references isn't tracked: which was kept. */
export function titlesKeptMessage(titles: string[]): string {
  if (!titles.length) return '';
  const shown = titles.slice(0, 2).map((x) => `“${x.length > 60 ? `${x.slice(0, 58)}…` : x}”`).join(', ');
  return `Reference titles differ between the two documents. The original ${titles.length === 1 ? 'title was' : 'titles were'} kept: ${shown}${titles.length > 2 ? ` and ${titles.length - 2} more` : ''}.`;
}

/** The status line after Compare for slides: the file named once; when its reading left something out, the slides are not said to be the same. */
export function slideCompareMessage(changes: number, name: string, readNotes: string[]): string {
  const result = changes ? `${changes} change${changes === 1 ? '' : 's'} from ${name} to review.`
    : readNotes.length ? `No changes found in what could be read of ${name}.` : `${name} has the same slides as this deck.`;
  return readNotes.length ? `${result} ${readNotes.join(' ')}` : result;
}
