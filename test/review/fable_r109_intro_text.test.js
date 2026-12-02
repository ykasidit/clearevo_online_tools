// BatRay by ClearEvo.com - review 0.9.109 (Fable, round 1), F11: the TV card states two different delays, and the smaller one is not what the log shows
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
//
// index.html (the text before the language is applied) says the TV picture is "about 20 s behind"; i18n.js EN says
// "a few seconds behind" (TH the same) for the same key, tvIntro. The owner's log of 2026-12-02 has the TV's player
// clock at 6062 s when segment 6075 was uploaded - about 14 s behind, and the relay hands a new TV 8 one-second
// segments before anything fresh. Older than 0.9.109 (both texts date from before it), but it is the first line of
// the card this release reworded "so it does not say more than is true".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { I18N } from '../../public/batray/i18n.js';

test('F11 the TV card says one thing about how far behind the TV is, in the page and in both languages, and not "a few seconds"', () => {
  const html = readFileSync(new URL('../../public/batray/index.html', import.meta.url), 'utf8');
  const m = /data-i18n="tvIntro">([^<]*)</.exec(html);
  assert.ok(m, 'the static tvIntro text is in index.html');
  const page = /(about \d+ s|a few seconds) behind/.exec(m[1]), en = /(about \d+ s|a few seconds) behind/.exec(I18N.en.tvIntro);
  assert.ok(page && en, `both name a delay: page "${page && page[0]}", i18n "${en && en[0]}"`);
  assert.equal(en[0], page[0], 'index.html and i18n.js EN disagree');
  assert.ok(!/a few seconds behind/.test(I18N.en.tvIntro) && !/ไม่กี่วินาที/.test(I18N.th.tvIntro), 'the log shows about 14 s on a cast TV, not a few seconds');
});
