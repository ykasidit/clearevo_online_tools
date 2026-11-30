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
import { readFileSync } from 'node:fs';
import { TONE, TONE_KEY, SILENCE_DBFS, TONE_RETRY_MS, toneOn, toneDbfs, toneWav, toneWanted, toneState, toneDecision, toneEvent, toneSet, toneWord, toneCheck } from '../public/batray/tone-logic.js';
import { checklist, setupWarn } from '../public/batray/setup-logic.js';
import { I18N } from '../public/batray/i18n.js';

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
  let playing = false;
  const word = (want, on = true) => toneWord(ts, { on, want, playing });
  assert.equal(toneDecision(ts, { want: false, playing }), 'none');
  assert.equal(word(false), 'idle');
  assert.equal(toneDecision(ts, { want: true, playing }), 'play');
  assert.equal(word(true), 'waiting');
  toneEvent(ts, 'start');
  assert.deepEqual(toneEvent(ts, 'played'), { line: 'tone: playing (1)', retryMs: 0 });
  assert.equal(toneEvent(ts, 'browser-played').line, '', 'the playing event of our own play(), after it resolved');
  playing = true;
  assert.equal(toneDecision(ts, { want: true, playing }), 'none');
  assert.equal(word(true), 'playing');
  // a phone call takes the audio focus: 5 s, then 15 s, then every minute while it keeps happening
  playing = false;
  const e = toneEvent(ts, 'browser-paused');
  assert.deepEqual(e, { line: 'tone: paused by the browser (1, 1 in a row) - again in 5 s', retryMs: 5000 });
  assert.equal(toneDecision(ts, { want: true, playing, retryLeftMs: 1 }), 'wait');
  assert.equal(toneDecision(ts, { want: true, playing, retryLeftMs: 0 }), 'play');
  toneEvent(ts, 'start'); toneEvent(ts, 'played'); toneEvent(ts, 'browser-played'); playing = true;
  assert.equal(toneEvent(ts, 'browser-paused').retryMs, 15000, 'played again, paused again: the back-off grows');
  playing = false; toneEvent(ts, 'start'); toneEvent(ts, 'played'); toneEvent(ts, 'browser-played');
  assert.equal(toneEvent(ts, 'browser-paused').retryMs, 60000);
  assert.equal(toneEvent(ts, 'browser-paused').retryMs, 60000, 'capped at a minute');
  // Chrome resumes the player itself when the transient loss ends (AudioFocusDelegate AUDIOFOCUS_GAIN): seen and said
  assert.equal(toneEvent(ts, 'browser-played').line, 'tone: playing again - the browser resumed it');
  assert.equal(ts.retrying, false);
  playing = true;
  // the page reopened without a tap: Chrome refuses audible autoplay
  assert.equal(toneDecision(ts, { want: false, playing }), 'stop');
  toneEvent(ts, 'stopped'); playing = false;
  assert.equal(toneEvent(ts, 'browser-paused').line, '', 'our own pause is not the browser\'s');
  toneEvent(ts, 'start');
  assert.deepEqual(toneEvent(ts, 'refused', { name: 'NotAllowedError', message: 'play() failed' }), { line: 'tone: Chrome wants a tap first - it starts at the next tap on the page', retryMs: 0 });
  assert.equal(toneDecision(ts, { want: true, playing }), 'wait', 'no retry loop against the autoplay rule');
  assert.equal(word(true), 'tap');
  assert.equal(toneEvent(ts, 'tap').line, 'tone: a tap - starting');
  assert.equal(toneDecision(ts, { want: true, playing }), 'play');
  toneEvent(ts, 'start'); toneEvent(ts, 'played'); toneEvent(ts, 'browser-played'); playing = true;
  assert.equal(ts.plays, 4);
  // the media notification's pause: held for this page load, the box ticked again lifts it
  assert.match(toneEvent(ts, 'hold').line, /off until this page reloads/);
  assert.equal(toneDecision(ts, { want: true, playing }), 'stop', 'held: stopped although wanted');
  toneEvent(ts, 'stopped'); playing = false;
  assert.equal(word(true), 'held');
  assert.equal(toneDecision(ts, { want: true, playing }), 'none');
  toneSet(ts, true);
  assert.equal(toneDecision(ts, { want: true, playing }), 'play');
  // the person turns it off
  assert.equal(word(true, false), 'off');
});

