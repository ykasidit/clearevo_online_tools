//! Live data rows (inspect.rs): one row per line, what it changed, nothing lost, the parser untouched.
use crate::inspect::*;
use crate::parser::feed_and_parse;
use crate::protocol::ProtocolHint;
use crate::State;
use serde_json::{json, Value};

const DEMO: &[u8] = include_bytes!("../fixtures/demo_track.nmea");

fn watched() -> State {
    let mut s = State::new();
    s.diag.insp = Some(Box::default());
    s
}
fn feed(s: &mut State, g: &mut Ring, b: &[u8]) {
    s.diag.insp.as_mut().unwrap().now_ms += 100;
    feed_and_parse(s, b, ProtocolHint::AutoDetectStream);
    ring_add(g, take(s.diag.insp.as_mut().unwrap()));
}
fn cs(body: &str) -> String {
    format!("${body}*{:02X}\r\n", body.bytes().fold(0u8, |a, b| a ^ b))
}
fn all(g: &Ring) -> Vec<Value> {
    ring_rows(g, 0, 0, usize::MAX)["rows"]
        .as_array()
        .unwrap()
        .clone()
}
fn change(row: &Value, key: &str) -> Option<(Value, Value)> {
    row[9]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c[0] == key)
        .map(|c| (c[1].clone(), c[2].clone()))
}
fn rtcm(msg: u16, payload: usize) -> Vec<u8> {
    let mut f = vec![
        0xD3,
        (payload >> 8) as u8,
        payload as u8,
        (msg >> 4) as u8,
        (msg << 4) as u8,
    ];
    f.extend((0..payload - 2).map(|i| (i * 7) as u8));
    let mut crc = 0u32;
    for x in &f {
        crc ^= u32::from(*x) << 16;
        for _ in 0..8 {
            crc <<= 1;
            if crc & 0x100_0000 != 0 {
                crc ^= 0x186_4CFB;
            }
        }
    }
    f.extend([(crc >> 16) as u8, (crc >> 8) as u8, crc as u8]);
    f
}

#[test]
fn a_gga_sets_the_height_and_the_rmc_the_speed() {
    let (mut s, mut g) = (watched(), Ring::default());
    feed(
        &mut s,
        &mut g,
        cs("GNGGA,101500.00,1846.1234,N,09859.4321,E,1,09,0.80,312.3,M,-39.1,M,,").as_bytes(),
    );
    feed(
        &mut s,
        &mut g,
        cs("GNRMC,101500.00,A,1846.1234,N,09859.4321,E,10.5,87.0,241226,,,A").as_bytes(),
    );
    feed(
        &mut s,
        &mut g,
        cs("GNGGA,101500.10,1846.1234,N,09859.4321,E,4,11,0.60,312.4,M,-39.1,M,1.2,0021")
            .as_bytes(),
    );
    let r = all(&g);
    assert_eq!(r.len(), 3);
    assert_eq!(
        (&r[0][2], &r[0][3], &r[0][4], &r[0][7]),
        (&json!("rx"), &json!("nmea"), &json!("GNGGA"), &json!("ok"))
    );
    assert_eq!(change(&r[0], "alt"), Some((Value::Null, json!(312.3))));
    assert_eq!(change(&r[1], "alt"), None);
    assert_eq!(change(&r[1], "speed"), Some((Value::Null, json!(10.5))));
    assert_eq!(change(&r[2], "alt"), Some((json!(312.3), json!(312.4))));
    assert_eq!(change(&r[2], "hdop"), Some((json!(0.8), json!(0.6))));
    assert_eq!(change(&r[2], "sats"), Some((json!(9), json!(11))));
    assert_eq!(change(&r[2], "diff_age"), Some((Value::Null, json!(1.2))));
    assert_eq!(change(&r[2], "lat"), None, "the same position is no change");
}

