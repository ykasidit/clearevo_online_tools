// BatRay by ClearEvo.com - tests: review round 5 (Fable), the seam between the page and the Android app's service
// Copyright (C) 2026 Kasidit Yusuf
//
// This program is free software; you can redistribute it and/or modify it
// under the terms of the GNU General Public License as published by the Free
// Software Foundation; either version 2 of the License, or (at your option)
// any later version.
//
// This program is distributed in the hope that it will be useful, but WITHOUT
// ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
// FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
// more details: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
// Source: https://github.com/ykasidit/clearevo_online_tools
//
// One failing test per finding. What the app's Java does with a value is quoted beside each (bluetooth_gnss/batray_app).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pageKeys, settingsCalls } from '../public/batray/native-logic.js';
import { loadSettings } from '../public/batray/alerts-logic.js';

/** The page's localStorage, as far as the settings go. */
function storage(saved) { const m = new Map(Object.entries(pageKeys(saved))); return { get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => m.set(k, v), clear: () => m.clear() }; }
/** What Java's alerts.settings() answers for `saved`: the core's settings, and "events.phone" on unless switched off. */
const javaAlerts = (kept) => ({ ...loadSettings(kept), events: { ...loadSettings(kept).events, phone: !(kept && kept.events && kept.events.phone === false) } });
const pushed = (ls) => settingsCalls(ls.get).find(([name]) => name === 'alerts')[1].v;

// R5-3. The phone's own alerts (unplugged, battery low: the reader phone dying is how a watch ends) come back on by
// themselves. 0.1.x had a switch for them ("phone" in its `off` list); alerts.settings() carries it over as
// events.phone = false, and the service asks event("phone") before it tells. The page has no such switch, and its
// settings go through the core's alert_settings, which keeps only events.viewers / reader / net: the first time the
// person changes ANY alert setting, alerts.js save() writes its own object back and pushSettings() hands it to the app
// without "phone". Java: `e == null || e.optBoolean("phone", true)` -> on again, and nothing on the screen to switch it
// off with.
test('R5-3: an alert setting changed on the page does not switch the phone\'s own alerts back on', () => {
  const ls = storage({ alerts: javaAlerts({ channels: { chrome: true }, events: { phone: false } }), cut: null });
  assert.equal(pushed(ls).events.phone, false, 'as the app gave it, before anything is changed');
  const s = loadSettings(JSON.parse(ls.get('batray_alerts')));               // alerts.js at start
  s.rules.socLow.value = 33; ls.set('batray_alerts', JSON.stringify(s));     // alerts.js save(): the person changed one limit
  assert.equal(javaAlerts(pushed(ls)).events.phone, false, 'what the service reads after the push');
});

// R5-2 (the page's half; the app's half is test_review5_fable.java r5_2). After "Reset settings" the page pushes its
// own defaults, a browser's: notifications of this device off. A new install of the app has them on.
test('R5-2: Reset settings in the app leaves this phone\'s notifications as a new install has them', () => {
  const fresh = javaAlerts(null); fresh.channels.chrome = true;             // alerts.settings(): no "alerts" yet -> channels.chrome on
  const ls = storage({ alerts: fresh, cut: null });
  assert.equal(javaAlerts(pushed(ls)).channels.chrome, true, 'a new install');
  ls.clear();                                                                // app.js resetSettings(): every batray_* key goes, then pushSettings()
  assert.equal(javaAlerts(pushed(ls)).channels.chrome, true, 'after Reset settings');
});

// R5-1 (the viewer's half; the app's half is test_review5_fable.java r5_1). A viewer in Chrome never asks a reader that
// is the Android app for its TV picture. The viewer reads the reader's version from its hello and asks only a reader
// of 0.9.110 or later (tv-logic.js tvReaderCanMake, TV_READER_MIN). The app's hello carries the APP's version
// (relay_logic: put("version", facts "ver") = trace_shell.version = versionName, batray_app/VERSION "0.2.0+4"), and
// 0.2.0 is "older" than 0.9.110: the viewer logs "the reader runs BatRay 0.2.0, which cannot make the TV stream",
// tells its person the reader is too old and makes the stream on the viewer's own phone. The plan's "TV: made by the
// page while it is open; with the screen off a viewer's request is answered with why not" is never reached.
test('R5-1: a viewer asks a reader that is the Android app (its hello says 0.2.0) for the TV picture', async () => {
  const { tvReaderCanMake } = await import('../public/batray/tv-logic.js');
  const f = path.resolve(import.meta.dirname, '../../bluetooth_gnss/batray_app/VERSION');
  const version = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('+')[0] : '0.2.0';
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(tvReaderCanMake('0.9.113'), true, 'the page as a reader');
  assert.equal(tvReaderCanMake(version), true, `the app as a reader, version ${version}`);
});

// R5-6. The Bluetooth GNSS share viewer (public/btgnss, online at /btgnss/) cannot load any more. Its live-logic.js and
// sync.js are links to BatRay's files, and BatRay's live-logic.js now starts with `import { core, CORE } from
// './core.js'` (the rules in Rust). public/btgnss has no core.js (nor the core-wasm-bytes.js behind it): in a browser
// the page's first module fails to load and nothing is drawn for anyone who opens a share link. Two tests of the suite
// are red for it already (btgnss_viewer.test.js "the page asks for its modules at once", btgnss_typecheck), so
// ./test.sh and with it build.sh stop before a deploy; this one says which file.
test('R5-6: every module the Bluetooth GNSS share viewer imports is in its folder', () => {
  const dir = path.resolve(import.meta.dirname, '../public/btgnss'), seen = new Set(['app.js']), todo = ['app.js'], missing = [];
  while (todo.length) {
    const f = todo.shift(), file = path.join(dir, f);
    if (!fs.existsSync(file)) { missing.push(f); continue; }
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/^import\b[^;'"]*['"](\.[^'"]+)['"]/gm)) {
      const to = path.relative(dir, path.resolve(path.dirname(file), m[1]));
      if (!seen.has(to)) { seen.add(to); todo.push(to); }
    }
  }
  assert.deepEqual(missing, [], `imported by the viewer's modules and not in public/btgnss: ${missing.join(', ')}`);
});
