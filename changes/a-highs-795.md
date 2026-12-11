Fixed: Files: WebP pictures in a PowerPoint deck are kept when the deck is saved, instead of being dropped without a word.
Fixed: Canvas: the cis-1,2-bis(diphenylphosphino)ethylene (cis-dppen) ligand is drawn cis, so it no longer reads as the trans compound before Clean Up and the cis one after.
Fixed: Canvas: the Tebbe reagent template placed mirrored, flipped keeping its configuration or turned over is still read as the Tebbe reagent, instead of a structure the chemistry engine can't read.
Fixed: Canvas: templates of fused and bridged rings drawn in perspective (cis-bicyclo[3.3.0]octane, cis-perhydroazulene, camphor) now give their ring fusions and stereocenters as their 3-D shape shows them, as the decalin chairs already did.
Fixed: Desktop app (Windows): a Chemweave drawing in Word or PowerPoint answers while the other program is busy with a dialog, instead of waiting a full minute and failing, and its old-style metafile picture is made reliably.
Under the hood: a check that every cis or trans ligand in the Ligand Library is drawn with the geometry its structure has.
