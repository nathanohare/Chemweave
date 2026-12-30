import { expect, it } from 'vitest';
import { chargeDigitEdits } from '../src/text/charge-digits';

it('Raise Charge Digits leaves the metal count and the bond to a bridging ligand as typed', () => {
  const raised = (t: string) => chargeDigitEdits(t, () => false).map((e) => t[e.start]).join('');
  // (no source needed: a count of metals before the hyphen, no charge)
  for (const text of ['[Fe2-μ-OH]', '[Fe2-μ-O]', '[Cu2-μ2-O]', 'Fe2-μ-OH', 'Fe2-(μ-O)', 'Fe2−µ-OH', '[Rh2-η5-C5H5]', '[Fe2-[μ-O]]', '(CpFe)2-μ-O']) expect(raised(text), text).toBe('');
  // (a charge is still one where the ion ends, before a bracket, a space or a + sign)
  for (const text of ['SO42-', '[Fe(CN)6]4-', 'Fe2+ (μ-O)', 'Fe3+', 'SO42-δ']) expect(raised(text), text).toMatch(/^\d[+\-]$/);
});
