Fixed: Document: a tracked paragraph end or line break (Track Changes) is saved in an RTF file as a tracked change, instead of being accepted, so a deleted paragraph can still be rejected after the file is opened again. One beside a table or a section break is still accepted.
Fixed: Document: text moved into a table cell, a footnote or a text box with Track Changes keeps its bookmarks and index entries in an RTF file, at the place where the text is after Accept All or Reject All.
Fixed: Document: a moved paragraph that was edited after it was pasted keeps its bookmark once the file is saved, opened again and its changes are accepted or rejected.
Fixed: Document: a table cell cut and pasted in front of other text with Track Changes keeps its bookmarks and index entries at one place after the file is opened again and the changes are accepted or rejected.
Fixed: Document: text moved into a header or footer with Track Changes takes its bookmark along, and bookmarks in headers and footers of RTF files are read.
Fixed: Document: accepting or rejecting two moves one change at a time leaves each bookmark in the text once.
Fixed: Document: canceling a dialog opened from a table cell, a text box or a header (such as Bookmark, Index, Go To or Page Number Format) puts the cursor back there.
Fixed: Document: a page number copied from a header or footer is the number of that page.
Fixed: Document: Find with Whole words, and marking all of an index entry, no longer take an invisible zero width no-break space as the edge of a word.
Fixed: Document: Make Compound Numbers leaves a number as typed when one of its digits is a deletion the view hides.
