//! What a sharing reader sends and when, when its socket is dead, and which viewer asks it takes.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use crate::js::{at, b, f, list, num, s};
use serde_json::{json, Map, Value};

pub const FRESH_MS: f64 = 15_000.0; // a viewer calls a reading live this long
pub const SILENT_MS: f64 = 35_000.0; // a sharing reader says hello every 10 s
pub const IDLE_PUBLISH_MS: f64 = 3000.0;
pub const BUSY_PUBLISH_MS: f64 = 1000.0; // the service: a battery's readings to its viewers
pub const BUSY_SLACK_MS: f64 = 100.0; // the page: a battery that speaks once a second, a little early, is not halved
pub const SEND_FRESH_MS: f64 = 8000.0; // an older one is not sent: the room counts its age from the arrival
pub const SNAPSHOT_MS: f64 = 10_000.0;
pub const SIG_PING_MS: f64 = 10_000.0;
pub const SIG_DEAD_MS: f64 = 30_000.0;
pub const REQ_BURST: i64 = 5;
pub const REQ_WINDOW_MS: f64 = 10_000.0;
pub const REQ_SENDERS_MAX: usize = 64;
pub const LOG_REQ_MIN_MS: f64 = 120_000.0;

pub fn constants() -> Value {
    json!({"FRESH_MS": num(FRESH_MS), "SILENT_MS": num(SILENT_MS), "IDLE_PUBLISH_MS": num(IDLE_PUBLISH_MS), "SIG_PING_MS": num(SIG_PING_MS), "SIG_DEAD_MS": num(SIG_DEAD_MS), "REQ_BURST": REQ_BURST,
        "REQ_WINDOW_MS": num(REQ_WINDOW_MS), "REQ_SENDERS_MAX": REQ_SENDERS_MAX, "LOG_REQ_MIN_MS": num(LOG_REQ_MIN_MS), "SNAPSHOT_MS": num(SNAPSHOT_MS)})
}

/// One reading per battery a second while somebody watches (owner, 2026-12-30: the page as the app), else one every
/// every_ms (the room's kept one stays fresh). A clock set back lets one go: a viewer is never left waiting for it.
pub fn data_due(viewers: f64, last: Option<f64>, now: f64, every_ms: f64) -> bool {
    if viewers > 0.0 {
        return !last.is_some_and(|t| (0.0..BUSY_PUBLISH_MS - BUSY_SLACK_MS).contains(&(now - t)));
    }
    !last.is_some_and(|t| now - t < every_ms)
}

pub const STEADY_MS: f64 = 60_000.0; // a socket that held this long starts the waits over
/// Failures in a row after a socket ended that was up for up_ms (0 = it never opened).
pub fn fails_after(fails: f64, up_ms: f64) -> f64 {
    if up_ms >= STEADY_MS {
        1.0
    } else {
        fails + 1.0
    }
}

/// The socket now: 'reopen' after SIG_DEAD_MS without any message, 'ping' when one is due, else 'wait'.
pub fn socket(last_msg: f64, last_ping: f64, now: f64) -> Value {
    if now - last_msg >= SIG_DEAD_MS {
        return json!({"action": "reopen", "silentS": num(crate::js::round((now - last_msg) / 1000.0))});
    }
    json!({"action": if now - last_ping >= SIG_PING_MS { "ping" } else { "wait" }})
}

/// May this viewer's ask be read? At most REQ_BURST per sender per window; g = {sender: {at, n}}. -> {g, ok}
pub fn admit(g: &Value, from: &str, now: f64) -> Value {
    let mut m: Map<String, Value> = g.as_object().cloned().unwrap_or_default();
    let old = |w: &Value| f(w, "at").is_none_or(|t| now - t >= REQ_WINDOW_MS || now < t);
    let mut n = 0;
    match m.get(from) {
        Some(w) if !old(w) => n = at(w, "n").as_i64().unwrap_or(0),
        found => {
            if found.is_none() && m.len() >= REQ_SENDERS_MAX {
                m.retain(|_, w| !old(w));
                if m.len() >= REQ_SENDERS_MAX {
                    return json!({"g": m, "ok": false});
                }
            }
            m.insert(from.into(), json!({"at": num(now), "n": 0}));
        }
    }
    if let Some(w) = m.get_mut(from) {
        w["n"] = (n + 1).into();
    }
    json!({"g": m, "ok": n < REQ_BURST})
}

