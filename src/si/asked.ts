/** Counts what is typed, asked for, refused and brought in from the project's folder, so each is known to be before or after another. */
let clock = 0;
export const tick = (): number => ++clock;
