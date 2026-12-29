//! What a reader says of itself: built, compared, timed; the phone's power; the link's last hour.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use crate::js::{at, b, f, list, num, opt, round, s, some, truthy};
use serde_json::{json, Map, Value};

pub const EVERY_MS: f64 = 60_000.0;
pub const PHONE_LOW_PCT: f64 = 20.0;
pub const LINK_WINDOW_MS: f64 = 3_600_000.0;
pub const LINK_WEAK_DROPS: f64 = 3.0;
pub const LINK_MAX_EVENTS: usize = 500;

fn mb(v: &Value, k: &str) -> Value {
    f(v, k)
        .filter(|x| *x > 0.0)
        .map_or(Value::Null, |x| num(round(x / 1_048_576.0)))
}
fn or(v: &Value, k: &str, d: Value) -> Value {
    if b(v, k) {
        at(v, k).clone()
    } else {
        d
    }
}
fn has(v: &Value, k: &str, make: impl FnOnce(&Value) -> Value) -> Value {
    if b(v, k) {
        make(at(v, k))
    } else {
        Value::Null
    }
}
/// `String(x).slice(0, n)`: UTF-16 units, never half a character.
fn cut(t: &str, n: usize) -> String {
    let mut left = n;
    t.chars()
        .take_while(|c| {
            let w = c.len_utf16();
            let ok = w <= left;
            left -= w.min(left);
            ok
        })
        .collect()
}

/// The status as plain facts; anything not known is null, never a guess.
pub fn snapshot(o: &Value) -> Value {
    let now = f(o, "now").unwrap_or(0.0);
    let or_true = |k: &str| o.get(k).is_none_or(truthy);
    let arr = |v: &Value| Value::Array(list(v).to_vec());
    let packs: Vec<Value> = list(at(o, "packs")).iter().map(|p| {
        let keep = |k: &str| at(p, k).clone();
        json!({"name": cut(s(p, "name"), 32), "conn": b(p, "connected"), "at": or(p, "at", Value::Null), "soc": keep("soc"), "v": keep("v"),
            "a": keep("a"), "drops": keep("drops"), "fails": keep("fails")})
    }).collect();
    json!({
        "why": o.get("why").cloned().unwrap_or_else(|| "tick".into()), "t": num(now),
        "up": opt(some(o, "startedAt").map(|t| round((now - t) / 1000.0).max(0.0))),
        "ver": s(o, "ver"), "sid": s(o, "sid"), "vis": or_true("visible"),
        "bat": has(o, "batt", |x| f(x, "level").map_or(Value::Null, |l| json!({"pct": num(round(l * 100.0)), "chg": b(x, "charging")}))),
        "mem": has(o, "mem", |m| json!({"used": mb(m, "used"), "limit": mb(m, "limit"), "pct": at(m, "pct")})),
        "sto": {"used": mb(o, "usage"), "quota": mb(o, "quota")},
        "hist": has(o, "hist", |h| json!({"backend": or(h, "backend", "?".into()), "days": or(h, "days", 0.into()), "rows": or(h, "rows", 0.into()), "pend": or(h, "pend", 0.into()), "fails": or(h, "fails", 0.into())})),
        "log": has(o, "log", |l| json!({"on": b(l, "on"), "files": or(l, "files", 0.into()), "kb": num(round(f(l, "bytes").unwrap_or(0.0) / 1024.0))})),
        "br": if b(o, "browser") { format!("{} {}", s(at(o, "browser"), "name"), at(at(o, "browser"), "version").as_str().map_or_else(|| at(at(o, "browser"), "version").to_string(), str::to_string)) } else { String::new() },
        "os": s(at(o, "browser"), "os"),
        "miss": arr(at(o, "missing")), "wake": b(o, "wake"), "sharing": b(o, "sharing"), "tone": s(o, "tone"),
        "net": has(o, "net", |n| json!({"on": at(n, "online") != &Value::Bool(false), "type": s(n, "type")})),
        "packs": packs,
        "prev": has(o, "prev", |p| { let mut m = Map::new(); m.insert("clean".into(), b(p, "clean").into()); m.insert("at".into(), or(p, "at", Value::Null));
            if b(p, "why") { m.insert("why".into(), at(p, "why").clone()); } Value::Object(m) }),
        "setup": has(o, "setup", |x| json!({"ready": at(x, "ready"), "total": at(x, "total"), "missing": arr(at(x, "missing")), "todo": arr(at(x, "todo")), "off": arr(at(x, "off"))})),
    })
}