/// A viewer asks for the reader's log: 'off', 'reuse' (the upload of a moment ago) or 'upload'.
pub fn log_ask(on: bool, last_id: &str, last_at: f64, now: f64, min_ms: f64) -> &'static str {
    if !on {
        "off"
    } else if !last_id.is_empty() && now - last_at < min_ms {
        "reuse"
    } else {
        "upload"
    }
}

/// What the service sends on this socket now. st: what it has sent (null = a new socket). o: {now, wall, viewers, head
/// (anything whose change resends hello and the list), status (statusSnapshot), packs: [{id, on, at, info, settings}]}
/// where info / settings are any marks that change with their text. -> {st, send: [{k, id}]}: 'hello', 'packs', 'status'
/// and per battery 'info', 'settings', 'data'. A battery that is not on sends nothing: a viewer takes anything of it as
/// "it is there".
pub fn due(st: &Value, o: &Value) -> Value {
    let (now, wall, viewers) = (
        f(o, "now").unwrap_or(0.0),
        f(o, "wall").unwrap_or(0.0),
        f(o, "viewers").unwrap_or(0.0),
    );
    let (first, status) = (st.is_null(), at(o, "status"));
    let ids: Vec<Value> = list(at(o, "packs"))
        .iter()
        .map(|p| json!([at(p, "id"), b(p, "on")]))
        .collect();
    let head = json!([at(o, "head"), ids]);
    let news = &head != at(st, "head");
    let changed = news || crate::status::changed(at(st, "status"), status);
    let late = |k: &str, ms: f64| f(st, k).is_none_or(|t| now - t >= ms);
    let (mut hello_at, mut status_at) = (at(st, "helloAt").clone(), at(st, "statusAt").clone());
    let (mut said, mut send) = (at(st, "status").clone(), Vec::new());
    if first || news || late("helloAt", SNAPSHOT_MS) {
        hello_at = num(now);
        send.push(json!({"k": "hello"}));
        send.push(json!({"k": "packs"}));
    }
    if first || changed || late("statusAt", crate::status::EVERY_MS) {
        status_at = num(now);
        said = status.clone();
        send.push(json!({"k": "status"}));
    }
    let (mut packs, mut data) = (Map::new(), Vec::new());
    let f_of = |m: &Map<String, Value>, k: &str| m.get(k).and_then(Value::as_f64);
    for p in list(at(o, "packs")) {
        let id = s(p, "id");
        let mut was = at(at(st, "packs"), id)
            .as_object()
            .cloned()
            .unwrap_or_default();
        if b(p, "on") {
            for k in ["info", "settings"] {
                if !at(p, k).is_null() && was.get(k) != Some(at(p, k)) {
                    was.insert(k.into(), at(p, k).clone());
                    send.push(json!({"k": k, "id": id}));
                }
            }
            let sent = was.get("sentAt").and_then(Value::as_f64);
            let every = if viewers > 0.0 {
                BUSY_PUBLISH_MS
            } else {
                IDLE_PUBLISH_MS
            };
            let read = f(p, "at").filter(|t| {
                *t > 0.0 && wall - t <= SEND_FRESH_MS && was.get("of") != Some(&num(*t))
            });
            // a new stored row never waits, and goes in the rows' order (they are one count over all batteries)
            let row = f(p, "row").filter(|r| viewers > 0.0 && f_of(&was, "row") != Some(*r));
            let at = f(p, "at").filter(|t| *t > 0.0 && wall - t <= SEND_FRESH_MS);
            let due = sent.is_none_or(|x| now - x >= every);
            if let Some(t) = read.filter(|_| due).or(at.filter(|_| row.is_some())) {
                was.insert("sentAt".into(), num(now));
                was.insert("of".into(), num(t));
                if let Some(r) = f(p, "row") {
                    was.insert("row".into(), num(r));
                }
                data.push((row, json!({"k": "data", "id": id})));
            }
        }
        packs.insert(id.into(), Value::Object(was));
    }
    data.sort_by(|a, b| a.0.unwrap_or(0.0).total_cmp(&b.0.unwrap_or(0.0)));
    send.extend(data.into_iter().map(|d| d.1));
    json!({"st": {"head": head, "helloAt": hello_at, "statusAt": status_at, "status": said, "packs": packs}, "send": send})
}

