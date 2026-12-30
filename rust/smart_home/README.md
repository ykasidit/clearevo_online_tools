# smart_home

Shelly, Sonoff (eWeLink) and Tuya plugs on the person's own network, without the maker's cloud: what to send and what an
answer means. Pure Rust, no IO; the caller has the sockets, the search, the clock and the random bytes. Not wired into any
screen yet (2026-12-30).

| | what is needed | how it is spoken | source |
|---|---|---|---|
| Shelly | nothing, or the plug's password | HTTP / WebSocket JSON | Shelly's API documentation |
| Sonoff | DIY mode: nothing. Else the device key of the eWeLink account | HTTP port 8081, state in mDNS; AES-128-CBC | Sonoff's DIY document; SonoffLAN (MIT) |
| Tuya | the local key of the Smart Life account, from Tuya's cloud | TCP 6668, versions 3.1 to 3.5 | `rustuya-core` (MIT) |

## Over Bluetooth

| | what is there | what is needed | source |
|---|---|---|---|
| Shelly mains devices, second generation on | the same requests as on Wi-Fi, over a connection (`shelly_ble::request`, `Answer`) | pairing once in the phone | Shelly's documentation; aioshelly (Apache-2.0) for the order of reads and writes |
| Shelly BLU (button, door, motion, H&T) | they only advertise, in BTHome version 2 (`shelly_ble::heard`) | nothing, or the device's key when sealed | bthome.io, Shelly's documentation |
| Tuya battery devices | connection with pairing, protocol 3 (`tuya_ble`) | id, uuid and local key of the Smart Life account | ha_tuya_ble (MIT) |
| Sonoff R5 remote | it only advertises (`sonoff_ble::remote`) | nothing | ha-ewelink-remote-local (MIT) |
| Sonoff L2 LED strip | connection (`sonoff_ble::Link`) | id and keys of the eWeLink account | sonoff_bluetooth (Apache-2.0) |

Not there: switching Sonoff's ordinary Wi-Fi plugs over Bluetooth (nothing published was found), and Tuya's protocol 4.
`mdns` finds Shelly and Sonoff on the Wi-Fi, `tuya::Finder` the Tuya plugs.

Tuya's own Android SDK is not used: it needs an app key and secret of Tuya and their closed `security-algorithm.aar`,
which does not go with the GPL.

Tests: `cargo test --release`. The other side of each protocol is made by other people's code (`fixtures/make_fixtures.py`:
tinytuya, `cryptography`, hashlib; `make_ble.py` for Bluetooth, and BTHome's own examples). Not tried on a real plug.
