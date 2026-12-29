// The Android app's store (rust/batray_store) against the page's own SQL code: the same rows in, the same answers out.
// Needs cargo; without it the test says so and is skipped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqlite } from './sqlite_node.mjs';
import * as Q from '../public/batray/history-sql.js';
import { rowFromReading } from '../public/batray/history-logic.js';
import { cutTol, GAP_MS, DIS_A, IDLE_A, DROP, STANDBY_A, STOP_MS } from '../public/batray/cutoff-logic.js';

const cargo = spawnSync('cargo', ['build', '--release', '--quiet', '--example', 'cli', '--manifest-path', 'rust/batray_store/Cargo.toml'], { encoding: 'utf8' });
const T0 = 1798502400000, DAY = '2026-12-29';
let seed = 7;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const plain = (v) => JSON.parse(JSON.stringify(v));

test('the store answers what the page answers', { skip: cargo.error ? 'no cargo here' : false }, async () => {
  assert.equal(cargo.status, 0, cargo.stderr);
  const root = mkdtempSync(join(tmpdir(), 'batray_store_'));
  try {
    const calls = [], rows = [];
    let id = 1;
    for (let i = 0; i < 4000; i++) {
      const name = i % 2 ? 'n11' : 'sea hut แบต', amp = Math.sin(i / 300) * 40 + rnd() * 3;
      const d = { soc: 100 - (i % 100), packV: 50 + rnd() * 4, current: amp, power: amp * 52, remainAh: 200.5, tempMos: i % 9 ? 30 + rnd() : null, temp1: 25, temp2: undefined, chgMos: i % 3 > 0, dsgMos: true, balancing: i % 5 === 0, errors: i % 700 ? 0 : 16, cells: Array.from({ length: 16 }, () => ({ v: 3.2 + rnd() / 10 })) };
      const t = T0 + i * 2000 + (i % 50 === 0 ? 40 : 0);
      calls.push({ op: 'reading', name, d, t });
      rows.push({ ...rowFromReading(name, d, t), id: id++ });
    }
    const chart = [['n11', T0, T0 + 9e6, 60000], ['sea hut แบต', T0 + 5000, T0 + 4e6, 1], ['nobody', T0, T0 + 9e6, 1000]];
    const cut = (p, v) => ({ op: 'cutDays', p, days: [DAY, '2026-01-01'], k: [GAP_MS, DIS_A, IDLE_A, DROP, STANDBY_A, STOP_MS, v + cutTol(v), v - 2 * cutTol(v)] });
    const asks = [{ op: 'flush' }, { op: 'info', day: DAY }, { op: 'days' }, { op: 'rows', day: DAY, after: 3990, limit: 7 }, { op: 'rows', day: DAY, after: 0, limit: 3 }, { op: 'last', day: DAY, p: 'n11', n: 3 }, { op: 'span', p: 'n11', since: T0 + 7777 },
      ...chart.map(([p, from, to, stepMs]) => ({ op: 'query', p, from, to, stepMs, days: [DAY] })), cut('n11', 50.4), cut('n11', 52), cut('nobody', 50)];
    const r = spawnSync('rust/batray_store/target/release/examples/cli', [join(root, 'db'), String(T0)], { input: [...calls, ...asks].map((c) => JSON.stringify(c)).join('\n'), encoding: 'utf8', maxBuffer: 1e9 });
    const out = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(out.length, calls.length + asks.length, r.stderr);
    out.slice(0, calls.length).forEach((o, i) => assert.deepStrictEqual(o.ok, plain(rows[i]), `row ${i}`));
    const got = out.slice(calls.length).map((o) => { assert.ok('ok' in o, JSON.stringify(o)); return o.ok; });

    const db = new (await openSqlite()).oo1.DB(':memory:');
    Q.ensureSchema(db); Q.insertRows(db, rows);
    const bytes = got[1].bytes;
    const want = [{ stored: 4000, renewed: [], freed: [], dropped: 0 }, { day: DAY, ...Q.dayInfo(db), bytes }, null, { rows: Q.rowsAfter(db, 3990, 7) }, { rows: Q.rowsAfter(db, 0, 3) }, { rows: Q.lastRows(db, 'n11', 3) }, Q.span(db, 'n11', T0 + 7777),
      ...chart.map(([p, from, to, stepMs]) => { const b = Q.buckets(db, { p, from, to, stepMs }), s = Q.span(db, p, from); return { parts: b.t.length ? [b] : [], energy: Q.energyWh(db, { p, from, to }), first: s.first, last: s.last }; }),
      ...[['n11', 50.4], ['n11', 52], ['nobody', 50]].map(([p, v]) => { const c = Q.cutDay(db, p, v); return { days: c.n ? [{ day: DAY, ...c }] : [] }; })];
    assert.equal(got[2].days[0].rows, 4000);
    got.forEach((g, i) => { if (want[i]) assert.deepStrictEqual(g, plain(want[i]), JSON.stringify(asks[i]).slice(0, 200)); });
    assert.ok(got.at(-3).days[0].ends.length > 0, 'the cut-off case has ends to compare');
  } finally { rmSync(root, { recursive: true }); }
});