/// What is worth sending at once: seen or not, charging, a 10 % battery step, a pack up, down or weak, the store, the
/// network, the wake lock, the share.
pub fn changed(a: &Value, c: &Value) -> bool {
    if !truthy(a) || !truthy(c) {
        return true;
    }
    let key = |v: &Value| {
        let packs: Vec<Value> = list(at(v, "packs"))
            .iter()
            .map(|p| {
                json!([
                    at(p, "name"),
                    at(p, "conn"),
                    f(p, "drops").unwrap_or(0.0) >= LINK_WEAK_DROPS
                ])
            })
            .collect();
        json!([
            at(v, "vis"),
            has(v, "bat", |x| json!([
                at(x, "chg"),
                (f(x, "pct").unwrap_or(0.0) / 10.0).floor()
            ])),
            packs,
            at(at(v, "hist"), "backend"),
            at(at(v, "net"), "on"),
            at(v, "wake"),
            at(v, "sharing")
        ])
    };
    key(a) != key(c)
}
pub fn due(o: &Value) -> bool {
    let why = o.get("why").map_or("tick", |w| w.as_str().unwrap_or(""));
    match some(o, "lastSentAt") {
        Some(t) if why == "tick" => b(o, "changed") || f(o, "now").unwrap_or(0.0) - t >= EVERY_MS,
        _ => true,
    }
}

/// The reader phone's battery: 'low' once per dip, 'unplugged', 'plugged', else null. ps = {seen, chg, low}.
pub fn phone_power(ps: &Value, bat: &Value) -> Value {
    let Some(pct) = f(bat, "pct") else {
        return json!({"ps": ps, "ev": null});
    };
    let (chg, was) = (
        b(bat, "chg"),
        at(ps, "chg").as_bool().filter(|_| b(ps, "seen")),
    );
    let low = !chg && pct <= PHONE_LOW_PCT;
    let ev = match was {
        _ if low && !b(ps, "low") => Some("low"),
        Some(true) if !chg => Some("unplugged"),
        Some(false) if chg => Some("plugged"),
        _ => None,
    };
    json!({"ps": {"seen": true, "chg": chg, "low": low}, "ev": ev})
}

/// The setup checklist in numbers: items = [{id, state: ok | done | off | missing | todo | unknown}].
pub fn checklist(items: &Value) -> Value {
    let by = |st: &str| -> Vec<Value> {
        list(items)
            .iter()
            .filter(|i| s(i, "state") == st)
            .map(|i| at(i, "id").clone())
            .collect()
    };
    let (missing, todo) = (by("missing"), by("todo"));
    let ready = list(items)
        .iter()
        .filter(|i| matches!(s(i, "state"), "ok" | "done" | "off"))
        .count();
    json!({"ready": ready, "total": list(items).len(), "ok": missing.is_empty() && todo.is_empty(), "missing": missing, "todo": todo, "unknown": by("unknown"), "off": by("off")})
}

/// Times of the last hour only; a clock that went back forgets.
pub fn prune(times: &[Value], now: f64) -> Vec<f64> {
    let mut t: Vec<f64> = times.iter().filter_map(Value::as_f64).collect();
    let from = t
        .iter()
        .position(|x| now - x <= LINK_WINDOW_MS && *x <= now)
        .unwrap_or(t.len());
    t.drain(..from);
    let over = t.len().saturating_sub(LINK_MAX_EVENTS);
    t.drain(..over);
    t
}
