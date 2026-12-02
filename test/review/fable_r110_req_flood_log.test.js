// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): a flood of viewer requests writes one log line each on the reader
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
// F4. The relay forwards every `req` of every viewer socket to the reader (room.rs: no rate limit, 4 KB each);
// joining as a viewer needs only the room id, not the key. The reader's Publisher.onReq logs "a viewer request
// could not be decrypted - ignored" for EACH message it cannot decrypt (live.js onReq), so anyone with the room id
// can push everything else out of the reader's 4,000-line log and fill its stored debug log (kept in 10 MB files
// and uploaded every 15 min while debug is on) - the lesson of the 6,172 "tv: seg/N" lines, again. The house rule
// (0.9.110 notes, segLog / tvLogDecision): the first few, then a summary, never a line per message.
import test from 'node:test';
import assert from 'node:assert/strict';

const sockets = [];
class FakeWS {
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; this.bufferedAmount = 0; sockets.push(this); }
  send(s) { this.sent.push(JSON.parse(s)); }
  close(code = 1000, reason = '') { if (this.readyState === 3) return; this.readyState = 3; if (this.onclose) this.onclose({ code, reason, wasClean: true }); }
  open() { this.readyState = 1; if (this.onopen) this.onopen(); }
  push(m) { if (this.onmessage) this.onmessage({ data: JSON.stringify(m) }); }
}
globalThis.WebSocket = FakeWS;
globalThis.location = { protocol: 'https:', host: 'test.local', origin: 'https://test.local' };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.fetch = async (_url, init = {}) => ({ ok: true, status: 200, json: async () => (init.method === 'POST' ? { room: 'r9', pub: 'tok' } : { type: 'status', viewers: 0, live: false }) });
const { Publisher } = await import('../../public/batray/live.js');
const settle = (ms = 15) => new Promise((r) => { setTimeout(r, ms); });

test('F4: 2,000 undecryptable viewer requests do not write 2,000 lines into the reader\'s log', async () => {
  const lines = []; const got = [];
  const p = new Publisher({ log: (l) => lines.push(l), onState: () => {}, onTvRequest: (v) => got.push(v), retryS: 1 });
  await p.start(); await settle();
  const pws = sockets[sockets.length - 1]; pws.open(); await settle();
  const before = lines.length;
  for (let i = 0; i < 2000; i++) pws.push({ type: 'req', from: 'viewer7', b: 'bm90IGEgY2lwaGVy' });   // what a socket without the key can send, as the relay hands it on
  await settle(300);
  await p.stop();
  const flood = lines.slice(before).filter((l) => /could not be decrypted/.test(l)).length;
  assert.equal(got.length, 0, 'none of them reaches the TV hook');
  assert.ok(flood <= 20, `${flood} log lines for 2,000 junk requests - the reader's 4,000-line log (and its stored / uploaded debug log) is the junk's to fill; expected the first few and a count`);
});
