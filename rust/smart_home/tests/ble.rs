//! Bluetooth and the search on the Wi-Fi, against the other side made by fixtures/make_ble.py and BTHome's own example.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use smart_home::{mdns, shelly, shelly_ble, sonoff_ble, tuya, tuya_ble};
use std::net::UdpSocket;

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
fn peers() -> Value {
    serde_json::from_str(include_str!("../fixtures/ble.json")).unwrap()
}
fn unhex(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}
fn hex(b: &[u8]) -> String {
    b.iter().map(|b| format!("{b:02x}")).collect()
}
/// What it sends, one hex text a write.
fn sent(r: &Value) -> Value {
    let l = r["tx"].as_array().unwrap().iter();
    l.map(|b| hex(&STANDARD.decode(b.as_str().unwrap()).unwrap()))
        .collect()
}
fn junk(n: u32) -> Vec<u8> {
    (0..n % 60)
        .map(|i| {
            (n.wrapping_mul(31)
                .wrapping_add(i)
                .wrapping_mul(2_654_435_761)
                >> 13) as u8
        })
        .collect()
}
const MAC: &str = "54:48:E6:8F:80:A5";

#[test]
fn a_shelly_that_only_advertises() {
    // the format's own examples: bthome.io/format and /encryption
    let r = shelly_ble::heard(
        &unhex("0201060B094449592D73656E736F720A16D2FC4002C40903BF13"),
        MAC,
        "",
        &Value::Null,
    )
    .unwrap();
    assert_eq!(
        r["things"],
        json!([{"name": "temperature", "value": 25.0, "unit": "C"}, {"name": "humidity", "value": 50.55, "unit": "%"}])
    );
    let sealed = unhex("0201061216d2fc41e445f3c9962b332211006c7c4519");
    let key = "231d39c1d7cc1ab1aee224cd096db932";
    let r = shelly_ble::heard(&sealed, MAC, key, &Value::Null).unwrap();
    assert_eq!(
        (
            &r["things"][0]["value"],
            &r["things"][1]["value"],
            &r["counter"]
        ),
        (&json!(25.06), &json!(50.55), &json!(1_122_867))
    );
    // the same again is the same message; an older one is refused
    assert!(shelly_ble::heard(&sealed, MAC, key, &json!(1_122_867)).is_ok());
    assert!(shelly_ble::heard(&sealed, MAC, key, &json!(1_122_868)).is_err());
    let r = shelly_ble::heard(&sealed, MAC, "", &Value::Null).unwrap();
    assert_eq!((&r["sealed"], &r["things"]), (&json!(true), &Value::Null));
    for (mac, key) in [
        ("54:48:E6:8F:80:A6", key),
        (MAC, "00000000000000000000000000000000"),
        (MAC, "12"),
        ("", key),
    ] {
        assert!(
            shelly_ble::heard(&sealed, mac, key, &Value::Null).is_err(),
            "{mac} {key}"
        );
    }
    // a sealed one made by Python's cryptography
    let r = shelly_ble::heard(
        &unhex(peers()["bthome"].as_str().unwrap()),
        "A8:03:00:11:22:33",
        key,
        &json!(76),
    )
    .unwrap();
    assert_eq!(
        r["things"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["value"].clone())
            .collect::<Value>(),
        json!([7, 100, 40, -1.0, "press"])
    );
    // Shelly's document: a button's service data, base64
    let b = STANDARD.decode("RAAVAWQ6AQ==").unwrap();
    let maker = [9, 0xFF, 0xA9, 0x0B, 0x01, 0x10, 0x00, 0x0B, 0x01, 0x00]; // in pairing mode, model 1
    let adv = [&[b.len() as u8 + 3, 0x16, 0xD2, 0xFC], &b[..], &maker].concat();
    let r = shelly_ble::heard(&adv, "5C:C7:C1:F0:DB:60", "", &Value::Null).unwrap();
    assert_eq!(
        (&r["things"][2]["value"], &r["blu"]),
        (
            &json!("press"),
            &json!({"model": 1, "pairing": true, "rpc": false})
        )
    );
    // what is not known ends the reading, quietly
    let r = shelly_ble::heard(&unhex("0816d2fc400164aa01"), MAC, "", &Value::Null).unwrap();
    assert_eq!(r["things"].as_array().unwrap().len(), 1);
    assert_eq!(
        shelly_ble::heard(&[], MAC, "", &Value::Null).unwrap(),
        Value::Null
    );
    for n in 0..3000 {
        let _ = shelly_ble::heard(&junk(n), MAC, key, &Value::Null);
        let _ = shelly_ble::heard(
            &[
                &[40, 0x16, 0xD2, 0xFC, 0x40 | (n as u8 & 1)],
                &junk(n)[..],
                &[0; 40],
            ]
            .concat(),
            MAC,
            key,
            &Value::Null,
        );
    }
}