test('Fable r106 1: no back-off stays armed once the tone is not wanted (the loop slept 0 ms for ever: 695 repaints in 3 s)', () => {
  const ts = toneState();
  toneEvent(ts, 'start'); toneEvent(ts, 'played');
  assert.equal(toneEvent(ts, 'browser-paused').retryMs, 5000);
  assert.equal(toneDecision(ts, { want: false, playing: false }), 'none');
  toneEvent(ts, 'unwanted');
  assert.equal(ts.retrying, false);
  assert.equal(ts.inRow, 0, 'the next pause starts from 5 s again');
  const app = readFileSync(new URL('../public/batray/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(retry && toneWantNow\(\)\.want\) arms\.due/, 'the shell arms the back-off only while wanted');
});

test('Fable r106 2: a tone left playing is stopped - the decision reads the element, not a flag', () => {
  const ts = toneState();          // the loop never saw it start (Chrome resumed it, or play() answered after the 10 s give-up)
  assert.equal(toneDecision(ts, { want: false, playing: true }), 'stop');
  assert.equal(toneDecision(ts, { want: true, playing: true }), 'none');
  assert.equal(toneWord(ts, { on: false, want: false, playing: true }), 'off');
});

test('Fable r106 3: a ticked tone that Chrome refuses to start is not "ok" in the reader checklist, and the ⚠ shows', () => {
  const ts = toneState();
  toneEvent(ts, 'refused', { name: 'NotAllowedError' });
  const word = toneWord(ts, { on: true, want: true, playing: false });
  assert.equal(word, 'tap');
  assert.equal(toneCheck(word), 'missing');
  const items = checklist({ compatOk: true, bluetooth: true, getDevices: true, notifications: 'granted', persisted: true, history: 'opfs', wakeLock: true, charging: true, push: true, tone: word });
  assert.equal(items.find((i) => i.id === 'tone').state, 'missing');
  assert.equal(setupWarn({ items, reader: true, running: true }), true);
});

test('Fable r106 6: the back-off is a deadline() in the shell, so a clock stepped back cannot stretch it', () => {
  const ts = toneState();
  toneEvent(ts, 'browser-paused');
  assert.equal(toneDecision(ts, { want: true, playing: false, retryLeftMs: 0 }), 'play', 'only what is left of the deadline counts');
  const src = readFileSync(new URL('../public/batray/tone-logic.js', import.meta.url), 'utf8');
  assert.ok(!/Date\.now|retryAt/.test(src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')), 'no clock in the decisions');
});

test('Fable r106 text: nothing says the tone plays when it may not, and no untested hearing claim', () => {
  for (const code of ['en', 'th']) {
    const t = I18N[code];
    assert.ok(!/so BatRay plays a quiet tone|BatRay จึงเล่นเสียงเบา/.test(t.frontNote), `${code}: frontNote says the tone plays`);
    assert.ok(!/phone speaker|ลำโพงมือถือ/.test(t.toneNote), `${code}: a speaker claim`);
    assert.ok(!/keeps reading|อ่านค่าต่อในเบื้องหลัง/.test(t.toneMediaTitle + t.setupItem.tone), `${code}: "keeps reading" asserted`);
    for (const k of ['frontToneOff', 'frontToneHeld', 'frontToneTap']) assert.equal(typeof t[k], 'string', `${code}.${k}`);
    for (const w of ['playing', 'off', 'held', 'tap', 'waiting', 'idle']) assert.equal(typeof t.toneWord[w], 'string', `${code}.toneWord.${w}`);
  }
  assert.match(I18N.en.toneNote, /another app's audio pauses while it plays/);
  assert.match(I18N.en.toneNote, /waits for one tap/);
});

test('negative: other refusals retry after 5 s; a tap without a refusal, a stray unwanted and unknown events change nothing', () => {
  const ts = toneState();
  assert.deepEqual(toneEvent(ts, 'refused', { name: 'TimeoutError', message: 'no answer' }), { line: 'tone: refused TimeoutError no answer', retryMs: TONE_RETRY_MS[0] });
  assert.equal(toneDecision(ts, { want: true, playing: false, retryLeftMs: 10 }), 'wait');
  assert.equal(toneEvent(ts, 'refused').line, 'tone: refused Error');
  const t2 = toneState(), before = JSON.stringify(t2);
  assert.equal(toneEvent(t2, 'tap').line, '');
  assert.equal(toneEvent(t2, 'unwanted').line, '');
  assert.equal(toneEvent(t2, 'nonsense').line, '');
  assert.equal(JSON.stringify(t2), before);
  assert.equal(toneCheck(null), 'unknown');
  assert.equal(toneCheck(''), 'unknown');
});

test('0.9.107, owner\'s reader 2026-11-30: a loop wrap fires "playing" every 8 s on Android - logged once at the start, never per wrap', () => {
  const ts = toneState();
  toneEvent(ts, 'start'); toneEvent(ts, 'played');
  assert.equal(toneEvent(ts, 'browser-played').line, '', 'its own playing event');
  for (let k = 0; k < 3176; k++) assert.equal(toneEvent(ts, 'browser-played').line, '', `wrap ${k}`);
  assert.equal(ts.plays, 1);
  // a real pause by the browser, then the browser resumes it: said once
  assert.equal(toneEvent(ts, 'browser-paused').retryMs, 5000);
  assert.equal(toneEvent(ts, 'browser-played').line, 'tone: playing again - the browser resumed it');
  assert.equal(ts.retrying, false);
  assert.equal(toneEvent(ts, 'browser-played').line, '', 'the next wrap is quiet again');
});
