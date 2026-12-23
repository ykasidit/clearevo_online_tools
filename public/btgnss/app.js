// Bluetooth GNSS live viewer by ClearEvo.com - the page's shell: one socket loop per phone, the frame with the app's screen, the tabs, the map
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
// Each phone is one loop (deviceRun, supervised): open the room's viewer socket, serve it (a message, a close, a 2 s
// tick; a ping every 10 s, dead after 30 s of silence: live-logic.js sigDecision), wait 4 s, again. The socket's
// callbacks only set a Flag or push a Channel. Decisions are viewer-logic.js. What the phone shows is drawn by the app's
// own screen (app/, tool/sync_btgnss_app.sh) in a frame: this page opens the sealed messages and posts each state to it
// (app/viewer-bridge.js answers there as Java does on the phone); the key stays here. The relay is BatRay's (the same API path and protocol).
import { importKey, sigDecision } from './live-logic.js';
import { Flag, Channel, sleep, select, isAbort, every } from './sync.js';
import { ALL, viewerState, devicesFromHref, hrefFor, addDevice, removeDevice, selectDevice, deviceOf, takeEnvelope, deviceStatus, deviceFresh, statusWords, panelOf, shownView, screenId, phoneName, mapPoints, boundsOf, tabModel, openB64 } from './viewer-logic.js';
import { vt } from './viewer-text-logic.js';
import { mapStyle, DEFAULT_MAP } from './app/sky-logic.js';

const API = '/batray/api';
const OPEN_MS = 10000, RETRY_MS = 4000, TICK_MS = 2000;
const JA = /^ja\b/i.test((navigator.languages && navigator.languages[0]) || navigator.language || '');
const T = (en, args) => vt(JA, en, args);
const $ = (id) => document.getElementById(id);
const vs = viewerState();
const loops = new Map(); // phone id -> AbortController of its loop
const page = new AbortController();
let map = null;
const markers = new Map(); // phone id -> { m: maplibregl.Marker, label: HTMLElement }
let fitted = false;
const scr = { id: null, n: 0, ready: false, sent: null, paths: -1 };   // the frame: whose screen, what it was last given
const params = new URLSearchParams(location.search);
const TEST = params.has('test');

const log = (s) => { if (TEST) console.log(s); };           // nothing is uploaded; a test reads it

/** One socket as the loop sees it: the callbacks set two flags and push one channel, nothing else. */
class Sock {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.msgs = new Channel(); this.opened = new Flag(false); this.closed = new Flag(false); this.code = null;
    this.ws.onopen = () => this.opened.set(true);
    this.ws.onmessage = (e) => this.msgs.push(e.data);
    this.ws.onclose = (e) => { this.code = e.code; this.closed.set(true); };
    this.ws.onerror = () => {};                                 // the close that follows says it
  }
  send(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  close() { try { this.ws.close(1000, 'bye'); } catch { /* closing */ } }
}

