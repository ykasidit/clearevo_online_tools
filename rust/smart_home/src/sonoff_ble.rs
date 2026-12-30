//! Sonoff over Bluetooth, as far as anyone has published it (the maker has not):
//! - `remote`: the R5, a six-button battery remote that only advertises. Layout from aaron13223/ha-ewelink-remote-local
//!   (MIT);
//! - `Link`: a connection to a device with the control service AAAA, known from the L2 LED strip, whose protocol
//!   RenierM26/sonoff_bluetooth (Apache-2.0) describes.
//!
//! Nothing was found that switches Sonoff's ordinary Wi-Fi plugs over Bluetooth: they stay with sonoff.rs.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use crate::{hex, sonoff};
use base64::{engine::general_purpose::STANDARD, Engine};
use rand_core::Rng;
use serde_json::{json, Value};

pub const SERVICE: &str = "0000aaaa-0000-1000-8000-00805f9b34fb";
pub const WRITE: &str = "0000bbb0-0000-1000-8000-00805f9b34fb";
pub const NOTIFY: &str = "0000bbb1-0000-1000-8000-00805f9b34fb";

const TAG: [u8; 8] = [0xFF, 0xFF, 0xEE, 0x1B, 0xC8, 0x78, 0xF6, 0x4A];
const MASK: [u8; 16] = [
    0x41, 0x92, 0x53, 0x2A, 0xFC, 0xAB, 0xCE, 0x26, 0x0D, 0x1E, 0x99, 0x78, 0x00, 0x22, 0x99, 0xDE,
];

/// An R5's advertisement (whole, from its first byte) -> {id, button 1..6, action, count}, or null for anything else. One
/// press is sent ten times and more: the same id, button, action and count again is the same press. All of them have one
/// Bluetooth address, the id tells them apart. Nothing in it is sealed: anybody near can send it.
pub fn remote(b: &[u8]) -> Value {
    if b.len() < 29 || b[3] != 0x1B || b[5..13] != TAG {
        return Value::Null;
    }
    let mut x: Vec<u8> = b[13..29].iter().zip(MASK).map(|(a, m)| a ^ m).collect();
    let r = x[15];
    x[7..15].iter_mut().for_each(|v| *v ^= r);
    let action = match x[10] {
        0 => "press",
        1 => "double",
        2 => "long",
        _ => return Value::Null,
    };
    if x[0] != 6 || x[9] > 5 {
        return Value::Null;
    }
    json!({"id": hex(&x[3..7]), "button": x[9] + 1, "action": action, "count": x[2]})
}

const HELLO: u16 = 0;
const THEIRS: u16 = 1;
const TOKEN: u16 = 2;
const RESULT: u16 = 3;
const ASK: u16 = 0x0F;
const TELL: u16 = 0x10;
const IV: [u8; 16] = *b"0000000000000000"; // the letters, as the device wants it
const PIECE: usize = 20;
const FRAME_MAX: usize = 16_384;

#[derive(PartialEq, Clone, Copy)]
enum Phase {
    Off,
    Asked,
    Told,
    Ready,
}
pub struct Link {
    id: String,
    key: String,
    account: String,
    app: String,
    phase: Phase,
    since: u64,
    rx: Vec<u8>,
}
impl std::fmt::Debug for Link {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Link") // it holds the key
    }
}

/// {id, key: the device's own api key, account: the account's}: all three from the eWeLink account.
pub fn open(o: &Value) -> Result<Link, String> {
    let s = |k: &str| o[k].as_str().filter(|x| !x.is_empty()).map(String::from);
    Ok(Link {
        id: s("id").ok_or("no device id")?,
        key: s("key").ok_or("the device key is missing")?,
        account: s("account").unwrap_or_default(),
        app: String::new(),
        phase: Phase::Off,
        since: 0,
        rx: Vec::new(),
    })
}

fn frame(cmd: u16, text: &str, key: &str) -> Vec<Value> {
    let d = sonoff::seal(key, &IV, text).into_bytes();
    let mut b = cmd.to_le_bytes().to_vec();
    b.extend((d.len() as u16).to_le_bytes());
    b.extend(d);
    b.chunks(PIECE).map(|c| STANDARD.encode(c).into()).collect()
}

