// BatRay by ClearEvo.com - review test (Fable, round 3 of 0.9.110): a viewer that comes back to the tab is told the reader's TV stream ended, and a card it closed opens again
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
// G1. The feature's own use: cast, then leave the tab or lock the phone ("the TV keeps going as long as the reader
// runs"). Chrome freezes the hidden viewer about a minute after the hide (owner's log: 61 s); the freeze handler
// leaves the room (Viewer.suspend, 4004). On the return the page's due timers run at once and the socket is back
// ~0.5 s later. The 1 s job at app.js "tvRemoteGone(tvRemote.ageMs, performance.now() - tvRemote.at)" judges the
// reader's stream by the time since its last message - time during which this page could not receive one - and
// calls remoteTvOff('no word from the reader for over a minute'): an untrue log line, the toolbar button lifts, the
// stream's part of the card closes, the preview is unloaded and disarmed, and tvDismissed is forgotten. Half a
// second later the relay's retained message says the stream is on (it never stopped): the card opens again, also on
// a viewer that had CLOSED it (round 2's F3 fix: "its repeats leave the card closed"), and the Cast hint is
// overwritten with "tapping Cast loads Google's cast library" although the TV is playing.
// The frozen time is modelled by moving performance.now() forward (a frozen page's clock runs on; its timers do not).
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const CLOCK = `(() => { const real = performance.now.bind(performance); let off = 0; performance.now = () => real() + off; window.__skip = (ms) => { off += ms; }; })();`;
const MSG = `{ on: true, id: 'readerTvId000000000000', by: 'reader', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '' }`;
const READING = `{ soc: 57, packV: 50.3, current: -4.4, power: -221, cells: [{ v: 3.6 }], cellSum: 3.6, plausible: true, variant: 'JK02_32S' }`;
const AWAY = +(process.env.AWAY_MS || 120000);                                // control: AWAY_MS=30000 (under the 75 s rule) passes on c97dd97
const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await c.onNewDocument(CLOCK);

/** Away for `awayMs`: frozen (the room is left), the clock runs on, then the return: the due timers first, the socket
 *  after them, and the relay's retained set on the join (the reader repeated its message 20 s ago). */
async function awayAndBack(awayMs) {
  const before = await c.evalJs(`window.__wsAll.length`);
  await c.evalJs(`document.dispatchEvent(new Event('freeze')); window.__skip(${awayMs}); 1`);
  await sleep(1300);                                                         // the 1 s jobs that were due run now
  await c.evalJs(`document.dispatchEvent(new Event('resume')); 1`);
  for (let i = 0; i < 80 && (await c.evalJs(`window.__wsAll.length`)) === before; i++) await sleep(100);
  await sleep(150);
  await c.evalJs(`(async () => { const s = window.__sock(/role=view/); s.push({ type: 'status', viewers: 1, live: true });
    s.push({ type: 'd', slot: 'data0', ago: 2000, b: await window.__enc({ k: 'data', p: { id: 'bt-n11', name: 'n11' }, t: Date.now() - 2000, v: ${READING} }) });
    s.push({ type: 'd', slot: 'tv', ago: 20000, b: await window.__enc({ k: 'tv', p: { id: '*', name: '*' }, t: Date.now() - 20000, v: ${MSG.replace('segs: 40', 'segs: 160')} }) }); return 1; })()`);
  await sleep(700);
}
const state = `({ ui: window.__batrayTest.tvUiState().phase, liveHidden: document.getElementById('tvLive').hidden, sunk: document.getElementById('tv').classList.contains('on'), hint: document.getElementById('tvCastHint').textContent, now: !!window.__batrayTest.tvNow() })`;

// ---- leg 1: the card is open, the TV plays (the hint says so); the person leaves for two minutes and comes back
await openViewer(c, '&n=flap1');
await c.evalJs(`window.__tvMsg(${MSG})`); await sleep(500);
await c.evalJs(`document.getElementById('tvCastHint').textContent = 'Cast to TV - Living room TV · TV player: playing'; 1`);
const a0 = await c.evalJs(state);
c.check('setup: the reader\'s stream is on the card', a0.ui === 'on' && !a0.liveHidden && a0.sunk, a0);
await awayAndBack(AWAY);
const a1 = await c.evalJs(state), ended1 = await c.logs('/the reader\'s TV stream ended/');
c.check('back in the tab: the socket is back and the stream is known', a1.now, a1);
c.check('no "the reader\'s TV stream ended (no word from the reader ...)" for a stream that never stopped', ended1.length === 0, ended1);
c.check('the Cast line still says what the TV does (not "tapping Cast loads Google\'s cast library")', /playing/.test(a1.hint), a1.hint);

// ---- leg 2: the person closed the card of the reader's stream, then left and came back
await openViewer(c, '&n=flap2');
await c.evalJs(`window.__tvMsg(${MSG})`); await sleep(500);
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(400);              // the sunk button: "the card here is closed"
await c.evalJs(`window.__tvMsg(${MSG.replace('segs: 40', 'segs: 70')})`); await sleep(400);  // the reader's repeat: stays closed (F3)
const b0 = await c.evalJs(state);
c.check('setup: the card of the reader\'s stream is closed here and stays closed at its repeat', b0.ui === 'off' && b0.liveHidden && !b0.sunk, b0);
await awayAndBack(AWAY);
const b1 = await c.evalJs(state);
c.check('back in the tab: the card the person closed is still closed (the same stream, never stopped)', b1.ui === 'off' && b1.liveHidden && !b1.sunk, b1);
c.done('fable r110r3 resume-flap test');
