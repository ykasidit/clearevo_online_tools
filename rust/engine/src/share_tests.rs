// The share format against known answers, its own round trip, the negative cases, and the vector files that the
// node test (test/btgnss_share_vectors.test.js) reads with BatRay's live-logic.js: fixtures/share/rust_sealed.json
// (written here with SHARE_WRITE=1, checked byte for byte otherwise) and fixtures/share/js_sealed.json (written by
// the node test with SHARE_WRITE=1 from WebCrypto; opened here).
use crate::share::*;
use serde_json::{json, Value};

fn hex(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

#[test]
fn gcm_known_answer_nist_test_case_2() {
    // McGrew & Viega, "The Galois/Counter Mode of Operation", test case 2: 128-bit zero key and IV, 16 zero bytes
    let out = seal(&[0; 16], &[0; 12], &[0; 16]).unwrap();
    assert_eq!(out[..12], [0; 12]);
    assert_eq!(out[12..28], hex("0388dace60b6a392f328c2b971b2fe78")[..]);
    assert_eq!(out[28..], hex("ab6e47d42cec13bdf53a67b21257bddf")[..]);
    assert_eq!(open(&[0; 16], &out).unwrap(), vec![0; 16]);
}

#[test]
fn gcm_known_answer_nist_test_case_3() {
    let key: [u8; 16] = hex("feffe9928665731c6d6a8f9467308308").try_into().unwrap();
    let iv: [u8; 12] = hex("cafebabefacedbaddecaf888").try_into().unwrap();
    let pt = hex("d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b391aafd255");
    let out = seal(&key, &iv, &pt).unwrap();
    assert_eq!(
        out[12..12 + pt.len()],
        hex("42831ec2217774244b7221b784d0d49ce3aa212f2c02a4e035c17e2329aca12e21d514b25466931c7d8f6a5aac84aa051ba30b396a0aac973d58e091473f5985")[..]
    );
    assert_eq!(
        out[12 + pt.len()..],
        hex("4d5c2af327cd64a62cf35abd2ba6fab4")[..]
    );
}

#[test]
fn base64url_as_live_logic() {
    assert_eq!(to_b64url(&[0; 16]), "AAAAAAAAAAAAAAAAAAAAAA");
    assert_eq!(to_b64url(&[0xff; 16]), "_____________________w");
    assert_eq!(to_b64url(b""), "");
    assert_eq!(to_b64url(b"f"), "Zg");
    assert_eq!(to_b64url(b"fo"), "Zm8");
    assert_eq!(to_b64url(b"foo"), "Zm9v");
    assert_eq!(to_b64url(&[0xfb, 0xff]), "-_8");
    for n in 0..40 {
        let v: Vec<u8> = (0..n).map(|i| (i * 37 + 11) as u8).collect();
        assert_eq!(from_b64url(&to_b64url(&v)).unwrap(), v);
        assert_eq!(from_b64(&to_b64(&v)).unwrap(), v);
    }
}

#[test]
fn base64_std_as_btoa() {
    assert_eq!(to_b64(b"f"), "Zg==");
    assert_eq!(to_b64(b"fo"), "Zm8=");
    assert_eq!(to_b64(b"foo"), "Zm9v");
    assert_eq!(to_b64(&[0xfb, 0xff]), "+/8=");
    assert_eq!(from_b64("+/8=").unwrap(), vec![0xfb, 0xff]);
}

#[test]
fn bad_base64_is_refused() {
    for s in ["A", "AAAAA", "AA=A", "Zg=", "Zh", "Z g", "Zm9v+", "é"] {
        assert_eq!(from_b64url(s), Err(ShareError::BadBase64), "{s}");
    }
    for s in [
        "Zg", "Zg=", "Zh==", "Zm9v====", "+/8", "-_8=", "Zm9v\n", "====",
    ] {
        assert_eq!(from_b64(s), Err(ShareError::BadBase64), "{s}");
    }
}

#[test]
fn keys_and_ids() {
    assert!(valid_id("AAAAAAAAAAAAAAAAAAAAAA"));
    assert!(valid_id("abc-_DEF0123456789xyzQ"));
    assert!(!valid_id("AAAAAAAAAAAAAAAAAAAAA"));
    assert!(!valid_id("AAAAAAAAAAAAAAAAAAAAAAA"));
    assert!(!valid_id("AAAAAAAAAAAAAAAAAAAA+/"));
    assert_eq!(key_from_b64url("AAAAAAAAAAAAAAAAAAAAAA").unwrap(), [0; 16]);
    // 22 characters carry 132 bits: the last character's low 4 bits must be zero
    assert_eq!(
        key_from_b64url("AAAAAAAAAAAAAAAAAAAAAB"),
        Err(ShareError::BadKey)
    );
    assert_eq!(key_from_b64url("short"), Err(ShareError::BadKey));
}

#[test]
fn open_refuses_wrong_key_cut_and_flipped_bits() {
    let key = [7u8; 16];
    let msg = seal(&key, &[3; 12], b"{\"k\":\"gnss\"}").unwrap();
    assert_eq!(open(&key, &msg).unwrap(), b"{\"k\":\"gnss\"}");
    let mut other = key;
    other[15] ^= 1;
    assert_eq!(open(&other, &msg), Err(ShareError::Auth));
    for cut in 0..msg.len() {
        let r = open(&key, &msg[..cut]);
        assert!(
            r == Err(ShareError::Short) || r == Err(ShareError::Auth),
            "cut {cut}"
        );
    }
    for i in 0..msg.len() {
        for bit in 0..8 {
            let mut m = msg.clone();
            m[i] ^= 1 << bit;
            assert_eq!(open(&key, &m), Err(ShareError::Auth), "byte {i} bit {bit}");
        }
    }
    let mut longer = msg.clone();
    longer.push(0);
    assert_eq!(open(&key, &longer), Err(ShareError::Auth));
    assert_eq!(open(&key, &[]), Err(ShareError::Short));
}

#[test]
fn too_big_is_refused_before_the_relay_would() {
    assert!(seal(&[0; 16], &[0; 12], &vec![b' '; PLAIN_MAX]).is_ok());
    assert_eq!(
        seal(&[0; 16], &[0; 12], &vec![b' '; PLAIN_MAX + 1]),
        Err(ShareError::TooBig)
    );
    // the biggest plaintext still fits one relay message (room.rs MAX_MSG_BYTES 64 KiB)
    let b = to_b64(&seal(&[0; 16], &[0; 12], &vec![b' '; PLAIN_MAX]).unwrap());
    let wire = wire_d(&b, Some("data0"));
    assert!(wire.len() < 64 * 1024, "{}", wire.len());
}

#[test]
fn envelope_shape_is_batrays() {
    let e = envelope(
        "gnss",
        "gnss",
        "My car",
        json!({"a": 1}),
        1_766_000_000_123.0,
    );
    assert_eq!(
        e,
        json!({"k": "gnss", "p": {"id": "gnss", "name": "My car"}, "v": {"a": 1}, "t": 1_766_000_000_123.0})
    );
    assert_eq!(
        wire_d("QQ==", Some("data0")),
        r#"{"b":"QQ==","slot":"data0","type":"d"}"#
    );
    assert_eq!(wire_d("QQ==", None), r#"{"b":"QQ==","type":"d"}"#);
}

#[test]
fn seal_envelope_round_trip_and_refusals() {
    let key = "AAECAwQFBgcICQoLDA0ODw";
    let b = seal_envelope(
        key,
        &[9; 12],
        "gnss",
        "gnss",
        "Truck 2",
        r#"{"v":1,"pos":{"lat":13.7,"lon":100.5}}"#,
        5.0,
    )
    .unwrap();
    let e = open_wire(key, &b).unwrap();
    assert_eq!(e["k"], "gnss");
    assert_eq!(e["p"]["name"], "Truck 2");
    assert_eq!(e["v"]["pos"]["lat"], 13.7);
    assert_eq!(e["t"], 5.0);
    assert_eq!(
        seal_envelope("bad", &[9; 12], "gnss", "gnss", "", "{}", 0.0),
        Err(ShareError::BadKey)
    );
    assert_eq!(
        seal_envelope(key, &[9; 11], "gnss", "gnss", "", "{}", 0.0),
        Err(ShareError::BadIv)
    );
    assert_eq!(
        seal_envelope(key, &[9; 12], "gnss", "gnss", "", "{not json", 0.0),
        Err(ShareError::NotJson)
    );
    assert_eq!(
        seal_envelope(key, &[9; 12], "gnss", "gnss", "", "{}", f64::NAN),
        Err(ShareError::NotJson)
    );
    assert_eq!(open_wire(key, "not base64!"), Err(ShareError::BadBase64));
    assert_eq!(
        open_wire("AAAAAAAAAAAAAAAAAAAAAA", &b),
        Err(ShareError::Auth)
    );
    // a sealed plaintext that is not JSON / not UTF-8
    let k: [u8; 16] = key_from_b64url(key).unwrap();
    assert_eq!(
        open_wire(key, &to_b64(&seal(&k, &[1; 12], b"nope").unwrap())),
        Err(ShareError::NotJson)
    );
    assert_eq!(
        open_wire(key, &to_b64(&seal(&k, &[1; 12], &[0xff, 0xfe]).unwrap())),
        Err(ShareError::NotUtf8)
    );
}

#[test]
fn links() {
    let room = "r0r0r0r0r0r0r0r0r0r0r0";
    let key = "AAECAwQFBgcICQoLDA0ODw";
    let l = share_link(room, key).unwrap();
    assert_eq!(
        l,
        "https://www.clearevo.com/btgnss/?view=r0r0r0r0r0r0r0r0r0r0r0#k=AAECAwQFBgcICQoLDA0ODw"
    );
    assert_eq!(parse_share(&l), Some((room.to_string(), key.to_string())));
    assert_eq!(share_link("short", key), None);
    assert_eq!(share_link(room, "x"), None);
    // a BatRay link, a test origin, more parameters, blanks around a pasted link
    assert!(parse_share(&format!(
        "https://www.clearevo.com/batray/?view={room}#k={key}"
    ))
    .is_some());
    assert!(parse_share(&format!(
        "http://127.0.0.1:8111/btgnss/?a=1&view={room}&b=2#x=1&k={key}"
    ))
    .is_some());
    assert!(parse_share(&format!("  {l}\n")).is_some());
    for bad in [
        String::new(),
        "not a link".into(),
        format!("ftp://x/?view={room}#k={key}"),
        format!("https://x/?view={room}"),
        format!("https://x/#k={key}"),
        format!("https://x/?view={room}x#k={key}"),
        format!("https://x/?view={room}#k={key}x"),
        format!("https://x/?xview={room}#k={key}"),
        format!("https://x/?view={room}#k={}", &key[..21]),
    ] {
        assert_eq!(parse_share(&bad), None, "{bad}");
    }
}

const RUST_VECTORS: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/fixtures/share/rust_sealed.json"
);
const JS_VECTORS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/share/js_sealed.json");

fn rust_vectors() -> Value {
    let big: Vec<Value> = (0..60).map(|i| json!({"sys": "GP", "prn": i, "cn0": 30 + i % 20, "el": i, "az": i * 6, "used": i % 2 == 0})).collect();
    let cases = [
        (
            "AAAAAAAAAAAAAAAAAAAAAA",
            [0u8; 12],
            "gnss",
            "gnss",
            "Phone",
            json!({}),
        ),
        (
            "AAECAwQFBgcICQoLDA0ODw",
            [1u8; 12],
            "gnss",
            "gnss",
            "Car - ทดสอบ - 車",
            json!({"v": 1, "fix": {"lat": 13.7563309, "lon": 100.5017651, "alt": -1.25}}),
        ),
        (
            "_____________________w",
            [0xabu8; 12],
            "hello",
            "*",
            "*",
            json!({"channel": "Field truck", "version": "2026.12.200"}),
        ),
        (
            "q83vEjRWeJCrze8SNFZ4kA",
            [0x5au8; 12],
            "gnss",
            "gnss",
            "Sky",
            json!({"sats": big}),
        ),
        (
            "AAECAwQFBgcICQoLDA0ODw",
            [2u8; 12],
            "gnss",
            "gnss",
            "Stopped",
            Value::Null,
        ),
    ];
    let list: Vec<Value> = cases
        .iter()
        .map(|(key, iv, kind, id, name, v)| {
            let b = seal_envelope(key, iv, kind, id, name, &v.to_string(), 1_766_000_000_000.0).unwrap();
            json!({"key": key, "iv": to_b64url(iv), "b": b, "env": envelope(kind, id, name, v.clone(), 1_766_000_000_000.0)})
        })
        .collect();
    Value::Array(list)
}

#[test]
fn rust_vector_file_is_what_seal_writes() {
    let now = rust_vectors();
    if std::env::var("SHARE_WRITE").is_ok() {
        std::fs::create_dir_all(std::path::Path::new(RUST_VECTORS).parent().unwrap()).unwrap();
        std::fs::write(
            RUST_VECTORS,
            serde_json::to_string_pretty(&now).unwrap() + "\n",
        )
        .unwrap();
    }
    let file: Value = serde_json::from_str(
        &std::fs::read_to_string(RUST_VECTORS)
            .expect("fixtures/share/rust_sealed.json (SHARE_WRITE=1 writes it)"),
    )
    .unwrap();
    assert_eq!(
        file, now,
        "the sealed bytes changed: the format is a contract with the viewer and BatRay"
    );
}

#[test]
fn js_sealed_vectors_open_here() {
    let file: Value = serde_json::from_str(
        &std::fs::read_to_string(JS_VECTORS)
            .expect("fixtures/share/js_sealed.json (written by the node test with SHARE_WRITE=1)"),
    )
    .unwrap();
    let list = file.as_array().unwrap();
    assert!(list.len() >= 3);
    for v in list {
        let key = v["key"].as_str().unwrap();
        let got = open_wire(key, v["b"].as_str().unwrap()).unwrap();
        assert_eq!(got, v["env"], "{key}");
        // and the other key does not open it
        let wrong = if key == "AAAAAAAAAAAAAAAAAAAAAA" {
            "AAECAwQFBgcICQoLDA0ODw"
        } else {
            "AAAAAAAAAAAAAAAAAAAAAA"
        };
        assert_eq!(
            open_wire(wrong, v["b"].as_str().unwrap()),
            Err(ShareError::Auth)
        );
    }
}
