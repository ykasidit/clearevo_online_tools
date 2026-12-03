// BatRay by ClearEvo.com - tests (batray_status.test.js): the reader status, how a reader went away, the boot trail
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
import test from 'node:test';
import assert from 'node:assert/strict';
import { statusSnapshot, statusChanged, statusDue, endReason, offlineModel, statusLine, STATUS_EVERY_MS, phonePowerState, phonePowerEvent, phoneWarn, PHONE_LOW_PCT, dropContext } from '../public/batray/status-logic.js';
import { decodeCellInfo } from '../public/batray/jkbms.js';
import * as F from './batray_frames.js';
import { fmtAgo, fmtWhen, offlineLines } from '../public/batray/view-logic.js';
import { bootReport, lastRunRecord, lastRunReport, uploadBody } from '../public/batray/log-logic.js';
import { sheetModel } from '../public/batray/ui-logic.js';
import { I18N } from '../public/batray/i18n.js';

const t0 = Date.parse('2026-10-05T03:30:00Z');
const base = {
  now: t0, startedAt: t0 - 3600_000, ver: '0.9.71', sid: 'abc123', visible: true, batt: { level: 0.97, charging: true },
  mem: { used: 31 * 1048576, limit: 4096 * 1048576, pct: 1 }, usage: 26 * 1048576, quota: 60000 * 1048576,
  hist: { backend: 'opfs', days: 5, rows: 8174, pend: 3, fails: 0 }, log: { on: true, files: 4, bytes: 5323 * 1024 },
  browser: { name: 'chrome', version: '154', os: 'android' }, missing: [], wake: true, net: { online: true, type: 'wifi' },
  packs: [{ name: 'm-00', connected: true, at: t0 - 2000, soc: 9, v: 51.5, a: -5.65 }, { name: 's-01', connected: true, at: t0 - 1500, soc: 10, v: 51.6, a: -5.2 }],
  prev: { clean: true, at: t0 - 7200_000 }, sharing: true,
};

test('the snapshot: plain facts, rounded, a missing API is null (never a guess)', () => {
  const s = statusSnapshot({ ...base, why: 'tick' });
  assert.equal(s.up, 3600); assert.deepEqual(s.bat, { pct: 97, chg: true }); assert.deepEqual(s.mem, { used: 31, limit: 4096, pct: 1 });
  assert.deepEqual(s.sto, { used: 26, quota: 60000 }); assert.equal(s.br, 'chrome 154'); assert.equal(s.packs.length, 2);
  assert.ok(JSON.stringify(s).length < 1200, `small enough to send every minute: ${JSON.stringify(s).length} B`);
  const bare = statusSnapshot({ now: t0 });
  assert.equal(bare.bat, null); assert.equal(bare.mem, null); assert.equal(bare.hist, null); assert.equal(bare.up, null); assert.deepEqual(bare.sto, { used: null, quota: null });
  const line = statusLine(s);
  for (const part of ['why=tick', 'vis=yes', 'phone=97% charging', 'mem=31/4096MB', 'hist=opfs/5d/8174r/3pend', 'log=4f/5323KB', 'chrome 154 android', 'missing=none', 'wake=held', 'share=on', 'net=online wifi', 'v0.9.71', 'sid=abc123', 'm-00 on 9% 51.5V -5.65A @03:29:58']) assert.ok(line.includes(part), `${part} in: ${line}`);
});

