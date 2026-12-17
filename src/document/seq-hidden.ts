// The text a hidden caption number has (a leaf module: the contents list reads it, and so do the fields, which read bookmarks, which read the contents list).

/**
 * What a caption number that Word counts but doesn't show (a SEQ field with \h, or in hidden text)
 * has as its text: a zero width space. A DocObject seq with an empty text shows the number it counts
 * to, so a number shown as nothing is this one invisible character, which still counts in its sequence.
 */
export const SEQ_HIDDEN_TEXT = '\u200b';
