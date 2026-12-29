Fixed: Document: small Word files with thousands of unfinished fields, Chemical Formula pieces in one paragraph, or stray object characters beside captions no longer stop the app when they open.
Fixed: Document: a Word file that names one embedded font many times, embeds many large Word files, or shows one large Chem4Word structure many times no longer fills the memory. Past a limit, embedded files are kept but not shown, and structures come in as pictures.
Changed: Document: when the references to captions in one long paragraph would show more than two million letters together, the later ones show only the caption's own label.
Under the hood: the check for small files that take too long to open also tries unfinished fields, fonts, embedded Word files, and Chem4Word structures.
