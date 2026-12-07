// A reader file that fails as it loads (it reaches for a browser global), to show the harness says why nothing ran.
export const fine = (t: string): number => t.length;
export const broken = (globalThis as unknown as { window: { x: number } }).window.x;
