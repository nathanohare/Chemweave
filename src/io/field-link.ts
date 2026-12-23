// Where a HYPERLINK field goes, read from its code the same way in every Word format (RTF, the
// old .doc and .docx): the switches in any order, each with the word it takes.

/**
 * The address and the place in it of a HYPERLINK field's code (Word's field reference, HYPERLINK:
 * the address in quotes or not, \l's place in it, \o's screen tip and \t's frame each with a word of
 * their own, \h, \m and \n with none; the general switches \*, \@ and \#, such as \* MERGEFORMAT, with
 * one that is no part of the link), or undefined for any other field or a link that goes nowhere.
 * Quoted words are kept as they are (a UNC path, "\\server\share", keeps both backslashes), except in
 * RTF (`rtf`), which doubles a backslash in the code and so reads each pair as one. A switch may have
 * its quoted word attached (\l"Results"), and words are split on any whitespace.
 */
export function hyperlinkParts(inst: string, rtf = false): { file: string; mark: string } | undefined {
  const t = inst.trim();
  if (t.slice(0, 9).toUpperCase() !== 'HYPERLINK' || /\w/.test(t[9] ?? '')) return undefined;
  const words: { text: string; quoted: boolean }[] = [];
  let i = 9;
  while (i < t.length) {
    if (/\s/.test(t[i])) { i++; continue; }
    if (t[i] === '"') {
      const end = t.indexOf('"', i + 1);
      const stop = end < 0 ? t.length : end;
      const inner = t.slice(i + 1, stop);
      words.push({ text: rtf ? inner.split('\\\\').join('\\') : inner, quoted: true });
      i = stop + 1;
    } else {
      let j = i;
      // (a switch's quoted word may follow it with no space: \l"Results"; and \* may follow a word with none, * being in no file's name)
      while (j < t.length && !/\s/.test(t[j]) && !(t[i] === '\\' && t[j] === '"') && !(j > i && t.startsWith('\\*', j))) j++;
      words.push({ text: t.slice(i, j), quoted: false });
      i = j;
    }
  }
  let file = '', mark = '';
  const isSwitch = (w: { text: string; quoted: boolean } | undefined) => !!w && !w.quoted && w.text.startsWith('\\');
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    if (isSwitch(w)) {
      const sw = w.text.slice(1).toLowerCase();
      // (another switch straight after is not this one's word)
      if (isSwitch(words[k + 1])) continue;
      // \l: a place in the file; \o, \t: tip and frame, \*, \@, \#: the result's format (each with a word of its own); \m, \n: no word
      if (sw === 'l') mark = words[++k]?.text ?? '';
      else if (['o', 't', '*', '@', '#'].includes(sw)) k++;
    } else if (!file) file = w.text;
  }
  return file || mark ? { file, mark } : undefined;
}
