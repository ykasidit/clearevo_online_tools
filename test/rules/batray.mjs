// BatRay by ClearEvo.com - the tool's parameters for the shared static-analysis and house-rule tests (tests)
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
// Read by test/common/*.test.js through the batray_*.test.js symlinks. Ceilings are ratchets: a file may only get
// better; to lower one, convert the code, never widen the number without a reason next to it.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';

export default {
  name: 'BatRay', dir: 'public/batray',
  vendored: ['mp4-muxer.js', 'uplot.js', 'sqlite3.js', 'qrcode.js'],
  typedSkip: ['sw.js'],                                                  // outside the tsconfig (a classic worker script)
  globals: { cast: 'readonly', chrome: 'readonly', uPlot: 'readonly', qrcode: 'readonly' },
  uiExtra: [],                                                           // paint functions beyond the shared UI_CALLEE list
  i18n: 'i18n.js',
  typecheck: {
    // TS2339 ("property does not exist") is a bug on our own objects and noise on DOM elements the checker sees as a
    // bare Element/HTMLElement: those messages are allowed by pattern
    allow2339: /on type '(HTMLElement|Element|PerformanceEntry \| \{\}|Error|\{\}|Publisher|\(p: any\) => void)'/,
    ceilings: {
      'app.js': [16, 'querySelector results typed Element, setAttribute(boolean), a Publisher field set by the app, a function used as a bag'],
      'alerts.js': [9, 'form elements read as HTMLElement'],
      'live.js': [6, 'Error with status/body, ice config literal, a Publisher hook set by the app'],
      'tv.js': [5, 'Error with code, VideoEncoderConfig literal'],
      'storage-logic.js': [15, 'default {} parameters: JSDoc types pending'],
      'sync.js': [0, ''],
    },
    mustCover: 'app.js',
  },
  house: {
    // the first-party I/O shells (logic modules are checked for purity; vendored files are not ours)
    shells: ['app.js', 'live.js', 'tv.js', 'jkbms.js', 'conn.js', 'history.js', 'history-worker.js', 'history-chart.js', 'alerts.js', 'demo.js'],
    // `.then(` chains, async callbacks, hand-rolled Promises: none left in any shell since 0.9.85 (the app shell's round 3:
    // the cast flow, the wake lock, the reach hold, the sheet answer and the log upload are loops / latches; buttons that
    // await go through onTap(), one run at a time). A new one fails here.
    then: {},
    asyncCb: {},
    promise: {},
    // timers belong to sync.js (sleep / select); what stays is fire-and-forget UI that no loop waits on
    timers: { 'app.js': [7, 'one-shot UI timers no flow waits on: the toast hide, three blob URL revokes after a download, two reloads after a settings restore / reset, the copy-label reset'] },
    // innerHTML built with interpolated values: BatRay's are language-table strings and numbers, never a BMS string
    innerHtml: { 'alerts.js': [1, 'the settings form: language-table strings and numbers; the four strings from storage (ntfy server, topic, token, watchdog name) go through esc() - a gate below holds that'], 'app.js': [6, 'sheet and chip templates filled from T (the language table) and formatted numbers; the BMS name goes through textContent'] },
    logic: (f) => /-logic\.js$/.test(f) || f === 'trend.js',          // the pure modules
    logicMin: 12,
    sync: 'sync.js',
    // BatRay-specific gates: the lifecycle loops in live.js, the boundary callbacks, the identity re-checks
    custom(test, h) {
      test('the quiet tone is ONE loop (0.9.106, Fable review): only toneRun plays / pauses the element, writes toneS and the setting; callbacks only push', () => {
        const app = h.strip(h.read('app.js'));
        const a = app.indexOf('async function toneRun()'), b = app.indexOf("document.addEventListener('pointerdown'", a);
        assert.ok(a > 0 && b > a, 'toneRun and the boundary after it');
        const loop = app.slice(a, b), rest = app.slice(0, a) + app.slice(b);
        assert.equal((app.match(/async function toneRun\(\)/g) || []).length, 1, 'one loop');
        for (const [re, what] of [[/toneEl\.(play|pause)\(/, 'plays or pauses the element'], [/toneEvent\(|toneSet\(/, 'writes toneS'], [/toneOnNow\s*=[^=]/, 'writes the setting'], [/localStorage\.setItem\(TONE_KEY/, 'stores the setting']]) {
          assert.ok(re.test(loop), `the loop ${what}`);
          const outside = rest.replace(/let toneOnNow = true[^\n]*\n/, '').replace(/try \{ toneOnNow = toneOn\([^\n]*\n/, '');
          assert.ok(!re.test(outside), `only the loop ${what}`);
        }
        assert.ok(!/toneS\.\w+\s*(=[^=]|\+\+|--)/.test(app), 'no direct write to toneS (toneEvent / toneSet do it, in the loop)');
        assert.ok(/retry\.left\(\)/.test(loop) && /deadline\(/.test(loop) && !/retryAt/.test(app), 'the back-off is a deadline(), not a Date.now() sum');
        assert.ok(/if \(retry && toneWantNow\(\)\.want\) arms\.due/.test(loop), 'the back-off is armed only while the tone is wanted (no spin)');
        assert.ok(/const w = toneWantNow\(\), playing = tonePlaying\(\);/.test(loop), 'each turn reads whether the element really plays');
        assert.ok(/setActionHandler\(a, on \?/.test(app), 'the media handlers are cleared when the tone stops');
      });
      test('no location: no first-party BatRay file reads a position (owner 2026-10-06: "drop all location stuff"; the site also sends Permissions-Policy geolocation=())', () => {
        const dir = new URL('../../public/batray/', import.meta.url);
        const files = readdirSync(dir).filter((f) => /\.(js|html)$/.test(f) && !['mp4-muxer.js', 'uplot.js', 'sqlite3.js', 'qrcode.js'].includes(f));
        assert.ok(files.includes('app.js') && files.includes('index.html'), files.join(' '));
        for (const f of files) {
          const src = h.strip(h.read(f));
          assert.ok(!/navigator\.geolocation|getCurrentPosition|watchPosition|['"]geolocation['"]/.test(src), `${f}: reads a position`);
          assert.ok(!/location-logic/.test(src), `${f}: imports the removed location module`);
        }
      });
      test('the Bluetooth connection is ONE loop per pack (0.9.83): conn.js is its only writer, app.js only tells it, jkbms.js only sets Flags at the GATT boundary', () => {
        const conn = h.strip(h.read('conn.js')), app = h.strip(h.read('app.js')), bms = h.strip(h.read('jkbms.js'));
        assert.equal((conn.match(/async run\(signal\)/g) || []).length, 1, 'one run(signal)');
        assert.ok(/start\(\) \{\s*if \(this\.task !== null\) return;/.test(conn), 'start() refuses a second loop');
        assert.ok(/stop\(\) \{ if \(this\.ac\) this\.ac\.abort\(\);/.test(conn), 'stop() aborts it');
        assert.ok(!/\bcs\.\w+\s*(=[^=]|\+\+|--|[-+*]=)|\.cs\s*=[^=]/.test(app), 'app.js writes no connection state (it reads p.cs and calls p.conn.tell)');
        assert.ok(!/connAct|connEvent|watchLinks|reTimer|gapTimer|attemptTicker/.test(app), 'the event machine and its timers are gone');
        assert.ok(!/\bset(Timeout|Interval)\(|new Promise\(/.test(conn + bms), 'the loop waits through sync.js only; the port keeps no timers');
        const cb = bms.match(/addEventListener\('(gattserverdisconnected|characteristicvaluechanged)'[^\n]*/g) || [];
        assert.equal(cb.length, 2, cb.join('\n'));
        assert.ok(/down\.set\(true\)/.test(cb[0]) && !/_emit|await|this\.\w+\(/.test(cb[0].replace(/this\.down\.set\(true\)/, '')), `the disconnect callback only sets the Flag: ${cb[0]}`);
      });
      test('no module that a worker imports the usual way waits at its top level: the messages sent meanwhile were lost and the history never opened (2026-12-29)', () => {
        const seen = new Set(), walk = (f) => { if (seen.has(f)) return; seen.add(f); const src = h.strip(h.read(f)); for (const m of src.matchAll(/^(?:import|export)[^;]*?from '\.\/([\w-]+\.js)'/gm)) walk(m[1]); };
        walk('history-worker.js');
        assert.ok(seen.has('sync.js'), [...seen].join(' '));
        for (const f of seen) if (f !== 'sqlite3.js') assert.ok(!/^(?:const|let|await)[^\n]*\bawait /m.test(h.strip(h.read(f))) && !/^await /m.test(h.strip(h.read(f))), `${f} has a top-level await`);
      });
      test('a channel arm of select() only waits (ready) and the loop takes the item after it won - next() inside a select loses the item whenever another arm wins the same turn (review 2026-11-01)', () => {
        for (const f of ['app.js', 'live.js', 'conn.js', 'tv.js']) {
          const src = h.strip(h.read(f));
          // every select( call through the end of its arms object (multi-line too), and every arms object built
          // beside it (`const arms = { ... }`): no arm may take from a channel
          const lines = src.split('\n'), bad = [];
          lines.forEach((l, i) => {
            if (!/\bselect\(|\barms\s*=\s*\{/.test(l)) return;
            let t = '', depth = 0, k = i;
            do { t += lines[k] + '\n'; depth += (lines[k].match(/[({]/g) || []).length - (lines[k].match(/[)}]/g) || []).length; k++; } while (k < lines.length && depth > 0 && k - i < 40);
            if (/=>\s*[\w.]*\.next\(|=>\s*this\.next\(/.test(t)) bad.push(`${f}:${i + 1} ${l.trim().slice(0, 80)}`);
          });
          assert.deepEqual(bad, [], `${f}: a Channel.next() as a select arm`);
        }
      });
      test('app.js reads the store\'s backend after `await hist.ready`, never the ready value (a store that opened on a later try was dropped for the session - Fable review 2026-11-01)', () => {
        const src = h.strip(h.read('app.js'));
        assert.ok(!/=\s*await hist\.ready/.test(src), 'a backend taken from hist.ready');
        assert.ok(/histS\.backend = hist\.backend/.test(src) && /logS\.backend = hist\.backend/.test(src), 'both inits read hist.backend');
      });
      test('0.9.85: the cast flow, the wake lock and the reach hold are one loop each - the platform calls happen only inside their loop, the old timers and generation counters are gone', () => {
        const src = h.strip(h.read('app.js'));
        const body = (name) => { const i = src.indexOf(`async function ${name}(`); assert.ok(i >= 0, name); const k = src.indexOf('\n}\n', i); return src.slice(i, k); };
        const outside = (needle, fn) => src.split(needle).length - 1 - (body(fn).split(needle).length - 1);
        assert.equal(outside('requestSession(', 'castFlow'), 0, 'a cast picker request outside the cast flow');
        assert.equal(outside('.loadMedia(', 'castFlow'), 0, 'a cast load outside the cast flow');
        assert.equal(outside('wakeLock.request(', 'wakeRun'), 0, 'a wake lock request outside the wake loop');
        assert.ok(!/castGen|castWaiters|castLoad\b|wakeRetryTimer|reachTimer|sheetResolve|logFlushing/.test(src), 'a timer, a generation counter or a boolean single-flight came back');
        assert.ok(/castRun !== null/.test(src) && /wakeTask === null/.test(src) && /reachTask === null/.test(src), 'each loop is started once through its handle');
        assert.ok(/function onTap\(/.test(src) && !/addEventListener\([^)]*async/.test(src), 'a handler that awaits goes through onTap (one run per control)');
      });
      test('0.9.109: a wait inside the cast flow\'s sheet loop carries one deadline - its wait() re-arms every 500 ms tick, so a relative ms per arm never ran out (every first Cast tap hit the 20 s timeout, owner\'s log 2026-12-02)', () => {
        const src = h.strip(h.read('app.js'));
        const i = src.indexOf('async function castFlow('), k = src.indexOf('\n}\n', i), body = src.slice(i, k);
        const bad = body.split('\n').filter((l) => /\bwait\(\(s\)\s*=>/.test(l) && /\bms\b/.test(l) && !/\.left\(\)/.test(l));
        assert.deepEqual(bad, [], 'an arm with a relative ms inside wait()');
        assert.ok(/castFlip\.wait\(true, \{ signal: s, ms: flipBy\.left\(\) \}\)/.test(body), 'the discovery wait counts down one deadline');
      });
      test('0.9.109: the TV frame loop sleeps until the next slot of the real clock and stamps frames by it (a hidden tab ran the stream at half speed, owner\'s log 2026-12-02)', () => {
        const src = h.strip(h.read('tv.js'));
        assert.ok(/frameStep\(this\.fc, this\.now\(\)/.test(src) && /timestamp: f\.timestampUs/.test(src), 'frames stamped by the frame clock');
        assert.ok(/held \? 1000 \/ this\.fps : Math\.max\(MIN_SLEEP_MS, frameDelayMs\(this\.fc/.test(src), 'the loop sleeps until the next slot (a frame period only while the encoder is held), not a fixed period');
      });
      test('0.9.110: the phones\' own preview never counts as a TV, a viewer request is budgeted before its decrypt, an ask is owned by identity (Fable review round 2)', () => {
        const app = h.strip(h.read('app.js')), live = h.strip(h.read('live.js'));
        assert.ok(/startPreview\(v, tvPreviewLink\(s\.url\)\)/.test(app) && !/startPreview\(v, s\.url\)/.test(app), 'the preview asks the playlist with ?preview=1 (the relay leaves pullAgeS alone for it, F1)');
        assert.ok(/reqAdmit\(this\.reqGate[\s\S]{0,200}decrypt\(/.test(live) && !/this\.log\('live: a viewer request could not be decrypted/.test(live), 'requests are budgeted per viewer before the decrypt and drops are summarised (F4)');
        assert.ok(/if \(w\.cancelled \|\| tvS\.phase !== 'starting'\) return null/.test(app) && /function endAsk\(/.test(app), 'an ask that ended (Cancel, Stop, a newer ask) never runs on (F13)');
        assert.ok(!/now: Date\.now\(\) \}\) === 'stop'/.test(app) && /tvReqDecision\(tvReqS, \{[^}]*\bnow\b[^}]*\}/.test(app) && /const now = performance\.now\(\), live = /.test(app), 'the request and idle clocks are monotonic (F12)');
        assert.ok(/pub\.backlog\(\) > xferBacklog\(!!\(tv && tv\.state\.live\)\)/.test(app), 'a history transfer paces itself under the TV\'s yield line while a TV stream runs (round 3, G3)');
        const tvjs = h.strip(h.read('tv.js'));
        assert.ok(/probe: \(\) => VideoEncoder\.isConfigSupported\(cfg\), late: \(s\) => sleep\(probeBy\.left\(\), s\)/.test(tvjs) && !/await VideoEncoder\.isConfigSupported/.test(tvjs), 'the codec probe is bounded and stoppable (round 3, G8)');
      });
      test('alerts.js: settings strings from storage are escaped in the form (a restored settings file must not script the page - Fable review 2026-11-01)', () => {
        const src = h.strip(h.read('alerts.js'));
        assert.ok(!/value="\$\{(n|w|settings)\./.test(src), 'a settings value into markup without esc()');
        assert.ok((src.match(/value="\$\{esc\(/g) || []).length >= 4, 'server, topic, token, watchdog name escaped');
      });
      test('lifecycle loops: each link class has exactly one run(signal), start() refuses a second loop, stop() aborts it', () => {
        const src = h.strip(h.read('live.js'));
        const classes = src.split(/^export class /m).slice(1);
        const withLoops = classes.filter((c) => /async run\(signal\)/.test(c));
        assert.equal(withLoops.length, 2, 'Publisher and Viewer are loops');
        for (const c of withLoops) {
          const name = c.split(/\s/)[0];
          assert.equal(h.count(c, /async run\(signal\)/g), 1, `${name}: one run()`);
          assert.ok(/if \(this\.task !== null\) return/.test(c), `${name}: start() must refuse a second loop (one owner)`);
          assert.ok(/this\.task = (this\.run\(this\.ac\.signal\)|supervise\(this, '\w+', this\.ac\.signal\))/.test(c), `${name}: start() launches run() under an AbortController (directly or through supervise(), which restarts it after a throw)`);
          assert.ok(/this\.ac\.abort\(\)/.test(c), `${name}: stop() aborts the loop`);
          assert.ok(/isAbort\(e\)\) throw e/.test(c), `${name}: the loop lets the stop signal through its catch`);
        }
        assert.ok(!/attemptOwns|linkEvent\(|RTCPeerConnection|connectSfu|offerP2P/.test(src), 'the ownership token, the event machine and the WebRTC transports are gone: one socket loop is the owner');
      });
      test('every wait in the live link takes the stop signal', () => {
        const src = h.strip(h.read('live.js'));
        const calls = src.match(/\b(sleep|select)\([^;]*?\)|\.(wait|next|ready)\(\{?[^;]*?\)/g) || [];
        assert.ok(calls.length >= 12, `found ${calls.length} waits`);
        for (const c of calls) assert.ok(/\bsignal\b|\(s\)|, s\)|: s \}/.test(c), `a wait without the stop signal: ${c.slice(0, 80)}`);
      });
      test('callbacks at the platform boundary only set a flag, push a channel, log or drop - never the loop\'s state', () => {
        const src = h.strip(h.read('live.js'));
        const lines = src.split('\n').filter((l) => /\.on[a-z]+ = |addEventListener\(/.test(l));
        assert.ok(lines.length >= 5, `${lines.length} boundary callbacks (the socket's four and the two net listeners)`);
        for (const l of lines) assert.ok(!/state\.(live|error|path|retryIn)\b/.test(l), `a callback writes the loop's state: ${l.trim().slice(0, 100)}`);
      });
      test('the shells re-check identity after a start that awaited (publisher !== pub, tv !== t) until those flows are loops (round 3)', () => {
        const src = h.strip(h.read('app.js'));
        assert.ok(h.count(src, /publisher !== pub/g) >= 2); assert.ok(h.count(src, /tv !== t\b/g) >= 2);
      });
      test('a hist-file envelope reaches rxChunk as its payload and only an assembled file reaches the store (viewer log 2026-10-04)', () => {
        const src = h.strip(h.read('app.js'));
        assert.ok(/if \(env\.k === 'hist-file'\) \{ rxHistFile\(env\); return; \}/.test(src));
        const fn = src.slice(src.indexOf('function rxHistFile('), src.indexOf('async function storeReceived('));
        assert.ok(/const c = env\.v \|\| \{\};/.test(fn) && /rxChunk\(histS, c(, Date\.now\(\))?\)/.test(fn) && /r\.action === 'file'\) storeReceived\(r\.file\)/.test(fn) && /r\.action === 'drop'/.test(fn), fn.slice(0, 400));
      });
      test('the wake lock request is announced to the state before the await (one in flight)', () => {
        const src = h.strip(h.read('app.js'));
        const i = src.indexOf('navigator.wakeLock.request('); assert.ok(i > 0);
        assert.ok(/wakeRequestStart\(wakeS\)/.test(src.slice(Math.max(0, i - 400), i)), 'wakeRequestStart(wakeS) must precede the request in the same function');
      });
    },
  },
};
