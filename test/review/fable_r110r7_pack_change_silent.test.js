// BatRay by ClearEvo.com - review test (Fable, round 7 of 0.9.110): the reader's TV message is not repeated when the pack the TV shows changes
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
// P2. Round 6 put the pack the TV shows into the reader's `tv` message so that every viewer's drawn picture is of
// that pack. A stream started on the reader follows the chip pressed there (its message says `pack: active.label`).
// The message is repeated "when something a viewer shows changed, or every TV_INFO_EVERY_MS" (tvInfoDue) - but the
// pack is not in the comparison, so after a chip tap on the reader the viewers go on drawing the old pack (under
// "drawn on this phone from the same readings") for up to 30 s while the TV already shows the other one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tvInfo, tvInfoDue } from '../../public/batray/tv-logic.js';

const st = { live: true, id: 'tvid', segs: 10, uploading: 0, dropped: 0, episodes: 0, error: null };
test('P2: the pack the TV shows changed (a chip tap on the reader): the message is due at once', () => {
  const t0 = 5_000_000, last = { info: tvInfo(st, { by: 'reader', pack: 'm-00' }), at: t0 };
  const now = tvInfo(st, { by: 'reader', pack: 's-01' });
  assert.equal(now.pack, 's-01');
  assert.equal(tvInfoDue(last, now, t0 + 1000), true, 'one second after the tap the viewers are still told nothing: they draw m-00 while the TV shows s-01');
});
test('control: nothing changed - no repeat before the 30 s', () => {
  const t0 = 5_000_000, last = { info: tvInfo(st, { by: 'reader', pack: 'm-00' }), at: t0 };
  assert.equal(tvInfoDue(last, tvInfo(st, { by: 'reader', pack: 'm-00' }), t0 + 1000), false);
});
