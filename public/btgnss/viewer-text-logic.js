// Bluetooth GNSS live viewer by ClearEvo.com - the viewer page's own words, English, Japanese and Chinese (the app's screen has its own)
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
// Pure: vt(lang, english, args). The translations are machine-assisted, corrections welcome (as the app's).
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

// Chinese: [Simplified, Traditional for Taiwan, Traditional for Hong Kong]
/** @type {Record<string, string[]>} */
const ZH = {
  'Live': ['实时', '即時', '即時'],
  'Opening ...': ['正在打开...', '正在開啟...', '正在開啟...'],
  'Waiting for the phone': ['正在等待手机', '正在等待手機', '正在等待手機'],
  'Last seen {s} s ago': ['{s} 秒前收到数据', '{s} 秒前收到資料', '{s} 秒前收到資料'],
  'Last seen {m} min ago': ['{m} 分钟前收到数据', '{m} 分鐘前收到資料', '{m} 分鐘前收到資料'],
  'Last seen {h} h {m} min ago': ['{h} 小时 {m} 分钟前收到数据', '{h} 小時 {m} 分鐘前收到資料', '{h} 小時 {m} 分鐘前收到資料'],
  'Sharing stopped': ['已停止共享', '已停止分享', '已停止分享'],
  'Cannot read: wrong key': ['无法读取：密钥不正确', '無法讀取：金鑰不正確', '無法讀取：密鑰不正確'],
  'relay not reached, trying again': ['无法连接中继服务器，正在重试', '無法連上中繼伺服器，正在重試', '無法連接中繼伺服器，正在重試'],
  'Nothing has arrived from this phone yet. It appears here as soon as it shares.': ['尚未收到这部手机的数据。它开始共享后就会显示在这里。', '尚未收到這支手機的資料。它開始分享後就會顯示在這裡。', '尚未收到這部手機的資料。它開始分享後就會顯示在這裡。'],
  'The phone stopped sharing. If it starts again with the same link, it appears here.': ['这部手机已停止共享。如果用同一链接再次共享，就会显示在这里。', '這支手機已停止分享。如果用同一個連結再次分享，就會顯示在這裡。', '這部手機已停止分享。如果用同一個連結再次分享，就會顯示在這裡。'],
  'The key in this link does not match what the phone sends. Ask for the full link, with the part after the #.': ['此链接中的密钥与手机发送的数据不匹配。请索取完整链接，包括 # 后面的部分。', '這個連結中的金鑰與手機傳送的資料不符。請索取完整連結，包括 # 後面的部分。', '這個連結中的密鑰與手機傳送的資料不符。請索取完整連結，包括 # 後面的部分。'],
  'When it was last seen, this phone was not connected to a receiver.': ['最后一次收到数据时，这部手机未连接接收机。', '最後一次收到資料時，這支手機未連線到接收機。', '最後一次收到資料時，這部手機未連接接收機。'],
  'The phone is sharing, but it is not connected to a receiver now.': ['手机正在共享，但目前未连接接收机。', '手機正在分享，但目前未連線到接收機。', '手機正在分享，但目前未連接接收機。'],
  'No phone yet: open a share link from the Bluetooth GNSS app, or paste one below.': ['还没有手机：请打开 Bluetooth GNSS 应用的共享链接，或在下方粘贴。', '還沒有手機：請開啟 Bluetooth GNSS 應用程式的分享連結，或在下方貼上。', '還沒有手機：請開啟 Bluetooth GNSS 應用程式的分享連結，或在下方貼上。'],
  'Phone {n}': ['手机 {n}', '手機 {n}', '手機 {n}'],
  'Phone': ['手机', '手機', '手機'],
  'All on a map': ['在地图上显示全部', '在地圖上顯示全部', '在地圖上顯示全部'],
  'More': ['更多', '更多', '更多'],
  'Phones': ['手机', '手機', '手機'],
  'Add another phone: paste its full share link': ['添加另一部手机：粘贴完整的共享链接', '新增另一支手機：貼上完整的分享連結', '新增另一部手機：貼上完整的分享連結'],
  'Add': ['添加', '新增', '新增'],
  'Remove this phone': ['移除这部手机', '移除這支手機', '移除這部手機'],
  'That phone is already here.': ['这部手机已在此页面。', '這支手機已在這個頁面。', '這部手機已在這個頁面。'],
  'At most 8 phones on one page.': ['一个页面最多显示 8 部手机。', '一個頁面最多顯示 8 支手機。', '一個頁面最多顯示 8 部手機。'],
  'That is not a share link (it needs ?view= and #k=).': ['这不是共享链接（链接中应有 ?view= 和 #k=）。', '這不是分享連結（連結中應有 ?view= 和 #k=）。', '這不是分享連結（連結中應有 ?view= 和 #k=）。'],
  'No position from any phone yet.': ['尚未收到任何手机的位置。', '尚未收到任何手機的位置。', '尚未收到任何手機的位置。'],
  'The map is not available in this browser.': ['此浏览器无法显示地图。', '這個瀏覽器無法顯示地圖。', '這個瀏覽器無法顯示地圖。'],
  'You see the screen of the sharing phone; nothing here changes anything on it. End-to-end encrypted: the key is in this page\'s address after the #, which the browser never sends to a server, so the relay cannot read what it passes on.': ['您看到的是共享手机的屏幕；在这里的操作不会改变那部手机上的任何内容。端到端加密：密钥在本页地址的 # 之后，浏览器从不将其发送到服务器，因此中继服务器无法读取它转发的内容。', '您看到的是分享手機的畫面；在這裡的操作不會改變那支手機上的任何內容。端對端加密：金鑰在本頁網址的 # 之後，瀏覽器從不將它傳送到伺服器，因此中繼伺服器無法讀取它轉送的內容。', '您看到的是分享手機的畫面；在這裡的操作不會改變那部手機上的任何內容。端對端加密：密鑰在本頁網址的 # 之後，瀏覽器從不將它傳送到伺服器，因此中繼伺服器無法讀取它轉送的內容。'],
  'The screen of the sharing phone': ['共享手机的屏幕', '分享手機的畫面', '分享手機的畫面'],
};
const ZH_AT = { 'zh-CN': 0, 'zh-TW': 1, 'zh-HK': 2 };

