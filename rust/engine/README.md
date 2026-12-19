# clearevo_engine - the shared Rust engine

The receiver parsers of Bluetooth GNSS (NMEA 0183, u-blox UBX, Qstarz, RaceBox) behind one byte
feed (`parser::feed_and_parse` over a `State` the caller owns), and, with the `jkbms` feature, the
JK BMS decoder of BatRay (`../jkbms`, re-exported as `clearevo_engine::jkbms`). Pure Rust:
`#![forbid(unsafe_code)]`, no JNI, no wasm-bindgen, no threads, no IO. Each app keeps its own thin
glue beside it: Bluetooth GNSS's JNI crate (its repo, `rust/`, which also owns the serial-port
syscalls) depends on this crate by git revision.

    cargo test --release                  # parser tests, goldens included
    cargo test --release --features jkbms # with the BMS decoder
    GOLDEN_WRITE=1 cargo test golden      # regenerate golden/ on purpose, then review the diff

Moved unchanged from Bluetooth GNSS on 2026-12-19 (its `rust/src`, history there); the goldens in
`golden/` pin the whole output and the app repo runs the same goldens against the revision it uses.
`fixtures/demo_track.nmea` is a copy of the app's bundled DEMO track.

Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any
later version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
