Fixed: Document: a Word file whose section starts its page numbers at a huge number opens as before; page, footnote and endnote numbers past what Roman numerals, letters or symbols can show are written in digits.
Fixed: SI Project: a heading count past 3,999 in Roman numerals, or one that is not a number, is written in digits instead of stopping the program.
Fixed: Files: a CML atom with a very long element name, or a ChemDraw file with a very long font name, opens quickly: the label and the font name are cut to a sensible length.
Fixed: Document: typing or pasting an equation with thousands of braces, brackets, scripts or accents inside one another no longer stops it from showing; the deepest levels show as their plain text.
Fixed: SI Project: importing a Word file whose styles are based on one another in a chain thousands long no longer fails.
Fixed: Command line: a Word, PowerPoint or ChemDraw file with parts nested more than 2,000 levels deep is refused at once instead of taking many seconds to open; `--max-nesting` sets another limit, up to the app's 5,000.
Fixed: SI Project and Knowledge Base: IR, ee, HRMS and citation text, reagent lists, manuscript table cells and vapor pressures with long runs of spaces are read at once instead of taking seconds or minutes.
Fixed: Canvas and Copy and paste: step lists under a reaction arrow, stereo descriptors, and pasted text and tables with long runs of spaces or line breaks are read at once instead of taking seconds.
Under the hood: checks that no file gains an end-anchored trim pattern, or a list spread into push in the readers and writers, and a test that the mzML and mzXML readers unpack every array of a file out of one budget.
