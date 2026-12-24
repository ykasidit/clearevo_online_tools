// Bluetooth GNSS live viewer by ClearEvo.com - the viewer's pure logic: the phones on the page, their links, what a
// message means, freshness, the map's points (tested)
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
// The phone (Bluetooth GNSS, share_sender.java) seals its view state with the engine's share module in BatRay's
// format (live-logic.js: AES-GCM, the key in the link's # part) and sends it to the relay room as slot "data0", kind
// "gnss"; its name rides in the "hello". One page can watch several phones: the first is the address's ?view= and
// #k=, every other one rides in the # part too (#k=<key>&d=<room>.<key>~<room>.<key>), so the page's own address
// opens all of them and still never sends a key to a server. One plain state object, pure decisions; app.js acts.
import { FRESH_MS, decrypt, encrypt, parseShare, validKey, validRoom } from './live-logic.js';
import { pathState, pathStep, pathWhole } from './app/viewer-logic.js';

export const DEVICES_MAX = 8;
export const NAME_MAX = 40;
export const VIEW_PATH = '/btgnss/';

/** One phone on the page. */
export function deviceState(room, key) {
  return { id: room, room, key, name: '', view: null, at: null, stopped: false, sig: null, serverLive: null, error: null, received: 0, path: pathState(), track: null, paths: 0, clock: null, got: 0, openAt: null, live: { askedAt: /** @type {number|null} */ (null), wantAt: 0 } };
}
export function viewerState() { return { devices: [], selected: null }; }

