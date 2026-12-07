Fixed: Canvas: Clean Up Options no longer drops a flipped layout that differs only in how a label or bond is styled, such as a bold, stacked or recolored label, a label run the other way, a colored, wider or highlighted bond, or a shown R/S label.
Fixed: Canvas: Convert to Smart Scheme takes each selected structure's compound number into the scheme, even when the number itself wasn't selected.
Fixed: Files: a Smart Scheme format with an arrow length or arrowhead length of 0 is no longer read in, and the Format box no longer accepts 0 for them.
Under the hood: Clean Up works out double-bond geometry without squaring bond lengths, so structures drawn very small or very large don't run out of number range, and its crowding check looks at every pair when its grid can't hold a drawing instead of finding nothing.
Changed: Canvas: Clean Up Options and pressing Clean Up again call the small turns "Rotated 30° left" and "Rotated 30° right" (they were "Turned 30°").
Fixed: Canvas: with several structures selected, each Clean Up choice lays them all out the same way, so a flip or rotation applies to every one of them, and each structure's own other layouts can still be picked.
Fixed: Canvas: Convert to Smart Scheme leaves a short condition with its own arrow, even when it sits just under a selected structure, and takes only text that reads like a compound number (2a, S1, B, iv), not words such as rt or THF.
Fixed: Canvas: changing a Smart Scheme's format from an older file that saved an arrowhead length of 0 gives its arrows the drawing style's arrowheads again.
