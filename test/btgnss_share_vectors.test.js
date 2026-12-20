// Bluetooth GNSS live share - the Rust engine's share format against BatRay's live-logic.js (tests)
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
// Both ways (batray_merge phase 6): every message sealed by rust/engine share.rs (fixtures/share/rust_sealed.json,
// written by its test with SHARE_WRITE=1) opens with live-logic.js decrypt; messages sealed here with live-logic.js
// encrypt (fixtures/share/js_sealed.json, written with SHARE_WRITE=1) are opened by the Rust test. The viewer's own
// base64 helpers (public/btgnss/viewer-logic.js, over the same live-logic.js) must agree with both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { importKey, encrypt, decrypt, toB64url, fromB64url, parseShare } from '../public/batray/live-logic.js';
import * as btg from '../public/btgnss/viewer-logic.js';

const RUST = new URL('../rust/engine/fixtures/share/rust_sealed.json', import.meta.url);
const JS = new URL('../rust/engine/fixtures/share/js_sealed.json', import.meta.url);
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));

test('every Rust-sealed vector opens with live-logic.js decrypt, and with the viewer copy', async () => {
  const list = JSON.parse(fs.readFileSync(RUST, 'utf8'));
  assert.ok(list.length >= 5);
  for (const v of list) {
    const bytes = unb64(v.b);
    assert.equal(toB64url(bytes.slice(0, 12)), v.iv, 'the IV leads the message');
    const env = await decrypt(await importKey(v.key), bytes);
    assert.deepEqual(env, v.env);
    assert.deepEqual(await btg.openB64(await importKey(v.key), v.b), v.env);
  }
});

test('a Rust-sealed message refuses a wrong key, a cut and a flipped bit (WebCrypto agrees with the engine)', async () => {
  const v = JSON.parse(fs.readFileSync(RUST, 'utf8'))[1];
  const bytes = unb64(v.b);
  await assert.rejects(decrypt(await importKey('AAAAAAAAAAAAAAAAAAAAAA'), bytes));
  await assert.rejects(decrypt(await importKey(v.key), bytes.slice(0, bytes.length - 1)));
  const flipped = bytes.slice(); flipped[20] ^= 4;
  await assert.rejects(decrypt(await importKey(v.key), flipped));
  const k = await importKey(v.key);
  await assert.rejects(btg.openB64(k, b64(flipped)));
  await assert.rejects(btg.openB64(k, 'not base64 !'));
  await assert.rejects(btg.openB64(k, b64(bytes.slice(0, 10))));
});

test('live-logic.js encrypt -> the vector file the Rust test opens (SHARE_WRITE=1 rewrites it)', async () => {
  if (process.env.SHARE_WRITE) {
    const cases = [
      ['AAAAAAAAAAAAAAAAAAAAAA', { k: 'gnss', p: { id: 'gnss', name: 'JS phone' }, v: { v: 1, fix: { lat: -33.8688, lon: 151.2093 } }, t: 1766000000001 }],
      ['AAECAwQFBgcICQoLDA0ODw', { k: 'hello', p: { id: '*', name: '*' }, v: { channel: 'ทดสอบ 車' }, t: 1766000000002 }],
      ['q83vEjRWeJCrze8SNFZ4kA', { k: 'data', p: { id: 'x', name: 'BMS' }, v: { soc: 87, cells: [3301, 3302] }, t: 1766000000003 }],
    ];
    const out = [];
    for (const [key, env] of cases) out.push({ key, b: b64(await encrypt(await importKey(key), env)), env });
    fs.mkdirSync(new URL('.', JS), { recursive: true });
    fs.writeFileSync(JS, JSON.stringify(out, null, 2) + '\n');
  }
  const list = JSON.parse(fs.readFileSync(JS, 'utf8'));
  for (const v of list) assert.deepEqual(await decrypt(await importKey(v.key), unb64(v.b)), v.env);
});

test('the viewer copy seals what live-logic.js opens (a fake publisher in the browser test uses it)', async () => {
  const key = 'AAECAwQFBgcICQoLDA0ODw';
  const env = { k: 'gnss', p: { id: 'gnss', name: 'n' }, v: { a: [1, 2] }, t: 1 };
  const b = await btg.sealB64(await importKey(key), env);
  assert.deepEqual(await decrypt(await importKey(key), unb64(b)), env);
});

test('links: the engine link parses with live-logic.js; the viewer page address keeps every phone in the # part', () => {
  const room = 'r0r0r0r0r0r0r0r0r0r0r0', key = 'AAECAwQFBgcICQoLDA0ODw';
  const link = `https://www.clearevo.com/btgnss/?view=${room}#k=${key}`;
  assert.deepEqual(parseShare(link), { room, key });
  const two = btg.hrefFor('https://www.clearevo.com', [{ room, key }, { room: 'q'.repeat(22), key: 'AAAAAAAAAAAAAAAAAAAAAA' }]);
  assert.deepEqual(parseShare(two), { room, key }, 'the first phone is still a plain share link');
  assert.deepEqual(btg.devicesFromHref(two).map((d) => d.room), [room, 'q'.repeat(22)]);
  assert.equal(new URL(two).search, `?view=${room}`, 'no key in the part a server sees');
  assert.equal(toB64url(fromB64url(key)), key);
});
