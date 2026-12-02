// BatRay by ClearEvo.com - tests (batray_tv.test.js)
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
import { tvUiState, tvTapDecision, tvCloseDecision, tvStartDecision, tvStarted, tvStartFailed, tvStopped, tvButtons, tvPreviewWanted, BoxSplitter, takeSegments, tvLink, isSegmentStart , tvPreviewToggle , tvMp4Link, previewState, previewEvent, previewSource, PREVIEW_GRACE_MS, frameClock, frameStep, frameDelayMs, openSegmentS, lateLine, segLogState, segLog, SEG_LOG_FIRST, maxStepSlots, tvReqValid, tvReqState, tvReqDecision, tvIdleDecision, tvInfo, tvInfoValid, tvInfoDue, tvUplinkNote, tvYieldDecision, TV_IDLE_MS, TV_INFO_EVERY_MS, TV_YIELD_BYTES, TV_YIELD_MS } from '../public/batray/tv-logic.js';
import { TvStream, REBUILD_MAX } from '../public/batray/tv.js';
import { sleep } from '../public/batray/sync.js';
import { Muxer, StreamTarget } from '../public/batray/mp4-muxer.js';

const box = (type, payload = []) => { const n = 8 + payload.length; const u = new Uint8Array(n); new DataView(u.buffer).setUint32(0, n); u.set([...type].map((c) => c.charCodeAt(0)), 4); u.set(payload, 8); return u; };

test('BoxSplitter is a positioned buffer: split writes, 64-bit sizes, and a patch that seeks back', () => {
  const s = new BoxSplitter();
  const a = box('ftyp', [1, 2, 3, 4]), b = box('moov', new Array(20).fill(9));
  const all = new Uint8Array(a.length + b.length); all.set(a); all.set(b, a.length);
  s.push(all.subarray(0, 5), 0); assert.equal(s.scan().length, 0);
  s.push(all.subarray(5, 13), 5); assert.equal(s.scan().length, 1); assert.equal(s.scan()[0].type, 'ftyp');
  s.push(all.subarray(13), 13); assert.equal(s.scan().length, 2); assert.equal(s.scan()[1].end - s.scan()[1].start, 28);
  const big = new Uint8Array(16 + 3); new DataView(big.buffer).setUint32(0, 1); big.set([109, 100, 97, 116], 4); new DataView(big.buffer).setBigUint64(8, 19n);
  s.push(big, all.length); assert.equal(s.scan()[2].type, 'mdat'); assert.equal(s.scan()[2].end - s.scan()[2].start, 19);
  // the muxer rewrites a header it wrote earlier: the patch lands in place
  s.push(box('moov', new Array(20).fill(7)), a.length); assert.equal(s.buf[a.length + 8], 7); assert.equal(s.scan().length, 3);
  s.consume(a.length); assert.equal(s.base, a.length); assert.equal(s.scan()[0].type, 'moov');
  assert.throws(() => s.push(new Uint8Array(4), 0), /below consumed/);
  const bad = new BoxSplitter(); bad.push(box('xxxx').map((v, i) => (i === 3 ? 2 : v)), 0); assert.throws(() => bad.scan(), /bad box size/);
});

test('takeSegments: init once, then one segment per moof+mdat pair, partial pairs wait', () => {
  const s = new BoxSplitter();
  s.push(box('ftyp')); s.push(box('moov', [1]));
  s.push(box('moof', [2])); s.push(box('mdat', [3, 3]));
  s.push(box('moof', [4]));
  let r = takeSegments(s);
  assert.equal(r.init.length, 8 + 9); assert.equal(r.segments.length, 1); assert.equal(r.segments[0].length, 9 + 10);
  assert.equal(s.scan().length, 1, 'the lone moof waits for its mdat');
  s.push(box('mdat', [5]));
  r = takeSegments(s);
  assert.equal(r.init, null); assert.equal(r.segments.length, 1); assert.equal(s.len, 0);
});

