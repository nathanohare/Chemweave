// Copy as SMILES, apart from the window: what to copy, or what to say, when the chemistry engine
// answers, refuses (a structure too deep for it rejects the call with its reason) or is asked
// again for the loose form.

export interface CopySmilesSteps {
  /** The engine's SMILES for a molfile (`loose` keeps what can't be read strictly); null when it can't be read. */
  toSmiles(molblock: string, loose?: boolean): Promise<string | null>;
  /** The warning on one of the structure's atoms, with that atom shown, or null when there is none. */
  problem(): string[] | null;
  /** Asks whether to copy the SMILES as drawn anyway. */
  confirmLoose(problem: string): Promise<boolean>;
  /** Whether another drawing is showing now (checked after every wait). */
  left(): boolean;
  /** What to say when the structure can't be read and no atom is to blame. */
  whyNot: string;
}

/** What Copy as SMILES does next: the text to copy, a message to show, or nothing (stopped or declined). */
export type CopySmilesResult = { smiles: string } | { say: string; ms: number } | null;

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The SMILES to copy for a molfile, or the message to show. */
export async function smilesToCopy(molblock: string, steps: CopySmilesSteps): Promise<CopySmilesResult> {
  let smiles: string | null;
  try {
    smiles = await steps.toSmiles(molblock);
  } catch (e) {
    // (a structure the engine refuses: its own reason is shown, not a generic "an error occurred")
    return steps.left() ? null : { say: `Not copied: ${reason(e)}`, ms: 10000 };
  }
  if (steps.left()) return null;
  if (smiles) return { smiles };
  // most often an atom with too many bonds: say which, and offer the SMILES as drawn
  const bad = steps.problem();
  if (!bad) return { say: steps.whyNot, ms: 3500 };
  let loose: string | null;
  try {
    loose = await steps.toSmiles(molblock, true);
  } catch (e) {
    return steps.left() ? null : { say: `Not copied: ${reason(e)}`, ms: 10000 };
  }
  if (steps.left()) return null;
  if (!loose) return { say: `Not copied: ${bad.join(' ')}`, ms: 8000 };
  const go = await steps.confirmLoose(bad.join(' '));
  if (!go || steps.left()) return null;
  return { smiles: loose };
}