/** The phones an address names: the one in ?view= and #k=, then the #d= list. Bad entries are skipped. */
export function devicesFromHref(href) {
  const out = [];
  const first = parseShare(href);
  if (first) out.push(first);
  let u;
  try { u = new URL(href); } catch { return out; }
  const d = new URLSearchParams(u.hash.replace(/^#/, '')).get('d');
  if (d) for (const part of d.split('~')) {
    const [room, key] = part.split('.');
    if (validRoom(room) && validKey(key) && !out.some((x) => x.room === room) && out.length < DEVICES_MAX) out.push({ room, key });
  }
  return out;
}

/** The page's address for these phones (the first in ?view= and #k=, the rest in #d=). */
export function hrefFor(origin, devices) {
  if (!devices.length) return `${origin}${VIEW_PATH}`;
  const [a, ...rest] = devices;
  const d = rest.length ? `&d=${rest.map((x) => `${x.room}.${x.key}`).join('~')}` : '';
  return `${origin}${VIEW_PATH}?view=${a.room}#k=${a.key}${d}`;
}

/** Add the phone of a pasted share link: { ok, id } or { ok: false, why: 'bad' | 'already' | 'full' }. */
export function addDevice(vs, href) {
  const s = parseShare(typeof href === 'string' ? href.trim() : '');
  if (!s) return { ok: false, why: 'bad' };
  if (vs.devices.some((d) => d.room === s.room)) return { ok: false, why: 'already', id: s.room };
  if (vs.devices.length >= DEVICES_MAX) return { ok: false, why: 'full' };
  vs.devices.push(deviceState(s.room, s.key));
  if (vs.selected === null) vs.selected = s.room;
  return { ok: true, id: s.room };
}
export function removeDevice(vs, id) {
  const i = vs.devices.findIndex((d) => d.id === id);
  if (i < 0) return false;
  vs.devices.splice(i, 1);
  if (vs.selected === id || (vs.selected === ALL && vs.devices.length < 2)) vs.selected = vs.devices.length ? vs.devices[0].id : null;
  return true;
}
/** ALL: the map of every phone (only with more than one). */
export const ALL = '*';
export function selectDevice(vs, id) { if ((id === ALL && vs.devices.length > 1) || vs.devices.some((d) => d.id === id)) vs.selected = id; return vs.selected; }
export const deviceOf = (vs, id) => vs.devices.find((d) => d.id === id) || null;

const cleanName = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '');

const LATE_MS = 2000, STEADY_MS = 120000;
/** When a state was true, by this device's clock. States can wait: in a tab the browser froze, or on a weak link after a
 *  tunnel (then they come one a second, all equally late). The phone's own time (t) says how old each is; the two clocks
 *  differ by some amount, taken from the quickest message so far. It is taken anew when a clock was set: this device's or
 *  the phone's went back, or every state has been equally "late" for two minutes. */
export function sentAt(dev, t, now, agoMs) {
  const at = now - (typeof agoMs === 'number' && agoMs > 0 ? agoMs : 0);
  if (!Number.isFinite(t)) return at;
  const c = dev.clock, off = at - t;
  if (c === null || t <= c.t || now < c.now) { dev.clock = { off, t, now, late: null }; return at; }
  let o = Math.min(c.off, off), late = null;
  if (off - o > LATE_MS) {
    late = c.late !== null && Math.abs(c.late.by - (off - o)) < LATE_MS ? c.late : { by: off - o, since: now };
    if (now - late.since > STEADY_MS) { o = off; late = null; }
  }
  dev.clock = { off: o, t, now, late };
  return t + o;
}

/** One opened envelope from the phone's room. agoMs: the relay's age of a retained message, null for a live one.
 *  Returns what it was: 'view' | 'track' | 'stopped' | 'hello' | 'ignored'. */
export function takeEnvelope(dev, env, now, agoMs = null) {
  if (!env || typeof env !== 'object' || typeof env.k !== 'string') return 'ignored';
  if (env.k === 'hello') {
    const n = cleanName(env.v && env.v.channel);
    if (n) dev.name = n;
    return 'hello';
  }
  if (env.k === 'track') {                                       // the path driven so far
    if (!pathWhole(dev.path, env.v)) return 'ignored';
    dev.track = dev.path.rows; dev.paths++;
    return 'track';
  }
  if (env.k === 'live') return env.v && typeof env.v === 'object' && Array.isArray(env.v.rows) ? 'live' : 'ignored';   // lines of its Live data: the frame's
  if (env.k !== 'gnss') return 'ignored';                       // a BatRay room's kinds (data, packs...) are not a phone's
  if (now < dev.got) dev.at = null;                              // this device's clock was set back: its old times say nothing
  dev.got = now;
  const at = sentAt(dev, env.t, now, agoMs);
  if (dev.at !== null && at < dev.at) return 'ignored';         // an older retained copy after a newer live one
  const n = cleanName(env.p && env.p.name);
  if (n) dev.name = n;
  if (env.v === null) { dev.stopped = true; dev.view = null; dev.path = pathState(); dev.track = null; dev.at = at; dev.received++; return 'stopped'; }
  if (!env.v || typeof env.v !== 'object' || env.v.view_v !== 1) return 'ignored';
  pathStep(dev.path, env.v.track);
  dev.track = dev.path.rows.length ? dev.path.rows : null;       // a new frame (another tab, and back) gets the whole of it
  dev.view = env.v; dev.stopped = false; dev.at = at; dev.received++;
  return 'view';
}

/** The phone sends its live data for 30 s after it was asked (share_logic.java LIVE_HOLD_MS): asked again well inside that. */
export const LIVE_ASK_MS = 20000;
/** Live data is not looked at any more once the screen did not ask for this long. */
export const LIVE_IDLE_MS = 5000;
/** The screen shows live data now: the word for the phone (the relay's log-req nonce; live0 = just opened: the newest lines
 *  at once), or null while it was asked lately. */
export function liveAsk(dev, now) {
  const l = dev.live, idle = Math.abs(now - l.wantAt) > LIVE_IDLE_MS;
  l.wantAt = now;
  if (l.askedAt !== null && !idle && Math.abs(now - l.askedAt) < LIVE_ASK_MS) return null;
  const word = l.askedAt === null || idle ? 'live0' : 'live';
  l.askedAt = now;
  return word;
}

/** A view state is this moment's for FRESH_MS (live-logic.js: the phone sends at least every 10 s). */
export function deviceFresh(dev, now, freshMs = FRESH_MS) { return dev.at !== null && !dev.stopped && Math.abs(now - dev.at) < freshMs; }

/** The line for a phone: [kind, ageS]: kind = waiting | live | old | stopped | nokey. */
export function deviceStatus(dev, now) {
  if (dev.error === 'decrypt') return ['nokey', null];
  if (dev.stopped) return ['stopped', dev.at === null ? null : Math.max(0, Math.round((now - dev.at) / 1000))];
  if (dev.view === null) return ['waiting', null];
  const age = Math.max(0, Math.round((now - dev.at) / 1000));
  return [deviceFresh(dev, now) ? 'live' : 'old', age];
}
const STATUS_TEXT = { waiting: 'Waiting for the phone', live: 'Live', stopped: 'Sharing stopped', nokey: 'Cannot read: wrong key' };
/** The status as [English, args] for viewer-text-logic.js vt(). */
export function statusWords(kind, ageS) {
  if (kind !== 'old') return [STATUS_TEXT[kind] || STATUS_TEXT.waiting, {}];
  const s = typeof ageS === 'number' ? ageS : 0;
  if (s >= 3600) return ['Last seen {h} h {m} min ago', { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) }];
  return s >= 120 ? ['Last seen {m} min ago', { m: Math.floor(s / 60) }] : ['Last seen {s} s ago', { s }];
}

