// BatRay by ClearEvo.com - tests: the quiet tone that keeps a reader running in the background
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
import test from 'node:test';
import assert from 'node:assert/strict';
import { TONE, TONE_KEY, SILENCE_DBFS, TONE_RETRY_MS, toneOn, toneDbfs, toneWav, toneWanted, toneState, toneDecision, toneEvent, toneWord } from '../public/batray/tone-logic.js';

/** The samples of a 16-bit mono WAV, as -1..1. */
function samples(wav) {
  const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const n = v.getUint32(40, true) / 2, out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = v.getInt16(44 + i * 2, true) / 32767;
  return out;
}
/** What Chromium's AudioPowerMonitor reports: 10 * log10(mean square). */
function powerDbfs(x) { let s = 0; for (const a of x) s += a * a; return 10 * Math.log10(s / x.length); }

test('on unless the person turned it off (on by default, owner 2026-11-30)', () => {
  assert.equal(TONE_KEY, 'batray_tone');
  assert.equal(toneOn(null), true);
  assert.equal(toneOn(undefined), true);
  assert.equal(toneOn('1'), true);
  assert.equal(toneOn('0'), false);
  assert.equal(toneOn('junk'), true);
});

test('the WAV: a valid mono 16-bit PCM header, longer than Chrome\'s 5 s "transient" limit', () => {
  const w = toneWav(TONE), v = new DataView(w.buffer);
  const str = (o, n) => String.fromCharCode(...w.subarray(o, o + n));
  assert.equal(str(0, 4), 'RIFF'); assert.equal(str(8, 4), 'WAVE'); assert.equal(str(12, 4), 'fmt '); assert.equal(str(36, 4), 'data');
  assert.equal(v.getUint32(4, true), w.length - 8);
  assert.equal(v.getUint16(20, true), 1);                // PCM
  assert.equal(v.getUint16(22, true), 1);                // mono
  assert.equal(v.getUint32(24, true), TONE.rate);
  assert.equal(v.getUint32(28, true), TONE.rate * 2);
  assert.equal(v.getUint16(34, true), 16);
  const secs = v.getUint32(40, true) / 2 / TONE.rate;
  assert.equal(secs, TONE.secs);
  assert.ok(secs > 5, 'media/base/media_content_type.cc: 5 s or shorter is transient (no lasting media session)');
});

test('loud enough for Chrome, with a margin; far from loud', () => {
  const x = samples(toneWav(TONE));
  const db = powerDbfs(x);
  assert.ok(Math.abs(db - toneDbfs(TONE.amp)) < 0.5, `measured ${db} vs ${toneDbfs(TONE.amp)}`);
  assert.ok(db >= SILENCE_DBFS + 20, `${db} dBFS: needs >= 20 dB over Chromium's ${SILENCE_DBFS}`);
  assert.ok(db <= -40, `${db} dBFS is not quiet`);
  assert.ok(Math.max(...x.map(Math.abs)) < 0.01, 'peak under 1 % of full scale');
  // every 1 s slice is audible on its own (Chromium polls the level 15 times a second, no long silent stretch)
  for (let s = 0; s < TONE.secs; s++) assert.ok(powerDbfs(x.subarray(s * TONE.rate, (s + 1) * TONE.rate)) > SILENCE_DBFS + 20);
});

test('the loop has no seam: a whole number of cycles, the last sample leads into the first', () => {
  const x = samples(toneWav(TONE)), n = x.length;
  assert.equal(x[0], 0);
  const step = Math.sin((2 * Math.PI * TONE.hz) / TONE.rate) * TONE.amp;
  assert.ok(Math.abs(x[n - 1] - -step) < 2 / 32767, `last ${x[n - 1]} vs ${-step}`);
});

test('negative: a tone that would click, alias or be silent is refused', () => {
  assert.throws(() => toneWav({ ...TONE, secs: 8.01 }), RangeError);       // not a whole number of cycles
  assert.throws(() => toneWav({ ...TONE, hz: 4000 }), RangeError);         // at Nyquist
  assert.throws(() => toneWav({ ...TONE, amp: 0 }), RangeError);
  assert.throws(() => toneWav({ ...TONE, amp: 1 }), RangeError);
  assert.throws(() => toneWav({ ...TONE, rate: 0 }), RangeError);
  assert.throws(() => toneWav({ ...TONE, secs: -1 }), RangeError);
  assert.equal(toneDbfs(0), -Infinity);
});

