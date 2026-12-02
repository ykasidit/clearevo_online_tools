// BatRay by ClearEvo.com - review harness (Fable, round 1 of 0.9.109): the real TvStream over fakes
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
// The stream under test is the app's own: tickFrame -> frameStep -> encode -> the vendored muxer -> harvest ->
// the upload queue -> put -> fetch. Only the platform is faked: a VideoEncoder that hands every frame back as one
// chunk, a canvas whose context swallows every call, and a fetch that plays the relay (its duration rule included).
import { existsSync, readFileSync } from 'node:fs';
import { TvStream } from '../../public/batray/tv.js';
import { sleep } from '../../public/batray/sync.js';

/** The relay's own limits on a segment's dur, read from its source when that checkout is on this machine
 *  (relay src/lib.rs: `if !(0.05..=30.0).contains(&dur)` -> 400 "bad duration"), else the values of 2026-12-02. */
export function relayDurRange() {
  const p = '/home/user/ykasidit.github.io/batray/relay/src/lib.rs';
  if (existsSync(p)) { const m = /\(([\d.]+)\.\.=([\d.]+)\)\.contains\(&dur\)/.exec(readFileSync(p, 'utf8')); if (m) return { min: Number(m[1]), max: Number(m[2]), from: 'relay source' }; }
  return { min: 0.05, max: 30, from: 'constants of 2026-12-02' };
}

const swallow = () => new Proxy(function () {}, { get: (_t, k) => (k === 'width' ? 10 : k === Symbol.toPrimitive ? () => 0 : swallow()), set: () => true, apply: () => swallow() });
const AVCC = new Uint8Array([1, 0x42, 0xE0, 0x1E, 0xFF, 0xE1, 0, 4, 0x67, 0x42, 0xE0, 0x1E, 1, 0, 2, 0x68, 0xCE]);

/** Install the fakes; returns { made: every encoder built, restore() }. `queue` = what encodeQueueSize reads. */
export function fakePlatform() {
  const made = [];
  const saved = { VideoEncoder: globalThis.VideoEncoder, VideoFrame: globalThis.VideoFrame, EncodedVideoChunk: globalThis.EncodedVideoChunk, document: globalThis.document, location: globalThis.location, fetch: globalThis.fetch };
  globalThis.EncodedVideoChunk = class { constructor(o) { Object.assign(this, o); this.byteLength = o.data.length; } copyTo(u) { u.set(this.data); } };
  globalThis.VideoFrame = class { constructor(_c, o) { this.timestamp = o.timestamp; this.duration = o.duration; } close() {} };
  globalThis.VideoEncoder = class {
    static async isConfigSupported() { return { supported: true }; }
    constructor(cb) { this.cb = cb; this.state = 'unconfigured'; this.encodeQueueSize = 0; this.first = true; this.encoded = []; made.push(this); }
    configure() { this.state = 'configured'; }
    encode(vf, o) {
      this.encoded.push({ timestamp: vf.timestamp, key: !!o.keyFrame });
      const chunk = new globalThis.EncodedVideoChunk({ type: o.keyFrame ? 'key' : 'delta', timestamp: vf.timestamp, duration: vf.duration, data: new Uint8Array(o.keyFrame ? 300 : 30).fill(7) });
      const meta = this.first ? { decoderConfig: { codec: 'avc1.42E01E', description: AVCC } } : undefined; this.first = false;
      this.cb.output(chunk, meta);
    }
    async flush() {}
    close() { this.state = 'closed'; }
  };
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => swallow() }) };
  globalThis.location = { origin: 'https://example.invalid' };
  return { made, restore() { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; } } };
}

/** A relay that keeps what it is sent and applies the real relay's dur rule. calls: [{ method, path, dur, status, bytes }]. */
export function fakeRelay(range = relayDurRange()) {
  const calls = []; let target = null;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url), 'https://example.invalid'); const method = init.method || 'GET';
    const path = u.pathname.replace(/^.*\/api\//, '');
    const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    if (method === 'POST' && path === 'tv') { target = JSON.parse(init.body).target; calls.push({ method, path, status: 200 }); return json(200, { tv: 'tvid', token: 'tok' }); }
    if (method === 'PUT' && /\/seg\/\d+$/.test(path)) {
      const dur = Number(u.searchParams.get('dur'));
      const status = dur >= range.min && dur <= range.max ? 200 : 400;
      calls.push({ method, path: path.replace(/^tv\/tvid\//, ''), dur, status, bytes: init.body }); return json(status, status === 200 ? { ok: true } : { error: 'bad duration' });
    }
    calls.push({ method, path: path.replace(/^tv\/tvid\//, ''), status: 200, bytes: init.body });
    return json(200, { ok: true, hits: 0, pullAgeS: null });
  };
  return { calls, target: () => target, segs: () => calls.filter((c) => c.method === 'PUT' && c.path.startsWith('seg/')) };
}

/** A stream ready to be ticked by hand on a clock the test owns: the encoder, the muxer and the uploader are the
 *  real start()'s, only the frame loop is not running (the test calls tickFrame at the times it wants). */
export function handStream(opts = {}) {
  const clock = { t: 100000 }; const lines = [];
  const t = new TvStream({ log: (l) => lines.push(l), now: () => clock.t, width: 320, height: 180, ...opts });
  t.id = 'tvid'; t.token = 'tok'; t.codec = 'avc1.42E01E';
  t.canvas = globalThis.document.createElement('canvas'); t.ctx = t.canvas.getContext('2d');
  t.makeEncoder();
  t.sendTask = t.sender();
  const at = (ms) => { clock.t = 100000 + ms; t.tickFrame(); };
  const settle = async () => { for (let i = 0; i < 500 && t.state.uploading > 0; i++) await sleep(2); };
  return { t, clock, lines, at, settle };
}

/** baseMediaDecodeTime of a moof+mdat segment (the muxer writes tfdt version 1: a 64-bit time). */
export function tfdtOf(seg) {
  const u = seg instanceof Uint8Array ? seg : new Uint8Array(seg);
  for (let i = 4; i + 16 <= u.length; i++) {
    if (u[i] === 0x74 && u[i + 1] === 0x66 && u[i + 2] === 0x64 && u[i + 3] === 0x74) return Number(new DataView(u.buffer, u.byteOffset, u.byteLength).getBigUint64(i + 8));
  }
  throw new Error('no tfdt box in this segment');
}
