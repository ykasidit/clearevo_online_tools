//! Sharing (batray_merge phase 6): BatRay's live-share format, byte for byte, so one relay and one kind of link
//! serve BatRay and Bluetooth GNSS. public/batray/live-logic.js is the reference:
//! - the room key: 16 random bytes, base64url without padding (22 characters), only in the link's `#k=` fragment;
//! - a message: AES-128-GCM, 12-byte IV || ciphertext with its 16-byte tag, of the JSON envelope
//!   `{k, p: {id, name}, v, t}`; on the socket as standard base64 (`btoa`) in `{"type":"d","b":..,"slot":..}`.
//!
//! Pure: the key and every IV come from the caller (the app's SecureRandom, the page's getRandomValues); no clock,
//! no IO. A fresh random IV per message, as BatRay: at a few messages a second a 96-bit random IV does not repeat.
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes128Gcm, Key, Nonce};
use serde_json::{json, Value};

pub const KEY_LEN: usize = 16;
pub const IV_LEN: usize = 12;
pub const TAG_LEN: usize = 16;
/// The viewer page on clearevo.com (public/btgnss in clearevo_online_tools): `<origin>/btgnss/?view=<room>#k=<key>`.
pub const VIEW_ORIGIN: &str = "https://www.clearevo.com";
pub const VIEW_PATH: &str = "/btgnss/";
/// The envelope kind of the phone's view state; `hello` carries the share name.
pub const KIND_GNSS: &str = "gnss";
/// The relay drops a socket message over 64 KiB (room.rs MAX_MSG_BYTES): a plaintext this long seals to about
/// 61.4 KiB of base64, which leaves room for the `{"type":"d",...}` around it.
pub const PLAIN_MAX: usize = 46 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShareError {
    BadBase64,
    BadKey,
    BadIv,
    Short,
    /// Wrong key, or the message was cut or changed: GCM's tag did not match.
    Auth,
    TooBig,
    NotUtf8,
    NotJson,
}

impl std::fmt::Display for ShareError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let s = match self {
            ShareError::BadBase64 => "bad base64",
            ShareError::BadKey => "bad key",
            ShareError::BadIv => "bad iv",
            ShareError::Short => "short message",
            ShareError::Auth => "not readable with this key",
            ShareError::TooBig => "too big",
            ShareError::NotUtf8 => "not utf-8",
            ShareError::NotJson => "not json",
        };
        f.write_str(s)
    }
}

const URL64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const STD64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn enc(bytes: &[u8], abc: &[u8; 64], pad: bool) -> String {
    let mut s = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (u32::from(c[0]) << 16)
            | (u32::from(*c.get(1).unwrap_or(&0)) << 8)
            | u32::from(*c.get(2).unwrap_or(&0));
        let out = c.len() + 1;
        for i in 0..4 {
            if i < out {
                s.push(abc[((n >> (18 - 6 * i)) & 63) as usize] as char);
            } else if pad {
                s.push('=');
            }
        }
    }
    s
}

