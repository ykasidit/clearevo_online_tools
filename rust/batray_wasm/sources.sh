#!/bin/sh
# the hash of the sources the embedded wasm is built from (engine + glue); the parity test compares it
cd "$(dirname "$0")/.."
cat jkbms/Cargo.toml $(LC_ALL=C ls jkbms/src/*.rs) batray_core/Cargo.toml $(LC_ALL=C ls batray_core/src/*.rs) batray_wasm/Cargo.toml $(LC_ALL=C ls batray_wasm/src/*.rs) | sha256sum | cut -d' ' -f1
