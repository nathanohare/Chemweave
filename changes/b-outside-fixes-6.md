Fixed: Slides: a table with a link to another slide in a cell keeps its formatting when the PowerPoint file is reopened, also in a file saved by an earlier version.
Fixed: Copy and paste: pasted HTML numbered lists whose items are wrapped in paragraphs begin again at 1 or at their own number.
Fixed: Copy and paste: a pasted HTML numbered list that follows a list ending in a nested bullet begins again at 1.
Fixed: Copy and paste: text nested very deeply in pasted HTML no longer pastes style or script text.
Fixed: Copy and paste: text nested very deeply in pasted HTML keeps its line breaks and leaves out Word's list markers.
Fixed: Document: Delete in the Bookmark dialog now removes a bookmark inside a text box or note.
Fixed: Document: Cross-reference and Field find bookmarks in text boxes, notes and tables, and a cross-reference to one shows the words of the marked paragraph.
Fixed: Document: links to bookmarks in text boxes, notes and tables are found faster.
Fixed: Document: a Word file whose settings part is damaged says its editing restriction was lost when it had one.
Fixed: Document: a Word file with a damaged custom properties part opens instead of failing.
Fixed: Document: a link edited in Word in the notes of a drawn table is kept when the notes begin with a blank line or hold a text box.
Fixed: Document: the page count in a header or footer text box or in a table inside a table cell is saved in Word files.
Fixed: Document: a bookmark on a table is written once in a Word file when a form field of the same name is in a table inside its cells.
Fixed: Document: opening an RTF file keeps the text after a column break or a page break in a table cell.
Fixed: Document: opening an RTF file keeps a section break after a stray table mark, and the cells before a section break in a row.
Fixed: Files: a password-protected old Word or Excel file with a wrong file name says it has a password, whatever the name says it is.
Fixed: Files: Find Structure in Files says a password-protected file has a password.
Fixed: Files: the OpenDocument readers say a password-protected file has a password.
Fixed: Document: a very deeply nested OpenDocument text keeps drawn shape text out of the body.
Fixed: Document: OpenDocument text and spreadsheets say when their styles part is damaged.
Fixed: Document: links inside very deeply nested OpenDocument text are kept.
Fixed: Document: the page count in an OpenDocument table title or notes is saved correctly.
Fixed: Files: a web or e-mail link containing a broken or control character is saved the same way in Word, PowerPoint, Excel and RTF files, so a drawn table is not taken as edited when reopened.
Fixed: SI Project: the Word snapshot of one project file is no longer overwritten by the snapshot of another project file whose name comes out the same, whatever characters the name has.
Fixed: Slides: a group is still saved as a group when the only animated picture in it, or the picture that triggers an animation, could not be saved.
Under the hood: the check for a password on an Office file no longer copies the file's contents each time it is opened.
Under the hood: a test that a Word file is saved when a text box or table holds a very large number of objects.
