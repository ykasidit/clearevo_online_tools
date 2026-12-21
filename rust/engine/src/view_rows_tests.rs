// view_rows: the track and the samples in pages, with a gen that changes at every clear / reset.
use crate::view::*;
use crate::view_rows::*;
use serde_json::{Map, Value};

const T0: i64 = 1_700_000_000_000;

fn fix(v: &mut View, i: i64, ts: i64) {
    let mut ev = Map::new();
    ev.insert("lat".into(), Value::from(48.1 + i as f64 * 1e-4));
    ev.insert("lon".into(), Value::from(11.5));
    ev.insert("alt".into(), Value::from(500.0 + i as f64));
    ev.insert("ANY_rmc_ts".into(), Value::from(ts));
    ev.insert("ANY_fix_quality".into(), Value::from(4));
    ev.insert("mock_location_set_ts".into(), Value::from(ts));
    ev.insert("mock_location_system_ts".into(), Value::from(ts));
    view_event(v, &ev, ts + 100);
}

fn rows(j: &Value) -> &Vec<Value> {
    j["rows"].as_array().unwrap()
}

#[test]
fn rows_after_the_cursor_oldest_first() {
    let mut v = view_new();
    for i in 0..10 {
        fix(&mut v, i, T0 + i * 1000);
    }
    let t = view_track_rows(&v, i64::MIN, ROWS_MAX);
    assert_eq!(rows(&t).len(), 10);
    assert_eq!(t["gen"], 0);
    let first = t["first_ms"].as_i64().unwrap();
    assert_eq!(rows(&t)[0][2].as_i64().unwrap(), first);
    let ms: Vec<i64> = rows(&t).iter().map(|r| r[2].as_i64().unwrap()).collect();
    assert!(ms.windows(2).all(|w| w[0] < w[1]), "{ms:?}");
    assert_eq!(rows(&t)[0][3], true, "the first point starts a segment");
    // a page from a cursor: only newer points
    let after = ms[6];
    let p = view_track_rows(&v, after, ROWS_MAX);
    assert_eq!(rows(&p).len(), 3);
    assert!(rows(&p).iter().all(|r| r[2].as_i64().unwrap() > after));
    assert_eq!(
        rows(&view_track_rows(&v, *ms.last().unwrap(), ROWS_MAX)).len(),
        0
    );
    assert_eq!(
        rows(&view_track_rows(&v, i64::MIN, 4)).len(),
        4,
        "max holds"
    );

    let s = view_samples_rows(&v, i64::MIN, ROWS_MAX);
    assert_eq!(rows(&s).len(), 10);
    let r0 = &rows(&s)[0];
    assert!((r0[0].as_f64().unwrap() - 48.1).abs() < 1e-9);
    assert_eq!(r0[2].as_f64().unwrap(), 500.0);
    assert_eq!(r0[3], 4, "fix index: RTK fixed");
    assert_eq!(r0[4].as_i64(), s["first_ms"].as_i64());
    let sm: Vec<i64> = rows(&s).iter().map(|r| r[4].as_i64().unwrap()).collect();
    assert_eq!(rows(&view_samples_rows(&v, sm[4], ROWS_MAX)).len(), 5);
}

#[test]
fn empty_rings_have_no_first_and_no_rows() {
    let v = view_new();
    let t = view_track_rows(&v, 0, ROWS_MAX);
    assert_eq!(t["first_ms"], Value::Null);
    assert!(rows(&t).is_empty());
    let s = view_samples_rows(&v, 0, ROWS_MAX);
    assert_eq!(s["first_ms"], Value::Null);
    assert!(rows(&s).is_empty());
}

#[test]
fn an_unknown_altitude_is_null() {
    let mut v = view_new();
    let mut ev = Map::new();
    ev.insert("lat".into(), Value::from(1.0));
    ev.insert("lon".into(), Value::from(2.0));
    ev.insert("ANY_rmc_ts".into(), Value::from(T0));
    view_event(&mut v, &ev, T0);
    let s = view_samples_rows(&v, i64::MIN, ROWS_MAX);
    assert_eq!(rows(&s)[0][2], Value::Null);
    assert_eq!(rows(&s)[0][3], -1, "no fix quality: unknown");
}