test('when to send: last words and the first at once, a change that matters at once, else once a minute', () => {
  const a = statusSnapshot({ ...base }); const now = t0;
  assert.equal(statusDue({ lastSentAt: 0, now, changed: false }), true, 'nothing sent yet');
  assert.equal(statusDue({ lastSentAt: now - 20_000, now, changed: false }), false);
  assert.equal(statusDue({ lastSentAt: now - STATUS_EVERY_MS, now, changed: false }), true, 'the minute');
  assert.equal(statusDue({ lastSentAt: now - 1000, now, changed: true }), true);
  assert.equal(statusDue({ lastSentAt: now - 1000, now, changed: false, why: 'hidden' }), true, 'last words go now');
  assert.equal(statusChanged(a, statusSnapshot({ ...base, now: t0 + 15_000, packs: base.packs.map((p) => ({ ...p, at: p.at + 15_000, soc: p.soc })) })), false, 'a newer reading is not a change');
  assert.equal(statusChanged(a, statusSnapshot({ ...base, visible: false })), true, 'screen off / background');
  assert.equal(statusChanged(a, statusSnapshot({ ...base, batt: { level: 0.97, charging: false } })), true, 'unplugged');
  assert.equal(statusChanged(a, statusSnapshot({ ...base, batt: { level: 0.89, charging: true } })), true, 'a 10 % step');
  assert.equal(statusChanged(a, statusSnapshot({ ...base, batt: { level: 0.95, charging: true } })), false, 'within the step');
  assert.equal(statusChanged(a, statusSnapshot({ ...base, packs: [{ ...base.packs[0], connected: false }, base.packs[1]] })), true, 'a pack dropped');
  assert.equal(statusChanged(a, statusSnapshot({ ...base, hist: { ...base.hist, backend: 'memory' } })), true, 'history fell back to memory');
  assert.equal(statusChanged(null, a), true);
});

test('how a reader went away: replays of the h46 (screen off, tab gone) and n11 (killed with the screen on) endings', () => {
  // h46, 2026-10-05: the page went to the background (screen off), its last words said so, then nothing; the relay saw 1006
  assert.equal(endReason({ code: 1006, lastWhy: 'hidden', lastVis: false }), 'hidden');
  // n11, 2026-10-05 07:32: last a minute tick with the page in front, then the socket dropped
  assert.equal(endReason({ code: 1006, lastWhy: 'tick', lastVis: true }), 'vanished');
  assert.equal(endReason({ code: 1001, lastWhy: 'tick', lastVis: true }), 'closed', 'going away = unload');
  assert.equal(endReason({ code: 1006, lastWhy: 'pagehide' }), 'closed', 'its last words were pagehide');
  assert.equal(endReason({ code: 1006, lastWhy: 'freeze' }), 'frozen');
  assert.equal(endReason({ code: 4001, lastWhy: 'tick', lastVis: true }), 'unanswered');
  assert.equal(endReason({}), 'unknown');
});

