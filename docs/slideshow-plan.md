# Slideshow plan

Written 2026-12-21 against `main` at v0.32.2. Replaces the one-line "Presentation mode" item under pdf.js parity in the roadmap, and goes to the top of the Next list.

## Why this is bigger than parity

It started with a standup: seven images dragged into Clumsy to make a PDF, then shown one at a time on a Meet call. It worked, but only by scrolling. Then Matt pointed out that a lot of designers have quit PowerPoint and Keynote and just present PDFs, because a PDF looks the same on every machine and a deck file doesn't.

So the bar isn't pdf.js's presentation mode (full screen, arrow keys). The bar is: a designer can stand up and give a real talk from Clumsy, with a presenter view on their laptop and the slides on the projector, and not miss Keynote. And someone on a video call can share one clean window of slides and still see their notes.

Prior art worth borrowing from: pdfpc (Linux presenter console for PDFs: notes, timer, overview, Beamer note pages), Présentation.app and Keynote's presenter display (Mac), and PowerPoint's "browsed by an individual (window)" mode, which is the one call-sharing people actually want.

## The calls

### The audience sees a separate window, always

Every slideshow opens a new webview window, labelled `show-*`, that shows nothing but the slides. The document's own window becomes the presenter view.

The other shape was presenting inside the document window (native fullscreen, `ScrollMode.PAGE`, hide the chrome). That keeps the live pdf.js document and needs no byte transfer, but it can't put slides on one display and notes on another, and it can't give a call a clean window to share. Two windows covers every case with one code path:

| Setup | Audience window | Document window |
|---|---|---|
| Projector or second display | full screen on that display | presenter view, full screen on the laptop |
| One display | full screen | hidden behind it; presenter view not visible |
| Present in Window (calls) | a normal window, sized to the slides | presenter view, as a normal window |

Present in Window is the standup case: share the audience window in Meet, keep the presenter view on your own screen.

A live pdf.js document can't move between webviews, so the audience window opens its own copy the way a moved tab does: `saveDocument()` bakes in unsaved markup and form values, the bytes go through `stash_transfer` / `take_transfer`, and a password-protected tab hands over its `passwordId`. Editing is turned off in the document window while a show runs, so the two copies can't drift. Rendering a big deck's bytes a second time costs a moment up front; the start sheet shows "Preparing…" instead of a blank screen.

The audience window loads the same bundle with a query (`?show=<id>`) that `main.tsx` reads to mount `SlideshowAudience` instead of `App`. It has no menu, no toolbar, no tabs. It needs its own entry in `capabilities/default.json` (`show-*`), with fullscreen, position, and monitor permissions, and the navigation guard in `navigation.rs` has to allow it the same first load the document windows get.

### Slides are drawn on a canvas, not in a PDFViewer

The audience window doesn't use pdf.js's `PDFViewer`. It renders each page straight to a canvas with `page.render`, fitted to the window and letterboxed in black, at the display's real pixel size (`devicePixelRatio` included). A viewer brings scroll containers, the editor layer, find, text layers, and fit math that fights a slideshow. A canvas makes the fit exact, makes the next slide easy to have ready, and makes transitions simple to draw.

