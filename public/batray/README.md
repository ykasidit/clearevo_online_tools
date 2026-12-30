<img src="icon-512.png" width="72" align="left" alt="BatRay icon">

# BatRay by ClearEvo.com


JK (JiKong) BMS monitor over Web Bluetooth: pack voltage, state of charge, current, power, per-cell voltages, temperatures, capacity, cycles and the configured protection limits, live in Chrome. Frame layout chosen from the firmware version and cross-checked against the cell sum. Share live to any other browser (readings encrypted on the phone, key only in the link), several BMS in parallel, Chrome-notification alerts, EN/ไทย. The relay behind `/batray/api/` is a separate, private Cloudflare Worker; this app talks to it over a small JSON/WebSocket contract (see `live.js`).

Live: **https://www.clearevo.com/batray/**

Part of [ClearEvo online tools](../../README.md). Battery data stays on the device unless Share live is turned on.

## A personal learning project - not for production

BatRay is my personal project for learning how to build with [Claude Code](https://code.claude.com/docs/en/overview) (Anthropic's command-line coding tool) and Chrome's web APIs (Web Bluetooth, WebCodecs, OPFS, Web Locks, Web Push and more). It is not meant for production use or for long-running monitoring.

For monitoring a battery bank day and night I recommend [Home Assistant](https://www.home-assistant.io) with [ESPHome](https://esphome.io) - for a JK BMS, the [esphome-jk-bms](https://github.com/syssi/esphome-jk-bms) component.

## House rules, and the tests that enforce them

Decided by the author over 2026-09-20 to 2026-10-01, after flaky state had
bitten reconnect, presence, Cast and the live link in turn. They were added
gradually, one per lesson, so BatRay follows all of them while the older
apps in this repo and the sibling tool repos were written before them and
reflect them only partly or not yet. The habit comes
from Linux kernel drivers, Go and Rust: a loop with the state in its lines,
not a machine with the state in a table. Every rule below has a test that
fails the build (`./build.sh` runs `./test.sh` first; `-Werror`, nothing is
a warning).

**1. A lifecycle is one loop.** Anything with a lifetime (a socket, a
stream, a Bluetooth link) is ONE `async run(signal)` function with a loop:
open, serve until it ends, count down, again. The state is the program
counter; there is one writer; `start()` refuses a second loop (`if
(this.task !== null) return`), `stop()` aborts it through an
`AbortController`. This replaced an event machine plus an ownership token
(0.9.52) that existed only because two writers shared one state - the
2026-09-30 race, where an SFU attempt woke after the direct link had taken
over and wrote "failed" over a flowing stream, cannot happen in a loop. The
kernel mapping: `run()` is a kthread, `select` + `sleep` is
`wait_event_timeout`, a `Flag` is a completion, the stop signal is
`kthread_should_stop()`; in Java terms the loop waits on a countdown latch
with a timeout.

**2. Every wait takes the stop signal and a timeout.** `sync.js` has the
only primitives: `Flag` (a level you can wait for; waiting for the current
value returns at once, so nothing is lost between a callback and the loop),
`Channel` (a queue), `sleep(ms, signal)`, and `select(signal, { arm: (s) =>
... })` - Go's select: the first arm wins, the losers are aborted. The
"await with a timeout and an ownership check" the author asked for is
`select` with a `sleep` arm.

**3. Platform callbacks set a flag or push a channel, nothing else.** A
socket's `onmessage`, a channel's `onopen`, a transport's state change
exist only at the boundary; they never write the loop's state.

**4. `await` everywhere above that.** No `.then` chains, no hand-rolled `new
Promise` where `sync.js` has the primitive, no callback that awaits (a
lifecycle in disguise). A call that is deliberately not awaited is written
`void f()`, Dart's `unawaited()`; a bare one is a build error.

**5. A paint after an await re-checks first.** JS is one thread but every
`await` is a yield; by the time it returns another flow may own the card.
So after an await, a `render…()` / sheet / status call needs an `if (...)
return` (`publisher !== pub`, `tv !== t`), an `if` block, or
`signal.throwIfAborted()` before it - or a reasoned disable directive on
that line. This is Dart's `use_build_context_synchronously`.

**6. Pure decisions, replayed from real logs**, for everything that is not a
lifecycle: view models, packet handlers, chart windows, the UI chrome (the
layout below). The decision takes the one state object and plain inputs
and never touches the DOM, timers, storage or the network.

The tests, all in `test/`, all in `./test.sh`:

| test | enforces |
|---|---|
| `batray_house_rules.test.js` | rules 1-4 by reading the source: each link class has one `run(signal)`, the `task !== null` guard, the abort, the catch that lets the stop signal through; every `sleep` / `select` / `.wait` / `.next` carries the signal; boundary callbacks never write `state.live/error/path/retryIn`; ratchets for `.then(`, async callbacks and `new Promise(` per shell file, each exception listed with a ceiling and a reason; every `*-logic.js` free of `document`, `window`, `navigator`, storage, `fetch`, sockets, workers and timers |
| `batray_lint.test.js` | ESLint, every rule an error, any message fails: the recommended set plus the runtime-safety rules; the type-aware rules through `tsconfig.json` (`no-floating-promises` = rule 4, `no-misused-promises`, `await-thenable`, `unbound-method`, `return-await`, sort without a comparator); our own `test/lint/ui_after_await.mjs` = rule 5; house rules (no `confirm` / `alert` / `prompt`, no `document.write`). A rule switched off has its reason in the `OFF` table; a disabled line says why (`-- <why>`) and a stale directive fails. `test/lint/fixtures/` proves each rule still bites |
| `batray_typecheck.test.js` | `tsc --checkJs` over the same tsconfig: a missing property, a wrong arity, an impossible comparison are hard failures; DOM-typing noise has a per-file ceiling that may only go down |
| `batray_presence.test.js`, `batray_link.test.js`, `batray_conn.test.js`, `batray_cast.test.js`, `batray_wake.test.js`, ... | rule 6: the loops and decisions replayed over fakes with the exact sequences from the uploaded logs (dates in the test names) |
| `batray_no_sql_delete.test.js` | no SQL `DELETE` / `VACUUM` in the sources: a day is freed by unlinking its file |
| `batray_i18n.test.js` | EN and TH have the same keys, types and arities |
| `test/browser/*.mjs` | the real page in headless Chrome over fake Bluetooth, a fake relay and real OPFS / SQLite / uPlot / WebCodecs: the I/O shells are covered here, not by unit tests |

Done as loops: the live link (0.9.53, `live.js`), the Bluetooth connection (0.9.83, `conn.js`), the TV stream and
every periodic job (0.9.84). Still to come: the app shell's button and sheet handlers (the async-callback ratchet).

## Code layout: functional core, imperative shell

Every flow with state follows one rule, decided 2026-09-20 after flaky state
had bitten reconnect, viewer presence and Cast in turn. The author's habit
from Linux kernel driver work, Go and Rust (a context struct is passed to every
function, the function stays pure) and from a QGIS plugin (one global map
passed to every function) is the house style here:

- **One plain state object per flow**, made by a factory: `connState()` per
  BMS pack, `shareState()`, `viewState()`, `reachState()`, `tvUiState()`,
  `castState()`, `wakeState()`. No hidden state anywhere else.
- **Pure decision functions take that object as a parameter** and return a
  decision (`{ action: 'countdown', seconds: 5 }`) or update its counters.
  They never touch the DOM, timers, sockets, GATT or a library. In JS terms
  this is a reducer / "functional core, imperative shell"; the same shape as
  a kernel `struct foo *ctx` handed to `foo_do_thing(ctx, ...)`.
- **`app.js` is the shell**: it owns the timers, the chooser, the sockets,
  the encoder, the DOM; it asks the decision function, acts on the answer,
  and logs it (`cast: tap -> request`; a loop logs its own phase changes,
  `conn: connecting -> connected`). Buttons render from the state object too: the
  Share and Show on TV toolbar buttons are sunk while running, pressing them
  (or Close on the card) stops the thing with a toast.
- **File names**: `<flow>-logic.js` is the functional core (no imports of
  browser APIs), `<flow>.js` is the I/O for that flow (`live.js` sockets,
  `tv.js` encoder, `jkbms.js` GATT, `alerts.js` notifications),
  `test/batray_<flow>.test.js` replays the exact sequence from a real log
  (the two phones' cast state events, the old Sony's wake-lock drops,
  Android's three GATT refusals) so the flaky sequence is reproduced in node
  before the fix ships and stays reproduced. `test/browser/*.mjs` drive the
  real page in headless Chrome as integration checks on top.

| flow | state object | functional core | I/O shell | replay test |
|---|---|---|---|---|
| BLE connection: choose, connect / retry, serve (handshake, asks, nudge, stall), countdown, stuck | `p.cs` = `connState()`, written only by the loop | `conn-logic.js` (`cmdIn`, `retryDecision`, `afterEnd`, the card/button views), `jkbms.js` `linkStep` | `conn.js` (the loop), `jkbms.js` (GATT port), `app.js` (hooks: paints, chooser) | `batray_conn.test.js` (the loop over a fake device), `browser/batray_freeze.mjs` |
| Share live (reader) | `shareS` | `share-logic.js`, `live-logic.js` | `live.js`, `app.js` | `batray_share.test.js`, `batray_presence.test.js`, `browser/batray_log.mjs` |
| Viewer + reachability | `viewS`, `reachS` | `share-logic.js`, `live-logic.js` | `live.js`, `app.js` | `batray_share.test.js`, `batray_presence.test.js` |
| Show on TV card and button | `tvS` | `tv-logic.js` | `tv.js`, `app.js` | `batray_tv.test.js`, `browser/batray_tv.mjs` |
| Cast to TV picker | `castS` | `cast-logic.js` | `app.js` (Google's sender) | `batray_cast.test.js`, `browser/batray_tv.mjs` |
| Screen wake lock + keep-awake video | `wakeS` | `wake-logic.js` | `app.js` | `batray_wake.test.js`, `browser/batray_freeze.mjs` |
| Alerts, time-to-go | rule tables | `alerts-logic.js`, `trend.js` | `alerts.js`, `app.js` | `batray_alerts.test.js`, `batray_trend.test.js` |
| Stored history: day files, rollover, retention by free space, the transfer plan, chart windows | `histS` | `history-logic.js` | `history.js` + `history-worker.js` (OPFS), `history-chart.js` (uPlot), `app.js` | `batray_history.test.js`, `browser/batray_history.mjs` (files survive a reload, gzip, torn tail, backup/restore, received file, delete sheet) |
| Storage box: usage percent, the three rows, settings file checks | facts in | `storage-logic.js` | `app.js` | `batray_storage.test.js`, `browser/batray_history.mjs` |
| Stored debug log: session files, rolling, retention, what Upload sends | `logS` | `log-logic.js` | the history worker, `app.js` | `batray_log.test.js`, `browser/batray_log.mjs` |
| Backup / restore (.tar of the daily gz) | bytes in, bytes out | `backup-logic.js` | `app.js` (download, file input), the worker | `batray_backup.test.js` (round trip through system tar) |
| Remembered BMS button | saved id + name, getDevices | `conn-logic.js` `knownDevice`, command `known` | `app.js` | `batray_conn.test.js`, `browser/batray_history.mjs` |
| The picture, chips, cell line, "updated", TV frame model | a decoded reading | `view-logic.js` | `app.js` paints, `tv-draw.js` draws | `batray_view.test.js` (the owner's real frame) |
| UI chrome: tabs, bottom sheets, Back, low power, sheet contents | `uiS` | `ui-logic.js` | `app.js` (history API, DOM) | `batray_ui.test.js`, `browser/batray_ui.mjs` (48 px audit, sheets, tabs) |
| BMS frames (reassembly, CRC, decoding by variant) | a byte buffer | `jkbms.js` pure half | `jkbms.js` GATT half | `batray_jkbms.test.js` (real frames from 6 units), `browser/batray_freeze.mjs` |
| Strings EN / TH | `I18N` | `i18n.js` | `app.js` | `batray_i18n.test.js` (parity of keys, types, arities) |

The look and the interaction rules are in [UI_GUIDELINES.md](UI_GUIDELINES.md).

No store library or framework: the app has no build step beyond content
hashing, and explicit `render…()` calls after each decision keep it obvious
when the screen repaints.

## 0.9.116 (2026-12-30): three things as the app does them

Owner's yes, the same day. The rules are in `rust/batray_core` (`share.rs`, `cutoff.rs`):

- **One reading a second per battery to viewers** (`data_due`), no longer every frame. A reading with
  a stored row (one per 3 s) never waits: the rows of all batteries are one count, and a viewer's copy needs them in
  order (review 9 found the first form, a held row, out of order and lost). 0.1 s of slack: a battery
  that speaks once a second, a little early, is not halved.
- **The waits after a failed reconnect double**, 4 s to 60 s (`failsAfter`, `retryAfterS`), and start over after a socket
  that held a minute. A tab that comes back or a network that comes back ends the wait at once and starts over (`nudge`).
- **What each battery taught about the cut-off voltage goes to the viewers**, in the hello (`cut.learned`, by pack id):
  `cutTold` on the reader, `cutHeard` on the viewer, which then shows the reader's % from its first moment and does not
  read its own copy for it. In the app the page hands it to the service (`learned`), which also sends it with the page
  closed. An older viewer or reader ignores it.

Tests: batray_as_the_app.test.js, browser/batray_as_the_app.mjs.

## 0.9.115 (2026-12-30): more of the rules are one copy

Moved from JavaScript (and from the app's Java) into `rust/batray_core`: the time to go and the learned cut-off, what a
connection does next, the share messages and what a viewer makes of them, the debug log's files and uploads, a viewer's copy
of the history, the backup's tar headers. The JavaScript modules keep their exports and are thin; `test/batray_core.test.js`
compares them with the old code, kept in `test/batray_core_oracle/`. Not moved, on purpose: Bluetooth, network and storage
calls, SQLite in the browser, texts and drawing, and bulk data (log lines, chart rows, file bytes) - only sizes and small
JSON cross into the core.

**Time to go while still learning.** The low-battery voltage of the inverter is learned from this battery's own history; until
then the time was "still learning" for good on a battery that never went that low. Now it is an estimate, and says so: down to
the lower of the % set by the person and the lowest % at which this battery still supplied power above that voltage in 30 days.

## 0.9.114 (2026-12-30): an Android bar and a menu

The toolbar, the title buttons, the bottom tabs and the fixed footer are gone: one bar, a menu, one page that scrolls
(UI_GUIDELINES.md, Layout). `uiS.menu` + `menuSet` / `backDecision` in ui-logic.js, `openMenu` / `closeMenu` / `goTo` in app.js.

## 0.9.113 (2026-12-29): one core, and the Android app's screen

The rules a reader needs (alarm names, joining the Bluetooth pieces, when to ask or reconnect, the status for viewers, the
alerts, the history's row numbers and transfers, the cut-off) are Rust, once: `rust/batray_core`, here as WebAssembly
(`core.js`), in the Android app compiled in. SQLite is the same library in both; the app's half is `rust/batray_store`.

Cast in the app is the app's own library behind the same button and sheet (`appCast` in the page, `castOf` in native-logic).

This page is also the app's screen. `native.js` is null in a browser; in the app (`window.shell`) it stands where Web Bluetooth,
the history worker, the share socket and the notifications stand, and asks the app's service. `native-logic.js` is its pure
half. The app's own words are `I18N.<lang>.app`, laid over the page's (`words()`). Test: `test/browser/batray_app_page.mjs`.

A worker must not import the usual way what waits at its top level (`core.js` does): messages sent meanwhile are lost.

## 0.9.111 (2026-12-03): weak Bluetooth link, said on the reader and the viewers

The n11 reader at the sea hut dropped its Bluetooth link 55 times in a day (313 failed reconnects, 81 min without
readings), and nobody could see it without reading the logs. Every drop looked like the radio: the readings stop and the
phone reports the link gone about 6 s later. The reader now counts its drops and failed reconnect rounds of the last
hour per pack (`linkQualityState` / `linkEvent` / `linkQuality` / `linkWarn` in status-logic.js, monotonic clock, at
most 500 times kept) and, from 3 drops in the hour, shows "Weak Bluetooth link to <pack>: N drops and M failed
reconnects in the last hour. Move the reader phone closer to the BMS, with nothing metal between them." (EN/TH). The
counts go into the reader's status (`packs[].drops/fails`, sent at once when a pack turns weak) and the log's status
line, so a viewer shows the same line for the pack it shows. The reconnect timing is unchanged (owner: no faster
reconnects). Web Bluetooth gives no signal strength for a connected device, so there is no signal bar.

## 0.9.110 (2026-12-02): Show on TV - the reader makes the stream, the TV keeps real time, the first Cast tap works

**The reader makes the TV stream** (owner 2026-12-02: the viewer's phone got warm drawing, encoding and uploading
1080p over 5G, and its TV stopped whenever that phone left the tab; "even if I press it on a viewer, the reader does
the job"). A viewer's Step 1 sends the reader an encrypted request (relay kind `req`: the ciphertext and the sender
only); the reader starts its stream and tells every viewer where it is in a retained `tv` message (`tvInfo`: the stream
id only - a viewer builds the links on its own origin). After Cast the viewer's phone can leave the tab or lock: the
TV keeps going as long as the reader runs. On the reader the live readings go first: a TV segment waits while the
share socket has over 32 KB queued, at most 3 s, then it is dropped (`tvYieldDecision`), at most 3 segments queue, and
"slow upload: N waiting, M dropped" shows on the reader and the viewers. A stream a viewer started stops after 3 min
with no TV on it (`tvIdleDecision`, the relay's `subs` / `pullAgeS`); one started on the reader runs until the reader
stops it, and a viewer cannot stop it. The reader can switch viewer requests off (`batray_tv_viewers`, TV card); a
reader that is switched off, has no encoder, is offline or does not answer in 20 s lets the viewer make the stream
itself, as before, and says why. Supported: Chromecast and Google TV only (the link stays for TV browsers / VLC,
unsupported). Tests: unit (decisions, the encrypted request over fake sockets, the yield on the real TvStream),
browser `batray_tv_reader.mjs` (both sides over a fake relay).

**Fable's review of 0.9.109** (round 1, tests in test/review/fable_r109_*): a long gap (a frozen page, one wake a
minute) made a segment the relay refuses (over 30 s) and longer than the playlist's target - the frame clock's
origin now moves instead (`maxStepSlots`); a rebuilt encoder started the TV's timeline at 0 again - the muxer takes a
first timestamp as given (a marked BatRay patch, "permissive") and the frame clock goes on; a busy encoder made the
frame loop poll every 5 ms and judged a wedge by the wall clock; three constructor fields had fallen into a comment;
the 4 s discovery wait counted from the library's arrival, not the tap (the picker needs the tap's 5 s activation);
the TV's states about the OLD media were taken as the answer to a new load; the Cast icon sat beside the preview, not
on it; a throw while rebuilding the encoder ended the frame loop with the stream still "live"; a short segment the
muxer did not cut shifted every later duration (now one fragment per key frame); the card named two delays; a slow
cast library was asked for again every 500 ms and blamed on the Wi-Fi.

**Fable's review of the reader-made stream** (round 2, tests in test/review/fable_r110_*): the phones' own preview
pulled the plain playlist, so the relay always saw "a TV" and a viewer-started stream never stopped - the preview now
asks `index.m3u8?preview=1` and the relay leaves `pullAgeS` alone for it; a viewer that tapped nothing downloaded the
reader's video - the reader's stream on a viewer shows the picture drawn on that phone (no video) until the person
starts it there, opens the card or taps the picture; a viewer kept a stream "on" after the reader went silent - it
ends 75 s after the reader's last word; a card closed on a viewer opened again at the reader's next repeat - the
closed stream's id is remembered; one log line per junk request - at most 5 requests per viewer per 10 s are read
(before the decrypt), the rest counted once a minute; a request while the reader's stream was starting was answered
"off" and the viewer made a second stream - it now waits for the start, and a start is never answered "off" without
a reason; a Stop within 2 s of the Start was ignored, Cancel told the reader nothing, and "stopped" was said without an
answer - only a repeat of the same act is spaced, Cancel sends a stop, "stopped" waits for the reader's answer; the
reader's broadcast arrived before its answer and the viewer's success toast never ran - the broadcast settles the ask;
"keep this tab in front" showed for a stream this phone does not make; the stream ending while the TV list was open
threw a TypeError; the request clocks were wall-clock sums; an old ask woke inside a newer one.

**Round 3** (tests in test/review/fable_r110r3_*): a viewer back in the tab after over a minute away called a running
stream ended - time in which no message could arrive (a frozen page, its own socket down) no longer counts; Close on a
card that opened by itself told the reader to stop another viewer's stream - only the tab that asked for a stream
(kept for the tab's life) may stop it, other viewers only close their card; a history transfer kept the share socket
above the TV's yield line and every segment was dropped - while a TV stream runs the transfer paces itself at 16 KB;
the "asking the reader phone" line was in a hidden element; a Start while this phone's own socket reopened made the
stream here and called the reader offline - it waits up to 10 s for the link; viewers heard of the first segments
only 30 s later; one dropped segment said "slow upload" for the whole stream - the card counts the last minute; the
codec probe had no timeout or stop; the resolution picked on a viewer now goes with the request; a stream the reader
ends tells the viewers why, and the 3 min rule is on the card.

**Round 4** (tests in test/review/fable_r110r4_*): a viewer that joined another viewer's stream (its Start answered with
the running stream) became its "owner" - ownership is now the reader's: the answer to the request that started a
stream says `started`, a stop names that start's nonce (`of`), and the reader stops only for it (`why: other`
otherwise; Cancel during an ask sends a stop for that ask only); an old retained "off" was taken for silence, not the
reader's word; the unattended reader played its own viewer-asked stream back from the relay - nobody's preview loads
without a tap there either; a new stream id under an open card kept the old QR and player.

**Round 5** (tests in test/review/fable_r110r5_*): the "started" answer could be lost on a socket blink and the asker
could then not stop its own stream - a tab whose ask was settled by that stream sends its stop and the reader decides;
a viewer that once unfolded the empty TV card got the next stream's video without a tap; a viewer that gives up after
20 s without an answer tells the reader to stop that start (it would run for nobody).

**Round 6** (tests in test/review/fable_r110r6_*): with two or more packs the TV showed the pack picked on the reader,
not the one the asking viewer looked at - the request names the pack, the reader's stream draws it without touching its
own chip, and the `tv` message names it so viewers draw the same one; the viewer's drawn picture stayed black (or froze)
while the stream player was not playing; a reader page older than 0.9.110 (its version is in every hello) is no longer
asked - the viewer makes the stream at once and says to reload BatRay on the reader.

**Round 7** (tests in test/review/fable_r110r7_*): the TV of a pack not on the reader's screen said "learning the
cut-off" for good - its cut-off is learned when the stream draws it; a chip tap on the reader moved the TV but the
viewers heard of it only at the 30 s repeat - a pack change is sent at once; Cast's title names the stream's pack.

**Round 8** (tests in test/review/fable_r110r8_*): round 7's Cast title change read a field the viewer's stream view
did not carry; a card closed on a viewer could still load the reader's video when folded and unfolded; a folded card
loaded the player again at the next repaint; a failing uplink sent a `tv` message every second (the key now says
"dropped or not", not the count).

**Round 9** (tests in test/review/fable_r110r9_*): while a Chromecast played the stream the card said nothing had
fetched it (Cast plays stream.mp4, counted in `subs`, not in pulls) - it now says a TV is playing; valid requests that
alternated start / stop each wrote a log line and a message to every viewer - requests are spaced per viewer whatever
the act and capped for all viewers (the owner's own stop always goes through), and refusals and plain answers go to the
asker only, logged as a summary.

**Round 10** (tests in test/review/fable_r110r10_*, r10b_*): answered requests were logged as "ignored"; a house-rule
gate had gone stale with round 9 (test.sh red); a network gap under a running stream logged three lines every 5 s
(the upload and status errors alternated on one dedupe) and a relay error logged - and sent the viewers - one message
per segment (the segment number made each a new error) - one dedupe per caller, the error kind without the segment
number, and the `tv` message keys on "an error or not"; Start, Stop, Start from one viewer inside 2 s left the second
Start unanswered - each viewer gets three handled requests per 10 s instead of a 2 s gap.

**Round 11** (tests in test/review/fable_r110r11_*): a failed status check put the stream's upload token (the query
of its URL) into the error text - the reader's log, its card and the `tv` message every viewer gets - errors now name
the path without its query, and the error kind strips any query or token; a relay that would not take a dropped stream
back was "revived" once per segment for ever (a log line and a `tv` message each) - a revival that gets no segment
through backs off 5 / 15 / 60 s without a new episode, and a 404 on the init segment ends the stream.

**Round 12** (tests in test/review/fable_r110r12_*): the answer to a start request - the nonce that lets its asker stop
the stream - was broadcast and retained, so any key holder could stop another viewer's TV; every answer under a nonce
now goes to the asker only (the room hears the plain broadcast); a stream that ended itself was always called "the
encoder kept failing" - the stream keeps why it died (encoder / picture / relay) and the reader and the viewers are told
that. A hunt for other secrets (TV token, room key, pub token) in logs, uploads, cards, viewers or the relay found none.

**Round 13** (tests in test/review/fable_r110r13_*): a viewer whose OWN stream died was told the reader phone's encoder
failed - a stream made on this phone says "on this phone"; a viewer reloaded while its Start was being answered could
never stop the stream it started - an unsure tab names its last start (kept over a reload) and the reader decides.

From the owner's viewer log of 2026-12-02 (Android 10, Chrome 158, mobile data, casting to a Google TV):

- **The TV stopped after the phone left the tab and came back.** A hidden tab's timers fire on whole seconds, so the
  frame loop ("sleep 1 s after each frame") made one frame every 2 s in the background, each still stamped as 1 s:
  the stream ran at half speed, the TV's player drained its buffer 9-14 s after the hide and started again at t=0,
  which is what the owner saw on coming back. Frames are now stamped by the real clock (`frameStep` in
  tv-logic.js: the slot of 1 / fps since the encoder began; a late wake skips slots and the previous frame lasts
  longer) and the loop sleeps until the next slot. The TV always gets as many seconds of video as went by. One log
  line when frames start coming late, one when they are on time again.
- **The first Cast tap always ended in "no TV list within 20 s".** The flow waits up to 4 s for the library's TV
  availability to flip, then asks for the picker anyway (0.9.46). Since 0.9.85 that wait ran inside the sheet's
  500 ms loop, which re-armed it with a fresh 4 s on every tick, so it never ran out. It now counts down one
  `deadline()`; a browser check taps once with a library that never flips and gets the picker at about 4 s
  (0.9.108 fails it). A gate in rules/batray.mjs refuses a relative `ms` inside the loop's arms.
- **The words.** Starting the stream said "the first picture reaches the TV after a few seconds" and "showing on
  TV" although nothing was cast yet. The panel now has Step 1 (start the TV stream, any network) and Step 2 (Cast,
  or the link in a TV browser / VLC); the toast says step 1 of 2 is done. On mobile data the panel says Cast usually
  finds TVs only on the TV's Wi-Fi (the owner's cast did start with Chrome reporting `cellular` at page start; the
  log now records every network type change and the type at each Cast tap). A line says to keep the tab in front:
  Chrome pauses a background page about a minute after it is left (that viewer froze 61 s after a hide), and then
  the TV stops.
- **The TV picture's header.** The clock (this phone's time when the frame was drawn) and "reading at HH:MM:SS"
  (the reader's clock for the reading) sit in the middle; the Cast icon on the preview covered the top-right
  corner where the clock was.
- **The log.** Two hours of casting wrote 6,172 "tv: seg/N" lines, 4,729 "tv update" and 3,798 "media info change"
  lines, which pushed everything else out of the 4,000-line log. Segment uploads: the first five, then one summary
  per 60 (`segLog`); the TV's player: a line when its state changes or its clock jumps back (`tvLogDecision`, a
  "restarted the stream" line).

## 0.9.108 (2026-12-01): the time-to-go line fits the picture

The owner set a 44 V cut-off on the n11 viewer; on his phone the line under the current read "go: learning where 44.0 V
is on t", cut off on both sides. The learning text is now as short as the other time-to-go lines ("learning the 44.0 V
cut-off"), and the line follows the rule of the corner stamps: wider than its room (250 in the landscape picture,
320 in portrait) it is squeezed with `textLength`, never cut off. A line measured while the card is hidden (length 0)
is measured again. Browser check in `batray_compat.mjs` (a forced wide font must stay inside the picture).

## 0.9.107 (2026-11-30): the tone's loop wrap is not a resume

The owner's n11 reader (Android, Chrome 157) logged "tone: playing again - the browser resumed it" 3,176 times in its
first hours on 0.9.106, one every 8.25 s: Chrome Android fires `playing` at each wrap of a looped `<audio>`. The
tone played on; the lines pushed everything else out of the debug log. `toneEvent('browser-played')` now says
something only after a real pause by the browser (`ts.retrying`); a replay of the 3,176 wraps is in
`test/batray_tone.test.js`.

## 0.9.106 (2026-11-30): a quiet tone keeps a reader running in the background

Owner: "if a quiet tone does not freeze, make it on by default, can turn off, near the cut-off setting". Chromium
freezes a hidden page only while it is not audible: Blink `PageSchedulerImpl::IsBackgrounded()` is
`!IsPageVisible() && !IsAudioPlaying()`; "audible" is an output level of at least -72.25 dBFS (`services/audio/
output_stream.cc`, `kSilenceThresholdDBFS`; the power is `10 * log10(mean square)`). Bluetooth, WebSockets and Web
Locks do not count (the reader of 2026-11-29 held all three and was frozen 60 s after a search tab came in front);
the keep-awake video's audio track is about -90 dB, not audible to Chrome either.

- `tone-logic.js` (pure): `toneWav(TONE)` = 8 s of a 30 Hz sine at amplitude 0.0063 (-47 dBFS, 25 dB over the
  threshold; peak under 1 % of full scale), 16-bit mono 8 kHz WAV, a whole number of cycles (no click at the wrap);
  over 5 s, so Chrome treats it as persistent media (`media/base/media_content_type.cc`): a media session that takes
  the audio focus - another app's media pauses while it plays. `toneWanted` (a reader that reads, reconnects or
  shares, with the setting on), `toneDecision(ts, {want, playing, retryLeftMs})`, `toneEvent` -> {line, retryMs},
  `toneSet`, `toneWord` (playing / off / held / tap / waiting / idle), `toneCheck` (the checklist item: off / held /
  tap = missing). `TONE_KEY` `batray_tone`: on unless '0'.
