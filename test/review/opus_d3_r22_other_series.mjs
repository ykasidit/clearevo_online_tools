// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): a place not yet shown in 3D is put on whatever series is tapped next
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
// WHAT IS WRONG: the 3D half of a place waits in v3.placeNext until a build takes it. While it waits (the 700 KB engine
// file still loads on a slow link, positions are read, an uneven stack over HTTP asks, the place's series has too few
// images here for a 3D) the person can tap another series; the next build, of that other series, then takes the place: its
// eye, look, layers and even a Detail box around a point nobody chose in this series. Nothing drops it when the series
// changes (placeLand returns at `cur !== s` and leaves it).
// WHO IT HURTS: a receiver on mobile data who looks at another series first: an 80 mm box of it opens, not the series.
// EXPECTED: a series the person picks themselves opens as it always does, whole.
// WHERE: public/dicom/app.js placeLand, v3PlaceIn (no check that the build is of the place's series).
//
// Runner: test/review/opus_d3_r22_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, DESK, VOL, person, openVol, drop, until, built, click, shareLink, hashOf, send, v3, pickSeries, sleep, txt, check, done } from './opus_d3_r22_lib.mjs';

await person(DESK);
await openVol('VOL axial');
await click('vDetail');
await until(`!!${H}.v3.detail && ${built}`);
const link = await shareLink();

// the receiver's link: 150 KB/s, nothing cached
const net = (rate) => send('Network.emulateNetworkConditions', { offline: false, latency: rate > 0 ? 20 : 0, downloadThroughput: rate, uploadThroughput: rate });
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await net(150 * 1024);
await person(DESK, hashOf(link));
await drop(VOL);
await until(`!!${H}.cur && ${H}.cur.desc === 'VOL axial' && document.getElementById('placeBar').hidden`);
check('setup: the place\'s slice is on view while the 3D engine still loads', await v3('v3.key === null && !v3.grid'), await txt('vProgTxt'));
await pickSeries('VOL sagittal');
const ok = await until(`!!${H}.cur && ${H}.cur.desc === 'VOL sagittal' && ${built}`, 60000);
await net(-1);
await send('Network.setCacheDisabled', { cacheDisabled: false });
await sleep(300);
check('setup: the other series builds', ok);
const d = await v3('({ detail: v3.detail && v3.detail.center, aim: v3.aimP && v3.aimP.p })');
check('the series tapped opens whole, not as a Detail box around the shared point of another series', !d.detail && !d.aim, (await txt('vInfo')).split('\n').slice(-2).join(' | '));
done();
