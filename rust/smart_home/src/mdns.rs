//! Finding plugs on the Wi-Fi: mDNS (RFC 6762), the question and what an answer says. The caller has the socket:
//! 224.0.0.251, port 5353.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;

pub const GROUP: &str = "224.0.0.251";
pub const PORT: u16 = 5353;
const PTR: u16 = 12;
const TXT: u16 = 16;
const SRV: u16 = 33;
const A: u16 = 1;

/// One question for all the services ("_shelly._tcp"); the answers may come to the asking socket itself.
pub fn ask(services: &[&str]) -> Vec<u8> {
    let mut b = vec![0, 0, 0, 0];
    b.extend((services.len() as u16).to_be_bytes());
    b.extend([0; 6]);
    for s in services {
        for l in s.split('.').chain(["local"]) {
            let l = &l.as_bytes()[..l.len().min(63)];
            b.push(l.len() as u8);
            b.extend(l);
        }
        b.push(0);
        b.extend(PTR.to_be_bytes());
        b.extend(0x8001u16.to_be_bytes()); // answer me directly
    }
    b
}

fn u16_at(b: &[u8], i: usize) -> Option<u16> {
    Some(u16::from_be_bytes(b.get(i..i + 2)?.try_into().ok()?))
}
/// The name at i -> (labels, where it ends). A pointer may only go back, so it always ends.
fn name(b: &[u8], mut i: usize) -> Option<(Vec<String>, usize)> {
    let (mut l, mut end, mut limit, mut size) = (Vec::new(), None, i, 0);
    loop {
        let n = usize::from(*b.get(i)?);
        if n >= 0xC0 {
            let to = (n & 0x3F) << 8 | usize::from(*b.get(i + 1)?);
            end = end.or(Some(i + 2));
            if to >= limit {
                return None;
            }
            (i, limit) = (to, to);
            continue;
        }
        if n > 63 {
            return None;
        }
        if n == 0 {
            return Some((l, end.unwrap_or(i + 1)));
        }
        size += n + 1;
        if size > 255 {
            return None;
        }
        l.push(String::from_utf8_lossy(b.get(i + 1..i + 1 + n)?).into_owned());
        i += n + 1;
    }
}

/// An answer -> [{name, service, host, port, ip, txt}], null = not told in this packet. Junk gives [].
pub fn heard(b: &[u8]) -> Value {
    read(b).unwrap_or_else(|| json!([]))
}
fn read(b: &[u8]) -> Option<Value> {
    let n = |i| u16_at(b, i).map(usize::from);
    if n(2)? & 0x8000 == 0 {
        return None; // a question
    }
    let mut i = 12;
    for _ in 0..n(4)? {
        i = name(b, i)?.1 + 4;
    }
    let mut ip = BTreeMap::<String, String>::new();
    let mut found = BTreeMap::<String, Map<String, Value>>::new();
    for _ in 0..n(6)? + n(8)? + n(10)? {
        let (who, at) = name(b, i)?;
        let (kind, len) = (u16_at(b, at)?, n(at + 8)?);
        let d = at + 10;
        let data = b.get(d..d + len)?;
        i = d + len;
        if b[at + 4..at + 8] == [0; 4] {
            continue; // time to live 0: a goodbye
        }
        let low = |l: &[String]| l.join(".").to_lowercase();
        let of = if kind == PTR { name(b, d)?.0 } else { who };
        if kind == A && len == 4 {
            ip.insert(
                low(&of),
                format!("{}.{}.{}.{}", data[0], data[1], data[2], data[3]),
            );
        }
        // name . _service . _tcp . local
        if !matches!(kind, PTR | TXT | SRV) || of.len() < 4 || !of[1].starts_with('_') {
            continue;
        }
        let e = found.entry(low(&of)).or_default();
        e.insert("name".into(), of[0].clone().into());
        e.insert("service".into(), of[1..3].join(".").into());
        if kind == SRV && len > 6 {
            e.insert("port".into(), u16_at(b, d + 4)?.into());
            e.insert("host".into(), name(b, d + 6)?.0.join(".").into());
        }
        if kind == TXT {
            let (mut t, mut k) = (Map::new(), 0);
            while k < len {
                let m = usize::from(data[k]);
                let s = String::from_utf8_lossy(data.get(k + 1..k + 1 + m)?).into_owned();
                k += m + 1;
                if let Some((a, v)) = s.split_once('=') {
                    t.entry(a.to_string()).or_insert_with(|| v.into()); // the first of a name counts
                }
            }
            e.insert("txt".into(), t.into());
        }
    }
    let out = found.into_values().map(|e| {
        let g = |k: &str| e.get(k).cloned().unwrap_or(Value::Null);
        let at = g("host").as_str().and_then(|h| ip.get(&h.to_lowercase()).cloned());
        json!({"name": g("name"), "service": g("service"), "host": g("host"), "port": g("port"), "ip": at, "txt": g("txt")})
    });
    Some(out.collect())
}
