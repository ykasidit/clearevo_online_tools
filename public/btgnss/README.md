# Bluetooth GNSS live viewer by ClearEvo.com

Copyright (C) 2026 Kasidit Yusuf

This program is free software; you can redistribute it and/or modify it under the terms of the GNU General Public
License as published by the Free Software Foundation; either version 2 of the License, or (at your option) any later
version. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; see
https://www.gnu.org/licenses/old-licenses/gpl-2.0.html

The page a share link from the Bluetooth GNSS Android app opens (`/btgnss/?view=<room>#k=<key>`): the phone's own main
screen, live, about once a second. The state is encrypted on the phone and decrypted in this browser with the key from
the link's `#` part, which browsers do not send to a server. It uses BatRay's relay and format (`live-logic.js`, its own copy: BatRay's needs the whole Rust core now; and
`sync.js` are BatRay's files, linked here). Several phones on one page: More, "Add another phone", with that phone's
full share link; each has its tab and "All on a map" shows them together. The page's address keeps them all in its `#`
part (`#k=<key>&d=<room>.<key>~...`).

Files:
- `app/`: the Android app's screen, file by file (bluetooth_gnss `panels/`, GPL v2 or later, its libraries' licences
  in `app/vendor/`). Never edited here: change it in the app and run `tool/sync_btgnss_app.sh`. In a frame it loads its
  own `viewer-bridge.js`, which answers the screen's questions from the shared state (`app/viewer-logic.js`); an import map
  leaves out what a viewer never shows, and the modules are asked for at once (list: the app's `tool/viewer_preload.mjs`).
- `app.js` (the shell: one socket loop per phone, the strip, the tabs, the frame, the map of all phones),
  `viewer-logic.js` and `viewer-text-logic.js` (pure, tested in `test/btgnss_viewer.test.js`; English and Japanese).

Opening a link: the frame is asked for with the page and stays invisible until the screen in it says that it is drawn whole
(`viewer_drawn`); until then one placeholder says "Opening ...". "Nothing has arrived" is said only once the room's socket
has been open for 3 s. A new session of the same phone is drawn behind the old screen.

Tests: `node test/browser/btgnss_open.mjs` (every drawn frame while a link opens; `--measure [--rtt=150 --kbit=1600
--cpu=4]`: the timeline), `node test/browser/btgnss_viewer.mjs` (its own fake relay and Chrome: several phones, links, old, stopped,
wrong key, reconnect) and `node test/browser/btgnss_live.mjs --app=<bluetooth_gnss checkout>`: the app's real service,
parser and sender on this machine drive a road trip, and what stands on the phone's screen is compared with what stands
on the viewer's (`--live` runs it against the deployed page and relay).

Parts of this page were written with Claude (an AI model), directed, guided and reviewed by the developer.
