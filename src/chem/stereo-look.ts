// How the automatic stereo labels are drawn (Settings ▸ Structure Drawing). On its own, so that reading the settings
// file needs none of the chemistry.

/** In parentheses or bare, and their size in percent of the atom labels'. */
export const stereoLook = { parens: true, size: 75 };
/** What the size of stereo labels may be set to, in percent of the atom labels'. */
export const STEREO_SIZE_MIN = 40, STEREO_SIZE_MAX = 150;

/** The automatic stereo labels' look for a command line or tool call: `labels` "parentheses" or "plain", `size` in percent; what is left out is as the app comes. Throws for anything else. */
export function setStereoLook(labels: unknown, size: unknown, names: { labels: string; size: string }): void {
  const given = (v: unknown) => v !== undefined && v !== null;
  if (given(labels) && labels !== 'parentheses' && labels !== 'plain') throw new Error(`${names.labels} must be "parentheses" or "plain", not ${JSON.stringify(labels)}.`);
  const n = given(size) ? (typeof size === 'string' && /^\d+(\.\d+)?$/.test(size) ? Number(size) : size) : 75;
  if (typeof n !== 'number' || !(n >= STEREO_SIZE_MIN && n <= STEREO_SIZE_MAX)) throw new Error(`${names.size} must be a number from ${STEREO_SIZE_MIN} to ${STEREO_SIZE_MAX}, not ${JSON.stringify(size)}.`);
  Object.assign(stereoLook, { parens: labels !== 'plain', size: n });
}
