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

- **View > Start Slideshow** (F5) from the first page, and **Start Slideshow from Current Page** (⇧F5). Both are free combos; ⌥F5 and ⇧⌥F5 are Next/Previous Change and stay that way. Mac keyboards need fn for F5, so the commands are also in the Command Palette and the page's right-click menu, and phase 1 adds one toolbar button (a play icon) next to Print. The toolbar can't hide single buttons today, so if the button turns out to be clutter, it goes, not a new setting.
- **View > Present in Window**, and a choice in the start sheet.
- With more than one display, the show starts without a sheet: slides on the display the document window isn't on, presenter view on the one it is. **Swap Displays** in the presenter view flips them, and the choice is remembered for that set of displays.
- Starting on a Markdown tab, a comparison, or a document with no pages is disabled with the usual reason.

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
- **Overview** (G) in the presenter view jumps the audience too.
- **Black / white** shows as a banner over the current slide, so the presenter knows the room is dark.
- **Swap Displays** and **End Show** buttons.

Rendered from the document window's own live pdf.js document, so it needs no second copy.

### The windows stay in step

The presenter view is the source of truth. Slide changes, black and white, the overview, the laser position, and pen strokes go to the audience window as Tauri events (`emitTo` the `show-*` label), in slide coordinates (0–1 of the page box), so the two windows can be different sizes. Keys pressed in the audience window are sent back to the presenter and handled there, so there's only one place that decides what's on screen. Closing either window ends the show.

### Ending

Escape, End Show, or closing the audience window. The document window comes back on the slide the show ended on, with its old scroll mode, zoom, and tool, and editing turned back on. If the show had pen drawings, the end asks "Keep the drawings as markup?" (phase 2); the default is no.

### Keeping the screen on

While a show runs, the display mustn't sleep or start a screensaver: an `IOPMAssertion` on macOS, `SetThreadExecutionState` on Windows, and the `org.freedesktop.ScreenSaver` inhibit call on Linux, behind one `keep_awake(on)` command in Rust. Released when the show ends or the window closes, and on a crash by the OS itself. Notifications can't be turned off from an app on macOS; the start sheet can suggest Do Not Disturb the first time.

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

## Spike first

Two questions decide details before building:

1. **Full screen on two displays on macOS.** Native fullscreen animates into its own Space, and with "Displays have separate Spaces" turned off in System Settings, a fullscreen window on one display blanks the other. Try native fullscreen for both windows, and a borderless window sized to the display and raised above the menu bar (tao has `set_simple_fullscreen`; check what Tauri 2 exposes, or do it in Rust like `title_bar.rs` does), with Spaces on and off. Keynote's own show doesn't use a Space, which is a hint. Then check Windows 11 and GNOME on Wayland and X11 with two displays in the VMs.
2. **Render speed.** A heavy design deck (full-bleed photos, big vector art) at 4K in WKWebView: ms to draw a slide cold, and whether drawing two ahead keeps every advance instant. Also memory with three 4K canvases held per window.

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
3. **Shortcuts:** F5 from the start, ⇧F5 from the current page, plus the palette, right-click menu, and a play button next to Print. Decided: yes. F5 needs fn on a Mac, so the button earns its spot.
4. **Presenter view on by default with two displays,** and the show starts without asking. Decided: yes, same as Keynote. With one display, no presenter view unless you pick Present in Window.
5. **Escape ends the show in one press.** Decided: yes. A double press guards against nothing that matters.
6. **Transitions:** honor the document's own, default None for the rest. Decided: yes. Auto-advance timings off by default.
7. **Pen drawings are thrown away** at the end unless you say keep. Decided: yes.
8. **Phase 1 order:** single display and Present in Window first, then the presenter view on a second display. Decided: yes, because the first is what got used at standup.