/** What stands in the page for this phone: 'screen' (the app's screen in the frame) or the English of a note. */
export function panelOf(dev, now) {
  if (!dev) return 'No phone yet: open a share link from the Bluetooth GNSS app, or paste one below.';
  const [kind] = deviceStatus(dev, now);
  if (kind === 'nokey') return 'The key in this link does not match what the phone sends. Ask for the full link, with the part after the #.';
  if (kind === 'stopped') return 'The phone stopped sharing. If it starts again with the same link, it appears here.';
  if (kind === 'waiting') return 'Nothing has arrived from this phone yet. It appears here as soon as it shares.';
  if (!dev.view.x || dev.view.x.link !== 'idle') return 'screen';
  return kind === 'old' ? 'When it was last seen, this phone was not connected to a receiver.' : 'The phone is sharing, but it is not connected to a receiver now.';
}

export const EMPTY_MS = 3000, DRAW_MS = 30000;
/** Not known yet what this phone does: the room's socket is not open, or opened so lately that what the relay keeps of
 *  the phone may still come. Until then the page says "Opening", never that nothing has arrived. */
export function isOpening(dev, now) {
  return deviceStatus(dev, now)[0] === 'waiting' && (dev.openAt === null || Math.abs(now - dev.openAt) < EMPTY_MS);
}

/** The view state for the app's screen. Once nothing new arrives (the phone lost its network) no value is this moment's:
 *  the screen then draws them as last known, as it does over a silent receiver, and claims nothing about "sending". */
export function shownView(dev, now) {
  const v = dev.view;
  if (!v || deviceFresh(dev, now)) return v;
  const age = Math.max(0, (now - dev.at) / 1000);
  const sats = v.sats && typeof v.sats === 'object' ? { ...v.sats, stale: true } : v.sats;
  const params = { ...v.params, rx_rate_hz: null, rx_bytes_per_s: null };   // rates of data that no longer comes
  return { ...v, params, position_live: false, held_kmh: 0, mock_line: { kind: 'none' }, sats, send: { state: 'waiting', age_s: age, live: false, values_live: false, fix_word_live: false, pvt_off: '' } };
}

/** Whose screen the frame shows: the phone and its session's receiver or replay. The app's screen reads those once per
 *  session, so another one gets a new frame. */
