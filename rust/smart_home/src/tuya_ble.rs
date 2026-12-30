//! Tuya (Smart Life) over Bluetooth: the battery things that speak it by themselves (finger robots, locks, sensors); most
//! plugs use Bluetooth only while they are set up. As PlusPlus-ua/ha_tuya_ble (MIT) speaks it, protocol 3; version 4's
//! data points are not written down there, and refused here.
//! Needed from the person's Tuya account: the device's id, its uuid and its local key.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use crate::{ble, hex};
use aes::cipher::{block_padding::NoPadding, BlockModeDecrypt, BlockModeEncrypt, KeyIvInit};
use base64::{engine::general_purpose::STANDARD, Engine};
use md5::{Digest, Md5};
use rand_core::Rng;
use serde_json::{json, Value};

pub const SERVICE: &str = "0000a201-0000-1000-8000-00805f9b34fb"; // in the advertisement
pub const WRITE: &str = "00002b11-0000-1000-8000-00805f9b34fb";
pub const NOTIFY: &str = "00002b10-0000-1000-8000-00805f9b34fb";
const MAKER: u16 = 0x07D0;
const PIECE: usize = 20;
const FRAME_MAX: usize = 8192;

const INFO: u16 = 0;
const PAIR: u16 = 1;
const SET: u16 = 2;
const STATUS: u16 = 3;

fn md5(parts: &[&[u8]]) -> [u8; 16] {
    let mut h = Md5::new();
    parts.iter().for_each(|p| h.update(p));
    h.finalize().into()
}
fn encrypt(key: &[u8; 16], iv: &[u8; 16], b: &[u8]) -> Vec<u8> {
    let mut b = b.to_vec();
    b.resize(b.len().next_multiple_of(16), 0);
    cbc::Encryptor::<aes::Aes128>::new(&(*key).into(), &(*iv).into())
        .encrypt_padded_vec::<NoPadding>(&b)
}
fn decrypt(key: &[u8; 16], iv: &[u8; 16], b: &[u8]) -> Option<Vec<u8>> {
    cbc::Decryptor::<aes::Aes128>::new(&(*key).into(), &(*iv).into())
        .decrypt_padded_vec::<NoPadding>(b)
        .ok()
}

/// An advertisement -> {product, bound, version, uuid}, or null for another maker's. uuid tells which device it is.
pub fn found(advert: &[u8]) -> Value {
    let a = ble::parts(advert);
    let product = a
        .service
        .iter()
        .find(|s| s.0 == 0xA201)
        .and_then(|s| s.1.split_first())
        .filter(|x| *x.0 == 0)
        .map(|x| x.1);
    let m = a
        .maker
        .iter()
        .find(|m| m.0 == MAKER)
        .map(|m| m.1)
        .filter(|m| m.len() > 6);
    if product.is_none() && !(m.is_some() && a.service.iter().any(|s| s.0 == 0xA201)) {
        return Value::Null;
    }
    let uuid = product.zip(m).and_then(|(p, m)| {
        let k = md5(&[p]);
        let t = String::from_utf8(decrypt(&k, &k, &m[6..])?).ok()?;
        let t = t.trim_end_matches('\0');
        (!t.is_empty() && t.bytes().all(|b| b.is_ascii_graphic())).then(|| t.to_string())
    });
    json!({"product": product.map(String::from_utf8_lossy), "bound": m.map(|m| m[0] & 0x80 != 0), "version": m.map(|m| m[1]), "uuid": uuid})
}

#[derive(PartialEq, Clone, Copy)]
enum Phase {
    Off,
    Asked,
    Pairing,
    Ready,
}
pub struct Link {
    id: String,
    uuid: String,
    secret: [u8; 6],
    login: [u8; 16],
    session: Option<[u8; 16]>,
    version: u8,
    phase: Phase,
    since: u64,
    seq: u32,
    rx: Vec<u8>,
    want: usize,
    piece: u32,
}
impl std::fmt::Debug for Link {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Link") // it holds the keys
    }
}