test('the real muxer in fragmented mode yields an init segment and one media segment per key frame', () => {
  const s = new BoxSplitter();
  const muxer = new Muxer({ target: new StreamTarget({ onData: (d, pos) => s.push(d, pos) }), video: { codec: 'avc', width: 320, height: 180 }, fastStart: 'fragmented', minFragmentDuration: 1.5, firstTimestampBehavior: 'strict' });
  const avcC = new Uint8Array([1, 0x42, 0xE0, 0x1E, 0xFF, 0xE1, 0, 4, 0x67, 0x42, 0xE0, 0x1E, 1, 0, 2, 0x68, 0xCE]);
  const fps = 1, segS = 2;
  for (let f = 0; f < 8; f++) {
    const key = isSegmentStart(f, fps, segS);
    muxer.addVideoChunkRaw(new Uint8Array(key ? 400 : 40).fill(f), key ? 'key' : 'delta', f * 1e6, 1e6, f === 0 ? { decoderConfig: { codec: 'avc1.42E01E', description: avcC } } : undefined);
  }
  muxer.finalize();
  const r = takeSegments(s);
  assert.ok(r.init && r.init.length > 100, 'init segment present');
  assert.equal(String.fromCharCode(...r.init.subarray(4, 8)), 'ftyp');
  assert.equal(r.segments.length, 4, `8 frames at 1 fps with a key frame every 2 s = 4 segments, got ${r.segments.length}`);
  for (const seg of r.segments) { assert.equal(String.fromCharCode(...seg.subarray(4, 8)), 'moof'); }
  assert.equal(s.len, 0);
});

test('links and segment boundaries', () => {
  assert.equal(tvLink('https://www.clearevo.com', 'abc'), 'https://www.clearevo.com/batray/api/tv/abc/index.m3u8');
  assert.equal(tvMp4Link('https://www.clearevo.com', 'abc'), 'https://www.clearevo.com/batray/api/tv/abc/stream.mp4');
  assert.ok(isSegmentStart(0, 1, 4) && !isSegmentStart(3, 1, 4) && isSegmentStart(4, 1, 4) && isSegmentStart(8, 2, 4) && !isSegmentStart(7, 2, 4));
});

test('Show on TV button: opens and closes the card; sunk while streaming; pressing it, or Close, then stops the stream', () => {
  const ts = tvUiState();
  assert.deepEqual(tvTapDecision(ts), { action: 'open-panel' }); assert.equal(tvButtons(ts).panelHidden, false);
  assert.deepEqual(tvTapDecision(ts), { action: 'close-panel' }); assert.equal(tvButtons(ts).panelHidden, true);
  tvTapDecision(ts);
  assert.deepEqual(tvStartDecision(ts), { action: 'start' });
  assert.deepEqual(tvStartDecision(ts), { action: 'ignore', why: 'starting' });
  let b = tvButtons(ts); assert.equal(b.on, false); assert.equal(b.busy, true); assert.equal(b.startDisabled, true); assert.equal(b.resDisabled, true);
  assert.deepEqual(tvTapDecision(ts), { action: 'cancel', why: 'starting' }); assert.equal(ts.phase, 'off');   // the busy button is a cancel
  tvStartDecision(ts);
  tvStarted(ts);
  b = tvButtons(ts);
  assert.deepEqual(b, { on: true, busy: false, startHidden: true, startDisabled: false, stopHidden: false, resDisabled: true, liveHidden: false, noteHidden: false, panelHidden: false });
  assert.deepEqual(tvTapDecision(ts), { action: 'stop', why: 'toolbar' });
  tvStopped(ts); assert.equal(tvButtons(ts).on, false); assert.equal(tvButtons(ts).stopHidden, true);
  tvStartDecision(ts); tvStarted(ts);
  assert.deepEqual(tvCloseDecision(ts), { action: 'stop', why: 'close' });
  tvStopped(ts); assert.equal(tvButtons(ts).panelHidden, true);
  tvStartDecision(ts); tvStartFailed(ts); assert.equal(ts.phase, 'off');
  assert.deepEqual(tvCloseDecision(ts), { action: 'close-panel' });
});

test('the preview waits for three segments and is started once', () => {
  assert.equal(tvPreviewWanted({ segs: 2 }, true, false), false);
  assert.equal(tvPreviewWanted({ segs: 3 }, true, false), true);
  assert.equal(tvPreviewWanted({ segs: 3 }, true, true), false);
  assert.equal(tvPreviewWanted({ segs: 9 }, false, false), false);
});

