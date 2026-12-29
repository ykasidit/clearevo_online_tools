//! The day files of BatRay for Android 0.1.x (days/2026-12-29.csv, a line per battery every 3 s) into rows.
use batray_core::js::num;
use serde_json::{json, Value};

/// "2026-12-29T01:02:03Z" -> ms
fn time(t: &str) -> Option<i64> {
    let day = batray_core::history::day_start_ms(t.get(..10)?)?;
    let p: Vec<i64> = t
        .get(11..)?
        .strip_suffix('Z')?
        .split(':')
        .map_while(|x| x.parse().ok())
        .collect();
    match p[..] {
        [h, m, s] if t.as_bytes()[10] == b'T' && h < 24 && m < 60 && s < 61 && h | m | s >= 0 => {
            Some(day + (h * 3600 + m * 60 + s) * 1000)
        }
        [h, m] if t.as_bytes()[10] == b'T' && h < 24 && m < 60 && h | m >= 0 => {
            Some(day + (h * 3600 + m * 60) * 1000)
        } // Java leaves :00 out
        _ => None,
    }
}

/// A line's row; None for the header and a line a power loss cut.
pub fn row(line: &str) -> Option<Value> {
    let c: Vec<&str> = line.split(',').collect();
    if c.len() != 18 || c[1].is_empty() {
        return None;
    }
    let n = |i: usize| {
        c[i].parse::<f64>()
            .ok()
            .filter(|x| x.is_finite())
            .map_or(Value::Null, num)
    };
    let cells: Vec<Value> = c[17]
        .split(' ')
        .filter(|x| !x.is_empty())
        .map(|x| {
            num(batray_core::js::round(
                x.parse::<f64>().unwrap_or(0.0) * 1000.0,
            ))
        })
        .collect();
    Some(
        json!({"t": time(c[0])?, "p": c[1], "soc": n(2), "v": n(3), "i": n(4), "w": n(5), "tm": n(9), "t1": n(10), "t2": n(11), "ah": n(12), "ch": n(13), "ds": n(14), "bal": n(15), "err": n(16), "c": cells}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lines() {
        let r = row("2026-12-29T00:00:03Z,n11,85,52.1,-3.5,-182.4,3.25,3.26,0.01,24.5,,22,238,1,1,0,16,3.251 3.26 -").unwrap();
        assert_eq!(r["t"], 1_798_502_403_000i64);
        assert_eq!(
            (r["soc"].clone(), r["t1"].clone(), r["c"].clone()),
            (json!(85), Value::Null, json!([3251, 3260, 0]))
        );
        assert_eq!(
            row("2026-12-29T05:06Z,n11,,,,,,,,,,,,,,,,").unwrap()["t"],
            1_798_502_400_000i64 + (5 * 60 + 6) * 60_000
        );
        for bad in ["", "utc,battery,soc_pct,volt,amp,watt,cell_min_v,cell_max_v,spread_v,mos_c,t1_c,t2_c,remain_ah,charge_on,discharge_on,balancing,alarm_bits,cells_v", "2026-12-29T00:00:03Z,n11,85,52.1", "2026-13-29T00:00:03Z,n11,,,,,,,,,,,,,,,,", "é026-12-29T00:00:03Z,n11,,,,,,,,,,,,,,,,"] {
            assert!(row(bad).is_none(), "{bad}");
        }
    }
}