test('the viewer box: since when (the relay\'s word first), how, the last reading and the phone, in both languages', () => {
  const st = statusSnapshot({ ...base, why: 'hidden', visible: false, batt: { level: 0.34, charging: false } });
  const goneAt = t0 + 60_000, now = goneAt + (13 * 3600 + 2 * 60) * 1000;
  const m = offlineModel({ status: st, statusAt: t0, gone: { at: goneAt, code: 1006, reason: '' }, now });
  assert.equal(m.since, goneAt); assert.equal(m.reason, 'hidden'); assert.equal(m.code, 1006); assert.equal(m.lastReading, t0 - 1500);
  const en = offlineLines(m, I18N.en);
  assert.equal(en.head, `Reader offline since ${fmtWhen(goneAt)} (13 h 2 min ago)`);
  assert.equal(en.how, I18N.en.readerOffHow.hidden);
  assert.ok(en.last.startsWith('last reading: m-00 9 % · 51.5 V · -5.65 A ('), en.last);
  assert.equal(en.phone, 'phone battery 34 %, not charging');
  const th = offlineLines(m, I18N.th);
  assert.equal(th.head, `เครื่องอ่านออฟไลน์ตั้งแต่ ${fmtWhen(goneAt)} (13 ชม. 2 นาทีที่แล้ว)`);
  assert.equal(offlineModel({ status: st, statusAt: t0, gone: null, now: t0 + 90_000 }).since, t0, 'no word from the relay: the last status');
  assert.equal(offlineModel({ status: null, gone: null, now }), null, 'nothing known: no box');
  assert.equal(offlineModel({ status: null, statusAt: null, gone: { at: goneAt, code: 1001, reason: 'bye' }, now }).reason, 'closed', 'an old reader (no status) still gets the relay\'s word');
  assert.equal(fmtAgo(42_000, I18N.en), '42 s'); assert.equal(fmtAgo(5 * 60_000, I18N.en), '5 min'); assert.equal(fmtAgo(3 * 86_400_000 + 4 * 3600_000, I18N.en), '3 d 4 h');
  assert.equal(fmtAgo(3600_000, I18N.th), '1 ชม.'); assert.equal(fmtAgo(null, I18N.en), '-');
  assert.match(fmtWhen(t0), /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
});

test('the Reader phone sheet: every fact, in both languages; online, offline and no status yet', () => {
  const st = statusSnapshot({ ...base, why: 'hidden', visible: false });
  for (const [lang, T] of Object.entries(I18N)) {
    const m = sheetModel('reader', { reader: { status: st, live: false, model: offlineModel({ status: st, statusAt: t0, gone: { at: t0 + 1000, code: 1006, reason: '' }, now: t0 + 600_000 }) } }, T);
    assert.equal(m.title, T.readerSheetTitle, lang);
    assert.ok(m.lead.includes(T.readerOffHow.hidden), `${lang}: ${m.lead}`);
    const keys = m.rows.map(([k]) => k);
    for (const k of [T.rsStatusAt, 'm-00', 's-01', T.rsPhone, T.rsBrowser, T.rsHistory, T.rsMemory, T.rsStorage, T.rsLog, T.rsMissing, T.rsScreen, T.rsNet, T.rsRunning, T.rsPrev, T.rsVersion, T.rsCode]) assert.ok(keys.includes(k), `${lang}: row ${k}`);
    assert.ok(m.rows.find(([k]) => k === T.rsHistory)[1].includes('8174'));
    assert.deepEqual(m.actions.map((a) => a.id), ['ok']);
    const on = sheetModel('reader', { reader: { status: st, live: true, model: null } }, T);
    assert.equal(on.lead, T.readerOnline);
    const none = sheetModel('reader', { reader: { status: null, live: false, model: null } }, T);
    assert.equal(none.lead, T.rsNone); assert.equal(none.rows.length, 0);
  }
});

test('the boot trail: a load that never finished starting is named, with its error; a normal one says nothing', () => {
  const at = Date.parse('2026-10-05T03:45:00Z');
  assert.deepEqual(bootReport({ t: at, st: [['html', 0], ['module', 120], ['ready', 900]], err: null }), []);
  assert.deepEqual(bootReport(null), []); assert.deepEqual(bootReport({ t: at }), []);
  const blank = bootReport({ t: at, st: [['html', 0], ['stuck', 12000]], err: null });
  assert.ok(blank[0].startsWith('PREVIOUS PAGE LOAD at 2026-10-05T03:45:00.000Z NEVER FINISHED STARTING: it got as far as \'stuck\' (html +0 ms, stuck +12000 ms)'), blank[0]);
  assert.ok(blank.some((l) => l.includes('the app module never ran')));
  const failed = bootReport({ t: at, st: [['html', 0], ['error', 300]], err: 'load failed app.1234abcd.js' });
  assert.ok(failed.some((l) => l === '  its error: load failed app.1234abcd.js'), failed.join('\n'));
  assert.ok(bootReport({ t: at, st: [['html', 0], ['module', 100], ['ready', 800]], err: 'x is not defined @app.js:10' })[0].includes('started but logged an error'));
});

test('the last-run record carries the last status, and the next start logs it', () => {
  const st = statusSnapshot({ ...base, why: 'hidden', visible: false });
  const rec = lastRunRecord({ sid: 'abc123', now: t0 + 5000, mem: null, rows: 0, state: 'reader connected, sharing on', file: 'log-x.txt', clean: false, browser: 'chrome 154', status: st });
  const lines = lastRunReport(rec, t0 + 600_000, { browser: 'chrome 154' });
  assert.ok(lines.some((l) => l.startsWith('  its last status (600 s before this start): why=hidden vis=no')), lines.join('\n'));
  assert.equal(lastRunRecord({ sid: 's', now: 1, mem: null, rows: 0, state: '', file: null }).status, null);
});

test('upload of a stored file: one without the header line gets it on top (the relay takes only "BatRay v" text)', () => {
  assert.equal(uploadBody({ header: ['BatRay v0.9.71 · x'], ring: '', stored: 'BatRay v0.9.70 · old\n---\nlines' }).body, 'BatRay v0.9.70 · old\n---\nlines');
  assert.equal(uploadBody({ header: ['BatRay v0.9.71 · x'], ring: '', stored: '10:00:00.000  lines' }).body, 'BatRay v0.9.71 · x\n---\n10:00:00.000  lines');
});

test('reader phone power on a viewer: unplugged, low once per dip, plugged again; the first status raises no plug event (seahut, 2026-10-06)', () => {
  const ps = phonePowerState(), seq = [];
  const see = (pct, chg) => { const ev = phonePowerEvent(ps, { pct, chg }); seq.push(ev); return ev; };
  // the viewer opens while the reader phone charges; someone unplugs it; it runs down over the night
  see(80, true); see(80, false); see(60, false); see(PHONE_LOW_PCT + 1, false); see(PHONE_LOW_PCT, false); see(15, false); see(15, true); see(16, true);
  assert.deepEqual(seq, [null, 'unplugged', null, null, 'low', null, 'plugged', null]);
  // unplugged again and low again: a new dip warns again
  assert.equal(see(19, false), 'low');
  // a viewer that opens on a phone already unplugged: no "unplugged" (nothing changed), but low says so, and the line shows
  const p2 = phonePowerState();
  assert.equal(phonePowerEvent(p2, { pct: 50, chg: false }), null);
  assert.equal(phonePowerEvent(phonePowerState(), { pct: 10, chg: false }), 'low');
  assert.equal(phonePowerEvent(p2, null), null, 'no battery figure (a browser without the API): nothing');
  assert.deepEqual(phoneWarn({ pct: 50, chg: false }), { pct: 50, low: false });
  assert.deepEqual(phoneWarn({ pct: 12, chg: false }), { pct: 12, low: true });
  assert.equal(phoneWarn({ pct: 12, chg: true }), null, 'charging: no line');
  assert.equal(phoneWarn(null), null);
});

test('statusLine never throws on a status from a reader of another version (fields missing or null)', () => {
  for (const s of [{}, { why: 'tick', packs: null, sto: null, miss: null, setup: {} }, { bat: { pct: 5, chg: false }, packs: [{ name: 'n11', conn: true, soc: null, v: null, a: null }] }]) {
    assert.doesNotThrow(() => statusLine(s), JSON.stringify(s));
  }
  assert.match(statusLine({ bat: { pct: 5, chg: false } }), /phone=5% not charging .*storage=\?\/\?MB/);
});

test('dropContext: a fallen link names how long it was up and the last reading (owner frame, 32S)', () => {
  const d = decodeCellInfo(F.OWNER_32S_CELL), now = 1795000000000;
  const l = dropContext({ how: 'down', now, connectedAt: now - (23 * 60 + 12) * 1000, frames: 2810, lastFrameAt: now - 6400, lastRxAt: now - 6100, data: d });
  assert.equal(l, 'drop (link fell): up 23 m 12 s, 2810 frames, last reading 6.4 s before, last notification 6.1 s before, soc 53% 50.67 V 4.20 A, MOS 30.0 T1 30.4 T2 29.2 C, cell delta 2 mV');
  assert.match(dropContext({ how: 'stalled', now, connectedAt: now - 7300 * 1000, frames: 1, lastFrameAt: now - 12000, data: d }), /^drop \(went quiet\): up 2 h 1 m, 1 frames, last reading 12.0 s before, soc 53%/);
  assert.match(dropContext({ how: 'gap', now, connectedAt: now - 5000 }), /^drop \(time gap\): up 5 s, 0 frames, no reading on this link$/);
});

test('dropContext: not a drop, or nothing known - no line, or dashes, never a throw or a NaN', () => {
  const now = 1795000000000;
  for (const how of ['stop', 'choose', undefined, null, 'toString', '__proto__']) assert.equal(dropContext({ how, now }), null, String(how));
  const l = dropContext({ how: 'down', now, connectedAt: null, frames: NaN, lastFrameAt: now - 1000, data: { soc: null, packV: NaN, current: undefined, tempMos: Infinity, cellDelta: 'x' } });
  assert.equal(l, 'drop (link fell): up -, 0 frames, last reading 1.0 s before, soc -% - V - A, MOS - T1 - T2 - C, cell delta - mV');
  assert.equal(dropContext({ how: 'down', now, connectedAt: now + 5000, data: 'garbage' }), 'drop (link fell): up -, 0 frames, no reading on this link');
  assert.doesNotMatch(dropContext({ how: 'down', now, lastFrameAt: now - 500, data: decodeCellInfo(F.ESPHOME_JK04_CELL) }), /NaN|undefined|null/);
});

test('dropContext: a link that gave no reading does not report the previous link\'s reading or notification as its own (Fable review 0.9.97)', () => {
  const now = 1795000000000, d = decodeCellInfo(F.OWNER_32S_CELL);
  const l = dropContext({ how: 'stalled', now, connectedAt: now - 25000, frames: 0, lastFrameAt: now - 3600000, lastRxAt: now - 3600000, data: d });
  assert.equal(l, 'drop (went quiet): up 25 s, 0 frames, no reading on this link');
  assert.match(dropContext({ how: 'down', now, connectedAt: now - 25000, lastFrameAt: now - 3600000, lastRxAt: now - 4000, data: d }), /no reading on this link, last notification 4.0 s before$/);
});

test('link quality (2026-12-03, n11 sea hut: 55 drops a day seen only in logs): drops and failed reconnects of the last hour, weak from 3 drops, sent to viewers and logged', async () => {
  const { linkQualityState, linkEvent, linkQuality, linkWarn, LINK_WINDOW_MS, LINK_WEAK_DROPS, LINK_MAX_EVENTS } = await import('../public/batray/status-logic.js');
  const lq = linkQualityState();
  assert.deepEqual(linkQuality(lq, 0), { drops: 0, fails: 0, weak: false });
  linkEvent(lq, 'drops', 1000); linkEvent(lq, 'drops', 2000); linkEvent(lq, 'fails', 2500);
  assert.deepEqual(linkQuality(lq, 3000), { drops: 2, fails: 1, weak: false });
  assert.equal(linkWarn(linkQuality(lq, 3000)), null, 'two drops is not weak');
  linkEvent(lq, 'drops', 4000);
  assert.deepEqual(linkQuality(lq, 5000), { drops: LINK_WEAK_DROPS, fails: 1, weak: true });
  assert.deepEqual(linkWarn(linkQuality(lq, 5000)), { drops: 3, fails: 1 });
  assert.deepEqual(linkQuality(lq, 1000 + LINK_WINDOW_MS + 1), { drops: 2, fails: 1, weak: false }, 'an hour later the first drop is forgotten');
  assert.deepEqual(linkQuality(lq, 10 * LINK_WINDOW_MS), { drops: 0, fails: 0, weak: false }, 'a quiet hour clears it');
  linkEvent(lq, 'drops', 50); assert.equal(linkQuality(lq, 10).drops, 0, 'a clock that went back forgets, never counts the future');
  const many = linkQualityState(); for (let i = 0; i < 2000; i++) linkEvent(many, 'fails', i);
  assert.ok(many.fails.length <= LINK_MAX_EVENTS, 'bounded on a reader that fails all day');
  linkEvent(lq, 'bogus', 1); assert.ok(!('bogus' in lq), 'an unknown kind changes nothing');
  for (const bad of [null, undefined, {}, { drops: 'x' }, { drops: NaN }, { drops: 2, fails: 99 }]) assert.equal(linkWarn(bad), null, JSON.stringify(bad));
  // the status carries the counts; a weak link going weak is a change worth sending at once; the log line says it
  const a = statusSnapshot({ now: 1, packs: [{ name: 'n11', connected: true, drops: 1, fails: 0 }] });
  const b = statusSnapshot({ now: 2, packs: [{ name: 'n11', connected: true, drops: 3, fails: 5 }] });
  assert.equal(b.packs[0].drops, 3); assert.equal(b.packs[0].fails, 5);
  assert.ok(statusChanged(a, b), 'weak now: sent at once');
  assert.ok(!statusChanged(b, statusSnapshot({ now: 3, packs: [{ name: 'n11', connected: true, drops: 4, fails: 6 }] })), 'still weak: the minute status carries the new count');
  assert.match(statusLine(b), /n11 on drops\/h=3 fails\/h=5/);
  assert.equal(statusSnapshot({ now: 1, packs: [{ name: 'x', connected: true }] }).packs[0].drops, null, 'an older reader: no counts, never a guess');
});
