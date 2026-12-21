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
Fixed: Export: a control character in a text (as text copied from a PDF can hold) no longer makes the whole SVG file unreadable.
Fixed: Command line: an accent that no bundled font has, such as the arrow over a vector's letter, is named in the note about missing characters, not drawn as an empty box without a word.
Fixed: Command line: Hebrew and Arabic in a drawing's PNG picture read in the right order; their letters came out back to front.
Fixed: Command line: right-to-left text in a Windows metafile picture starts where it should and keeps its numbers and Latin words in place.