#[test]
fn a_shelly_plug_over_a_connection() {
    let (len, data) = shelly_ble::request(&shelly::set(2, 0, true)["body"]);
    assert_eq!(u32::from_be_bytes(len) as usize, data.len());
    assert_eq!(
        serde_json::from_slice::<Value>(&data).unwrap()["params"],
        json!({"id": 0, "on": true})
    );
    let t = json!({"id": 1, "src": "shellyplus1pm-a8", "result": {"switch:0": {"id": 0, "output": true, "apower": 41.5}}}).to_string();
    let mut a = shelly_ble::Answer::default();
    assert!(a.data(b"x").is_err(), "the length comes first");
    assert_eq!(a.length(&[0, 0, 0, 0]), Ok(false), "not ready yet");
    for told in [t.len(), t.len() + 9] {
        assert_eq!(a.length(&(told as u32).to_be_bytes()), Ok(true));
        let got: Vec<Value> = t
            .as_bytes()
            .chunks(20)
            .filter_map(|c| a.data(c).unwrap())
            .collect();
        assert_eq!(got.len(), 1);
        assert_eq!(shelly::state(&got[0])[0]["w"], 41.5);
    }
    assert!(a.length(&[1]).is_err() && a.length(&[0xFF; 4]).is_err());
    a.length(&[0, 0, 0, 3]).unwrap();
    assert!(a.data(b"{{{").is_err());
}

fn tuya_step(l: &mut tuya_ble::Link, mut o: Value, now: u64) -> Value {
    (o["now"], o["t"], o["tz"]) = (now.into(), 1_798_600_000_000u64.into(), 420.into());
    tuya_ble::step(l, &o, &mut Ones).unwrap()
}
/// All the notifications of a frame; what the last one brought.
fn tuya_rx(l: &mut tuya_ble::Link, f: &Value) -> Value {
    let mut r = Value::Null;
    for p in f.as_array().unwrap() {
        r = tuya_step(
            l,
            json!({"in": "rx", "b64": STANDARD.encode(unhex(p.as_str().unwrap()))}),
            100,
        );
    }
    r
}
fn tuya_link() -> tuya_ble::Link {
    tuya_ble::open(&json!({"id": "bf0000000000000000test", "uuid": "uuid000000000001", "key": "0123456789abcdef"})).unwrap()
}

#[test]
fn a_tuya_device_over_bluetooth() {
    let f = &peers()["tuya_ble"];
    assert_eq!(
        tuya_ble::found(&unhex(f["advert"].as_str().unwrap())),
        json!({"product": "blliqpsj", "bound": true, "version": 3, "uuid": "uuid000000000001"})
    );
    assert_eq!(tuya_ble::found(&unhex("020106")), Value::Null);

    let mut l = tuya_link();
    assert_eq!(
        sent(&tuya_step(&mut l, json!({"in": "connected"}), 0)),
        f["ask_info"]
    );
    let r = tuya_rx(&mut l, &f["info"]);
    assert_eq!(
        (sent(&r), &r["events"]),
        (f["ask_pair"].clone(), &json!([]))
    );
    assert_eq!(
        tuya_rx(&mut l, &f["paired"])["events"],
        json!([{"k": "ready"}])
    );
    let r = tuya_rx(&mut l, &f["points"]);
    assert_eq!(sent(&r), f["points_ack"], "it is told that they came");
    assert_eq!(
        r["events"][0]["points"],
        json!([{"id": 1, "type": "bool", "value": true}, {"id": 2, "type": "value", "value": -55}, {"id": 8, "type": "enum", "value": 2},
        {"id": 9, "type": "string", "value": "ok"}, {"id": 10, "type": "raw", "value": "abcd"}])
    );
    let r = tuya_rx(&mut l, &f["signed"]);
    assert_eq!(
        (sent(&r), &r["events"][0]["points"][0]["value"]),
        (f["signed_ack"].clone(), &json!(false))
    );
    assert_eq!(
        sent(&tuya_rx(&mut l, &f["time"])),
        f["time_ack"],
        "it asks for the time"
    );
    let r = tuya_step(
        &mut l,
        json!({"in": "set", "points": [{"id": 1, "type": "bool", "value": true}, {"id": 2, "type": "value", "value": 40}]}),
        200,
    );
    assert_eq!(sent(&r), f["set"]);
    assert_eq!(
        tuya_rx(&mut l, &f["set_ok"])["events"],
        json!([{"k": "done", "ok": true, "error": 0}])
    );
    assert_eq!(
        tuya_step(&mut l, json!({"in": "closed"}), 300)["events"],
        json!([{"k": "lost"}])
    );
}