/// {id, uuid, key: the local key}
pub fn open(o: &Value) -> Result<Link, String> {
    let s = |k: &str| o[k].as_str().unwrap_or("");
    let secret: [u8; 6] = s("key")
        .as_bytes()
        .get(..6)
        .and_then(|k| k.try_into().ok())
        .ok_or("the local key is too short")?;
    if s("id").is_empty() || s("uuid").is_empty() || s("id").len() + s("uuid").len() > 38 {
        return Err("the id or the uuid cannot be right".into());
    }
    Ok(Link {
        id: s("id").into(),
        uuid: s("uuid").into(),
        secret,
        login: md5(&[&secret]),
        session: None,
        version: 3,
        phase: Phase::Off,
        since: 0,
        seq: 1,
        rx: Vec::new(),
        want: 0,
        piece: 0,
    })
}

fn crc(b: &[u8]) -> u16 {
    b.iter().fold(0xFFFF, |c, x| {
        (0..8).fold(c ^ u16::from(*x), |c, _| {
            if c & 1 == 1 {
                c >> 1 ^ 0xA001
            } else {
                c >> 1
            }
        })
    })
}
fn varint(mut n: u32) -> Vec<u8> {
    let mut b = Vec::new();
    while n > 127 {
        b.push(n as u8 | 0x80);
        n >>= 7;
    }
    b.push(n as u8);
    b
}
fn unvarint(b: &[u8]) -> Option<(u32, &[u8])> {
    let mut n = 0u32;
    for (i, x) in b.iter().enumerate().take(4) {
        n |= u32::from(x & 0x7F) << (7 * i);
        if x & 0x80 == 0 {
            return Some((n, &b[i + 1..]));
        }
    }
    None
}

/// A frame sealed and cut into writes. Only the first question goes with the login key.
fn frame(l: &mut Link, code: u16, reply: u32, d: &[u8], rng: &mut impl Rng) -> Vec<Value> {
    let (flag, key) = match (code, l.session) {
        (INFO, _) | (_, None) => (4, l.login),
        (_, Some(k)) => (5, k),
    };
    let mut b = l.seq.to_be_bytes().to_vec();
    l.seq += 1;
    b.extend(reply.to_be_bytes());
    b.extend(code.to_be_bytes());
    b.extend((d.len() as u16).to_be_bytes());
    b.extend(d);
    b.extend(crc(&b).to_be_bytes());
    let mut iv = [0u8; 16];
    rng.fill_bytes(&mut iv);
    let mut e = vec![flag];
    e.extend(iv);
    e.extend(encrypt(&key, &iv, &b));
    let (mut out, mut at, mut n) = (Vec::new(), 0, 0);
    while at < e.len() {
        let mut p = varint(n);
        if n == 0 {
            p.extend(varint(e.len() as u32));
            p.push(l.version << 4);
        }
        let k = (PIECE - p.len()).min(e.len() - at);
        p.extend(&e[at..at + k]);
        (at, n) = (at + k, n + 1);
        out.push(STANDARD.encode(p).into());
    }
    out
}

/// One notification -> a whole frame (seq, code, data), once it is there. A piece out of order voids the frame.
fn piece(l: &mut Link, b: &[u8]) -> Result<Option<(u32, u16, Vec<u8>)>, String> {
    let (n, mut b) = unvarint(b).ok_or("not a frame")?;
    if n == 0 {
        let (want, r) = unvarint(b).ok_or("not a frame")?;
        l.want = want as usize;
        l.rx.clear();
        b = r.get(1..).ok_or("not a frame")?; // the version
        if l.want > FRAME_MAX {
            l.want = 0;
        }
    } else if n != l.piece || l.want == 0 {
        l.want = 0;
        return Err("a piece is missing".into());
    }
    l.piece = n + 1;
    l.rx.extend(b);
    if l.want == 0 || l.rx.len() < l.want {
        return Ok(None);
    }
    let e = std::mem::take(&mut l.rx);
    let e = &e[..std::mem::take(&mut l.want)];
    let key = match e[0] {
        4 => l.login,
        5 => l.session.ok_or("no session yet")?,
        _ => return Err("sealed with another key".into()),
    };
    let iv: [u8; 16] = e
        .get(1..17)
        .and_then(|x| x.try_into().ok())
        .ok_or("not a frame")?;
    let t = decrypt(&key, &iv, &e[17..])
        .filter(|t| t.len() >= 14)
        .ok_or("not a frame")?;
    let (seq, code) = (
        u32::from_be_bytes([t[0], t[1], t[2], t[3]]),
        u16::from_be_bytes([t[8], t[9]]),
    );
    let end = 12 + usize::from(u16::from_be_bytes([t[10], t[11]]));
    if t.get(end..end + 2) != Some(&crc(&t[..end.min(t.len())]).to_be_bytes()[..]) {
        return Err("the local key does not fit, or a bit is wrong".into());
    }
    Ok(Some((seq, code, t[12..end].to_vec())))
}

