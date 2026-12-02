// BatRay by ClearEvo.com - Show on TV pure logic: fMP4 box splitting into HLS segments, links (tested)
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

// The muxer writes one byte stream - ftyp, moov, then moof+mdat pairs - but
// not strictly forward: it seeks back to patch a box header or a moof after
// its samples are written, all synchronously inside the call that closed the
// fragment. So the splitter is a positioned buffer, and the app takes segments
// only after such a call returned (a key chunk was added, or finalize ran).
// HLS wants ftyp+moov as the init segment and each moof+mdat as a media segment.

const ascii = (u8, at) => String.fromCharCode(u8[at], u8[at + 1], u8[at + 2], u8[at + 3]);

export class BoxSplitter {
  constructor() { this.buf = new Uint8Array(1 << 16); this.len = 0; this.base = 0; }
  /** A write at an absolute file position (the muxer's StreamTarget onData). */
  push(u8, position = this.base + this.len) {
    if (!(u8 instanceof Uint8Array)) u8 = new Uint8Array(u8);
    if (position < this.base) throw new Error(`write at ${position} below consumed data (${this.base})`);
    const off = position - this.base, need = off + u8.length;
    if (need > this.buf.length) { const n = new Uint8Array(Math.max(need, this.buf.length * 2)); n.set(this.buf.subarray(0, this.len)); this.buf = n; }
    this.buf.set(u8, off);
    this.len = Math.max(this.len, need);
  }
  /** Complete boxes from the front of the buffer: [{ type, start, end }]. */
  scan() {
    const out = []; let at = 0;
    const dv = new DataView(this.buf.buffer, this.buf.byteOffset, this.buf.byteLength);
    while (at + 8 <= this.len) {
      let size = dv.getUint32(at), head = 8;
      const type = ascii(this.buf, at + 4);
      if (size === 1) { if (at + 16 > this.len) break; size = Number(dv.getBigUint64(at + 8)); head = 16; }
      if (size === 0 || size < head) throw new Error(`bad box size ${size} for ${type}`);
      if (at + size > this.len) break;
      out.push({ type, start: at, end: at + size });
      at += size;
    }
    return out;
  }
  /** Drop the first n bytes (they were handed out). */
  consume(n) {
    this.buf.copyWithin(0, n, this.len); this.len -= n; this.base += n;
  }
}

/** Take whatever complete segments are available: { init, segments[] }.
 *  init = ftyp+moov once (null afterwards); each segment = moof+mdat. Call
 *  only when the muxer is between fragments (see above). */
export function takeSegments(splitter) {
  const out = { init: null, segments: [] };
  for (;;) {
    const boxes = splitter.scan();
    if (!boxes.length) break;
    const b0 = boxes[0];
    if (b0.type === 'ftyp') {
      const i = boxes.findIndex((b) => b.type === 'moov');
      if (i < 0) break;
      out.init = splitter.buf.slice(0, boxes[i].end); splitter.consume(boxes[i].end);
      continue;
    }
    if (b0.type === 'moof') {
      if (boxes.length < 2) break;
      if (boxes[1].type !== 'mdat') throw new Error(`moof followed by ${boxes[1].type}`);
      out.segments.push(splitter.buf.slice(0, boxes[1].end)); splitter.consume(boxes[1].end);
      continue;
    }
    splitter.consume(b0.end);                              // free / mfra / other boxes: not part of a segment
  }
  return out;
}

/** The playlist URL a TV fetches. */
export function tvLink(origin, id) { return `${origin}/batray/api/tv/${id}/index.m3u8`; }
/** The same stream as one growing fragmented MP4 (what a TV's own <video> element plays: Chromecast's default
 *  receiver took a plain MP4 and silently refused the HLS playlist, owner's logs 2026-09-27/28). */
export function tvMp4Link(origin, id) { return `${origin}/batray/api/tv/${id}/stream.mp4`; }

/** Segment boundary rule: frame k starts a new segment (key frame) every segS seconds. */
export function isSegmentStart(frame, fps, segS) { return frame % Math.max(1, Math.round(fps * segS)) === 0; }