test('tvPreviewToggle: collapsing the TV card unloads a running preview, expanding loads it again; no stream, nothing', () => {
  assert.equal(tvPreviewToggle(false, true, true), 'unload');
  assert.equal(tvPreviewToggle(false, true, false), 'none');
  assert.equal(tvPreviewToggle(true, true, false), 'load');
  assert.equal(tvPreviewToggle(true, true, true), 'none', 'already showing');
  assert.equal(tvPreviewToggle(true, false, false), 'none', 'no stream to preview');
});

test('the local preview never goes blank (owner 2026-09-30): the stream player shows only while it really plays, a short stall is tolerated, an error or an unload falls back to the frame drawn on the phone; no HLS support = always local', () => {
  const ps = previewState();
  assert.equal(previewSource(ps, true, 0), 'local', 'before the player starts');
  assert.equal(previewSource(ps, false, 0), 'local', 'desktop: no HLS');
  previewEvent(ps, 'playing', 1000); assert.equal(previewSource(ps, true, 1000), 'video');
  assert.equal(previewSource(ps, false, 1000), 'local', 'a browser without HLS never shows the video');
  previewEvent(ps, 'waiting', 5000); assert.equal(previewSource(ps, true, 6000), 'video', 'a rebuffer inside the grace keeps the video');
  assert.equal(previewSource(ps, true, 5000 + PREVIEW_GRACE_MS), 'local', 'a stall past the grace shows the local frame');
  previewEvent(ps, 'playing', 9000); assert.equal(previewSource(ps, true, 30000), 'video');
  previewEvent(ps, 'error', 31000); assert.equal(previewSource(ps, true, 31000), 'local');
  previewEvent(ps, 'playing', 32000); previewEvent(ps, 'unload', 33000); assert.equal(previewSource(ps, true, 33000), 'local');
  assert.equal(PREVIEW_GRACE_MS, 3000);
});

