// The map's track and the position plot's samples for the web screen, read in pages: rows newer
// than the reader's cursor (a fix time on the view's one timeline), oldest first. `gen` changes at
// every clear or reset, so a reader whose gen differs starts again from nothing.
use crate::view::{samples_get, View, SAMPLES_MAX};
use serde_json::Value;

/// At most this many rows per answer (the samples ring's size; the track holds fewer).
pub const ROWS_MAX: usize = SAMPLES_MAX;

/// {gen, first_ms, rows: [[lat, lon, ms, new_seg], ...]}: points with ms > after_ms.
pub fn view_track_rows(v: &View, after_ms: i64, max: usize) -> Value {
    let pts = &v.track.pts;
    // the first point newer than the cursor (times only go forward on the timeline, but a scan
    // from the end is right whatever they do)
    let mut from = pts.len();
    while from > 0 && pts[from - 1].ms > after_ms {
        from -= 1;
    }
    let rows: Vec<Value> = pts
        .iter()
        .skip(from)
        .filter(|p| p.ms > after_ms)
        .take(max.min(ROWS_MAX))
        .map(|p| serde_json::json!([p.lat, p.lon, p.ms, p.new_seg]))
        .collect();
    serde_json::json!({
        "gen": v.track_gen,
        "first_ms": pts.front().map(|p| p.ms),
        "rows": rows,
    })
}

fn fix_of(f: i8) -> i64 {
    if (0..=8).contains(&f) {
        f as i64
    } else {
        -1
    }
}

fn ms_of(ms: f64) -> i64 {
    ms as i64 // samples keep whole milliseconds in a double (plot_logic's typed array)
}

/// {gen, first_ms, rows: [[lat, lon, alt|null, fix, ms], ...]}: samples with ms > after_ms.
pub fn view_samples_rows(v: &View, after_ms: i64, max: usize) -> Value {
    let r = &v.samples;
    let mut from = r.len;
    while from > 0 {
        match samples_get(r, from - 1) {
            Some(s) if ms_of(s.4) > after_ms => from -= 1,
            _ => break,
        }
    }
    let mut rows = Vec::new();
    let mut i = from;
    while i < r.len && rows.len() < max.min(ROWS_MAX) {
        if let Some((lat, lon, alt, fix, ms)) = samples_get(r, i) {
            if ms_of(ms) > after_ms {
                let alt = if alt.is_finite() {
                    Value::from(alt)
                } else {
                    Value::Null
                };
                rows.push(serde_json::json!([lat, lon, alt, fix_of(fix), ms_of(ms)]));
            }
        }
        i += 1;
    }
    serde_json::json!({
        "gen": v.samples_gen,
        "first_ms": samples_get(r, 0).map(|s| ms_of(s.4)),
        "rows": rows,
    })
}
