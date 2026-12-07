Fixed: Slides: importing a PowerPoint slide with more than one paragraph-by-paragraph animation on the same text box (such as an entrance followed by an exit) keeps all of them instead of dropping the second animation.
Fixed: Design: attached labels and captions now follow structures when a diagram re-centers them in their item boxes.
Fixed: Design: TLC plates with decimal-comma Rf values (such as 0,45) keep each spot intact when reopened in the TLC Plate dialog instead of splitting it into two spots.
Fixed: Slides: Lock Layout Items keeps tables whose cells were edited and arrows whose style or curve was edited in place instead of deleting them.
Fixed: Slides: Lock Layout Items keeps a layout table or arrow copy that was changed on the slide (a table's cell fill, border, column width or text formatting, black fill or black text included; an arrow's color, width or head size) instead of deleting it, and still takes off an untouched arrow copy with no notch in its head after the file is saved and opened again.
Fixed: Design: redrawing or clearing an energy diagram containing a multicenter complex (such as a cyclopentadienyl metal complex) cleanly replaces or removes the previous copy instead of duplicating it.
Fixed: Slides: resizing slides now scales and moves canvas keyframe spotlights along with the rest of the slide.
Fixed: Slides: hyperlinks and animation triggers on hidden text boxes or shapes are no longer clickable during a slide show.
Fixed: Slides: paragraph-by-paragraph animations and Morph transitions no longer clip text boxes to a narrow box during playback.
Fixed: Slides: changing Slide Size while Slide Master view is open now closes Slide Master view first so the presentation's slides are resized properly, and one Undo takes back the new size together with the master changes applied on closing.
Fixed: Slides: amending the latest slide edit now clears Redo cleanly so Redo no longer gets stuck.
Fixed: Slides: applying a drawing-style-only or layout-item lock change from the Slide Master no longer resets moved placeholders or re-adds deleted empty placeholders.
Fixed: Slides: exporting a canvas slide keyframe keeps text boxes whose text extends into the keyframe even when their starting anchor lies outside it.
Fixed: Design: Newman and sawhorse insets on torsion energy charts now show the exact idealized dihedral angles instead of shifting them by up to 30° when the starting dihedral is not a multiple of 60°, and stand upright as a Newman projection drawn on its own does.
Fixed: Design: torsion chart insets keep planar two-group centers at 180° instead of snapping them to 240°, and keep distorted three-group centers separated.
Fixed: Design: molecular orbital diagrams now recognize Unicode asterisks and homonuclear antibonding symmetry labels (σ_u, π_g) as antibonding when calculating bond order and drawing orbital phases.
Fixed: Design: step-based Gantt and timeline axes no longer draw a tick mark to the left of the plot when milestones sit on half-steps.
Fixed: Design: swimlane, Gantt and dated-timeline items keep bold, italic, subscript and superscript formatting after the lane name or date is split off.
Fixed: Design: the Storyboard poster template now numbers its six panels left-to-right, top-to-bottom to match its description, and the Research Group Overview template numbers its four quadrants in reading order.
Fixed: Slides: equation SVGs now escape color values, and PowerPoint equation tags validate colors before use.
Fixed: Slides: notes, handout and slide date fields now allow only valid PowerPoint date formats when writing XML.
Fixed: Files: media type detection and crystal structure rendering now ignore JavaScript prototype property names when looking up file-supplied extensions, element symbols and atom labels.
Fixed: Files: Word and PowerPoint files that give a picture's file type, a style name or style ID, a text or paragraph setting, an alignment, a tab stop, a preset color or an arrowhead size as a word the program uses for itself now open and save correctly instead of taking it for a known value; X-ray label positions in SI Projects and in the X-ray Structure dialog work for atom labels like that too.
Fixed: Slides: opening a canvas slide with a malformed non-array camera moves tag no longer fails.
Fixed: Design: molecular orbital diagrams for heteronuclear pairs with neon or argon now treat the closed-shell noble gas as non-interacting (bond order 0) instead of building covalent bonds.
Fixed: Design: sawhorse projections now treat a substituent labeled Ar as an aryl group on carbon rather than an argon atom.
Fixed: Design: crystal structure C(1)-style atom labels now split uppercase SHELX labels (such as CL1) using the atom's element (CL(1) instead of C(L1)).
Fixed: Slides: importing PowerPoint media with a percentage volume string (such as 50%) or invalid volume value no longer produces NaN volume.
Fixed: Slides: importing PowerPoint motion paths with scientific-notation coordinates (such as 1.04167E-6) no longer truncates the path at the exponent.
Fixed: Slides: paragraph-by-paragraph animations set to Start With Previous with a delay now apply that delay to every paragraph so later paragraphs do not start before the first.
Fixed: Slides: importing a PowerPoint paragraph-by-paragraph animation set to Reverse Order keeps it as one animation instead of splitting it into one animation per paragraph.
