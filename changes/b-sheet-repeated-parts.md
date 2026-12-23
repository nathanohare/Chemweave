Fixed: Spreadsheet: opening a damaged Excel workbook that uses one large sheet, drawing, table, PivotTable or list of notes in a great many places takes much less memory and time. Past a limit the repeats are left out, with a message.
Fixed: Spreadsheet: a picture shown in many places of an Excel workbook, or an embedded file that several objects share, is held in memory once and saved in the file once, so such workbooks open faster and stay small.
Changed: Spreadsheet: a workbook with many PivotTables that share the same records opens faster.
Fixed: Spreadsheet: a small damaged Excel workbook that links or hides millions of cells no longer fills the memory: a workbook keeps a million linked cells and two whole sheets of rows hidden by default, and a message says when there were more.