#[test]
fn a_tuya_device_that_will_not() {
    let f = &peers()["tuya_ble"];
    let mut l = tuya_link();
    tuya_step(&mut l, json!({"in": "connected"}), 0);
    tuya_rx(&mut l, &f["info"]);
    let r = tuya_rx(&mut l, &f["refused"]);
    assert_eq!(
        (&r["drop"], &r["events"][0]["why"]),
        (&json!(true), &json!("the device refused the key"))
    );
    // another key; protocol 4; no answer; a lost piece
    let mut l =
        tuya_ble::open(&json!({"id": "i", "uuid": "u", "key": "another key here"})).unwrap();
    tuya_step(&mut l, json!({"in": "connected"}), 0);
    assert_eq!(tuya_rx(&mut l, &f["info"])["drop"], true);
    let mut l = tuya_link();
    tuya_step(&mut l, json!({"in": "connected"}), 0);
    assert_eq!(
        tuya_rx(&mut l, &f["info4"])["events"][0]["why"],
        "protocol 4 is not known here"
    );
    tuya_step(&mut l, json!({"in": "connected"}), 0);
    assert_eq!(
        tuya_step(&mut l, json!({"in": "tick"}), 19_999)["drop"],
        false
    );
    assert_eq!(
        tuya_step(&mut l, json!({"in": "tick"}), 20_000)["events"][0]["why"],
        "no answer"
    );
    let mut l = tuya_link();
    tuya_step(&mut l, json!({"in": "connected"}), 0);
    let mut p = f["info"].as_array().unwrap().clone();
    p.remove(1);
    p.truncate(2);
    assert_eq!(
        tuya_rx(&mut l, &p.into())["events"][0]["why"],
        "a piece is missing"
    );
    assert!(tuya_ble::step(
        &mut l,
        &json!({"in": "set", "now": 1, "points": []}),
        &mut Ones
    )
    .is_err());
    for o in [
        json!({"id": "i", "uuid": "u", "key": "short"}),
        json!({"id": "", "uuid": "u", "key": "0123456789abcdef"}),
        json!({"id": "i".repeat(40), "uuid": "u", "key": "0123456789abcdef"}),
    ] {
        assert!(tuya_ble::open(&o).is_err());
    }
    for n in 0..3000 {
        let mut l = tuya_link();
        tuya_step(&mut l, json!({"in": "connected"}), 0);
        for k in 0..4 {
            let mut b = junk(n + k);
            if let (0, Some(x)) = (k, b.first_mut()) {
                *x = 0;
            }
            tuya_step(&mut l, json!({"in": "rx", "b64": STANDARD.encode(b)}), 1);
        }
        let _ = tuya_ble::found(&junk(n));
    }
    assert_eq!(format!("{l:?}"), "Link");
}

