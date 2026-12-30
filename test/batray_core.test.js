// The rules in Rust (rust/batray_core) against the page's own JavaScript they replaced, frozen in
// test/batray_core_oracle/: the same answers over random inputs. And the embedded build is the sources' build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { core, CORE } from '../public/batray/core.js';
import { I18N as STRINGS } from '../public/batray/i18n.js';
import * as J from '../public/batray/jkbms.js';
import * as C from '../public/batray/conn-logic.js';
import * as S from '../public/batray/status-logic.js';
import * as A from '../public/batray/alerts-logic.js';
import * as H from '../public/batray/history-logic.js';
import * as Q from '../public/batray/history-sql.js';
import * as P from '../public/batray/share-logic.js';
import * as L from '../public/batray/live-logic.js';
import * as oJ from './batray_core_oracle/jkbms-link.js';
import * as oC from './batray_core_oracle/conn-logic.js';
import * as oS from './batray_core_oracle/status-logic.js';
import * as oA from './batray_core_oracle/alerts-logic.js';
import * as oH from './batray_core_oracle/history-logic.js';
import * as oP from './batray_core_oracle/share-logic.js';
import * as K from '../public/batray/cutoff-logic.js';
import * as E from '../public/batray/trend.js';
import * as oK from './batray_core_oracle/cutoff-logic.js';
import * as oE from './batray_core_oracle/trend.js';
import * as oL from './batray_core_oracle/live-logic.js';

let seed = 20261229;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (...l) => l[int(0, l.length - 1)];
const N = 3000;
/** JSON is the door: what cannot cross it (undefined, NaN) is null on both sides. */
const same = (got, want, what) => assert.deepStrictEqual(JSON.parse(JSON.stringify(got ?? null)), JSON.parse(JSON.stringify(want ?? null)), what);
const T0 = 1798502400000;
const noFloor = ({ floor, ...r }) => { assert.ok(floor === undefined || floor === null || typeof floor === 'number'); return r; };   // new since the oracle (0.9.115)
const when = () => pick(null, 0, T0 - int(0, 40000), T0 - int(0, 40000), T0 - int(0, 9000), T0 + int(0, 500));

