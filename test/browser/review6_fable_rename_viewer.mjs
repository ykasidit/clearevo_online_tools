// BatRay by ClearEvo.com - tests: review round 6 (Fable), a battery renamed in the Android app, seen by a viewer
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
// node test/browser/review6_fable_upgrade.mjs test/browser/review6_fable_rename_viewer.mjs
//
// R6-2. A battery renamed in the Android app loses its history on every viewer that already holds a copy.
// The app keeps a battery's readings by its NAME; since review 5 a rename changes the name in the phone's stored days
// (batray_store rename / renames) and the link goes on under the new name. A viewer's copy is made of rows it got
// earlier, each with the name of that time. After the rename the reader's pack list says the new name for the same
// pack id (relay_logic.list: {id: "android-1", name}), the viewer's pack takes it (app.js `p.name = x.name`) and its
// History asks its own copy for the new name: only the rows since the rename are found. The days before are never
// sent again (the reader's day has the same row count and highest id as the viewer's: transfer_plan skips it) and
// would not replace the copy if they were (a row id that is there is kept as it is). The person looking from afar
// sees the chart start again from nothing ("Collecting readings for the trend"), for good.
// The reader here is the test itself, sending what the app's service sends (relay_logic.java: hello, packs, data with
// the stored row once), through the same relay rules as review6_fable_upgrade.mjs.
import path from 'node:path';

export async function run(h) {
  const { check, sites, phone, Tst, nodeReader, repo, NEW } = h;
  const { decodeCellInfo } = await import(path.join(repo, 'public/batray/jkbms.js'));
  const { demoState, buildDemoFrame } = await import(path.join(repo, 'public/batray/demo.js'));
  const { rowFromReading } = await import(path.join(repo, 'public/batray/history-logic.js'));
  const reading = decodeCellInfo(buildDemoFrame(demoState(40), 1), 15);
  sites[0].root = NEW;
  const app = await nodeReader(), ID = 'android-1', all = { id: '*', name: '*' };
  let name = 'JK_B2A8S20P', id = 0;
  const head = async () => {
    await app.send({ k: 'hello', p: all, v: { channel: 'Sea hut', version: '0.2.0', cut: null }, t: Date.now() }, 'hello');
    await app.send({ k: 'packs', p: all, v: [{ id: ID, name, demo: false, connected: true }], t: Date.now() }, 'packs');
  };
  const read = async (t) => { await app.send({ k: 'data', p: { id: ID, name }, v: reading, t, r: { ...rowFromReading(name, reading, t), id: ++id } }, 'data0'); };
  /** What the viewer's History has to draw for the battery it shows: rows of the last hour under its name. */
  const drawn = async (v) => {
    const label = await Tst(v, 'activeLabel'), now = Date.now(), q = await Tst(v, 'histQuery', { p: label, from: now - 3600e3, to: now, stepMs: 60000 });
    return { label, rows: q.parts.reduce((a, d) => a + d.n.reduce((x, y) => x + y, 0), 0) };
  };

  const V = await phone('viewer', sites[0]);
  await head();
  const v = await V.open(`${V.base}?view=${app.room}&test#k=${app.keyB64}`);
  const t0 = Date.now();
  for (let i = 100; i >= 0; i--) await read(t0 - i * 3000);                  // five minutes the viewer was there for
  await v.waitForTimeout(1500); await Tst(v, 'flushHistory');
  await v.evaluate(() => { document.querySelector('[data-tab-btn=history]').click(); }); await v.waitForTimeout(2500);
  const before = await drawn(v);
  check(before.label === 'JK_B2A8S20P' && before.rows === 101 && await v.evaluate(() => !document.getElementById('trendCard').hidden), 'premise: the viewer holds five minutes of the battery and draws them', before);

  name = 'Hut';                                                             // the person renames it in the app
  await head();
  await v.waitForTimeout(3100); await read(Date.now()); await v.waitForTimeout(3100); await read(Date.now());
  await v.waitForTimeout(1000); await Tst(v, 'flushHistory');
  const after = await drawn(v);
  check(after.label === 'Hut', 'premise: the viewer shows the battery under its new name', after);
  check(after.rows === 103, 'R6-2: a viewer that held a copy still has the battery\'s earlier readings to draw after it was renamed', { before, after });
  await v.reload(); await v.waitForTimeout(3500);
  await v.evaluate(() => { document.querySelector('[data-tab-btn=history]').click(); }); await v.waitForTimeout(2500);
  check(await v.evaluate(() => !document.getElementById('trendCard').hidden), 'R6-2: ... and its History chart is still there when the page is opened again', await v.evaluate(() => document.getElementById('trendWaitTxt').textContent));
  check(v.errors.length === 0, 'no error', v.errors);
}
