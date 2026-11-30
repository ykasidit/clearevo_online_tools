// BatRay by ClearEvo.com - service worker (notifications, and the "reader stopped" push)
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

// BatRay service worker: here so Chrome on Android can show notifications (the Notification constructor is not
// allowed on Android; showNotification is), and since 0.9.73 for the "reader stopped" push: the relay sends a push
// with no data when a sharing reader's page has been offline 3 minutes; this shows the notification the page left in
// the cache (its words, its language), and a tap opens the reader page, which resumes after its 30 s countdown.
const PUSH_CONFIG = '/batray/push-config';
const FALLBACK = { title: 'BatRay: the reader stopped', body: 'The reader page has been offline for 3 minutes. Tap to reopen it.', url: '/batray/?from=push' };
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function pushConfig() {
  try { const r = await (await caches.open('batray-push')).match(PUSH_CONFIG); if (r) return { ...FALLBACK, ...(await r.json()) }; } catch { /* no cache: the fallback words */ }
  return FALLBACK;
}
async function showStopped() {
  const cfg = await pushConfig();
  await self.registration.showNotification(cfg.title, { body: cfg.body, tag: 'batray-reader-stopped', renotify: true, requireInteraction: true, icon: '/batray/icon-192.png', data: { url: cfg.url, push: true } });
}
self.addEventListener('push', (e) => e.waitUntil(showStopped()));

// The reader page in the background (0.9.104, owner's reader 2026-11-29: a search tab came to the front and Chrome
// froze BatRay 60 s later). The page asks on its hide; this waits AWAY_WAIT_MS and shows the notification only if that
// page is still there and still hidden (a page closed on purpose is gone from the client list). At the freeze the words
// change to "the readings have stopped"; the page coming back clears it. A tap brings that very tab to the front.
const AWAY_TAG = 'batray-reader-away';
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function awayShow(id, m, waitMs) {
  if (waitMs > 0) await pause(Math.min(5000, waitMs));
  const c = id ? await self.clients.get(id) : null;
  if (!c || (c.visibilityState !== 'hidden' && !(m.test && c.url.includes('test')))) return;   // closed, or back already
  await self.registration.showNotification(String(m.title || 'BatRay'), { body: String(m.body || ''), tag: AWAY_TAG, renotify: true, requireInteraction: true, icon: '/batray/icon-192.png', data: { client: id, away: true } });
}
async function awayClear() {                    // the reader is in front: its background notice and the relay's "stopped" are both stale
  for (const n of await self.registration.getNotifications({ tag: AWAY_TAG })) n.close();
  for (const n of await self.registration.getNotifications({ tag: 'batray-reader-stopped' })) n.close();
}
self.addEventListener('message', (e) => {
  const m = e.data || {}, id = e.source && e.source.id;
  if (m.type === 'reader-hidden') e.waitUntil(awayShow(id, m, Number(m.waitMs) || 0));
  else if (m.type === 'reader-frozen') e.waitUntil(awayShow(id, m, 0));
  else if (m.type === 'reader-visible') e.waitUntil(awayClear());
});

/** A tap: the push opens (or brings up) the READER page; the background notice brings up its own tab; any other
 *  notification brings up any BatRay page. */
async function openFor(data) {
  if (data && data.away && data.client) { const c = await self.clients.get(data.client); if (c) return c.focus(); }
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const reader = list.find((c) => c.url.includes('/batray/') && !c.url.includes('view='));
  const any = list.find((c) => c.url.includes('/batray/'));
  if (data && data.push) return reader ? reader.focus() : self.clients.openWindow(data.url || FALLBACK.url);
  if (data && data.away) return reader ? reader.focus() : self.clients.openWindow('/batray/');   // its tab is gone: the reader, never a viewer
  return any ? any.focus() : self.clients.openWindow('/batray/');
}
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(openFor(e.notification.data));
});
