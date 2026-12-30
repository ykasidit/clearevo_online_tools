//! Shelly over Bluetooth, two different things:
//! - the mains devices (second generation on) take the same JSON-RPC as on Wi-Fi over a connection, once paired with the
//!   phone (Bluetooth's own pairing, the system does it). Order of reads and writes: aioshelly's blerpc.py (Apache-2.0);
//! - the small battery ones (BLU: button, door, motion, H&T) only advertise, in the open BTHome format, version 2
//!   (https://bthome.io), plain or sealed with a key.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use crate::{ble, hex};
use ccm::aead::{AeadInOut, KeyInit};
use ccm::consts::{U13, U4};
use serde_json::{json, Value};

pub const SERVICE: &str = "5f6d4f53-5f52-5043-5f53-56435f49445f";
pub const DATA: &str = "5f6d4f53-5f52-5043-5f64-6174615f5f5f";
pub const TX_CONTROL: &str = "5f6d4f53-5f52-5043-5f74-785f63746c5f";
pub const RX_CONTROL: &str = "5f6d4f53-5f52-5043-5f72-785f63746c5f";
pub const BTHOME: u16 = 0xFCD2;
pub const MAKER: u16 = 0x0BA9;
const ANSWER_MAX: usize = 65_536;

/// A request (the body of shelly::set, shelly::ask_status): first `length` to TX_CONTROL, then `data` to DATA.
pub fn request(body: &Value) -> ([u8; 4], Vec<u8>) {
    let d = body.to_string().into_bytes();
    ((d.len() as u32).to_be_bytes(), d)
}

/// The answer as it is read: RX_CONTROL until it tells a length, then DATA until all of it is here.
#[derive(Default, Debug)]
pub struct Answer {
    want: usize,
    got: Vec<u8>,
}
impl Answer {
    /// A read of RX_CONTROL: Ok(false) = nothing yet, read it again a little later.
    pub fn length(&mut self, b: &[u8]) -> Result<bool, String> {
        let n: [u8; 4] = b
            .get(..4)
            .and_then(|x| x.try_into().ok())
            .ok_or("no length")?;
        self.got.clear();
        self.want = u32::from_be_bytes(n) as usize;
        if self.want > ANSWER_MAX {
            self.want = 0;
            return Err("too long an answer".into());
        }
        Ok(self.want > 0)
    }
    /// A read of DATA -> the answer once it is whole. Some firmware tells a length too big: complete JSON counts.
    pub fn data(&mut self, b: &[u8]) -> Result<Option<Value>, String> {
        if self.want == 0 {
            return Err("no length yet".into());
        }
        self.got.extend(b);
        let v = serde_json::from_slice(&self.got).ok();
        if v.is_some() || self.got.len() >= self.want {
            let v = v.ok_or("not JSON");
            *self = Self::default();
            return Ok(Some(v?));
        }
        Ok(None)
    }
}

