// Bluetooth GNSS live viewer by ClearEvo.com - the page's shell: one socket loop per phone, the map, the tabs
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
// callbacks only set a Flag or push a Channel. Decisions are viewer-logic.js; the words and the sky drawing are the
// app's own modules (view-text.js, sky-logic.js copies). The relay is BatRay's (the same API path and protocol).
import { importKey, sigDecision } from './live-logic.js';
import { Flag, Channel, sleep, select, isAbort, every } from './sync.js';
import { viewerState, devicesFromHref, hrefFor, addDevice, removeDevice, selectDevice, deviceOf, takeEnvelope, deviceStatus, statusText, phoneName, mapPoints, boundsOf, tabModel, openB64 } from './viewer-logic.js';
import { fixed, glance, hemi, mockLineText, sendTitle } from './view-text.js';
import { bars, skyPoint, sysName, mapStyle, DEFAULT_MAP } from './sky-logic.js';

const API = '/batray/api';
const OPEN_MS = 10000, RETRY_MS = 4000, TICK_MS = 2000;
const SVGNS = 'http://www.w3.org/2000/svg';
const R = 100, CN0_MAX = 55;
const $ = (id) => document.getElementById(id);
const vs = viewerState();
const loops = new Map(); // phone id -> AbortController of its loop
const page = new AbortController();
let map = null;
const markers = new Map(); // phone id -> { m: maplibregl.Marker, label: HTMLElement }
let fitted = false;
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
  let lastMsg = Date.now(), lastPing = Date.now();
  for (;;) {
    const r = await select(signal, { msg: (s) => sock.msgs.ready({ signal: s }), closed: (s) => sock.closed.wait(true, { signal: s }), tick: (s) => sleep(TICK_MS, s) });
    if (r.key === 'closed') return `closed ${sock.code}`;
    const now = Date.now();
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
  const tabs = tabModel(vs, now);
  box.replaceChildren(...tabs.map((t) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = `tab ${t.kind}${t.selected ? ' sel' : ''}`; b.dataset.id = t.id;
    b.setAttribute('aria-pressed', String(t.selected));
    b.textContent = t.label;
    return b;
  }));
  $('remove').hidden = vs.selected === null;
}

function renderSky(sats) {
  const g = $('skysats');
  const kids = [];
  for (const s of sats) {
    const p = s && skyPoint(s.el, s.az, R);
    if (!p) continue;
    const c = document.createElementNS(SVGNS, 'circle');
    c.setAttribute('cx', String(p.x)); c.setAttribute('cy', String(p.y)); c.setAttribute('r', '4');
    c.setAttribute('class', `sat ${s.used ? 'used' : 'free'}`);
    const t = document.createElementNS(SVGNS, 'title'); t.textContent = `${sysName(s.sys)} ${s.prn}`; c.append(t);
    kids.push(c);
  }
  g.replaceChildren(...kids);
}

function renderBars(sats) {
  const rows = bars(sats).map((b) => {
    const row = document.createElement('div'); row.className = `bar${b.used ? ' used' : ''}`;
    const l = document.createElement('span'); l.textContent = b.label;
    const m = document.createElement('span'); m.className = 'm';
    const f = document.createElement('span'); f.className = 'f'; f.style.width = `${Math.max(0, Math.min(100, (b.cn0 / CN0_MAX) * 100))}%`; m.append(f);
    const v = document.createElement('span'); v.className = 'v'; v.textContent = String(Math.round(b.cn0));
    row.append(l, m, v);
    return row;
  });
  $('bars').replaceChildren(...rows);
}

function renderGlance(view) {
  const box = $('glance');
  box.replaceChildren(...glance(view).map(([label, value, unit, liveTile]) => {
    const t = document.createElement('div'); t.className = `tile${liveTile ? '' : ' old'}`;
    const a = document.createElement('div'); a.className = 'tl'; a.textContent = label;
    const b = document.createElement('div'); b.className = 'tv'; b.textContent = value + (unit ? ` ${unit}` : '');
    t.append(a, b);
    return t;
  }));
}

function renderPhone(now) {
  const dev = vs.selected === null ? null : deviceOf(vs, vs.selected);
  $('phone').hidden = !dev;
  $('empty').hidden = !!dev;
  if (!dev) return;
  const [kind, age] = deviceStatus(dev, now);
  setText($('pname'), phoneName(dev));
  setText($('pstatus'), statusText(kind, age) + (dev.sig === false ? ' - relay not reached, trying again' : ''));
  $('phone').classList.toggle('old', kind !== 'live');
  const v = dev.view;
  $('pview').hidden = !v;
  if (!v) return;
  setText($('headline'), (v.demo === true ? 'DEMO - positions from a recorded file. ' : '') + sendTitle(v.send && v.send.state));
  setText($('mockline'), mockLineText(v.mock_line));
  renderGlance(v);
  const p = v.params && typeof v.params === 'object' ? v.params : {};
  const [la, lh] = hemi(p.lat, 90, 'N', 'S'), [lo, oh] = hemi(p.lon, 180, 'E', 'W');
  setText($('lat'), `${la} ${lh}`); setText($('lon'), `${lo} ${oh}`);
  setText($('trip'), `Trip ${fixed(v.trip && v.trip.distance_m, 0)} m`);
  const sats = v.sats && Array.isArray(v.sats.list) ? v.sats.list : [];
  renderSky(sats); renderBars(sats);
  const used = sats.filter((x) => x && x.used === true).length;
  setText($('satline'), sats.length === 0 ? 'No satellites.' : `${used} of ${sats.length} satellites used.`);
}

function renderMap(now) {
  const pts = mapPoints(vs, now);
  setText($('mapnote'), pts.length ? '' : 'No position from any phone yet.');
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
    mk.m.getElement().classList.toggle('sel', p.id === vs.selected);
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
  setText($('addnote'), r.ok ? '' : r.why === 'already' ? 'That phone is already here.' : r.why === 'full' ? 'At most 8 phones on one page.' : 'That is not a share link (it needs ?view= and #k=).');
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
  renderAll();
  const p = mapPoints(vs, Date.now()).find((x) => x.id === vs.selected);
  if (p && map) map.easeTo({ center: [p.lon, p.lat] });
}
function onRemove() {
  if (vs.selected === null) return;
  const id = vs.selected;
  stopLoop(id); removeDevice(vs, id);
  keepAddress(); renderAll();
}

function makeMap() {
  if (typeof maplibregl === 'undefined' || params.has('nomap')) { setText($('mapnote'), 'Map not available here.'); return; }
  try {
    map = new maplibregl.Map({ container: 'map', style: mapStyle(DEFAULT_MAP), center: [0, 20], zoom: 1, attributionControl: { compact: true } });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
    map.on('error', () => {});                                     // a tile or style that did not load: the pins stay
  } catch { map = null; setText($('mapnote'), 'Map needs WebGL - not available in this browser.'); }
}

function main() {
  $('add').addEventListener('click', onAdd);
  $('addlink').addEventListener('keydown', (e) => { if (e.key === 'Enter') onAdd(); });
  $('tabs').addEventListener('click', onTab);
  $('remove').addEventListener('click', onRemove);
  for (const d of devicesFromHref(location.href)) addDevice(vs, `https://x/?view=${d.room}#k=${d.key}`);
  makeMap();
  for (const d of vs.devices) startLoop(d);
  renderAll();
  void every(1000, renderAll, { signal: page.signal, onError: () => {} });   // ages on screen move with the clock
}
main();
