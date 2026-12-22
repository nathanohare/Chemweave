Fixed: Desktop app: SI Project: a file in an SI project's folder that is a link to another file is no longer written over by a save (which replaced the link and could not be undone); the save stops with a message saying why.
Fixed: Files: a color written in a damaged way (such as an rgb() color with its parts separated partly by commas and partly by spaces) is no longer read as a color in pasted text, in Word, PowerPoint and Excel files the app writes, or in SVG, EMF, EPS and PDF pictures, so these read a color as CSS does.
Fixed: Copy and paste: pasted text whose bold, size or color is marked "!important", as some web pages mark them, keeps it.
Changed: Files: Word, PowerPoint and Excel files the app writes give a color written as any CSS color name or as hsl() its own color instead of black.
Changed: Copy and paste: pasted text keeps colors given by any CSS color name or by hsl(); pictures saved as EMF, EPS or PDF draw such colors in their own color instead of black, and SVG pictures write hsl() and see-through colors in the plain form other programs read.
Under the hood: links are trimmed of invisible characters at both ends in the same way, including characters beyond U+FFFF.
Fixed: Copy and paste: pasted text with a color that can't be read keeps the color of the text around it, as in a web browser. It turned black.
