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
// A renamed battery: its readings keep the first name (`key`), at the phone and in every viewer's copy; asking the copy
// for the new name found only what came after the rename, for good.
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
  const key = 'JK_B2A8S20P'; let name = key, id = 0;
  const head = async () => {
    await app.send({ k: 'hello', p: all, v: { channel: 'Sea hut', version: '0.2.0', cut: null }, t: Date.now() }, 'hello');
    await app.send({ k: 'packs', p: all, v: [{ id: ID, name, key, demo: false, connected: true }], t: Date.now() }, 'packs');
  };
  const read = async (t) => { await app.send({ k: 'data', p: { id: ID, name, key }, v: reading, t, r: { ...rowFromReading(key, reading, t), id: ++id } }, 'data0'); };
  /** What the viewer's History has to draw for the battery it shows: rows of the last hour under its name. */
  const drawn = async (v) => {
    const label = await Tst(v, 'activeLabel'), now = Date.now(), [, stored] = await Tst(v, 'packNames', ID), q = await Tst(v, 'histQuery', { p: stored, from: now - 3600e3, to: now, stepMs: 60000 });
    return { label, rows: q.parts.reduce((a, d) => a + d.n.reduce((x, y) => x + y, 0), 0) };
  };

  const V = await phone('viewer', sites[0]);
  await head();
  const v = await V.open(`${V.base}?view=${app.room}&test#k=${app.keyB64}`);
  const t0 = Date.now();
  for (let i = 100; i >= 0; i--) await read(t0 - i * 3000);                  // five minutes the viewer was there for
  await v.waitForTimeout(1500); await Tst(v, 'flushHistory');
  await v.evaluate(() => { document.querySelector('[data-go^=trendCard],[data-tab-btn=history]').click(); }); await v.waitForTimeout(2500);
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
  await v.evaluate(() => { document.querySelector('[data-go^=trendCard],[data-tab-btn=history]').click(); }); await v.waitForTimeout(2500);
  check(await v.evaluate(() => !document.getElementById('trendCard').hidden), 'R6-2: ... and its History chart is still there when the page is opened again', await v.evaluate(() => document.getElementById('trendWaitTxt').textContent));
  check(v.errors.length === 0, 'no error', v.errors);
}
