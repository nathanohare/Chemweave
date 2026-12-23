// The farthest from the page that an opened file's drawing may be. A damaged or made-up file can put an
// atom, a text or a shape any distance away. Past about 10^15 points a place plus one square of the
// canvas is the same number, so painting the page there would never end, and long before that what is far
// off can't be drawn or found. Each reader of chemistry files brings such places in to this limit, and says so.

/** The farthest from the origin, in points, that a place is read (some 350 meters): far beyond any page. */
export const MAX_PLACE = 1e6;

/** A place no farther than `most` from the origin; one that isn't a number is left as it is. */
export const nearPlace = (v: number, most = MAX_PLACE): number => (v > most ? most : v < -most ? -most : v);

/** What opening a file with such places says. */
export const FAR_NOTE = 'extremely far from the page: moved closer, to where it can be drawn';
