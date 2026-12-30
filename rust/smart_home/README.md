# smart_home

Shelly, Sonoff (eWeLink) and Tuya plugs on the person's own network, without the maker's cloud: what to send and what an
answer means. Pure Rust, no IO; the caller has the sockets, the search, the clock and the random bytes. Not wired into any
screen yet (2026-12-30).

| | what is needed | how it is spoken | source |
|---|---|---|---|
| Shelly | nothing, or the plug's password | HTTP / WebSocket JSON | Shelly's API documentation |
| Sonoff | DIY mode: nothing. Else the device key of the eWeLink account | HTTP port 8081, state in mDNS; AES-128-CBC | Sonoff's DIY document; SonoffLAN (MIT) |
| Tuya | the local key of the Smart Life account, from Tuya's cloud | TCP 6668, versions 3.1 to 3.5 | `rustuya-core` (MIT) |

Tuya's own Android SDK is not used: it needs an app key and secret of Tuya and their closed `security-algorithm.aar`,
which does not go with the GPL.

Tests: `cargo test --release`. The other side of each protocol is made by other people's code (`fixtures/make_fixtures.py`:
tinytuya, `cryptography`, hashlib). Not tried on a real plug.
