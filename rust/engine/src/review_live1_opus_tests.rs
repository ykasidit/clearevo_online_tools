//! Live data, review round 1, reviewer Opus.
use crate::inspect::{ring_add, ring_rows, ring_share, take, Pending, Ring};
use crate::protocol::ProtocolHint;
use crate::{feed_guarded, parser::feed_and_parse, State};

fn moved(s: &mut State, g: &mut Ring) {
    ring_add(g, take(s.diag.insp.as_mut().unwrap()));
}

/// O8: "nothing from before the share started" (docs/live_data_spec.md section 2; share_sender live_floor). The rows
/// are cut there, but a row carries the old values too, and the answer all values: the first link after the start
/// ("values start again") tells a viewer where the receiver was before the person agreed to share.
#[test]
fn o8_a_position_from_before_the_share_is_in_no_shared_row_or_value() {
    let mut s = State::new();
    s.diag.insp = Some(Box::<Pending>::default());
    let mut g = Ring::default();
    let body = "GNGGA,101500.00,1846.1234,N,09859.4321,E,1,09,0.80,312.3,M,-39.1,M,,";
    let ck = body.bytes().fold(0u8, |a, b| a ^ b);
    let line = format!("${body}*{ck:02X}\r\n");
    feed_guarded(
        &mut s,
        line.as_bytes(),
        ProtocolHint::AutoDetectStream,
        feed_and_parse,
    );
    moved(&mut s, &mut g);
    let floor = ring_rows(&g, -1, 0, 0)["last"].as_i64().unwrap(); // the share starts here
    assert!(floor > 0, "premise");
    s.reset(); // the person connects the receiver again
    moved(&mut s, &mut g);
    let sent = ring_share(&g, floor, floor, 40_000).to_string();
    assert!(sent.contains("values start again"), "premise: {sent}");
    assert!(
        !sent.contains("18.76"),
        "a latitude from before the share: {sent}"
    );
}

/// The same, after the receiver's first line: its old values and the answer's values.
#[test]
fn o8_the_first_line_of_the_share_does_not_tell_the_value_before_it() {
    let mut s = State::new();
    s.diag.insp = Some(Box::<Pending>::default());
    let mut g = Ring::default();
    let mut gga = |g: &mut Ring, lat: &str| {
        let body = format!("GNGGA,101500.00,{lat},N,09859.4321,E,1,09,0.80,312.3,M,-39.1,M,,");
        let ck = body.bytes().fold(0u8, |a, b| a ^ b);
        let line = format!("${body}*{ck:02X}\r\n");
        feed_guarded(
            &mut s,
            line.as_bytes(),
            ProtocolHint::AutoDetectStream,
            feed_and_parse,
        );
        moved(&mut s, g);
        ring_rows(g, -1, 0, 0)["last"].as_i64().unwrap()
    };
    let floor = gga(&mut g, "1846.1234");
    let idle = ring_share(&g, -1, floor, 40_000);
    assert_eq!(idle["vals"], serde_json::json!({}), "no line since");
    assert_eq!(idle["rows"], serde_json::json!([]), "{idle}");
    let first = gga(&mut g, "1846.1240");
    let sent = ring_share(&g, floor, floor, 40_000).to_string();
    assert!(
        !sent.contains("18.76872") && sent.contains("18.7687"),
        "{sent}"
    );
    gga(&mut g, "1846.1250");
    let next = ring_share(&g, first, floor, 40_000);
    let lat = next["rows"][0][9]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c[0] == "lat")
        .unwrap()
        .clone();
    assert!(
        lat[1].is_number(),
        "a value set during the share is told: {lat}"
    );
}
