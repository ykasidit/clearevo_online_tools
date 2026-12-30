//! Each protocol against the other side made by other people's code (fixtures/make_fixtures.py), and over real sockets
//! against a small plug on this machine.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use smart_home::{call, tuya};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};

struct Ones;
impl smart_home::rand_core::TryRng for Ones {
    type Error = std::convert::Infallible;
    fn try_next_u32(&mut self) -> Result<u32, Self::Error> {
        Ok(0x1111_1111)
    }
    fn try_next_u64(&mut self) -> Result<u64, Self::Error> {
        Ok(0x1111_1111_1111_1111)
    }
    fn try_fill_bytes(&mut self, b: &mut [u8]) -> Result<(), Self::Error> {
        b.fill(0x11);
        Ok(())
    }
}
const KEY: &str = "0123456789abcdef";
const ID: &str = "bf0000000000000000test";

fn peers() -> Value {
    serde_json::from_str(include_str!("../fixtures/peers.json")).unwrap()
}
fn ask(f: &str, a: Value) -> Result<Value, String> {
    let r: Value = serde_json::from_str(&call(&json!({"f": f, "a": a}).to_string())).unwrap();
    r["e"]
        .as_str()
        .map_or(Ok(r["r"].clone()), |e| Err(e.into()))
}
fn unhex(v: &Value) -> Vec<u8> {
    let s = v.as_str().unwrap();
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}
fn hex(b64: &Value) -> String {
    STANDARD
        .decode(b64.as_str().unwrap())
        .unwrap()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn plug(version: &str) -> tuya::Plug {
    tuya::open(&json!({"id": ID, "key": KEY, "version": version})).unwrap()
}
fn step(p: &mut tuya::Plug, mut o: Value, now: u64) -> Value {
    o["now"] = now.into();
    o["t"] = 1_798_600_000.into();
    tuya::step(p, &o, &mut Ones).unwrap()
}

#[test]
fn a_tuya_plug_of_each_version_is_read_and_switched() {
    let mut sent = json!({});
    for f in peers()["tuya"].as_array().unwrap() {
        let v = f["version"].as_str().unwrap();
        let mut p = plug(v);
        assert_eq!(step(&mut p, json!({"in": "tick"}), 0)["dial"], true, "{v}");
        let mut r = step(&mut p, json!({"in": "connected"}), 10);
        if f["neg"].is_string() {
            assert_eq!(
                r["events"],
                json!([]),
                "{v}: not ready before the keys are agreed"
            );
            sent[v]["neg_start"] = hex(&r["tx"][0]).into();
            // the answer comes in two pieces
            let b = unhex(&f["neg"]);
            let r1 = step(
                &mut p,
                json!({"in": "rx", "b64": STANDARD.encode(&b[..20])}),
                20,
            );
            assert_eq!(r1["tx"], json!([]), "{v}");
            r = step(
                &mut p,
                json!({"in": "rx", "b64": STANDARD.encode(&b[20..])}),
                30,
            );
            sent[v]["neg_finish"] = hex(&r["tx"][0]).into();
        }
        assert_eq!(r["events"], json!([{"k": "ready"}]), "{v}");
        let r = step(&mut p, json!({"in": "query"}), 40);
        sent[v]["query"] = hex(&r["tx"][0]).into();
        let r = step(
            &mut p,
            json!({"in": "rx", "b64": STANDARD.encode(unhex(&f["status"]))}),
            50,
        );
        assert_eq!(
            r["events"],
            json!([{"k": "dps", "dps": {"1": true, "18": 435, "19": 1002, "20": 2301}}]),
            "{v}"
        );
        let r = step(
            &mut p,
            json!({"in": "rx", "b64": STANDARD.encode(unhex(&f["push"]))}),
            60,
        );
        assert_eq!(
            r["events"],
            json!([{"k": "dps", "dps": {"1": false}}]),
            "{v}: a change it tells by itself"
        );
        let r = step(&mut p, json!({"in": "set", "dps": {"1": true}}), 70);
        sent[v]["set"] = hex(&r["tx"][0]).into();
        // silence: a heartbeat, then the link counts as lost and is dialled again
        let r = step(&mut p, json!({"in": "tick"}), 10_100);
        assert_eq!(r["tx"].as_array().unwrap().len(), 1, "{v}: heartbeat");
        let r = step(&mut p, json!({"in": "tick"}), 40_000);
        assert_eq!(
            (&r["events"][0]["k"], &r["dial"]),
            (&json!("lost"), &json!(false)),
            "{v}: {r}"
        );
        assert_eq!(
            step(&mut p, json!({"in": "tick"}), 43_000)["dial"],
            true,
            "{v}: dialled again"
        );
    }
    // the frames as tinytuya read them (make_fixtures.py --check)
    if let Ok(to) = std::env::var("SMART_HOME_DUMP") {
        std::fs::write(to, sent.to_string()).unwrap();
        return;
    }
    let want: Value = serde_json::from_str(include_str!("../fixtures/sent.json")).unwrap();
    assert_eq!(sent, want);
}

#[test]
fn a_tuya_plug_that_cannot_be_right() {
    for (o, why) in [
        (
            json!({"id": ID, "key": "short", "version": "3.3"}),
            "the local key has 16 characters",
        ),
        (
            json!({"id": "", "key": KEY, "version": "3.3"}),
            "no device id",
        ),
        (
            json!({"id": ID, "key": KEY, "version": "9"}),
            "no such version",
        ),
        (Value::Null, "the local key has 16 characters"),
    ] {
        assert_eq!(tuya::open(&o).unwrap_err(), why);
    }
    let mut p = plug("3.3");
    for o in [
        json!({}),
        json!({"now": 1}),
        json!({"now": 1, "in": "x"}),
        json!({"now": 1, "in": "rx", "b64": "?"}),
        json!({"now": 1, "in": "set", "dps": {}}),
    ] {
        assert!(tuya::step(&mut p, &o, &mut Ones).is_err(), "{o}");
    }
    // junk, and the frames of a plug with another key: no reading, no panic
    step(&mut p, json!({"in": "connected"}), 0);
    let mut other =
        tuya::open(&json!({"id": ID, "key": "fedcba9876543210", "version": "3.3"})).unwrap();
    step(&mut other, json!({"in": "connected"}), 0);
    let f = STANDARD.encode(unhex(&peers()["tuya"][0]["status"]));
    let r = step(&mut other, json!({"in": "rx", "b64": f}), 1);
    assert!(
        r["events"]
            .as_array()
            .unwrap()
            .iter()
            .all(|e| e["k"] != "dps"),
        "{r}"
    );
    for n in 0..400u32 {
        let b: Vec<u8> = (0..n)
            .map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8)
            .collect();
        let r = step(
            &mut p,
            json!({"in": "rx", "b64": STANDARD.encode(b)}),
            u64::from(n),
        );
        assert!(r["events"]
            .as_array()
            .unwrap()
            .iter()
            .all(|e| e["k"] != "dps"));
    }
    assert!(!format!("{p:?}").contains(KEY));
}

