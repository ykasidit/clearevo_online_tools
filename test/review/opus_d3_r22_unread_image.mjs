// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): an image that cannot be read is said to be not the scan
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
// WHAT IS WRONG: placeFind swallows a failed read of the very image the link names (a scratched CD, a file moved away) and
// goes on; with no other candidate the bar then says "This is not the scan of the shared link: none of its images has the
// same SHA-256". Nothing was compared: the image was never read. (Also in general only the candidates are hashed - the
// images with the link's series number and place - so "none of its images" is more than was checked.)
// WHO IT HURTS: a receiver with the right disc, told as a fact that it is the wrong scan.
// EXPECTED: the bar says the image could not be read, or at least does not claim that this is another scan.
// WHERE: public/dicom/app.js placeFind (catch), openRun / placeGo (plNoMatch).
//
// Runner: test/review/opus_d3_r22_run.sh. Data: gen_dicom.py's vol_* phantom.
import { H, DESK, VOL, person, openVol, drop, until, shareLink, hashOf, click, evalJs, txt, sleep, check, done } from './opus_d3_r22_lib.mjs';

await person(DESK);
await openVol('VOL axial');
await until(`!document.getElementById('slice').disabled`);
for (let i = 0; i < 4; i++) { await click('bNext'); await sleep(150); }   // not the image every open shows first
const img = await evalJs(`${H}.cur.instances[${H}.idx].name`), link = await shareLink();
await person(DESK, hashOf(link));
// the one file gives its header (a slice of it) but not the whole of itself, as a bad sector further in does
await evalJs(`(() => { const read = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = function () { return this instanceof File && this.name === ${JSON.stringify(img)} ? new Promise((_, no) => setTimeout(() => no(new DOMException('The requested file could not be read', 'NotReadableError')), 30)) : read.call(this); }; return 1; })()`);
await drop(VOL);
check('setup: the same scan opens', await until(`${H}.series().length === 3 && !!${H}.frame`));
await sleep(800);
const said = await txt('placeTxt');
check('the right scan with one image unreadable is not called another scan', !/not the scan/i.test(said), said);
done();