- app.js `toneRun()`: one loop, the only writer of the `<audio>` (made by the loop: a static element stalled at its
  metadata on its first `play()` in our browser tests; Fable could not reproduce it), of `toneS` and of the setting.
  The box, the media notification, `syncTone()` (called from `syncWake()`) and the element's `pause` / `playing`
  events only push into `toneKick`. Each turn reads whether the element really plays (`!el.paused`), so Chrome
  resuming the player itself, or a `play()` that answers after the 10 s give-up, is never missed. A pause by the
  browser is retried after 5 s, 15 s, then every minute (a `deadline()`, armed only while the tone is wanted: no
  spin); an autoplay refusal (`NotAllowedError`, a page reopened without a tap) waits for the next tap, says so under
  the keep-in-front note (`#frontTone`) and in the checklist. The media notification's pause / stop HOLD the tone for
  this page load (a headset key must not turn it off for good); its handlers and metadata are set only while the
  tone plays, so the page's other media keep their own pause. Log lines `tone: ...`; `tone=` in the heartbeat and in
  the reader status. Gate in `test/rules/batray.mjs`.
- Notes, right under the cut-off: the box (ticked by default) + what it is + the state. `#frontNote` says Chrome
  pauses a background page unless it plays sound and that the tone in Notes is for that; `#frontTone` says when it
  is off, held or waiting for a tap. A hidden reader with the tone playing gets "BatRay is in the background - its
  quiet tone should keep it reading"; if Chrome freezes it anyway, the freeze notice still comes: that is the
  evidence to look for in a phone trial (the log has `away:` and `freeze` lines).
- Fable review (same day), tests `test/review/fable_r106_loop.mjs` and the `Fable r106` cases in
  `test/batray_tone.test.js`: a 0 ms spin after a browser pause once unwanted; a tone left playing while the state
  said off; an unattended reopen reading "ok"; the pause handler left on the page's media session for good; a raw
  `Date.now()` back-off; writes from outside the loop; text claiming the tone plays when it may not, and a hearing
  claim stated as fact.
- UNPROVEN on a phone: whether Chrome Android keeps an audible reader unfrozen behind another tab / app / a dark
  screen, and whether Android keeps Chrome itself running then. Tests: `test/batray_tone.test.js` (WAV, level, seam,
  wanted, a replay of pause / refusal / tap / off), `test/browser/batray_tone.mjs` (the real page over a stubbed
  relay; Chrome's own decoder measures the level).

## 0.9.105 (2026-11-30): the background notice says the consequence first

Owner: "stress that the readings will stop soon, concise". Hidden: "BatRay: readings stop soon" / "BatRay is in the
background. Chrome pauses it in about a minute. Tap to return." Frozen: "BatRay: readings stopped" / "Chrome paused
BatRay. Tap to bring it back." (EN/TH, `awayFrozenTitle` new; "it reconnects by itself" was not true with
auto reconnect off.)

Fable review of the same day, each with a test (`test/review/fable_r105_*`): (F1) back in front also closes the
relay's "NAME stopped - tap to reopen" (tag `batray-reader-stopped`); (F2) a reader page that starts in front posts
`reader-visible` once (`awayStartClear`), so a notice left by a discarded or reloaded tab goes, and a tap on a
background notice whose tab is gone opens the reader, never a viewer; (F3) `awayDecision` takes `reconnecting` (a
pack's loop not idle: countdown / connecting / choosing - it freezes mid-reconnect too) and every no-notify reason is
logged; (F4) `#frontNotif` under `#frontNote` says no background notice can come while notifications are not allowed.
Not done, owner's call: a full-screen touch lock, an audible tone (Chromium's freeze exemption is audible audio only).

## 0.9.104 (2026-11-30): the reader in the background is told about

The owner's reader (Sony XQ-CT54, Android 14, Chrome 158), read over adb: at 21:23 someone opened a search tab, the
BatRay tab went hidden (wake lock released), Chrome froze it 60 s later (`freeze`: share socket 4004, both Bluetooth
links dropped), the screen timed out a minute after that, and nothing ran until the phone was unlocked at 05:59 -
the tab was still alive, frozen behind a New Tab. Nothing crashed and nothing killed it: a reader runs only while its
tab is in front. Now, when a reader that is reading or sharing goes hidden with notifications allowed, the page asks
the service worker (`reader-hidden`); 2 s later (`AWAY_WAIT_MS`: a page closed on purpose is gone from the worker's
client list by then) the worker shows "BatRay is in the background - Chrome pauses BatRay about a minute later and
the readings stop. Tap to bring BatRay back" (tag `batray-reader-away`, stays until tapped); at the `freeze` the page
sends `reader-frozen` synchronously and the words change to "the readings have stopped"; back in front
(`reader-visible`) clears it. A tap focuses that very tab (`data.client`), which reconnects by itself. Decision:
push-logic `awayDecision()`; log lines `away: ...`. Tests: batray_resume.test.js (decision), browser batray_push.mjs
2b over the real service worker (fails with the page's message removed).

Said where it is read (owner, 2026-11-30: "likely a lizard tapped the screen - make clear in the app, especially
connected, and the how-to, that screen off or another tab / app stops the reader; it must stay; BatRay is read-only -
to configure the BMS in the JK app press Disconnect or close this tab"): `#frontNote`, an amber box under the picture
whenever a reader pack is connected (with `#btNote`), EN/TH, and the first-connect toast (`T.frontToast` + the
Bluetooth line). How-to EN/TH: the reader-phone tip in bold, and a read-only line in Connect. Browser checks in
batray_ui.mjs (shown on the connected reader, hidden on a viewer).

## 0.9.103 (2026-11-28): a return does not wait for the old socket's close

Measured on the live room after 0.9.102: 5.0 s -> 0.97 s (median of 5). The app's own "back after" said 420-510 ms;
the other half second was the close handshake of the socket the freeze had closed (4004), still owed by the relay.
`serve()` now returns at a resume when its socket is not open (`Sock.open`), so the new socket opens at once beside
the closing one. The reopen log line says "reopening now (tab resumed)" or "in N s". Replay in
batray_presence.test.js; the heartbeat test that drives its loop with nudge() now expects the immediate reopen.

Live check, kept: `test/longrun/resume_live.mjs` (LIVE_URL or LIVE_URL_FILE = a share link; never commit the link)
plays a freeze and return on the deployed site and fails when the median is over MAX_MS (1500); 0.9.103 measured 0.42-0.49 s.

## 0.9.102 (2026-11-28): back to live in ~0.5 s, and "reconnecting" says how far it is

Owner: "coming back to the tab it says reconnecting for 3-4 s; show a percentage with the timeout; make it faster or
explain why". Measured on the live room (a viewer frozen and brought back, resume before the socket's close, as on a
phone): 0.9.101 took 5.0 s every time - the socket opens in 0.4-0.6 s and the relay's retained reading makes the view
live 5 ms later; the other 4 s were the reopen countdown. The tab's "I am back" (`nudge()`) and the close of the
socket the freeze had closed (4004) race; when the nudge came first, `serve()` spent it on a ping to the closing
socket and the loop then sat out the whole countdown. Now `nudge()` stamps `kickAt` and `retryWait()` skips the
countdown when the socket ended within `RESUME_FAST_MS` (10 s) of a resume - both loops, viewer and reader. One
fast try per return: a failed open counts down as before. Replays in batray_presence.test.js (resume before close,
close 0.3 s after a resume, the reader; a death a minute after a resume still counts down).

The viewer loop records its step (`state.step` = {phase wait | open | data, at, ms}: the countdown, OPEN_MS for the
socket, FRESH_MS for a fresh reading); share-logic `reconnectProgress(step, now)` turns it into a percentage over the
three steps (a step holds at 95 % of its share past its bound; 100 % is only "live") and the seconds left in the step;
the status line and the card say "reconnecting 40 % (connecting to the relay, up to 9 s)" / "step 2 of 3: ..."
(EN/TH), refreshed every second. The log has `live: back after N ms` for each reconnect.

## 0.9.101 (2026-11-28): two tabs, Now and History, for the reader and the viewer

Owner: "merge More into Now so it looks like the reader; History stays; two tabs for both". The More tab is gone:
its cards (cells, More, BMS settings, Notes, Alerts, Debug, Share / QR / TV) carry `data-tab="now"` and follow the
picture in the reader's order. `ui-logic.js` `TABS = ['now', 'history']`, `tabTap` / `backDecision` for both roles;
the tab CSS keys on `body.tabbed` (was `body.view`); `syncTabBar()` shows the bar on a viewer always and on a reader
once it shows readings (History lives in the readings block), and falls back to Now when it hides. Tests:
batray_ui.test.js (both roles), batray_ui.mjs (reader tabs + Back, viewer two tabs, Now carries notes and alerts).

## 0.9.100 (2026-11-27): the History chart fills its card on a desktop viewer

A viewer opens on Now, where the History card is hidden; a chart drawn then measured 0 px and kept the 200 px
minimum, so on a wide screen History showed a narrow chart in a wide card until the window was resized. Opening the
History tab now draws the chart again at the card's width (`renderTabs`). Browser check in `batray_ui.mjs` (fails on
0.9.99 with canvas 200 px in a 1074 px card).

