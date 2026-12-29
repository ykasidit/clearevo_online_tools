// BatRay by ClearEvo.com - JK BMS BLE protocol and frame decoder (pure, tested)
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
// Error / alarm bit labels for the JK02 bitmask (16 bits on 24S, 32 on 32S),
// as decoded by the JK app and documented by the esphome-jk-bms project.
// Shown next to the raw hex so nothing is lost if a label is off.
export const ERROR_BITS = [
  'Wire resistance', 'MOSFET overtemperature', 'Cell count is not equal to settings', '',
  'Battery is fully charged', 'Battery pack overvoltage', 'Charge overcurrent', 'Charge short circuit',
  'Charge overtemperature', 'Charge undertemperature', 'Coprocessor communication error', 'Cell undervoltage',
  'Battery pack undervoltage', 'Discharge overcurrent', 'Discharge short circuit', 'Discharge overtemperature',
  'Charging MOSFET abnormal', 'Discharging MOSFET abnormal', 'GPS disconnected', 'Modify password in time',
  'Discharge on failed', 'Battery overtemperature', 'Temperature sensor anomaly', 'PL module anomaly',
  'SCP release failed', 'Discharge OCP II', 'Discharge OCP III', 'Discharge undertemperature alarm',
  'GPS remote lock', '', '', '',
];

export function errorLabels(bits) {
  const out = [];
  for (let i = 0; i < 32; i++) if ((bits >>> i) & 1) out.push(ERROR_BITS[i] || `bit ${i}`);
  return out;
}

// A JK BMS streams cell-info frames 2-3 times a second on its own, so silence
// means the link is gone even while the GATT flag still says connected. Pure
// so both rules stay under test.
export const STALE_MS = 12000;
// A gatt.connect() still pending this long was issued with Bluetooth off (or still turning on): Android itself settles
// a direct connect within ~30 s when the adapter is on. Chrome Android then holds a null GATT handle for the device
// for the life of the browser process (crash 2026-10-07, Chromium BluetoothDeviceWrapper.connectGatt wraps Android's
// null without a check): any disconnect() on it, or the handle's own eviction, kills the whole browser.
export const STUCK_MS = 45000;
/** A remembered BMS Chrome has not seen since it started: how long to watch for its advertisement (2026-11-26). */
export const ADV_WAIT_MS = 10000;

/** Has this link gone quiet for longer than a working link ever does? */
export function isStale(lastFrameAt, now = Date.now(), limitMs = STALE_MS) {
  if (!lastFrameAt) return false;              // nothing read yet: not stale, just new
  return now - lastFrameAt > limitMs;
}

/** Is this link gone? Silence past the limit once data has flowed, or a
 *  connection that never answered at all within `startupMs`. */
export function linkGone(lastFrameAt, connectedAt, now = Date.now(), limitMs = STALE_MS, startupMs = 20000) {
  // A frame older than this link's own connect belongs to the previous link:
  // right after a reconnect the fresh link gets the startup grace, or the
  // watchdog kills it before its first frame (live bug, 2026-09-17).
  // No connect time = no link of ours to judge (an attempt still building it, 0.9.82: the old frame time had been
  // taken as this link's and the link was dropped mid service discovery, over and over).
  if (!connectedAt) return false;
  const ownFrame = lastFrameAt && lastFrameAt >= connectedAt ? lastFrameAt : null;
  if (ownFrame) return isStale(ownFrame, now, limitMs);
  return now - connectedAt > startupMs;
}


/** True when a chunk arrives after a gap no live link would produce - i.e.
 *  it was queued while the tab was frozen and is being flushed now. */
export function queuedAfterGap(lastRxAt, now = Date.now(), limitMs = STALE_MS) {
  return !!lastRxAt && now - lastRxAt > limitMs;
}

