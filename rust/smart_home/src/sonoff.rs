//! Sonoff and other eWeLink devices on the local network. In the maker's DIY mode a device talks plainly
//! (https://help.sonoff.tech/docs/DIY-MODE-API-PROTOCOL). Otherwise everything is sealed with the device's own key,
//! which the eWeLink account has; how it is sealed is from the MIT-licensed SonoffLAN (github.com/AlexxIT/SonoffLAN).
//! A device tells its state by itself in its mDNS record; commands go to its HTTP port (8081).
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use aes::cipher::{block_padding::Pkcs7, BlockModeDecrypt, BlockModeEncrypt, KeyIvInit};
use base64::{engine::general_purpose::STANDARD, Engine};
use md5::{Digest, Md5};
use serde_json::{json, Map, Value};

pub const MDNS: &str = "_ewelink._tcp";
pub const PORT: u16 = 8081;

fn key(devicekey: &str) -> [u8; 16] {
    Md5::digest(devicekey.as_bytes()).into()
}
pub(crate) fn seal(devicekey: &str, iv: &[u8; 16], text: &str) -> String {
    let c = cbc::Encryptor::<aes::Aes128>::new(&key(devicekey).into(), &(*iv).into());
    STANDARD.encode(c.encrypt_padded_vec::<Pkcs7>(text.as_bytes()))
}
/// What was sealed, from its base64.
pub(crate) fn unseal(devicekey: &str, iv: &[u8; 16], data: &[u8]) -> Result<Vec<u8>, String> {
    let data = STANDARD.decode(data).map_err(|_| "not base64")?;
    let c = cbc::Decryptor::<aes::Aes128>::new(&key(devicekey).into(), &(*iv).into());
    c.decrypt_padded_vec::<Pkcs7>(&data)
        .map_err(|_| "the device key does not fit".into())
}
fn open(devicekey: &str, iv: &str, data: &str) -> Result<Value, String> {
    let iv: [u8; 16] = STANDARD
        .decode(iv)
        .ok()
        .and_then(|v| v.try_into().ok())
        .ok_or("no iv")?;
    let t = unseal(devicekey, &iv, data.as_bytes())?;
    serde_json::from_slice(&t).map_err(|_| "the device key does not fit".into())
}

/// The switches of what a device tells: [{id, on}], and all of it as it came.
pub(crate) fn state(d: &Value) -> Value {
    let on = |x: &Value| x["switch"].as_str().map(|s| s == "on");
    let l: Vec<Value> = match d["switches"].as_array() {
        Some(l) => l
            .iter()
            .map(|x| json!({"id": x["outlet"].as_u64().unwrap_or(0), "on": on(x)}))
            .collect(),
        None => on(d)
            .map(|on| json!({"id": 0, "on": on}))
            .into_iter()
            .collect(),
    };
    json!({"switches": l, "all": d})
}

/// A device's mDNS record {id, type, encrypt, iv, seq, data1..data4} -> {id, type, sealed, seq, state}. state null: sealed,
/// and no key given yet.
pub fn found(txt: &Value, devicekey: &str) -> Result<Value, String> {
    let s = |k: &str| txt[k].as_str().unwrap_or("");
    if s("id").is_empty() {
        return Err("no device id".into());
    }
    let data = ["data1", "data2", "data3", "data4"].map(s).concat();
    let sealed = s("encrypt") == "true";
    let st = if !sealed {
        state(&serde_json::from_str(&data).map_err(|_| "not JSON")?)
    } else if devicekey.is_empty() {
        Value::Null
    } else {
        state(&open(devicekey, s("iv"), &data)?)
    };
    Ok(json!({"id": s("id"), "type": s("type"), "sealed": sealed, "seq": s("seq"), "state": st}))
}

/// {id, sealed, outlet: null | n} and on / off (null = tell your state) -> {method, path, body}. iv = 16 random bytes in
/// base64, new for every message; seq = the caller's time in ms, as text.
pub fn ask(dev: &Value, devicekey: &str, iv: &str, o: &Value) -> Result<Value, String> {
    let id = dev["id"]
        .as_str()
        .filter(|x| !x.is_empty())
        .ok_or("no device id")?;
    if !dev["outlet"].is_null() && !dev["outlet"].is_u64() {
        return Err("which outlet?".into());
    }
    let (cmd, data) = match (o["on"].as_bool(), dev["outlet"].as_u64()) {
        (None, _) => (
            if dev["sealed"].as_bool() == Some(true) {
                "getState"
            } else {
                "info"
            },
            json!({}),
        ),
        (Some(on), None) => ("switch", json!({"switch": if on { "on" } else { "off" }})),
        (Some(on), Some(n)) => (
            "switches",
            json!({"switches": [{"switch": if on { "on" } else { "off" }, "outlet": n}]}),
        ),
    };
    let mut b = Map::new();
    b.insert("deviceid".into(), id.into());
    if dev["sealed"].as_bool() == Some(true) {
        if devicekey.is_empty() {
            return Err("the device key is missing".into());
        }
        let v: [u8; 16] = STANDARD
            .decode(iv)
            .ok()
            .and_then(|v| v.try_into().ok())
            .ok_or("no iv")?;
        b.insert("sequence".into(), o["seq"].as_str().unwrap_or("0").into());
        b.insert("selfApikey".into(), "123".into()); // any text: the device wants the field
        b.insert("encrypt".into(), true.into());
        b.insert("iv".into(), iv.into());
        b.insert("data".into(), seal(devicekey, &v, &data.to_string()).into());
    } else {
        b.insert("data".into(), data);
    }
    Ok(json!({"method": "POST", "path": format!("/zeroconf/{cmd}"), "body": b}))
}

/// The answer to a request -> {ok, error, state}.
pub fn answer(a: &Value, devicekey: &str) -> Result<Value, String> {
    let code = a["error"].as_i64().ok_or("not an answer")?;
    let d = &a["data"];
    let st = match (a["encrypt"].as_bool(), d) {
        (Some(true), Value::String(t)) if !devicekey.is_empty() => {
            state(&open(devicekey, a["iv"].as_str().unwrap_or(""), t)?)
        }
        (_, Value::Object(_)) => state(d),
        (None | Some(false), Value::String(t)) => {
            serde_json::from_str(t).map_or(Value::Null, |v| state(&v))
        } // old firmware: JSON in a text
        _ => Value::Null,
    };
    Ok(json!({"ok": code == 0, "error": code, "state": st}))
}
