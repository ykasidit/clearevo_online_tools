//! Tuya (Smart Life) plugs on the local network, through rustuya-core: the link of one plug (`Plug`) and who announces
//! itself (`Finder`). A plug needs its local key, 16 characters that only Tuya's cloud gives out, for the person's own
//! account; it changes when the plug is paired anew.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
use base64::{engine::general_purpose::STANDARD, Engine};
use rand_core::Rng;
use rustuya_core::device::{Backoff, Config, Device, Event, Input};
use rustuya_core::{discovery, CommandType, DeviceType, Duration, Instant, Version};
use serde_json::{json, Value};

pub const PORTS: [u16; 3] = [6666, 6667, 7000]; // UDP: plugs announce themselves here
pub const PORT: u16 = 6668;

pub struct Plug(Device);

impl std::fmt::Debug for Plug {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Plug") // it holds the key
    }
}

/// {id, key, version ("3.1".."3.5", as the plug announces it)}. It wants to be dialled at once and again after a loss, 2 s
/// doubling to 60 s.
pub fn open(o: &Value) -> Result<Plug, String> {
    let s = |k: &str| o[k].as_str().unwrap_or("");
    let key: [u8; 16] = s("key")
        .as_bytes()
        .try_into()
        .map_err(|_| "the local key has 16 characters")?;
    if s("id").is_empty() {
        return Err("no device id".into());
    }
    // Auto (nothing told) would be taken for 3.3
    let version = Version::parse(s("version"))
        .filter(|v| *v != Version::Auto)
        .ok_or("no such version")?;
    Ok(Plug(Device::new(Config {
        version,
        dev_type: DeviceType::Default,
        device_id: s("id").into(),
        local_key: key,
        auto_reconnect: true,
        backoff: Backoff {
            base: Duration::from_secs(2),
            max: Duration::from_secs(60),
            jitter: Duration::from_millis(500),
        },
        heartbeat: Some(Duration::from_secs(10)), // a plug hangs up after about 30 s without a word
        idle_timeout: Some(Duration::from_secs(35)),
        handshake_timeout: Some(Duration::from_secs(10)),
    })))
}

/// One step of the plug's one loop. o: {in: connected | failed | closed | rx (b64) | query | set (dps: {"1": true}) | tick,
/// now: the caller's monotonic ms, t: the time in s} -> {dial: connect now, tx: [b64], events: [{k: ready | dps | lost |
/// error, ..}], next: when to step again at the latest}.
pub fn step(p: &mut Plug, o: &Value, rng: &mut impl Rng) -> Result<Value, String> {
    let (d, now) = (
        &mut p.0,
        Instant::from_millis(o["now"].as_u64().ok_or("no time")?),
    );
    let t = o["t"].as_u64().unwrap_or(0);
    let send = |cmd, data| Input::Send {
        cmd,
        data,
        cid: None,
        t,
    };
    let rx;
    let i = match o["in"].as_str().unwrap_or("") {
        "connected" => Some(Input::Connected),
        "failed" => Some(Input::ConnectFailed),
        "closed" => Some(Input::Closed),
        "rx" => {
            rx = STANDARD
                .decode(o["b64"].as_str().unwrap_or(""))
                .map_err(|_| "not base64")?;
            Some(Input::Received(&rx))
        }
        "query" => Some(send(CommandType::DpQuery, None)),
        "set" => {
            let dps = o["dps"]
                .as_object()
                .filter(|m| !m.is_empty())
                .ok_or("nothing to set")?;
            Some(send(CommandType::Control, Some(Value::Object(dps.clone()))))
        }
        "tick" => None,
        _ => return Err("no such step".into()),
    };
    if let Some(i) = i {
        d.handle_input(i, now, rng);
    }
    if d.poll_timeout().is_some_and(|x| x <= now) {
        d.handle_timeout(now, rng);
    }
    let (mut tx, mut ev) = (Vec::new(), Vec::new());
    while let Some(b) = d.poll_transmit() {
        tx.push(STANDARD.encode(b));
    }
    while let Some(e) = d.poll_event() {
        ev.extend(event(e));
    }
    Ok(
        json!({"dial": d.wants_connect(), "tx": tx, "events": ev, "next": d.poll_timeout().map(|x| x.as_millis())}),
    )
}

fn event(e: Event) -> Option<Value> {
    Some(match e {
        Event::Ready => json!({"k": "ready"}),
        Event::Disconnected => json!({"k": "lost"}),
        Event::ReconnectBackoffCapped { .. } => return None,
        Event::ProtocolError(e) => json!({"k": "error", "why": e.to_string()}),
        Event::Response(m) => {
            let v = serde_json::from_slice::<Value>(&m.payload).ok();
            let dps = v.as_ref().and_then(|v| {
                [&v["dps"], &v["data"]["dps"]]
                    .into_iter()
                    .find(|x| x.is_object())
                    .cloned()
            });
            match (dps, m.retcode) {
                (Some(d), _) => json!({"k": "dps", "dps": d}),
                (None, Some(c)) if c != 0 => {
                    json!({"k": "error", "why": format!("the plug refused ({c})")})
                }
                _ if v.is_none() && !m.payload.is_empty() => {
                    json!({"k": "error", "why": "not readable: the local key does not fit?"})
                }
                _ => return None, // a heartbeat's or a command's bare "ok"
            }
        }
    })
}

/// Who announces itself on PORTS (a datagram's sender must be the plug it names).
pub struct Finder(discovery::Discovery);

pub fn finder() -> Finder {
    Finder(discovery::Discovery::new(discovery::Config {
        cache_ttl: Duration::from_secs(600),
        broadcast_interval: Duration::from_secs(6),
        broadcast_burst: Some(3),
        local_ips: Vec::new(),
        require_source_match: true,
        max_entries: 256,
    }))
}
/// One datagram -> [{id, ip, version}] of plugs new or changed.
pub fn heard(
    f: &mut Finder,
    data: &[u8],
    from: std::net::IpAddr,
    now: u64,
    rng: &mut impl Rng,
) -> Value {
    f.0.handle_input(
        discovery::Input::Datagram { data, from },
        Instant::from_millis(now),
        rng,
    );
    let mut l = Vec::new();
    while let Some(e) = f.0.poll_event() {
        if let discovery::Event::Found(i) = e {
            l.push(json!({"id": i.id, "ip": i.ip.to_string(), "version": i.version.map(|v| v.as_str())}));
        }
    }
    l.into()
}
