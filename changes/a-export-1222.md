Fixed: SI Project, web version: the page keeps answering while a large project is saved or its recovery copy is made.
Fixed: SI Project: a compound's Spectra page shows the first spectrum as soon as it is read and adds the rest as they come, instead of staying blank until every PDF is drawn.
Fixed: Animate Reaction, Whole Scheme: a reagent that comes in for the next step (A → B, then B + C → D) no longer has its bonds colored as formed by the step before.
Fixed: Files: dropping, pasting or opening a large PDF no longer freezes the window while Chemweave looks for a drawing inside it.
Fixed: Document: a chart flipped with Flip Horizontal or Flip Vertical is flipped in a PDF and on paper too, as on screen.
Fixed: Slides: exporting or printing no longer waits for pictures on slide layouts that aren't used.
Fixed: Files: small raised and lowered characters such as ₂ and ⁺ typed in a chart or text come out small in an EPS file, and in a PDF that uses the standard fonts, instead of as "?".
Fixed: Pictures: a stretched picture cut to a shape (Crop to Shape) is cut at the proportions it is shown at, so round corners and round ends match the outline.
Fixed: File ▸ Export ▸ Export Picture as EMF or EPS leaves out a picture whose effects could not be worked in and says so, as SVG does, instead of writing the whole picture.
Fixed: Copy and paste, web version: copying a drawing while a picture with effects is still loading waits for it, instead of copying a gray box.
Fixed: Pictures: a shape filled with a picture is waited for before copying or exporting, and Copy as SVG says when the picture had to be left out.
Fixed: Batch Convert: a drawing whose pictures could not be read is reported, instead of being saved as an empty SVG file.
Fixed: File ▸ Export ▸ Export PDF and the Print screen say when a picture was left out because its effects could not be worked in, not only cropped ones, and count one on a slide layout or in a page header once.
Fixed: Document: Copy as SVG of a flipped picture gives it flipped, as on the page.
Fixed: File ▸ Export ▸ Export PDF: a font that stands in for two others is put in the file once, so such files are smaller.
Fixed: Pictures: when the browser can't make a picture (one too large for it), a slide zoom, a cover page or a picture with effects is left without one and tried again, instead of keeping a broken picture, and no empty picture is sent to an AI model.
Fixed: Files: an SVG picture is placed at its right size when a comment before its contents mentions another SVG or is very long, or its title or label holds a ">".
Fixed: Pictures: a drawing or equation whose text holds a control character (as text copied from some programs does) shows again instead of a missing picture, and an SVG file exported or copied from it opens.
Fixed: Help ▸ Check for Updates: a newer version found while an update downloads is said on that update's card, and can be had from there if the download fails.
Fixed: Templates: a label in your own templates is read as it is typed when the structure saved with it can't be read (a branch left open, say), such as in a settings file edited by hand.
Fixed: Document, Styles pane: after Home ▸ Clear Formatting takes a character style off, Delete and Modify no longer act on that style.
Fixed: Export: every kind of bracket in Hebrew and Arabic text faces the right way in pictures and PDFs.
Fixed: Files: a part of an Office file whose name has accented letters written in escaped form (such as %C3%A9) keeps its type when the file is saved again.
Fixed: Copy and paste: copying a drawing right after opening it waits for its photos and other pictures, instead of copying a gray box in their place.
Fixed: SI Project: the window keeps answering while a snapshot of a large project is saved.
Changed: Canvas: aromatic rings of thousands of atoms with many ring nitrogens are drawn and checked much faster.
Under the hood: The Office samplers fail when an item marked as lost on saving is kept after all; twelve such items are now checked as kept.
Under the hood: Pictures are read only from the data stored in a file, and more of the places that make a picture from a canvas go through one check.
