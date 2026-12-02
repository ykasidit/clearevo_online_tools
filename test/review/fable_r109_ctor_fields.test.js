// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F5: three fields of TvStream fell into a comment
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
//
// tv.js, the constructor: the 0.9.109 line `this.now = ...;  // the frame clock: ...` was put in front of
// `this.initSent = false; this.initBytes = null; this.reviving = false;` on the same line, so those three
// initialisations are now the tail of the comment. Nothing breaks today (undefined is falsy and makeEncoder() sets
// initSent), but the state object no longer says what it holds, and `reviving === false` / `initBytes === null`
// comparisons would read wrong before the first upload.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TvStream } from '../../public/batray/tv.js';

test('F5 a new TvStream has its upload state set: initSent false, initBytes null, reviving false', () => {
  const t = new TvStream({});
  assert.deepEqual({ initSent: t.initSent, initBytes: t.initBytes, reviving: t.reviving }, { initSent: false, initBytes: null, reviving: false });
});