const wsUrl = (room) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${API}/room/${room}/ws?role=view`;

/** One message from the phone's room. */
async function onMsg(dev, key, raw) {
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  if (!m || typeof m !== 'object') return;
  if (m.type === 'status') { dev.serverLive = !!m.live; return; }
  if (m.type !== 'd' || typeof m.b !== 'string') return;
  let env;
  try { env = await openB64(key, m.b); } catch { env = null; }
  if (loops.get(dev.id) === undefined) return;                  // the phone was removed while it was opened
  if (env === null) { dev.error = 'decrypt'; renderAll(); return; }
  dev.error = null;
  takeEnvelope(dev, env, Date.now(), typeof m.ago === 'number' ? m.ago : null);
  renderAll();
}

/** Serve an open socket until it dies; why it ended. */
async function serve(dev, key, sock, signal) {
  let lastMsg = performance.now(), lastPing = lastMsg;             // not the clock a person sets
  for (;;) {
    const r = await select(signal, { msg: (s) => sock.msgs.ready({ signal: s }), closed: (s) => sock.closed.wait(true, { signal: s }), tick: (s) => sleep(TICK_MS, s) });
    if (r.key === 'closed') return `closed ${sock.code}`;
    const now = performance.now();
    if (r.key === 'msg') {
      lastMsg = now;
      const raw = sock.msgs.take();
      if (raw !== '{"type":"pong"}') await onMsg(dev, key, raw);
      continue;
    }
    const d = sigDecision({ lastMsgAt: lastMsg, lastPingAt: lastPing, now });
    if (d.action === 'reopen') { sock.close(); return 'dead'; }
    if (d.action === 'ping') { lastPing = now; sock.send({ type: 'ping' }); }
    renderAll();                                                 // ages move on
  }
}

/** The phone's loop: open, serve, wait, again. */
async function deviceRun(dev, signal) {
  const key = await importKey(dev.key);
  for (;;) {
    const sock = new Sock(wsUrl(dev.room));
    let r;
    try { r = await select(signal, { open: (s) => sock.opened.wait(true, { signal: s }), closed: (s) => sock.closed.wait(true, { signal: s }), late: (s) => sleep(OPEN_MS, s) }); }
    catch (e) { sock.close(); throw e; }
    if (signal.aborted) { sock.close(); return; }
    if (r.key === 'open') {
      dev.sig = true; renderAll();
      log(`viewer: socket open (${dev.id.slice(0, 4)})`);
      try { log(`viewer: socket ${await serve(dev, key, sock, signal)}`); } finally { sock.close(); }
    } else sock.close();
    if (signal.aborted) return;
    dev.sig = false; renderAll();
    await sleep(RETRY_MS, signal);
  }
}

/** A throw that is not the stop starts the loop again after the wait (a page open for days). */
async function supervise(dev, signal) {
  for (;;) {
    try { await deviceRun(dev, signal); return; }
    catch (e) {
      if (isAbort(e) || signal.aborted) return;
      log(`viewer: loop failed (${e && e.message}) - again`);
      try { await sleep(RETRY_MS, signal); } catch { return; }
    }
  }
}

function startLoop(dev) {
  if (loops.has(dev.id)) return;
  const ac = new AbortController();
  loops.set(dev.id, ac);
  void supervise(dev, ac.signal);
}
function stopLoop(id) { const ac = loops.get(id); if (ac) ac.abort(); loops.delete(id); }

// ---- painting ----

function setText(el, t) { if (el && el.textContent !== t) el.textContent = t; }

function renderTabs(now) {
  const box = $('tabs');
  const tabs = tabModel(vs, now).map((t) => ({ ...t, label: t.label || T('Phone {n}', { n: t.n }) }));
  box.hidden = tabs.length < 2;
  if (tabs.length > 1) tabs.push({ id: ALL, label: T('All on a map'), n: 0, selected: vs.selected === ALL, kind: '' });
  const have = [...box.children];                               // the same node while it is the same phone: a tap spans a paint
  tabs.forEach((t, i) => {
    let b = have[i];
    if (!b) {
      b = document.createElement('button'); b.setAttribute('type', 'button');
      const dot = document.createElement('span'); dot.className = 'dot'; b.append(dot, document.createElement('span')); box.append(b);
    }
    b.className = `tab ${t.kind}${t.selected ? ' sel' : ''}`; b.setAttribute('data-id', t.id); b.setAttribute('aria-pressed', String(t.selected));
    b.firstElementChild.toggleAttribute('hidden', t.id === ALL);
    setText(b.lastElementChild, t.label);
  });
  for (const b of have.slice(tabs.length)) b.remove();
}

/** The app's screen for the selected phone: a new frame per phone, given each state as it comes (and once more when it
 *  stops being this moment's). */
function renderScreen(dev, now) {
  const f = /** @type {HTMLIFrameElement} */ ($('screen'));
  const on = !!dev && panelOf(dev, now) === 'screen';
  f.hidden = !on;
  if (!on) {                                                    // stopped, no receiver, all on a map: the next one is a new screen
    if (scr.id !== null) { scr.id = null; scr.ready = false; f.contentWindow.location.replace('about:blank'); }
    return;
  }
  const id = screenId(dev);
  if (scr.id !== id) {
    scr.id = id; scr.ready = false; scr.sent = null; scr.paths = -1; scr.n++;
    f.contentWindow.location.replace(new URL(`app/?n=${scr.n}`, location.href).href);   // replace: the browser's Back leaves the page, never an old frame
    return;
  }
  if (!scr.ready) return;
  const key = `${dev.received} ${deviceFresh(dev, now)}`;
  if (scr.sent !== key) { scr.sent = key; f.contentWindow.postMessage({ k: 'shared', v: shownView(dev, now) }, location.origin); }
  if (dev.track && scr.paths !== dev.paths) { scr.paths = dev.paths; f.contentWindow.postMessage({ k: 'shared_track', rows: dev.track }, location.origin); }
  f.classList.toggle('old', !deviceFresh(dev, now));
}

function renderPhone(now) {
  const all = vs.selected === ALL;
  const dev = vs.selected === null || all ? null : deviceOf(vs, vs.selected);
  const panel = all ? '' : panelOf(dev, now);
  $('panel').hidden = all || panel === 'screen';
  setText($('panel'), panel === 'screen' ? '' : T(panel));
  $('map').hidden = !all || !map;
  $('remove').hidden = !dev;
  setText($('pname'), all ? T('Phones') : dev ? phoneName(dev) || T('Phone') : 'Bluetooth GNSS');
  $('pstatus').hidden = !dev;
  if (dev) {
    const [kind, age] = deviceStatus(dev, now);
    const [en, args] = statusWords(kind, age);
    setText($('pstatus'), T(en, args) + (dev.sig === false ? ` - ${T('relay not reached, trying again')}` : ''));
    $('pstatus').className = kind === 'live' ? 'live' : '';
    const look = dev.view && dev.view.x && dev.view.x.look;
    document.documentElement.dataset.theme = look && look.app_theme === 'light' ? 'light' : 'navy';
  }
  renderScreen(dev, now);
}

function renderMap(now) {
  $('mapnote').hidden = true;
  if (vs.selected !== ALL) return;                              // made when it is first asked for: one phone has the app's own map
  if (!map) makeMap();
  $('map').hidden = !map;
  const pts = mapPoints(vs, now);
  setText($('mapnote'), !map ? T('The map is not available in this browser.') : pts.length ? '' : T('No position from any phone yet.'));
  $('mapnote').hidden = !!map && pts.length > 0;
  if (!map) return;
  for (const [id, mk] of markers) if (!pts.some((p) => p.id === id)) { mk.m.remove(); markers.delete(id); }
  for (const p of pts) {
    let mk = markers.get(p.id);
    if (!mk) {
      const el = document.createElement('div'); el.className = 'pin';
      const label = document.createElement('span'); el.append(label);
      mk = { m: new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(map), label };
      markers.set(p.id, mk);
    }
    mk.m.setLngLat([p.lon, p.lat]);
    setText(mk.label, p.name);
    mk.m.getElement().classList.toggle('old', !p.live);
  }
  if (!fitted && pts.length) {
    const b = boundsOf(pts);
    try { map.fitBounds(b, { padding: 60, maxZoom: 16, duration: 0 }); fitted = true; } catch { /* a map being made */ }
  }
}

function renderAll() {
  const now = Date.now();
  renderTabs(now); renderPhone(now);
  try { renderMap(now); } catch { /* a map that lost its context: the next paint tries again */ }
  /** @type {any} */ (window).__btgnssView = { devices: vs.devices.map((d) => ({ id: d.id, name: d.name, at: d.at, stopped: d.stopped, sig: d.sig, error: d.error, received: d.received })), selected: vs.selected };
}

function keepAddress() {
  history.replaceState(null, '', hrefFor(location.origin, vs.devices));
}

// ---- the person's actions ----

function onAdd() {
  const inp = /** @type {HTMLInputElement} */ ($('addlink'));
  const r = addDevice(vs, inp.value);
  setText($('addnote'), r.ok ? '' : T(r.why === 'already' ? 'That phone is already here.' : r.why === 'full' ? 'At most 8 phones on one page.' : 'That is not a share link (it needs ?view= and #k=).'));
  if (!r.ok) return;
  inp.value = '';
  selectDevice(vs, r.id);
  startLoop(deviceOf(vs, r.id));
  fitted = false;
  keepAddress(); renderAll();
}
function onTab(ev) {
  const b = ev.target instanceof Element ? ev.target.closest('button.tab') : null;
  if (!b) return;
  selectDevice(vs, b.getAttribute('data-id'));
  fitted = false;
  renderAll();
}
function onRemove() {
  if (vs.selected === null || vs.selected === ALL) return;
  const id = vs.selected;
  stopLoop(id); removeDevice(vs, id);
  keepAddress(); renderAll();
}

function onMore() {
  const open = $('more').hidden;
  $('more').hidden = !open;
  $('morebtn').setAttribute('aria-expanded', String(open));
}

/** The frame says its screen is up (app/viewer-bridge.js): it gets the state at the next paint. */
function onFrame(ev) {
  const f = /** @type {HTMLIFrameElement} */ ($('screen'));
  if (ev.source !== f.contentWindow || ev.origin !== location.origin || !ev.data || ev.data.k !== 'viewer_ready') return;
  scr.ready = true; scr.sent = null; scr.paths = -1;
  renderAll();
}

function makeMap() {
  if (typeof maplibregl === 'undefined' || params.has('nomap')) return;
  $('map').hidden = false;                                         // it takes its box's size
  try {
    map = new maplibregl.Map({ container: 'map', style: mapStyle(DEFAULT_MAP), center: [0, 20], zoom: 1, attributionControl: { compact: true } });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
    map.on('error', () => {});                                     // a tile or style that did not load: the pins stay
  } catch { map = null; }
}

function staticWords() {
  document.documentElement.lang = JA ? 'ja' : 'en';
  setText($('morebtn'), T('More'));
  setText($('addlabel'), T('Add another phone: paste its full share link'));
  setText($('add'), T('Add'));
  setText($('remove'), T('Remove this phone'));
  setText($('about'), T('You see the screen of the sharing phone; nothing here changes anything on it. End-to-end encrypted: the key is in this page\'s address after the #, which the browser never sends to a server, so the relay cannot read what it passes on.'));
  $('tabs').setAttribute('aria-label', T('Phones'));
  $('screen').setAttribute('title', T('The screen of the sharing phone'));
}

function main() {
  staticWords();
  window.addEventListener('message', onFrame);
  $('morebtn').addEventListener('click', onMore);
  $('add').addEventListener('click', onAdd);
  $('addlink').addEventListener('keydown', (e) => { if (e.key === 'Enter') onAdd(); });
  $('tabs').addEventListener('click', onTab);
  $('remove').addEventListener('click', onRemove);
  for (const d of devicesFromHref(location.href)) addDevice(vs, `https://x/?view=${d.room}#k=${d.key}`);
  if (!vs.devices.length) onMore();                              // nothing to watch yet: the field to paste a link into
  for (const d of vs.devices) startLoop(d);
  renderAll();
  void every(1000, renderAll, { signal: page.signal, onError: () => {} });   // ages on screen move with the clock
}
main();
