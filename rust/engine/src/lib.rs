//! ClearEvo engine: the receiver parsers (NMEA, UBX, Qstarz, RaceBox) behind one byte feed, and,
//! with the `jkbms` feature, the JK BMS decoder. Pure Rust: no JNI, no wasm-bindgen, no IO;
//! the app's glue (JNI in bluetooth_gnss, wasm beside it) owns the threads and the calls.
#![forbid(unsafe_code)]

#[cfg(feature = "jkbms")]
pub use jkbms;
#[cfg(feature = "dicom3d")]
pub use dicom3d;

#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod qstarz_parser;
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod gnss_parser;
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod nmea_parser;
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod utils;
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
pub mod protocol;
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod ubx_parser;
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
pub mod parser;
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
pub mod diag;
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod status_fields;
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod pvt_fix;
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod gsv_signals;
pub mod inspect;
#[cfg(test)]
mod inspect_tests;
#[cfg(test)]
mod review_live1_opus_tests;
pub mod view;
pub mod view_rows;
pub mod pmtiles;
#[cfg(feature = "share")]
pub mod share;
#[cfg(all(test, feature = "share"))]
mod share_tests;
#[cfg(any(test, feature = "vectors"))]
pub mod view_replay;

use std::collections::{HashMap, VecDeque};
use serde_json::Value;
use nmea::Nmea;
use crate::protocol::ProtocolHint;

pub struct State {
    pub buffer: VecDeque<u8>,
    pub params: HashMap<String, Value>,
    pub nmea: Nmea,
    pub qstarz_buf: Vec<Vec<u8>>,
    pub shapes: nmea_parser::Shapes,
    /// what went wrong since Java last asked; survives reset (a reset is itself news)
    pub diag: diag::Diag,
}

impl State {
    pub fn new() -> Self {
        Self {
            buffer: VecDeque::with_capacity(1024),
            params: HashMap::new(),
            nmea: Nmea::default(),
            qstarz_buf: Vec::new(),
            shapes: nmea_parser::Shapes::new(),
            diag: diag::Diag::default(),
        }
    }

    pub fn reset(&mut self) {
        self.nmea = Nmea::default();
        self.params.clear();
        self.qstarz_buf.clear();
        self.shapes.clear();
        if let Some(p) = self.diag.insp.as_mut() {
            inspect::reset(p);
        }
    }
}

/// Runs one parse; a panic (ours or a dependency's) resets the state instead of
/// unwinding into JNI, where it would abort the app.
pub fn feed_guarded(ctx: &mut State, data: &[u8], hint: ProtocolHint, parse: impl FnOnce(&mut State, &[u8], ProtocolHint) -> String) -> String {
	match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| parse(ctx, data, hint))) {
		Ok(out) => out,
		Err(p) => {
			let why = diag::panic_text(p.as_ref());
			// one line per panic text per link; the count says how often
			// numbers in a panic text change per read ("index 61"): not part of its key
			let key: String = diag::digits_masked(&why).chars().take(60).collect();
			diag::diag_once(&mut ctx.diag, "panic", &key, &format!("parser panic: {why} - parser reset"));
			ctx.reset();
			ctx.buffer.clear();
			"[]".to_string()
		}
	}
}

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod robustness_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod longrun_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_jr1_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_jr2_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_jr3_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_jr4_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod diag_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log1_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log2_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log3_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log4_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log5_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log6_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log7_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log8_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log9_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log10_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log11_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log12_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log13_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log14_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log15_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log16_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log17_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log18_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log19_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log20_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log21_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_log22_tests;

#[cfg(test)]
mod pmtiles_tests;
#[cfg(test)]
mod review_r2_pmtiles_tests;
#[cfg(test)]
mod review_r3_pmtiles_tests;
#[cfg(test)]
mod review_r4_pmtiles_tests;
#[cfg(test)]
mod review_r7s_pmtiles_tests;
#[cfg(test)]
mod review_r8s_pmtiles_tests;

#[cfg(test)]
mod review_r2_view_tests;

#[cfg(test)]
mod view_tests;
#[cfg(test)]
mod view_rows_tests;

#[cfg(test)]
mod review_p3_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod golden_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod sky_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod status_fields_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_r11c_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod gsv_signals_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_r12c_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_r13c_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_r17c_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_r20b_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_r21b_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_r22b_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_r23b_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_r30b_tests;

#[cfg(test)]
#[allow(warnings)] // moved unchanged from bluetooth_gnss (phase 2); its warnings are a later cleanup
mod review_r40_tests;

#[cfg(all(test, feature = "jkbms"))]
mod feature_tests {
	// the BMS decoder is reached through the engine, unchanged
	#[test]
	fn jkbms_is_reexported() {
		assert_eq!(crate::jkbms::FRAME_LEN, 300);
		assert_eq!(crate::jkbms::HDR, [0x55, 0xaa, 0xeb, 0x90]);
	}
}
