// BatRay by ClearEvo.com - tests (review9_sonnet.test.js): review of 0.9.116, the doubling reconnect waits.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeKeyB64 } from '../public/batray/live-logic.js';

const sockets = [];
class FakeWS {
  constructor(url) { this.url = url; this.readyState = 0; this.bufferedAmount = 0; sockets.push(this); }
  send() {}
  close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; this.onclose && this.onclose({ code, reason, wasClean: true }); }
}
globalThis.WebSocket = FakeWS;
globalThis.location = { protocol: 'https:', host: 'test.local', origin: 'https://test.local' };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
globalThis.window = { addEventListener() {}, removeEventListener() {} };
const { Viewer } = await import('../public/batray/live.js');
const settle = (ms = 15) => new Promise((r) => { setTimeout(r, ms); });

test('the tab comes back after an outage and the first try fails: the next one is not a minute away', async () => {
  const v = new Viewer({ room: 'r1', keyB64: makeKeyB64(), log: () => {}, onState: () => {}, onEnvelope: () => {} });   // the default 4 s first wait
  await v.start(); await settle();
  // an outage while nobody looks: five tries fail (nudge() only ends each countdown early, to get through them here)
  for (let i = 0; i < 5; i++) { sockets.at(-1).close(1006); await settle(); v.nudge(); await settle(); }
  // the person is back; the network needs a moment, so the try made at once fails too
  sockets.at(-1).close(1006); await settle();
  const wait = v.state.retryIn;
  v.stop();
  // the nudge of the loop above was used up by the try that just failed: this is what the person now waits
  assert.ok(wait !== null && wait <= 8, `the person looking at "reconnecting" waits ${wait} s`);
});
