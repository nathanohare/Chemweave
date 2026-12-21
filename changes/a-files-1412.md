Fixed: Files: a cropped picture in a drawing saved to PowerPoint or Word is cut down to the part shown in the picture Office shows, and the save says that the drawing kept in the file for editing still holds the whole picture, or that a picture could not be cut.
Fixed: Files: File ▸ Print says how many cropped pictures it has cut down to size while it works through many, rather than showing nothing until the print window opens.
Fixed: Spreadsheet: File ▸ Print of a picture cropped on one side and inset far on the other prints it where it shows, with its shape and outline, rather than leaving it out.
Fixed: Files: words Word left alone in a changed cell of a drawn table keep their small capitals, all capitals and highlight.
Fixed: Files: a closed Word freeform with more points than are read keeps its whole outline, a little simplified, rather than a straight line across the part past the limit, and the note says it was kept with less detail.
Fixed: Files: a Word shape whose own solid fill can't be read comes in with no fill, rather than white over what is behind it.
Fixed: Document: a caption number that starts again at each heading and has no number of its own from the file counts from 1 again after the heading, as shown here and when saved to Word, hidden or not; one that repeats the number before it still shows that number.
Fixed: Files: a Word group opened in a document whose other groups are numbered near the limit gets a number of its own that Word can read.
Fixed: Document: index entries and marked citations in table cells are listed in the index and the table of authorities, kept through Word and RTF files, and can be removed with References ▸ Mark Entry or Mark Citation in the cell; a citation first marked in a cell can have its long form and category changed. Those in a Word table drawn as a figure are still left out, and that is said.
Fixed: Document: Convert to Text and Convert Text to Table keep the index entries and marked citations of the text they convert.
Fixed: Files: a Word or OpenDocument text whose styles, list numbering, theme or properties are damaged opens with its text and says what was left out.
Fixed: Files: a Word 6 or Word 95 file with a password, an OpenDocument file with a password under another name, and a Supporting Information source .docx with a password say they have a password rather than giving a confusing error.
Fixed: Copy and paste: a list item of two paragraphs pasted from a web page keeps both in the one item, and the next item is numbered on.
Fixed: Files: a drawn shape inside a paragraph of an OpenDocument text no longer adds its own words to the paragraph; it is left out and said so, and the pictures and text boxes of a group of shapes are still read.
Fixed: Files: lists that mix numbers and bullets at several levels come back from Word numbered as they were shown, and from RTF too, except a bullet between two numbered items of the same level.
Fixed: Files: the pictures of a Word group with no place of its own, or none for its children, are placed where Word shows them.
Under the hood: the test that RTF files with many optional hyphens open quickly compares two sizes rather than timing one, so it no longer depends on the machine's speed.
