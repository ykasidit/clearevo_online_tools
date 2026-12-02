// BatRay by ClearEvo.com - review test (Fable, round 12 of 0.9.110): the nonce that lets a viewer stop "its" TV stream is broadcast to every viewer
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
// V1. "Only the request that started a stream may stop it": a stop names the start's nonce (`of`), the reader
// compares it with tvReqS.startNonce, and such a stop is outside every rate limit ("the owner's stop always
// passes"). The nonce is therefore the right to stop the stream. tvRequest() ends a start with
// `publishTv({ nonce: v.nonce, why, started })` WITHOUT `to`: the answer is broadcast to the whole room (and
// retained in the 'tv' slot until the next state message). Every viewer holding the room key - in the owner's
// published live-demo room that is every visitor - reads the nonce and can send { act: 'stop', of: <nonce> }: the
// stream viewer A started for its TV stops, although the app tells B "another viewer asked for this stream - only
// the card here closes". Round 9 moved refusals and plain answers to the asker only (`once`); the one answer that
// carries a right stayed a broadcast. The same harm as round 11's U1 (the upload token on every viewer's card).
// Here: real reader tab, viewers A and B (fable_r110r5_lib.mjs). A starts the stream through the reader. B's page
// is untouched; the test reads what the relay handed B's socket, decrypts it with the share link's key (what any
// viewer holds), and then sends the stop a modified page would send.
// Control: FORGE=guess (B sends a stop under a nonce it made up) passes - the reader refuses it ("other").
import { openReaderTab, openViewerTab, bridge, checker, sleep } from './fable_r110r5_lib.mjs';

const { check, done } = checker();
const r = await openReaderTab('&n=r12nonce');
const a = await openViewerTab(r.link, 'A');
const b = await openViewerTab(r.link, 'B');
const br = bridge(r, [a, b]);
await br.join(a); await br.join(b); await sleep(1500);
// B records what the relay hands its socket (nothing else on B's page is changed)
await b.evalJs(`(() => { const s = window.__sockOf(/role=view/), p = s.push.bind(s); window.__got = []; s.push = (m) => { window.__got.push(m); p(m); }; return 1; })()`);
await a.click('tv'); await sleep(300); await a.click('tvStart'); await sleep(7000);
const on = await a.evalJs(`(() => { const n = window.__batrayTest.tvNow(); return { ui: window.__batrayTest.tvUiState().phase, by: n ? n.by : null, remote: n ? n.remote : null, start: sessionStorage.getItem('batray_tv_start'), mine: sessionStorage.getItem('batray_tv_mine') }; })()`);
check('setup: viewer A started the stream on the reader and owns it', on.ui === 'on' && on.by === 'viewer' && on.remote === true && !!on.start && !!on.mine, on);
const rOn = await r.evalJs(`!!(window.__batrayTest.tvState() && window.__batrayTest.tvState().live)`);
check('setup: the reader is streaming', rOn === true, rOn);
// what B was handed, read with the key every viewer has
const seen = await b.evalJs(`(async () => {
  const L = await import('/batray/live-logic.js'), key = await L.importKey(new URLSearchParams(location.hash.slice(1)).get('k')), out = [];
  for (const m of window.__got) { if (m.type !== 'd') continue; try { const e = await L.decrypt(key, Uint8Array.from(atob(m.b), (c) => c.charCodeAt(0))); if (e.k === 'tv') out.push(e.v); } catch { /* not ours */ } }
  return out; })()`);
check('setup: viewer B was told the stream is on', seen.some((v) => v.on), seen);
const leaked = seen.filter((v) => v.nonce && v.nonce === on.start);
check('no message handed to viewer B carries the nonce of A\'s start (the right to stop A\'s stream)', leaked.length === 0, leaked.map((v) => ({ on: v.on, nonce: v.nonce, started: v.started })));
// B's own page: Close there only closes the card (the app's promise to A)
const of = process.env.FORGE === 'guess' ? 'guess0000000000' : (leaked[0] ? leaked[0].nonce : 'guess0000000000');
await b.evalJs(`(async () => {
  const L = await import('/batray/live-logic.js'), key = await L.importKey(new URLSearchParams(location.hash.slice(1)).get('k'));
  const bytes = await L.encrypt(key, { k: 'tv-req', p: { id: '*', name: '*' }, t: Date.now(), v: { act: 'stop', nonce: 'forged00001', of: '${of}' } });
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  window.__sockOf(/role=view/).send(JSON.stringify({ type: 'req', b: btoa(s) })); return 1; })()`);
await sleep(4000);
const after = await r.evalJs(`!!(window.__batrayTest.tvState() && window.__batrayTest.tvState().live)`);
const rLog = await r.logs('/tv: (stop \\(|a viewer asked to stop)/');
check('a stop sent by viewer B does not stop the stream viewer A started', after === true, { readerStreaming: after, rLog });
const aUi = await a.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, on: !!window.__batrayTest.tvNow() })`);
check('... and viewer A\'s card still shows its stream', aUi.ui === 'on' && aUi.on, aUi);
await br.end();
await r.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
await r.close(); await a.close(); await b.close();
done('fable r110r12 start-nonce-broadcast test');
