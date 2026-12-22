#!/bin/sh
# the hash of the sources the embedded wasm is built from (engine + glue); the parity test compares it
cd "$(dirname "$0")/.."
cat dicom3d/Cargo.toml $(LC_ALL=C ls dicom3d/src/*.rs) dicom3d_wasm/Cargo.toml $(LC_ALL=C ls dicom3d_wasm/src/*.rs) | sha256sum | cut -d' ' -f1
