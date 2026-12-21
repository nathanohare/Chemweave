Fixed: Pictures (EMF): solid colored rectangles that Windows programs draw as text without letters are no longer missing.
Fixed: Export: hyphens in EPS pictures (tert-butyl) are hyphens again, not long minus signs that push the letters after them.
Fixed: Export: radial gradients, shaded ovals and gradients across an oval look in SVG, EMF, PDF and EPS pictures as they do on screen.
Fixed: Export: a hollow shape or icon with a gradient fill keeps its hole empty in SVG, EMF, PDF and EPS pictures.
Fixed: Slides: long text without spaces (Chinese, Japanese, a long web address) in a slide's notes wraps on printed Notes Pages instead of running off the page.
Fixed: Pictures (EMF+): a metafile inside another picture fills its place instead of being drawn too small in its corner.
Fixed: Pictures (EMF): when a picture shows only part of a bitmap, it is the right part, not the one at the other end.
Fixed: Pictures (EMF): a picture with a description in its header is no longer blank or the wrong scale.
Fixed: Pictures (EMF): text kept in Windows' short and multiple text records is no longer missing.
Fixed: Export: the shadow of a turned or flipped picture falls down and to the right in SVG, EMF and PDF pictures, as on screen.
Fixed: Export: open arrowheads and other sharp corners are no longer cut off flat in SVG files and in print.
Fixed: Export: a control character in a text (as text copied from a PDF can hold) no longer makes the whole SVG file unreadable, nor a printed notes page, a crystal structure picture, a Marvin or CML file or a table style in Word.
Fixed: Command line: an accent that no bundled font has, such as the arrow over a vector's letter, is named in the note about missing characters, not drawn as an empty box without a word.
Fixed: Command line: Hebrew and Arabic in a drawing's PNG picture read in the right order; their letters came out back to front.
Fixed: Command line: right-to-left text in a Windows metafile picture starts where it should and keeps its numbers and Latin words in place.
Fixed: Command line: a text whose letters come from several fonts (Arabic beside a number, "office" or "Ō" beside an arrow or a Greek letter) is drawn in PNG pictures; the whole text was missing.
Fixed: Export: where two bonds meet at a very sharp angle, the corner in PDF, EPS and EMF pictures is cut off as on screen instead of ending in a long spike.
Fixed: Pictures (EMF+): a small file of metafiles one inside another no longer grows into a huge picture; what lies more than three deep is left out.
Fixed: Slides: very long notes no longer hold up printing Notes Pages.
