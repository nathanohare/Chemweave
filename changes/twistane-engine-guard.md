Fixed: Canvas: the Twistane template now draws twistane (tricyclo[4.4.0.0³,⁸]decane); it drew protoadamantane before.
Fixed: Files: a molfile whose counts claim far more atoms than it holds no longer makes Chemweave set aside memory for all of them before working on it.
Fixed: Canvas: Clean Up on a file of many thousands of small pieces no longer pauses while it checks for large rings, and a large ring in a V3000 molfile whose atom numbers skip is found, so Clean Up doesn't stall laying it out.
