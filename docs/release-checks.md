# Release checks on real desktops

Most of the app is checked on every pull request (docs/developers.md, **Checks**). A few things show
only on a real desktop: a window manager, a graphics driver, an old system's web engine, a drag from
the file manager. This list is what to try there, by hand, and what the automatic checks already do so
it isn't tried twice.

**When:** before merging the pull request from `staging` into `main` when it changes the desktop app
(`src-tauri/`, the title bar, windows, drag and drop, files the app opens, or the libraries in
`src-tauri/Cargo.lock`), and at least once a month whatever changed. Note on that pull request which
sections were run, on which machine, and what failed. A section that can't be run (no such machine)
says so; it doesn't hold the merge.

Each line ends with the pull request or finding it guards against, so a line can be retired once
an automatic check covers it.

## What runs by itself

- **KDE Plasma under Wayland, window geometry** (`.github/workflows/linux-desktop.yml`, on the pull
  request into `main`, after a merge into `staging` that changes the Linux window code, and on each batch of 15 merges into `staging` and every night): the Linux app starts in a headless KWin 5.27, and the check fails when KWin
  draws a second title bar with the title bar in the menu bar, draws none with the system's title
  bar, or a maximized window doesn't fill the screen, at 100%, 150% and 200%
  (`scripts/kwin-smoke.mjs`; #871).
- **Linux file types**: every `chemical/*` type the app claims has a pattern in its MIME file
  (`tests/file-icons.test.ts`; #872).
- **Linux window settings**: the Linux copy of the window's settings matches the main one apart
  from file drops (`tests/linux-file-drop.test.ts`; #881).
- **Old WebKit** (macOS 12, Safari 15.4): no regex lookbehind in the built scripts
  (`scripts/check-old-webkit.mjs`).
- **Windows**: the release build runs the app's self-test.

## Linux

Run on at least one KDE Plasma desktop under Wayland, and the GNOME one if there is one. Use the
`.rpm` or `.deb` once and the AppImage once.

- [ ] **KWin 6 window check.** On a Plasma 6 desktop, run the automatic check against the release
  build: `node scripts/kwin-smoke.mjs <the AppImage> --out kwin-logs` (needs `kwin-wayland` with
  the Breeze window decoration, `dbus-run-session` and `gdbus`; not on a portable copy with a
  "Chemweave Data" folder beside it; runs in its own headless KWin and leaves the desktop alone). CI only
  has KWin 5.27. (#871)
- [ ] **One title bar.** With View ▸ Window and Colors ▸ Title Bar in Menu Bar on, there is one
  title bar on KDE Plasma (Wayland), GNOME (Wayland) and an X11 session. Turn it off: the system's
  title bar comes back, with working Minimize, Maximize and Close. (#871)
- [ ] **Maximize, restore and snap.** Maximize, restore, drag to a screen edge to snap to half, at
  100% and at a fractional scale (150% or 175%), on a 4K screen if there is one. (#871, #875)
- [ ] **Drag files in.** Drag a `.mol` and a `.cdxml` from the file manager (Dolphin, Files) onto
  the window: each opens in a tab. Drag a picture onto a drawing: it lands where it was dropped.
  Drag a file onto an SI Project's report box, stored files, Manuscript Check and Attachments.
  (#881)
- [ ] **Files open in the app.** After installing the `.rpm` or `.deb`, the file manager offers
  Chemweave for `.cdxml`, `.mol` and `.chemsi`, and double-clicking one opens it. Chemweave is in
  the applications menu under Education. (#872)
- [ ] **Update.** An installed copy of the previous version finds and installs this one: once from
  the AppImage and once from the `.rpm` or `.deb` (the system asks for the password once).

## Graphics drivers

The window, scrolling a large drawing, a slide show and video export lean on the graphics
driver, and a driver fault can take down the whole desktop rather than the app. For each driver
on hand, start the app, maximize it at the screen's full resolution, scroll and zoom a large
drawing, run a slide show, and close it. Note the driver and its version.

| Driver | What to look for |
|---|---|
| nouveau (open NVIDIA) | The app turns off WebKitGTK's GPU drawing by itself (`WEBKIT_DISABLE_DMABUF_RENDERER=1`): no fault on maximize (#875). Drawing is slower here, as expected. |
| NVIDIA (proprietary) | Draws with the GPU; no black or blank window, no flicker while scrolling. |
| AMD (amdgpu) | As NVIDIA. |
| Intel (i915 or xe) | As NVIDIA. |

If the desktop itself crashes (the panel or window manager restarts, or the screen freezes), save
the system log from that time (`journalctl -b -1` after a reboot) before anything else.

## macOS

Run on the oldest supported version (macOS 12) and on a current one.

- [ ] **Opens without a warning.** The `.dmg` from the release opens, and the app starts with no
  "can't be checked" warning (signed, notarized and stapled).
- [ ] **Title bar.** With Title Bar in Menu Bar on, the red, yellow and green buttons sit at the top
  left, and the window moves by its menu row.
- [ ] **Print, narration and quitting.** File ▸ Print opens the Print screen with a preview, and prints (on Windows to the printer picked there, elsewhere through the system's print window); recording
  slide narration asks for the microphone; ⌘Q quits during a slide show.
- [ ] **What macOS 12 can't do** says so plainly instead of failing: Structure to Name, reading
  structures and text from pictures (the web engine lacks WebAssembly SIMD) and MP4 export (no
  video encoder: GIF is offered). Anything else that fails on macOS 12 only is added to this line
  and to the guide (**Getting started**, macOS).
- [ ] **Update.** An installed copy of the previous version finds and installs this one.

## Windows

Windows is checked most: the release build runs the self-test, and checks that need Office,
ChemDraw or a second screen are run on the maintainer's own Windows computer and kept on a list
outside the repository. Here, only:

- [ ] **Installer and portable copy.** The setup `.exe` installs without a SmartScreen warning, and
  the portable zip starts and updates.
- [ ] **Update from the `.msi`.** A copy of the previous version installed from the `.msi` updates from
  the app after one administrator prompt, asks nothing about uninstalling, and is still the only
  Chemweave under Installed apps.
