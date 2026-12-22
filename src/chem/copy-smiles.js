// Copy as SMILES, apart from the window: what to copy, or what to say, when the chemistry engine
// answers, refuses (a structure too deep for it rejects the call with its reason) or is asked
// again for the loose form.
const reason = (e) => (e instanceof Error ? e.message : String(e));
/** The SMILES to copy for a molfile, or the message to show. */
export async function smilesToCopy(molblock, steps) {
    let smiles;
    try {
        smiles = await steps.toSmiles(molblock);
    }
    catch (e) {
        // (a structure the engine refuses: its own reason is shown, not a generic "an error occurred")
        return steps.left() ? null : { say: `Not copied: ${reason(e)}`, ms: 10000 };
    }
    if (steps.left())
        return null;
    if (smiles)
        return { smiles };
    // most often an atom with too many bonds: say which, and offer the SMILES as drawn
    const bad = steps.problem();
    if (!bad)
        return { say: steps.whyNot, ms: 3500 };
    let loose;
    try {
        loose = await steps.toSmiles(molblock, true);
    }
    catch (e) {
        return steps.left() ? null : { say: `Not copied: ${reason(e)}`, ms: 10000 };
    }
    if (steps.left())
        return null;
    if (!loose)
        return { say: `Not copied: ${bad.join(' ')}`, ms: 8000 };
    const go = await steps.confirmLoose(bad.join(' '));
    if (!go || steps.left())
        return null;
    return { smiles: loose };
}