// ---- the messages themselves: what the reader (page or service) sends, sealed by its shell

/// {k, p: {id, name, key?}, v, t, ..extra}. pack null = about no single battery. extra: {r: the stored row} on a reading.
pub fn message(kind: &str, pack: &Value, v: &Value, t: f64, extra: &Value) -> Value {
    let p = if pack.is_null() {
        json!({"id": "*", "name": "*"})
    } else {
        let mut p = json!({"id": at(pack, "id"), "name": at(pack, "name")});
        if at(pack, "key").is_string() {
            p["key"] = at(pack, "key").clone();
        }
        p
    };
    let mut m = json!({"k": kind, "p": p, "v": v, "t": num(t)});
    for (k, x) in extra.as_object().into_iter().flatten() {
        m[k.as_str()] = x.clone();
    }
    m
}
/// Where the relay keeps a message for whoever comes later: one place per kind, and per battery (its number here, never
/// its id). "" = not kept: a piece of history or an answer is for one viewer.
pub fn slot(kind: &str, pack: Option<f64>) -> String {
    match (kind, pack) {
        ("hello" | "packs" | "status" | "tv", _) => kind.into(),
        ("data" | "info" | "settings", Some(n)) => format!("{kind}{n}"),
        _ => String::new(),
    }
}
/// The hello: {channel, version, cut}.
pub fn hello(name: &str, version: &str, cut: &Value) -> Value {
    json!({"channel": name, "version": version, "cut": cut})
}
/// The list of batteries as a viewer takes it.
pub fn packs(l: &Value) -> Value {
    list(l)
        .iter()
        .map(|p| {
            let mut o = json!({"id": at(p, "id"), "name": at(p, "name"), "demo": b(p, "demo"), "connected": b(p, "connected")});
            if at(p, "key").is_string() {
                o["key"] = at(p, "key").clone();
            }
            o
        })
        .collect()
}
/// One battery in the status: hundredths, as a viewer reads them. o: {name, connected, at, d (the reading), drops, fails}
pub fn status_pack(o: &Value) -> Value {
    let d = at(o, "d");
    let c = |k: &str| f(d, k).map(|x| num(crate::js::round(x * 100.0) / 100.0));
    json!({"name": at(o, "name"), "connected": b(o, "connected"), "at": crate::js::some(o, "at").map(num), "soc": c("soc"), "v": c("packV"), "a": c("current"),
        "drops": at(o, "drops"), "fails": at(o, "fails")})
}

fn word(t: &str, max: usize, more: &str) -> bool {
    (1..=max).contains(&t.len())
        && t.chars()
            .all(|c| c.is_ascii_alphanumeric() || more.contains(c))
}
/// A viewer's request as the relay hands it over: {type: hist-req | log-req | req, from, ..}; false = not one, not ours.
pub fn request_ok(m: &Value) -> bool {
    word(s(m, "from"), 40, "_-")
        && match s(m, "type") {
            "hist-req" => true,
            "req" => at(m, "b").is_string(),
            "log-req" => word(s(m, "nonce"), 32, ""),
            _ => false,
        }
}
/// The relay itself says that it does not know this room. Anything else, a 403 of something in front of it too, keeps the
/// room: people hold its link.
pub fn room_gone(status: f64, body: &str) -> bool {
    status == 404.0 && body.contains("no such room")
}
/// The key rides behind the #, which no browser sends to a server.
pub fn link(origin: &str, room: &str, key: &str) -> String {
    format!("{origin}/batray/?view={room}#k={key}")
}