#[test]
fn looking_changes_nothing_in_the_parser() {
    let mut bytes = DEMO[..40_000].to_vec();
    bytes.splice(9_000..9_000, rtcm(1077, 300));
    bytes.splice(20_000..20_000, [0xB5, 0x62, 1, 7, 9, 0, 1, 2, 3]);
    let (mut a, mut b) = (State::new(), watched());
    let strip = |s: String| -> Value {
        // arrival stamps come from the wall clock
        fn walk(v: &mut Value) {
            if let Some(m) = v.as_object_mut() {
                m.retain(|k, _| !k.ends_with("_ts") || k.ends_with("rmc_ts"));
                m.remove("rmc_prev_at_ms");
                m.values_mut().for_each(walk);
            } else if let Some(l) = v.as_array_mut() {
                l.iter_mut().for_each(walk);
            }
        }
        let mut v: Value = serde_json::from_str(&s).unwrap();
        walk(&mut v);
        v
    };
    for c in bytes.chunks(97) {
        let x = strip(feed_and_parse(&mut a, c, ProtocolHint::AutoDetectStream));
        let y = strip(feed_and_parse(&mut b, c, ProtocolHint::AutoDetectStream));
        assert_eq!(x, y);
    }
    assert_eq!(a.diag.counts, b.diag.counts);
}

/// Every byte that came in is in exactly one row, whatever the reads look like, but line ends.
#[test]
fn nothing_is_lost_and_the_splits_do_not_matter() {
    let mut bytes = Vec::new();
    for (i, l) in DEMO.split_inclusive(|c| *c == b'\n').take(400).enumerate() {
        bytes.extend_from_slice(l);
        match i % 40 {
            7 => bytes.extend(rtcm(1005, 19)),
            13 => bytes.extend([0xB5, 0x62, 0x05, 0x01, 0x02, 0x00, 0x06, 0x01, 0x0F, 0x38]),
            21 => bytes.extend(b"READY>\r\n"),
            29 => bytes.extend([0x00, 0xFF, 0x13, 0x80, 0x0A]),
            _ => {}
        }
    }
    let run = |step: &dyn Fn(usize) -> usize| {
        let (mut s, mut g) = (watched(), Ring::default());
        let (mut i, mut k) = (0, 0);
        while i < bytes.len() {
            let e = (i + step(k)).min(bytes.len());
            feed(&mut s, &mut g, &bytes[i..e]);
            (i, k) = (e, k + 1);
        }
        all(&g)
            .into_iter()
            .map(|mut r| {
                r[1] = Value::Null;
                r
            })
            .collect::<Vec<_>>()
    };
    let whole = run(&|_| 1 << 20);
    let n: u64 = whole.iter().map(|r| r[6].as_u64().unwrap()).sum();
    assert_eq!(n as usize, bytes.len());
    assert_eq!(
        whole
            .iter()
            .filter(|r| r[3] == "rtcm" && r[4] == "RTCM3 1005")
            .count(),
        10
    );
    assert!(whole.iter().any(|r| r[4] == "UBX ACK-ACK" && r[7] == "ok"));
    assert!(whole.iter().any(|r| r[5] == "READY>" && r[7] == "junk"));
    for f in [
        &(|_: usize| 1usize) as &dyn Fn(usize) -> usize,
        &|k: usize| 1 + (k * 37) % 200,
        &|_: usize| 20usize,
        &|k: usize| if k % 9 == 0 { 900 } else { 3 },
    ] {
        assert_eq!(run(f), whole);
    }
}

#[test]
fn a_refused_line_says_why_and_changes_nothing() {
    let (mut s, mut g) = (watched(), Ring::default());
    feed(
        &mut s,
        &mut g,
        cs("GNGGA,101500.00,1846.1234,N,09859.4321,E,1,09,0.80,312.3,M,-39.1,M,,").as_bytes(),
    );
    let bad = cs("GNGGA,101501.00,1846.1234,N,09859.4321,E,1,09,0.80,400.0,M,-39.1,M,,")
        .replace("400.0", "401.0");
    feed(&mut s, &mut g, bad.as_bytes());
    feed(
        &mut s,
        &mut g,
        cs("GNRMC,1015,A,1846.1234,N,09859.4321,E,10.5,87.0,241226,,,A").as_bytes(),
    );
    feed(
        &mut s,
        &mut g,
        cs("GNGGA,101502.00,1846.123,N,09859.432,E,1,09,0.80,312.3,M,-39.1,M,,").as_bytes(),
    );
    feed(&mut s, &mut g, cs("GNTXT,01,01,02,hello").as_bytes());
    let r = all(&g);
    let v = |i: usize| (r[i][7].as_str().unwrap(), r[i][8].as_str().unwrap());
    assert_eq!(v(1), ("refused", "checksum"));
    assert_eq!(v(2), ("refused", "format"));
    assert_eq!(v(3), ("refused", "shape"));
    for x in &r[1..4] {
        assert_eq!(x[9], json!([]), "{x}");
    }
    assert_eq!(r[4][4], "GNTXT");
}