// ---- The frame clock (owner's viewer log 2026-12-02: the TV stopped each time the phone came back to the tab). A
// hidden tab's timers fire on whole seconds, so "sleep 1 s after each frame" became one frame every 2 s while the
// page was in the background, each still stamped as 1 s: the stream ran at half speed, the TV's player drained its
// buffer within ~10 s and restarted at t=0. Now a frame's time is the real time since the stream (or its encoder)
// began, on the slot grid of 1 / fps: a late wake skips slots and the previous frame simply lasts longer, so the
// TV always gets as many seconds of video as went by. The loop sleeps until the next slot, not a fixed period. ----
/** One per encoder: t0 is set by the first frame. */
export function frameClock() { return { t0: null, last: -1, keyAt: 0, skipped: 0, lateRun: 0, forceKey: false }; }
/** The largest step between two frames, in slots: a segment never lasts longer than the target duration the stream
 *  gave the relay (segS + 1 s, its EXT-X-TARGETDURATION; the relay refuses over 30 s). A longer gap (a frozen page,
 *  one wake a minute) moves the clock's origin instead: the TV's timeline goes on from the last frame, a little
 *  behind the wall clock, which a live stream that was starved anyway does not mind (review 2026-12-02, F1/F2). */
export function maxStepSlots(fps, segS) { const per = Math.max(1, Math.round(fps * segS)); return Math.max(1, Math.round(fps * (segS + 1)) - (per - 1)); }
/** A new encoder takes over the same timeline: its first frame is a key frame and nothing of the old one's open
 *  segment is counted (its fragment never left the dead encoder). */
export function frameClockRebuilt(fc) { fc.forceKey = true; fc.keyAt = null; }
/** The frame for this moment, or null when this slot already has one (an early wake).
 *  Returns { slot, key, timestampUs, closedS: the segment that ends here (s) or null, skipped: slots missed now }. */
export function frameStep(fc, nowMs, fps, segS) {
  if (fc.t0 === null) fc.t0 = nowMs;
  let slot = Math.max(0, Math.floor(((nowMs - fc.t0) * fps) / 1000 + 1e-9));
  if (slot <= fc.last) return null;
  const skipped = fc.last < 0 ? 0 : slot - fc.last - 1;
  const step = maxStepSlots(fps, segS);
  if (fc.last >= 0 && slot - fc.last > step) { fc.t0 += ((slot - fc.last - step) * 1000) / fps; slot = fc.last + step; }   // a long gap: the timeline goes on from here
  const per = Math.max(1, Math.round(fps * segS));
  const key = fc.forceKey || fc.last < 0 || Math.floor(slot / per) !== Math.floor(fc.last / per);
  let closedS = null;
  if (key) { if (fc.last >= 0 && fc.keyAt !== null) closedS = (slot - fc.keyAt) / fps; fc.keyAt = slot; fc.forceKey = false; }
  fc.last = slot; fc.skipped += skipped;
  return { slot, key, timestampUs: Math.round((slot * 1e6) / fps), closedS, skipped };
}
/** What the open segment lasts so far (the last one, at a stop). */
export function openSegmentS(fc, fps) { return fc.last < 0 || fc.keyAt === null ? 0 : (fc.last + 1 - fc.keyAt) / fps; }
/** How long to sleep until the next slot (0 before the first frame). */
export function frameDelayMs(fc, nowMs, fps) { return fc.t0 === null ? 0 : Math.max(0, fc.t0 + ((fc.last + 1) * 1000) / fps - nowMs); }
/** One log line when frames start coming late (a hidden tab) and one when they are on time again, with the count:
 *  never a line per frame. Returns the line or ''. */
export function lateLine(fc, skipped) {
  if (skipped > 0) { fc.lateRun += skipped; return fc.lateRun === skipped ? `tv: frames are coming late (the tab is in the background?) - each frame lasts longer, the TV keeps real time` : ''; }
  if (fc.lateRun === 0) return '';
  const n = fc.lateRun; fc.lateRun = 0;
  return `tv: frames on time again (${n} late slot${n === 1 ? '' : 's'} meanwhile)`;
}