// A JK BMS streams cell-info frames on its own, 2-3 per second, once it has
// been asked who it is at connect. The old 3 s "poll" (command 0x96) did not
// fetch cell data at all: the owner's logs of 2026-09-22/23 show the BMS
// answering EVERY poll with a settings frame (0x01) plus a device-info frame
// (0x03), 228 pairs per session on both packs, one per 3.02 s - the same read
// the JK app does once at connect, and the BMS beeps each time it serves it
// (owner: "BatRay beeps every few seconds, the JK app once"). So no periodic
// command any more: the stream itself proves the link, and 0x96 is re-sent
// only as a nudge while the stream is quiet (every NUDGE_MS of silence, so at
// most three before the STALE_MS drop). A beep then means the link is sick.
// 0.9.34 (owner's log 2026-09-23 23:04): a 0x96 written right behind 0x97 is
// ignored by the BMS (it is busy serving the 300 B device-info answer), so
// the stream never started and the link fell ~10 s after connect; the JK
// app's order is 0x97, wait for the answer, then 0x96 - see connect().
export const NUDGE_MS = 3000;
export const HANDSHAKE_WAIT_MS = 1500;
// 0.9.69 (owner's n11 log 2026-10-05 07:36, JK_B1A24S15P fw 11.38: "values took time to show"): the handshake's 0x96
// got only the 20 B command echo, the re-ask 3 s later started the stream (0x01 at +0.18 s, first 0x02 at +0.75 s),
// first reading 4.8 s after connect. An ask the BMS has not served (no settings frame since) is repeated after
// STARTUP_QUICK_MS, up to STARTUP_QUICK_ASKS times, then every NUDGE_MS; a served one waits the full NUDGE_MS.
export const STARTUP_QUICK_MS = 1000;
export const STARTUP_QUICK_ASKS = 3;

/** Send a nudge command now? Quiet for NUDGE_MS since the last frame (or since
 *  connect when nothing has arrived yet) and since the previous nudge. */
export function nudgeDecision(lastRxAt, connectedAt, nudgedAt, now = Date.now(), quietMs = NUDGE_MS) {
  const since = lastRxAt || connectedAt;
  if (!since) return false;
  return now - Math.max(since, nudgedAt || 0) >= quietMs;
}
/** Before the first cell-info frame the clock runs from the LAST ASK, not from the last byte received: the owner's
 *  m-00 (PB1A16S15P fw 19.16, log 2026-09-25 01:19) answered the handshake's 0x96 with a 20 B command echo and
 *  "AT\r\n" chatter for seconds (each one bumped lastRxAt, so the silence nudge came only at +7 s and +10 s,
 *  which it ignored, then dropped the link), while the 0.9.31 poll at +3 s had always started its stream. So
 *  until cell info flows: ask again every NUDGE_MS after the previous ask, whatever else arrives. */
export function startupAskDecision(firstCellAt, askedAt, now = Date.now(), everyMs = NUDGE_MS, { settingsAt = null, asks = 0, quickMs = STARTUP_QUICK_MS } = {}) {
  if (firstCellAt || !askedAt) return false;
  const served = settingsAt !== null && settingsAt >= askedAt;      // the settings frame came: the stream is starting, no second ask (a beep)
  return now - askedAt >= (!served && asks < STARTUP_QUICK_ASKS ? quickMs : everyMs);
}

/** One look at a connected link (the connection loop asks every SERVE_TICK_MS and when the device-info answer arrives): what the
 *  loop does now. l = { now, connectedAt, askedAt (the last 0x96, null before the handshake), asks, info (the device
 *  info came), firstCellAt, settingsAt, lastRxAt, lastDataAt } of THIS link. Returns { act: 'stall', ageS } (quiet past
 *  the limit, or never answered: drop it) | { act: 'handshake' } (the first 0x96: after the device info, or after
 *  HANDSHAKE_WAIT_MS without it - 0.9.34) | { act: 'ask' } (no cell info yet - 0.9.42 / 0.9.69) | { act: 'nudge', quietS }
 *  (streaming went quiet - 0.9.33: never a periodic poll, the BMS beeps at each one) | { act: null }. */
export function linkStep(l, { staleMs = STALE_MS, startupMs = 20000, handshakeMs = HANDSHAKE_WAIT_MS, nudgeMs = NUDGE_MS, quickMs = STARTUP_QUICK_MS } = {}) {
  const { now, connectedAt } = l;
  if (linkGone(l.lastDataAt, connectedAt, now, staleMs, startupMs)) return { act: 'stall', ageS: Math.round((now - (l.lastDataAt || connectedAt)) / 1000) };
  if (l.askedAt === null) return l.info || now - connectedAt >= handshakeMs ? { act: 'handshake' } : { act: null };
  if (startupAskDecision(l.firstCellAt, l.askedAt, now, nudgeMs, { settingsAt: l.settingsAt, asks: l.asks, quickMs })) return { act: 'ask' };
  if (l.firstCellAt !== null && nudgeDecision(l.lastRxAt, connectedAt, l.askedAt, now, nudgeMs)) return { act: 'nudge', quietS: Math.round((now - (l.lastRxAt || connectedAt)) / 1000) };
  return { act: null };
}