#[test]
fn a_sonoff_tells_its_state_and_takes_a_command() {
    let f = &peers()["sonoff"];
    let (key, iv) = (f["devicekey"].as_str().unwrap(), f["iv"].as_str().unwrap());
    let s = f["state"].as_str().unwrap();
    // a long record comes in pieces
    let txt = json!({"txtvers": "1", "id": "10010afa40", "type": "plug", "encrypt": "true", "iv": iv, "seq": "7", "data1": &s[..9], "data2": &s[9..]});
    let r = ask("sonoff_found", json!([txt, key])).unwrap();
    assert_eq!(
        r["state"],
        json!({"switches": [{"id": 0, "on": true}], "all": {"switch": "on", "power": 1234}})
    );
    assert_eq!(
        ask("sonoff_found", json!([txt, ""])).unwrap()["state"],
        Value::Null,
        "found, not readable yet"
    );
    let e = ask("sonoff_found", json!([txt, "another key"])).unwrap_err();
    assert!(e.contains("does not fit") && !e.contains("another"), "{e}");
    let plain = json!({"id": "1000", "type": "diy_plug", "seq": "1", "data1": "{\"switches\":[{\"switch\":\"off\",\"outlet\":0},{\"switch\":\"on\",\"outlet\":1}]}"});
    assert_eq!(
        ask("sonoff_found", json!([plain, ""])).unwrap()["state"]["switches"],
        json!([{"id": 0, "on": false}, {"id": 1, "on": true}])
    );

    let r = ask("sonoff_ask", json!([{"id": "10010afa40", "sealed": true}, key, iv, {"on": false, "seq": "1798600000000"}])).unwrap();
    assert_eq!(
        (&r["path"], &r["body"]["data"], &r["body"]["encrypt"]),
        (&json!("/zeroconf/switch"), &f["off"], &json!(true))
    );
    let r = ask(
        "sonoff_ask",
        json!([{"id": "1000", "sealed": false, "outlet": 1}, "", "", {"on": true}]),
    )
    .unwrap();
    assert_eq!(
        r,
        json!({"method": "POST", "path": "/zeroconf/switches", "body": {"deviceid": "1000", "data": {"switches": [{"switch": "on", "outlet": 1}]}}})
    );
    assert!(ask(
        "sonoff_ask",
        json!([{"id": "1", "sealed": true}, "", iv, {}])
    )
    .is_err());
    assert!(ask(
        "sonoff_ask",
        json!([{"id": "1", "sealed": true}, key, "AAAA", {}])
    )
    .is_err());
    let r = ask(
        "sonoff_answer",
        json!([{"seq": 1, "error": 0, "encrypt": true, "iv": iv, "data": s}, key]),
    )
    .unwrap();
    assert_eq!(
        (&r["ok"], &r["state"]["switches"][0]["on"]),
        (&json!(true), &json!(true))
    );
    assert_eq!(
        ask("sonoff_answer", json!([{"seq": 1, "error": 401}, key])).unwrap()["ok"],
        false
    );
    for bad in [
        json!([null, ""]),
        json!([{"id": "1", "data1": "{"}, ""]),
        json!([{"id": "1", "encrypt": "true", "iv": "x", "data1": "y"}, "k"]),
    ] {
        assert!(ask("sonoff_found", bad).is_err());
    }
}

