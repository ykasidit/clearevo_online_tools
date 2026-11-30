// BatRay by ClearEvo.com - the quiet tone that keeps a reader running in the background (pure logic)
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
// Chrome freezes a hidden page a minute after it is hidden unless it is audible (Blink PageSchedulerImpl::
// IsBackgrounded() = !visible && !audio playing); "audible" = the output power, 10*log10(mean square), at or above
// -72.25 dBFS (services/audio/output_stream.cc kSilenceThresholdDBFS). Bluetooth, WebSockets and Web Locks do not
// count (owner's reader 2026-11-29: all three held, frozen 60 s after a search tab came in front). So a reader plays
// a 30 Hz sine at about -47 dBFS: 25 dB over the threshold, below what a phone speaker reproduces. The clip is longer
// than 5 s so Chrome treats it as persistent media (media/base/media_content_type.cc), with a media session.

export const TONE_KEY = 'batray_tone';                  // localStorage: '0' = off; anything else (never set) = on
export const TONE = Object.freeze({ rate: 8000, hz: 30, secs: 8, amp: 0.0063 });
export const SILENCE_DBFS = -72.24719896;                // Chromium's audible threshold
export const TONE_RETRY_MS = 5000;                       // a tone the browser paused (a call, audio focus) is tried again after this

/** On unless the person turned it off. */
export function toneOn(stored) { return stored !== '0'; }

/** The power Chromium measures for a sine of this amplitude, in dBFS. */
export function toneDbfs(amp) { return amp > 0 ? 10 * Math.log10((amp * amp) / 2) : -Infinity; }

/** A mono 16-bit PCM WAV of a whole number of cycles, so `loop` has no seam.
 *  @param {{rate: number, hz: number, secs: number, amp: number}} t */
export function toneWav({ rate, hz, secs, amp }) {
  if (!(rate > 0 && hz > 0 && secs > 0 && amp > 0 && amp < 1) || !Number.isInteger(hz * secs) || hz * 2 >= rate)
    throw new RangeError('tone: rate, hz, secs, amp out of range or not a whole number of cycles');
  const n = Math.round(rate * secs), data = n * 2;
  const b = new Uint8Array(44 + data), v = new DataView(b.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + data, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, data, true);
  for (let i = 0; i < n; i++)
    v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * amp * 32767), true);
  return b;
}

/** Whether a page wants the tone now: a reader whose own pack is read or being reconnected, or that shares.
 *  @param {{on: boolean, viewer: boolean, reading: boolean, reconnecting: boolean, sharing: boolean}} o */
export function toneWanted({ on, viewer, reading, reconnecting, sharing }) {
  if (viewer) return { want: false, why: 'a viewer' };
  if (!on) return { want: false, why: 'off in Notes' };
  if (!reading && !reconnecting && !sharing) return { want: false, why: 'not reading, reconnecting or sharing' };
  return { want: true, why: [reading ? 'reading' : reconnecting ? 'reconnecting' : '', sharing ? 'sharing' : ''].filter(Boolean).join(' and ') };
}

export function toneState() { return { playing: false, retryAt: 0, refused: '', plays: 0, pauses: 0 }; }

/** What the loop does now. 'play' | 'stop' | 'wait' (a back-off or a refusal waiting for a tap) | 'none'. */
export function toneDecision(ts, { want, now }) {
  if (!want) return ts.playing ? 'stop' : 'none';
  if (ts.playing) return 'none';
  if (ts.refused === 'NotAllowedError') return 'wait';  // autoplay: only a tap on the page lets it start
  if (ts.retryAt && now < ts.retryAt) return 'wait';
  return 'play';
}

/** One thing that happened to the tone; updates ts, returns the log line.
 *  ev: 'played' | 'refused' (name) | 'stopped' | 'browser-paused' | 'tap' */
export function toneEvent(ts, ev, { now = 0, name = '', message = '' } = {}) {
  switch (ev) {
  case 'played':
    ts.playing = true; ts.retryAt = 0; ts.refused = ''; ts.plays++;
    return `tone: playing (${ts.plays})`;
  case 'refused':
    ts.playing = false; ts.refused = name || 'Error'; ts.retryAt = now + TONE_RETRY_MS;
    return name === 'NotAllowedError' ? 'tone: Chrome wants a tap first - it starts at the next tap on the page' : `tone: refused ${ts.refused} ${message}`.trim();
  case 'stopped':
    ts.playing = false; ts.retryAt = 0;
    return 'tone: stopped';
  case 'browser-paused':
    if (!ts.playing) return '';
    ts.playing = false; ts.pauses++; ts.retryAt = now + TONE_RETRY_MS;
    return `tone: paused by the browser (${ts.pauses}) - again in ${TONE_RETRY_MS / 1000} s`;
  case 'tap':
    if (ts.refused !== 'NotAllowedError') return '';
    ts.refused = ''; ts.retryAt = 0;
    return 'tone: a tap - starting';
  default:
    return '';
  }
}

/** The state word for Notes, the status and the log: playing / off / tap / waiting / idle. */
export function toneWord(ts, { on, want }) {
  if (!on) return 'off';
  if (ts.playing) return 'playing';
  if (ts.refused === 'NotAllowedError') return 'tap';
  return want ? 'waiting' : 'idle';
}
