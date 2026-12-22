// Text for a person to read on the command line. Names, labels and notes come from the files read,
// so what is printed is their visible text only (output for programs, --json and files, is as it is).

/** Text without control characters, its line breaks and tabs kept. */
export const plainText = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');

/** One line of text without control characters: a line break or tab in it is a space. */
export const plainLine = (s: string): string => plainText(s).replace(/[\n\t]+/g, ' ');