#[test]
fn a_shelly_of_each_generation() {
    assert_eq!(ask("shelly_who", json!([{"name": null, "id": "shellyplus1pm-a8", "gen": 2, "model": "SNSW-001P16EU", "auth_en": true}])).unwrap(),
        json!({"gen": 2, "id": "shellyplus1pm-a8", "model": "SNSW-001P16EU", "locked": true}));
    assert_eq!(
        ask(
            "shelly_who",
            json!([{"type": "SHPLG-S", "mac": "A8", "auth": false}])
        )
        .unwrap(),
        json!({"gen": 1, "id": "A8", "model": "SHPLG-S", "locked": false})
    );
    assert_eq!(
        ask("shelly_who", json!([{"type": "printer"}])).unwrap(),
        Value::Null
    );

    let st = json!({"id": 1, "src": "s", "result": {"sys": {}, "switch:1": {"id": 1, "output": false}, "switch:0": {"id": 0, "output": true, "apower": 8.9, "voltage": 237.5, "current": 0.1, "aenergy": {"total": 6.5}}}});
    assert_eq!(
        ask("shelly_state", json!([st])).unwrap(),
        json!([{"id": 0, "on": true, "w": 8.9, "v": 237.5, "a": 0.1, "wh": 6.5}, {"id": 1, "on": false, "w": null, "v": null, "a": null, "wh": null}])
    );
    let push = json!({"src": "s", "dst": "batray", "method": "NotifyStatus", "params": {"ts": 1.5, "switch:0": {"id": 0, "apower": 12.0}}});
    assert_eq!(
        ask("shelly_state", json!([push])).unwrap(),
        json!([{"id": 0, "on": null, "w": 12.0, "v": null, "a": null, "wh": null}]),
        "what did not change is unknown, not 0"
    );
    let old = json!({"relays": [{"ison": true}], "meters": [{"power": 60.0, "total": 120}]});
    assert_eq!(
        ask("shelly_state", json!([old])).unwrap(),
        json!([{"id": 0, "on": true, "w": 60.0, "v": null, "a": null, "wh": 2.0}])
    );
    assert_eq!(
        ask(
            "shelly_state",
            json!([{"id": 1, "error": {"code": -105, "message": "Bad id=12"}}])
        )
        .unwrap()["code"],
        -105
    );
    assert_eq!(ask("shelly_state", json!(["junk"])).unwrap(), json!([]));
    assert_eq!(
        ask("shelly_set", json!([1, 0, true])).unwrap()["path"],
        "/relay/0?turn=on"
    );
    assert!(
        ask("shelly_set", json!([2, 0, null])).is_err(),
        "never a guess"
    );

    let f = &peers()["shelly"];
    let head = format!(
        "Digest qop=\"auth\", realm=\"{}\", nonce=\"{}\", algorithm=SHA-256",
        f["realm"].as_str().unwrap(),
        f["nonce"].as_str().unwrap()
    );
    let ch = ask("shelly_challenge", json!([head])).unwrap();
    let h = ask(
        "shelly_auth",
        json!([ch, f["password"], 1, "313273957", "POST", "/rpc"]),
    )
    .unwrap();
    assert!(h["header"]
        .as_str()
        .unwrap()
        .contains(f["http"].as_str().unwrap()));
    let msg = json!({"auth_type": "digest", "nonce": 1625038762, "nc": 1, "realm": f["realm"], "algorithm": "SHA-256"}).to_string();
    let ch = ask("shelly_challenge", json!([msg])).unwrap();
    let a = ask(
        "shelly_auth",
        json!([ch, f["password"], 31, "313273957", "", ""]),
    )
    .unwrap();
    assert_eq!(
        (&a["auth"]["response"], &a["auth"]["nc"]),
        (&f["ws"], &json!("0000001f"))
    );
    assert_eq!(
        ask("shelly_challenge", json!(["Basic realm=\"x\""])).unwrap(),
        Value::Null
    );
    assert!(ask("shelly_auth", json!([null, "p", 1, "1", "", ""])).is_err());
}