fn dec(s: &str, abc: &[u8; 64], pad: bool) -> Result<Vec<u8>, ShareError> {
    let b = s.as_bytes();
    let body = if pad {
        if !b.len().is_multiple_of(4) {
            return Err(ShareError::BadBase64);
        }
        let n = b.iter().rev().take_while(|c| **c == b'=').count();
        if n > 2 {
            return Err(ShareError::BadBase64);
        }
        &b[..b.len() - n]
    } else {
        b
    };
    if body.len() % 4 == 1 {
        return Err(ShareError::BadBase64);
    }
    let mut out = Vec::with_capacity(body.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0u32);
    for c in body {
        let v = abc
            .iter()
            .position(|x| x == c)
            .ok_or(ShareError::BadBase64)? as u32;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    // the bits left over must be zero: one text, one value (the JS writer never sets them)
    if acc != 0 {
        return Err(ShareError::BadBase64);
    }
    Ok(out)
}

/// live-logic.js toB64url: base64url, no padding.
pub fn to_b64url(bytes: &[u8]) -> String {
    enc(bytes, URL64, false)
}

/// live-logic.js fromB64url, strict: only the url alphabet, no padding, no stray bits.
pub fn from_b64url(s: &str) -> Result<Vec<u8>, ShareError> {
    dec(s, URL64, false)
}

/// btoa: standard base64 with padding (the `b` of a socket message).
pub fn to_b64(bytes: &[u8]) -> String {
    enc(bytes, STD64, true)
}

/// atob for what btoa writes: standard alphabet, padded.
pub fn from_b64(s: &str) -> Result<Vec<u8>, ShareError> {
    dec(s, STD64, true)
}

/// A room id, a publisher token or a key: 22 url-safe base64 characters (live-logic.js validKey / validRoom).
pub fn valid_id(s: &str) -> bool {
    s.len() == 22
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

pub fn key_from_b64url(s: &str) -> Result<[u8; KEY_LEN], ShareError> {
    if !valid_id(s) {
        return Err(ShareError::BadKey);
    }
    let v = from_b64url(s).map_err(|_| ShareError::BadKey)?;
    v.try_into().map_err(|_| ShareError::BadKey)
}

/// IV || ciphertext+tag, as live-logic.js encrypt writes it.
pub fn seal(
    key: &[u8; KEY_LEN],
    iv: &[u8; IV_LEN],
    plaintext: &[u8],
) -> Result<Vec<u8>, ShareError> {
    if plaintext.len() > PLAIN_MAX {
        return Err(ShareError::TooBig);
    }
    let c = Aes128Gcm::new(Key::<Aes128Gcm>::from_slice(key));
    let ct = c
        .encrypt(Nonce::from_slice(iv), plaintext)
        .map_err(|_| ShareError::TooBig)?;
    let mut out = Vec::with_capacity(IV_LEN + ct.len());
    out.extend_from_slice(iv);
    out.extend_from_slice(&ct);
    Ok(out)
}

/// The plaintext of IV || ciphertext+tag, or why not (a cut, changed or foreign message is Auth or Short).
pub fn open(key: &[u8; KEY_LEN], msg: &[u8]) -> Result<Vec<u8>, ShareError> {
    // live-logic.js refuses under 13 bytes; under IV + tag nothing can authenticate either
    if msg.len() < IV_LEN + TAG_LEN {
        return Err(ShareError::Short);
    }
    let c = Aes128Gcm::new(Key::<Aes128Gcm>::from_slice(key));
    c.decrypt(Nonce::from_slice(&msg[..IV_LEN]), &msg[IV_LEN..])
        .map_err(|_| ShareError::Auth)
}

/// live-logic.js envelope(kind, pack, v): `{k, p: {id, name}, v, t}` (t = the sender's clock, ms).
pub fn envelope(kind: &str, id: &str, name: &str, v: Value, t_ms: f64) -> Value {
    json!({ "k": kind, "p": { "id": id, "name": name }, "v": v, "t": t_ms })
}

/// The view state (or any JSON value) of `kind` sealed for the socket: standard base64 of IV || ciphertext.
pub fn seal_envelope(
    key_b64: &str,
    iv: &[u8],
    kind: &str,
    id: &str,
    name: &str,
    v_json: &str,
    t_ms: f64,
) -> Result<String, ShareError> {
    let key = key_from_b64url(key_b64)?;
    let iv: [u8; IV_LEN] = iv.try_into().map_err(|_| ShareError::BadIv)?;
    let v: Value = serde_json::from_str(v_json).map_err(|_| ShareError::NotJson)?;
    if !t_ms.is_finite() {
        return Err(ShareError::NotJson);
    }
    let text = envelope(kind, id, name, v, t_ms).to_string();
    Ok(to_b64(&seal(&key, &iv, text.as_bytes())?))
}

/// A socket message's `b` opened to its envelope JSON.
pub fn open_wire(key_b64: &str, b64: &str) -> Result<Value, ShareError> {
    let key = key_from_b64url(key_b64)?;
    let bytes = from_b64(b64)?;
    let pt = open(&key, &bytes)?;
    let text = std::str::from_utf8(&pt).map_err(|_| ShareError::NotUtf8)?;
    serde_json::from_str(text).map_err(|_| ShareError::NotJson)
}

/// `{"type":"d","b":..,"slot":..}`, the publisher's data message (relay room.rs).
pub fn wire_d(b64: &str, slot: Option<&str>) -> String {
    let mut m = json!({ "type": "d", "b": b64 });
    if let Some(s) = slot {
        m["slot"] = Value::String(s.to_string());
    }
    m.to_string()
}

/// The viewer link: `https://www.clearevo.com/btgnss/?view=<room>#k=<key>`. The key is in the fragment, which a
/// browser never sends to a server. None for an id or key that is not 22 url-safe characters.
pub fn share_link(room: &str, key_b64: &str) -> Option<String> {
    (valid_id(room) && valid_id(key_b64))
        .then(|| format!("{VIEW_ORIGIN}{VIEW_PATH}?view={room}#k={key_b64}"))
}

fn param<'a>(q: &'a str, name: &str) -> Option<&'a str> {
    q.split('&')
        .find_map(|kv| kv.strip_prefix(name).and_then(|r| r.strip_prefix('=')))
}

/// (room, key) of a share link, as live-logic.js parseShare reads it: `view` from the query, `k` from the fragment.
/// Any http(s) address is taken (a BatRay or a test origin), the ids must be valid.
pub fn parse_share(href: &str) -> Option<(String, String)> {
    let href = href.trim();
    let rest = href
        .strip_prefix("https://")
        .or_else(|| href.strip_prefix("http://"))?;
    let (before, frag) = rest.split_once('#')?;
    let (_, query) = before.split_once('?')?;
    let room = param(query, "view")?;
    let key = param(frag, "k")?;
    (valid_id(room) && valid_id(key)).then(|| (room.to_string(), key.to_string()))
}