test('TvStream revives a stream the relay dropped (0.9.50, replay of the 2026-09-29 log: 10k 404s after a Wi-Fi gap): a 404/409 on a segment sends init.mp4 again on the same id, segments queued meanwhile are skipped, the error is logged once with a repeat count', async () => {
  const lines = []; const calls = [];
  const t = new TvStream({ log: (l) => lines.push(l) });
  t.id = 'tvid'; t.token = 'tok'; t.initBytes = new Uint8Array([1, 2, 3, 4]); t.initSent = true;
  void t.sender();                                                     // the uploader loop (start() runs it on a live stream)
  const settle = async () => { while (t.state.uploading > 0) await sleep(2); };   // the revival queues the init while a PUT runs
  let status = 404;
  globalThis.fetch = async (/** @type {string} */ url, init) => { const p = String(url).replace(/^.*\/tv\/tvid\//, '').replace(/\?.*$/, ''); calls.push(p); if (p === 'init.mp4') return { ok: true, status: 200 }; return { ok: status === 200, status }; };
  t.upload('seg/7', new Uint8Array([7]), '&dur=1.000'); t.upload('seg/8', new Uint8Array([8]), '&dur=1.000');   // 8 was queued before the 404 came back
  await settle();
  assert.deepEqual(calls, ['seg/7', 'init.mp4'], 'the 404 triggers init again; the queued segment 8 is skipped, not sent into the dead stream');
  assert.equal(t.state.episodes, 1); assert.equal(t.state.segs, 0); assert.equal(t.reviving, false);
  assert.ok(lines.some((l) => /relay dropped the stream \(seg\/7: 404\) - sending the init segment again, same link \(revival 1\)/.test(l)), lines.join('\n'));
  status = 200; calls.length = 0;
  t.upload('seg/9', new Uint8Array([9]), '&dur=1.000'); await settle();
  assert.deepEqual(calls, ['seg/9']); assert.equal(t.state.segs, 1); assert.equal(t.state.error, null);
  // errors are logged when they change, plus one repeat count when they stop
  status = 500; lines.length = 0;
  for (let i = 0; i < 4; i++) t.upload(`seg/${10 + i}`, new Uint8Array([1]), '&dur=1.000');
  await settle();
  assert.equal(lines.filter((l) => /upload failed/.test(l)).length, 1, 'the same failure on four segments = one line (the segment number is not the kind, round 10 T1b)');
  t.uploadFailed('x'); t.uploadFailed('x'); t.uploadFailed('x'); lines.length = 0; t.uploadOk();
  assert.deepEqual(lines, ['tv: (that upload error repeated 2 more times)', 'tv: uploads ok again']);
  delete globalThis.fetch;
});

test('0.9.84 the uploader is a loop with limits: a PUT that never answers ends after uploadMs and the next goes; an uplink slower than the stream drops the OLDEST queued segments, never the init', async () => {
  const lines = []; const calls = [];
  const t = new TvStream({ log: (l) => lines.push(l), uploadMs: 60, queueMax: 3 });
  t.id = 'tvid'; t.token = 'tok';
  let hang = true; const held = [];
  globalThis.fetch = (/** @type {string} */ url, init) => {
    const p = String(url).replace(/^.*\/tv\/tvid\//, '').replace(/\?.*$/, ''); calls.push(p);
    if (hang) return new Promise((_, rej) => { held.push(p); init.signal.addEventListener('abort', () => rej(new Error('aborted'))); });
    return Promise.resolve({ ok: true, status: 200 });
  };
  void t.sender();
  t.upload('seg/1', new Uint8Array([1]));
  await sleep(120);
  assert.ok(lines.some((l) => /upload failed: seg\/1: no answer in 0.06 s/.test(l)), lines.join('\n'));
  assert.equal(t.state.uploading, 0, 'the hung PUT was given up: nothing holds the queue');
  hang = false; calls.length = 0;
  t.upload('init.mp4', new Uint8Array([0]));
  for (let i = 2; i <= 7; i++) t.upload(`seg/${i}`, new Uint8Array([i]));   // queued faster than the loop sends
  while (t.state.uploading > 0) await sleep(2);
  assert.ok(calls[0] === 'init.mp4' && calls.includes('seg/7') && calls.length <= 4, `the init and the newest segments went: ${calls.join(' ')}`);
  assert.ok(!calls.includes('seg/2'), 'the oldest segments were dropped');
  assert.ok(lines.some((l) => /the uplink is behind - dropped \d+ old segment/.test(l)), lines.join('\n'));
  delete globalThis.fetch;
});

test('2026-11-01 review: a stop while start() still waits on the relay ends start() there - no encoder made, no loops left running', async () => {
  globalThis.VideoEncoder = class { static async isConfigSupported() { return { supported: true }; } };
  globalThis.VideoFrame = class {};
  let posted = 0;
  globalThis.fetch = (_url, init) => { posted++; return new Promise((_, rej) => { init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))); }); };
  const t = new TvStream({ log: () => {} });
  const started = t.start();
  await sleep(5);
  assert.equal(posted, 1, 'the POST is out');
  assert.equal(t.start(), started, 'a second start() is the first one (Fable review 2026-11-01: one relay stream per TvStream)');
  await sleep(5);
  assert.equal(posted, 1, 'still one POST');
  await t.stop();
  await assert.rejects(started, (e) => e.name === 'AbortError');
  assert.equal(t.encoder, undefined, 'no encoder was configured after the stop');
  assert.equal(t.task, null, 'no frame loop'); assert.equal(t.sendTask, null, 'no uploader');
  delete globalThis.fetch; delete globalThis.VideoEncoder; delete globalThis.VideoFrame;
});

test('2026-11-01 review: an encoder that dies is rebuilt (a new init goes first); one that keeps dying stops the stream instead of sitting "live" on a frozen picture', () => {
  const lines = [];
  const t = new TvStream({ log: (l) => lines.push(l) });
  let made = 0; t.makeEncoder = () => { made++; t.encoder = { state: 'configured', close() {} }; };
  t.encoder = { state: 'closed', close() {} }; t.state.live = true;
  for (let i = 0; i < REBUILD_MAX; i++) { t.encErr = new Error('codec reclaimed'); t.recover(); }
  assert.equal(made, REBUILD_MAX); assert.equal(t.died, false); assert.equal(t.state.episodes, REBUILD_MAX);
  assert.ok(lines.some((l) => /the encoder failed \(codec reclaimed\) - building a new one \(1 in the last hour\)/.test(l)), lines.join('\n'));
  t.encErr = new Error('codec reclaimed'); t.recover();
  assert.equal(t.died, true); assert.equal(t.state.live, false); assert.match(t.state.error, /keeps failing/);
  assert.equal(made, REBUILD_MAX, 'no sixth encoder within the hour');
});

