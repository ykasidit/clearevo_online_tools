// BatRay by ClearEvo.com - tests (batray_tv.mjs)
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
// Show on TV end to end in the browser: the page draws its picture, encodes it
// with WebCodecs, muxes fMP4 and uploads an init segment plus media segments.
// The relay is stubbed inside the page (uploads are captured), the encoder is
// real (VP9 here: the open-source Chromium build has no H.264; phones do), and
// the captured stream is handed to ffmpeg to prove a player decodes it.
import { writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = +(process.env.PORT || 8077), CDP = +(process.env.CDP || 9333);
const BASE = process.env.BASE || `http://127.0.0.1:${PORT}`;
// A full ffmpeg (with the mov demuxer and a VP9 decoder) is needed for the decode
// check; Playwright's bundled one has neither. `pip install imageio-ffmpeg` provides one.
const FFMPEG = process.env.FFMPEG || (() => { try { return execFileSync('python3', ['-c', 'import imageio_ffmpeg as f; print(f.get_ffmpeg_exe())'], { encoding: 'utf8' }).trim(); } catch { return 'ffmpeg'; } })();

const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { const { ok, err } = pending.get(d.id); pending.delete(d.id); d.error ? err(new Error(JSON.stringify(d.error))) : ok(d.result); }
  else if (d.method) events.push(d);
};
const send = (method, params = {}) => new Promise((ok, err) => { const i = ++id; pending.set(i, { ok, err }); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((ok) => { ws.onopen = ok; });
await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const evalGesture = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};

// The relay, faked inside the page: uploads are kept as base64 so the test can rebuild the stream.
const FAKE = `
  window.__tvUploads = []; window.__tvCalls = [];
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.includes('/batray/api/tv')) return realFetch(url, init);
    const method = (init.method || 'GET').toUpperCase();
    window.__tvCalls.push(method + ' ' + u.replace(/^https?:\\/\\/[^/]+/, ''));
    const ok = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (method === 'POST') return ok({ tv: 'fakeTvId0000000000000', token: 'tok' });
    if (method === 'PUT' && /\\/seg\\//.test(u) && window.__tvExpire) { window.__tvExpire = false; return new Response('{"error":"need init"}', { status: 409 }); }   // the relay expired the stream (0.9.50)
    if (method === 'PUT') { const bytes = init.body instanceof Uint8Array ? init.body : new Uint8Array(await new Response(init.body).arrayBuffer()); const m = u.match(/\\/tv\\/[^/]+\\/(.+?)\\?/); window.__tvUploads.push({ path: m ? m[1] : u, dur: (u.match(/dur=([\\d.]+)/) || [])[1], b64: b64(bytes), len: bytes.length }); return ok({ ok: true, head: window.__tvUploads.length }); }
    if (method === 'DELETE') return ok({ ok: true });
    if (u.includes('/status')) return ok({ head: window.__tvUploads.length - 1, segs: Math.max(0, window.__tvUploads.length - 1), hits: 3, pullAgeS: 2 });
    return ok({});
  };
`;
await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE });
await send('Page.navigate', { url: `${BASE}/batray/?test` });
await sleep(2000);