/// One request to a plug on this machine: what a caller does with {method, path, body}.
fn http(to: &std::net::SocketAddr, q: &Value, auth: &str) -> (u32, String, Value) {
    let b = if q["body"].is_null() {
        String::new()
    } else {
        q["body"].to_string()
    };
    let mut s = TcpStream::connect(to).unwrap();
    s.set_read_timeout(Some(std::time::Duration::from_secs(5)))
        .unwrap();
    let auth = if auth.is_empty() {
        String::new()
    } else {
        format!("Authorization: {auth}\r\n")
    };
    write!(
        s,
        "{} {} HTTP/1.1\r\nHost: plug\r\n{auth}Content-Length: {}\r\nConnection: close\r\n\r\n{b}",
        q["method"].as_str().unwrap(),
        q["path"].as_str().unwrap(),
        b.len()
    )
    .unwrap();
    let mut t = String::new();
    s.read_to_string(&mut t).unwrap();
    let (h, b) = t.split_once("\r\n\r\n").unwrap();
    let www = h
        .lines()
        .find_map(|l| l.strip_prefix("WWW-Authenticate: "))
        .unwrap_or("");
    (
        h[9..12].parse().unwrap(),
        www.into(),
        serde_json::from_str(b).unwrap_or(Value::Null),
    )
}

#[test]
fn a_locked_shelly_over_a_socket() {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap();
    let f = peers()["shelly"].clone();
    let g = f.clone();
    let plug = std::thread::spawn(move || {
        let mut on = false;
        for _ in 0..3 {
            let mut s = l.accept().unwrap().0;
            let (mut t, mut b) = (String::new(), [0u8; 2048]);
            while !t
                .split_once("\r\n\r\n")
                .is_some_and(|(h, b)| h.contains(&format!("Content-Length: {}", b.len())))
            {
                let n = s.read(&mut b).unwrap();
                assert!(n > 0);
                t.push_str(std::str::from_utf8(&b[..n]).unwrap());
            }
            let (h, b) = t.split_once("\r\n\r\n").unwrap();
            let a = if h.contains(g["http"].as_str().unwrap()) {
                let q: Value = serde_json::from_str(b).unwrap();
                on = q["params"]["on"].as_bool().unwrap_or(on);
                let r = if q["method"] == "Switch.Set" {
                    json!({"was_on": !on})
                } else {
                    json!({"switch:0": {"id": 0, "output": on, "apower": 3.5}})
                };
                format!(
                    "HTTP/1.1 200 OK\r\n\r\n{}",
                    json!({"id": q["id"], "src": "s", "result": r})
                )
            } else {
                format!("HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Digest qop=\"auth\", realm=\"{}\", nonce=\"{}\", algorithm=SHA-256\r\n\r\n", g["realm"].as_str().unwrap(), g["nonce"].as_str().unwrap())
            };
            s.write_all(a.as_bytes()).unwrap();
        }
    });
    let set = ask("shelly_set", json!([2, 0, true])).unwrap();
    let (code, www, _) = http(&at, &set, "");
    assert_eq!(code, 401);
    let ch = ask("shelly_challenge", json!([www])).unwrap();
    let h = ask(
        "shelly_auth",
        json!([ch, f["password"], 1, "313273957", "POST", "/rpc"]),
    )
    .unwrap();
    assert_eq!(http(&at, &set, h["header"].as_str().unwrap()).0, 200);
    let (_, _, a) = http(
        &at,
        &ask("shelly_status", json!([2])).unwrap(),
        h["header"].as_str().unwrap(),
    );
    assert_eq!(ask("shelly_state", json!([a])).unwrap()[0]["on"], true);
    plug.join().unwrap();
}

#[test]
fn who_announces_itself() {
    let mut f = tuya::finder();
    let at = "192.168.1.50".parse().unwrap();
    assert_eq!(tuya::heard(&mut f, b"junk", at, 0, &mut Ones), json!([]));
    assert_eq!(
        ask("services", json!([])).unwrap()["udp"],
        json!([6666, 6667, 7000])
    );
    assert!(ask("nothing", json!([])).is_err());
    assert_eq!(call("{"), "{\"e\":\"not a call\"}");
}
