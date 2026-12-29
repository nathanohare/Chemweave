// What to say when the chemistry engine can't answer a command: why it failed, once it has failed
// for good (its own words, which say to restart Chemweave), or else that it is still loading.

/**
 * The message for a command that needs the chemistry engine when it isn't ready. `retry` is what
 * to do while it loads, after a semicolon (' try again in a moment' unless given; '' for none).
 */
export function engineDownText(engine: { readonly ready: boolean; readonly error?: string }, retry = ' try again in a moment'): string {
  return engine.error && !engine.ready ? engine.error : `The chemistry engine is still loading${retry ? `;${retry}` : ''}.`;
}

/**
 * Why Find CAS RN or Look Up on PubChem can't look up the structure picked, weighed as `whole`
 * (null when it couldn't be), or null when it can: the engine not ready (said as engineDownText
 * says it, not as a structure that can't be read), part of it undefined, a polymer, or no SMILES for it.
 */
export function lookUpProblem(engine: { readonly ready: boolean; readonly error?: string }, whole: { partial?: boolean; polymer?: boolean; smiles?: string | null } | null): string | null {
  if (!engine.ready) return engineDownText(engine);
  if (whole?.partial) return 'Part of the structure is undefined (an R group or a list of elements), so there is no one compound to look up.';
  if (whole?.polymer) return 'The structure is a polymer (a repeat group labeled n, or with a range), so there is no one compound to look up. Type a number in place of the n for a molecule of that length.';
  if (!whole?.smiles) return 'Couldn\'t read that structure to look it up.';
  return null;
}

/**
 * What the Analysis panel says while the engine can't analyze anything: why it failed, once it has
 * failed for good (it never finishes loading then); null while it is still loading, as the panel
 * fills in by itself when it is ready.
 */
export function analysisDownText(engine: { readonly ready: boolean; readonly error?: string }): string | null {
  return !engine.ready && engine.error ? engine.error : null;
}

/**
 * Put `down` in the Analysis panel's body as its only line, unless it says just that already (each
 * selection change asks again: the panel isn't redrawn, so a selection or scroll in it stays).
 * Whether it was written.
 */
export function showEngineDown(body: Element, down: string): boolean {
  const p = body.firstElementChild;
  if (body.childElementCount === 1 && p?.matches('p.warn') && p.textContent === down) return false;
  const line = body.ownerDocument.createElement('p');
  line.className = 'warn';
  line.textContent = down;
  body.replaceChildren(line);
  return true;
}