/// One step of the link's one loop. o: {in: connected | closed | rx (b64: one notification) | set (params: {"switch":
/// "on"}) | tick, now: monotonic ms, t: the time in ms} -> {tx: [b64, one write each, in order], events: [{k: ready |
/// state | done | lost | error, ..}], drop: hang up}.
pub fn step(l: &mut Link, o: &Value, rng: &mut impl Rng) -> Result<Value, String> {
    let now = o["now"].as_u64().ok_or("no time")?;
    let (mut tx, mut ev, mut drop) = (Vec::new(), Vec::new(), false);
    match o["in"].as_str().unwrap_or("") {
        "connected" => {
            l.app = uuid4(rng);
            l.rx.clear();
            (l.phase, l.since) = (Phase::Asked, now);
            tx = frame(HELLO, &l.app, &l.key);
        }
        "closed" => {
            if l.phase != Phase::Off {
                ev.push(json!({"k": "lost"}));
            }
            l.phase = Phase::Off;
        }
        "rx" => {
            let b = STANDARD
                .decode(o["b64"].as_str().unwrap_or(""))
                .map_err(|_| "not base64")?;
            if l.phase != Phase::Off {
                l.rx.extend(b);
            }
            while l.rx.len() >= 4 {
                let n = 4 + usize::from(u16::from_le_bytes([l.rx[2], l.rx[3]]));
                // no command is that high: a notification was lost and this is the middle of a frame
                if n > FRAME_MAX || l.rx[1] != 0 {
                    l.rx.clear();
                    ev.push(json!({"k": "error", "why": "not a frame"}));
                    drop = true;
                    break;
                }
                if l.rx.len() < n {
                    break;
                }
                let f: Vec<u8> = l.rx.drain(..n).collect();
                if let Err(why) = took(
                    l,
                    u16::from_le_bytes([f[0], f[1]]),
                    &f[4..],
                    &mut tx,
                    &mut ev,
                ) {
                    ev.push(json!({"k": "error", "why": why}));
                    drop = l.phase != Phase::Ready;
                }
            }
        }
        "set" => {
            let p = o["params"]
                .as_object()
                .filter(|p| !p.is_empty())
                .ok_or("nothing to set")?;
            if l.phase != Phase::Ready {
                return Err("not connected".into());
            }
            let seq = o["t"].as_u64().unwrap_or(0).to_string();
            let m = json!({"sequence": seq, "userAgent": "app", "action": "update", "deviceid": l.id, "apikey": l.key, "selfApikey": l.account, "params": p});
            tx = frame(ASK, &m.to_string(), &l.key);
        }
        "tick" => {}
        _ => return Err("no such step".into()),
    }
    if matches!(l.phase, Phase::Asked | Phase::Told) && now.saturating_sub(l.since) >= 10_000 {
        ev.push(json!({"k": "error", "why": "no answer"}));
        drop = true;
    }
    if drop {
        l.phase = Phase::Off;
    }
    Ok(json!({"tx": tx, "events": ev, "drop": drop}))
}

fn took(
    l: &mut Link,
    cmd: u16,
    d: &[u8],
    tx: &mut Vec<Value>,
    ev: &mut Vec<Value>,
) -> Result<(), String> {
    let text = |d: &[u8]| {
        let t = sonoff::unseal(&l.key, &IV, d)?;
        String::from_utf8(t).map_err(|_| "the device key does not fit".to_string())
    };
    match (cmd, l.phase) {
        (THEIRS, Phase::Asked) => {
            let t = format!("{}_{}", l.app, text(d)?);
            tx.extend(frame(TOKEN, &t, &l.key));
            l.phase = Phase::Told;
        }
        (RESULT, Phase::Told) => {
            if d.first() != Some(&0) {
                return Err("the device refused the key".into());
            }
            l.phase = Phase::Ready;
            ev.push(json!({"k": "ready"}));
        }
        (TELL, Phase::Ready) => {
            let v: Value = serde_json::from_str(&text(d)?).map_err(|_| "not JSON")?;
            if v["params"].is_object() {
                ev.push(json!({"k": "state", "state": sonoff::state(&v["params"])}));
            } else if let Some(e) = v["error"].as_i64() {
                ev.push(json!({"k": "done", "ok": e == 0, "error": e, "seq": v["sequence"]}));
            }
        }
        _ => {} // out of turn: nothing to do with it
    }
    Ok(())
}

fn uuid4(rng: &mut impl Rng) -> String {
    let mut b = [0u8; 16];
    rng.fill_bytes(&mut b);
    b[6] = b[6] & 0x0F | 0x40;
    b[8] = b[8] & 0x3F | 0x80;
    let h = hex(&b);
    format!(
        "{}-{}-{}-{}-{}",
        &h[..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..]
    )
}