export function screenId(dev) {
  const x = (dev.view && dev.view.x) || {};
  return JSON.stringify([dev.id, x.source, x.name, x.demo]);
}

const whoseOf = (id) => (id === null ? [null] : JSON.parse(id));
/** A frame given state a can go on with state b: nobody's state yet, the same session, or the same one whose receiver
 *  or source was not known when it began (the app's screen asks again: app/viewer-logic.js 'session'). */
export function sameScreen(a, b) {
  if (a === null || a === b) return true;
  const [dev, source, name, demo] = whoseOf(a), [dev2, source2, name2, demo2] = whoseOf(b);
  return dev === dev2 && (!source || source === source2) && (!name || name === name2) && (!source || !name || demo === demo2);
}
/** What to do with the newest frame f ({ whose, drawn, at: when it got its first state } or null) for this phone (null =
 *  none, or all on a map): 'off' (a note stands there), 'keep', or 'new' (another session, or one that never drew). */
export function frameStep(f, dev, now) {
  if (!dev || (!isOpening(dev, now) && panelOf(dev, now) !== 'screen')) return 'off';
  if (f === null) return 'new';
  if (dev.view === null) return f.whose === null || whoseOf(f.whose)[0] === dev.id ? 'keep' : 'new';
  if (!sameScreen(f.whose, screenId(dev))) return 'new';
  return f.whose === null || f.drawn || Math.abs(now - f.at) < DRAW_MS ? 'keep' : 'new';
}
/** The screen that stands there stays until the new one is drawn: only over a change of session of the same phone. */
export const staysBehind = (f, dev) => f !== null && f.drawn && f.whose !== null && whoseOf(f.whose)[0] === dev.id;

const isDemo = (dev) => !!(dev.view && dev.view.x && dev.view.x.demo);
/** The name on the strip and the map ('' = none yet); a replayed file (x.demo) is never shown as a real phone. */
export function phoneName(dev) { return isDemo(dev) ? `DEMO: ${dev.name || 'Bluetooth GNSS'}` : dev.name; }

/** A phone's map point from its view state (pos.marker = [lat, lon], the marker the phone's map shows). */
export function pointOf(dev, now) {
  const m = dev.view && dev.view.pos && Array.isArray(dev.view.pos.marker) ? dev.view.pos.marker : null;
  if (!m || !Number.isFinite(m[0]) || !Number.isFinite(m[1]) || Math.abs(m[0]) > 90 || Math.abs(m[1]) > 180) return null;
  return { id: dev.id, name: phoneName(dev) || 'Phone', lat: m[0], lon: m[1], live: deviceFresh(dev, now) && dev.view.position_live === true };
}
export function mapPoints(vs, now) { return vs.devices.map((d) => pointOf(d, now)).filter(Boolean); }

/** The box around every point, for the first view of the map; null with none. A single point gets a small box. */
export function boundsOf(points) {
  if (!points.length) return null;
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of points) { w = Math.min(w, p.lon); e = Math.max(e, p.lon); s = Math.min(s, p.lat); n = Math.max(n, p.lat); }
  const pad = 0.002;
  return [[w - pad, s - pad], [e + pad, n + pad]];
}

/** The tabs: one per phone with its name ('' = the page numbers it, n), the selected one marked. */
export function tabModel(vs, now) {
  return vs.devices.map((d, i) => ({ id: d.id, label: phoneName(d), n: i + 1, selected: d.id === vs.selected, kind: deviceStatus(d, now)[0] }));
}

// ---- the socket's base64 (btoa / atob) around live-logic.js's encrypt / decrypt ----
export function unb64(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4 !== 0) throw new Error('bad base64');
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
export function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
/** The envelope in a socket message's b, or a throw (wrong key, cut, changed). */
export async function openB64(key, s) { return decrypt(key, unb64(s)); }
/** For tests and the fake publisher: seal an envelope as the phone does. */
export async function sealB64(key, env) { return b64(await encrypt(key, env)); }