/// [{id, type, value}] from a list of data points.
fn points(mut b: &[u8]) -> Option<Vec<Value>> {
    let mut out = Vec::new();
    while !b.is_empty() {
        let (id, kind, n) = (b[0], *b.get(1)?, usize::from(*b.get(2)?));
        let d = b.get(3..3 + n)?;
        b = &b[3 + n..];
        let num = || (n <= 4 && n > 0).then(|| d.iter().fold(0i64, |x, y| x << 8 | i64::from(*y)));
        let (kind, v): (&str, Value) = match kind {
            0 => ("raw", hex(d).into()),
            1 => ("bool", (num()? != 0).into()),
            2 => (
                "value",
                (if d.first()? & 0x80 != 0 {
                    num()? - (1 << (8 * n))
                } else {
                    num()?
                })
                .into(),
            ),
            3 => ("string", String::from_utf8_lossy(d).into()),
            4 => ("enum", num()?.into()),
            5 => ("bits", hex(d).into()),
            _ => return None,
        };
        out.push(json!({"id": id, "type": kind, "value": v}));
    }
    Some(out)
}
fn point(p: &Value) -> Option<Vec<u8>> {
    let v = &p["value"];
    let (kind, d) = match p["type"].as_str()? {
        "bool" => (1, vec![u8::from(v.as_bool()?)]),
        "value" => (2, i32::try_from(v.as_i64()?).ok()?.to_be_bytes().to_vec()),
        "string" => (3, v.as_str()?.as_bytes().to_vec()),
        "enum" => (4, vec![u8::try_from(v.as_u64()?).ok()?]),
        _ => return None,
    };
    let mut b = vec![
        u8::try_from(p["id"].as_u64()?).ok()?,
        kind,
        u8::try_from(d.len()).ok()?,
    ];
    b.extend(d);
    Some(b)
}

