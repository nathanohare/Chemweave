// Readers that break the hostile-input rule on purpose, to show tests/hostile-input.ts catches each way.
export const fine = (t: string): number => t.length;
export const refuses = (t: string): number => { if (!t.startsWith('ok')) throw new Error('not a file Chemweave reads'); return 1; };
export const crashes = (t: string): number => (t ? (null as unknown as { x: number }).x : 0);
export const hangsOnBig = (t: string): number => { if (t.length > 100_000) for (;;) { /* hang */ } return 0; };
export const deepRecursion = (t: string): number => { const f = (n: number): number => (n ? 1 + f(n - 1) : 0); return t.length > 1000 ? f(1e7) : 0; };
export const slow = (t: string): number => { if (t.length > 100_000) { const end = Date.now() + 1700; while (Date.now() < end) { /* slow */ } } return 0; };
export const rejects = async (t: string): Promise<number> => (t ? (null as unknown as { x: number }).x : 0);
