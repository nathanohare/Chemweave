export const SHEETS: string[];
export interface CssRule { line: number; media: string[]; selectors: string[]; decls: { prop: string; value: string; important: boolean }[] }
export function overlaps(earlier: string, later: string): boolean;
export function rulesOf(css: string): CssRule[];
export function orderProblems(css: string, name?: string): string[];
export function cssOf(source: string, file: string): string;
export function checkFiles(files?: string[], root?: string): string[];