/// id, name, bytes, signed, x mul / div, unit ("?" = yes or no). bthome.io/format.
#[rustfmt::skip]
const THINGS: &[(u8, &str, usize, bool, i32, i32, &str)] = &[
    (0x00, "packet", 1, false, 1, 1, ""), (0x01, "battery", 1, false, 1, 1, "%"), (0x02, "temperature", 2, true, 1, 100, "C"),
    (0x03, "humidity", 2, false, 1, 100, "%"), (0x04, "pressure", 3, false, 1, 100, "hPa"), (0x05, "light", 3, false, 1, 100, "lx"),
    (0x06, "mass", 2, false, 1, 100, "kg"), (0x07, "mass", 2, false, 1, 100, "lb"), (0x08, "dewpoint", 2, true, 1, 100, "C"),
    (0x09, "count", 1, false, 1, 1, ""), (0x0A, "energy", 3, false, 1, 1000, "kWh"), (0x0B, "power", 3, false, 1, 100, "W"),
    (0x0C, "voltage", 2, false, 1, 1000, "V"), (0x0D, "pm2.5", 2, false, 1, 1, "ug/m3"), (0x0E, "pm10", 2, false, 1, 1, "ug/m3"),
    (0x0F, "yes", 1, false, 1, 1, "?"), (0x10, "power_on", 1, false, 1, 1, "?"), (0x11, "open", 1, false, 1, 1, "?"),
    (0x12, "co2", 2, false, 1, 1, "ppm"), (0x13, "tvoc", 2, false, 1, 1, "ug/m3"), (0x14, "moisture", 2, false, 1, 100, "%"),
    (0x15, "battery_low", 1, false, 1, 1, "?"), (0x16, "charging", 1, false, 1, 1, "?"), (0x17, "carbon_monoxide", 1, false, 1, 1, "?"),
    (0x18, "cold", 1, false, 1, 1, "?"), (0x19, "connected", 1, false, 1, 1, "?"), (0x1A, "door_open", 1, false, 1, 1, "?"),
    (0x1B, "garage_open", 1, false, 1, 1, "?"), (0x1C, "gas_found", 1, false, 1, 1, "?"), (0x1D, "hot", 1, false, 1, 1, "?"),
    (0x1E, "light_on", 1, false, 1, 1, "?"), (0x1F, "unlocked", 1, false, 1, 1, "?"), (0x20, "wet", 1, false, 1, 1, "?"),
    (0x21, "motion", 1, false, 1, 1, "?"), (0x22, "moving", 1, false, 1, 1, "?"), (0x23, "occupied", 1, false, 1, 1, "?"),
    (0x24, "plugged", 1, false, 1, 1, "?"), (0x25, "present", 1, false, 1, 1, "?"), (0x26, "problem", 1, false, 1, 1, "?"),
    (0x27, "running", 1, false, 1, 1, "?"), (0x28, "safe", 1, false, 1, 1, "?"), (0x29, "smoke", 1, false, 1, 1, "?"),
    (0x2A, "sound", 1, false, 1, 1, "?"), (0x2B, "tampered", 1, false, 1, 1, "?"), (0x2C, "vibration", 1, false, 1, 1, "?"),
    (0x2D, "window_open", 1, false, 1, 1, "?"), (0x2E, "humidity", 1, false, 1, 1, "%"), (0x2F, "moisture", 1, false, 1, 1, "%"),
    (0x3D, "count", 2, false, 1, 1, ""), (0x3E, "count", 4, false, 1, 1, ""), (0x3F, "rotation", 2, true, 1, 10, "deg"),
    (0x40, "distance", 2, false, 1, 1, "mm"), (0x41, "distance", 2, false, 1, 10, "m"), (0x42, "duration", 3, false, 1, 1000, "s"),
    (0x43, "current", 2, false, 1, 1000, "A"), (0x44, "speed", 2, false, 1, 100, "m/s"), (0x45, "temperature", 2, true, 1, 10, "C"),
    (0x46, "uv", 1, false, 1, 10, ""), (0x47, "volume", 2, false, 1, 10, "L"), (0x48, "volume", 2, false, 1, 1, "mL"),
    (0x49, "flow", 2, false, 1, 1000, "m3/h"), (0x4A, "voltage", 2, false, 1, 10, "V"), (0x4B, "gas", 3, false, 1, 1000, "m3"),
    (0x4C, "gas", 4, false, 1, 1000, "m3"), (0x4D, "energy", 4, false, 1, 1000, "kWh"), (0x4E, "volume", 4, false, 1, 1000, "L"),
    (0x4F, "water", 4, false, 1, 1000, "L"), (0x50, "time", 4, false, 1, 1, "s"), (0x51, "acceleration", 2, false, 1, 1000, "m/s2"),
    (0x52, "gyroscope", 2, false, 1, 1000, "deg/s"), (0x55, "stored", 4, false, 1, 1000, "L"), (0x56, "conductivity", 2, false, 1, 1, "uS/cm"),
    (0x57, "temperature", 1, true, 1, 1, "C"), (0x58, "temperature", 1, true, 35, 100, "C"), (0x59, "count", 1, true, 1, 1, ""),
    (0x5A, "count", 2, true, 1, 1, ""), (0x5B, "count", 4, true, 1, 1, ""), (0x5C, "power", 4, true, 1, 100, "W"),
    (0x5D, "current", 2, true, 1, 1000, "A"), (0x5E, "direction", 2, false, 1, 100, "deg"), (0x5F, "rain", 2, false, 1, 10, "mm"),
    (0x60, "channel", 1, false, 1, 1, ""), (0x61, "turns", 2, false, 1, 1, "rpm"), (0x64, "light_level", 1, false, 1, 1, ""),
    (0x65, "settings", 1, false, 1, 1, ""), (0x66, "frequency", 2, false, 1, 100, "Hz"), (0x67, "progress", 1, false, 1, 1, "%"),
    (0xF0, "device_type", 2, false, 1, 1, ""), (0xF1, "firmware", 4, false, 1, 1, ""), (0xF2, "firmware", 3, false, 1, 1, ""),
];

