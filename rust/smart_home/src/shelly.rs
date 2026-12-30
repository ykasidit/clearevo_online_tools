//! Shelly: open and documented by the maker, on the local network without any account
//! (https://shelly-api-docs.shelly.cloud). Two generations: the first answers plain HTTP paths, the second and later ones
//! JSON-RPC (POST /rpc, or a WebSocket at /rpc that also tells every change by itself).
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use crate::hex;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

pub const MDNS: &str = "_shelly._tcp"; // the second generation on
pub const MDNS_OLD: &str = "_http._tcp"; // the first: names that begin with "shelly"

/// The answer to GET /shelly, which needs no password -> {gen, id, model, locked}, or null for something else.
pub fn who(a: &Value) -> Value {
    if let (Some(gen), Some(id)) = (a["gen"].as_u64().filter(|g| *g >= 2), a["id"].as_str()) {
        return json!({"gen": gen, "id": id, "model": a["model"], "locked": a["auth_en"].as_bool().unwrap_or(false)});
    }
    match (a["type"].as_str(), a["mac"].as_str()) {
        (Some(t), Some(mac)) => {
            json!({"gen": 1, "id": mac, "model": t, "locked": a["auth"].as_bool().unwrap_or(false)})
        }
        _ => Value::Null,
    }
}

/// {method, path, body}: an HTTP request (body null: none).
fn rpc(method: &str, params: Value) -> Value {
    json!({"method": "POST", "path": "/rpc", "body": {"id": 1, "src": "batray", "method": method, "params": params}})
}
pub fn ask_status(gen: u64) -> Value {
    if gen < 2 {
        return json!({"method": "GET", "path": "/status", "body": null});
    }
    rpc("Shelly.GetStatus", json!({}))
}
pub fn set(gen: u64, id: u64, on: bool) -> Value {
    if gen < 2 {
        let turn = if on { "on" } else { "off" };
        return json!({"method": "GET", "path": format!("/relay/{id}?turn={turn}"), "body": null});
    }
    rpc("Switch.Set", json!({"id": id, "on": on}))
}

/// What a status, or a NotifyStatus / NotifyFullStatus, says of the switches: [{id, on, w, v, a, wh}], null = not told. A
/// change tells only what changed, so an absent value is null, never 0. {"error": ..} when the plug refused.
pub fn state(a: &Value) -> Value {
    if a["error"].is_object() {
        return json!({"error": a["error"]["message"].as_str().unwrap_or("refused"), "code": a["error"]["code"]});
    }
    let s = [&a["result"], &a["params"]]
        .into_iter()
        .find(|x| x.is_object())
        .unwrap_or(a);
    if let Some(l) = s["relays"].as_array() {
        // the first generation counts energy in watt-minutes
        let m = |i: usize| &s["meters"][i];
        let l = l.iter().enumerate().map(|(i, r)| {
            json!({"id": i, "on": r["ison"].as_bool(), "w": m(i)["power"].as_f64(), "v": s["voltage"].as_f64(), "a": null,
                "wh": m(i)["total"].as_f64().map(|x| x / 60.0)})
        });
        return l.collect();
    }
    let mut out: Vec<(u64, Value)> = Vec::new();
    for (k, x) in s.as_object().unwrap_or(&Map::new()) {
        let id = k.strip_prefix("switch:").or_else(|| k.strip_prefix("pm1:"));
        let Some(id) = id.and_then(|i| i.parse::<u64>().ok()) else {
            continue;
        };
        out.push((id, json!({"id": id, "on": x["output"].as_bool(), "w": x["apower"].as_f64(), "v": x["voltage"].as_f64(), "a": x["current"].as_f64(),
            "wh": x["aenergy"]["total"].as_f64()})));
    }
    out.sort_by_key(|x| x.0);
    out.into_iter().map(|x| x.1).collect()
}

/// A refusal's challenge -> {realm, nonce}, or null: the WWW-Authenticate header of an HTTP 401, or the message (JSON
/// text) of an RPC error 401.
pub fn challenge(t: &str) -> Value {
    if let Ok(m) = serde_json::from_str::<Value>(t) {
        // a number before firmware 2.0.0, a text since: it goes back as it came
        let nonce = Some(&m["nonce"]).filter(|n| n.is_string() || n.is_u64());
        return match (
            m["realm"].as_str(),
            nonce,
            m["algorithm"].as_str().unwrap_or("SHA-256"),
        ) {
            (Some(realm), Some(nonce), "SHA-256") => json!({"realm": realm, "nonce": nonce}),
            _ => Value::Null,
        };
    }
    let Some(rest) = t.trim().strip_prefix("Digest ") else {
        return Value::Null;
    };
    let get = |k: &str| {
        rest.split(',').find_map(|p| {
            let (n, v) = p.split_once('=')?;
            n.trim()
                .eq_ignore_ascii_case(k)
                .then(|| v.trim().trim_matches('"').to_string())
        })
    };
    match (get("realm"), get("nonce"), get("algorithm").as_deref()) {
        (Some(realm), Some(nonce), Some("SHA-256")) => json!({"realm": realm, "nonce": nonce}),
        _ => Value::Null, // MD5: no Shelly asks for it
    }
}

fn sha(t: &str) -> String {
    hex(&Sha256::digest(t.as_bytes()))
}
/// The answer to a challenge. method + path of an HTTP request -> {header} (Authorization); both "" -> {auth}, the object an
/// RPC frame on a WebSocket carries. nc counts the uses of one nonce from 1. cnonce: the caller's random digits.
pub fn auth(
    ch: &Value,
    password: &str,
    nc: u64,
    cnonce: &str,
    method: &str,
    path: &str,
) -> Option<Value> {
    let realm = ch["realm"].as_str()?;
    let nonce = match &ch["nonce"] {
        Value::String(s) => s.clone(),
        n => n.as_u64()?.to_string(),
    };
    let ws = method.is_empty();
    if cnonce.is_empty()
        || !cnonce.bytes().all(|b| b.is_ascii_digit())
        || realm.contains('"')
        || nonce.contains('"')
    {
        return None;
    }
    let nc = format!("{nc:08x}");
    // an RPC frame carries a number: hashed as it is written there, without leading zeros
    let number = if ws { cnonce.parse::<u64>().ok()? } else { 0 };
    let cnonce = if ws {
        number.to_string()
    } else {
        cnonce.into()
    };
    let ha1 = sha(&format!("admin:{realm}:{password}"));
    let ha2 = if ws {
        sha("dummy_method:dummy_uri")
    } else {
        sha(&format!("{method}:{path}"))
    };
    let response = sha(&format!("{ha1}:{nonce}:{nc}:{cnonce}:auth:{ha2}"));
    if ws {
        return Some(
            json!({"auth": {"realm": realm, "username": "admin", "nonce": ch["nonce"], "cnonce": number, "nc": nc, "response": response,
            "algorithm": "SHA-256"}}),
        );
    }
    Some(
        json!({"header": format!("Digest username=\"admin\", realm=\"{realm}\", nonce=\"{nonce}\", uri=\"{path}\", algorithm=SHA-256, response=\"{response}\", qop=auth, nc={nc}, cnonce=\"{cnonce}\"")}),
    )
}
