// BatRay by ClearEvo.com - review tests (fable, 0.9.105): a reader between links gets no background notice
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
// awayHidden() judges ONCE, at the hide, with reading = "some pack is connected right now". A reader that does not
// share and is in its reconnect countdown / connecting (the backyard packs drop every 5 h and take ~13 s to come back;
// a status-133 night is hours of it) is "not reading or sharing": no notification, and not even a log line. Chrome
// freezes it a minute later all the same, mid-reconnect, for good. The decision has no input for "wants to read".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { awayDecision } from '../../public/batray/push-logic.js';

test('a reader in its reconnect countdown (not sharing) still gets the background notice', () => {
  const d = awayDecision({ viewer: false, reading: false, reconnecting: true, sharing: false, permission: 'granted', sw: true });
  assert.equal(d.notify, true, `got ${JSON.stringify(d)}`);
});
test('the shell passes the packs that are trying to connect, not only the connected ones', () => {
  const app = readFileSync(new URL('../../public/batray/app.js', import.meta.url), 'utf8');
  const fn = app.slice(app.indexOf('async function awayHidden'), app.indexOf('function awayFrozen'));
  assert.match(fn, /phase|reconnect|countdown|connecting/, 'awayHidden looks only at p.connected');
});
test('negative: an idle reader page (nothing wanted) and a viewer get none', () => {
  assert.equal(awayDecision({ viewer: false, reading: false, reconnecting: false, sharing: false, permission: 'granted', sw: true }).notify, false);
  assert.equal(awayDecision({ viewer: true, reading: true, reconnecting: true, sharing: false, permission: 'granted', sw: true }).notify, false);
});
