//! What a Bluetooth device says of itself without a connection: its advertisement (with the scan response) as the radio
//! gives it, in parts.
// Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
// version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
pub struct Advert<'a> {
    pub name: Option<String>,
    /// by 16-bit service
    pub service: Vec<(u16, &'a [u8])>,
    /// by company
    pub maker: Vec<(u16, &'a [u8])>,
}
/// Ends quietly where the parts end or make no sense (Android pads with zeros).
pub fn parts(mut b: &[u8]) -> Advert<'_> {
    let mut a = Advert {
        name: None,
        service: Vec::new(),
        maker: Vec::new(),
    };
    while let Some((&n, rest)) = b.split_first() {
        let n = usize::from(n);
        if n == 0 || rest.len() < n {
            break;
        }
        let (kind, d) = (rest[0], &rest[1..n]);
        b = &rest[n..];
        let id = || Some((u16::from_le_bytes(d.get(..2)?.try_into().ok()?), &d[2..]));
        match kind {
            0x08 | 0x09 => a.name = Some(String::from_utf8_lossy(d).into_owned()),
            0x16 => a.service.extend(id()),
            0xFF => a.maker.extend(id()),
            _ => {}
        }
    }
    a
}