## 0.9.99 (2026-11-27): the inverter cut-off as a pack voltage, learned from the pack

Owner: "my inverter doesn't talk to the BMS ... cuts at 46 volts for the sea hut, not the 10 % default"; then "I would
not want to guess that all LFP manufacturers are the same, so better learn from existing history ... if data is less
than 24 hours or a complete cycle, just say estimate not ready" and "viewer can set separate from reader, default from
reader". Notes offers the cut-off as a battery % or as a pack voltage (radio; reader keys `batray_cutoff_mode` pct|v,
`batray_cutoff_pct`, `batray_cutoff_v`). Time to go counts the BMS's battery %, so a voltage is placed on that scale by
what the pack's own stored history shows, nothing else - no chemistry curve (Fable reviewed the first learning rule,
"rows under the voltage, per UTC day": a real cut leaves 0-1 such rows, a midnight split, surges - all fixed):

- A cut, as the stored rows (one per 3 s) show it: a discharge row (i < -0.2 A) near the voltage (from 2 x `cutTol`
  under it to `cutTol` = 1 %, at least 0.3 V, over it: the inverter measures at its own terminals, with its own
  calibration), whose next row within `STOP_MS` 30 s stopped - over -0.1 A (idle or charging), or at least halved
  to under `STANDBY_A` 2 A (the inverter's own standby draw stays on the BMS; a motor start that ends at
  9 A is not a cut). A 1-2 s cut leaves one
  such row, and that is enough; a surge that dips under the voltage and goes on discharging is not a cut; a
  discharge that stops far above it (dawn) is not one either.
- `hist.cutDays(p, volts, days)` (worker op `cutDays`, SQL `cutDay()` with LAG/LEAD; the in-memory store
  `cutDayFromRows()`, the same facts): per stored day, the cuts, the hours of readings (time between rows, gaps over
  `GAP_MS` 5 min left out: a frozen tab is not readings), the first and last row (a cut across UTC midnight - 07:00
  in Thailand, the pack's morning low - is stitched from the two day files), the lowest discharge reading.
- `cutoff-logic.js` `learnCut(days, volts)`: the estimate = the median battery % of the latest `USE_EVENTS` 5 cuts of
  the last `LEARN_DAYS` 30 days. Not ready under `MIN_HOURS` 24 h of readings ('hours'), without a cut ('never':
  the note names the lowest discharge reading), without a history store ('store'), for the DEMO ('demo'). Not ready
  = no number and no red line; the picture says "learning" (not for 'store' / 'demo', where it never can).
- Past days are read once per voltage, `CUT_DAYS_PER_CALL` 4 per worker call (each kept as it comes), and kept for
  `CUT_CACHE_MS` 6 h; a delete, clear, restore or renewed corrupt file reads them all again, a viewer's received file
  that day only, the day that was today once more after midnight; today is read every `LEARN_MS` 10 min;
  a setting change reads every day again; a failed read is tried again a minute later, never from the next frame
  (Fable review: a fast-failing store had looped).
- The reader sends its setting in the hello (`cut`); a viewer uses it until it sets its own for that room
  (`batray_cutoff_view` = {room: setting}, never the reader keys), shown by `#cutSrc`, with "Use the reader's".

## 0.9.98 (2026-11-27): fixes from a second, independent read of every 0.9.95+ log

All 611 auto-uploaded logs since 0.9.95 (9 sessions, 3 readers) were read again
by a second reviewer. Fixed, each with a test:

- A remembered BMS after a reload: Chrome refuses `gatt.connect()` with "no
  longer in range" until it has seen the device advertise since it started (a
  reader log of 2026-11-26: 11 refused connects, then the chooser connected at
  once). `JkBms.open()` now watches for one advertisement (`ADV_WAIT_MS` 10 s,
  inside the attempt) and connects again.
- Alerts after a frozen tab: a viewer woken after hours fired 4-8 alerts from
  the reading it had before the freeze. A gap between ticks longer than
  `TICK_GAP_S` restarts every hold and repeat clock, and a rule about the
  reading is judged only on a reading at most `FRESH_S` (120 s) old; an old one
  keeps a fired rule's state (no repeat or recover) and restarts a hold not yet
  fired. `TICK_GAP_S` is 150 s (was 30): Chrome wakes a timer in a tab hidden
  for 5 min only about once a minute, and that tab must still alert.
- "Not charging in daylight" is not raised at or above `FULL_SOC` (95 %).
- "Server unreachable" / "Back online" alerts wait `REACH_HOLD_MS` 60 s (was
  10 s; 64 of 71 such alerts on one reader in two days cleared within 60 s).
- A viewer does not ask for a gap while the reader's answer is still arriving
  (a file half received, or a chunk within `GAP_REQ_MS`): the reader had sent
  the rest of the answer twice.

## 0.9.97 (2026-11-27): one log line per Bluetooth drop