/// The page undoes later changes to get the values at a line: that gives the values as they were.
#[test]
fn undoing_the_changes_gives_the_values_back() {
    let (mut s, mut g) = (watched(), Ring::default());
    let mut was = Vec::new(); // (last seq, vals) after each read
    for l in DEMO.split_inclusive(|c| *c == b'\n').take(600) {
        feed(&mut s, &mut g, l);
        let v = ring_rows(&g, -1, 0, 0);
        was.push((v["last"].clone(), v["vals"].clone()));
    }
    let end = ring_rows(&g, 0, 0, usize::MAX);
    let mut vals = end["vals"].as_object().unwrap().clone();
    let mut rows = end["rows"].as_array().unwrap().clone();
    while let Some((seq, want)) = was.pop() {
        while rows.last().is_some_and(|r| r[0].as_u64() > seq.as_u64()) {
            for c in rows.pop().unwrap()[9].as_array().unwrap() {
                if c[1].is_null() {
                    vals.remove(c[0].as_str().unwrap());
                } else {
                    vals.insert(c[0].as_str().unwrap().into(), c[1].clone());
                }
            }
        }
        assert_eq!(Value::Object(vals.clone()), want, "at {seq}");
    }
}

#[test]
fn a_new_link_starts_the_values_again() {
    let (mut s, mut g) = (watched(), Ring::default());
    feed(
        &mut s,
        &mut g,
        cs("GNGGA,101500.00,1846.1234,N,09859.4321,E,1,09,0.80,312.3,M,-39.1,M,,").as_bytes(),
    );
    s.reset();
    feed(&mut s, &mut g, b"\n");
    assert_eq!(ring_rows(&g, 0, 0, 9)["vals"], json!({}));
    assert_eq!(all(&g).iter().filter(|r| r[2] == "ev").count(), 1);
    s.reset();
    feed(&mut s, &mut g, b"\n");
    assert_eq!(
        all(&g).iter().filter(|r| r[2] == "ev").count(),
        1,
        "nothing was known: no row"
    );
}

