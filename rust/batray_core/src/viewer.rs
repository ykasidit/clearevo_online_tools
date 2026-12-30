//! What a viewer makes of what arrives: is the reader there, is a battery live, how a reader that is gone went away.
use crate::js::{at, b, f, list, num, s, some, truthy};
use crate::share::{FRESH_MS, SILENT_MS};
use serde_json::{json, Value};

/// Something of the reader or of one battery, by its kind.
const KINDS: [&str; 9] = [
    "data",
    "info",
    "settings",
    "packs",
    "hello",
    "hist-file",
    "status",
    "log-id",
    "tv",
];
/// {k, id: p.id, t} of an opened message (its value stays with the caller): is it one of ours?
pub fn valid(kind: &Value, id: &Value, t: &Value) -> bool {
    kind.as_str().is_some_and(|k| KINDS.contains(&k))
        && id.as_str().is_some_and(|x| x.encode_utf16().count() <= 64)
        && t.is_number()
}
/// Older than fresh_ms when it arrives: it comes out of a queue (a frozen tab, a stalled link).
pub fn stale(t: Option<f64>, now: f64, fresh_ms: f64) -> bool {
    t.is_some_and(|t| now - t > fresh_ms)
}
pub fn flowing(last_rx: Option<f64>, now: f64, fresh_ms: f64) -> bool {
    last_rx.is_some_and(|t| now - t < fresh_ms)
}

/// null = not known yet. Fresh data proves the reader whatever the relay says; the relay's "live" is only a socket, which
/// Android leaves up when it freezes the page: nothing for silentMs since ours opened = not there.
pub fn reader_present(o: &Value) -> Value {
    let now = f(o, "now").unwrap_or(0.0);
    if flowing(f(o, "lastRxAt"), now, f(o, "freshMs").unwrap_or(FRESH_MS)) {
        return true.into();
    }
    let live = at(o, "serverLive");
    if live.is_null() {
        return Value::Null;
    }
    let heard = |k| f(o, k).unwrap_or(0.0);
    let silent = f(o, "openAt").is_some_and(|x| {
        now - x.max(heard("lastRxAt")).max(heard("lastAnyAt"))
            > f(o, "silentMs").unwrap_or(SILENT_MS)
    });
    (truthy(live) && !silent).into()
}

/// A battery is live with the reader's socket, its own word on the battery, and a reading that is fresh or still awaited.
pub fn pack_live(o: &Value) -> bool {
    b(o, "live")
        && at(o, "readerConnected") != &json!(false)
        && f(o, "lastFrameAt")
            .is_none_or(|t| f(o, "now").unwrap_or(0.0) - t <= f(o, "freshMs").unwrap_or(FRESH_MS))
}
/// The stream, the reader and each battery are three things: live | readerOff | stream | packOff | packStale.
pub fn pack_state(o: &Value) -> &'static str {
    if b(o, "packLive") {
        "live"
    } else if b(o, "readerGone") {
        "readerOff"
    } else if !b(o, "streamLive") {
        "stream"
    } else if at(o, "readerConnected") == &json!(false) {
        "packOff"
    } else {
        "packStale"
    }
}
/// The battery shown: the person's pick stands, else the first live one when the present one is not.
pub fn pick(packs: &Value, active: &Value, picked: bool) -> Value {
    let l = list(packs);
    if picked || l.iter().any(|p| at(p, "id") == active && b(p, "live")) {
        return active.clone();
    }
    l.iter()
        .find(|p| b(p, "live"))
        .map_or_else(|| active.clone(), |p| at(p, "id").clone())
}

/// How the reader went away, from its last words and how the relay saw its socket end: closed | frozen | hidden |
/// unanswered (its pings were not) | vanished (killed, or the network) | unknown.
pub fn end_reason(o: &Value) -> &'static str {
    let (code, why) = (f(o, "code").unwrap_or(0.0) as i64, s(o, "lastWhy"));
    if why == "pagehide" || code == 1001 {
        "closed"
    } else if why == "freeze" || code == 4004 {
        "frozen"
    } else if why == "hidden" || at(o, "lastVis") == &json!(false) {
        "hidden"
    } else if code == 4001 {
        "unanswered"
    } else if code == 1006 {
        "vanished"
    } else {
        "unknown"
    }
}
/// The picture of an absent reader: {status, statusAt, gone: {at, code}, now} -> since when, how, and what it last said.
pub fn offline(o: &Value) -> Value {
    let (st, gone) = (at(o, "status"), at(o, "gone"));
    if !truthy(st) && !truthy(gone) {
        return Value::Null;
    }
    let since = some(gone, "at").or(f(o, "statusAt")).filter(|x| *x != 0.0);
    let last = list(at(st, "packs"))
        .iter()
        .filter_map(|p| f(p, "at"))
        .fold(0.0, f64::max);
    let text = |k: &str| at(st, k).as_str().unwrap_or("").to_string();
    json!({
        "since": some(gone, "at").map_or_else(|| at(o, "statusAt").clone(), num),
        "agoMs": since.map(|t| num((f(o, "now").unwrap_or(0.0) - t).max(0.0))),
        "reason": end_reason(&json!({"code": at(gone, "code"), "lastWhy": at(st, "why"), "lastVis": at(st, "vis")})),
        "code": at(gone, "code"), "packs": list(at(st, "packs")), "lastReading": if last > 0.0 { num(last) } else { Value::Null },
        "bat": at(st, "bat"), "br": text("br"), "hist": at(st, "hist"), "ver": text("ver"), "statusAt": at(o, "statusAt"), "why": at(st, "why"),
    })
}
