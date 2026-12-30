// BatRay by ClearEvo.com - tests (batray_as_the_app.test.js)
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
// The page does three things as the app does (owner, 2026-12-30): one reading a second to viewers, longer waits after
// each failed reconnect, and the learned cut-off % for the viewers. The wiring is in browser/batray_as_the_app.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { failsAfter, retryAfterS } from '../public/batray/live-logic.js';
import { cutTold, cutHeard, effectiveCut, cutSetting } from '../public/batray/cutoff-logic.js';

test('the waits: 4 s doubling to 60 s, over again only after a socket that held a minute', () => {
  let fails = 0; const waits = [];
  for (let i = 0; i < 7; i++) { fails = failsAfter(fails, 0); waits.push(retryAfterS(4, fails)); }
  assert.deepEqual(waits, [4, 8, 16, 32, 60, 60, 60]);
  assert.equal(failsAfter(5, 59_999), 6, 'a socket that opens and drops is still failing');
  assert.equal(failsAfter(5, 60_000), 1);
});

test('the loops wait longer each time, and go at once when the network is back', async () => {
  const sockets = [], on = {};
  globalThis.WebSocket = class { constructor() { this.readyState = 0; sockets.push(this); } send() {} close(code = 1000) { if (this.readyState !== 3) { this.readyState = 3; this.onclose({ code, reason: '' }); } } };
  globalThis.location = { protocol: 'https:', host: 't', origin: 'https://t' };
  const nav = { onLine: true }; Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
  globalThis.window = { addEventListener(k, f) { on[k] = f; }, removeEventListener() {} };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ room: 'r', pub: 'p' }) });
  const { Viewer, Publisher } = await import('../public/batray/live.js');
  const { makeKeyB64 } = await import('../public/batray/live-logic.js');
  const settle = (ms = 15) => new Promise((r) => { setTimeout(r, ms); });
  for (const make of [() => new Viewer({ room: 'r', keyB64: makeKeyB64(), retryS: 0.05 }), () => new Publisher({ retryS: 0.05 })]) {
    const x = make(), at = []; sockets.length = 0;
    await x.start();
    for (let i = 0; i < 4; i++) {
      const n = sockets.length; await settle();
      while (sockets.length < Math.max(1, n)) await settle(2);
      const t = performance.now(); sockets.at(-1).close(1006);
      const m = sockets.length; while (sockets.length === m) await settle(2);
      at.push(performance.now() - t);
    }
    assert.ok(at[0] >= 45 && at[1] >= 95 && at[2] >= 195 && at[3] >= 395, at.map(Math.round).join());
    sockets.at(-1).close(1006); await settle(20);
    const n = sockets.length;
    nav.onLine = false; on.offline(); await settle(30); assert.equal(sockets.length, n, 'no network: it waits');
    nav.onLine = true; on.online(); await settle(20); assert.equal(sockets.length, n + 1, 'back: no wait');
    await x.stop();
  }
});

test('the learned cut-off: what a reader tells, what a viewer takes', () => {
  const l = { ready: true, soc: 17.4, n: 5, min: 14, max: 21, hours: 300.5, low: { v: 45.8, soc: 14 } };
  const told = cutTold(l, 46);
  assert.deepEqual(told, { ready: true, v: 46, soc: 17.4, n: 5, min: 14, max: 21, hours: 300.5 });
  assert.equal(effectiveCut({ mode: 'v', pct: 10, volts: 46, learn: cutHeard(null, told, 46) }).pct, 17);
  assert.equal(effectiveCut({ mode: 'v', pct: 10, volts: 46, learn: cutHeard(null, told, 46) }).est, false);
  const own = { ready: true, soc: 25, n: 1, min: 25, max: 25, hours: 30 };
  assert.equal(cutHeard(own, told, 46).soc, 17.4, 'the reader has the whole history: both screens say one %');
  assert.equal(cutHeard(own, told, 47).soc, 25, 'the viewer set another voltage: its own copy says');
  // not learned yet, no voltage, junk from the link: nothing
  for (const [x, v] of [[{ ...l, ready: false }, 46], [l, null], [l, 0], [null, 46], [{ ...l, soc: 140 }, 46], [{ ...l, n: 0 }, 46], [{ ready: true }, 46]]) assert.equal(cutTold(x, v), null);
  for (const x of [null, 5, 'x', [], {}, { ready: true, v: 46, soc: 'high', n: 2 }, { ready: true, v: '46', soc: 10, n: 2 }, { ...told, soc: -3 }]) assert.deepEqual(cutHeard(own, x, 46), own, JSON.stringify(x));
  assert.deepEqual(cutSetting({ mode: 'v', pct: 10, v: 46, learned: { a: told } }), { mode: 'v', pct: 10, v: 46 }, 'an older viewer reads the setting as before');
});