let fails = 0;
const check = (name, cond, got) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : ` - got ${JSON.stringify(got).slice(0, 400)}`}`); if (!cond) fails++; };

await evalJs(`document.getElementById('demoBtn').click(); 1`);
await sleep(2500);
// the panel and its honesty text
await evalJs(`document.getElementById('tv').click(); 1`);
const panel = await evalJs(`({ shown: !document.getElementById('tvPanel').hidden, warn: document.querySelector('#tvPanel .tvnote.warn').textContent, privacy: document.querySelector('[data-i18n=privacy]').textContent })`);
check('the TV panel opens and says the picture is not encrypted', panel.shown && /Not encrypted/.test(panel.warn) && /Show on TV/.test(panel.privacy), panel);

// start a small VP9 stream: 640x360, 2 fps, 2 s segments
const url = await evalJs(`window.__batrayTest.startTv({ res: '640x360', codecs: ['vp09.00.10.08'], fps: 2, segS: 2 })`);
check('the stream starts and yields a playlist link', /\/batray\/api\/tv\/fakeTvId0000000000000\/index\.m3u8$/.test(url), url);
const sunk = await evalJs(`({ on: document.getElementById('tv').classList.contains('on'), pressed: document.getElementById('tv').getAttribute('aria-pressed'), title: document.getElementById('tv').title, phase: window.__batrayTest.tvUiState().phase })`);
check('the Show on TV toolbar button is sunk while the stream runs and says a press stops it', sunk.on && sunk.pressed === 'true' && /press again to stop/.test(sunk.title) && sunk.phase === 'on', sunk);
await sleep(9500);
let s = await evalJs(`JSON.stringify(window.__batrayTest.tvState())`); s = JSON.parse(s);
const ups = await evalJs(`window.__tvUploads.map((u) => ({ path: u.path, dur: u.dur, len: u.len }))`);
check('an init segment and at least three media segments were uploaded within 9.5 s', ups[0] && ups[0].path === 'init.mp4' && ups.filter((u) => u.path.startsWith('seg/')).length >= 3, ups);
check('media segments carry their duration and are numbered from 0', ups.filter((u) => u.path.startsWith('seg/')).every((u, i) => u.path === `seg/${i}` && Math.abs(+u.dur - 2) < 0.6), ups);
check('the state counts segments and shows the fake TV pull', s.live && s.segs >= 3 && s.codec === 'vp09.00.10.08' && s.hits === 3 && s.pullAgeS === 2 && !s.error, s);
// collapse / expand the TV card (owner 2026-09-26): with HLS support faked, collapsing unloads the preview and
// expanding loads it again from the live playlist
const tog = await evalJs(`(async () => {
  const v = document.getElementById('tvVideo'); const p = document.getElementById('tvPanel'); const T = window.__batrayTest;
  HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? 'maybe' : ''; };
  T.renderTv(); const before = T.logLines().length;
  const src0 = v.getAttribute('src');
  p.open = false; await new Promise((r) => { setTimeout(r, 200); });
  const closed = v.getAttribute('src');
  p.open = true; await new Promise((r) => { setTimeout(r, 200); });
  const reopened = v.getAttribute('src');
  return { src0, closed, reopened, logs: T.logLines().slice(before).filter((l) => /tv: card/.test(l)) };
})()`);
check('collapsing the TV card unloads the preview, expanding it loads the preview again at the live edge', /index\.m3u8\?preview=1$/.test(tog.src0 || '') && tog.closed === null && /index\.m3u8\?preview=1$/.test(tog.reopened || '') && tog.logs.some((l) => /card collapsed -> unload/.test(l)) && tog.logs.some((l) => /card expanded -> load/.test(l)), tog);
const ui = await evalJs(`({ stat: document.getElementById('tvStat').textContent, note: !document.getElementById('tvNote').hidden, link: document.getElementById('tvLink').textContent, videoSrc: document.getElementById('tvVideo').getAttribute('src'), canHls: !!document.getElementById('tvVideo').canPlayType('application/vnd.apple.mpegurl'), noPreview: !document.getElementById('tvNoPreview').hidden, castRow: !document.getElementById('tvCastRow').hidden, castHint: document.getElementById('tvCastHint').textContent.replace(/^Cast to TV - /, '') })`);
check('status line, status-bar note and link are set; the preview follows the browser\'s own HLS support (asking with ?preview=1: the relay does not count it as a TV); Cast is always offered', /segments/.test(ui.stat) && ui.note && ui.link === url && ui.castRow && /Google/.test(ui.castHint) && (ui.canHls ? ui.videoSrc === url + '?preview=1' && !ui.noPreview : ui.videoSrc === null && ui.noPreview), ui);
// the local preview (owner 2026-09-30): the frame drawn on this device shows whenever the stream player is not
// playing - here (no HLS in headless Chromium) always; it is a real picture, not a black box
const loc = await evalJs(`(() => { const c = document.getElementById('tvLocal'), v = document.getElementById('tvVideo'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let lit = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) lit++; return { localShown: !c.hidden && !document.getElementById('tvPreviewRow').hidden, videoHidden: v.hidden, litPct: Math.round(lit * 100 / (c.width * c.height)), w: c.width, h: c.height }; })()`);
check('the local preview canvas is shown in place of the player and carries the drawn TV frame', loc.localShown && loc.videoHidden && loc.litPct > 3 && loc.w === 640 && loc.h === 360, loc);
// the relay expired the stream (no upload for 2 min): the next segment is refused, the app sends init.mp4 again on
// the same id and goes on; the error is one log line, not one per second
const n0 = await evalJs(`window.__tvUploads.length`);
await evalJs(`window.__tvExpire = true; 1`); await sleep(3500);
const rev = await evalJs(`({ inits: window.__tvUploads.filter((u) => u.path === 'init.mp4').length, after: window.__tvUploads.slice(${n0}).map((u) => u.path), stat: document.getElementById('tvStat').textContent, logs: window.__batrayTest.logLines().filter((l) => /relay dropped the stream|sending the init segment again/.test(l)) })`);
check('after the relay dropped the stream, init.mp4 goes again on the same id and segments continue; one log line', rev.inits === 2 && rev.after[0] === 'init.mp4' && rev.after.slice(1).every((p) => /^seg\//.test(p)) && rev.after.length >= 2 && rev.logs.length === 1 && !/upload problem/.test(rev.stat), rev);

// Cast: a fake of Google's cast library that behaves like the Android sender
// read on 2026-09-20 - availability goes NOT_CONNECTED -> NO_DEVICES -> NOT_CONNECTED
// after init, a picker request can hang, and the receiver reports player states.
const CAST_STUB = `
  window.__castLoads = []; window.__castReq = 0; window.__castScript = 0; window.__castNoSession = true; window.__castHang = false; window.__castMedia = null;
  const dev = { friendlyName: 'Living room TV' };
  const sess = { getCastDevice: () => dev, getMediaSession: () => window.__castMedia, addMessageListener: (ns, f) => { window.__castMsgNs = ns; }, loadMedia: async (req) => { window.__castLoads.push({ url: req.media.contentId, type: req.media.contentType, stream: req.media.streamType, seg: req.media.hlsSegmentFormat, vseg: req.media.hlsVideoSegmentFormat, autoplay: req.autoplay, title: req.media.metadata && req.media.metadata.title }); } };
  const listeners = {};
  const ctx = { opts: null, state: 'NOT_CONNECTED',
    setOptions(o) { this.opts = o; if (window.__castNoFlip) return; setTimeout(() => ctx.emit('NOT_CONNECTED'), 0); setTimeout(() => ctx.emit('NO_DEVICES_AVAILABLE'), 300); setTimeout(() => ctx.emit('NOT_CONNECTED'), 400); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    emit(st) { this.state = st; for (const f of listeners.CAST_STATE_CHANGED || []) f({ castState: st }); },
    getCastState() { return this.state; },
    getCurrentSession: () => (window.__castNoSession ? null : sess),
    requestSession() { window.__castReq++; return window.__castHang ? new Promise((ok) => { window.__castRelease = () => { window.__castNoSession = false; ok(); }; }) : new Promise((ok) => setTimeout(() => { window.__castNoSession = false; ok(); }, 100)); } };
  const player = { playerState: null, isMediaLoaded: false, isConnected: true, currentTime: 0, mediaInfo: null }, pcl = {};
  function RemotePlayer() { return player; }
  function RemotePlayerController() { return { addEventListener(t, f) { (pcl[t] = pcl[t] || []).push(f); } }; }
  window.__castPlayer = (st, idle) => { player.playerState = st; player.isMediaLoaded = st !== 'IDLE'; window.__castMedia = { idleReason: idle || null }; for (const f of pcl.PLAYER_STATE_CHANGED || []) f({}); };
  window.chrome = window.chrome || {}; window.chrome.cast = { media: { DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845', StreamType: { LIVE: 'LIVE', BUFFERED: 'BUFFERED' }, HlsSegmentFormat: { FMP4: 'fmp4' }, HlsVideoSegmentFormat: { FMP4: 'fmp4' }, MediaInfo: function (id, type) { this.contentId = id; this.contentType = type; }, GenericMediaMetadata: function () {}, LoadRequest: function (m) { this.media = m; } }, AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' } };
  const fw = { CastContext: { getInstance: () => ctx }, CastContextEventType: { CAST_STATE_CHANGED: 'CAST_STATE_CHANGED', SESSION_STATE_CHANGED: 'SESSION_STATE_CHANGED' }, CastState: { NO_DEVICES_AVAILABLE: 'NO_DEVICES_AVAILABLE', NOT_CONNECTED: 'NOT_CONNECTED', CONNECTING: 'CONNECTING', CONNECTED: 'CONNECTED' }, RemotePlayer, RemotePlayerController, RemotePlayerEventType: { PLAYER_STATE_CHANGED: 'PLAYER_STATE_CHANGED', IS_MEDIA_LOADED_CHANGED: 'IS_MEDIA_LOADED_CHANGED', MEDIA_INFO_CHANGED: 'MEDIA_INFO_CHANGED' } };
  // first-load path: the page appends Google's script tag; the fake stands in for it (nothing is fetched)
  const realAppend = document.head.appendChild.bind(document.head);
  document.head.appendChild = (el) => { if (el.tagName === 'SCRIPT' && /gstatic/.test(el.src)) { window.__castScript++; setTimeout(() => { window.cast = { framework: fw }; window.__onGCastApiAvailable(true); }, 50); return el; } return realAppend(el); };
  1`;
await evalJs(CAST_STUB);
// A: the tap that loads the library waits for discovery to flip, then opens the picker and loads the playlist.
// From the tap on, a progress sheet says what is happening (owner 2026-09-26), both Cast buttons are greyed with
// the wait icon, and a second tap is impossible - the stub flips availability 300-400 ms after init, so at 150 ms
// the flow is still "looking"
await evalGesture(`document.getElementById('tvCast').click(); 1`); await sleep(150);
const mid = await evalJs(`(async () => {
  const T = window.__batrayTest; const before = T.logLines().length; const req0 = window.__castReq;
  const b = document.getElementById('tvCast'), o = document.getElementById('tvCastOverlay');
  b.click(); o.click(); await new Promise((r) => { setTimeout(r, 50); });                                    // a second (and third) tap while it works
  return { sheet: !document.getElementById('sheet').hidden, title: document.getElementById('sheetTitle').textContent, lead: document.getElementById('sheetLead').textContent, bar: !document.getElementById('sheetProg').hidden, acts: [...document.querySelectorAll('#sheet [data-act]')].map((x) => x.dataset.act), busy: [b.disabled, b.classList.contains('busy'), o.disabled, o.classList.contains('busy')], waitIcon: getComputedStyle(b.querySelector('.waiticon')).display, castIcon: getComputedStyle(b.querySelector('.casticon')).display, req: window.__castReq - req0, hint: document.getElementById('tvCastHint').textContent, flow: T.castFlow(), taps: T.logLines().slice(before).filter((l) => /cast: tap/.test(l)) };
})()`);
check('from the tap on, a progress sheet says it is looking for TVs with the seconds left and a Cancel, both Cast buttons are greyed with the wait icon, and taps meanwhile do nothing', mid.sheet && mid.title === 'Cast to TV' && /looking for TVs on this Wi-Fi… \(\d+ s left\)/.test(mid.lead) && mid.bar && mid.acts.join() === 'cancel' && mid.busy.every(Boolean) && mid.waitIcon === 'block' && mid.castIcon === 'none' && mid.req === 0 && mid.taps.length === 0 && mid.flow.busy && mid.flow.phase === 'looking' && /looking for TVs/.test(mid.hint), mid);
await sleep(1400);
// owner 2026-09-28: the sheet does not drop away when the TV accepts the load - it waits for the TV's player (a
// minute at most), follows each state, and a result stays on the screen until the user closes it
const sheetFields = `sheet: !document.getElementById('sheet').hidden, lead: document.getElementById('sheetLead').textContent, bar: !document.getElementById('sheetProg').hidden, acts: [...document.querySelectorAll('#sheet [data-act]')].map((x) => x.dataset.act), busy: [document.getElementById('tvCast').disabled, document.getElementById('tvCast').classList.contains('busy'), document.getElementById('tvCastOverlay').classList.contains('busy')], flow: window.__batrayTest.castFlow(), hint: document.getElementById('tvCastHint').textContent`;
const sheetNow = `({ ${sheetFields} })`;
const wait = await evalJs(sheetNow);
check('once the TV took the stream the sheet stays: "sent to <TV> - waiting for its player" with the minute clock and a Cancel, the buttons still greyed', wait.sheet && /sent to Living room TV - waiting for its player… \((5\d|60) s left\)/.test(wait.lead) && wait.bar && wait.acts.join() === 'cancel' && wait.busy.every(Boolean) && wait.flow.busy && wait.flow.phase === 'waiting' && !wait.flow.requestAt && /Living room TV/.test(wait.hint), wait);
await evalJs(`window.__castPlayer('BUFFERING'); 1`); await sleep(150);
const buf = await evalJs(sheetNow);
check('the TV reports BUFFERING: the sheet says so and keeps the clock', buf.sheet && /Living room TV is buffering… \(\d+ s left\)/.test(buf.lead) && buf.bar && buf.flow.busy && buf.flow.phase === 'buffering', buf);
await evalJs(`window.__castPlayer('PLAYING'); 1`); await sleep(150);
const pl = await evalJs(sheetNow);
check('the TV reports PLAYING: the sheet shows "playing on <TV>" with a Close instead of a clock, the buttons are back while the sheet stays for the user to read', pl.sheet && /playing on Living room TV \(\d+ s\)/.test(pl.lead) && !pl.bar && pl.acts.join() === 'ok' && pl.busy.every((x) => !x) && !pl.flow.busy && pl.flow.phase === 'playing' && /TV player: playing/.test(pl.hint), pl);
await evalJs(`[...document.querySelectorAll('#sheet [data-act]')].find((x) => x.dataset.act === 'ok').click(); 1`); await sleep(200);
const done = await evalJs(sheetNow);
check('Close puts the sheet away and the flow is idle', !done.sheet && !done.flow.busy && done.flow.phase === null && !done.flow.requestAt && !done.busy[0], done);
const cst = await evalJs(`({ loads: window.__castLoads, req: window.__castReq, script: window.__castScript, hint: document.getElementById('tvCastHint').textContent.replace(/^Cast to TV - /, ''), opts: window.cast.framework.CastContext.getInstance().opts, scripts: [...document.scripts].filter((s) => /gstatic/.test(s.src)).length, log: window.__batrayTest.logLines().filter((l) => /cast:/.test(l)).slice(-8) })`);
check('Cast loads the growing MP4 as a live video/mp4 on the default media receiver (not the HLS playlist) and names the TV', cst.loads.length === 1 && cst.loads[0].url === url.replace(/index\.m3u8$/, 'stream.mp4') && cst.loads[0].type === 'video/mp4' && cst.loads[0].stream === 'LIVE' && cst.loads[0].seg === undefined && cst.loads[0].autoplay === true && /BatRay/.test(cst.loads[0].title) && cst.opts.receiverApplicationId === 'CC1AD845' && /Living room TV/.test(cst.hint) && cst.scripts === 0 && cst.script === 1, cst);
check('...the picker opened only after the availability flipped (NO_DEVICES seen first), one request', cst.req === 1 && cst.log.some((l) => /state NO_DEVICES_AVAILABLE/.test(l)) && cst.log.some((l) => /loadMedia\(stream mp4\) resolved with no error on "Living room TV"/.test(l)) && (await evalJs('window.__castMsgNs')) === 'urn:x-cast:com.google.cast.media', cst.log);
// B: a request the library never settles: the sheet says "pick your TV in the list" without a clock, a state event
// meanwhile must not rewrite the hint or free the buttons (the 2026-09-26 log), the buttons stay greyed so no second
// request can happen (the invalid_parameter trap), and the sheet's Cancel leaves the "reload the page" hint
await evalJs(`window.__castNoSession = true; window.__castHang = true; 1`);
await evalGesture(`document.getElementById('tvCast').click(); 1`); await sleep(300);
const h1 = await evalJs(`document.getElementById('tvCastHint').textContent`);
await evalJs(`window.cast.framework.CastContext.getInstance().emit('NOT_CONNECTED'); 1`); await sleep(100);
const hang = await evalJs(`({ sheet: !document.getElementById('sheet').hidden, lead: document.getElementById('sheetLead').textContent, bar: !document.getElementById('sheetProg').hidden, hint: document.getElementById('tvCastHint').textContent, busy: document.getElementById('tvCast').disabled && document.getElementById('tvCast').classList.contains('busy'), flow: window.__batrayTest.castFlow() })`);
check('while the picker request hangs: the sheet says pick your TV with no clock, a state event changes nothing, the buttons stay greyed', hang.sheet && /pick your TV in the list/.test(hang.lead) && !hang.bar && /pick your TV/.test(hang.hint) && hang.busy && hang.flow.phase === 'picking' && hang.flow.requestAt > 0, hang);
await evalJs(`[...document.querySelectorAll('#sheet [data-act]')].find((x) => x.dataset.act === 'cancel').click(); 1`); await sleep(200);
await evalGesture(`document.getElementById('tvCast').click(); 1`); await sleep(300);
const b2 = await evalJs(`({ req: window.__castReq, hint: document.getElementById('tvCastHint').textContent.replace(/^Cast to TV - /, ''), log: window.__batrayTest.logLines().filter((l) => /cast:/.test(l)).slice(-3) })`);
await evalJs(`window.__castRelease(); 1`); await sleep(400);                                            // the user finally picked: the flow completes on its own
const rel = await evalJs(`({ loads: window.__castLoads.length, busy: document.getElementById('tvCast').disabled, flow: window.__batrayTest.castFlow(), sheet: !document.getElementById('sheet').hidden, hint: document.getElementById('tvCastHint').textContent, log: window.__batrayTest.logLines().filter((l) => /although the user had cancelled/.test(l)) })`);
check('a pending picker request blocks a second one and says what to do; when the list finally answers the stream is still sent (the user had cancelled: hint only, no sheet, the buttons free)', /pick your TV/.test(h1) && b2.req === 2 && /reload the page/.test(b2.hint) && b2.log.some((l) => /cancelled by the user \(picking\)/.test(l)) && rel.loads === 2 && !rel.busy && !rel.flow.busy && rel.flow.phase === null && !rel.flow.requestAt && !rel.sheet && /sent to Living room TV/.test(rel.hint) && rel.log.length === 1, { h1, ...b2, rel });
// the silent TV: nothing plays within the (shortened) minute - the sheet settles on the "nothing playing" text with a
// Close, the buttons come back, the log says so; Close ends it
await evalJs(`window.__castNoSession = true; window.__castHang = false; window.__batrayTest.castTimeouts(0, 1500); 1`);
await evalGesture(`document.getElementById('tvCast').click(); 1`); await sleep(700);
const w1 = await evalJs(sheetNow);
check('a fresh tap with the session gone: the flow reaches "waiting" again', w1.sheet && w1.flow.busy && w1.flow.phase === 'waiting', w1);
await sleep(1700);
const silent = await evalJs(`({ ${sheetFields}, log: window.__batrayTest.logLines().filter((l) => /cast: (the TV showed nothing|no media session|settled)/.test(l)).slice(-3) })`);
check('a TV that shows nothing playing within the wait: the sheet says so with a Close, the buttons are free, the log names it', silent.sheet && /reported nothing playing for a minute/.test(silent.lead) && !silent.bar && silent.acts.join() === 'ok' && silent.busy.every((x) => !x) && !silent.flow.busy && silent.flow.phase === 'nomedia' && silent.log.some((l) => /settled -> nomedia/.test(l)), silent);
await evalJs(`[...document.querySelectorAll('#sheet [data-act]')].find((x) => x.dataset.act === 'ok').click(); 1`); await sleep(200);
const silentDone = await evalJs(sheetNow);
check('...Close puts it away', !silentDone.sheet && silentDone.flow.phase === null, silentDone);
// a clean cancel while waiting (owner 2026-09-28): the sheet goes, the buttons come back, the TV keeps whatever it plays
await evalJs(`window.__castNoSession = true; window.__castHang = false; window.__batrayTest.castTimeouts(0, 60000); 1`);
await evalGesture(`document.getElementById('tvCast').click(); 1`); await sleep(700);
const w2 = await evalJs(sheetNow);
await evalJs(`[...document.querySelectorAll('#sheet [data-act]')].find((x) => x.dataset.act === 'cancel').click(); 1`); await sleep(200);
const canc = await evalJs(`({ ${sheetFields}, log: window.__batrayTest.logLines().filter((l) => /cast: sheet closed by the user/.test(l)).slice(-1) })`);
check('Cancel while waiting for the TV: the sheet goes, the buttons come back, the flow is idle, the log says the user closed it', w2.sheet && w2.flow.phase === 'waiting' && !canc.sheet && !canc.flow.busy && canc.flow.phase === null && canc.busy.every((x) => !x) && canc.log.length === 1, { w2, canc });
// C: the TV's own player state reaches the hint and the log
await evalJs(`window.__castNoSession = false; window.__castPlayer('PLAYING'); 1`); await sleep(100);
const c1 = await evalJs(`document.getElementById('tvCastHint').textContent`);
await evalJs(`window.__castPlayer('IDLE', 'ERROR'); 1`); await sleep(100);
const c2 = await evalJs(`({ hint: document.getElementById('tvCastHint').textContent.replace(/^Cast to TV - /, ''), log: window.__batrayTest.logLines().filter((l) => /cast: player state/.test(l)).slice(-2) })`);
check("the receiver's player state shows under the button and an IDLE/ERROR is called out", /TV player: playing/.test(c1) && /could not play/.test(c2.hint) && c2.log.some((l) => /player=PLAYING/.test(l)) && c2.log.some((l) => /player=IDLE idle=ERROR/.test(l)), { c1, ...c2 });
// the Cast buttons are the standard cast icon (owner 2026-09-26): one in the row, one on the preview itself, both
// named for screen readers, both the same action (with the stub session up, a tap is 'load-media'); the words are in the hint line
const icons = await evalJs(`(async () => {
  const T = window.__batrayTest; const b = document.getElementById('tvCast'), o = document.getElementById('tvCastOverlay');
  const before = T.logLines().length;
  o.click(); await new Promise((r) => { setTimeout(r, 300); });
  const waiting = T.castFlow().phase; const ok = [...document.querySelectorAll('#sheet [data-act]')].find((x) => x.dataset.act === 'cancel'); if (ok) ok.click(); await new Promise((r) => { setTimeout(r, 200); });   // the load put the sheet in "waiting"; close it
  return { waiting, rowSvg: !!b.querySelector('svg.casticon'), rowText: b.textContent.trim(), rowLabel: b.getAttribute('aria-label'), overSvg: !!o.querySelector('svg.casticon'), overLabel: o.getAttribute('aria-label'), overOnVideo: o.parentElement === document.getElementById('tvVideo').parentElement, rawHint: document.getElementById('tvCastHint').textContent, size: [o.getBoundingClientRect().width, b.getBoundingClientRect().width], logs: T.logLines().slice(before).filter((l) => /^.{14}cast:/.test(l)) };
})()`);
check('both Cast buttons are the cast icon with the name "Cast to TV", the overlay sits on the preview, the hint line carries the words, and the overlay runs the same Cast flow', icons.rowSvg && icons.rowText === '' && icons.rowLabel === 'Cast to TV' && icons.overSvg && icons.overLabel === 'Cast to TV' && icons.overOnVideo && /^Cast to TV - /.test(icons.rawHint) && icons.size[0] >= 40 && icons.size[1] >= 40 && icons.logs.some((l) => /cast: tap -> load-media/.test(l)) && icons.waiting === 'waiting', icons);

// the test-pattern cast (owner 2026-09-27: the TV showed only the blue icon): a plain MP4 next to the app, so the
// TV, the session and the host are proved apart from the live stream; the receiver's media messages are listened to
const tst = await evalJs(`(async () => { const T = window.__batrayTest; const before = T.logLines().length; const n = window.__castLoads.length; document.getElementById('tvCastTest').click(); await new Promise((r) => { setTimeout(r, 400); }); const l = window.__castLoads[window.__castLoads.length - 1]; const c = [...document.querySelectorAll('#sheet [data-act]')].find((x) => x.dataset.act === 'cancel'); if (c) c.click(); await new Promise((r) => { setTimeout(r, 200); }); return { added: window.__castLoads.length - n, url: l && l.url, type: l && l.type, stream: l && l.stream, title: l && l.title, logs: T.logLines().slice(before).filter((x) => /cast:/.test(x)) }; })()`);
check('the test-pattern link casts the 6 s MP4 served next to the app as a buffered video/mp4, and the load result is logged', tst.added === 1 && /\/batray\/test-tv(\.[0-9a-f]+)?\.mp4$/.test(tst.url || '') && tst.type === 'video/mp4' && tst.stream === 'BUFFERED' && /test pattern/.test(tst.title) && tst.logs.some((l) => /loadMedia\(test video\) resolved with no error/.test(l)), tst);
const mp4 = await evalJs(`fetch(new URL('./test-tv.mp4', document.querySelector('script[src*="app."]') ? document.querySelector('script[src*="app."]').src : location.href).href).then((r) => ({ ok: r.ok, type: r.headers.get('content-type'), len: +r.headers.get('content-length') }))`).catch((e) => ({ err: e.message }));
check('the test pattern is served as video/mp4 and is small', mp4.ok && /video\/mp4/.test(mp4.type || '') && mp4.len > 100000 && mp4.len < 600000, mp4);

// stop by pressing the sunk toolbar button: the last fragment is flushed, the relay is told, a toast says so
await evalJs(`document.getElementById('tv').click(); 1`); await sleep(700);
const after = await evalJs(`({ calls: window.__tvCalls.filter((c) => c.startsWith('DELETE')).length, note: document.getElementById('tvNote').hidden, live: document.getElementById('tvLive').hidden, on: document.getElementById('tv').classList.contains('on'), toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent, phase: window.__batrayTest.tvUiState().phase, startShown: !document.getElementById('tvStart').hidden })`);
check('pressing the sunk button stops the stream with a toast, deletes it on the relay, hides the notes and offers Start again', after.calls === 1 && after.note && after.live && !after.on && /TV stream stopped/.test(after.toast) && after.phase === 'off' && after.startShown, after);

// rebuild the stream from the uploads and let ffmpeg decode it
const dir = mkdtempSync(join(tmpdir(), 'batray-tv-'));
const all = await evalJs(`window.__tvUploads.map((u) => u.b64)`);
const bufs = all.map((b) => Buffer.from(b, 'base64'));
const file = join(dir, 'stream.mp4');
writeFileSync(file, Buffer.concat(bufs));
const ff = spawnSync(FFMPEG, ['-hide_banner', '-v', 'info', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' });
const ffout = String(ff.stdout || '') + String(ff.stderr || '');   // ffmpeg reports on stderr
let frames = -1;
const m = [...ffout.matchAll(/frame=\s*(\d+)/g)].pop();
frames = m ? +m[1] : -1;
const segs = ups.filter((u) => u.path.startsWith('seg/')).length;
check(`ffmpeg decodes the rebuilt stream (init + ${segs} segments) as VP9 video with about ${segs * 4} frames`, /Video: vp9/.test(ffout) && frames >= segs * 4 - 2, { frames, tail: ffout.split('\n').filter((l) => /Video|frame=|Error|error/.test(l)).slice(-4) });

// the TV picture itself at 1080p, saved for a look
const png = await evalJs(`window.__batrayTest.tvFrame(1920, 1080)`);
const out = process.env.TV_FRAME_PNG || join(dir, 'tv_frame_1080.png');
writeFileSync(out, Buffer.from(png.split(',')[1], 'base64'));
check('a 1080p TV frame renders (saved to ' + out + ')', png.length > 20000, png.length);

// D (owner's log 2026-12-02): the first Cast tap of a page load, with a library whose TV availability never flips
// (the phone said NOT_CONNECTED once and nothing more): the flow waits CAST_FLIP_WAIT_MS (4 s) for the flip, then asks
// for the picker anyway. 0.9.108 re-armed that 4 s wait on every 500 ms tick of the sheet, so it never ran out and
// every first tap ended in "no TV list within 20 s" with no picker.
await send('Page.navigate', { url: `${BASE}/batray/?test&castfirst=1` }); await sleep(2000);
await evalJs(`document.getElementById('demoBtn').click(); 1`); await sleep(2500);
await evalJs(`document.getElementById('tv').click(); 1`);
await evalJs(`window.__batrayTest.startTv({ res: '640x360', codecs: ['vp09.00.10.08'], fps: 2, segS: 2 })`);
const words = await evalJs(`({ step1: document.querySelector('[data-i18n=tvStep1]').textContent, step2: document.getElementById('tvStep2').textContent, step2Shown: !document.getElementById('tvLive').hidden, stat: document.getElementById('tvStat').textContent, title: document.getElementById('tv').title, bg: document.getElementById('tvBg').textContent })`);
check('starting the TV stream says it is step 1 of 2 and what step 2 is - it never claims the TV shows it yet (owner 2026-12-02)', /^Step 1: start the TV stream/.test(words.step1) && /^Step 2: tap Cast to TV/.test(words.step2) && words.step2Shown && /stream starting/.test(words.stat) && /^TV stream on/.test(words.title) && !/showing on TV/i.test(words.stat + words.title) && /about a minute after you leave/.test(words.bg), words);
await evalJs(`window.__castNoFlip = true; 1`); await evalJs(CAST_STUB);
await evalGesture(`document.getElementById('tvCast').click(); 1`);
const tap0 = Date.now();
let first = null;
for (let i = 0; i < 40 && !first; i++) { await sleep(250); const r = await evalJs(`window.__castReq`); if (r > 0) first = Date.now() - tap0; }
const firstLog = await evalJs(`window.__batrayTest.logLines().filter((l) => /cast: (tap ->|no TV list)/.test(l))`);
check('the first tap of a page load opens the picker about 4 s later although the TV list never flipped - not the 20 s timeout', first !== null && first >= 3500 && first < 6500 && firstLog.some((l) => /tap -> request \(events=\d+ flipped=false state=\w+ net=/.test(l)) && !firstLog.some((l) => /no TV list/.test(l)), { first, firstLog });
await sleep(1500);
const firstEnd = await evalJs(`({ loads: window.__castLoads.length, phase: window.__batrayTest.castFlow().phase })`);
check('...and that one tap goes on to send the stream to the TV', firstEnd.loads === 1 && (firstEnd.phase === 'waiting' || firstEnd.phase === 'buffering'), firstEnd);
await evalJs(`(() => { const c = [...document.querySelectorAll('#sheet [data-act]')].find((x) => x.dataset.act === 'cancel' || x.dataset.act === 'ok'); if (c) c.click(); return 1; })()`); await sleep(200);
await evalJs(`document.getElementById('tv').click(); 1`); await sleep(700);

const errors = events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
check('no page exceptions', errors.length === 0, errors);
console.log(fails ? `batray tv test: ${fails} FAILED` : 'batray tv test ok');
process.exit(fails ? 1 : 0);
