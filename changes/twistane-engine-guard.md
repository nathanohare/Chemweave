Fixed: Canvas: the Twistane template draws twistane; before, it drew protoadamantane.
Fixed: Files: a molfile whose counts claim far more atoms than it holds no longer makes Chemweave reserve memory for all of them before working on it.
Fixed: Canvas: Clean Up on a drawing of many thousands of small pieces no longer pauses while it checks for large rings.
Fixed: Canvas: a large ring in a V3000 molfile whose atom numbers skip, or whose atom lines run on over two lines, is found, so Clean Up doesn't stall laying it out.