#[test]
fn gen_changes_at_every_clear_and_reset() {
    let mut v = view_new();
    fix(&mut v, 0, T0);
    view_clear_track(&mut v);
    assert_eq!(view_track_rows(&v, 0, ROWS_MAX)["gen"], 1);
    assert_eq!(
        view_samples_rows(&v, 0, ROWS_MAX)["gen"],
        0,
        "the samples are not cleared with the track"
    );
    assert_eq!(rows(&view_samples_rows(&v, i64::MIN, ROWS_MAX)).len(), 1);
    view_clear_samples(&mut v);
    assert_eq!(view_samples_rows(&v, 0, ROWS_MAX)["gen"], 1);
    assert!(rows(&view_samples_rows(&v, i64::MIN, ROWS_MAX)).is_empty());
    fix(&mut v, 1, T0 + 1000);
    view_reset_plot(&mut v);
    assert_eq!(view_track_rows(&v, 0, ROWS_MAX)["gen"], 2);
    assert_eq!(view_samples_rows(&v, 0, ROWS_MAX)["gen"], 2);
    assert!(rows(&view_track_rows(&v, i64::MIN, ROWS_MAX)).is_empty());
}

#[test]
fn the_ring_s_oldest_row_moves_with_first_ms() {
    let mut v = view_new();
    fix(&mut v, 0, T0);
    let start = view_track_rows(&v, i64::MIN, ROWS_MAX)["first_ms"]
        .as_i64()
        .unwrap();
    for i in 1..(TRACK_MAX as i64 + 10) {
        fix(&mut v, i, T0 + i * 1000);
    }
    let t = view_track_rows(&v, i64::MIN, ROWS_MAX);
    assert_eq!(rows(&t).len(), TRACK_MAX);
    let first = t["first_ms"].as_i64().unwrap();
    assert!(
        first > start,
        "a reader whose cursor is under first_ms lost rows"
    );
    assert_eq!(rows(&t)[0][2].as_i64().unwrap(), first);
    assert_eq!(t["gen"], 0, "the ring dropping its oldest is no reset");
}

#[test]
fn a_reader_never_misses_rows_when_time_goes_back() {
    for back in [10_000i64, 86_400_000 * 2, T0 - 1000] {
        let mut v = view_new();
        for i in 0..5 {
            fix(&mut v, i, T0 + i * 1000);
        }
        let t1 = view_track_rows(&v, i64::MIN, ROWS_MAX);
        let s1 = view_samples_rows(&v, i64::MIN, ROWS_MAX);
        let c_t = rows(&t1).last().unwrap()[2].as_i64().unwrap();
        let c_s = rows(&s1).last().unwrap()[4].as_i64().unwrap();
        for i in 5..10 {
            fix(&mut v, i, T0 + i * 1000 - back);
        }
        let t2 = view_track_rows(&v, c_t, ROWS_MAX);
        let s2 = view_samples_rows(&v, c_s, ROWS_MAX);
        let all_t = rows(&view_track_rows(&v, i64::MIN, ROWS_MAX)).len();
        let all_s = rows(&view_samples_rows(&v, i64::MIN, ROWS_MAX)).len();
        // either the cursor still sees every new row, or gen says start again
        assert!(
            t2["gen"] != t1["gen"] || rows(&t2).len() + rows(&t1).len() == all_t,
            "track, back {back}"
        );
        assert!(
            s2["gen"] != s1["gen"] || rows(&s2).len() + rows(&s1).len() == all_s,
            "samples, back {back}"
        );
    }
}

#[test]
fn clear_trip_starts_the_figures_again_and_keeps_the_track() {
    let mut v = view_new();
    for i in 0..5 {
        fix(&mut v, i, T0 + i * 1000);
    }
    assert!(v.trip.distance_m > 30.0 && v.trip.session_ms > 0);
    view_clear_trip(&mut v);
    assert_eq!(
        (v.trip.distance_m, v.trip.session_ms, v.trip.moving_ms),
        (0.0, 0, 0)
    );
    assert_eq!(rows(&view_track_rows(&v, i64::MIN, ROWS_MAX)).len(), 5);
    // the next fix is the new start: no jump from the old one
    fix(&mut v, 50, T0 + 5000);
    assert_eq!(v.trip.distance_m, 0.0);
    fix(&mut v, 51, T0 + 6000);
    assert!(
        (v.trip.distance_m - 11.1).abs() < 0.5,
        "{}",
        v.trip.distance_m
    );
}