#[test]
fn sonoffs_six_buttons() {
    let r: Vec<Value> = peers()["r5"]
        .as_array()
        .unwrap()
        .iter()
        .map(|b| sonoff_ble::remote(&unhex(b.as_str().unwrap())))
        .collect();
    assert_eq!(
        r[0],
        json!({"id": "deadbeef", "button": 1, "action": "press", "count": 5})
    );
    assert_eq!(
        (
            &r[1]["button"],
            &r[1]["action"],
            &r[2]["button"],
            &r[2]["action"]
        ),
        (&json!(6), &json!("long"), &json!(3), &json!("double"))
    );
    let b = unhex(peers()["r5"][0].as_str().unwrap());
    assert_eq!(sonoff_ble::remote(&b[..28]), Value::Null);
    let mut other = b.clone();
    other[8] ^= 1;
    assert_eq!(sonoff_ble::remote(&other), Value::Null);
    for n in 0..3000 {
        sonoff_ble::remote(&[&b[..13], &junk(n)[..]].concat());
    }
}

#[test]
fn a_sonoff_over_a_connection() {
    let f = &peers()["sonoff"];
    let link =
        || sonoff_ble::open(&json!({"id": "1001", "key": f["key"], "account": "acc"})).unwrap();
    let step = |l: &mut sonoff_ble::Link, mut o: Value, now: u64| {
        (o["now"], o["t"]) = (now.into(), 1_798_600_000_000u64.into());
        sonoff_ble::step(l, &o, &mut Ones).unwrap()
    };
    // it comes in pieces of 20
    let rx = |l: &mut sonoff_ble::Link, f: &Value| {
        let mut r = Value::Null;
        for c in unhex(f.as_str().unwrap()).chunks(20) {
            r = step(l, json!({"in": "rx", "b64": STANDARD.encode(c)}), 100);
        }
        r
    };
    let whole = |r: &Value| {
        let l = sent(r);
        assert!(l
            .as_array()
            .unwrap()
            .iter()
            .all(|w| w.as_str().unwrap().len() <= 40));
        l.as_array()
            .unwrap()
            .iter()
            .map(|w| w.as_str().unwrap())
            .collect::<String>()
    };
    let mut l = link();
    assert_eq!(
        whole(&step(&mut l, json!({"in": "connected"}), 0)),
        f["hello"].as_str().unwrap()
    );
    assert!(sonoff_ble::step(
        &mut l,
        &json!({"in": "set", "now": 1, "params": {"switch": "on"}}),
        &mut Ones
    )
    .is_err());
    assert_eq!(
        whole(&rx(&mut l, &f["theirs"])),
        f["token"].as_str().unwrap()
    );
    assert_eq!(
        rx(&mut l, &f["accepted"])["events"],
        json!([{"k": "ready"}])
    );
    assert_eq!(
        whole(&step(
            &mut l,
            json!({"in": "set", "params": {"switch": "on"}}),
            200
        )),
        f["set"].as_str().unwrap()
    );
    assert_eq!(
        rx(&mut l, &f["done"])["events"],
        json!([{"k": "done", "ok": true, "error": 0, "seq": "1798600000000"}])
    );
    assert_eq!(
        rx(&mut l, &f["state"])["events"][0]["state"],
        json!({"switches": [{"id": 0, "on": false}], "all": {"switch": "off", "bright": 50}})
    );

    let mut l = link();
    step(&mut l, json!({"in": "connected"}), 0);
    rx(&mut l, &f["theirs"]);
    assert_eq!(rx(&mut l, &f["refused"])["drop"], true);
    let mut l = sonoff_ble::open(&json!({"id": "1001", "key": "another"})).unwrap();
    step(&mut l, json!({"in": "connected"}), 0);
    assert_eq!(rx(&mut l, &f["theirs"])["drop"], true, "another key");
    let mut l = link();
    step(&mut l, json!({"in": "connected"}), 0);
    assert_eq!(
        step(&mut l, json!({"in": "tick"}), 10_000)["events"][0]["why"],
        "no answer"
    );
    for n in 0..2000 {
        step(&mut l, json!({"in": "connected"}), 0);
        step(
            &mut l,
            json!({"in": "rx", "b64": STANDARD.encode(junk(n))}),
            1,
        );
    }
    assert_eq!(format!("{l:?}"), "Link");
}

#[test]
fn a_tuya_plug_announces_itself_on_the_wifi() {
    let mut f = tuya::finder();
    let at = "192.168.1.50".parse().unwrap();
    for v in ["3.3", "3.5"] {
        let b = unhex(peers()["announce"][v].as_str().unwrap());
        let r = tuya::heard(&mut f, &b, at, 0, &mut Ones);
        assert_eq!(
            r,
            json!([{"id": "bf0000000000000000test", "ip": "192.168.1.50", "version": v}])
        );
        assert_eq!(
            tuya::heard(&mut f, &b, at, 1, &mut Ones),
            json!([]),
            "nothing new"
        );
        assert_eq!(
            tuya::heard(&mut f, &b, "192.168.1.66".parse().unwrap(), 2, &mut Ones),
            json!([]),
            "somebody else in its name"
        );
    }
}