// ---- the frame clock (owner's viewer log 2026-12-02): hidden, the loop woke every 2 s and the stream ran at half
// speed (each frame stamped 1 s); the TV drained its buffer and restarted. Replays of that cadence. ----
test('frame clock: on time, one frame per slot, timestamps = slot / fps, a key per segment', () => {
  const fc = frameClock(), got = [];
  for (let k = 0; k < 6; k++) got.push(frameStep(fc, 1000 + k * 1000 + 3, 1, 1));
  assert.deepEqual(got.map((f) => f.timestampUs), [0, 1e6, 2e6, 3e6, 4e6, 5e6]);
  assert.ok(got.every((f) => f.key && f.skipped === 0));
  assert.deepEqual(got.map((f) => f.closedS), [null, 1, 1, 1, 1, 1]);
});
test('frame clock: the hidden-tab cadence of the log (a wake every 2 s) keeps real time - each frame lasts 2 s, no half-speed stream', () => {
  const fc = frameClock(), out = [];
  // visible 22:47:15..21 at 1 s, hidden 22:47:22..45 at ~2 s, visible again at 1 s (seg/119..151 in the log)
  const wakes = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7140, 9120, 11220, 12120, 14220, 16050, 18120, 20120, 22120, 24220, 26140, 28160, 30050, 32030, 32880, 33900, 34900];
  for (const t of wakes) { const f = frameStep(fc, 50000 + t, 1, 1); if (f) out.push(f); }
  const last = out[out.length - 1];
  assert.equal(last.timestampUs, 34e6, 'the media time equals the real time gone by');
  const segs = out.map((f) => f.closedS).filter((x) => x !== null), total = segs.reduce((a, b) => a + b, 0) + openSegmentS(fc, 1);
  assert.equal(total, 35, 'segment durations add up to the real seconds (35 slots)');
  assert.ok(segs.some((d) => d === 2) && fc.skipped > 0, 'late wakes made 2 s segments');
  assert.equal(segs.length, out.length - 1);
});
test('frame clock: an early wake encodes nothing and the delay points at the next slot; the first frame needs no wait', () => {
  const fc = frameClock();
  assert.equal(frameDelayMs(fc, 0, 2), 0);
  assert.ok(frameStep(fc, 100, 2, 2));
  assert.equal(frameStep(fc, 400, 2, 2), null, 'same slot (0.5 s slots): no second frame');
  assert.equal(frameDelayMs(fc, 400, 2), 200);
  const f = frameStep(fc, 600, 2, 2); assert.equal(f.slot, 1); assert.equal(f.key, false, '2 fps, 2 s segments: a key every 4 slots');
  assert.equal(frameStep(fc, 2100, 2, 2).key, true);
});
test('frame clock: a long gap (a throttled minute, a frozen page) moves the origin - no segment longer than the target the relay was given (segS + 1); a clock that went back gives slot 0 at most', () => {
  const fc = frameClock();
  frameStep(fc, 0, 1, 1);
  const f = frameStep(fc, 61000, 1, 1);
  assert.equal(f.closedS, 2); assert.equal(f.skipped, 60); assert.equal(f.timestampUs, 2e6, 'the timeline goes on from the last frame');
  assert.equal(frameStep(fc, 62000, 1, 1).timestampUs, 3e6, 'and keeps real time after it');
  assert.equal(maxStepSlots(2, 2), 3, '2 fps, 2 s segments: a key every 4 slots, target 3 s -> at most 3 slots between frames');
  const g2 = frameClock(); const durs = [];
  for (const t of [0, 500, 1000, 1500, 9000, 9500, 10000, 10500, 11000, 11500, 12000]) { const r = frameStep(g2, t, 2, 2); if (r && r.closedS !== null) durs.push(r.closedS); }
  assert.ok(durs.every((d) => d <= 3), durs.join(','));
  const g = frameClock(); g.t0 = 5000;
  const h = frameStep(g, 1000, 1, 1); assert.equal(h.slot, 0); assert.equal(h.timestampUs, 0);
  assert.equal(frameStep(g, 1500, 1, 1), null);
});
test('frame clock: late frames are said once when they start and once when they end, with the count', () => {
  const fc = frameClock();
  assert.equal(lateLine(fc, 0), '');
  assert.match(lateLine(fc, 1), /frames are coming late/);
  assert.equal(lateLine(fc, 1), '');
  assert.equal(lateLine(fc, 3), '');
  assert.match(lateLine(fc, 0), /on time again \(5 late slots/);
  assert.equal(lateLine(fc, 0), '');
  assert.match(lateLine(fc, 1), /coming late/);
  assert.match(lateLine(fc, 0), /\(1 late slot meanwhile/);
});
test('upload lines: the first five in full, then one summary per 60 segments - two hours of 1 s segments make ~120 lines, not 7,200', () => {
  const sl = segLogState(), lines = [];
  for (let i = 0; i < 7200; i++) { const l = segLog(sl, `seg/${i}`, 46080, i === 30 ? 313 : 90); if (l) lines.push(l); }
  assert.equal(lines.filter((l) => /KB in \d+ ms$/.test(l)).length, SEG_LOG_FIRST);
  assert.ok(lines.length > 100 && lines.length < 130, String(lines.length));
  assert.match(lines[5], /60 segments since the last line, 45 KB and \d+ ms each on average, slowest 313 ms/);
  assert.match(lines[6], /slowest 90 ms/);
});

// ---- 0.9.110: the reader makes the TV stream (owner 2026-12-02) ----
test('a viewer request: start / stop with a short alphanumeric nonce, nothing else', () => {
  assert.ok(tvReqValid({ act: 'start', nonce: 'abc123' }) && tvReqValid({ act: 'stop', nonce: 'Z9' }));
  for (const bad of [null, 'start', {}, { act: 'go', nonce: 'a' }, { act: 'start' }, { act: 'start', nonce: '' }, { act: 'start', nonce: 'a b' }, { act: 'start', nonce: 'x'.repeat(33) }, { act: 'start', nonce: 5 }]) assert.equal(tvReqValid(bad), false, JSON.stringify(bad));
});
test('the reader decides: start when allowed and able, answer when it runs, refuse when off or without an encoder, stop only a stream a viewer started, ignore floods and junk', () => {
  const rs = tvReqState(), v = (act) => ({ act, nonce: 'n1' });
  assert.deepEqual(tvReqDecision(rs, { v: v('start'), allowed: true, running: false, canEncode: true, now: 10000 }), { act: 'start' });
  assert.deepEqual(tvReqDecision(rs, { v: v('start'), allowed: true, running: true, canEncode: true, now: 11000 }), { act: 'answer' });
  assert.deepEqual(tvReqDecision(rs, { v: v('start'), allowed: true, running: true, canEncode: true, now: 11500 }), { act: 'answer' });
  assert.equal(tvReqDecision(rs, { v: v('start'), allowed: true, running: true, canEncode: true, now: 12000 }).why, 'too soon', 'three handled per viewer per 10 s');
  assert.deepEqual(tvReqDecision(rs, { v: v('start'), allowed: true, running: true, canEncode: true, now: 13000, from: 'b' }), { act: 'answer' });
  assert.deepEqual(tvReqDecision(rs, { v: v('start'), allowed: false, running: false, canEncode: true, now: 16000, from: 'c' }), { act: 'refuse', why: 'off' });
  assert.deepEqual(tvReqDecision(rs, { v: v('start'), allowed: true, running: false, canEncode: false, now: 19000, from: 'd' }), { act: 'refuse', why: 'nocodec' });
  rs.by = 'reader';
  assert.deepEqual(tvReqDecision(rs, { v: v('stop'), allowed: true, running: true, canEncode: true, now: 22000 }), { act: 'refuse', why: 'reader' }, 'a stream started on the reader is stopped there');
  rs.by = 'viewer'; rs.startNonce = 'n1';
  assert.deepEqual(tvReqDecision(rs, { v: v('stop'), allowed: true, running: true, canEncode: true, now: 25000 }), { act: 'refuse', why: 'other' }, 'a stop that names no start is not the asker\'s (round 4, H1)');
  assert.deepEqual(tvReqDecision(rs, { v: { act: 'stop', nonce: 'n2', of: 'n9' }, allowed: true, running: true, canEncode: true, now: 25500, from: 'v2' }), { act: 'refuse', why: 'other' }, 'another viewer\'s start');
  assert.deepEqual(tvReqDecision(rs, { v: { act: 'stop', nonce: 'n3', of: 'n1' }, allowed: true, running: true, canEncode: true, now: 26000 }), { act: 'stop' }, 'the start\'s own asker, however soon');
  assert.deepEqual(tvReqDecision(rs, { v: v('stop'), allowed: true, running: false, canEncode: true, now: 28000 }), { act: 'answer' });
  assert.equal(tvReqDecision(rs, { v: { act: 'rm' }, allowed: true, running: false, canEncode: true, now: 40000 }).act, 'ignore');
});
test('a stream a viewer started ends 3 min after the last TV left it (or its start); one started on the reader runs on', () => {
  const rs = tvReqState(); rs.by = 'viewer'; rs.startedAt = 0;
  assert.equal(tvIdleDecision(rs, { running: true, subs: 0, pullAgeS: null, now: TV_IDLE_MS - 1 }), 'keep');
  assert.equal(tvIdleDecision(rs, { running: true, subs: 1, pullAgeS: null, now: TV_IDLE_MS + 5 }), 'keep', 'a TV on the stream');
  assert.equal(tvIdleDecision(rs, { running: true, subs: 0, pullAgeS: 300, now: TV_IDLE_MS * 2 }), 'keep', 'the TV left 1 TV_IDLE_MS ago... not yet');
  assert.equal(tvIdleDecision(rs, { running: true, subs: 0, pullAgeS: 300, now: TV_IDLE_MS * 2 + TV_IDLE_MS }), 'stop');
  assert.equal(tvIdleDecision(rs, { running: true, subs: 0, pullAgeS: 30, now: TV_IDLE_MS * 9 }), 'keep', 'a playlist pull 30 s ago counts');
  const r2 = tvReqState(); r2.by = 'reader';
  assert.equal(tvIdleDecision(r2, { running: true, subs: 0, pullAgeS: null, now: TV_IDLE_MS * 9 }), 'keep');
  assert.equal(tvIdleDecision(rs, { running: false, subs: 0, pullAgeS: null, now: TV_IDLE_MS * 99 }), 'keep');
});
test('the reader\'s TV message carries the stream id only (a viewer builds the links on its own origin), and a viewer refuses anything else', () => {
  const st = { live: true, id: 'fakeTvId0000000000000', url: 'https://evil.example/x.m3u8', segs: 7, uploading: 3, dropped: 2, episodes: 1, error: null };
  const i = tvInfo(st, { by: 'viewer', nonce: 'n1' });
  assert.deepEqual(i, { on: true, id: 'fakeTvId0000000000000', by: 'viewer', segs: 7, queue: 3, dropped: 2, episodes: 1, error: '', nonce: 'n1', why: '', started: false, pack: '' });
  assert.equal(tvInfo(st, { by: 'viewer', nonce: 'n1', started: true }).started, true, 'the answer to the request that started it says so (round 4, H1)');
  assert.ok(!('url' in i) && tvInfoValid(i));
  assert.deepEqual(tvInfo(null, { why: 'off', nonce: 'n2' }).on, false);
  assert.ok(tvInfoValid(tvInfo(null, { why: 'off' })));
  for (const bad of [null, {}, { on: 'yes' }, { on: true }, { on: true, id: '../x' }, { on: true, id: 'a/b' }, { on: false, why: 5 }]) assert.equal(tvInfoValid(bad), false, JSON.stringify(bad));
  assert.equal(tvLink('https://www.clearevo.com', i.id), 'https://www.clearevo.com/batray/api/tv/fakeTvId0000000000000/index.m3u8');
});
test('the reader repeats its TV message on a change a viewer shows, or every 30 s - not on every segment', () => {
  const a = tvInfo({ live: true, id: 'x1', segs: 5, uploading: 0, dropped: 0 }, { by: 'reader' });
  assert.ok(tvInfoDue(null, a, 0));
  const last = { info: a, at: 0 };
  assert.equal(tvInfoDue(last, { ...a, segs: 6 }, 1000), false, 'a new segment alone is not news');
  assert.ok(tvInfoDue(last, { ...a, dropped: 1 }, 1000) && tvInfoDue(last, { ...a, queue: 2 }, 1000) && tvInfoDue(last, { ...a, on: false }, 1000));
  assert.equal(tvInfoDue(last, { ...a, queue: 1 }, 1000), false);
  assert.ok(tvInfoDue(last, a, TV_INFO_EVERY_MS));
});
test('the slow-upload note and the yield rule: the live readings first, a segment waits up to 3 s then goes', () => {
  const T = { tvSlow: (q, d) => `slow ${q}/${d}` };
  assert.equal(tvUplinkNote({ queue: 0, dropped: 0 }, T), ''); assert.equal(tvUplinkNote({ queue: 1, dropped: 0 }, T), '');
  assert.equal(tvUplinkNote({ queue: 2, dropped: 0 }, T), 'slow 2/0'); assert.equal(tvUplinkNote({ queue: 0, dropped: 4 }, T), 'slow 0/4');
  assert.equal(tvYieldDecision(0, 0), 'send'); assert.equal(tvYieldDecision(TV_YIELD_BYTES, 0), 'send');
  assert.equal(tvYieldDecision(TV_YIELD_BYTES + 1, 0), 'wait'); assert.equal(tvYieldDecision(TV_YIELD_BYTES + 1, TV_YIELD_MS), 'drop');
});

test('round 6: a request names the pack the viewer looks at; an older reader cannot make the stream (it is not asked)', async () => {
  const { tvReaderCanMake } = await import('../public/batray/tv-logic.js');
  assert.ok(tvReqValid({ act: 'start', nonce: 'a1', pack: 'm-00' }));
  for (const pack of ['', 5, 'x'.repeat(65)]) assert.equal(tvReqValid({ act: 'start', nonce: 'a1', pack }), false, JSON.stringify(pack));
  assert.equal(tvInfo({ live: true, id: 'abc', segs: 1 }, { pack: 's-01' }).pack, 's-01');
  assert.equal(tvInfo(null, { pack: 's-01' }).pack, '');
  for (const v of ['0.9.110', '0.9.111', '0.10.0', '1.0.0', '', 'junk']) assert.equal(tvReaderCanMake(v), true, v);
  for (const v of ['0.9.108', '0.9.99', '0.8.200']) assert.equal(tvReaderCanMake(v), false, v);
});

test('round 9 (R2): handled requests are spaced per viewer whatever the act, capped for all viewers, and the owner\'s stop always goes', async () => {
  const { TV_REQ_BUDGET } = await import('../public/batray/tv-logic.js');
  const rs = tvReqState();
  const go = (from, act, now, extra = {}) => tvReqDecision(rs, { v: { act, nonce: `n${now}`, ...extra }, allowed: false, running: false, canEncode: true, now, from }).act;
  assert.equal(go('a', 'start', 1000), 'refuse');
  assert.equal(go('a', 'stop', 1500), 'answer', 'one person may Start, Stop, Start (round 10, T3)');
  assert.equal(go('a', 'start', 1600), 'refuse');
  assert.equal(go('a', 'stop', 1700), 'ignore', 'the fourth inside the window is too soon');
  assert.equal(go('b', 'stop', 1600), 'answer', 'another viewer is not held up by the first');
  let handled = 0;
  for (let i = 0; i < 60; i++) if (go(`s${i}`, i % 2 ? 'stop' : 'start', 2000 + i) !== 'ignore') handled++;
  assert.ok(handled <= TV_REQ_BUDGET, `${handled} handled in one window`);
  const ow = tvReqState(); ow.by = 'viewer'; ow.startNonce = 'S1';
  assert.equal(tvReqDecision(ow, { v: { act: 'start', nonce: 'S1' }, allowed: true, running: false, canEncode: true, now: 100, from: 'x' }).act, 'start');
  assert.equal(tvReqDecision(ow, { v: { act: 'stop', nonce: 'S2', of: 'S1' }, allowed: true, running: true, canEncode: true, now: 300, from: 'x' }).act, 'stop', 'the owner stops at once');
});