fn seen(name: &str, value: Value, unit: &str) -> Value {
    json!({"name": name, "value": value, "unit": unit})
}
fn press(b: u8) -> Value {
    match b {
        1 => "press".into(),
        2 => "double".into(),
        3 => "triple".into(),
        4 => "long".into(),
        5 => "long_double".into(),
        6 => "long_triple".into(),
        0x80 | 0xFE => "hold".into(), // 0xFE: firmware before 1.0.20
        0x81 => "hold_end".into(),
        _ => Value::Null, // 0 = this button was not pressed
    }
}
/// Everything up to the first thing this does not know: its length is not known either.
fn things(mut b: &[u8]) -> Vec<Value> {
    let mut out = Vec::new();
    while let Some((&id, r)) = b.split_first() {
        let n = match id {
            0x3A => 1,
            0x3C if r.first() == Some(&0) => 1,
            0x3C => 2,
            0x53 | 0x54 => 1 + usize::from(*r.first().unwrap_or(&0)),
            _ => THINGS
                .iter()
                .find(|t| t.0 == id)
                .map_or(usize::MAX, |t| t.2),
        };
        if r.len() < n {
            break;
        }
        let (d, rest) = r.split_at(n);
        b = rest;
        out.push(match id {
            0x3A => seen("button", press(d[0]), ""),
            0x3C => seen(
                "dimmer",
                d.get(1)
                    .map_or(0, |s| {
                        if d[0] == 1 {
                            -i32::from(*s)
                        } else {
                            i32::from(*s)
                        }
                    })
                    .into(),
                "steps",
            ),
            0x53 => seen("text", String::from_utf8_lossy(&d[1..]).into(), ""),
            0x54 => seen("raw", hex(&d[1..]).into(), ""),
            _ => {
                let Some(&(_, name, n, signed, mul, div, unit)) = THINGS.iter().find(|t| t.0 == id)
                else {
                    break;
                };
                let mut x = d.iter().rev().fold(0i64, |x, b| x << 8 | i64::from(*b));
                if signed && x >> (8 * n - 1) == 1 {
                    x -= 1 << (8 * n);
                }
                let v = match (unit, div) {
                    ("?", _) => (x != 0).into(),
                    (_, 1) => (x * i64::from(mul)).into(),
                    _ => (x as f64 * f64::from(mul) / f64::from(div)).into(),
                };
                seen(name, v, unit)
            }
        });
    }
    out
}

/// A device's advertisement -> {mac, sealed, counter, things: [{name, value, unit}], blu: {model, pairing} | null}, or null
/// when it is no BTHome device. mac = its address, the 6 bytes as they are read ("A8:03:.."); key = 32 hex digits or ""
/// (things null: sealed, no key given). last = the counter heard before (null: none): an old message said again is refused.
pub fn heard(advert: &[u8], mac: &str, key: &str, last: &Value) -> Result<Value, String> {
    let a = ble::parts(advert);
    let blu = a.maker.iter().find(|m| m.0 == MAKER).map(|m| blocks(m.1));
    let Some((info, d)) = a
        .service
        .iter()
        .find(|s| s.0 == BTHOME)
        .and_then(|s| s.1.split_first())
    else {
        return Ok(Value::Null);
    };
    if info >> 5 != 2 {
        return Err("another version of BTHome".into());
    }
    let (sealed, mut counter, mut l) = (info & 1 == 1, None, None);
    if !sealed && !key.is_empty() {
        return Err("not sealed, though this device has a key".into()); // anybody near can send that
    } else if !sealed {
        l = Some(things(d));
    } else if d.len() < 8 {
        return Err("too short".into());
    } else if !key.is_empty() {
        let bytes = |t: &str, n: usize| {
            let t: String = t.chars().filter(|c| *c != ':').collect();
            let ok = t.len() == 2 * n && t.is_ascii();
            ok.then(|| {
                (0..n)
                    .map(|i| u8::from_str_radix(&t[2 * i..2 * i + 2], 16).ok())
                    .collect::<Option<Vec<u8>>>()
            })
            .flatten()
        };
        let k: [u8; 16] = bytes(key, 16)
            .and_then(|k| k.try_into().ok())
            .ok_or("the key has 32 hex digits")?;
        let (text, tail) = d.split_at(d.len() - 8);
        let mut nonce = bytes(mac, 6).ok_or("no address")?;
        nonce.extend(BTHOME.to_le_bytes());
        nonce.push(*info);
        nonce.extend(&tail[..4]);
        let nonce: [u8; 13] = nonce.try_into().map_err(|_| "no address")?;
        let tag: [u8; 4] = tail[4..].try_into().map_err(|_| "too short")?;
        let mut t = text.to_vec();
        let c = ccm::Ccm::<aes::Aes128, U4, U13>::new(&k.into());
        c.decrypt_inout_detached(&nonce.into(), b"", t.as_mut_slice().into(), &tag.into())
            .map_err(|_| "the key does not fit")?;
        let n = u32::from_le_bytes([tail[0], tail[1], tail[2], tail[3]]);
        // the same message is sent several times; an older one is somebody's recording, or the device began anew
        if last.as_u64().is_some_and(|x| u64::from(n) < x) {
            return Err("an old message".into());
        }
        counter = Some(n);
        l = Some(things(&t));
    }
    Ok(json!({"mac": mac, "sealed": sealed, "counter": counter, "things": l, "blu": blu}))
}

/// The maker's part. Its document gives no byte order; little-endian, as the rest of Bluetooth: not tried on a device.
fn blocks(mut b: &[u8]) -> Value {
    let (mut model, mut flags) = (None, None);
    while let Some((&id, r)) = b.split_first() {
        let n = if id == 0x0A { 6 } else { 2 };
        if !matches!(id, 0x01 | 0x0A | 0x0B) || r.len() < n {
            break;
        }
        let v = u16::from_le_bytes([r[0], r[1]]);
        match id {
            0x01 => flags = Some(v),
            0x0B => model = Some(v),
            _ => {}
        }
        b = &r[n..];
    }
    json!({"model": model, "pairing": flags.map(|f| f & 1 << 4 != 0), "rpc": flags.map(|f| f & 1 << 2 != 0)})
}
