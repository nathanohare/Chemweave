// What to say when the chemistry engine can't answer a command: why it failed, once it has failed
// for good (its own words, which say to restart Chemweave), or else that it is still loading.

/**
 * The message for a command that needs the chemistry engine when it isn't ready. `retry` is what
 * to do while it loads, after a semicolon (' try again in a moment' unless given; '' for none).
 */
export function engineDownText(engine: { readonly ready: boolean; readonly error?: string }, retry = ' try again in a moment'): string {
  return engine.error && !engine.ready ? engine.error : `The chemistry engine is still loading${retry ? `;${retry}` : ''}.`;
}
