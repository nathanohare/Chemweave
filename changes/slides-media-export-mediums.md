Fixed: Slides: Lock Layout Items no longer deletes a slide's own picture that sits in the same place as a layout picture (a full-slide photo over a full-slide background); only the copies of the layout's items are taken off.
Fixed: Slides: Unlock Layout Items on a slide whose master holds a diagram (a Smart Scheme or energy diagram) gives the slide's copy its own members, so editing the copy can no longer delete other things on the slide.
Fixed: Slides: a video or sound hidden in the Selection Pane no longer shows or plays in the slide show.
Fixed: Slides: an object that starts off the slide and is brought onto it by a motion path or Fly In is now drawn as it comes on, instead of staying invisible.
Fixed: Slides: videos and sounds set to Loop until Stopped now start again when they reach the end of their file, instead of stopping after one play.
Fixed: Slides: Reverse Path Direction (Animations) with several motion paths selected now turns each path round, instead of giving them all the first one's path.
Fixed: Slides: in Presenter View, media on the first slide no longer play with sound in both windows; the sound comes from the audience's window, and from the presenter's again once that window is closed.
Fixed: Files: pictures in EMF files that hold a compressed bitmap without a stated size (some Office files) are now shown instead of left out.
Fixed: Files: JPEG pictures with padding bytes before their size, and WebP pictures, now report their size, so they are inserted as pictures rather than icons.
Fixed: Export: Export PDF, Print and Export Picture wait for pictures with effects (Crop to Shape, Remove Background, color changes) that are still loading, so the effects are not left out.