test('the embedded core is built from these sources', () => {
  assert.equal(execFileSync('sh', ['rust/batray_wasm/sources.sh'], { encoding: 'utf8' }).trim(), readFileSync('rust/batray_wasm/wasm.sha256', 'utf8').trim(), 'run rust/batray_wasm/build_wasm.sh');
});
test('an unknown rule or a bad argument is an error, never a wrong answer', () => {
  assert.throws(() => core('nothing_like_it'), /no such rule/);
  assert.throws(() => core('row_due', 1, null), /not a number/);
});
test('the numbers did not change', () => {
  for (const [now, old] of [[J, oJ], [C, oC], [S, oS], [A, oA], [H, oH], [P, oP], [L, oL]])
    for (const [k, v] of Object.entries(old)) if (typeof v !== 'function' && k !== 'CORRUPT_RX') same(now[k], v, k);
  assert.ok(CORE.sql.SCHEMA.includes('readings_pt'));
});
test('Bluetooth: gone, nudge, startup ask, the step, reconnect', () => {
  for (let i = 0; i < N; i++) {
    const l = { lastFrameAt: when(), connectedAt: when(), lastRxAt: when(), nudgedAt: when(), firstCellAt: when(), askedAt: when(), settingsAt: when(), infoAt: when(), asks: int(0, 5), handshakeAt: when(), now: T0 };
    same(J.linkGone(l.lastFrameAt, l.connectedAt, T0), oJ.linkGone(l.lastFrameAt, l.connectedAt, T0), 'gone');
    same(J.nudgeDecision(l.lastRxAt, l.connectedAt, l.nudgedAt, T0), oJ.nudgeDecision(l.lastRxAt, l.connectedAt, l.nudgedAt, T0), 'nudge');
    same(J.startupAskDecision(l.firstCellAt, l.askedAt, T0, undefined, l), oJ.startupAskDecision(l.firstCellAt, l.askedAt, T0, undefined, l), 'ask');
    const lim = pick({}, { staleMs: 5000 }, { startupMs: 9000, handshakeMs: 700 });
    same(J.linkStep(l, lim), oJ.linkStep(l, lim), 'step');
    const base = int(1, 20), fails = int(0, 12); same(C.backoffS(base, fails), oC.backoffS(base, fails), 'backoff');
    const e = { autoRe: rnd() < 0.7, hasDevice: rnd() < 0.7, origin: pick(null, 'tap', 'known', 'auto', 'picked'), msg: pick('', 'User cancelled the requestDevice() chooser.', 'GATT Server is disconnected'), fails };
    const end = pick('stalled', 'failed', 'dropped', 'down', 'gone', 'refused', 'stuck', 'settled', 'cancelled'); same(C.afterEnd(end, e), oC.afterEnd(end, e), `end ${end}`);
    const bits = int(0, 0xffffffff); same(J.errorLabels(bits), oJ.errorLabels(bits), 'faults');
  }
});
const reading = () => pick(null, { soc: pick(null, int(0, 100)), packV: int(400, 580) / 10, current: int(-2000, 2000) / 10, power: int(-90000, 90000) / 10, tempMos: pick(null, int(-10, 95)), temp1: pick(null, int(-10, 95)), temp2: pick(null, 24.5), errors: pick(0, 0, 1, 16, 48, int(0, 0xffffffff)), deltaCellV: pick(null, int(0, 300) / 1000), remainAh: int(0, 300), cells: Array.from({ length: int(0, 16) }, (_, k) => ({ i: k + 1, v: int(2500, 3700) / 1000 })), chgMos: pick(true, false, undefined), dsgMos: pick(true, false), balancing: rnd() < 0.5 });
test('alerts: the same events in the same order, the same words', () => {
  for (let r = 0; r < 40; r++) {
    const set = pick(null, {}, { rules: { socLow: { on: true, value: int(5, 60), holdS: int(0, 600) }, cellDelta: { value: 0.05, holdS: 0 }, noCharge: { on: rnd() < 0.5, holdS: 60 }, bmsAlarm: { on: rnd() < 0.5 } } }, { rules: { silent: { value: 60 } }, repeat: true });
    same(A.loadSettings(set), oA.loadSettings(set), 'settings');
    const a = new A.Evaluator(A.loadSettings(set)), b = new oA.Evaluator(oA.loadSettings(set));
    let t = T0 + int(0, 86400000), d = reading(), age = 0;
    for (let i = 0; i < 120; i++) {
      t += pick(5000, 5000, 5000, 5000, 60000, int(1000, 400000)); if (rnd() < 0.2) d = reading(); age = rnd() < 0.8 ? 2 : age + int(5, 500);
      const x = d ? { soc: d.soc, power: d.power, current: d.current, tempMos: d.tempMos, temp1: d.temp1, temp2: d.temp2, maxTemp: Math.max(d.tempMos ?? 0, d.temp1 ?? 0), errors: d.errors, deltaCellV: d.deltaCellV, ageS: age, everConnected: rnd() < 0.9, ownLinkDown: rnd() < 0.1 } : { ageS: age, everConnected: true };
      const ea = a.tick('p', 'n11', x, t), eb = b.tick('p', 'n11', x, t);
      same(ea, eb, `round ${r} step ${i}`);
      for (const T of Object.values(STRINGS)) for (let k = 0; k < ea.length; k++) same(A.formatEvent(ea[k], T.alerts), oA.formatEvent(eb[k], T.alerts), 'words');
    }
  }
  for (const n of [{ server: '', topic: '' }, { server: 'https://ntfy.sh', topic: 'abc' }, { on: true, server: 'http://x', topic: 'a b' }, { on: true, server: 'https://ntfy.sh', topic: 'long_enough_1' }, { on: true, server: 'https://ntfy.sh/', topic: 'long_enough_1' }]) same(A.ntfyOk(n), oA.ntfyOk(n), 'ntfy');
});
test("the service's words are the page's words", () => {
  const X = [{ soc: 14, power: -900, current: -17.5, maxTemp: 61, errors: 48, deltaCellV: 0.13, ageS: 400 }, { soc: 1, power: 0, current: 0, maxTemp: 20.5, errors: 2147483648, deltaCellV: 0.0015, ageS: 1000 }];
  for (const [lang, T] of Object.entries(STRINGS)) for (const rule of A.RULES) for (const event of ['fire', 'repeat', 'recover']) for (const s of X) {
    const ev = { rule: rule.id, event, value: rule.value, holdS: rule.holdS || 5400, sample: s, packName: 'n11' };
    same(core('alert_words', { ...ev, ...core('alert_shown', s) }, 'n11', lang), oA.formatEvent(ev, T.alerts), `${lang} ${rule.id} ${event}`);
  }
});
test('history: rows, days, ids, what a viewer lacks, what goes', () => {
  for (let i = 0; i < N; i++) {
    const t = T0 + int(-4e10, 4e10), d = reading() || {};
    same(H.dayKey(t), oH.dayKey(t)); same(H.dayStartMs(oH.dayKey(t)), oH.dayStartMs(oH.dayKey(t))); const to = t + int(0, 5e8); same(H.daysInRange(t, to), oH.daysInRange(t, to));
    same(H.rowFromReading('n11', d, t), oH.rowFromReading('n11', d, t), 'row');
    const last = when(); same(H.rowDue(last, T0), oH.rowDue(last, T0), 'due');
    const raw = pick('', '{', 'null', '{"day":"2026-12-29","next":77}', '{"day":"2026-12-28","next":77}', '{"day":"2026-12-29","next":-1}', '{"day":"2026-12-29","next":1.5}'); same(H.idMark(raw, '2026-12-29'), oH.idMark(raw, '2026-12-29'), raw);
    const nx = int(0, 300), mk = int(0, 300); same(H.idReserve(nx, mk), oH.idReserve(nx, mk));
    const day = () => `2026-12-${String(int(20, 29))}`, info = () => { const maxId = pick(0, int(1, 90000)); return { day: day(), maxId, contig: int(0, maxId), rows: pick(maxId, int(0, maxId)), bytes: int(1e5, 9e7) }; };
    const uniq = (l) => [...new Map(l.map((x) => [x.day, x])).values()], mine = uniq(Array.from({ length: int(0, 8) }, info)), have = Array.from({ length: int(0, 8) }, () => pick(info(), ...mine.map((m) => ({ ...m, contig: 0 })), { day: day(), maxId: int(0, 900) }));
    same(H.transferPlan(mine, have), oH.transferPlan(mine, have), JSON.stringify([mine, have]));
    const o = { usage: int(0, 5e8), quota: pick(0, 5e8) }; same(H.retentionDecision(mine, '2026-12-28', o), oH.retentionDecision(mine, '2026-12-28', o)); same(H.quotaDecision(mine, '2026-12-28'), oH.quotaDecision(mine, '2026-12-28'));
const item = () => ({ day: day(), after: 0, rows: 5, to: pick('a', 'b', 'c', 'd') });
    const qu = Array.from({ length: int(0, 6) }, item), plan = [{ ...item(), to: 'b' }], k = int(0, 3); same(H.queueMerge(qu, plan, 'b', k), oH.queueMerge(qu, plan, 'b', k), 'queue');
  }
});
test('sharing: when to send, is the socket alive, how many asks', () => {
  const g = { from: new Map(), n: 0, logAt: null }, og = { from: new Map(), n: 0, logAt: null };
  let t = T0;
  for (let i = 0; i < N; i++) {
    const o = { viewers: int(0, 2), lastAt: when(), now: T0 }; same(P.dataPublishDue(o), oP.dataPublishDue(o));
    const s = { lastMsgAt: T0 - int(0, 60000), lastPingAt: T0 - int(0, 20000), now: T0 }; same(L.sigDecision(s), oL.sigDecision(s));
    t += int(0, 900); const from = `v${int(0, 90)}`; same(L.reqAdmit(g, from, t), oL.reqAdmit(og, from, t), `ask ${i}`);
  }
});
test('the reader status: snapshot, change, unplugged', () => {
  const ps = S.phonePowerState ? S.phonePowerState() : {}, ops = oS.phonePowerState ? oS.phonePowerState() : {};
  let was = null;
  for (let i = 0; i < N; i++) {
    const o = { why: pick('online', 'tick', 'hidden'), now: T0 + i, startedAt: T0 - int(0, 1e7), ver: '0.9.115', sid: 'ab', visible: rnd() < 0.9, batt: pick(null, { level: int(0, 100) / 100, charging: rnd() < 0.5 }), mem: pick(null, { used: int(1, 9e8), limit: 4e9, pct: int(0, 100), near: rnd() < 0.2 }),
      usage: pick(null, int(0, 9e8)), quota: pick(null, 4e9), hist: pick(null, { backend: 'opfs', days: 3, rows: int(0, 9999) }), log: pick(null, { on: rnd() < 0.5, session: 'x', bytes: 77, files: 2 }), browser: pick(null, { name: 'chrome', version: '157', os: 'Android 10' }), missing: pick([], ['getDevices']), wake: pick(true, false), net: pick(null, { online: true, type: 'wifi' }, { online: false }),
      packs: Array.from({ length: int(0, 3) }, (_, k) => ({ name: `b${k}`, connected: rnd() < 0.5, at: when(), soc: pick(null, int(0, 100)), v: 52.1, a: pick(null, -3.5), drops: int(0, 5), fails: int(0, 5) })), prev: pick(null, { clean: rnd() < 0.5, at: T0 }), sharing: rnd() < 0.5, setup: pick(null, { ready: 9, total: 13, missing: ['a'], todo: [] }, { ready: 9, total: 13, missing: [], todo: ['x'], off: ['y'] }), tone: pick('', 'on') };
    const a = S.statusSnapshot(o), b = oS.statusSnapshot(o); same(a, b, 'snapshot');
    same(S.statusChanged(was, a), oS.statusChanged(was, b), 'changed'); was = a;
    same(S.phonePowerEvent(ps, a.bat), oS.phonePowerEvent(ops, a.bat), 'power');
  }
});
test('the cut-off: the settings, the days, what is learned; the time to go', () => {
  same(Object.fromEntries(Object.entries(oK).filter(([, v]) => typeof v !== 'function')), Object.fromEntries(Object.keys(oK).filter((k) => typeof oK[k] !== 'function').map((k) => [k, K[k]])), 'numbers');
  for (let i = 0; i < 1500; i++) {
    const V = pick(46, 46.5, 24.2, 3, 400), n = int(0, 40), rows = []; let t = T0;
    for (let k = 0; k < n; k++) { t += pick(3000, 3000, 3000, 31000, 299000, 400000, -5000); rows.push({ t: pick(t, t, t, t, t, null), p: pick('hut', 'hut', 'hut', 'b'), soc: pick(null, int(0, 100), int(0, 1000) / 10), v: pick(null, V + int(-20, 40) / 10, V + int(-20, 10) / 10), i: pick(null, int(-300, 50) / 10, int(-30, 5) / 10, -0.1, -0.2) }); }
    { const d = K.cutDayFromRows(rows, 'hut', V), f = rows.filter((r) => r.p === 'hut' && r.t !== null && r.i !== null && r.i < -0.2 && r.v !== null && r.soc !== null && r.v > V + oK.cutTol(V)).map((r) => r.soc); assert.equal(d.floor, f.length ? Math.min(...f) : null); same(noFloor(d), oK.cutDayFromRows(rows, 'hut', V), 'day'); }
    const days = Array.from({ length: int(0, 7) }, (_, k) => ({ day: `2026-12-${String(10 + (k * 3) % 7).padStart(2, '0')}`, ...oK.cutDayFromRows(rows.slice(k), 'hut', V), ms: pick(0, null, 2e7, 5e7) }));
    if (rnd() < 0.3 && days.length > 1) { days[0].last = { t: T0, soc: 20, v: V, i: -9 }; days[1].first = { t: T0 + pick(3000, 60000, 400000, -1), i: pick(0, -1, -8, null) }; }
    same(noFloor(K.learnCut(days, V)), oK.learnCut(days, V), 'learn');
    const x = pick(null, 'x', 5, {}, { mode: 'v', pct: int(-20, 200) / 2, v: pick(null, -1, 2000, 46.04, 46.05) }, { mode: 'pct', pct: pick('7', 12) }), y = pick(null, { mode: 'v', pct: 10, v: 46 });
    same(K.cutSetting(x), oK.cutSetting(x), 'setting'); same(K.viewerCut(x, y), oK.viewerCut(x, y), 'viewer');
    const l = pick(null, { ready: true, soc: int(0, 400) / 10 }), o = { mode: pick('v', 'pct'), pct: pick(10, 0, null, 33), volts: pick(46, 0, null), learn: l }, { est, ...now } = K.effectiveCut(o); same(now, oK.effectiveCut(o), 'effective'); assert.equal(est, false);
    const e = { remainAh: pick(null, int(0, 3000) / 10), nominalAh: pick(null, 0, 230), currentA: pick(null, 0, 0.05, -0.05, int(-900, 900) / 10), cutoffPct: pick(null, 0, 10, 99, -4) }; same(E.timeToGo(e), oE.timeToGo(e), 'eta');
    const h = pick(null, -1, 0, int(0, 90000) / 100, rnd() * 9); same(E.splitHours(h), oE.splitHours(h), 'split');
  }
  const a = new E.Ema(60), b = new oE.Ema(60); let t = T0;
  for (let i = 0; i < 2000; i++) { t += pick(3000, 3000, 0, -4000, 90000); const v = pick(null, int(-900, 900) / 10, int(-900, 900) / 10); a.push(v, t); b.push(v, t); assert.ok(a.v === b.v || Math.abs(a.v - b.v) < 1e-9, `${a.v} ${b.v}`); }
});
test('the statements keep their shape', () => {
  assert.deepEqual(Q.COLS, ['t', 'p', 'soc', 'v', 'i', 'w', 'ah', 'tm', 't1', 't2', 'ch', 'ds', 'bal', 'err']);
  assert.doesNotMatch(JSON.stringify(CORE.sql), new RegExp(['DELETE FROM', ['VAC', 'UUM'].join(''), 'DROP TABLE'].join('|'), 'i'));
});
