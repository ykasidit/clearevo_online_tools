//! Review round 1: one failing test per finding.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use smart_home::{call, mdns, shelly, shelly_ble, sonoff_ble, tuya};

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
fn unhex(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}
fn sha(t: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(t.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// H1: a cnonce of random digits may begin with 0. The RPC frame carries it as a number (0123 -> 123), the response was
/// made of the text "0123": the plug, which has only the number, computes another one and refuses the right password.
#[test]
fn h1_a_cnonce_with_a_leading_zero_is_the_one_that_was_hashed() {
    let ch = json!({"realm": "shellyplus1pm-a8", "nonce": "1625038762"});
    for cnonce in ["313273957", "0313273957"] {
        let a = shelly::auth(&ch, "pw", 1, cnonce, "", "").unwrap()["auth"].clone();
        // what the plug does with the frame's own fields
        let plug = sha(&format!(
            "{}:{}:{}:{}:auth:{}",
            sha("admin:shellyplus1pm-a8:pw"),
            a["nonce"].as_str().unwrap(),
            a["nc"].as_str().unwrap(),
            a["cnonce"],
            sha("dummy_method:dummy_uri")
        ));
        assert_eq!(a["response"], plug, "cnonce {cnonce}, sent {}", a["cnonce"]);
    }
}

fn sonoff(l: &mut sonoff_ble::Link, mut o: Value) -> Value {
    (o["now"], o["t"]) = (1.into(), 1_798_600_000_000u64.into());
    sonoff_ble::step(l, &o, &mut Ones).unwrap()
}
/// A frame of ours, said by the device: its command changed.
fn as_theirs(r: &Value, cmd: u8) -> Vec<Vec<u8>> {
    let l = r["tx"].as_array().unwrap().iter();
    let mut l: Vec<Vec<u8>> = l
        .map(|b| STANDARD.decode(b.as_str().unwrap()).unwrap())
        .collect();
    l[0][0] = cmd;
    l
}

/// H2: one lost notification while Ready. The stream is out of step from then on, a piece of base64 is taken for a header,
/// and with a digit in its length the link waits for 11 to 15 KB: every later state is swallowed, without a word.
#[test]
fn h2_a_sonoff_link_comes_back_after_a_lost_notification() {
    let mut keys = Vec::new();
    for n in 0..40 {
        let mut l =
            sonoff_ble::open(&json!({"id": "1001", "key": format!("device-key-{n}")})).unwrap();
        let hello = sonoff(&mut l, json!({"in": "connected"}));
        let rx = |l: &mut sonoff_ble::Link, p: &[Vec<u8>]| {
            let (mut ev, mut drop) = (Vec::new(), false);
            for b in p {
                let r = sonoff(l, json!({"in": "rx", "b64": STANDARD.encode(b)}));
                ev.extend(r["events"].as_array().unwrap().clone());
                drop |= r["drop"] == true;
            }
            (ev, drop)
        };
        rx(&mut l, &as_theirs(&hello, 1));
        assert_eq!(rx(&mut l, &[vec![3, 0, 1, 0, 0]]).0[0]["k"], "ready");
        let set = sonoff(&mut l, json!({"in": "set", "params": {"switch": "on"}}));
        let state = as_theirs(&set, 16);
        assert_eq!(rx(&mut l, &state).0[0]["k"], "state", "a whole one is read");

        let mut lost = state.clone();
        lost.remove(1);
        let (_, mut back) = rx(&mut l, &lost);
        for _ in 0..20 {
            let (ev, drop) = rx(&mut l, &state);
            back |= drop || ev.iter().any(|e| e["k"] == "state");
        }
        if !back {
            keys.push(n);
        }
    }
    assert!(
        keys.is_empty(),
        "20 whole states after the lost piece: neither read nor hung up, with keys {keys:?} of 40"
    );
}

/// H3: a version that is not told ("" or null, as `heard` gives for a plug that names none) is no such version. It is
/// taken for 3.3: a 3.4 / 3.5 plug counts as ready and is never understood.
#[test]
fn h3_a_tuya_plug_without_a_version_is_refused() {
    for v in [Value::Null, json!(""), json!("auto")] {
        let r = tuya::open(&json!({"id": "bf01", "key": "0123456789abcdef", "version": v}));
        assert!(r.is_err(), "version {v} was taken");
    }
}

/// H4: a 3.3 plug whose key changed (paired anew): what it tells cannot be opened, and nothing says so.
#[test]
fn h4_a_tuya_key_that_does_not_fit_is_said() {
    let f: Value = serde_json::from_str(include_str!("../fixtures/peers.json")).unwrap();
    assert_eq!(f["tuya"][0]["version"], "3.3");
    let mut p =
        tuya::open(&json!({"id": "bf01", "key": "fedcba9876543210", "version": "3.3"})).unwrap();
    tuya::step(&mut p, &json!({"in": "connected", "now": 0}), &mut Ones).unwrap();
    for k in ["status", "push"] {
        let b = STANDARD.encode(unhex(f["tuya"][0][k].as_str().unwrap()));
        let r = tuya::step(&mut p, &json!({"in": "rx", "now": 1, "b64": b}), &mut Ones).unwrap();
        assert_eq!(r["events"][0]["k"], "error", "{k}: {r}");
    }
}

/// H5: the key of a sealed button is given, and somebody near sends a press in its name, not sealed: it is taken, past the
/// key and past the counter (`last`).
#[test]
fn h5_a_device_with_a_key_is_not_believed_unsealed() {
    let key = "231d39c1d7cc1ab1aee224cd096db932";
    let forged = unhex("0201060616d2fc403a01");
    let r = shelly_ble::heard(&forged, "54:48:E6:8F:80:A5", key, &json!(1_122_867));
    assert!(
        r.as_ref().map_or(true, |r| r["things"].is_null()),
        "taken: {r:?}"
    );
}

/// H6: a record with a time to live of 0 is a goodbye (RFC 6762, 10.1): the plug is leaving, not found.
#[test]
fn h6_a_goodbye_on_mdns_is_no_plug() {
    let packet = |ttl: u8| {
        let mut b = vec![0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0];
        b.extend(b"\x07_shelly\x04_tcp\x05local\0");
        b.extend([0, 12, 0, 1, 0, 0, 0, ttl, 0, 7]);
        b.extend(b"\x04plug\xC0\x0C");
        b
    };
    assert_eq!(mdns::heard(&packet(120))[0]["name"], "plug");
    assert_eq!(mdns::heard(&packet(0)), json!([]));
}

/// H7: which switch is not guessed either: an id that is none (a text, a negative) switches number 0.
#[test]
fn h7_a_switch_that_is_not_named_rightly_is_not_switch_0() {
    for id in [json!("1"), json!(-1), json!(1.5)] {
        let c = json!({"f": "shelly_set", "a": [2, id, true]}).to_string();
        let r: Value = serde_json::from_str(&call(&c)).unwrap();
        assert!(
            r["e"].is_string(),
            "id {id} -> {}",
            r["r"]["body"]["params"]
        );
    }
}

/// Shelly's page: the nonce is a number before firmware 2.0.0 and a text since; it goes back as it came.
#[test]
fn a_shelly_gets_its_nonce_back_as_it_came() {
    for nonce in [json!(1625053638), json!("AAAAAABn")] {
        let m = json!({"realm": "r", "nonce": nonce, "algorithm": "SHA-256"}).to_string();
        let a = shelly::auth(&shelly::challenge(&m), "pw", 1, "7", "", "").unwrap();
        assert_eq!(a["auth"]["nonce"], nonce);
    }
}

/// Shelly's page: hold is 0xFE on a button with firmware before 1.0.20.
#[test]
fn a_hold_of_either_firmware() {
    for b in ["80", "fe"] {
        let r = shelly_ble::heard(
            &unhex(&format!("0201060616d2fc403a{b}")),
            "",
            "",
            &Value::Null,
        );
        assert!(r.unwrap()["things"].to_string().contains("\"hold\""), "{b}");
    }
}

/// H7's like: an outlet that is no number is not "none given".
#[test]
fn a_sonoff_outlet_that_is_not_named_rightly_is_refused() {
    for n in [json!("1"), json!(-1)] {
        let dev = json!({"id": "1001", "outlet": n});
        let r = smart_home::sonoff::ask(&dev, "", "", &json!({"on": true}));
        assert_eq!(r.unwrap_err(), "which outlet?");
    }
}