The auto-uploaded logs of two readers (2026-11-24 to 11-27) showed the BMS
side ending the link (Chrome's "gatt disconnected" after a few seconds of
quiet, before BatRay's own 12 s stall rule), most often in the solar
charging hours on one of them, and nothing in the log said what the pack
was doing at that moment. Each end of a link that BatRay did not ask for
now logs one line, `drop (link fell|went quiet|time gap): up <time>, <n>
frames, last reading <s> s before, last notification <s> s before, soc,
V, A, MOS / T1 / T2 C, cell delta mV` (`dropContext()` in
status-logic.js), so later logs can show whether drops follow current or
heat. A link that gave no reading says "no reading on this link" (the
pack still holds the previous link's reading, which is left out). The
person's Disconnect and a new pick log no such line. The reconnect timing
is unchanged.

## 0.9.96 (2026-11-24): the JK parser is Rust, shared with the server side

Owner ask: one JK parser for BatRay and its server side (MantaRay, the SleeperRay ESP32 readers'
backend). `rust/jkbms` (no_std, no allocation, GPL v2 like the rest) is the port of this app's decoder:
framing (resync on the header, ACKs, "AT" splices, bad checksums, spliced windows), device info,
settings and cell info in the three layouts (JK04 floats, JK02_24S, JK02_32S, with the firmware hint
and the cell-sum cross-check). It writes JSON with the same keys and numbers the JavaScript decoder
produced; the page loads it as WebAssembly embedded in `jkbms-wasm-bytes.js` (38 KB, no imports, no
fetch) through `jkbms-wasm.js`, and `jkbms.js` hands those functions out under the old names.

- The JavaScript decoder is kept, frozen, as `test/batray_jk_oracle.js`. `test/batray_jk_parity.test.js`
  holds the two equal (deepStrictEqual: NaN and -0 count) over every real frame with 11 hints, more than
  2000 mutated frames and 150 randomly chunked streams; it also fails when the wasm was not rebuilt
  after a Rust change (`rust/jkbms/build_wasm.sh` writes `wasm.sha256`).
- One behaviour change: a frame shorter than 300 bytes now throws a RangeError (the JavaScript decoder
  read past its end and returned partial values). Every frame BatRay decodes comes from the framing and
  is 300 bytes.

## 0.9.95 (2026-11-23): no screen sleep

Owner decision: the reader keeps the screen on whatever the phone's battery. A slept screen lets Chrome freeze the
page (the logs: about a minute after it is hidden, until someone brings it back), which ends the readings - so the
0.9.91/0.9.92 low-battery release (`wakePowerOk`, `wakePowerStep`) is removed. The phone's unplugged / low alerts to
viewers (`phonePowerEvent`) stay: they are how a power cut is noticed. `test/review/opus_r1_battery_wake.mjs` now
checks the lock is still held after 6 min unplugged at 15 %.

## 0.9.94 (2026-11-23): review round 4 - another tab's vanished logs are not "the storage went away"

Browse lists every tab's log files; a closed viewer store freed meanwhile (midnight clean-up, a Delete in Browse)
made Delete / Upload on its stale row look up a missing directory, and that NotFoundError restarted this tab's
healthy store with a false "storage went away" line. The worker's `otherLogDir()` answers null for a missing
other-store log directory (`logRead` -> empty, `logRemove` -> false), as `fileBytes` / `remove` already did for
files. Test: test/review/fable_r4_notfound_other_store.mjs.

Also (O4-1): after a wipe the store came back on an empty today file and `initHistory()` numbered today from 1
again, while every viewer held today's rows 1..N under the reader's ids - `replicaDecision` took each new row for a
re-send it already had, so viewers lost the readings until the numbering passed N (up to a day). A re-init on the
same UTC day now keeps `nextId = max(maxId + 1, the id it had)`. Test: test/review/opus_r4_wipe_numbering.mjs.

Round 5 (F5-1): the corrupt-live path (a damaged today file renewed) had the same defect - the reader numbered the
new file from 1. It now numbers on from its counter; the browser history test expects the next id, not 1. Test:
test/review/fable_r5_corrupt_ids.mjs. Round 5 otherwise found nothing (Opus: no provable finding).

Round 6 (F6-1): those kept ids made a today file start above id 1, so a viewer with nothing of today never saw its
copy as complete (the run is counted from id 1) and asked for, and was sent, the whole day every ~6 s until midnight.
`receivedContig()` (history-logic): a received file whose `after` is within the copy's complete run makes it complete
to the file's last id - the reader sends everything it has above `after`, whatever ids it lost. A "0 new" answer no
longer resets the gap asks. Test: test/review/fable_r6_today_resend.mjs (+ unit cases in batray_review_r1.test.js).

Round 7: (F7-1) Browse > Delete of today and Clear on the reader still numbered today from 1, and a reload while the
renewed file was empty would too (the kept counter lived in memory only). The reader now keeps an id mark
`{day, next}` in its tab state (`tk('ids')`, written after each flush; `idMark()`), and init takes
`max(maxId + 1, the mark)`; delete / Clear reset only the row count and run. (O7-1) Past days had no closed run: a
day the reader lost rows of went to a viewer again in full on every ask. A viewer now keeps the run each received
file closes per day (`tk('done')`, `parseRuns` / `pruneRuns` / `haveContig`) and reports it; a mark counts only while
its day file still reaches it, marks of deleted days go at each ask, and a wipe or a Clear drops them all. It also
ends the one full resend of a renumbered today after a viewer reload. Tests: test/review/fable_r7_delete_today_ids.mjs,
opus_r7_past_day_resend.test.js (models the new ask), unit cases in batray_review_r1.test.js.

Round 8: (O8-1, older than 0.9.94) a reader tab that opened a share link in the same tab kept "this tab, as before"
and became a viewer on the reader's own day files - the other room's rows mixed into the reader's store (and sent on
to its own viewers), the viewer's run claiming rows it never had. `sameTabFits()` (tab-logic): this tab's store only
for the same role and, for a viewer, the same room; else the normal adopt / new path (back as the reader it adopts
its own store again). (F8-1) the id mark was written only at the flush, so a killed page restarted below ids viewers
already held; `idReserve()` reserves `ID_BLOCK` = 64 ids ahead when the next id passes the mark (one small write per
64 rows; a restart skips at most 64 unused ids). Tests: test/review/opus_r8_tab_role.mjs, fable_r8_id_mark_lag.mjs.

## 0.9.93 (2026-11-23): review round 3 - a store whose files vanish starts over

Both reviewers, independently, proved the year sim's "store broken for good" (every log write and new-day insert
failing with NotFoundError, never healing): the site's storage removed under the running page - "Clear site data",
Android's Clear storage, or Chrome evicting a non-persistent site under disk pressure (the sandbox disk was 96 % full,
headless reports persisted=false). The worker kept its directory handle and the pool's access handles to deleted
files; inserts into an open day kept answering ok and were lost at the next reload. Now: a NotFoundError from any
store call is `storageGone()` - a fresh worker takes a fresh pool, and when it answers the app hears `onBackend('opfs')`
(today's counters and the log store again; queued rows go into the new files); the worker drops its cached directory
on such an error; and the app checks once a minute that the pool directory is still there (`hist.alive()`), since
writes into a deleted file do not fail by themselves. Tests: test/review/opus_r3_store_vanished.mjs,
fable_r3_store_wiped.mjs (CDP Storage.clearDataForOrigin).

## 0.9.92 (2026-11-23): review round 2

Every finding again came with a test that failed on 0.9.91 (test/review/*_r2_*); all pass now.
- **A frozen viewer leaves the room** (F2-1): `Viewer.suspend()` on freeze, nudged on resume - one forgotten viewer tab
  had kept the reader publishing every frame.
- **A socket still opening at a freeze is closed too** (O2-2): `openSock(url, signal, onSock)` hands it over as
  `opening`; it had joined the room for the frozen page (round 1's F1 again).
- **Last words leave before the freeze** (O2-4): each status tick also encrypts a "freeze" copy
  (`prepareLastWords`), which `suspend()` sends synchronously before the close; a publish still encrypting is counted
  dropped, not sent.
- **The power rule is steady** (O2-1; removed in 0.9.95, no screen sleep at all): `wakePowerStep` let the screen go
  only after 5 min off the charger without a break at or under 20 %.
- **Back-off**: a round whose link gave no reading counts as failed (F2-2: a BMS that connects but never streams was
  reconnected every 23 s for ever); a stop / Cancel / fresh Connect starts the count over (O2-5).
- **Push sign-up** (F2-3): one at a time (`pushTask`), each browser step under 30 s (`stepWithin`), a hang is logged
  as a failure.
- (O2-3 is moot since 0.9.95: the screen no longer sleeps at low battery.)

## 0.9.91 (2026-11-23): review round 1 - the reader tab that is lost or does not come back

Two independent reviewers (Opus, Fable) read the 57 uploaded logs and the code; every finding came with a test that
failed on 0.9.90 (test/review/, run with `test/review/run.sh`; they all pass now). What the logs say ends a run:
Chrome freezing the hidden page about a minute after it is hidden (until someone brings it back: 1.7 h to 22 h),
Chrome updates (5 of 17 unclean ends), and power (a phone at 1 % not charging). Memory was 8-22 MB at every end.

- **Freeze lets go of both links** (F1, F5): on `freeze` the share socket closes with 4004 'frozen' (the relay records
  the end, viewers read "Chrome froze its page", the "reader stopped" push can fire) and each connected BMS link is
  voided and closed (`bms.drop`: the BMS's one slot is free, the stack stops queueing notifications). The loops
  reconnect on `resume` (the share at once). The encrypted last-words status cannot leave a page being frozen.
- **A half-open share socket in a throttled hidden tab** (O2): only the first long turn gap counts as the page's own
  sleep; the ping sent then is owed an answer, nothing for SIG_DEAD_MS = reopen.
- **The wake lock lets an unplugged phone live** (O1; reversed by the owner in 0.9.95 - the screen stays on): not
  charging and at or under 20 % (`wakePowerOk`), the screen could sleep.
- **Reconnect back-off** (O4): consecutive failed rounds double the countdown 10/20/40/60 s (`backoffS`); a link
  resets it, a tap connects at once. A night of 650 connects an hour becomes ~1 round a minute.
- **Resume**: a stray tap within 500 ms of any sheet is ignored and the resume sheet ignores the backdrop
  (`backdropDecision`; F3/O3: a log shows a resume cancelled by a tap 82 ms after the sheet opened); getDevices()
  has a 2 s deadline everywhere (`devicesWithin`, F2).
- **Load**: with no viewers a reading goes to the relay once per pack per 3 s (`dataPublishDue`, F4: ~0.4 GB a day
  per pack before); history asks are planned one at a time, one per socket per 4 s (`askDelayMs`), and a transfer
  queue keeps plans for at most as many sockets as the room has viewers (`queueMerge`, O5, O6).

## 0.9.90 (2026-11-23): three fixes from the uploaded logs of 21-23 Nov

1. **History sent again in full on every ask.** A past day whose ids start above 1 (the reader's 2026-10-01 holds
   31961..53541) has contiguity 0 on both sides, so `transferPlan` resent all of it at every link-up and every
   10 min (55 chunks, each "0 new"). The viewer's `have` now carries the day's row count; the same count and the same
   highest id mean the same rows (a viewer only holds rows from this reader), and the day is skipped.
2. **"Reader offline" for the viewer's own sleep.** A viewer tab that slept 44 s in the background judged the reader
   silent for those 44 s on waking and alerted "Reader offline", then "Reader online" 4 s later. `serve()` now calls
   `onSlept()` on a detected sleep and the viewer restarts its silence watch at the wake; a reader that stays silent
   after it is still caught by the 35 s rule.
3. **One pack listed many times in the resume record.** Without getDevices Chrome gives the same BMS a new id each
   session, and the intent kept one entry per id (8 for one pack in a log). `intentEvent` replaces a pack of the same
   name when ids are not stable, and `resumePlan` names each pack once under "needs a tap".

## 0.9.89 (2026-11-21): a viewer's log upload brings the reader's log along

Owner ask: "if reader already debug on, a viewer can try get it within timeout if connected on upload debug log of
viewer so comes together". After the upload warning, a viewer whose reader is live sends `{type:'log-req', nonce}`
(relay room.rs forwards only the nonce and the asker's id, viewers only); the reader decides with `logReqDecision`
(log-logic.js): its debug log off -> answers `why:'off'` (a viewer can never switch it on), a recent upload (2 min) ->
the same id again, else its auto upload now (single flight with the 15 min loop). The answer is a `log-id` envelope
to that viewer only, never retained (`slotOf` null). The viewer waits `READER_LOG_WAIT_MS` 20 s, writes
`readerLogLine()` into its own log (so its upload names the reader's id, "off" or "no answer"), and the done toast names
both ids. Tests: log/presence unit tests, relay unit + live, browser batray_status.mjs section 8 (both sides).

## 0.9.88 (2026-11-21): debug on = said at every start, and uploaded every 15 min

Owner ask: "if debug is enabled, toast that and auto upload every 15 minutes". While the bug button is pressed, every
start shows a toast (kept on this device, uploaded to clearevo.com every 15 min, the bug button turns it off), and
`autoUpload()` sends the lines logged since the last auto upload under the device header (`autoUploadPlan` /
`autoUploadDone` in log-logic.js: a cursor in lines of this page load, a refused upload leaves it so the next carries
the backlog, lines that left the 4000-line ring are counted, the stored file keeps them). The cursor starts at the tap,
so lines logged while the switch was off never go out. Quiet: a log line per upload, no toast. Relay log caps went to
12 per address per hour and 2000 a day (a reader and a viewer behind one router upload 8 an hour). Tests: unit replay in
batray_log.test.js, browser batray_log.mjs (`?test&autoup=<ms>`), the year sim counts the uploads.

## 0.9.87 (2026-11-21): a viewer pack the reader lost Bluetooth to

A viewer log (Android Chrome, two packs) showed the stream up, the reader
online and streaming s-01, and its Bluetooth link to m-00 down for 12 h. The
viewer opened on m-00 (its retained reading was 12 h old) and said "viewing
m-00 live" on the status line and "Reconnecting to the live stream…" on the
card: both judged the stream, not the pack. Now `remotePackState()`
(share-logic.js) keeps three things apart - the stream, the reader, the
reader's link to this pack (the `connected` flag of the reader's pack list) -
and the status line and the card say which one is down, with the time of the
last reading. `viewPackPick()` opens the viewer on a live pack; a chip the
person taps stays chosen. Replay of the log in batray_share.test.js, browser
check in batray_status.mjs (section 6b).

## 0.9.86 (2026-11-05): a reader that runs for a year

- **Why** (owner: "the reader is supposed to run 24/7 - any accumulation, out of memory, anything for running a
  month or a year at a time that can make the program stop is a problem. Fork an Opus and a Fable agent to review
  and make tests for each finding instead of just arguing; fix, let each review again, until no more findings;
  use a reader log as a template to simulate a year in an integration test, run it between each loop and before
  the final deploy").
- **How it was found**: two independent reviewers, four rounds; every finding came with a test that failed on
  the code of that round (`test/longrun_opus.test.js`, `test/longrun_fable.test.js`, browser `test/browser/
  longrun_*.mjs`, relay `src/longrun_opus_tests.rs`); the fixes were reviewed again by both until neither found
  anything. 20 distinct problems, 6 of them found by both independently.
- **A year in the real page**: `test/longrun/year.sh` runs `test/browser/batray_year.mjs` - the real page for a
  simulated year without a reload, a fake JK BMS over fake Web Bluetooth, a fake relay, the real SQLite store,
  the debug log on. Each day replays the event mix of the owner's own reader logs (`test/longrun/reader_good_day
  .json`, and every 30th day the worst night on record, `reader_bad_night.json`: 480 refused connects and 150
  drops an hour - numbers only, made by `profile_from_log.mjs`), seeds the day file to a real size, then jumps
  the clock (page and worker) to the next UTC day. It checks every day that the reader is connected, sharing and
  storing again, and over the year that the page heap after a GC, DOM nodes, listeners, the log ring, log files,
  queues, localStorage, the day listing's time and the worker's memory do not grow. A/B on 120 days x 17280 rows:
  the 0.9.85 worker went 89.6 -> 314 MB (an "Aw, Snap" within months on an old phone), 0.9.86 stays at 10.9 MB.
- **What would have stopped the reader** (fixed):
  - the day listing (at start, every midnight, every viewer's history request) opened and scanned EVERY day file
    and kept them open; a year of two-pack days passed its 8 s deadline, and a timed-out start left today's
    counters at 1 so every new row was dropped as a duplicate until midnight. Now: a past day's facts are cached
    (and kept in `dayinfo-<store>.json`, rewritten at every write that forgets a day), only days strictly before
    this device's today are cached, today's counters are read first and on their own;
  - no past-day database stays open: `visit()` closes a past day after every op that needed it, whoever opened
    it, and a walk is not "use" for the idle clock; the waiting trend card asks for its two days, not every file
    every 5 s; page cache 512 KB per database (an open day cost ~0.25 MB + its cache, and wasm memory never
    shrinks);
  - the store gave up retrying after an hour (memory-only = nothing kept, no debug log): it now tries for as long
    as the page lives;
  - one throw in an app hook ended the share loop for good while the chip said live: hooks guarded, a supervisor
    restarts a failed loop and closes its socket;
  - the Show on TV muxer kept every fragment (~34 MB a day): the vendored mp4-muxer has a marked `live` option;
  - a BMS out of range ended every round in the "Bluetooth was off" stuck sheet: the stuck rule uses the oldest
    UNSETTLED connect on the monotonic clock;
  - a phone clock set back stretched countdowns and stopped storing for that long: `sync.js` `deadline(ms)`;
  - `persist()` without a deadline, refused rows capped per day only (now 5000 over all days), an upload whose
    bytes were all sent reported as "cancelled", a viewer's history request opening every past day, a restarted
    viewer loop's old socket queueing every message, `initHistory` running twice.
- **Relay**: a reconnecting reader's replaced socket (4000) closing said "no reader" next to the new one; a
  replaced socket still listed made the reader's own drop look live with no end and no push; a replaced
  socket's late close recorded a second end (a second push). The room now marks the sockets it replaces
  (attachment) and counts only unmarked ones (`room::live_now`).
- `?test&connsec=N` (test only): one second of the connection loop = N ms, for the year simulation.

## 0.9.85 (2026-11-01): the app shell's round 3 - no callback lifecycles left

- **Why** (owner, after 0.9.84: "go ahead with the cast thing and any other not following house rules in batray
  app yet so I can test together"). 0.9.84 had left the cast flow, the wake lock and a dozen awaiting button
  handlers as callbacks, timers and hand-rolled promises.
- **Cast to TV is one flow per tap**, `castFlow(run, test, signal)`: load the library, wait for discovery, the
  picker, the load, the TV's player, then the result until the sheet is closed - straight through. Every wait is
  one `select` over the work, the sheet closing and a 500 ms tick (the progress bar and each phase's budget,
  decided by cast-logic as before). The library's callbacks only fill latches: `castSdk` (its ready hook / the
  script's error), `castFlip` (discovery has spoken), `castTv` (a Channel of the TV's player states). A run has
  a stage: `active`, `detached` (the user cancelled but Google's library still holds the picker request or the
  load - its late answer still sends the stream, hint only; a tap meanwhile says "an earlier tap is still
  waiting"), or `settled` (the result on show; a new tap takes over). The media-session poll is its own short
  loop (`watchCastMedia`, 3 s, 2 min, the next load ends it). Gone: `castGen`, `castWaiters`, the 500 ms
  `setInterval`, the 3 s `setInterval`, the library-load and discovery promises.
- **The wake lock is one loop**, `wakeRun()`: `syncWake()` only pushes into a Channel (so do the lock's
  `release` and the video's `pause`); the loop computes what is wanted, asks for the lock (10 s bound), keeps
  the back-off, plays or stops the keep-awake video (5 s retry after the browser paused it) and is the only
  writer of the lock, the video and `wakeS`.
- **Smaller ones**: the 10 s reach hold is a loop (`reachRun`); the sheet's answer is a latch (`endSheet`); the
  log upload waits on a latch filled by the XHR's events, with a 2 min timeout (a stalled uplink held the button
  for good); the history store's worker calls wait on a per-call latch with the deadline (no timer per call);
  the worker's init, directory memo and op dispatcher are named async functions using sync.js `sleep`.
- **Buttons that await go through `onTap(el, what, fn)`**: one run at a time per control (a second tap while it
  runs is logged and ignored) and a failure is logged instead of escaping as UNHANDLED (the alerts' "Chrome
  notifications" checkbox threw that way when permission was refused; it now toasts the reason).
- **Fetches with no deadline got one**: the ntfy send and the watchdog arm / disarm (10 s), the push key and
  push subscription calls (10 s).
- **The ratchets are at zero** for `.then(`, async callbacks and `new Promise(` in every shell; the only own
  timers left are seven fire-and-forget UI ones (toast hide, three blob URL revokes, two reloads after a settings
  restore / reset, the copy-label reset). A gate in the rules file holds the loops (the picker request, the load
  and the wake lock request happen only inside their loop; the old timers and counters stay gone).

## 0.9.84 (2026-11-01): the rest of the house rules, and a bug review of every area

- **Why** (owner, after 0.9.83: "check what other parts are still not following house rules, and check for bugs and
  reliability so I can test in one go"). Four independent reviews (Bluetooth, TV / Cast, live share, history /
  storage) read the code without the author's conclusions; every finding below was checked against the code first.
- **`sync.js`**: `Channel.ready()` / `take()` - the arm for `select()`. `next()` as an arm takes the item the moment it
  runs, so when another arm won the same turn the item was lost: a Disconnect tapped as the link fell came back as a
  reconnect, a socket message could vanish in a turn the 2 s tick won. Every select arm over a channel now only
  waits; the loop takes the item once its arm won (gate in `test/rules/batray.mjs`). `every(ms, job)`: a periodic
  job as a loop - the next run starts after the previous one ended (setInterval let a slow flush overlap the next).
- **Periodic jobs are loops**: history flush, log flush, memory line / measure, the 1 s age tick, the heartbeat, the
  TV preview check and the alerts tick (app.js 27 -> 15 timers, all one-shot UI timers now).
- **TV (`tv.js`)**: three loops under one stop signal - frames, the status poll, the uploader over a queue (each PUT
  ends after 15 s; past 20 queued the oldest segments are dropped; segments are numbered when sent, so a drop leaves
  no gap in the playlist). A stop while `start()` waits on the relay ends `start()` there (an encoder and two loops
  had been left running for good). A dead or wedged encoder (Chrome reclaims a hardware codec) is rebuilt, a new init
  first; five rebuilds within an hour stop the stream and say so. The poll, the encoder flush and the DELETE have
  timeouts. App: one AbortController per preview (every start had added ten more listeners to the same `<video>`,
  and an old retry could put a stopped stream's URL back); an old stream's state no longer repaints the card; each
  cast tap is its own generation (an earlier tap's tick, sheet answer or media watcher could end a newer flow).
- **Bluetooth (`conn.js`, `jkbms.js`)**: a connect that answers after its attempt gave up (Cancel, the 15 s) is closed
  once it has settled - it had stayed up with nobody serving it, holding the BMS's one Bluetooth slot, and the
  Disconnect tap was ignored in idle; idle closes any link still up. A loop that dies on an error goes back to idle
  (it had frozen the pack until a reload); a hook that throws is logged, the loop goes on. `getDevices()` has a 2 s
  deadline. The attempt's 15 s and the countdown are wall-clock deadlines (a throttled hidden tab had stretched
  them to minutes). One
  notification listener per characteristic object. The button, card and chip follow the loop's phase, not
  `gatt.connected` (a link still in service discovery had shown "Disconnect").
- **Live share (`live.js`)**: a share cancelled while it starts ends there (its loop had started anyway and its
  socket fought the next share for the room); the start's fetches time out after 10 s, and the resume reconnects the
  BMS without waiting on the share. A viewer judges a reader whose socket is in the room but sends nothing for 35 s
  as offline (Android froze the tab with its socket up; the relay answers pings by itself, so the room said "live"
  for hours). A page that slept (a frozen tab, timers once a minute) pings before judging its socket instead of
  tearing a healthy one down; the retry countdown is wall-clock. The app's own envelope errors are no longer
  reported as decrypt failures; a retained reading's age counts from the relay's clock; each remote pack keeps the
  reader's own connected flag; a transfer keeps its own record (an old one's `finally` had wiped a newer one's); a
  chunk 0 restarts the assembly (a file sent again after a drop was lost for a round).
- **History (`history.js`, app)**: the chart asks every day of its window (after 00:00 UTC the live day was missing
  until a reload); rows read while the store opens get their ids once today's file is read (they had been numbered
  from 1 and dropped as already stored); the batch in flight is spilled at pagehide too; a full disk is recognised
  as the pool reports it (SQLITE_FULL / IOERR); a corrupt live file renumbers every queued row of today; a failing
  chart query backs off 30 s (it had re-run on every frame). The store restarts its worker only when it has been
  silent 20 s (a slow worker still answers, and killing one mid-wasm keeps its files locked until a reload); a failed
  first open stops its worker; memory-only tries the store again every 2 min for an hour; after pagehide the store
  refuses calls (a log flush there had started a fresh worker) and reopens through its gate on a back/forward-cache
  return. Lines of a failed debug-log write go back to the queue (the newest MB).
- **Second review (Fable, against the purpose and the house rules)**: a store whose FIRST open failed never tried
  again (the retry loop ran only while the backend said memory, and it still said none), and a store that opened on
  a later try was thrown away by the app (it read the first open's answer, `hist.ready`, instead of `hist.backend`):
  the History card said "not stored" and the debug log was dropped for the session while SQLite was open. Both fixed,
  a store test and a gate hold them. A viewer asked for today from id 0 on every open (history not started yet): it
  now asks once the store is ready. A pack on a viewer is live only with a fresh reading (a frozen reader keeps its
  socket for up to 35 s; the chip had said live over an hours-old picture). Restored settings strings are escaped in
  the alerts form. The flush in flight is a promise, a second viewer's history request queues beside the first one's,
  the share's 10 s snapshots and the TV start are loops / one handle each.
- **Not changed, on purpose**: a viewer judges a live reading's age by the reader phone's clock (a phone more than
  15 s wrong would see every reading as stale - phones on Wi-Fi keep NTP time; a relay timestamp would fix it, a relay
  change for later); the reader's "last words" on freeze / pagehide go through async encryption and rarely leave a
  page that is going (a browser limit); the 7-day query still runs over every day file in one call.

## 0.9.83 (2026-11-01): the Bluetooth connection is one loop per pack

- **Why** (owner, after 0.9.82 worked: "do the restructure of the Bluetooth code as per house rules - Linux kernel style,
  one loop, countdown latch"). 0.9.82 fixed the seahut race with a guard; the structure that allowed it was still
  there: the GATT callbacks, a 4 s watchdog interval, a countdown interval, an attempt ticker and a retry timeout each
  fed events into one state object (`connEvent`), so two of them could act on one link at once. Now there is nothing
  to guard: one loop owns the link.
- **`conn.js`** (new): `BleConn.run(signal)`, one per pack, started by the first command (`p.conn.tell(cmd)`):
  idle -> choosing -> connecting (up to 3 tries) -> connected -> countdown, and stuck. The phase is where the loop
  is; it is the only writer of `p.cs`. Every wait is `select()` over the stop signal, a `sleep` and the command
  channel - the countdown is a latch waited with a timeout each second (Java's `CountDownLatch.await(1 s)`, the
  kernel's `wait_event_timeout`). The connected phase looks at its own link every 250 ms and on the device-info
  answer: the handshake, the startup re-asks, the silence nudge and the stall check are one pure step,
  `jkbms.js` `linkStep()`; the stall check cannot judge a link that is still being built, because it runs only
  inside the loop that is serving a connected one. `start()` refuses a second loop, `stop()` aborts it.
- **`jkbms.js`**: the GATT port of one link plus the frame codec, no timers and no hand-rolled promises. `open(device,
  signal)` sets one link up step by step, each step re-checking the signal and that the link is up; the browser's
  connect is tracked (`pending`, settled when every queued connect has) and never cancelled (0.9.81). At the
  boundary the browser's callbacks only set Flags: `down` (gattserverdisconnected), `voided` (a chunk after a gap no
  live link has: queued while the tab was frozen), `infoSeen`. `drop()` / `close()` close a link that is up, never a
  pending connect.
- **`conn-logic.js`**: the pure tables - `cmdIn(phase, cmd)` (what a tap means in each phase), `retryDecision`,
  `afterEnd` (what follows a failed round, a fall, a stall, a frozen tab's queue, a settled stuck connect) - and
  the views (card, chip, button, wake). The event machine `connEvent` and `watchDecision` are gone.
- **`app.js`**: hooks only (paint the card and status, the chooser, toasts, the stuck sheet); no Bluetooth timers
  (27 timers left in the shell, from 32), no `connAct`. Buttons, the adapter, the auto-reconnect switch and the
  resume call `p.conn.tell()`.
- **Gate** (`test/rules/batray.mjs`): one `run(signal)` in conn.js, `start()` refuses a second loop, app.js writes no
  connection state (any `cs.x =`, `++`, `--` fails), no event machine names left, no timers or `new Promise` in
  conn.js / jkbms.js, the disconnect callback only sets its Flag. Ratchets lowered: jkbms.js 0 timers / promises /
  async callbacks.
- **Tests**: `batray_conn.test.js` drives the real loop over the real `JkBms` port and a fake Web Bluetooth device on
  a fast clock, one replay per log: 2026-09-18 (two refusals, one chooser, three attempts; 0x97 then 0x96), 0.9.42 /
  0.9.69 (no device info, the startup re-asks), 2026-09-16 (a quiet link dropped, 3 s countdown, back), 2026-10-29
  (a service discovery three times the stall limit is never dropped; a link that falls during discovery is retried by
  its attempt, no countdown beside it), 2026-09-17 (Reconnect now = exactly one attempt), the picked device that
  refuses (5 s countdown, never the chooser again), the remembered BMS, Cancel / auto-off / Bluetooth back, the
  person's Disconnect, Connect while connected, a frozen tab's queue, 2026-10-07 stuck (no gatt.disconnect() on a
  pending connect, no retries, a tap explains it again, settled -> on). `batray_jkbms.test.js`: the port's Flags,
  `open()` re-checks and pending tracking, `linkStep`.

## 0.9.82 (2026-10-31): the stall watchdog no longer kills the link a reconnect is still building

- **Why** (owner's seahut reader log, 2026-10-29 20:53 to 10-30 10:28 UTC, 0.9.80, Chrome 156 on Android 10): "very
  frequently connecting and reconnecting". In 13.5 h the phone got a GATT connection to the BMS 2561 times; 2 of them
  got as far as the service. 1760 were dropped by BatRay's own stall watchdog (every 4 s) a median 1.7 s after the
  server connected (p10 0.5 s, p90 3.7 s), while service discovery was still running (1.4-1.8 s when it worked).
  The watchdog judged the half-built link by the last frame of the link before - 34 h old - because the connect time
  it compares with had been cleared by the earlier stall and is only set once the attempt finishes. A drop also
  started a reconnect countdown beside the attempt still in flight (`attempt-failed -> ignore (not connecting)` 2220
  times). Once in that state, a link survived only when no watchdog tick fell inside its discovery window. The other
  6509 failures are Android's own `Connection attempt failed` (status 133): the radio, not this code.
- **One owner per link**: while an attempt runs, the link it builds is the attempt's alone; it ends it itself (ok,
  failed, its 15 s timeout). `conn-logic.js`: `link-stalled` acts only in phase connected on a link with its own
  connect time (`watchDecision()` for the watchdog), an attempt starts with no connect time, and `gatt-disconnected`
  while choosing or connecting is left to the attempt (its GATT call rejects and `attempt-failed` retries or counts
  down). `jkbms.js`: `linkGone()` never judges a link without a connect time; `connect()` does not report a link that
  dropped during setup as connected.
- **The debug log lost lines**: lines logged while a log write was in flight were emptied with the batch after it
  (`logTake()` now takes the batch before the write). The same reader log lacked exactly the lines that showed which
  flow started an attempt.
- **A reload kept its own store only by luck** (0.9.77 bug, found by the resume browser test reloading 1.5 s apart): the
  page being replaced still holds the tab's lock for a moment while it unloads, so the reload took itself for a copy
  of an open tab and every reload of the reader alternated between two stores (two histories, two share links, two
  resume plans). A tab that kept its id now waits up to 3 s for its own lock (`RELOAD_WAIT_MS`); a copied tab's
  original never lets go, so the copy still gets a store of its own. `batray_tabs.mjs` reloads the reader four times
  1.5 s apart.
- Tests: replays of the log's timing in `batray_conn.test.js` (every discovery time from the log at every watchdog
  offset; a drop during discovery), `linkGone` in `batray_jkbms.test.js`, `logTake` in `batray_log.test.js`; browser
  `batray_freeze.mjs` connects with a 9 s service discovery after a stale link (the 0.9.80 code drops it every 4 s,
  exactly as in the log).

## 0.9.81 (2026-10-08): a reconnect with Bluetooth off no longer crashes Chrome - it says what to do

- **Why** (owner's reader phone, 2026-10-07 21:36, Chrome 154 on Android 14): airplane mode was toggled while the
  link was down; the 10 s auto reconnect ran `gatt.connect()` while Bluetooth was still coming up; Android's
  `connectGatt` returns null when the adapter is not ON (every release, 9 through 16), and Chromium's
  `BluetoothDeviceWrapper.connectGatt` wraps that null without a check; 15 s later our connect timeout called
  `gatt.disconnect()` to cancel the pending connect and Chrome died with a NullPointerException in the browser
  process (dropbox `system_app_crash`, `ChromeBluetoothDevice.disconnectGatt`). Same code in Chromium main today. The
  page has no way to see adapter power on Chrome Android: `getAvailability()` is presence (always true),
  `availabilitychanged` is not implemented, `getDevices` / `watchAdvertisements` are absent.
- **jkbms.js**: the connect timeout rejects on our side only and never cancels the browser's pending connect (the
  one unguarded `gatt.disconnect()` is gone; every other one already checked `gatt.connected`, false while pending).
  `_gattConnect` watches the oldest pending connect: past `STUCK_MS` (45 s, Android itself settles a connect within
  ~30 s with the adapter on) it emits `stuck`; `settled` if it ends after all. Retries queue behind the pending one in
  the browser, so they stay harmless.
- **conn-logic.js** phase `stuck`: no retries, no countdown, a tap shows the sheet again; `gatt-connected` or
  `connect-settled` leaves it. **ui-logic.js** sheet `btStuck`: close all Chrome tabs (or the multitask button and
  close Chrome), then open BatRay again with Bluetooth on - a reload or a new tab talks to the same dead handle, and
  Chrome crashes by itself later when that handle is evicted or the last Web Bluetooth tab closes. Tests in `batray_conn.test.js`,
  `batray_jkbms.test.js`.
- Upstream: crbug draft with the two-line fix (`BluetoothDeviceWrapper.connectGatt` returns null when Android does,
  `createGattConnectionImpl` reports GATT_FAILURE) - the only thing that removes the crash for good.

## 0.9.80 (2026-10-06): no location at all; the reader phone's charger

- **Location removed** (owner: "drop all location stuff - more coherent and trustable; we can do it when we have a map
  to show it"): `location-logic.js`, its test, the status `loc` field, the reader-sheet row and the strings are gone;
  the 0.9.74-0.9.78 setting `batray_location` is deleted at start. The site sends `Permissions-Policy: geolocation=()`
  on /batray/ (deploy.sh, site_checks fails without it; the browser-test server sends it too), so Chrome refuses
  location to the page whatever the code says. Gate in `test/rules/batray.mjs`: no first-party file may name
  `navigator.geolocation` / `getCurrentPosition` / `watchPosition` or the removed module.
- **The reader PHONE's battery** (owner: the seahut reader phone went off, its charger was not connected). Chrome and
  Edge give a page `navigator.getBattery()` (level, charging = a charger connected); the reader already sent both in
  its status, at once on a charging change. Now: `phonePowerEvent(ps, bat)` in status-logic (`low` at or under
  `PHONE_LOW_PCT` 20 % while not charging, once per dip; `unplugged`; `plugged`; the first status a viewer sees raises
  no plug event) -> log line `reader phone: ...` + alert (kind 'reader', the existing "reader online/offline" switch);
  `#phoneWarn` on a viewer while the reader phone is not charging (red when low; the offline box covers an absent
  reader); on the reader itself a toast when unplugged and the checklist's charging row follows.
- **statusLine never throws** on a status from a reader of another version (a missing `sto` / `miss` / `packs` threw
  inside the viewer's handler, which then reported "could not be decrypted" and dropped the rest of the status).

Tests: `batray_status.test.js` (the seahut replay: charging, unplugged, low once per dip, plugged; first status; a
partial status); browser `batray_status.mjs` (encrypted statuses through the real viewer handler: no line while
charging, the line + one alert when unplugged, red + one low alert at 20 %, none again at 18 %, plugged clears it, fits
at 500 / 1440 px; a reader on a fake battery: unplugged -> toast, status, checklist), `batray_histoff.mjs` (renamed
from batray_location: the header is served and Chrome reports geolocation not allowed, zero geolocation calls even
when allowed, no `loc` field in what viewers get, the old setting removed).

## 0.9.79 (2026-10-06): the bug button is the debug-log switch; location parked

Owner: "I could not enable debug and location before connecting - people who cannot connect could never enable debug
logs. Put it in the top bar: the bug button, pressed means debug on, pressed again it pops up and saving is off. Remove
the location thing for now, it is not used yet."
- **`#debugBtn`** replaces the toolbar's Copy log (same bug icon): `aria-pressed` + `.on` while the log is kept
  (`debugButtons(on)` -> {pressed, upload, disabled}); a tap = `setLogKeep(!on, true)` (log line `ui: Debug log button
  -> on|off`, toast `T.debugOnToast` / `T.debugOffToast`, cookie for Chrome's crash report as before). `#upload` sits
  next to it and shows only while on; the Debug card keeps Copy / Upload (greyed while off, tooltip names the button).
  Works on the reader and on viewers, before any BMS is connected. The History card's "keep debug logs" checkbox is gone.
- **Location parked**: no `#locKeep`, no position read (an old stored '1' is ignored), no checklist row (13 items),
  the reader sheet shows a location row only if a reader ever sends one. `location-logic.js` and its unit test stay
  for when there is a way to show it.

Tests: `batray_log.test.js` (debugButtons); browser `batray_log.mjs` (first visit: button up, no Upload, Debug card
greyed, no checkboxes, no Copy log in the toolbar; press -> pressed, cookie 1, Upload shown, toast; press -> off; press
-> on; both buttons fit and do not overlap at 500 and 1440 px), `batray_location.mjs` (with Chrome allowing it and an
old '1' stored: no checkbox, zero geolocation calls, statuses carry no position, no log lines, 13-row checklist),
`batray_resume` counts 13, `batray_tabs` presses the button.

## 0.9.78 (2026-10-06): one reader per browser

Owner: "for reader only one can open at a time - ensure that lock is in and tell the user to close all other tabs if
detected; test this well". A reader page (no `?view=`) holds the Web Lock `batray-reader` for its life (taken with
`ifAvailable` at once; when it is held, `#readerBusy` shows at once and the lock is still waited for
`READER_WAIT_MS` 3 s, so a reload is never refused by its own page that is leaving). A page that does not get it never
starts: no tab id, no store, no BMS, no share; it covers the app with `#readerBusy` (EN + TH, in the page itself, like
`#bootFail`: close the other BatRay tabs; a share link is not a reader and may stay open), posts `reader-busy` on
BroadcastChannel `batray` (the running reader logs it and toasts `T.readerSecond`), and queues for the lock: when the
reader page goes, the first waiting page reloads and starts as the reader, taking over the closed reader store. Viewers:
any number, no lock. Without the Web Locks API nothing can be enforced (the page starts).

Tests: browser `batray_tabs.mjs` (a second and a third reader tab wait with the message, no store, no 12 s stuck box;
the reader is told once per waiting tab; a viewer still opens; the reader closes -> exactly one waiting tab starts,
with the reader's rows and last run, the other keeps waiting; the message fits at 500 and 1440 px; three reloads of the
reader start at once). Reverting the lock fails the first four checks.

## 0.9.77 (2026-10-06): one store per tab - no history lock

Owner: "remove this history lock, store per tab id - most other sites have no such limit; re-download the db per day
per tab is fine, similar for debug logs, although Browse can list and delete for all; keep only the settings global".
Until 0.9.76 every tab shared ONE SQLite pool (only the tab holding it stored; the others went grey) and one set of
state keys: on the owner's phone (2026-10-05) a seahut viewer and a backyard viewer wrote both readers' row numbers
into one day file (rows lost, "complete to id 0, a hole" 55 times), and the backyard tab's freeze was reported as the
seahut tab's crash.

- **Tab id** (`tab-logic.js`, pure): sessionStorage `batray_tab` (kept over a reload, restored with the tab). The page
  holds Web Lock `batray-tab-<id>` for its life - only so another page can tell a live tab from a closed one.
  `chooseTab()`: the same id after a reload; a new tab (or a copy of a tab that is still open) takes over the newest
  CLOSED store of the same role (a reader; a viewer of the same room), else a new id. The pre-0.9.77 pool
  (`batray-history-db`, id `legacy`) is taken by the first reader page, with its global state keys
  (`legacyMoves`). Chosen with a top-level await at the start of app.js (lookups capped at 2 s).
- **Per store**: SQLite pool `batray-db-<id>/`, debug logs `batray-history/logs-<id>/` (+ the device notes); per-tab
  state `batrayTab:<id>:<name>` (lastrun, boot, boot_prev, spill, resume, share_last, share_name, known_dev) and the
  record `batrayTab:<id>` {role, room, channel, at}. Outside `batray_*`, so never in a settings backup. The inline
  boot trail writes under the tab's key (`new` for a new tab, moved once the id is chosen).
- **Gone**: the history lock, `explainLockOut`, the "another tab holds the store" reason and its toast. A greyed
  History card now means only old Chrome or a store that did not start in this tab.
- **Browse**: History lists this tab's day files and one line per other store (whose, open in another tab or closed
  and when; Delete only when closed: `dropStore` removes its pool and logs, `forgetTab` its keys). Logs lists every
  store's files as `<store>/<name>` (another tab's open session cannot be deleted; any can be uploaded).
- **Orphans**: a closed VIEWER tab's store (a copy) is freed after 30 days unused, or oldest first when free space is
  under the 100 MB headroom, before any of this tab's own days (`orphanDrops`). A reader's store is never freed
  automatically.

Tests: `batray_tab.test.js` (ids/dirs, records, choose: reload / copy / reopened reader / viewer per room, legacy,
orphans, browse rows); browser `batray_tabs.mjs` over real CDP tabs (legacy taken with its keys and last run; two
reader tabs storing at once; Browse sees the open store and will not delete it; logs of both tabs listed; a new reader
tab adopts the closed one's rows and last run; a viewer gets its own store; Delete of a closed store; a reload keeps
the store). Browser tests reach per-tab keys through `__batrayTest.tabKey(name)`.

## 0.9.76 (2026-10-06): no ghost pack chip on a viewer; location warns only when ticked but not allowed

- **Ghost pack** (owner's viewer log 2026-10-05 15:29, "seahut-n11": one bank, a second "n11" chip that never went
  live): the room keeps the newest message of every slot it ever saw (`data0`, `info1`, ...: the reader numbers a pack
  id the first time it publishes it), and replays them all to a joining viewer after the newest pack list. A phone
  whose Chrome does not remember Bluetooth permissions (getDevices off) gets a NEW device id for the same BMS after a
  Chrome restart, so the room still held n11 under its old id; the viewer made a pack from any envelope with an
  unknown id, and with the reader offline no later list removed it. Now `remotePackDecision(viewS, {id, known,
  retained})` in share-logic: a retained message of an id the latest list (`viewPacks`) does not name is ignored
  (logged once per id); live news of an unlisted id still adds (the reader's next list confirms or drops it). The
  viewer logs every remote pack added (and from what) and removed. The reader's slot numbering is unchanged on
  purpose: renumbering would leave two retained readings of one pack and the older would paint last.
- **Checklist**: `locState` returns 'off' when unticked -> state 'off' ("off (your choice)", mark –, no hint), counted
  ready, no ⚠; ticked but not allowed (prompt / denied) stays missing.

Tests: `batray_share.test.js` replays the slot order of that join; `batray_resume.test.js` off / denied; browser
`batray_status.mjs` feeds the encrypted retained replay through the real viewer handler (one pack, the ignore and add
lines; it shows the second pack when the decision is reverted), `batray_location.mjs` unticked = off, ticked but
denied in Chrome = missing.

## 0.9.75 (2026-10-06): debug log and location off until ticked

Owner: "both debug and location off by default so user rights is manually consented". `logKeepOn(raw)` and
`locOn(raw)` are true only for the '1' the checkbox writes; a phone that was never asked keeps no log file, reads no
position and sends no crash report. The site worker now sends `Reporting-Endpoints` on /batray/ only with cookie
`batray_debuglog=1` (before: stripped only on `=0`), and the page writes that cookie from the saved choice at every
start, so a cookie left by the old default cannot disagree with the box. The ring buffer (Debug card) is still in
memory; Copy log / Upload log stay disabled until the box is ticked. The location checklist row stays: unticked counts
as missing (the ⚠ and Continue anyway, as for every other row).

## 0.9.74 (2026-10-06): the reader's location in its status; no history kept without file storage

- **Location** (`location-logic.js` decides, app.js `locTick`): a checkbox `#locKeep` under "keep debug logs" in the
  History card, reader only (localStorage `batray_location`; off until ticked since 0.9.75). `locDecision` reads a fix at
  most every `LOC_EVERY_MS` (10 min) once Chrome allows it, and asks for permission only right after a tap (the box,
  or starting a share), never by itself. The fix (5 decimals, accuracy in metres, time) goes only into the encrypted
  `status` envelope, so viewers see it in the reader sheet; a log line never holds the coordinates (`locLogText`:
  "fix ±18 m"). Checklist row `location` (on and allowed; 14 items now).
- **No memory-only history**: when the SQLite store cannot run (Chrome below 108, another BatRay tab holding the
  pool, a pool that stayed locked) the page used to keep every row and the stored log in RAM with no cap - a day on a
  small phone could end in "Aw, Snap". Now nothing is queued (`recordRow` returns, pending rows dropped, the log
  keeps only its ring buffer), the History card is greyed (`.histoff`) and `#histOff` says why and what to do
  (`histOffWhy`: old Chrome -> update, another tab -> close it and reload, else reload). The DEMO keeps its own
  in-memory rows, capped at 3000.

Tests: location-logic and the 14-item checklist in `batray_resume.test.js`; browser `batray_location.mjs` (default
on and placed under the log box, a fix at start with emulated geolocation, the decrypted status carries it, no
coordinates in any log line, untick -> null and the checklist names it, a lock-out keeps no rows and greys the card
at 500 and 1440 px, a Chrome 96 user agent names the update).

## 0.9.73 (2026-10-06): "reader stopped - tap to reopen", a Web Push from the relay

- **Page** (`push-logic.js` decides, app.js `syncPush`): while sharing, with Chrome notifications allowed, the reader
  registers sw.js, subscribes (`userVisibleOnly`, the relay's VAPID public key from `GET /batray/api/push/key`),
  leaves the notification's words in the cache (`batray-push` / `/batray/push-config`: title with the channel name,
  body, `/batray/?from=push`) and gives the room its endpoint (`PUT /room/:id/push?token=PUB`). Each time the share's
  socket comes up, and from the minute heartbeat while not set up (a failure waits `PUSH_RETRY_MS` 5 min). A share
  stopped by the person deletes it (`DELETE`): no push for a deliberate stop. Checklist row `push` (13 items now).
- **sw.js**: `push` shows the cached words (tag `batray-reader-stopped`, requireInteraction); a tap on it focuses a
  reader page (not a `view=` one) or opens `/batray/?from=push`, which logs that and runs the normal resume countdown.
- **Relay** (`push.rs`, pure + tested; Room): the endpoint must be a push service (FCM, Mozilla, Apple, WNS - the
  room never posts anywhere else); on the publisher's socket end the room sets an alarm for `PUSH_AFTER_MS` (3 min);
  the alarm sends ONE push with no payload per outage (`push_due`, `pushedFor` = the end it was sent for), signed
  with VAPID (ES256 JWT over the push service's origin, `p256` crate), TTL 1 day, Urgency high; a 404 / 410 forgets
  the subscription. The key is the Worker secret `VAPID_PRIVATE` (the 32-byte scalar, base64url; a copy in the
  private site repo's `_private/`).

Tests: push-logic in `batray_resume.test.js`; browser `batray_push.mjs` (sign-up over a stubbed push service and
relay, the REAL service worker shows the notification from `ServiceWorker.deliverPushMessage`, a stop deletes the
endpoint, `?from=push` logged); relay unit tests and a live test that closes a reader socket, waits for the alarm and
checks FCM accepted the VAPID signature (it refuses only the made-up token). UNVERIFIED on a phone: the push arriving
on the owner's Android after a real outage.

## 0.9.72 (2026-10-06): a reopened reader resumes after a 30 s countdown; the reader setup checklist

- **Resume** (`resume-logic.js`): the intent - what the person last asked for - is kept in localStorage `batray_resume`
  (`intentEvent`: 'connected' on each GATT connect, 'disconnected' on the toolbar Disconnect, 'share-on' / 'share-off'
  on a share started / stopped by the person; a drop, a crash or a reload changes nothing). On start `resumePlan()`
  decides: a reader that was sharing or connected counts down `RESUME_S` = 30 s in the 'resume' sheet (Now / Cancel,
  a bar), one loop selecting the clock against the sheet's answer (`runResume`); then `doResume()` shares again on
  the last link (the share setup filled from the saved name and link) and reconnects each remembered BMS that
  `getDevices()` still lists (`p.conn.tell('known')`, no chooser). Without getDevices (the Chrome flag "Use the new
  permissions backend for Web Bluetooth" off - both phones today) the share resumes and a toast names the BMS that
  needs a tap. Notes: `#autoResume` (localStorage `batray_auto_resume`, default on). Browser tests skip it unless
  `?resumetest[=seconds]`.
- **Reader setup checklist** (`setup-logic.js`): 12 items - Chrome 108+, Web Bluetooth, the permissions flag
  (getDevices), the remembered BMS still allowed, notifications, persistent storage, SQLite history, wake lock,
  charging, resume on, and two Chrome settings the page cannot see (auto-update off, battery Unrestricted) that the
  person confirms with Done (`batray_setup_done`). Only Chrome and the page (owner: no developer options, no extra
  apps). Connect (`setupGate`, after the browser gate) shows it when something is missing or not confirmed, with
  Continue anyway (asked once per page load; skipped in the browser tests unless `?setupgate`); a ⚠ (`#setupWarn`,
  SVG `<g>` - it has no `.hidden` property, toggle the attribute) follows "updated" while a reader runs with
  something left, and opens the list with Close, the Chrome version and the flag row; `#setupOpen` in Notes opens it
  any time. `checklistLine()` goes into the log on every change and on Continue anyway; the status carries the
  summary, shown in the viewer's Reader phone sheet.

Tests: `batray_resume.test.js`, browser `batray_resume.mjs` (over the freeze test's fake BLE device: Now shares and
reconnects with no chooser, Cancel, the countdown running out, no getDevices, the checklist with Done and Continue
anyway, the sign at 500 / 1440 px). UNVERIFIED on a phone: reconnecting without a tap after the flag is turned on.

## 0.9.71 (2026-10-06): every outage explains itself - reader status, last words, the relay's close record, a boot trail

The h46 reader went offline with the screen off and its tab gone, and nothing anywhere said when or how; two new tabs
then stayed blank and left no trace. Now:

- **Reader status** (`status-logic.js`, pure): `statusSnapshot()` = the phone's battery and charging, page memory,
  storage, the history store (backend, days, rows, pending, failures), the debug log, Chrome name / version / OS, the
  APIs missing, wake lock, visibility, network, sharing, each pack's last reading, uptime and how the previous run
  ended. Sent as a `status` envelope in the retained slot `status` (encrypted like a reading) when the reader's socket
  comes up, at once on a change that matters (`statusChanged`: visibility, charging, a 10 % battery step, a pack
  connecting or dropping, history falling back to memory, network, wake lock), and once a minute (`statusDue`); as
  **last words** on `visibilitychange` hidden, `freeze`, `resume` and `pagehide` (best effort). It rides the 15 s
  memory tick, goes into the log when it changes (and every 10 min), and into the last-run record, so the next start
  logs `its last status (N s before this start): ...`.
- **Relay close record**: the room stores `pubEnd` {at, code, reason} when the publisher's socket ends (not for a
  socket replaced by the same publisher, 4000), and every status while the publisher is away carries `gone: {ago,
  code, reason}` - also the plain `GET /room/:id`. Connection facts only; no reading or phone fact is readable there.
- **Viewer**: `endReason()` reads the last words and the close code (closed / frozen / hidden / unanswered / vanished
  / unknown); `offlineModel()` + `offlineLines()` make the box shown while the reader is away: since when (date, time,
  how long ago), how it ended, the last reading, the phone's battery. Tap it, or **Reader phone** under More, for the
  'reader' sheet with every fact. Each status received and each change of the box is logged on the viewer, so a
  viewer's log tells the reader's story when the reader's own log cannot be uploaded.
- **Boot trail**: an inline script in index.html writes the stages of each page load to `batray_boot` before any
  module loads (the previous load moves to `batray_boot_prev`), records load errors, and after 12 s without the app
  module shows `#bootFail` (close every Chrome tab, open again). app.js adds `module` and `ready`; `bootReport()` logs
  a previous load that never finished starting, with its error.
- **Upload any stored log** from Browse (each log file has Upload next to Delete); a file without the header line gets
  one on top (`uploadBody`), since the relay takes only text starting with "BatRay v".

Tests: `batray_status.test.js` (snapshot, change, due, the h46 and n11 endings replayed, the box in EN/TH, the sheet,
the boot report, the last-run status, the upload header), browser `batray_status.mjs` (status over a fake socket,
last words, the record and the next start, a blocked app module -> the on-screen notice and the next start's report,
Browse upload, the viewer box and sheet at 500 / 1440 px), relay unit + live tests for `gone`.

## 0.9.70 (2026-10-05): the time lines under "updated" stay clear of the battery on phones

The owner's phone screenshot showed `reader 16:20:53.596` running into the battery's side: Android's monospace font
is wider than the one the layout was checked with, and the battery body starts at x 110 (not 120). On phones the
corner text now starts at x 2, and `fitCorner()` squeezes a stamp line longer than `FLOW.portrait.updMax` (103
units, ending 3 units before the stroke) with `textLength`. The browser test forces a 12 px font and checks the
line ends before the battery body. The how-to (EN/TH) now says to turn off Chrome's auto-update on the reader phone.

## 0.9.69 (2026-10-05): the browser gate is a warning; a quicker re-ask when the BMS ignores the first one

Owner, after the Sony ran fine on Chrome 96 following a factory reset: the gate warns instead of refusing. The
'compat' sheet now offers **Connect anyway** / **Open anyway** (primary), the store or download page, and Cancel;
the choice is logged (`compat: reader going on anyway` / `stopped (cancel)`) and asked once per role per page load
(`compatAccepted`). The one hard stop stays: a reader without Web Bluetooth (`canTryAnyway`), which has nothing to
connect with - Close and the link only. `startConnect` / `startView` await the gate.

The n11 reader log (07:36, JK_B1A24S15P fw 11.38, "values took time to show"): the handshake's 0x96 got only the
20 B command echo, and the re-ask came 3.8 s later; that one started the stream at once (0x01 at +0.18 s, first
0x02 at +0.75 s), first reading 4.8 s after connect. `startupAskDecision` now repeats an ask the BMS has not served
(no settings frame since the ask) after `STARTUP_QUICK_MS` = 1 s, up to `STARTUP_QUICK_ASKS` = 3, then every 3 s
as before; an ask that was served (settings came) waits the full 3 s, so no second settings read and no extra beep.
The check runs every 250 ms. Replays of both the n11 and the m-00 logs in `batray_jkbms.test.js`. Unverified on the
pack until the next log: look for `startup: no cell info 1.0 s after the ask (not served)`.

The last-run record carries the browser and its version; a start after an unclean end whose version differs says
`the browser changed since: chrome 96 -> chrome N - an update closes the browser and every tab in it`.

## 0.9.68 (2026-10-05): a browser gate on Connect and on opening a link; the reading's time under "updated"

The reader of the owner's 2026-10-05 log was a Sony on Chrome 96: no synchronous OPFS access handles there, so no
stored history or log, and the lock-out message blamed a worker. Now `compat-logic.js` (pure) decides per role:
the reader needs a Chromium browser with Web Bluetooth at 108+ (the vendored sqlite3 calls `sah.getSize()`
synchronously; 102-107 returned promises), the viewer Chromium 108+, Firefox 114+ (module workers) or Safari /
iOS 16.4+ (CompressionStream), and both need the APIs probed on the page (secure context, WebSocket, SubtleCrypto,
Worker, OPFS, compression streams). The Connect tap (`startConnect`, `startKnown`) and the live view's start
(`startView`) ask `compatGate(role)`; a refusal logs `compat: <role> <browser> <version> (<engine>) on <os>:
BLOCKED - <why>` and opens the 'compat' sheet: why, the steps for the detected platform (Android when the user
agent says nothing), the browser / OS / minimum / missing rows, and a button to the store or download page
(`updateHelp`). The Connect buttons stay enabled without Web Bluetooth so the tap can say what to use instead.
The verdict is logged at every start too.

Under "updated" in the picture's corner, `stampLines()` (view-logic.js) gives the reading's time as
`reader HH:MM:SS.mmm` and, on a viewer's pack, the arrival time as `local  HH:MM:SS.mmm` (9 px, one per line).
Tests: `batray_compat.test.js`, browser `batray_compat.mjs` (Chrome 96, Firefox reader, old and current Firefox
viewer, the store links, the stamps at 500 and 1440 px clear of the battery).

## 0.9.66 (2026-10-05): default lines battery % and current; a 7-day chart no longer re-queried every 10 s

The owner's 7-day window lagged. Two causes: every received history file re-queried and redrew the chart (a
transfer is 100+ files), and every 10-second flush forced a full re-query whatever the window - on 7 days that is
370k rows bucketed into 12-minute averages, redrawn to the same picture. Now a received file only asks for the
throttled draw, and the refresh interval is at least half a bucket (`trendRefreshMs`: 1 h stays 10 s, 24 h 54 s,
7 d about 6 min). The default lines are battery % and current; the others are a tap away.

## 0.9.65 (2026-10-05): history files from the reader were never stored on a viewer

The owner's viewer log of 2026-10-04 (viewer 0.9.64, reader 0.9.60): the reader answered every request, 108
files of 2000 rows in 40 s, and every chunk logged `storing undefined failed: ... atob`. The viewer's envelope
handler passed the whole envelope to `rxChunk` (the payload is `env.v`) and then passed `rxChunk`'s result object
to the store as if it were the file. Only the two direct tests of `rxChunk` and `storeReceived` existed; the
wiring between them had never run in a test. Now `rxHistFile(env)` is the one entry, the browser suite feeds a
file through it as three envelopes (and one out of order), and a house-rule test locks the wiring.

The same log: the SQLite pool stayed busy for 40 tries ("another worker still holds its files") and the session
ran memory-only. The page whose worker holds the pool now also holds a Web Lock (`batray-history`, released when
the page goes), so a page that cannot take the pool queries the locks and says which it is: another BatRay tab on
this device (log line + toast: close it, reload) or a worker that ended mid-write (reload later).

## 0.9.61: choose the History lines (owner ask 2026-10-02)

"Make the history selectable, up to four at a time; default battery %,
voltage, current, MOSFET temperature" - then, asked for a saner default
from the apps people know: power instead of current, which is what the
consumer apps chart and what the charged / discharged line is made of. The chart used to be fixed: signed
power area plus the battery % line.

- A row of chips under the range buttons, one per stored reading (battery
  %, voltage, current, power, MOSFET temp, temp 1, temp 2, remaining Ah),
  each in its line's colour with the newest value, or the value under the
  pointer while it is on the chart. A tap turns a line on or off; a fifth
  is refused with a toast, the last one cannot be removed. The choice is
  saved (`batray_hist_params`) and survives a reload.
- The first chosen line owns the left axis, the second the right one; a
  third and a fourth draw without an axis and are read off their chips.
  Battery % is always 0..100 with the inverter cut-off dashes; current and
  power keep zero in view; the rest pad their own range. The three
  temperatures share one scale.
- The bucket query now averages every reading column, so any line is one
  query away; the charged / discharged line above the chart is unchanged.
  The pure decisions (`parseParams`, `paramTap`, `paramChips`, the `PARAMS`
  table) sit in history-logic.js with unit tests; the browser test taps
  the chips, refuses the fifth, swaps a line and reloads.

## 0.9.60: one transport - a WebSocket through the relay room (owner decision 2026-10-01)

"Use ws tcp only, no more ICE and SFU / TURN / UDP." The two viewer logs of
that morning had shown what the WebRTC ladder was costing: on the owner's
phones the direct link never opened ("different network", every time), the
SFU came up in 0.3 s but only after our own 10 s head start, and the three
transports racing each other had produced the 2026-09-30 race in the first
place. Cloudflare's Pub/Sub (MQTT) was retired on 2025-08-20 and Workers
terminate no WebTransport, so the WebSocket the relay already carried for
signalling became the only path.

- **The room is the broker.** The publisher sends every envelope AES-GCM
  encrypted (the key lives only in the link's fragment) as `{type:'d', b:
  <base64>, slot?, to?}` on its socket; the room sends `{type:'d', b}` to
  every viewer, or to the one named by `to` (a history chunk goes to the
  viewer that asked). The relay cannot read a reading. A message is at most
  64 KB; the socket's `bufferedAmount` is the back-pressure (an envelope is
  dropped, not queued, above 256 KB; a history transfer waits).
- **Retained messages, MQTT's retain.** The room keeps the newest message
  per `slot` (`hello`, `packs`, `info0`, `settings0`, `data0`, ... - slot
  names are the publisher's, a pack id never reaches the relay) in its
  storage and sends them to a viewer the moment its socket opens, each
  with `ago`: its age in milliseconds by the relay's clock, so two phones'
  clocks never meet. The viewer paints a retained reading with that age
  (`Pack.take(..., at)` sets the "updated N ago" clock to now - ago) and
  marks the pack not live when it is older than FRESH_MS: an hour-old last
  picture says "1 h ago", never "just now" (the owner's condition). The
  retained set outlives the publisher: a viewer joining while the reader
  is away still gets the last picture and "reader offline".
- **Presence is the socket.** `status: {viewers, live}` where live = the
  publisher's socket is in the room; no more session registry. The viewer
  still judges the reader by freshness first (`readerPresent`), re-judged
  on every status and every 2 s tick.
- **Each side is one loop**, as the house rule asks: open the socket (10 s
  to open or give up), serve it (messages, a ping every 10 s, dead after
  30 s of silence, a resumed tab pings at once), count down 4 s, again.
  The socket callbacks only set two flags and push one channel. live.js is
  a third of its size; `link-logic.js` and the ICE path classifiers are
  gone; the relay lost the SFU proxy, the TURN minting, the path reports,
  the Counter object and the `SERVER_LIMIT` cap (a Durable Object
  migration deletes the class).
- **What the user sees:** the chip says `LIVE · 2 viewers` (no path), the
  relay note says "a limited number of connections" (there is no
  "server full" state to report), and the first picture is at socket-open
  time instead of ten seconds later.
- Tests: `batray_presence.test.js` replays the loops over a fake socket
  (reader by the room's word and by data, a retained message's age, dead
  socket, countdown, resume, stop, slots, addressed chunks, backlog drop,
  the heartbeat); `cargo test` covers retain / retained_for / handle;
  `relay.test.mjs` runs the fan-out, the retained set with ages, the
  addressed chunk and the forgeries against the live relay.

## 0.9.56: the SQLite worker never ran on the deployed site (found 2026-10-01)

The owner's first viewer log on 0.9.55 still said `history: worker error
[object Event]` and `hist=memory`, on a site whose worker script carried
the embedder-policy header. Reproduced from the sandbox against the live
site, then split with blob module workers inside the live page: a module
worker with no imports ran, one importing a plain module ran, one
importing the vendored SQLite module died with the same bare error event.
The deployed `sqlite3.<hash>.js` did not parse: `build.sh` had rewritten
every bare `sqlite3.wasm` in it (`wasm = sqlite3.wasm,`,
`sqlite3.wasm.module = ...` - the sqlite3 object's `wasm` property) into
`sqlite3.2ee8f3da.wasm`, because the text matched the wasm file's name.
Six places. The local tests run on the unhashed `public/` tree and never
saw it, so every phone had memory-only history from 0.9.40 to 0.9.55; the
0.9.50 embedder-policy fix was real but second.

Build rules now: a file name counts as a reference only right after a
quote, a slash or an opening paren (strings, attributes, `url()`), never
when followed by `.identifier`; after hashing, `node --check` runs on
every built js, and a scan fails the build if any built text file still
names a renamed file. `./test.sh` runs first. Verified live with the
headless runner: `history: SQLite 3.53.4 over opfs-sahpool`.

## 0.9.55: -Werror, and what the Dart analyzer catches (owner ask 2026-10-01, later)

"In C I use clang analyze and coccinelle with cc -Werror; in Dart any
warning that was not sanely exempt made build.sh fail. Cover what the
Dart analyzer catches: an async function not awaited - unawaited async
is mostly a coding problem, nothing happens at runtime and people wonder
why - and UI work when the view is not mounted." So:

- **-Werror.** Every rule is an error, any message fails the lint test
  (there is no warn level), and `build.sh` runs `test.sh` first: a build
  cannot hash a file the analyzers reject. Rules switched off have their
  reason in the `OFF` table of `test/batray_lint.test.js`; a line exempt
  from a rule says why on the line (`// eslint-disable-next-line <rule>
  -- <why>`), and a directive without a reason, or one that no longer
  disables anything, fails the test too.
- **Unawaited calls** (`unawaited_futures` / `discarded_futures`): a
  rule needs the types to know a call returns a promise, so the lint
  test now runs typescript-eslint's type-aware rules over the same
  `tsconfig.json` the checker uses: `no-floating-promises` (a bare call
  of an async function is a finding; `void f()` is the explicit
  fire-and-forget, Dart's `unawaited()`; `await` where the next step
  depends on it), `no-misused-promises` (a promise as a boolean - the
  `if (this.task)` guard was one, now `!== null` - or an async callback
  handed to a sync slot), `await-thenable`, `unbound-method` (a method
  read without its object: the feature line's `navigator.bluetooth.
  getDevices` is now a `typeof ... === 'function'`), `only-throw-error`,
  `return-await` inside try/catch, sort() without a comparator (numbers
  sort as strings). The test files go through the same rules with
  `tsconfig.tests.json`. First run: 57 bare async calls in the app (44
  in app.js: syncWake, flushHistory, flushLog, runAttempt, stopShare,
  stopTv, ... from event handlers and timers), two `p.stop()` in a test
  that the test never waited for.
- **UI work on a view that is no longer there** (`use_build_context_
  synchronously`): a page never unmounts, but the state a paint shows
  can be stale by the time an await returns - another flow may own the
  link, the sheet may be a different one. `test/lint/ui_after_await.mjs`
  is our own ESLint rule: in an async function, after an await, a call
  that paints (`render*`, `paint*`, `scheduleDraw`, `openSheet` /
  `updateSheet` / `closeSheet`, `setStatus`, `castHint`, `applyLang`,
  `showQr`, `unloadPreview`, a `$('x').y =` write) must come after a
  re-check: an `if (...) return` (`publisher !== pub`, `tv !== t`), an
  `if` whose block holds the paint, `signal.throwIfAborted()` or
  `own()`. The awaited call itself is the wait, not a paint; a `toast`
  reports the result and is not a state paint; a line that is right
  without a re-check (a single-flight function painting the one state
  object as it stands) says why on the line - sixteen in app.js. It
  found two real ones: `stopShare` and `stopTv` cleared the QR and the
  preview after `await stop()`, which would have wiped a share or stream
  started meanwhile; both now re-check (`if (!publisher)`, `if (!tv)`).
- **The rest of the Dart-analyzer class** in plain ESLint, all errors:
  `consistent-return` (a function returning a value on some paths),
  `no-promise-executor-return`, `no-constructor-return`, `no-shadow`
  (a local hiding an outer name - one hid the imported `sheetOpen`, one
  a test's `Viewer`), `no-use-before-define` (TDZ), `no-implicit-
  globals`, `no-invalid-this`, `default-case`, `no-unneeded-ternary`,
  `no-useless-return` / `-call` / `-concat`.
- **The rules must bite.** `test/lint/fixtures/` holds two files whose
  `// FLAG` lines are the only ones the rules may report; the test fails
  if a rule stops working or over-reports.
- Off, with the reason in the test: `require-atomic-updates` (documented
  false positives on every `s.x = f(await ...)`; the one-writer rule is
  the house-rules sweep), `require-await` (an async function without an
  await is the explicit way to be promise-returning by contract; Dart
  does not flag it either), `no-unmodified-loop-condition` (the transfer
  loops await inside; `publisher === pub` changes between awaits),
  `no-loop-func` (closures must read the live language table),
  `no-empty-function` (boundary callback defaults).

## 0.9.54: static analysis as tests - the coccinelle and rustc of JavaScript (owner ask 2026-10-01)

"Search for static code analysis like coccinelle in the kernel, cover the
most common JS runtime issues as rustc would at build time, as a unit
test." What exists, and what is now in `./test.sh`:

- **ESLint** (`test/batray_lint.test.js`) is the pattern side: it walks
  the syntax tree with rules, which is what coccinelle's semantic patches
  do for C. The recommended set catches names that do not exist,
  unreachable code, duplicate keys, bad regexes, a `catch` that swallows
  a real error, `await` and Promise misuse; the rules added on top are
  the ones that find bugs rather than style (`eqeqeq`, `no-var`, `prefer-
  const`, `no-useless-assignment`, `no-duplicate-imports`, `array-
  callback-return`, `no-constant-binary-expression`, `no-self-compare`,
  `no-unreachable-loop`, `no-async-promise-executor`, `radix`, `guard-
  for-in`, no `eval` of any shape, and the house rules: no `confirm` /
  `alert` / `prompt`, no `document.write`). Zero findings is the bar;
  the first run found four unused imports, a duplicate import, a dead
  state variable and two redundant assignments, all removed. Vendored
  files are skipped.
- **The TypeScript checker in JS mode** (`test/batray_typecheck.test.js`,
  `tsconfig.json` at the root so an editor shows the same) is the rustc
  side: it infers types from the JavaScript and reports a property that
  does not exist (naming the right spelling), a wrong argument count, a
  comparison that can never be true, an operator on the wrong types, an
  unknown property in a literal passed to a typed API. Those codes are
  hard failures. The rest - DOM elements the checker sees as a bare
  `Element`, an `Error` with extra fields, a default `{}` parameter - is
  a per-file ceiling with a reason, so a file may only get better; the
  way down is a JSDoc type where the checker lost track, never a cast
  over a real finding. `test/types/batray.d.ts` declares the browser
  APIs the checker's own library lacks (Web Bluetooth, the cast library,
  `navigator.connection`, `performance.memory`). The first run found
  `this.onBackend` set on the store without a field (now declared) and
  a `onConn` default with no parameter, and two `alert()` calls in the
  alerts card's test buttons (house rule: sheets and toasts) - now toasts.
- What neither can do, and the replay tests still must: logic. rustc
  would not have caught the 12:55 race either; the loop did.

Not chosen: `ast-grep` (closer to coccinelle's syntax, a second tool for
patterns ESLint already expresses), a full TypeScript conversion (the
checker already reads the JS; types go in as JSDoc where they pay).

## 0.9.53: lifecycles are loops (owner decision 2026-10-01: "reduce entropy")

The day after the ownership token shipped, the owner put the finger on
the real cause: "code that takes state and does stuff based on events is
more error-prone than the same thing as a single function with a loop,
waiting on a latch with a timeout. The state is in the lines of code."
Ken Thompson and Linus Torvalds style, Go and kernel C over the
object-oriented kind. The token, the decision table and the gate of
0.9.52 were all ways of coping with two writers of one state; a loop has
one writer, so all three went away.

**The house rule now.** A thing with a lifecycle (a link, a stream, a
Bluetooth connection) is ONE async function with a loop. The state is
the program counter. Every wait in it takes the stop signal and a
timeout. Platform callbacks (a socket message, a channel opening, a
transport state change) exist only at the boundary and do one thing: set
a `Flag` or push into a `Channel`. `await` everywhere above that line;
no `.then` chains; no hand-rolled Promise where the primitive exists.

- `sync.js` (the only new primitives): `Flag` (a level you can wait for;
  a wait for the current value returns at once, so nothing is lost
  between a callback and the loop - the kernel's completion), `Channel`
  (a queue with `next({ ms, signal })`), `sleep(ms, signal)`, `select
  (signal, { arm: (s) => promise })` (Go's select: the first arm wins,
  the losers are aborted through the signal they were given), `isAbort`.
- `Viewer.run(signal)`: wait for a reader; on a new session give its
  direct offer a head start; else `select` between the SFU attempt, the
  direct channel opening and the reader leaving; follow the link with
  `watchLink` (closed / gone / direct / a 5 s path re-read); count down
  with `retryWait` (tick / resume / direct / gone); again. `connectSfu
  (signal)` is one straight function that throws on failure and on the
  stop signal and closes what it opened. The 12:55 race cannot exist: the
  attempt is an arm of a select that the direct channel wins, and a
  losing arm is aborted, not consulted.
- `Publisher.run(signal)`: connect, publish until the transport drops,
  count down, again. Direct peers (`offerP2P`) stay event-driven at the
  boundary with the peer object as their token.
- The status handler only sets `reader` (the relay's word, or fresh
  readings keeping it), the direct channel's onopen only sets `direct`
  (after reading its path), `nudge()` pushes into `resumed`.
- `test/batray_house_rules.test.js` is the gate: each link class has one
  `run(signal)`, `start()` refuses a second loop, `stop()` aborts; every
  wait in live.js carries the signal; no boundary callback writes the
  loop's state; `.then(` chains, async callbacks and `new Promise(` are
  ratchets with a per-file ceiling and a written reason (the TV upload
  chain is round 2, the app shell round 3); logic modules stay pure.
  `test/batray_presence.test.js` replays the 12:55 sequence on the real
  loop over fakes (direct opens during the attempt -> abandoned; direct
  drops -> SFU at once; transport fails -> countdown; resume ends it),
  plus the publisher's connect / drop / countdown / stop.
- Deploy: BatRay's hashed modules get their headers from the site's
  worker.js (`assetHeaders`: immutable for a year, the embedder policy on
  worker scripts) instead of one `_headers` rule per module - Cloudflare
  allows 100 rules and the list had filled it.

Kernel and Go mapping, for the record: `run()` is the kthread, `select`
with `sleep` is `wait_event_timeout` / Go's `select` with `time.After`,
`Flag` is `struct completion` / a closed channel, the stop signal is
`kthread_should_stop()` checked inside every wait, `start()` refusing a
second loop is the single kthread per device.

Not converted yet, on purpose, one lifecycle per round with a real phone
test between: the TV upload chain and the signalling socket (round 2),
the Bluetooth connect flow and the app shell's handlers (round 3).

## 0.9.52: the ownership rule - the link machine in link-logic.js, and a gate for it (owner ask 2026-10-01)

"How do we prevent the parallel thing happening again?" The honest answer
first: JavaScript runs one thread, so nothing races in memory; flows
interleave at every `await`. The 12:55 bug was ownership across an await:
the SFU attempt awaited a network call, the direct channel opened and took
the link, and the attempt woke up and wrote to state it no longer owned. A
lock is the wrong tool - the direct link SHOULD preempt the attempt - so
the primitive is preempt + cooperative cancel, the kernel's
`kthread_should_stop()` and Go's `context.Done()`: every flow that will
write shared state after an await takes a token when it starts and asks
whether it still owns the link before each write; whoever supersedes it
bumps the token. The superseded flow exits without a word on the state.

**The rule, in one line: after an await, the first line re-checks
ownership, and the check is a pure decision.** Now in code:

- `link-logic.js`: `linkState()` (phase idle | sfu-connecting | sfu | p2p
  | retry, `attempt` token, `p2p`, `sfu`), `attemptStart / attemptOwns /
  attemptCancel`, and `linkEvent(ls, ev, inp)` for sfu-start (returns the
  token; a newer start supersedes), sfu-open, sfu-failed, transport-down,
  retry, retry-fired, resume, p2p-open (cancels any attempt in flight),
  p2p-closed, p2p-timeout, no-reader, stop. Both `Viewer.subscribe` and
  `Publisher.connectSfu` take the token, call `own()` after every await,
  and route their catch through the 'sfu-failed' decision; `scheduleRetry`
  and `nudge` act on 'retry' / 'resume' decisions. The direct-peer flows
  (`offerP2P`, `answerP2P`) use the object they made as the token and
  re-check it by identity after each await.
- The signalling socket: `socketState / socketOpen / socketOwns /
  socketClosed / socketNudge` - one generation per socket; an old socket's
  late close no longer reopens a second one (the `viewers=2` blips).
- The wake lock: `wakeRequestStart` marks a request in flight, so two
  overlapping `syncWake` calls cannot hold two locks with only the last
  ever released.
- `test/batray_ownership.test.js` is the gate: every async function in
  live.js that opens a transport checks ownership after its awaits (a
  token for the SFU attempt, identity for a direct peer) and its catch
  goes through the decision; every socket handler checks its generation;
  the wake request is announced before the await; the shells keep their
  `publisher !== pub` / `tv !== t` re-checks; and every `*-logic.js` is
  free of DOM, timers, storage and network. `test/batray_link.test.js`
  replays the 12:55 log on the machine, the publisher's retry-vs-resume
  double start, the socket nudge race and the double wake request.

Kernel patterns that map onto this code, for the record: the attempt
token is a sequence / generation counter (what seqlock readers compare);
`publisher !== pub` and `this.p2p !== p` are RCU-style publication - a
new object is installed, old readers finish on the old one and must not
write through it; `kthread_should_stop()` polled between steps is the
cooperative cancel; `cancel_work_sync` is "bump the token, then await
the task"; the `TvStream` upload chain and `histFlushing` are a
single-threaded workqueue; `wait_for_completion_timeout` is the
`waitOpen` / `waitConnected` deadline. Not used here on purpose: a mutex
(would serialize what must preempt) and refcounts (nothing is shared
between owners long enough to need them).

## 0.9.51: a resumed viewer said "failed" over a stream that flowed (owner's log 2026-09-30 12:55)

"Connect / disconnect loop and a live-failed dialog, although streaming
fine after about half a minute." The log, at the moment the tab came
back after 6.7 h hidden:

1. The SFU transport reported `disconnected` and a retry countdown
   started; the tab's resume cancelled the wait and began an SFU attempt.
2. The reader's direct offer arrived and its data channel opened 0.6 s
   later. Its onopen tore the in-flight SFU attempt down, correctly.
3. That attempt then failed with "signalingState is 'closed'" and, not
   knowing it had lost, wrote the error into the state, painted
   "reconnecting", and scheduled a retry - which later found the direct
   link up and did nothing, so `live=false` and the error text stayed
   for good while readings flowed (`view(live=false reader=true)` in
   the heartbeat).

Fix: `sfuFailureDecision({stopped, mine, p2pOpen, status, message,
relayOnly})` in live-logic.js - an attempt that is no longer the current
one, or that lost to the direct link, is dropped with one log line and
no change of state; a real failure retries as before (429 = server full,
"not connected" moves the next attempt to TURN). `scheduleRetry` is a
no-op while the direct link carries the stream. The Viewer-level replay
in batray_presence.test.js opens the direct link inside the attempt's
session POST and checks that the failure leaves `live=true`, no error,
no countdown.

The "loop" in the same log: on every resume the alerts fired "no data
from the BMS for over 5 min" and "recovered" a few seconds apart - the
five minutes were the tab's own frozen time. `Evaluator` now counts
silence only while this page has been awake (a tick gap over
`TICK_GAP_S` = 30 s restarts the watch) and, on a viewer, while its own
link is up (`sample.ownLinkDown` freezes the silent rule's state, so a
link drop is neither a repeat nor a false "recovered"). Replay in
batray_alerts.test.js. Pack chip taps are now logged (`ui: pack chip`),
because the status line following them looked like flapping in the log.

## 0.9.50: the history worker was refused on every phone; the TV preview never goes blank; a Wi-Fi gap no longer kills the stream (owner's three logs 2026-09-29/30)

Three findings from one night of logs, all fixed here.

1. **No phone had a SQLite store from 0.9.40 to 0.9.49.** Both viewer logs
   opened with `history: worker error [object Event]` and the reader's
   heartbeat said `hist=memory`. Since 0.9.35 the page is cross-origin
   isolated (COOP + COEP for the live memory figure), and Chrome then
   refuses a dedicated worker whose script response does not carry the
   same embedder policy; the site's `_headers` gave it to the page only.
   The browser tests never saw it because their static server sent no
   headers at all. Now deploy.sh adds `Cross-Origin-Embedder-Policy:
   credentialless` to every `*-worker.*.js` under /batray/, site_checks
   fails without it, and `test/browser/serve.py` serves the tests with the
   live site's headers, so the history suite proves the worker opens on
   an isolated page. Reproduced in the sandbox before the fix: the same
   page with the header on the document only -> memory; on the worker
   too -> `SQLite 3.53.4 over opfs-sahpool`.
2. **The phone's own TV preview went dark for hours.** At 14:22 the
   reader's Wi-Fi dropped; the relay's Tv object got no upload for 2 min
   and deleted the stream; the app then PUT every segment into a deleted
   stream until the owner stopped it (9,974 `404` lines, two a second).
   Relay (`alarm()`): expiry now drops the picture but keeps the token;
   a segment PUT without an init segment answers `409 need init`; only
   DELETE forgets a stream. App (`TvStream.revive`): a 404/409 on a
   segment sends `init.mp4` again on the same id (`state.episodes`, the
   link stays valid; segments queued meanwhile are skipped), upload
   errors are logged when they change plus one repeat-count line when
   they stop (`uploadFailed` / `uploadOk`). The preview: `previewState`
   / `previewEvent` / `previewSource` in tv-logic.js - the stream player
   `<video>` shows only while it really plays (a stall is tolerated for
   `PREVIEW_GRACE_MS` 3 s), otherwise `#tvLocal`, a canvas painted from
   the encoder's own frame (`onFrame`), shows: before the player starts,
   after an error, and on desktop, which cannot play HLS at all and had
   no preview before. A revival unloads and reloads the player.
3. **A network blink made the reader change rooms.** `Publisher.start`
   made a new room whenever the GET of the earlier room threw, so a
   viewer on the old link waited forever on a room the reader had left
   (the relay stores the room's token: the old room still answered 200
   the next morning). Now a fetch error keeps the earlier credentials;
   only a real 404 makes a new room.

Tests: batray_tv.test.js (preview decisions, `TvStream` revival over a
fake fetch: 404 -> init again, queued segments skipped, error dedupe),
batray_presence.test.js (fetch throws -> room kept), browser
batray_tv.mjs (the local canvas is lit and shown in place of the player,
a stub 409 -> second init.mp4 and segments go on, one log line),
relay.test.mjs (409 before init; a real 2 min expiry, init revives the
same id, DELETE forgets it).

## Cast: one request at a time, and the TV's own word (0.9.43, owner's log 2026-09-26)

The owner's log: the first Cast tap loaded the library and waited for
discovery; a second tap 7 s later requested the picker; the availability
flip came 0.1 s after that, the first tap's wait ended and it requested too
- `invalid_parameter` ("Already requesting session"), the "stuck" toast,
while the first request's picker was still open and later worked. Now
`castAfterDiscovery` answers `pending` while a request is open, and
`castRequestEnded(cs, token)` clears only the request that set it (replay
test). The TV accepted the load, reported IDLE twice within a millisecond,
and the log was uploaded 6 s later - too early for the receiver's verdict.
`watchCastMedia(sess)` now logs every media status update the TV sends
(`cast: tv update +Ns: player=IDLE idle=ERROR ...`, a vanished media
session) and polls every 3 s for 2 min; the phone's own preview player logs
playing / waiting / stalled / time updates, the nearest witness to what a
TV will do with the stream. The receiver's failure itself is still
unexplained: the stream is video-only H.264 High (avc1.640028) 1080p at
1 fps, one key frame per 1 s fMP4 segment, `EXT-X-VERSION:7` + `EXT-X-MAP`,
target duration 2 s, CORS `*` on the relay. Suspects, in order: the
Default Media Receiver's HLS player and a video-only 1 fps fMP4 stream, the
H.264 High profile, the 30 s live window. The next log (upload a minute
after the TV shows the icon) says which. Collapsing the TV card pauses and
unloads the preview; expanding it loads the preview again at the live edge
(the old preview sat on a position the 30 s window had left behind).

## The Cast sheet follows the TV (0.9.49, owner ask 2026-09-28)

"Make sure the progress dialog updates its status at each state and waits
the full minute, clean cancel, not drop away for the user to read the
state under the mini view like before." Until 0.9.48 the sheet closed the
moment the TV accepted the load and the TV's player state went only to
the one-line hint under the icon. Now the accepted load is a phase, not
the end: `castFlowPhase(cs, 'waiting', now)` restarts the clock,
`castPhaseBudgetMs` gives each phase its budget (loading / looking 20 s,
waiting / buffering `CAST_TV_WAIT_MS` = 60 s, picking and the results
none), `castTvUpdate(cs, playerState, idleReason)` turns the receiver's
states into decisions (BUFFERING -> 'buffering' keeps the clock, PLAYING
-> 'playing', IDLE with idleReason ERROR -> 'error', anything else
nothing), and `castSettle(cs, result)` ends the flow (buttons free at
once) while the sheet keeps the result - "playing on <TV> (88 s)", the
"nothing playing for a minute" text, or the TV error - with a Close
button until the user closes it. Every player state, from the RemotePlayer
events and the 3 s media-session poll alike, goes through `castTvSeen()`
in app.js. Cancel while waiting closes the sheet and frees the buttons;
the TV keeps whatever it plays and the hint keeps following it. A late
answer from a cancelled picker still loads the stream but only writes
the hint (no sheet re-opens). Log lines `cast: settled -> <result>`,
`cast: the TV showed nothing playing within 60 s`, `cast: sheet closed by
the user while waiting`. Replays in batray_cast.test.js (the 00:55 log:
media 19 s after the load), the sheet leads in batray_ui.test.js, the
whole run over the stub library in browser/batray_tv.mjs (waiting ->
buffering -> playing -> Close, the silent TV, a clean cancel).

## Cast works: the growing MP4 plays on the TV (0.9.48, owner's log 2026-09-28 00:55)

Verified on the owner's Family Room TV: the receiver reported PLAYING with
its clock running from 0 to 88 s and the owner saw live BatRay frames.
Two things from that log: (1) the TV's media session appears only with
its first status update, 19 s after the load was accepted - the TV's
player buffered the growing MP4 that long before its first picture - so
0.9.47's "no media session right after the load" hint ("the TV did not
respond") was premature; `watchCastMedia` now polls for the session and
says "nothing playing" only after a minute without one. (2) The initial
burst is 8 segments instead of 3 (relay `STREAM_BURST`), so the player has
more frames to start on. The owner's history: HLS casting worked, flakily,
on 0.9.13-0.9.20 with 4 s segments and never since 0.9.21's 1 s segments -
the one change in what the TV received - so the receiver's HLS player most
likely needs longer segments; the MP4 path sidesteps that.

## Cast, fourth round: the TV plays a growing MP4, not HLS (0.9.47, owner's log 2026-09-28 00:03)

The 2026-09-28 log settled the split. The 6 s test pattern (a plain MP4
from clearevo.com) went BUFFERING -> PLAYING on the Family Room TV by the
receiver's own player state; the live HLS stream, loaded on the same
session seconds earlier, produced no player state at all for 2.5 min and
no media session - the Default Media Receiver's HLS player refused it
silently (its media-namespace messages never reached the sender's
listener; the SDK keeps that namespace). So the TV, the session and the
host are fine and the HLS path is the fault. The receiver's own `<video>`
element is the path that works, and it plays a fragmented MP4 that keeps
growing.

The relay's Tv object now serves `GET stream.mp4`: one response, no
Content-Length, `Accept-Ranges: none`, that starts with the init segment
and the last three kept segments (`burst`, STREAM_BURST = 3) and then
carries every new segment as the phone uploads it (`fanout` to the open
subscribers, in-memory channels; delete or the 2 min expiry closes them).
Cast loads it as `video/mp4`, streamType LIVE - the same load the test
pattern took. The HLS playlist stays for TV browsers and VLC. Unverified
until the owner's next log: the receiver's `<video>` on a live, never-
ending fMP4 at 1 fps (Chromium's media pipeline treats a response without
length as a streaming source; the sandbox has no receiver to try). If it
still shows nothing, the next candidates are MPEG-TS HLS or DASH.

## Cast, third round (0.9.46, owner's log 2026-09-27 23:25)

Three facts from the log. (1) The first tap waited the whole 20 s for the
availability flip that never came; the second tap requested at once and the
flip (NO_DEVICES -> NOT_CONNECTED) arrived 60 and 150 ms AFTER the request,
as on 2026-09-26: on this phone the request is what starts Chrome's
discovery. The 2026-09-20 phones flipped 1 s after init on their own. So
the loading tap now waits at most `CAST_FLIP_WAIT_MS` = 4 s for the flip
and then requests anyway; "tap again (discovery)" is gone. (2) The TV
accepted the load, then `getMediaSession()` was null and the RemotePlayer
reported IDLE with no media: the receiver dropped the media at once and
the TV showed only its idle icon. The sender's `loadMedia` promise can
resolve with an error code rather than reject, so the result is logged
(`cast: loadMedia(stream) resolved with ...`) and a code is treated as a
failure; and every message the receiver sends on the media namespace
(`urn:x-cast:com.google.cast.media`: MEDIA_STATUS, LOAD_FAILED with its
detailedErrorCode) is logged as `cast: tv message ...` - the receiver's
own reason, which no RemotePlayer event carried. The hint says "the TV
accepted the stream but then reported nothing playing" in that case.
(3) To tell the TV from the stream, the card offers "cast a 6 s test
pattern instead": `test-tv.mp4` (H.264 baseline 640x360, a testsrc2
pattern made with ffmpeg, 377 KB, served next to the app; Google's sample
buckets answered 403 from the sandbox) as buffered `video/mp4`. If the
pattern plays and the live stream does not, the HLS stream is the fault;
if neither plays, the session or the TV is.

## The Cast progress sheet (0.9.45, owner ask 2026-09-26)

"After the first tap there is no way to know that it is searching or
waiting, so the user presses again." The 2026-09-26 log also showed the
worse half: 0.2 s after the library loaded, its first `NOT_CONNECTED`
event rewrote the hint to "tap Cast to pick it" and re-enabled the button
while the discovery wait was still running - the page itself asked for
the second tap. Now the tap opens a progress sheet that follows the flow
in `castS` (`castFlowStart / castFlowPhase / castFlowEnd`, phases loading
-> looking -> picking -> sending, `castProgress` = percent of the 20 s
budget and seconds left, `sheetModel('casting')`), both Cast buttons are
greyed with a wait icon (`castButtons`), a tap meanwhile does nothing
(`castTapAllowed`), and a state event may only refresh the sheet
(`castStateUi`). Loading and looking time out at 20 s ("no TV list within
20 s - check that the phone is on the TV's Wi-Fi, then tap Cast again");
picking has no clock, Google's list is on the screen and closing it is
the cancel there. The sheet's Cancel ends the flow; during picking it can
only hide the sheet (the request already handed to the library cannot be
taken back: the "reload the page" hint), and if the list answers later
the stream is still sent. Replays in batray_cast.test.js, the sheet in
batray_ui.test.js, the whole flow over the stub library in
browser/batray_tv.mjs (looking, hang, cancel, release).

## The cast icon (0.9.44, owner ask 2026-09-26)

Both Cast buttons are now the standard cast icon (Google's Material Design
"cast" glyph, Apache 2.0, inlined as SVG): one in the row under the preview
and one laid over the preview's top-right corner, both named "Cast to TV"
for screen readers, both the same action; the words moved into the hint
line ("Cast to TV - <state>").

Why the preview's own controls show no cast icon, unlike videos on other
sites: that icon is Chrome's, and Chrome draws it only for a source it has
judged castable. In Chromium, `HTMLMediaElement::LoadResource` calls
`RemotePlaybackCompatibilityChanged(src, false)` for every new source
("consider it incompatible until proved otherwise"), and only
`WebMediaPlayerImpl::UpdateRemotePlaybackCompatibility(true)` from the
media pipeline flips it, which happens for plain progressive files the
demuxer parses (an MP4 or WebM URL - what other sites' videos are). An HLS
playlist played by Android's own player never gets that call, so
`RemotePlayback::GetAvailabilityUrl` returns nothing, `watchAvailability`
stays false and the native icon never appears (the same reason the Remote
Playback API never lit up in 0.9.18). MSE and blob sources are excluded the
same way. The only way to get Chrome's own icon would be a progressive live
MP4 URL instead of HLS - a relay redesign, not done.

## Stored history (0.9.29, owner decisions 2026-09-21)

The reader appends one NDJSON row per reading (short keys, cell millivolts
included) to `batray-history/<YYYY-MM-DD>.ndjson` in the browser's private
origin file system (OPFS, written from a worker with sync access handles,
flushed every 10 s and on hide). At the day change the previous day is
gzipped in place with `CompressionStream` to `.ndjson.gz`. NDJSON because
it appends (Parquet cannot), gzip because it needs no library; a Parquet
conversion is a later, server-side step.

0.9.30 (owner asks 2026-09-21): no day limit - the oldest days are deleted
only while the browser reports less than 100 MB free (`HEADROOM_BYTES`), a
`QuotaExceededError` deletes the oldest day and retries once, and the card
shows days, used of the browser's maximum and the estimated days left.
Every append lands on a newline boundary (a torn tail from a crash is
closed at startup and before any append) and reads, compaction and
transfers cut at the last newline. Every day key is UTC; only the chart
adds the browser's offset. Each stored row carries `n` (its row number in
the day file) and `o` (the byte offset where its line starts), so the file
length and the logging rate are visible in the rows themselves and a
viewer can say exactly how far its copy goes. Viewers keep a byte-for-byte
copy of the reader's files: a live reading travels with the reader's
stored row (`r` in the `data` envelope) and is appended only when it
starts where the copy ends; a row that does not fit is held, and the
viewer sends `hist-req` (its day listing, with today's length and row
count) over the signalling socket - at link-up, every 10 min, and 5 s
after a hole. The relay forwards it and the reader answers with the
gzipped day files the viewer lacks (newest first, 40 MB per request) and,
for today, the gzipped tail from the viewer's offset (or the whole file
when the viewer has more than the reader) in `hist-file` base64 chunks
over the encrypted link, paced by the data channels' backlog and only
while live. The worker appends a tail only at the exact offset; the held
rows are then placed in order. Backup is
one `.tar` (ustar, verified against system tar) of the daily gz files, up
to 512 MB; restore adds missing days and never replaces a fuller one. The
picked BMS's id and name are remembered (localStorage + `devices.ndjson`;
Chrome exposes no Bluetooth address to a page) and a green "Connect to
NAME" button connects without the chooser while `getDevices()` still lists
it. The History card draws with vendored uPlot (MIT): 1 h / 6 h / 24 h /
7 d / all, two-finger pinch, mouse drag, the inverter cut-off as a dashed
line, charged / discharged Wh for the window. DEMO readings never touch
the files. "Delete stored history" is a sheet. Without OPFS (or a failed
worker) the same store runs in memory for the session and the card says so.

## Link keepalive: no poll (0.9.33, owner's beep report 2026-09-23)

A JK BMS streams cell-info frames (type 0x02) on its own, 2-3 per second, once
the connect has sent device-info (0x97) and cell-info (0x96) once. Until 0.9.32
the driver also re-sent 0x96 every 3 s as a "poll". The owner's full-frame logs
(2026-09-22, two packs; 2026-09-23, n11) show what that did: every poll was
answered with a settings frame (0x01) and a device-info frame (0x03), one pair
per 3.02 s, 228 pairs per session - the read the JK app does once at connect -
and the BMS beeps each time it serves it. So the JK app beeped once, BatRay
every 3 s. Now (`NUDGE_MS`, `nudgeDecision()` in jkbms.js, replayed in the
unit test): no periodic command; the stream itself proves the link; one 0x96
is sent only after 6 s without a frame, once, before the 12 s `STALE_MS` drop.
A beep now means the link is already sick.

0.9.34 (owner's log 2026-09-23 23:04, JK-PB1A16S15P fw 19.16 and JK_PB1A16S15P
fw 15.21): a 0x96 written right behind 0x97 is ignored - the BMS is busy
serving the 300 B device-info answer - so nothing streamed and the link fell
about 10 s after connect. The order is now the JK app's: 0x97, wait for the
device-info frame (`HANDSHAKE_WAIT_MS` 1.5 s at most), then 0x96 once
(`_handshake()`, not blocking `connect()`); `NUDGE_MS` is 3 s and the nudge
repeats every 3 s of silence (at most four before the 12 s drop); the first
five non-frame notifications of a link are logged in hex (`rx NB not a
frame`), because that log had something arriving 4 s after connect that no
line explained. Unit tests replay both logs and drive `connect()` over a fake
characteristic.

### Startup asks (0.9.42, owner's log 2026-09-25 01:19)

The m-00 pack (JK-PB1A16S15P, hw 19A, fw 19.16) stopped streaming on
0.9.33-0.9.41 while s-01 (fw 15.21) was fine. Its log: device info at
+133 ms, the handshake's 0x96 at +134 ms, then a 20 B command echo
(`aa 55 90 eb c8 01 01 ...`) and "AT\r\n" chatter, no settings frame, no
cell info; the silence nudge waited for the chatter to end (every byte had
bumped lastRxAt) and asked at +7 s and +10 s, which the pack ignored, then
it dropped the link 0.6 s after the +10 s ask (the same 10.6 s death as in
the 0.9.33 log). On 0.9.31 the same pack had streamed every time, started
by the 3 s poll's 0x96 at +3 s. So `startupAskDecision(firstCellAt,
askedAt, now)`: until the first cell-info frame, 0x96 is asked again every
NUDGE_MS after the previous ask, whatever else arrives (log `startup: no
cell info 3 s after the ask, N non-frame notifications so far ... asking
again (0x96, ask k)`, then `startup: cell info after k asks`); once cell
info flows the silence nudge takes over as before, so a streaming pack is
never polled and never beeps. The replay test runs today's log timing.
Non-frame notifications are counted (the first five still logged in full)
so the next log shows how long the chatter lasted. If m-00 still does not
stream, the next thing to try is delaying the handshake's first 0x96 to
+3 s after connect (0.9.31's timing exactly).

## Memory caps (0.9.34, the "Aw, Snap" of 2026-09-23)

The reader phone crashed on 0.9.31 after a day at 4 rows/s: today's file was
88 MB, 314k rows, and start-up parsed the whole of today and yesterday into
memory. Now `hist.readTail(day, MEM_TAIL_BYTES)` (24 MB, from the first whole
line; the worker returns `{text, total, cut}`) is the most that is read for
memory or a chart, the in-memory set is thinned evenly to `MEM_MAX_ROWS`
(60k, `thinRows()`, newest row always kept) and the log says when either
happened. The files keep every row. `readGz` no longer spreads a day into
constructor arguments (an 88 MB day threw).

## Live memory line (0.9.35)

Chrome hands a page a LIVE `performance.memory` only when it is cross-origin
isolated; otherwise the figure is quantised and refreshed every ~20 minutes
(the owner's phone showed 10 MB with 327k rows in memory, and a sandbox probe
saw the figure not move after allocating 200k objects). The site therefore
sends `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: credentialless` for /batray/ (deploy.sh
`_headers`, a site_checks rule), `memoryModel(perf, {precise, measured})`
carries `precise = crossOriginIsolated`, the line refreshes every 5 s
(`MEM_UI_MS`), and once a minute (`MEM_MEASURE_MS`)
`performance.measureUserAgentSpecificMemory()` gives the whole tab with a
breakdown (page / history worker / DOM / other, `memoryParts()`), which the
line shows in brackets and the `mem:` log line carries as `measured=`. On a
page without the headers the line says so. `credentialless` keeps the GA tag
and Google's cast sender loading.

## SQLite history (0.9.40, owner decision 2026-09-24)

"No more NDJSON, no more gz. SQLite, one file per day including live." The
worker runs the official sqlite.org WebAssembly build (`sqlite3.js` +
`sqlite3.wasm`, public domain, vendored) over its `opfs-sahpool` VFS: one
database `<YYYY-MM-DD>.sqlite` per UTC day in the pool directory
`batray-history-db`, today's included, with a `readings` table (dense `id`
per day handed out by the reader, `t`, pack, soc, v, i, w, ah, temps, MOS
flags, balance, error, cells as a u16 blob) and a unique `(p, t)` index.
Live rows are queued in the page (the only readings in main memory) and
inserted every 10 s and on hide; the DEMO pack goes into an in-memory
database that is never listed, exported or on disk. The chart is built
from bucket queries per window (`buckets()`, at most 800 points) and the
energy from a window function, refreshed after each flush: the page keeps
no table of rows, so a day of 300k rows costs nothing at start (the 0.9.34
"Aw, Snap"). Old `.ndjson` / `.ndjson.gz` files from before 0.9.40 are
neither read nor migrated (owner: day 0 is a breaking change); start logs
how many there are and Clear stored history removes them.

Owner rules, all tested: **read, write, insert and read tests including
same-time tests** (`batray_history_sql.test.js` on the real wasm in node,
20 inserts + 20 queries + 5 infos fired together in the browser),
**no block forever** - every store call carries a deadline
(`OP_TIMEOUT_MS`: insert 8 s, query 15 s, export/import 60 s ...) and rejects with a `TimeoutError` at it, three timeouts in a row
terminate the worker and start a fresh one (pending calls fail at once),
**failures go to the debug log** (once per distinct op + message, a full
disk every 10 s is one line) and **read/write statistics go to the debug
log** (`history stats: insert=N(Nok/Ffail/Ttimeout) mean/max ms rows ·
query=...` every heartbeat minute, then reset). The worker's own lines
arrive as `history worker: ...`.

Two Chrome facts, probed in the sandbox 2026-09-24, shape the edges:
(1) `pool.pauseVfs()` at pagehide crashed the renderer when the page then
entered the back/forward cache, so pagehide is synchronous: the queued rows
spill to localStorage (`batray_hist_spill`, restored by the next start),
the worker is terminated, and the next call starts a new one. (2) A worker
killed while it is busy in JavaScript never releases its OPFS access
handles (not after 2 minutes), so the fresh worker retries the pool for
20 s and the store then goes memory-only for the session, logs "the
storage pool stayed locked ... reload the page to store again" and the
Storage box says not stored; a reload takes the pool back. A worker that is
merely not answering (a timer) releases the pool on terminate at once. The
viewer's copy is by row id: `hist-req` carries `{day, maxId, contig}` per
day, the reader answers with the rows after `contig` as gzipped JSON in
`hist-file` base64 chunks. Backup is a `.tar` of the `.sqlite` files
(DB Browser for SQLite or Python opens a day); restore attaches each file
and merges the rows the local day lacks.

## Corrupt day files and the no-SQL-delete rule (0.9.41, owner 2026-09-24)

One file per day is also the space rule: a day is freed by unlinking its
file, never by a SQL delete (free pages stay until a compaction rewrites the
whole file). `batray_no_sql_delete.test.js` greps every first-party source
for `DELETE FROM`, `VACUUM`, `DROP TABLE` and `TRUNCATE TABLE` and fails on
a hit.

A damaged file (a bad flash block, a torn write) makes SQLite raise
`SQLITE_CORRUPT` / `SQLITE_NOTADB` on the next read or write. No repair at
this stage: the worker closes the file, logs `<day> database is corrupt
(<op>): ...`, and raises a `CorruptError` carrying the day and the op; the
store logs the failure and rethrows it; the caller decides
(`corruptDecision(day, today)`): the live writer (`flushHistory`) deletes
today's file, starts a new one and writes the flush's rows into it
(numbered from 1 on the reader; a viewer keeps the reader's ids), toasts
"Today's history file was damaged..."; a history reader (the chart query,
the day listing, the span, a transfer, Browse) deletes that day's file and
toasts "The history file of <day> was damaged and has been deleted."
Tested on the real wasm in node (a deserialized image with every byte after
the header set to 0xFF raises on every read and on a write, a full disk or a
bad statement does not) and in the browser through the `corrupt` worker
hook (today while live, a past day on a read).

## Copyright & license

Copyright (C) 2026 Kasidit Yusuf.

This is free software: you can redistribute it and/or modify it under the terms of
the **GNU General Public License, version 2** (see [`LICENSE`](../../LICENSE) at the
repository root). Distributed in the hope that it will be useful, but WITHOUT ANY
WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
PARTICULAR PURPOSE. Not a safety device: it cannot be relied on to prevent damage or danger.
