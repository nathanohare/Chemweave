Fixed: Document: two Word files that embed different parts of the same font each show their text in their own copy of it.
Fixed: Document: a drawn table with cells merged down a column saves to Word with every cell in its place, and opens with its merged cells again.
Fixed: Document: a Zotero bibliography whose settings hold & or < saves a Word file that opens.
Fixed: Document: a diagram stays a diagram after its Alt Text is changed in Word, and a structure is still known after another program saved the file without its SVG picture.
Fixed: Document: other programs' content controls in table cells, text boxes and headers and footers are kept when the Word file is saved.
Fixed: Document: deleting a Chem4Word structure also takes its chemistry out of the saved Word file.
Fixed: Document: a reference manager's bibliography in a simple Word field no longer takes in the text after it when the file is opened.
Fixed: Document: saving as OpenDocument (.odt) keeps the bibliography, one entry to a paragraph, and text boxes, with their text, size, fill and place, and they open again as text boxes; a table of contents, table of figures, index or table of authorities that can't be saved in .odt or .rtf is now named in the message on saving instead of left out without a word.
Fixed: Document: an RTF file with tracked changes opens with its deleted text as a tracked deletion and its inserted text as a tracked insertion, by their author and date, as a Word file's do, instead of the deleted text as ordinary text; an OpenDocument file's tracked deletions, which open as accepted, are now named in the message on opening.
Fixed: Document: pictures cropped in an RTF file (Word's picture cropping) or an OpenDocument file (LibreOffice's Crop) open cropped, at the size they were shown, instead of whole.
Fixed: Document: a line break (Shift+Enter) is saved in its paragraph in RTF and OpenDocument files, as in Word files, instead of starting a new paragraph (a heading with a line break was saved as two headings), and a line break in a Word 97-2003 (.doc) file opens as a line break instead of a space.
Fixed: Document: a bitmap picture in an RTF file (a device-independent bitmap) opens as a picture instead of being left out.
Fixed: Document: in a Word 97-2003 (.doc) file, paragraphs numbered by their style (List Number, numbered headings) open with their numbers, and numbered and bulleted paragraphs in table cells open as lists.
Fixed: Document: OpenDocument (.odt) lists open with each level numbered or bulleted as its list style says (a numbered list with bulleted points under it), and numbered paragraphs saved outside a list open as numbered items.
Fixed: Copy and paste: text copied to other programs keeps a line break (Shift+Enter) inside its paragraph, and a line break pasted from a web page or another program stays a line break.
Fixed: Document: saving as RTF keeps tracked insertions and deletions as tracked changes; saving as OpenDocument, which accepts them, now says so.
Fixed: Document: OpenDocument text boxes keep their border, stay in the line of text when they were in it, and those anchored to the page open instead of being left out.
