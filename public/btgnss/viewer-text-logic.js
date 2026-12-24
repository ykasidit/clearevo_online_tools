// Bluetooth GNSS live viewer by ClearEvo.com - the viewer page's own words, English and Japanese (the app's screen has its own)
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
//
// Pure: vt(ja, english, args). The Japanese is machine-assisted, corrections welcome (as the app's).
const JA = {
  'Live': 'ライブ',
  'Opening ...': '開いています...',
  'Waiting for the phone': 'スマートフォンを待っています',
  'Last seen {s} s ago': '最終受信: {s} 秒前',
  'Last seen {m} min ago': '最終受信: {m} 分前',
  'Last seen {h} h {m} min ago': '最終受信: {h} 時間 {m} 分前',
  'Sharing stopped': '共有は停止しました',
  'Cannot read: wrong key': '読めません: キーが違います',
  'relay not reached, trying again': '中継サーバーに接続できません。再試行中',
  'Nothing has arrived from this phone yet. It appears here as soon as it shares.': 'このスマートフォンからはまだ何も届いていません。共有が始まると、ここに表示されます。',
  'The phone stopped sharing. If it starts again with the same link, it appears here.': 'スマートフォンが共有を停止しました。同じリンクで再開すると、ここに表示されます。',
  'The key in this link does not match what the phone sends. Ask for the full link, with the part after the #.': 'このリンクのキーは、スマートフォンが送っているデータと合いません。# の後ろも含む完全なリンクをもらってください。',
  'When it was last seen, this phone was not connected to a receiver.': '最後に受信したとき、このスマートフォンは受信機に接続していませんでした。',
  'The phone is sharing, but it is not connected to a receiver now.': 'スマートフォンは共有中ですが、今は受信機に接続していません。',
  'No phone yet: open a share link from the Bluetooth GNSS app, or paste one below.': 'まだ何もありません。Bluetooth GNSS アプリの共有リンクを開くか、下に貼り付けてください。',
  'Phone {n}': 'スマートフォン {n}',
  'Phone': 'スマートフォン',
  'All on a map': '地図にすべて表示',
  'More': 'その他',
  'Phones': 'スマートフォン',
  'Add another phone: paste its full share link': '別のスマートフォンを追加: 共有リンク全体を貼り付け',
  'Add': '追加',
  'Remove this phone': 'このスマートフォンを外す',
  'That phone is already here.': 'そのスマートフォンはすでに表示されています。',
  'At most 8 phones on one page.': '1 ページに表示できるのは 8 台までです。',
  'That is not a share link (it needs ?view= and #k=).': '共有リンクではありません（?view= と #k= が必要です）。',
  'No position from any phone yet.': 'まだどのスマートフォンからも位置が届いていません。',
  'The map is not available in this browser.': 'このブラウザでは地図を表示できません。',
  'You see the screen of the sharing phone; nothing here changes anything on it. End-to-end encrypted: the key is in this page\'s address after the #, which the browser never sends to a server, so the relay cannot read what it passes on.':
    '共有しているスマートフォンの画面を表示しています。ここでの操作で相手側が変わることはありません。エンドツーエンドで暗号化されています。キーはこのページのアドレスの # の後ろにあり、ブラウザがサーバーに送ることはないため、中継サーバーは内容を読めません。',
  'The screen of the sharing phone': '共有しているスマートフォンの画面',
};

/** @param {boolean} ja @param {string} en @param {Record<string, string|number>} [args] */
export function vt(ja, en, args) {
  let s = ja && Object.prototype.hasOwnProperty.call(JA, en) ? JA[en] : en;
  if (args) for (const [k, v] of Object.entries(args)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
export const WORDS = Object.freeze(Object.keys(JA));
