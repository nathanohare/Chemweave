Fixed: Document: an OpenDocument text (.odt) table with more than 5,000 rows opens whole; only a table past a million cells is cut short, and the app says so.
Fixed: Files: a small damaged or hostile Office file whose parts point many times at the same stored data is refused before it is unpacked, instead of filling memory.
Fixed: Document: a Word 97 (.doc) file no longer reads a formatting setting from the bytes past the end of its run's settings.
Fixed: Document: a page break right after a table in a Word 97 (.doc) or RTF file goes before the next paragraph, not before the table.
Fixed: Document: text deleted with Track Changes inside a cross-reference or form field in Word is no longer added to the text it shows.
Fixed: Document: a table drawn here keeps its cell shading in Word, and shading taken off in Word is taken off here when the file is opened again.
Fixed: Document: a watermark in a Word header whose first paragraph holds a text box goes in the header paragraph itself, not inside the text box.
Fixed: Document: OpenDocument styles of different kinds with the same name (a paragraph style and a character style) no longer replace each other.
Fixed: Document: an OpenDocument list numbered by its paragraphs' style opens as a numbered list, not a bulleted one.
Fixed: Document: saving as OpenDocument text with a picture of a kind it can't hold (such as WebP) leaves the picture out and says so, instead of leaving it out silently.
Fixed: Document: text and highlight colors are written safely into OpenDocument files.
Fixed: Files: a file packaged in a Word or PowerPoint object whose icon caption has no file type is named by its file name, so it opens in the right program.
Fixed: Files: an embedded object whose packaged file is damaged is still opened from its other parts when it can be.
Fixed: Slides: in PowerPoint comments, a reply to a reply stays under its comment.
Fixed: Slides: a PowerPoint comment with an @mention keeps its bold, italic and other text looks.
Fixed: Slides: a change made here to the number of columns of a text box from PowerPoint is saved back to PowerPoint.
Fixed: Slides: a first-line indent set in PowerPoint without a left indent is kept when the slide is saved again.
Fixed: Slides: numbered lists saved to PowerPoint renumber there when an item is added or removed, instead of keeping the old numbers.
Fixed: Files: an embedded object's file type is checked before it is written into a saved Word or PowerPoint file.
Fixed: Document: a Chem4Word structure copied in Word and changed here no longer shows the old structure in Chem4Word.
Fixed: Files: File ▸ Export ▸ Export Picture…, File ▸ Export ▸ Batch Convert… and Copy as SVG put only the shown part of a cropped picture in an SVG, not the whole picture.
Changed: Copy and paste: pasting a structure (a drawing, a SMILES string or a molfile, also into a Smart Scheme species box) or putting one in with the split view's Insert asks, when its AND (&) or OR stereo group number is already used in the drawing, whether to renumber its group or keep the same number.
