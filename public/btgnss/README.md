# Bluetooth GNSS live viewer by ClearEvo.com

Copyright (C) 2026 Kasidit Yusuf

This program is free software; you can redistribute it and/or modify it under the terms of the GNU General Public
License as published by the Free Software Foundation; either version 2 of the License, or (at your option) any later
version. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; see
https://www.gnu.org/licenses/old-licenses/gpl-2.0.html

The page a share link from the Bluetooth GNSS Android app opens (`/btgnss/?view=<room>#k=<key>`): the phone's screen
(position, fix, satellites) live, decrypted in the browser with the key from the link's `#` part. It uses BatRay's
relay and format (`live-logic.js`, `sync.js` are BatRay's files, linked here). Several phones on one page: "Add
another device" takes another phone's full share link; every phone is on one map and has its own tab. The page's
address keeps them all in its `#` part (`#k=<key>&d=<room>.<key>~...`).

Files: `app.js` (the shell: one socket loop per phone, the map, the tabs), `viewer-logic.js` (pure, tested in
`test/btgnss_viewer.test.js`), `view-text.js` and `sky-logic.js` (copies of the app's `panels/` modules, kept equal by
that test), `maplibre-gl.*` (MapLibre GL JS 5, BSD-3-Clause, `maplibre-gl.LICENSE.txt`). Browser test:
`node test/browser/btgnss_viewer.mjs` (its own fake relay and Chrome).

Parts of this page were written with Claude (an AI model), directed, guided and reviewed by the developer.
