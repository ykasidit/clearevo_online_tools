// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F7: what the TV said BEFORE a load was accepted is judged as the answer to that load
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
// The owner's case (4): the TV stopped, he taps Cast again with the session still there. castFlow clears the `castTv`
// queue at the tap, then every player state the library reports is queued while the load is in flight (14 s in the
// 2026-12-02 log, with BUFFERING / IDLE / IDLE of the OLD media arriving in its first 200 ms). The queue is read only
// after the load was accepted, in the 'waiting' phase - so the old media's last words are taken for the new load's:
// an old IDLE with idleReason ERROR (a TV whose stream had failed) settles the sheet as "the TV reported an error"
// while the TV is starting the new stream, and an old PLAYING settles it as playing before the TV has shown anything.
// In that log the old IDLE carried no reason and the queue happened to end in a true PLAYING.
//
// Run: chrome --headless=new --remote-debugging-port=9450 ..., python3 test/browser/serve.py 8450 public,
// then CDP=9450 PORT=8450 node test/review/fable_r109_stale_tv_state.mjs
import { openTab, BASE, sleep } from './fable_cdp.mjs';

const { send, evalJs, check, done } = await openTab();

// the relay's TV routes, faked in the page
const FAKE = `
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.includes('/batray/api/tv')) return realFetch(url, init);
    const ok = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if ((init.method || 'GET').toUpperCase() === 'POST') return ok({ tv: 'fakeTvId0000000000000', token: 'tok' });
    return ok({ ok: true, hits: 1, pullAgeS: 1 });
  };
`;
// Google's cast library, faked: a session that is already there (the TV was cast to before), a load that stays in
// flight until the test lets it go, and the player states the receiver reports.
const CAST_STUB = `
  window.__castLoads = 0; window.__castMedia = null;
  const dev = { friendlyName: 'Living room TV' };
  const sess = { getCastDevice: () => dev, getMediaSession: () => window.__castMedia, addMessageListener() {}, loadMedia: () => { window.__castLoads++; return new Promise((ok) => { window.__loadRelease = () => ok(); }); } };
  const listeners = {};
  const ctx = { setOptions() {}, addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, getCastState: () => 'CONNECTED', getCurrentSession: () => sess, requestSession: () => Promise.reject(new Error('the test never asks for the picker')) };
  const player = { playerState: null, isMediaLoaded: false, isConnected: true, currentTime: 0, mediaInfo: null }, pcl = {};
  function RemotePlayer() { return player; }
  function RemotePlayerController() { return { addEventListener(t, f) { (pcl[t] = pcl[t] || []).push(f); } }; }
  window.__castPlayer = (st, idle) => { player.playerState = st; player.isMediaLoaded = st !== 'IDLE'; window.__castMedia = { idleReason: idle || null }; for (const f of pcl.PLAYER_STATE_CHANGED || []) f({}); };
  window.chrome = window.chrome || {}; window.chrome.cast = { media: { DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845', StreamType: { LIVE: 'LIVE', BUFFERED: 'BUFFERED' }, MediaInfo: function (id, type) { this.contentId = id; this.contentType = type; }, GenericMediaMetadata: function () {}, LoadRequest: function (m) { this.media = m; } }, AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' } };
  const fw = { CastContext: { getInstance: () => ctx }, CastContextEventType: { CAST_STATE_CHANGED: 'CAST_STATE_CHANGED', SESSION_STATE_CHANGED: 'SESSION_STATE_CHANGED' }, CastState: { NO_DEVICES_AVAILABLE: 'NO_DEVICES_AVAILABLE', NOT_CONNECTED: 'NOT_CONNECTED', CONNECTING: 'CONNECTING', CONNECTED: 'CONNECTED' }, RemotePlayer, RemotePlayerController, RemotePlayerEventType: { PLAYER_STATE_CHANGED: 'PLAYER_STATE_CHANGED', IS_MEDIA_LOADED_CHANGED: 'IS_MEDIA_LOADED_CHANGED', MEDIA_INFO_CHANGED: 'MEDIA_INFO_CHANGED' } };
  const realAppend = document.head.appendChild.bind(document.head);
  document.head.appendChild = (el) => { if (el.tagName === 'SCRIPT' && /gstatic/.test(el.src)) { setTimeout(() => { window.cast = { framework: fw }; window.__onGCastApiAvailable(true); }, 50); return el; } return realAppend(el); };
  1`;
const flow = () => evalJs(`({ ...window.__batrayTest.castFlow(), loads: window.__castLoads, lead: document.getElementById('sheetLead').textContent, sheet: !document.getElementById('sheet').hidden, hint: document.getElementById('tvCastHint').textContent, log: window.__batrayTest.logLines().filter((l) => /cast:/.test(l)).slice(-6) })`);

await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE });
await send('Page.navigate', { url: `${BASE}/batray/?test&r109stale=1` });
await sleep(2000);
await evalJs(`document.getElementById('demoBtn').click(); 1`);
await sleep(2500);
const url = await evalJs(`window.__batrayTest.startTv({ res: '640x360', codecs: ['vp09.00.10.08'], fps: 2, segS: 2 })`);
check('the TV stream starts', /index\.m3u8$/.test(url || ''), url);
await evalJs(CAST_STUB);

// ---- the old media ended with an error, its last word arrives while the new load is in flight ----
await evalJs(`document.getElementById('tvCast').click(); 1`);
await sleep(600);                                                           // the library "loads", the session is there: the load goes out
let f = await flow();
check('the tap sends the stream to the session that is already there; the load is in flight', f.loads === 1 && f.busy && f.phase === 'sending', f);
await evalJs(`window.__castPlayer('IDLE', 'ERROR'); 1`);                    // the receiver's report of the media it is dropping
await sleep(200);
await evalJs(`window.__loadRelease(); 1`);                                  // the TV accepts the new load
await sleep(700);
f = await flow();
check('F7 a TV state from before the load was accepted does not settle the new load as an error: the sheet waits for the TV', f.busy && (f.phase === 'waiting' || f.phase === 'buffering'), f);
await evalJs(`window.__castPlayer('BUFFERING'); 1`); await sleep(200);
await evalJs(`window.__castPlayer('PLAYING'); 1`); await sleep(300);
f = await flow();
check('F7 ...and the TV playing the new stream then settles it as playing', f.phase === 'playing', f);

// ---- the same with an old PLAYING: the sheet must not say "playing" before the TV has said anything about the new load ----
await evalJs(`(() => { const b = [...document.querySelectorAll('#sheetActs button')]; if (b.length) b[b.length - 1].click(); return b.length; })()`);
await sleep(300);
const n0 = (await flow()).loads;
await evalJs(`document.getElementById('tvCast').click(); 1`);
await sleep(400);
await evalJs(`window.__castPlayer('PLAYING'); 1`);                          // the old media, still on the screen
await sleep(200);
await evalJs(`window.__castMedia = null; window.__loadRelease(); 1`);
await sleep(700);
f = await flow();
check('F7 an old PLAYING from before the load was accepted does not settle the new load as playing', f.loads === n0 + 1 && f.busy && (f.phase === 'waiting' || f.phase === 'buffering'), f);

await evalJs(`window.__batrayTest.stopTv('test')`).catch(() => {});
await done();