/// One step of the link's one loop. o: {in: connected | closed | rx (b64: one notification) | set (points: [{id, type: bool
/// | value | string | enum, value}]) | query | tick, now: monotonic ms, t: the time in ms, tz: minutes east} -> {tx: [b64,
/// one write each, in order], events: [{k: ready | points | done | lost | error, ..}], drop: hang up}.
pub fn step(l: &mut Link, o: &Value, rng: &mut impl Rng) -> Result<Value, String> {
    let now = o["now"].as_u64().ok_or("no time")?;
    let (mut tx, mut ev, mut drop) = (Vec::new(), Vec::new(), false);
    let ready = |l: &Link| {
        if l.phase == Phase::Ready {
            Ok(())
        } else {
            Err("not connected".to_string())
        }
    };
    match o["in"].as_str().unwrap_or("") {
        "connected" => {
            (l.phase, l.since, l.session, l.seq, l.want) = (Phase::Asked, now, None, 1, 0);
            tx = frame(l, INFO, 0, &[], rng);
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
                match piece(l, &b)
                    .and_then(|f| f.map_or(Ok(()), |f| took(l, f, o, rng, &mut tx, &mut ev)))
                {
                    Ok(()) => {}
                    Err(why) => {
                        ev.push(json!({"k": "error", "why": why}));
                        drop = l.phase != Phase::Ready;
                    }
                }
            }
        }
        "set" => {
            ready(l)?;
            let p = o["points"]
                .as_array()
                .filter(|p| !p.is_empty())
                .ok_or("nothing to set")?;
            let d: Vec<Vec<u8>> = p
                .iter()
                .map(point)
                .collect::<Option<_>>()
                .ok_or("not a data point")?;
            tx = frame(l, SET, 0, &d.concat(), rng);
        }
        "query" => {
            ready(l)?;
            tx = frame(l, STATUS, 0, &[], rng);
        }
        "tick" => {}
        _ => return Err("no such step".into()),
    }
    if matches!(l.phase, Phase::Asked | Phase::Pairing) && now.saturating_sub(l.since) >= 20_000 {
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
    f: (u32, u16, Vec<u8>),
    o: &Value,
    rng: &mut impl Rng,
    tx: &mut Vec<Value>,
    ev: &mut Vec<Value>,
) -> Result<(), String> {
    let (seq, code, d) = f;
    match (code, l.phase) {
        (INFO, Phase::Asked) => {
            if d.len() < 46 {
                return Err("not the device's facts".into());
            }
            if d[2] != 3 {
                return Err(format!("protocol {} is not known here", d[2]));
            }
            l.session = Some(md5(&[&l.secret, &d[6..12]]));
            let mut p = [l.uuid.as_bytes(), &l.secret, l.id.as_bytes()].concat();
            p.resize(44, 0);
            l.phase = Phase::Pairing;
            tx.extend(frame(l, PAIR, 0, &p, rng));
        }
        (PAIR, Phase::Pairing) => {
            if !matches!(d[..], [0 | 2]) {
                return Err("the device refused the key".into()); // 2 = it knows this phone already
            }
            l.phase = Phase::Ready;
            ev.push(json!({"k": "ready"}));
        }
        (SET | STATUS, Phase::Ready) => {
            ev.push(json!({"k": "done", "ok": d.first() == Some(&0), "error": d.first()}))
        }
        (0x8001 | 0x8003 | 0x8004 | 0x8005, Phase::Ready) => {
            // 04, 05: a number and a flag first, which go back in the answer. 03, 05: when it was measured
            let signed = code >= 0x8004;
            let mut b = if signed {
                d.get(3..).ok_or("not data points")?
            } else {
                &d[..]
            };
            if code & 1 == 1 && code != 0x8001 {
                let n = match b.first() {
                    Some(0) => 14,
                    Some(1) => 5,
                    _ => return Err("not data points".into()),
                };
                b = b.get(n..).ok_or("not data points")?;
            }
            let p = points(b).ok_or("not data points")?;
            let back = if signed {
                vec![d[0], d[1], d[2], 0]
            } else {
                Vec::new()
            };
            tx.extend(frame(l, code, seq, &back, rng));
            ev.push(json!({"k": "points", "points": p}));
        }
        (0x8011 | 0x8012, _) => {
            let (t, tz) = (
                o["t"].as_i64().ok_or("no time")?,
                o["tz"].as_i64().unwrap_or(0),
            );
            let zone = ((tz * 100 / 60) as i16).to_be_bytes();
            let mut b = if code == 0x8011 {
                t.to_string().into_bytes()
            } else {
                clock(t / 1000 + tz * 60).to_vec()
            };
            b.extend(zone);
            tx.extend(frame(l, code, seq, &b, rng));
        }
        _ => {} // out of turn, or nothing this knows
    }
    Ok(())
}

/// Year in its century, month, day, hour, minute, second, weekday (Monday 0) of local seconds since 1970.
fn clock(s: i64) -> [u8; 7] {
    let (day, x) = (s.div_euclid(86_400), s.rem_euclid(86_400));
    let z = day + 719_468;
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + z.div_euclid(146_097) * 400 + i64::from(m <= 2);
    [
        y % 100,
        m,
        doy - (153 * mp + 2) / 5 + 1,
        x / 3600,
        x / 60 % 60,
        x % 60,
        (day + 3).rem_euclid(7),
    ]
    .map(|v| v as u8)
}
