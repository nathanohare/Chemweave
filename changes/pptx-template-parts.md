Fixed: Slides: a PowerPoint deck saved here keeps all of its template's layouts, also the ones no slide uses (Section Header, Comparison and the rest), so they are still in PowerPoint's New Slide list, and they are now in New Slide here too.
Fixed: Slides: an empty notes page on a slide from PowerPoint is kept when the deck is saved.
Fixed: Slides: ChemDraw objects in a PowerPoint deck keep their place in the file when it is saved, and an object two slides share (as on a duplicated slide) is saved once, not twice.
Under the hood: the real-file check lists the few parts of an Office file a save leaves out on purpose, each with its reason: PowerPoint's co-authoring history, which is out of date once the deck is changed here and which PowerPoint starts again.
