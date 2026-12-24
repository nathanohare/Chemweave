import type { ReviewStep } from './session';

/** What takes back these entries of one's own, the last one first. */
export const undoSteps = (made: readonly string[]): ReviewStep[] => [...made].reverse().map((undo) => ({ undo }));
