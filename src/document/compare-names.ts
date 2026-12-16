// Review ▸ Compare and Combine: the names of the new document, and the one status line they end with.

/** A document's name without its extension (any document type that opens in Document mode), for the tab named after it: showDocument adds .docx. */
export function documentStem(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot < 0 || !['docx', 'docm', 'dotx', 'dotm', 'rtf', 'odt', 'doc'].includes(name.slice(dot + 1).toLowerCase())) return name;
  // (a file named only by its extension has no name of its own to show)
  return dot === 0 ? 'Document' : name.slice(0, dot);
}

/** The status line after a comparison: the result, then what reading each chosen file had to say (pictures it left out, and the like), so neither hides the other. */
export function compareMessage(changes: number, readNotes: { name: string; warnings?: string[] }[]): string {
  const result = changes ? `${changes} change${changes === 1 ? '' : 's'} found. Go through them with Review ▸ Next, Accept and Reject.` : 'The documents read the same: no changes found.';
  const notes = readNotes.filter((d) => d.warnings?.length).map((d) => `${d.name}: ${d.warnings!.join(' ')}`);
  return notes.length ? `${result} ${notes.join(' ')}` : result;
}
