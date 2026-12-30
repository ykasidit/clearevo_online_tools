// BatRay by ClearEvo.com - review round 8 (Fable): the time-to-go estimate of a voltage cut-off that is not learned yet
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

// Each test is one finding and fails until it is fixed. The cut-off is 46.0 V, the % setting 10 (the default), a 280 Ah
// pack; the stored history has not placed 46.0 V on the % scale, so every % here is an estimate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { effectiveCut, learnCut, cutDayFromRows } from '../public/batray/cutoff-logic.js';
import { etaModel, cutNote } from '../public/batray/view-logic.js';
import { sheetModel } from '../public/batray/ui-logic.js';
import { I18N } from '../public/batray/i18n.js';

const T = I18N.en, V = 46;
const reading = (soc, amps, packV) => ({ soc, remainAh: soc * 2.8, nominalAh: 280, current: amps, packV, soh: 100 });
const NOT_LEARNED = { ready: false, why: 'hours', hours: 3, low: null, floor: 60 };
/** What app.js hands the battery sheet (sheetCtx), with `est` too in case the fix passes it on. */
const sheetCtx = (d, cut) => ({ d, settings: null, iEmaV: d.current, cutoffPct: cut.pct, cutoffV: cut.mode === 'v' ? cut.v : null, est: cut.est, packV: d.packV });
/** The page's own line under the picture (app.js renderEta). */
const etaLine = (d, cut) => etaModel({ remainAh: d.remainAh, nominalAh: d.nominalAh, currentA: d.current, cutoffPct: cut.pct, cutoffV: cut.v, packV: d.packV, est: cut.est }, T);

test('review8_fable_1: the battery sheet does not give an estimated % as where the cut-off voltage is', () => {
  const cut = effectiveCut({ mode: 'v', pct: 10, volts: V, learn: NOT_LEARNED });
  assert.equal(cut.est, true, 'premise: the % is an estimate');
  // 9 %: under the estimate, the pack runs on at 50 V, four volts above the cut-off
  const d = reading(9, -10, 50), m = sheetModel('soc', sheetCtx(d, cut), T);
  assert.equal(etaLine(d, cut).kind, 'empty', 'premise: the line under the picture goes on counting');
  assert.ok(!m.lead.includes(T.etaAtCutoff), `the sheet says "${m.lead}" of a pack that is 4 V above its cut-off voltage`);
  const row = m.rows.find((r) => r[0] === T.shCutoff);
  assert.notEqual(row[1], T.shCutoffV('46.0', 10), `the sheet's row "${row.join(': ')}" is the learned wording for a % nobody learned`);
  // 50 %: the sheet's time is to the estimated %, and says it is to the voltage
  const lead = sheetModel('soc', sheetCtx(reading(50, -10, 52), cut), T).lead;
  assert.ok(!lead.includes('to 46.0 V cut-off'), `the sheet says "${lead}": that time is to an estimated 10 %, not to 46.0 V`);
});

test('review8_fable_1b: app.js tells the battery sheet that the % is an estimate', () => {
  const src = readFileSync(new URL('../public/batray/app.js', import.meta.url), 'utf8');
  const ctx = /function sheetCtx\(\) \{[\s\S]*?\n\}/.exec(src);
  assert.ok(ctx, 'premise: sheetCtx is in app.js');
  assert.match(ctx[0], /\best\b|cutLine\(/, 'sheetCtx passes cutFor(p).pct on as if it were learned');
});

test('review8_fable_2: the note and the line name the same %', () => {
  const cut = effectiveCut({ mode: 'v', pct: 10, volts: V, learn: NOT_LEARNED });
  const d = reading(9, -10, 50);                                    // it ran on past the estimate: the line counts to 0 %
  const line = etaLine(d, cut).text, note = cutNote(cut, T);
  assert.match(line, /to about 0 %/, 'premise: the line counts to 0 %');
  assert.ok(!note.includes('Counting down to about 10 %'), `the line says "${line}", the note beside it "${note.slice(0, 60)}..."`);
});

test('review8_fable_3: cuts this pack already made are not passed over for the default 10 %', () => {
  // ten hours of history, 30 s rows: the inverter cut at 46.0 V twice, each time at 14 %. Under MIN_HOURS, so nothing
  // counts as learned - but the estimate is then "from the % setting, not from this pack" and counts 4 % further than
  // this pack ever went.
  const rows = []; let t = Date.UTC(2026, 11, 1, 0, 0, 0);
  for (let cycle = 0; cycle < 2; cycle++) {
    for (let k = 600; k >= 140; k--) { rows.push({ p: 'a', t, i: -30, v: k === 140 ? 46.0 : 46.6 + (k - 140) * 0.01, soc: k / 10 }); t += 30000; }
    rows.push({ p: 'a', t, i: 0, v: 49, soc: 14 }); t += 30000;      // the inverter dropped its load
    for (let k = 140; k <= 600; k += 4) { rows.push({ p: 'a', t, i: 40, v: 53, soc: k / 10 }); t += 30000; }
  }
  const day = cutDayFromRows(rows, 'a', V), learn = learnCut([{ day: '2026-12-01', ...day }], V);
  assert.equal(day.ends.length, 2, 'premise: two cuts at 46.0 V are in the day');
  assert.deepEqual([learn.ready, learn.why], [false, 'hours'], 'premise: under a day of readings, not learned');
  const cut = effectiveCut({ mode: 'v', pct: 10, volts: V, learn });
  assert.equal(cut.est, true);
  assert.ok(cut.pct >= 14, `the estimate counts to ${cut.pct} %, the inverter cut this pack at 14 % both times`);
});
