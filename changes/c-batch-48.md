Fixed: SI Project: a section's text, a general procedure or a front-matter text that could not be read is no longer written over by a later change, as a compound's text already was.
Fixed: SI Project: a text field keyed CLOCK$ made by an earlier version keeps its CLOCK$.txt file instead of starting an empty CLOCK$_.txt.
Fixed: SI Project: a project file holding both "project.json" and "./project.json" opens with the plain "project.json" as the project file, in the desktop app and the web version.
Fixed: SI Project: a file whose 255-character name ends in a space or a dot is unpacked with "_" at the end instead of being cut back to the space or dot, in the desktop app and the web version.
