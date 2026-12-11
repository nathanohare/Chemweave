// The status message for Fixed Lengths and Fixed Angles (Canvas), with the angle increment chosen
// in Settings ▸ Structure Drawing.

/** What Fixed Lengths or Fixed Angles now does, said when it is turned on or off; `step` is the bond snap angle increment in degrees. */
export function fixedOptionText(key: 'fixedLength' | 'fixedAngles', on: boolean, step: number): string {
  if (key === 'fixedLength') return on ? 'Fixed bond lengths on: new bonds are the standard length (hold Alt to drag any length).' : 'Fixed bond lengths off: new bonds are as long as you drag them.';
  return on ? `Fixed angles on: new bonds point in ${step}° steps (hold Alt or Space for any angle).` : 'Fixed angles off: hold Shift to snap dragged bonds to the selected angle increment.';
}
