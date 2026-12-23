// Bluetooth GNSS live viewer by ClearEvo.com - the viewer's parameters for the shared static-analysis and house-rule
// tests (tests)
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
// Read by test/common/*.test.js through the btgnss_*.test.js symlinks (batray_merge phase 6). live-logic.js and
// sync.js are BatRay's own files (symlinks): one copy of the share format and the waits.
import assert from 'node:assert/strict';

export default {
  name: 'Bluetooth GNSS live viewer', dir: 'public/btgnss',
  vendored: [],
  typedSkip: [],
  globals: { maplibregl: 'readonly' },
  uiExtra: ['renderAll', 'renderTabs', 'renderPhone', 'renderScreen', 'renderMap', 'setText', 'keepAddress'],
  typecheck: {
    allow2339: /on type '(HTMLElement|Element|EventTarget|\{\})'/,
    ceilings: { 'app.js': [0, ''], 'viewer-logic.js': [0, ''], 'viewer-text-logic.js': [0, ''], 'sky-logic.js': [1, 'the app\'s own file (app/) copied unchanged: its MAP_STYLES.concat over a frozen tuple type, a soft finding the app\'s check allows too'],
      'trip-logic.js': [1, 'the app\'s own file copied unchanged: a number times [factor, symbol] of splitUnit, the same soft finding'] },
    mustCover: 'app.js',
  },
  house: {
    shells: ['app.js'],
    then: {},
    asyncCb: {},
    promise: {},
    timers: {},
    innerHtml: {},
    logic: (f) => /-logic\.js$/.test(f),
    logicMin: 3,
    sync: 'sync.js',
    custom(test, h) {
      test('the frame gets view states, never the key, and only from and to this origin', () => {
        const src = h.strip(h.read('app.js'));
        const posts = [...src.matchAll(/postMessage\((\{[^)]*\)?[^)]*\}), location\.origin\)/g)].map((m) => m[1]);
        assert.equal(posts.length, h.count(src, /postMessage\(/g), 'every postMessage names this origin');
        for (const p of posts) assert.ok(!/key|room|\bdev\b[^.(,]/.test(p.replace(/shownView\(dev, now\)/, '')), p);
        assert.ok(/ev\.origin !== location\.origin/.test(src));
      });
      test('one loop per phone: deviceRun under supervise, every wait takes the signal, the socket callbacks only set a Flag or push', () => {
        const src = h.strip(h.read('app.js'));
        assert.equal(h.count(src, /async function deviceRun\(dev, signal\)/g), 1);
        assert.ok(/void supervise\(dev, ac\.signal\)/.test(src));
        assert.ok(/onopen = \(\) => this\.opened\.set\(true\)/.test(src) && /onmessage = \(e\) => this\.msgs\.push\(e\.data\)/.test(src));
        assert.ok(!/\.next\(\{ signal/.test(src), 'a select arm on a Channel is ready(), never next()');
        assert.ok(!/localStorage|sessionStorage/.test(src), 'no key is stored: the links live in the address only');
        assert.ok(!/googletagmanager|gtag\(/.test(h.read('index.html')), 'no analytics on a page whose address names a room');
      });
    },
  },
};