/// An mDNS answer as a plug sends it: names written once and pointed at.
fn answer() -> Vec<u8> {
    let mut b = vec![0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 3];
    let name = |s: &[&str]| {
        s.iter()
            .flat_map(|l| [&[l.len() as u8], l.as_bytes()].concat())
            .collect::<Vec<u8>>()
    };
    let rec = |b: &mut Vec<u8>, who: &[u8], kind: u16, d: &[u8]| {
        b.extend(who);
        b.extend(kind.to_be_bytes());
        b.extend([0x80, 1, 0, 0, 0, 120]);
        b.extend((d.len() as u16).to_be_bytes());
        b.extend(d);
    };
    rec(
        &mut b,
        &[name(&["_ewelink", "_tcp", "local"]), vec![0]].concat(),
        12,
        &[name(&["eWeLink_1001"]), vec![0xC0, 12]].concat(),
    );
    let inst = [0xC0u8, b.len() as u8 - 15];
    rec(
        &mut b,
        &inst,
        33,
        &[
            &[0, 0, 0, 0, 0x1F, 0x91],
            &name(&["eWeLink_1001", "local"])[..],
            &[0],
        ]
        .concat(),
    );
    rec(
        &mut b,
        &inst,
        16,
        &name(&[
            "txtvers=1",
            "id=1001",
            "type=diy_plug",
            "seq=1",
            "data1={\"switch\":\"on\",\"x\":\"a=b\"}",
        ]),
    );
    rec(
        &mut b,
        &[name(&["EWELINK_1001", "local"]), vec![0]].concat(),
        1,
        &[192, 168, 1, 77],
    );
    b
}

#[test]
fn who_is_on_the_wifi() {
    let q = mdns::ask(&["_shelly._tcp", "_ewelink._tcp"]);
    assert_eq!(
        (&q[4..6], &q[12..32]),
        (&[0, 2][..], &b"\x07_shelly\x04_tcp\x05local\0"[..])
    );
    assert_eq!(mdns::heard(&q), json!([]), "a question is no answer");
    // a plug on this machine
    let (plug, me) = (
        UdpSocket::bind("127.0.0.1:0").unwrap(),
        UdpSocket::bind("127.0.0.1:0").unwrap(),
    );
    me.set_read_timeout(Some(std::time::Duration::from_secs(5)))
        .unwrap();
    me.send_to(&q, plug.local_addr().unwrap()).unwrap();
    let mut b = [0u8; 1500];
    let (n, who) = plug.recv_from(&mut b).unwrap();
    assert!(b[..n].windows(8).any(|w| w == b"_ewelink"));
    plug.send_to(&answer(), who).unwrap();
    let n = me.recv(&mut b).unwrap();
    let r = mdns::heard(&b[..n]);
    assert_eq!(
        (&r[0]["name"], &r[0]["service"], &r[0]["port"], &r[0]["ip"]),
        (
            &json!("eWeLink_1001"),
            &json!("_ewelink._tcp"),
            &json!(8081),
            &json!("192.168.1.77")
        )
    );
    let s = smart_home::sonoff::found(&r[0]["txt"], "").unwrap();
    assert_eq!(
        (&s["id"], &s["state"]["switches"][0]["on"]),
        (&json!("1001"), &json!(true))
    );
    // cut anywhere, a bit wrong anywhere, a name that points at itself: never a hang or a panic
    let a = answer();
    for i in 0..a.len() {
        mdns::heard(&a[..i]);
        for x in [0xFF, 0xC0, 1, 0x80] {
            let mut c = a.clone();
            c[i] ^= x;
            mdns::heard(&c);
        }
    }
    let mut own = vec![0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0xC0, 12];
    own.extend([0, 12, 0, 1, 0, 0, 0, 0, 0, 2, 0xC0, 12]);
    assert_eq!(mdns::heard(&own), json!([]));
}