- **Ready before you click.** The next two slides and the previous one are drawn to offscreen canvases as soon as the current one is up, so advancing is a swap, not a render. Image-heavy design decks are where this matters; measure it in the spike.
- **Annotations.** Rendered with `AnnotationMode.ENABLE`, so markup and filled forms show as they print. Sticky notes and their popups are hidden from the audience through `hiddenAnnotations.ts` (they're the notes, see below).
- **Links.** A thin link layer over the canvas: internal links jump to their slide, web links open in the browser. Nothing else from the annotation layer.
- **Rotation and page boxes** follow the page's own `/Rotate` and crop box, the same as everywhere else.
- **The cursor** hides after two seconds without movement and comes back on any move.

### Notes are sticky notes

PDF has no standard for speaker notes. The options:

1. **Sticky notes on a slide are its notes.** Shown in the presenter view, hidden from the audience. They're stored in the file, every PDF app can read them, and Clumsy already writes, reads, and edits them (Comments tab, `stickyNotes.ts`). Writing notes is just leaving a comment on each slide.
2. **A sidecar file** next to the PDF, like pdfpc's `.pdfpc` JSON. Keeps the PDF clean, but the notes get lost the moment the file is emailed.
3. **Beamer note pages**, where each page is twice as wide and the right half is the notes. LaTeX people use it; nobody else does.

Lean: 1 now, 3 in phase 3 as a setting, 2 not at all unless someone shows up with `.pdfpc` files. Comments on other markup (a highlight's comment) aren't notes; only `/Text` annotations are. Several notes on one slide are shown top to bottom, in page order.

## What's in a show

### Starting

- **View > Start Slideshow** (F5) from the first page, and **Start Slideshow from Current Page** (⇧F5). Both are free combos; ⌥F5 and ⇧⌥F5 are Next/Previous Change and stay that way. On a Mac, F5 belongs to the system on some keyboards and settings (fn+F5 opened Dictation on the test laptop, plain F5 started the show), so the commands are also in the Command Palette and the page's right-click menu (Start Slideshow from This Page, Present in Window from This Page), and phase 1 adds one toolbar button (a play icon) next to Print. The toolbar can't hide single buttons today, so if the button turns out to be clutter, it goes, not a new setting.
- **View > Present in Window**, from the current page.
- There is no start sheet with choices in phase 1. With one display the show fills it; with more than one, slides go on the display the document window isn't on and the presenter view on the one it is. A "Preparing slideshow…" sheet covers the moment the bytes are copied. **Swap Displays** in the presenter view flips the displays, and the choice is remembered for that set of displays. The Do Not Disturb hint isn't built; the guide says it instead.
- Starting on a Markdown tab or a document that hasn't loaded is disabled. A comparison doesn't stop a show: the show runs on its own copy of the focused tab.

### Keys

Clickers send ordinary keys (most send Page Up and Page Down, some send B or period for blank and F5 or Escape for start and stop), so these cover them:

| Key | Does |
|---|---|
| →, ↓, Space, Page Down, Return, N, click | next slide |
| ←, ↑, Page Up, Backspace, P | previous slide |
| Home, End | first, last |
| a number, then Return | go to that slide (page label or number, like Go to Page) |
| B or period | black screen; any key brings it back |
| W or comma | white screen |
| G | overview: every slide as a grid, arrows and Return to jump, Escape to go back |
| L | laser pointer on or off (phase 2) |
| D | draw on the slide (phase 2) |
| E | erase the drawing (phase 2) |
| T | reset the timer |
| ? | the key list, over the slide |
| Escape | close the overview or key list if one is open, otherwise end the show in one press |

The keys work in both windows, so the presenter can drive from the laptop while the audience window has focus on the other screen. Clumsy's own shortcuts are off while a show runs, except ⌘Q, which ends the show and then asks about unsaved changes as usual.

### The presenter view

In the document window, full screen or not, replacing the tabs and toolbar until the show ends:

- **Current slide**, large, with the laser and pen drawn on it so the presenter sees what the room sees.
- **Next slide**, smaller. "End of show" after the last one.
- **Notes**, from the slide's sticky notes, with a text size control (A− / A+, remembered). Notes scroll on their own when they're long.
- **Timer and clock.** Elapsed time from the first advance (not from opening the show), the wall clock, and an optional target length that turns the timer amber at five minutes left and red when it's over. Pause and reset.
- **Slide counter**: "12 of 30", using page labels when the document has them.
- **Overview** (G) in the presenter view jumps the audience too. While a presenter view is up, the overview, the key list, and the number being typed show only there; the audience keeps seeing the slide.
- **Black / white** shows as a banner over the current slide, so the presenter knows the room is dark.
- **Swap Displays** and **End Show** buttons.

Rendered from its own pdf.js document, opened from the same bytes the audience window gets, so the presenter sees exactly what the room sees (unsaved markup included, which the live document's canvas doesn't draw) and the sticky notes can be hidden in it without touching the viewer. It's only opened when the presenter view is on screen: with one display and a full-screen show, the document window is behind the slides and draws nothing.

### The windows stay in step

The presenter view is the source of truth. Slide changes, black and white, the overview, the laser position, and pen strokes go to the audience window as Tauri events (`emitTo` the `show-*` label), in slide coordinates (0–1 of the page box), so the two windows can be different sizes. Keys pressed in the audience window are sent back to the presenter and handled there, so there's only one place that decides what's on screen. Closing either window ends the show.

### Ending

Escape, End Show, or closing the audience window. The document window comes back on the slide the show ended on, with its old scroll mode, zoom, and tool, and editing turned back on. If the show had pen drawings, the end asks "Keep the drawings as markup?" (phase 2); the default is no.

### Keeping the screen on

While a show runs, the display mustn't sleep or start a screensaver: an `IOPMAssertion` on macOS, `SetThreadExecutionState` on Windows, and `gtk_application_inhibit` on Linux (GTK is already linked, and it talks to the session's own inhibit service), held by Rust for as long as any `show-*` window exists, with no command for the page to call. Released when the show ends or the window closes, and on a crash by the OS itself. Notifications can't be turned off from an app on macOS; the start sheet can suggest Do Not Disturb the first time.

## Drawing on slides (phase 2)

- **Laser pointer**: a red dot (with a short fading trail) that follows the pointer over the presenter's current slide, or the pointer itself in the audience window. Hidden when the pointer leaves the slide.
- **Pen**: freehand ink over the slide, a few colors and two thicknesses, drawn on an overlay canvas, not into the document. Per slide, so going back shows what was drawn there. E erases the slide's drawing.
- **Keep the drawings**: at the end, optional, saves them as ink annotations through the existing editor path, as one undoable change.

## Transitions and timing (phase 2)

pdf.js ignores both of these, and decks exported from Keynote and Beamer often carry them, so supporting them puts Clumsy ahead of most PDF viewers.

- **The page's own transition** (`/Trans`): Replace, Fade, Dissolve, Wipe, Push, Cover, Uncover, Split, Blinds, Box, Glitter, and Fly, with the direction and duration it asks for, drawn by compositing the outgoing and incoming canvases. Fade, Push, Wipe, and Dissolve first; the rest fall back to Fade until they're built.
- **A default transition** for slides that don't have one: None (default) or Fade.
- **Auto-advance** (`/Dur`): the page's own display time, honored when "Use the document's timings" is on in the start sheet (off by default, since rehearsed timings surprise people).
- **Loop**: start again after the last slide, for a kiosk or a booth. With loop on, Escape still ends it.
- **Reduce Motion** in the OS turns every transition into Replace.

## Slides that span pages (phase 3)

- **Builds.** Beamer and some Keynote exports turn each build step into its own page, all with the same page label. When several pages in a row share a label, the counter counts them as one slide ("12 of 30" instead of "45 of 80"), the overview shows the last step only, and Page Down still steps through each one. A setting, on when labels repeat.
- **Beamer note pages.** "Notes on the right half" in the start sheet: the left half goes to the audience, the right half to the presenter's notes area. Detected and offered when every page is twice as wide as it is tall.

## Later, maybe

- **Phones and tablets.** An iPad presenting to a projector over HDMI or AirPlay (UIKit's external `UIScene`), and Android's `Presentation` class for a second display. The same two-surface model, different plumbing. After mobile is out of experimental.
- **A phone as the clicker.** Clumsy on a phone driving a show on the Mac over the local network, showing the presenter view. Fun, and a lot of pairing and network work.
- **Markdown as slides.** Split a Markdown file on `---` (the Marp and reveal.js convention) and present it. For now, Print > Save as PDF and present that.
- **Video in slides.** pdf.js doesn't play `/RichMedia` or `/Screen` annotations, so an embedded video shows its poster frame or nothing. Known gap; a link to a video file still opens it.
- **Plugins.** Show events (started, slide changed, ended) for plugin authors, if someone asks.
- **Rehearse.** Record how long each slide took on a run-through and show it next time.

## Spike results

Run 2026-12-21 on macOS 26 (Darwin 25.6) in a debug `.app` built from this branch (WKWebView, shipping CSP), on a MacBook Pro (built-in display at 1312 × 848 points, 2×, with a notch) plus a Samsung 49" ultrawide (3200 × 900 points, 2×, 6400 × 1800 pixels). "Displays have separate Spaces" was **on**; it needs a logout to change, so **off is untested** and is on the hand checklist. Coverage was read from screenshots of each display with a solid-color window on it, counting covered pixel rows.

### 1. Full screen on two displays

Tauri 2.12 exposes all three approaches: `setFullscreen` (native), `setSimpleFullscreen` (tao's pre-Lion style, macOS only, permission `core:window:allow-set-simple-fullscreen`), and plain window position, size, and `decorations: false`. It has no window level beyond always-on-top (floating, under the menu bar), so raising a window over the menu bar is one Rust call on the `NSWindow`.

| Approach | External display | Built-in display | Time to cover | Notes |
|---|---|---|---|---|
| Native fullscreen, both windows | 100% | 96.9%: the top 26 pt (the notch strip) stays black | 430 to 660 ms in, about 500 ms out | Each window gets its own Space. Both displays at once works with separate Spaces on. |
| tao simple fullscreen, both | 100% | 100%, including under the notch | under 100 ms (done by the first capture) | No Space. Hides the menu bar and Dock through app-wide presentation options, which only hold while Clumsy is the active app: in one run the 30 pt menu bar stayed over the slide for the whole 3 s. |
| Borderless window at the display's frame, normal level | 96.3%: the menu bar draws over the top 30 pt | 96.9% | instant | Not usable alone. |
| The same window raised to level 25 or 26 | 100% | 100%, including under the notch | instant | No Space, no presentation options, and it doesn't depend on which app is active. Menu bar extras sit at level 25, so 26 is the safe level. |
| Simple on one display plus native on the other | 100% until the native one leaves | 95.3% | | Leaving native fullscreen resets the app's presentation options, and the menu bar comes back over the simple-fullscreen window (96.3%). Don't mix them. |

What this decides:

- **The audience window is a borderless window sized to its display and raised to level 26** (`show_cover` in `slideshow.rs`), not native fullscreen. It's instant, has no Space animation, doesn't care about the Spaces setting or which app is active, and stays clean on a projector when the presenter switches apps. Windows and Linux use Tauri's own `setFullscreen`, which is already per-monitor and borderless there.
- **The presenter view uses tao's simple fullscreen** through Tauri's `setSimpleFullscreen` when the show is full screen on two displays. A menu bar showing over it while another app is active does no harm on the presenter's own screen. Simple fullscreen covers the notch, so the presenter view keeps its top strip clear in the middle and pads by the display's menu bar height.
- **Never native fullscreen for a show.** It costs half a second each way, twice on Swap Displays, it's the one approach the Spaces setting can break, and leaving it disturbs a simple-fullscreen sibling.
- A raised window sits above Clumsy's own native alerts, so nothing may show an alert while a show is full screen: errors end the show first.

### 2. Render speed

The deck: 36 pages at 1920 × 1080 pt, 160 MB. A third are full-bleed photos (JPEGs at 6016 × 3384, 4800 × 2700, and 3840 × 2160), a third are vector art (15,000 filled and stroked Bézier shapes plus 20,000 hairlines per page), a third are a photo under 3,000 shapes. Each page was drawn to a 3840 × 2160 canvas with `page.render`, `AnnotationMode.ENABLE`, then `page.cleanup()`.

| Slide | Cold draw at 4K |
|---|---|
| Photo | 150 to 450 ms (median 205) |
| Photo plus 3,000 shapes | 490 to 880 ms (median 650) |
| 35,000 shapes | 1,960 to 2,120 ms |

- **`render().promise` resolves before the pixels exist.** WebKit records the drawing and rasterizes later: reading one pixel back after the render took another 7 to 35 ms on photo slides, about 350 ms on mixed ones, and 750 to 1,000 ms on the vector ones. A slide only counts as ready after that read (`getImageData` of one pixel), or the wait lands on the click.
- **Two ahead keeps every advance instant at a presenting pace.** With 2 s on each slide, 0 of 35 advances waited (worst 1 ms). Showing a ready slide by swapping canvases in the DOM took 0.2 ms (worst 1 ms); copying it onto a visible 4K canvas took 14 ms (worst 20), so the cache swaps elements instead of copying.
- **Hammering the clicker outruns it on heavy pages only.** At 500 ms a slide, 12 of 35 advances waited (the vector pages, 0.8 to 1.4 s); at 150 ms, 28 of 35 (up to 1.8 s). Photo-only decks keep up at 500 ms. So an advance onto a slide that isn't ready holds the old slide until it is, and renders for slides that are no longer wanted are cancelled.
- **Opening** the 160 MB deck in the second window: 79 ms to hand over the bytes, 52 ms for pdf.js to open it, about 300 ms to the first slide.

### Memory

Web content process footprint, same deck:

| State | Footprint |
|---|---|
| Deck open, nothing drawn | 220 MB |
| One 4K canvas, page not cleaned up | 346 MB |
| Three | 518 MB |
| Four (current, two ahead, one behind) | 638 MB |
| Four, after `page.cleanup()` on each page | 405 MB |
| Canvases released | 217 MB |

A held 4K canvas costs about 47 MB; a 6K photo pdf.js has decoded and not cleaned up costs another 60 to 80 MB. So every slide render ends with `page.cleanup()`, and four canvases per window cost about 190 MB at 4K. The GPU process stayed at about 52 MB. The canvases are sized to the window's real pixels, so a 1080p projector costs a quarter of that.

Still to check by hand: "Displays have separate Spaces" off, and Windows 11 and GNOME (Wayland and X11) with two displays in the VMs.

## Where it goes in the code

- `src/lib/slideshow.ts`: pure, tested. Slide list from pages and labels (with build grouping), key to action, the go-to-number buffer, timer state, notes from annotations, the display choice.
- `src/lib/slideshowSync.ts`: the event messages between the windows and their slide coordinates.
- `src/lib/slideRender.ts`: fit and letterbox math, the offscreen cache (current, two ahead, one behind), render cancel on fast clicking.
- `src/lib/transitions.ts` (phase 2): each `/Trans` style as a function of progress drawing two canvases.
- `src/components/SlideshowAudience.tsx`, `PresenterView.tsx`, `SlideOverview.tsx`, `SlideshowStart.tsx` (the start sheet), with styles in `src/styles/slideshow.css`. The audience window ignores the theme (black only); the presenter view follows it.
- `src/hooks/useSlideshow.ts`: starting and ending a show from the document window, the byte handoff, turning editing off and back on, the presenter's state.
- `src/lib/platform.ts`: monitors, opening the audience window on a display, fullscreen, `keep_awake`. Browser fallbacks: the audience view in the same tab, no displays.
- `src-tauri/src/slideshow.rs`: `keep_awake`, and any fullscreen work the spike says Tauri can't do.
- `src/lib/commands.ts`: `startSlideshow`, `startSlideshowHere`, `presentInWindow` in the View menu. The play button sits with Save and Print in the toolbar, not in the tools list.

## Tests

- `slideshow.test.ts`: key mapping (every clicker key), number-then-Return with labels and numbers, Home/End, builds grouping by repeated labels, counter text, notes picked only from `/Text` and in page order, display choice with one, two, and three displays.
- `slideRender.test.ts`: fit and letterbox for portrait, landscape, rotated, and odd crop boxes; the cache keeps the right three pages and cancels stale renders.
- `slideshowSync.test.ts`: slide coordinates round-trip between windows of different sizes.
- `transitions.test.ts` (phase 2): each style at progress 0 and 1 is exactly the old and the new slide.
- An audience-window render in the WebKitGTK headless check: a deck opens, advances, and hides its sticky notes.

## Checklist for the PR (Mac, by hand)

- Seven images dragged in, F5: each fills the screen, arrows step through, Escape comes back to the last one shown.
- Two displays: slides on the external one, presenter view on the laptop, Swap Displays works, with "Displays have separate Spaces" on and off.
- Present in Window during a Meet or Zoom call: share only the audience window; notes stay private.
- A clicker (Logitech or similar): next, previous, blank, start and stop.
- A sticky note on a slide shows in the notes and never on the audience screen.
- A password-protected deck and a deck with unsaved markup both present correctly.
- A 100 MB image-heavy deck: no visible wait on advance after the first slide.
- The display doesn't sleep through a 20-minute show.
- Windows and Linux, in the VMs, with a second virtual display.

## Phases

**Phase 1**: the show. Start commands and toolbar button, the audience window (full screen or in a window), slides on canvases with the next ones ready, keys and clickers, black and white, go to number, overview, links, hidden cursor, keep awake, the presenter view with notes, next slide, timer, clock, counter, and Swap Displays, ending back on the right page. macOS, Windows, and Linux.

**Phase 2**: laser, pen, and keeping drawings; `/Trans` transitions with a default; `/Dur` auto-advance and loop.

**Phase 3**: builds grouped by page label, Beamer note pages.

## Decisions

All eight were agreed as leaned on 2026-12-21.

1. **Two windows, always** (audience window plus presenter view in the document window), instead of presenting inside the document window. Decided: yes. It's the only shape that does two displays and Present in Window.
2. **Notes are sticky notes.** Decided: yes. No sidecar file.
3. **Shortcuts:** F5 from the start, ⇧F5 from the current page, plus the palette, right-click menu, and a play button next to Print. Decided: yes. F5 isn't dependable on every Mac keyboard, so the button earns its spot.
4. **Presenter view on by default with two displays,** and the show starts without asking. Decided: yes, same as Keynote. With one display, no presenter view unless you pick Present in Window.
5. **Escape ends the show in one press.** Decided: yes. A double press guards against nothing that matters.
6. **Transitions:** honor the document's own, default None for the rest. Decided: yes. Auto-advance timings off by default.
7. **Pen drawings are thrown away** at the end unless you say keep. Decided: yes.
8. **Phase 1 order:** single display and Present in Window first, then the presenter view on a second display. Decided: yes, because the first is what got used at standup.
