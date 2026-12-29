# BatRay UI guidelines - recognition over recall

Owner's decision, 2026-09-20. The reference app is WhatsApp: the most widely
used messenger, plain and instant. What a WhatsApp user does without thinking
is what a BatRay user should do without thinking. Target user: comfortable
with WhatsApp, YouTube and mobile games, not with browsers, forms or
technical text.

## Two roles, one app

The app already knows its role at startup (`?view=` in the URL or not):

- **Reader** - the old phone next to the battery, 24/7. Its job is to never
  fall over: big picture, big numbers, the honesty lines, the reconnect
  countdown, and nothing that costs battery or CPU. No decorative motion beyond the flow line (and none in
  low-power mode).
- **Viewer** - the main phone, or anyone with the link. The messenger-style
  app: bottom sheets, gestures, history. It gets its data over
  Share live, and later from stored history.

Same code, same state objects, same view models (see README, "functional
core"). The role is a layout decision, not a fork.

## Philosophy - browser-only, nothing to install

- A plain web page in a normal browser tab. No install prompts, no "add to
  home screen" banners (BatRay ships no manifest on purpose). "Nothing to
  install" is a safety and trust promise; never break it.
- No accounts, no sign-in. Google Analytics counts visits only, disclosed on
  /tools-privacy/. No other third party at runtime, with one named exception:
  Cast loads Google's cast library on tap, and the page says so.
- Data stays with the user: the BMS link and the log are local; nothing
  leaves the device without an explicit, labelled action (Share live, Show on
  TV, Upload log), each with its honesty line.
- The service worker exists only for notifications; promise no offline mode.
- The Bluetooth chooser is the browser's own dialog and cannot be restyled;
  the how-to says so.
- Work with browser chrome present: never rely on full screen; `dvh` units
  and safe-area insets; no gestures the browser owns (no edge swipes, no
  pull-down at page top); one URL for the whole task, Back handled with
  `history.pushState` state objects. The URL fragment is the share key and is
  never touched.

## Hard rules

- Mobile-first; every touch target at least 48 px on touch and narrow screens
  (checked by `test/browser/batray_ui.mjs`).
- Icon-first for controls. Visible text stays for exactly four things:
  numbers with units, the DEMO badge, the "not encrypted on the TV path" note,
  and "keep Bluetooth on". A hidden disclosure is no disclosure.
- Every tile is its own tap target; a tap opens a bottom sheet (slides up,
  drag down to dismiss, Back closes it) with one plain sentence and the
  technical values in small grey text below.
- Never: browser `alert()` / `confirm()`, `<select>`, dense tables on the
  main screens, tabs in tabs, hover-only interactions. Choices and warnings
  are sheets with big buttons; the Upload log warning keeps its full wording.
- Every state is encoded two ways (colour plus icon, shape or motion).
  Traffic light: green = ok, amber = watch, red = act now. Red may pulse only
  when the user has not asked for reduced motion.
- Substance over motion: nothing ever delays or covers the first reading.
  Reader: CSS animation only, paused while hidden, off in low-power mode.
- Thai and English from day one; the parity test keeps the tables in step.
- Dark theme only (owner decision 2026-09-21): LFP banks live in dark rooms,
  not outdoors, and a phone on 24 h a day uses less power staying dark. No
  light theme, no theme toggle; do not re-propose.

## Widget vocabulary (use these, do not invent)

- State of charge: the upright battery, level and colour, the number inside.
- Current: the flow line's dashes move toward the battery (charging) or away
  (discharging); the line thickens with the share of the BMS limit in use.
- Cells: vertical equalizer bars, one per cell, lowest and highest marked;
  tap for the per-cell sheet.
- Temperature: thermometer icon with fill (planned).
- History: full-width chart, drag to pan, pinch to zoom, a scrubber below
  (planned, uPlot vendored; downsample to ~2000 points in a logic module).
- Events and alarms: a feed of cards, newest first, tap-to-refresh icon
  (planned).
- Stateful toolbar buttons have three looks: plain (off), pulsing with a
  dashed border (busy: starting or connecting, and a tap then cancels),
  sunk (on, and a tap then stops with a toast). Share live, Show on TV and
  the Bluetooth link all follow this; the Bluetooth one is a single button
  that changes in place: Connect, Connecting (tap cancels), Disconnect.
- On/off: toggle switches with instant state. Setpoints: sliders with a
  value bubble. Destructive actions: press-and-hold with a filling ring.
- Success: brief checkmark; error: red shake plus icon.
- Every gauge is a pure model function `(value, min, max, zones, icon, unit)`
  in view-logic plus a small renderer, so the same battery, thermometer,
  flow and feed serve pH, dissolved oxygen and pump toggles later.

## Layout

- One Android-style bar and one page under it that scrolls, the same in Chrome and in the Android app, for the reader and
  the viewer (owner, 2026-12-30: "top menubar can be more android app style with stuff in the menu bar and all stuff scroll
  down, more like Bluetooth gnss layout"). The bar never scrolls: menu, name with the status under it, Bluetooth, Share.
  The menu (a drawer; beside the page from 1000 px) jumps to the parts of the page that are there and holds everything
  else: Show on TV, debug log, setup, reconnect, language, text size, how-to, About, Exit app. Back closes it. No tabs,
  no fixed footer. Order: picture, cells, history, all values, BMS settings, options, this phone, alerts, debug.
  Tested in `batray_app_page.mjs` part 9 (320, 360, 1280 px) and `batray_ui.mjs`.
- On / off is a switch at the row's right end; headings are 15 px, body text at least 12 px in the phone's own font.
  Monospace is for the picture and the log.

## Text policy

- Chrome: icons, numbers with units, and the four honesty lines.
- Sheets: plain language first, short sentences, no jargon ("cells slightly
  unbalanced", then "42 mV" in grey below).
- Compose Thai from the fact sheet, never translate English word for word.

## Phases

1. Reader hardening: low-power toggle, 48 px targets, sheets replacing
   selects and confirm. No visual redesign.
2. Viewer Now screen and bottom tabs on the existing live data; tappable
   tiles with sheets.
3. Stored history (shipped 0.9.29, extended 0.9.30): NDJSON day files in
   OPFS on the reader, gzipped at the day change, kept while the browser
   has room (no day limit); the viewer keeps its own copy of the reader's
   gz files on request; uPlot History card with ranges and pinch; backup /
   restore as a .tar; delete through a sheet; a remembered-BMS button; the
   how-to says exactly what is kept and where.
4. Feed tab on the stored alert events.
5. Export and Explore (Parquet, DuckDB, notebooks) as a separate on-demand
   page for the main phone or PC, never in the reader's bundle.

Each phase ships as its own version with its logic module, replay test and
both form factors screenshot-checked.
