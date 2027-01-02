// The notes the writers (Word, PowerPoint, Excel, RTF, OpenDocument) give when a picture can't be made for the file.

/** Said when a picture can't be made for the file and is left out; the rest of the file is saved. */
export const PICTURE_LOST_NOTE = 'A picture that could not be drawn was left out.';
/** Said once when a picture went in with its effects worked in and its original could not go beside it. */
export const PICTURE_WORKED_IN_NOTE = 'A picture was saved with its sharpening or background removal worked in, without its original.';

/** Said when a drawing's picture can't be made: a light gray box stands in its place, and the drawing's chemistry is kept in the file (Word, PowerPoint). */
export const PICTURE_STANDIN_NOTE = 'A picture that could not be drawn was saved as a gray box; its chemistry is kept.';

/** The same where the file holds no chemistry (RTF, OpenDocument): only the gray box is saved. */
export const PICTURE_STANDIN_FLAT_NOTE = 'A picture that could not be drawn was saved as a gray box.';

/** Said when an embedded object's picture can't be made: a light gray box stands in for it, and the object's own data is kept, to open in its program (Word, PowerPoint). */
export const PICTURE_STANDIN_OBJECT_NOTE = "An embedded object's picture could not be drawn, so it was saved as a gray box; the object itself is kept.";

/** Said when an embedded object's own data can't be read (damaged): only the picture it shows is saved, as a plain picture (Word, PowerPoint). */
export const OBJECT_LOST_NOTE = "An embedded object's own data could not be read, so only its picture was saved; the object itself was not kept.";

/**
 * Said when a shape, line or text box is so large, or sits so far from the slide, that no length
 * PowerPoint reads could be written for it (only a damaged file has one): it is left out and the
 * rest is saved, so that the file is not one PowerPoint can't open.
 */
export const ITEM_TOO_LARGE_NOTE = 'A shape or text box too large or too far from the slide for PowerPoint was left out.';

/** Said when a removed background or sharpening can't be worked into the picture Word or PowerPoint shows: the picture is saved without it. */
export const PICTURE_EFFECTS_NOTE = 'A picture was saved without its removed background or sharpening, which could not be worked in.';

const PIVOT_LOST = ', so only its cells were saved, as values.';

/** Said when a PivotTable can't be saved as one, and why. */
export const pivotLostText = (name: string, why: string): string => `The PivotTable "${name}" ${why}${PIVOT_LOST}`;

/** Whether a note says a PivotTable was saved as plain cells (told to the person once by AutoSave too, as a picture not kept is). */
export const isPivotLostNote = (note: string): boolean => note.startsWith('The PivotTable "') && note.endsWith(PIVOT_LOST);

/** Whether a note a writer gave is one of these (the save is then told to the person once, AutoSave too, as a picture, object or other item that was not kept). */
export function isPictureNote(note: string): boolean {
  return note === PICTURE_LOST_NOTE || note === ITEM_TOO_LARGE_NOTE || note === PICTURE_WORKED_IN_NOTE || note === PICTURE_STANDIN_NOTE || note === PICTURE_STANDIN_FLAT_NOTE || note === PICTURE_STANDIN_OBJECT_NOTE || note === OBJECT_LOST_NOTE || note === PICTURE_EFFECTS_NOTE;
}
