Fixed: Files: a color read from a file is used only when it is written as CSS writes colors; other text in its place is left out, as an unreadable color already was.
Fixed: Canvas: File ▸ Check Figure for Journal reads colors written with percentages, hsl() or a color name correctly when it judges whether a figure is in color.
Fixed: Documents: a link whose address starts with a character that shows as nothing is judged by the address after it, so a link to another program's address is not kept or followed.
Fixed: SI Project: a build or snapshots folder named with capital letters (as Windows or macOS may keep it) is left out of snapshots and of the saved project file, as it is in lower case.
Fixed: SI Project: undoing a change that wrote over a linked file no longer moves the link away.
