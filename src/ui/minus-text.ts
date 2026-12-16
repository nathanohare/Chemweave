// A negative number as people read it: with the minus sign (U+2212), not a hyphen (ui-style S27).

/** `-60` as "−60" (a number or its text). */
export function minusText(n: number | string): string {
  return String(n).replace(/^-/, '−');
}

/** A number to `digits` decimals with the minus sign; a value that rounds to zero has none ("0.00", not "−0.00"). */
export function fixedText(n: number, digits: number): string {
  const t = n.toFixed(digits);
  return Number(t) === 0 ? t.replace(/^-/, '') : minusText(t);
}

/** A number to `digits` decimals with a plain hyphen for a minus (text that is copied or drawn as typed); a value that rounds to zero has none ("0.0", not "-0.0"). */
export function plainFixed(n: number, digits: number): string {
  const t = n.toFixed(digits);
  return Number(t) === 0 ? t.replace(/^-/, '') : t;
}