#[test]
fn the_ring_is_bounded_and_pages_both_ways() {
    let mut g = Ring::default();
    let long = "x".repeat(1000);
    for i in 0..60_000u64 {
        assert!(ring_shell(
            &mut g,
            "ev",
            "ev",
            "connected",
            if i % 2 == 0 { "" } else { &long },
            0,
            i
        ));
    }
    let (n, b) = ring_len(&g);
    assert!(n <= ROWS_MAX && b <= BYTES_MAX && n > 5000, "{n} {b}");
    let seqs = |v: Value| {
        v["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r[0].as_u64().unwrap())
            .collect::<Vec<_>>()
    };
    let first = ring_rows(&g, -1, 0, 0)["first"].as_u64().unwrap();
    assert_eq!(seqs(ring_rows(&g, -1, 0, 3)), [59_998, 59_999, 60_000]);
    assert_eq!(seqs(ring_rows(&g, 59_998, 0, 10)), [59_999, 60_000]);
    assert_eq!(seqs(ring_rows(&g, 60_000, 0, 10)), [0u64; 0]);
    assert_eq!(seqs(ring_rows(&g, i64::MAX, 0, 10)), [0u64; 0]);
    assert_eq!(
        seqs(ring_rows(&g, 0, 0, 2)),
        [first, first + 1],
        "older rows are gone: from the oldest kept"
    );
    assert_eq!(seqs(ring_rows(&g, -1, 59_000, 2)), [58_998, 58_999]);
    assert_eq!(seqs(ring_rows(&g, -1, first as i64, 5)), [0u64; 0]);
    ring_clear(&mut g);
    assert_eq!(ring_len(&g), (0, 0));
    ring_shell(&mut g, "ev", "ev", "lost", "", 0, 1);
    assert_eq!(
        seqs(ring_rows(&g, 0, 0, 9)),
        [60_001],
        "numbers go on after a clear"
    );
    assert!(
        !ring_shell(&mut g, "rx", "ev", "", "", 0, 1),
        "the receiver's rows come from the parser only"
    );
}

#[test]
fn corrections_and_sent_bytes() {
    let mut g = Ring::default();
    let f = rtcm(1077, 200);
    ring_corr(&mut g, &f[..50], 1);
    ring_corr(&mut g, &f[50..], 2);
    ring_sent(&mut g, "tx", b"$PUBX,40,GSV,0,1,0,0,0,0*59\r\n", 3);
    ring_sent(&mut g, "tx", &[0xB5, 0x62, 0x0A, 0x04, 0, 0, 0x0E, 0x34], 4);
    ring_sent(&mut g, "up", cs("GNGGA,1").as_bytes(), 5);
    ring_sent(&mut g, "tx", &[1, 2, 3], 6);
    ring_sent(&mut g, "tx", b"", 7);
    let ids: Vec<String> = all(&g)
        .iter()
        .map(|r| format!("{} {}", r[2].as_str().unwrap(), r[4].as_str().unwrap()))
        .collect();
    assert_eq!(
        ids,
        [
            "corr RTCM3 1077",
            "tx PUBX",
            "tx UBX MON-VER",
            "up GNGGA",
            "tx binary"
        ]
    );
}

#[test]
fn a_binary_position_changes_values_only_without_an_nmea_one() {
    let mut o = serde_json::Map::new();
    o.insert(
        "pvt_state".into(),
        json!({"lat": 18.5, "lon": 98.9, "alt": 300.0, "hdop": 0.7}),
    );
    let pkt = [0xB5, 0x62, 1, 7, 0, 0, 0, 0];
    let mut p = Pending::default();
    let mut n = nmea::Nmea::default();
    ubx(&mut p, &pkt, Some(&o), &n);
    n.latitude = Some(18.0);
    o.insert("pvt_state".into(), json!({"lat": 19.5}));
    ubx(&mut p, &pkt, Some(&o), &n);
    ubx(&mut p, &pkt, None, &n);
    let mut g = Ring::default();
    ring_add(&mut g, take(&mut p));
    let r = all(&g);
    assert_eq!(r[0][4], "UBX NAV-PVT");
    assert_eq!(change(&r[0], "lat"), Some((Value::Null, json!(18.5))));
    assert_eq!(r[1][9], json!([]));
    assert_eq!(r[2][7], "unused");
}

/// Damaged streams: no panic, bounded, every row well formed.
#[test]
fn damage_is_shown_never_fatal() {
    let mut x = 0x9E37_79B9_7F4A_7C15u64;
    let mut rnd = move || {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        x
    };
    let mut src = DEMO[..60_000].to_vec();
    src.extend(rtcm(1077, 700));
    for _ in 0..40 {
        let mut b = src.clone();
        for _ in 0..200 {
            let i = (rnd() as usize) % b.len();
            match rnd() % 3 {
                0 => b[i] = rnd() as u8,
                1 => {
                    b.remove(i);
                }
                _ => b.insert(i, rnd() as u8),
            }
        }
        let (mut s, mut g) = (watched(), Ring::default());
        let mut i = 0;
        while i < b.len() {
            let e = (i + 1 + rnd() as usize % 300).min(b.len());
            feed(&mut s, &mut g, &b[i..e]);
            i = e;
        }
        let r = all(&g);
        assert!(r.iter().any(|r| r[7] == "refused"));
        assert!(r.iter().all(|r| r[5].as_str().unwrap().len() <= 4 * 1024));
    }
}

/// 10 minutes of a 10 Hz receiver: the cost beside the parser's own (printed), the ring holds them.
#[test]
fn ten_minutes_at_10_hz() {
    let lines: Vec<String> = (0..6000)
        .flat_map(|e| {
            let t = format!(
                "{:02}{:02}{:02}.{}0",
                10 + e / 36000,
                e / 600 % 60,
                e / 10 % 60,
                e % 10
            );
            let la = format!("1846.{:05}", 10_000 + e * 3 % 80_000);
            let mut v = vec![
                cs(&format!(
                    "GNRMC,{t},A,{la},N,09859.43210,E,10.5,87.0,241226,,,A"
                )),
                cs(&format!(
                    "GNGGA,{t},{la},N,09859.43210,E,1,09,0.80,312.3,M,-39.1,M,,"
                )),
                cs("GNGSA,A,3,02,05,07,13,15,20,29,30,,,,,1.34,0.80,1.12,1"),
                cs(&format!("GNGST,{t},1.1,1.5,1.1,20,0.9,0.8,1.9")),
                cs("GNVTG,87.0,T,,M,10.5,N,19.4,K,A"),
            ];
            if e % 10 == 0 {
                v.extend((1..=3).map(|p| {
                    cs(&format!(
                        "GPGSV,3,{p},12,02,30,352,41,05,67,295,38,06,18,039,28,09,03,049,37,1"
                    ))
                }));
            }
            v
        })
        .collect();
    let time = |mut s: State, look: bool| {
        let mut g = Ring::default();
        let t = std::time::Instant::now();
        for l in &lines {
            if look {
                feed(&mut s, &mut g, l.as_bytes());
            } else {
                feed_and_parse(&mut s, l.as_bytes(), ProtocolHint::AutoDetectStream);
            }
        }
        (t.elapsed(), g)
    };
    let (plain, _) = time(State::new(), false);
    let (looked, g) = time(watched(), true);
    let t = std::time::Instant::now();
    let page = ring_rows(&g, -1, 0, 2000).to_string().len();
    println!("10 min at 10 Hz: {} lines, parser {plain:?}, with live data {looked:?}, ring {:?}, 2000 rows {page} bytes in {:?}", lines.len(), ring_len(&g), t.elapsed());
    assert_eq!(ring_len(&g).0, lines.len());
}

#[test]
fn a_share_is_bounded_and_says_nothing_of_what_was_sent() {
    let (mut s, mut g) = (watched(), Ring::default());
    for l in DEMO.split_inclusive(|c| *c == b'\n').take(3000) {
        feed(&mut s, &mut g, l);
    }
    ring_sent(
        &mut g,
        "up",
        cs("GNGGA,101500.00,1846.1234,N").as_bytes(),
        5,
    );
    ring_sent(&mut g, "tx", b"$PSECRET*00\r\n", 6);
    let v = ring_share(&g, -1, 0, 40_000);
    let txt = v.to_string();
    assert!(txt.len() <= 40_000 && txt.len() > 30_000, "{}", txt.len());
    let rows = v["rows"].as_array().unwrap();
    assert_eq!(rows.last().unwrap()[0], v["last"]);
    assert_eq!(
        (&rows[rows.len() - 2][4], &rows[rows.len() - 2][5]),
        (&json!("GNGGA"), &json!(""))
    );
    assert!(!txt.contains("SECRET*"), "id and length only");
    let last = v["last"].as_i64().unwrap();
    assert_eq!(
        ring_share(&g, last - 3, 0, 40_000)["rows"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert_eq!(ring_share(&g, last, 0, 40_000)["rows"], json!([]));
    assert_eq!(ring_share(&g, -1, 0, 0)["rows"], json!([]));
}

#[test]
fn satellites_in_view_do_not_jump_between_the_bands() {
    let (mut s, mut g) = (watched(), Ring::default());
    let gsv = |sys: &str, n: u32, sig: &str| {
        cs(&format!(
            "{sys}GSV,1,1,{n:02},02,45,120,40,05,30,200,35{sig}"
        ))
    };
    let view = |g: &Ring| ring_rows(g, i64::MAX, 0, 0)["vals"]["view_GP"].clone();
    for _ in 0..3 {
        feed(&mut s, &mut g, gsv("GP", 5, ",1").as_bytes());
        feed(&mut s, &mut g, gsv("GP", 2, ",8").as_bytes());
        assert_eq!(view(&g), json!(5));
    }
    let seen: usize = ring_rows(&g, -1, 0, 99)["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r[9].as_array().unwrap().len())
        .sum();
    assert_eq!(seen, 1, "one change over three rounds");
    // the longer list stops: within two rounds the other one's count stands
    for _ in 0..3 {
        feed(&mut s, &mut g, gsv("GP", 2, ",8").as_bytes());
    }
    assert_eq!(view(&g), json!(2));
    // without a signal id, as before 4.10
    feed(&mut s, &mut g, gsv("GL", 7, "").as_bytes());
    feed(&mut s, &mut g, gsv("GL", 6, "").as_bytes());
    assert_eq!(ring_rows(&g, i64::MAX, 0, 0)["vals"]["view_GL"], json!(6));
}