/** The app's rule for one browser language (i18n-logic.js langOfTag), or null. @param {string} tag */
function langOfTag(tag) {
  const p = String(tag).toLowerCase().split(/[-_]/);
  if (p[0] === 'ja' || p[0] === 'en') return p[0];
  if (p[0] !== 'zh' && p[0] !== 'yue' && p[0] !== 'cmn') return null;
  if (p.includes('hans') || p.includes('cn') && !p.includes('hant')) return 'zh-CN';
  if (p.includes('hk') || p.includes('mo') || p[0] === 'yue') return 'zh-HK';
  return p.includes('tw') || p.includes('hant') ? 'zh-TW' : 'zh-CN';
}

/** The page's language: the first of the reader's browser languages it has, as the app's screen inside it: en, ja,
 *  zh-CN, zh-TW or zh-HK. @param {string|readonly string[]} tags */
export function pageLang(tags) {
  for (const t of typeof tags === 'string' ? [tags] : tags) {
    const l = langOfTag(t);
    if (l !== null) return l;
  }
  return 'en';
}

/** @param {string} lang @param {string} en @param {Record<string, string|number>} [args] */
export function vt(lang, en, args) {
  const known = Object.prototype.hasOwnProperty.call(JA, en);
  let s = !known || lang === 'en' ? en : lang === 'ja' ? JA[en] : ZH[en][ZH_AT[lang]];
  if (args) for (const [k, v] of Object.entries(args)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
export const WORDS = Object.freeze(Object.keys(JA));