test('wanted only on a reader that reads, reconnects or shares, with the setting on', () => {
  const base = { on: true, viewer: false, reading: false, reconnecting: false, sharing: false };
  assert.deepEqual(toneWanted({ ...base, reading: true }), { want: true, why: 'reading' });
  assert.deepEqual(toneWanted({ ...base, reconnecting: true }), { want: true, why: 'reconnecting' });
  assert.deepEqual(toneWanted({ ...base, sharing: true }), { want: true, why: 'sharing' });
  assert.deepEqual(toneWanted({ ...base, reading: true, sharing: true }), { want: true, why: 'reading and sharing' });
  assert.deepEqual(toneWanted(base), { want: false, why: 'not reading, reconnecting or sharing' });
  assert.deepEqual(toneWanted({ ...base, reading: true, on: false }), { want: false, why: 'off in Notes' });
  assert.deepEqual(toneWanted({ ...base, reading: true, viewer: true }), { want: false, why: 'a viewer' });
});

test('replay: connect, the browser pauses it (a call), back after the back-off, autoplay refused until a tap, off', () => {
  const ts = toneState();
  const now = 1000;
  assert.equal(toneDecision(ts, { want: false, now }), 'none');
  assert.equal(toneWord(ts, { on: true, want: false }), 'idle');
  assert.equal(toneDecision(ts, { want: true, now }), 'play');
  assert.equal(toneWord(ts, { on: true, want: true }), 'waiting');
  assert.equal(toneEvent(ts, 'played'), 'tone: playing (1)');
  assert.equal(toneDecision(ts, { want: true, now }), 'none');
  assert.equal(toneWord(ts, { on: true, want: true }), 'playing');
  // a phone call takes the audio focus
  assert.match(toneEvent(ts, 'browser-paused', { now }), /paused by the browser \(1\) - again in 5 s/);
  assert.equal(toneDecision(ts, { want: true, now: now + TONE_RETRY_MS - 1 }), 'wait');
  assert.equal(toneDecision(ts, { want: true, now: now + TONE_RETRY_MS }), 'play');
  toneEvent(ts, 'played');
  // the page was reopened by the resume flow without a tap: Chrome refuses audible autoplay
  toneEvent(ts, 'stopped');
  assert.equal(toneEvent(ts, 'refused', { now, name: 'NotAllowedError', message: 'play() failed' }), 'tone: Chrome wants a tap first - it starts at the next tap on the page');
  assert.equal(toneDecision(ts, { want: true, now: now + 60000 }), 'wait', 'no retry loop against the autoplay rule');
  assert.equal(toneWord(ts, { on: true, want: true }), 'tap');
  assert.equal(toneEvent(ts, 'tap'), 'tone: a tap - starting');
  assert.equal(toneDecision(ts, { want: true, now }), 'play');
  toneEvent(ts, 'played');
  assert.equal(ts.plays, 3);
  // the person turns it off
  assert.equal(toneDecision(ts, { want: false, now }), 'stop');
  assert.equal(toneEvent(ts, 'stopped'), 'tone: stopped');
  assert.equal(toneEvent(ts, 'browser-paused', { now }), '', 'our own pause is not the browser\'s');
  assert.equal(ts.pauses, 1);
  assert.equal(toneWord(ts, { on: false, want: false }), 'off');
});

test('negative: other refusals retry after the back-off; a tap without a refusal and unknown events change nothing', () => {
  const ts = toneState();
  assert.equal(toneEvent(ts, 'refused', { now: 0, name: 'TimeoutError', message: 'no answer' }), 'tone: refused TimeoutError no answer');
  assert.equal(toneDecision(ts, { want: true, now: TONE_RETRY_MS - 1 }), 'wait');
  assert.equal(toneDecision(ts, { want: true, now: TONE_RETRY_MS }), 'play');
  assert.equal(toneEvent(ts, 'refused', { now: 0 }), 'tone: refused Error');
  const before = JSON.stringify(ts);
  assert.equal(toneEvent(ts, 'tap'), '');
  assert.equal(toneEvent(ts, 'nonsense'), '');
  assert.equal(toneEvent(ts, 'browser-paused'), '');
  assert.equal(JSON.stringify(ts), before);
});