// ---- Upload lines: the first few in full, then one summary a minute (the 2026-12-02 viewer log had 6,172 "tv:
// seg/N" lines in two hours, which pushed everything else out of the 4,000-line log). ----
export const SEG_LOG_FIRST = 5, SEG_LOG_EVERY = 60;
export function segLogState() { return { n: 0, kb: 0, ms: 0, max: 0, since: 0 }; }
/** One uploaded segment; returns the line to log or ''. */
export function segLog(sl, path, bytes, ms) {
  sl.n++;
  const kb = bytes / 1024;
  if (sl.n <= SEG_LOG_FIRST) return `tv: ${path} ${Math.round(kb)} KB in ${ms} ms`;
  sl.since++; sl.kb += kb; sl.ms += ms; sl.max = Math.max(sl.max, ms);
  if (sl.since < SEG_LOG_EVERY) return '';
  const line = `tv: ${path} - ${sl.since} segments since the last line, ${Math.round(sl.kb / sl.since)} KB and ${Math.round(sl.ms / sl.since)} ms each on average, slowest ${sl.max} ms`;
  sl.since = 0; sl.kb = 0; sl.ms = 0; sl.max = 0;
  return line;
}

// ---- Show on TV UI state (house rule 2026-09-20): the toolbar button is
// sunk while the stream runs; pressing it again, or Close on the card, stops
// the stream (with a toast); the card's own buttons follow the same object. ----
// phases: off | starting | on
export function tvUiState() { return { phase: 'off', panelOpen: false }; }
export function tvTapDecision(ts) {
  if (ts.phase === 'on') return { action: 'stop', why: 'toolbar' };
  if (ts.phase === 'starting') { ts.phase = 'off'; return { action: 'cancel', why: 'starting' }; }   // the busy button is a cancel
  ts.panelOpen = !ts.panelOpen;
  return { action: ts.panelOpen ? 'open-panel' : 'close-panel' };
}
export function tvCloseDecision(ts) {
  ts.panelOpen = false;
  return ts.phase === 'on' ? { action: 'stop', why: 'close' } : { action: 'close-panel' };
}
export function tvStartDecision(ts) {
  if (ts.phase !== 'off') return { action: 'ignore', why: ts.phase };
  ts.phase = 'starting'; return { action: 'start' };
}
export function tvStarted(ts) { ts.phase = 'on'; ts.panelOpen = true; }
export function tvStartFailed(ts) { ts.phase = 'off'; }
export function tvStopped(ts) { ts.phase = 'off'; }
/** What every button and note shows for this state. */
export function tvButtons(ts) {
  const on = ts.phase === 'on', busy = ts.phase === 'starting';
  return { on, busy, startHidden: on, startDisabled: busy, stopHidden: !on, resDisabled: on || busy, liveHidden: !on, noteHidden: !on, panelHidden: !ts.panelOpen && !on };
}
/** A live playlist needs a few segments before a player will start: wait for 3. */
export function tvPreviewWanted(s, canHls, hasSrc) { return !!(canHls && s.segs >= 3 && !hasSrc); }
/** The TV card's own expand/collapse (owner 2026-09-26: collapsed then expanded, the preview stayed dark - the
 *  paused player sat on a position the 30 s live window had left behind): collapsing pauses and unloads the
 *  preview (the phone stops decoding, the TV stream goes on), expanding loads it again at the live edge. */
export function tvPreviewToggle(open, live, hasSrc) {
  if (!live) return 'none';
  if (!open) return hasSrc ? 'unload' : 'none';
  return hasSrc ? 'none' : 'load';
}

// ---- the phone's own preview (owner 2026-09-30: "the local view must not just go blank") ----
// The relay had expired the stream after a Wi-Fi gap and the preview <video> went dark for hours. The locally
// drawn frame is shown whenever the stream player is not actually playing: before it starts, while it
// rebuffers past a short grace, after an error, and in browsers that cannot play HLS at all (desktop).
export const PREVIEW_GRACE_MS = 3000;
export function previewState() { return { playing: false, stalledAt: 0 }; }
export function previewEvent(ps, ev, now = 0) {
  if (ev === 'playing') { ps.playing = true; ps.stalledAt = 0; }
  else if (ev === 'waiting' || ev === 'stalled') { if (ps.playing && !ps.stalledAt) ps.stalledAt = now; }
  else if (ev === 'error' || ev === 'unload' || ev === 'ended' || ev === 'emptied') { ps.playing = false; ps.stalledAt = 0; }
}
export function previewSource(ps, canHls, now = 0, graceMs = PREVIEW_GRACE_MS) {
  if (!canHls || !ps.playing) return 'local';
  if (ps.stalledAt && now - ps.stalledAt >= graceMs) return 'local';
  return 'video';
}
