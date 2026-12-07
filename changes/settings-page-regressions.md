Fixed: Settings: Reset Page on AI and Online turns off Live Link and clears the list of always-allowed assistants, and leaves the Assistant on or off as set in Edit ▸ Assistant.
Fixed: Settings: saving PubChem lookup or another setting on AI and Online no longer tests the AI model again, which could send a request to the service. When a model's test did not work, Apply stays available on AI and Online, so the model can be tested again without changing anything.
Fixed: Settings: changing the ruler or another setting on Canvas Page and Navigation keeps a default page set in File ▸ Page Setup, with its page count and fixed edges. It is listed as As set in File ▸ Page Setup, and choosing a paper size makes it a growing page again.
Fixed: Settings: Drawing Style keeps font size ratios to three decimals when it is opened again, so Apply no longer changes caption sizes slightly.
Fixed: Settings: after a style is picked in Drawing Style, the bond length + and − buttons scale the rest of the style from that style's bond length.
Fixed: Settings: in Drawing Style, clearing the bond length box no longer stops the style from scaling with the bond length.
Fixed: Settings: the Newman Projections previews label both stereocenters of the sample S, as its geometry gives.
Fixed: Settings: the butane energy chart preview on Newman Projections marks 240° as a maximum and 300° as a minimum.
Fixed: Settings: pressing Bold or Italic on Newman Projections turns on Apply, so the change is kept.
Fixed: Settings: the font list on Newman Projections stops watching for scrolling once it closes.
Fixed: Settings: Esc in the shortcut chooser's search box clears the search instead of closing Settings.
Fixed: Settings: Esc in the Find a setting box clears it first; a second Esc closes Settings.
Fixed: Settings: Reset Page on Structure Drawing keeps the depth shading colors and the Distribute button's choice, which are set elsewhere.
Fixed: Settings: Reset Page on Documents, Sheets and Export keeps the SI Live Preview ruler, which is switched from View ▸ Ruler.
Fixed: Settings: Reset Page no longer gives an open drawing that has no page the default page.
Fixed: Settings: applying Documents, Sheets and Export keeps a change to "Offer to make structures figures" made in File Types and Explorer Integration.
Fixed: Settings: the salt preview on Structure Drawing stays a sensible width for a style with a very long bond length.
Fixed: Canvas: pinching and dragging with two fingers zooms and moves the view again after zooming with a command, and in the Keyboard Shortcuts sandbox in Settings.
Fixed: Canvas: with Fixed Angles off, holding Shift while drawing a bond snaps it to the angle increment chosen in Settings, as Help says. The pointer hint shows it while it applies.
Changed: Canvas: a metal drawn with the hapto bond tool from the middle of a ring or π bond snaps to the angle increment, like other bonds, while Fixed Angles is on or Shift is held.
Under the hood: the check that each fix's test fails before the fix can now load tests that use the app's font files on the code before the fix.
