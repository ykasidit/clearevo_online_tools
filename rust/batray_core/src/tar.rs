//! One 512-byte header of a .tar (ustar), for the page's backup and the app's: any tar opens them. The files' bytes stay
//! with the caller.

/// None when the name does not fit.
pub fn header(name: &str, size: u64, mtime: u64) -> Option<[u8; 512]> {
    if name.is_empty() || name.len() > 100 || size >= 1 << 33 {
        return None;
    }
    let mut h = [0u8; 512];
    let mut put = |at: usize, t: &str| h[at..at + t.len()].copy_from_slice(t.as_bytes());
    put(0, name);
    put(100, "0000644\0");
    put(108, "0000000\0");
    put(116, "0000000\0");
    put(124, &format!("{size:011o}\0"));
    put(136, &format!("{:011o}\0", mtime & ((1 << 33) - 1)));
    put(148, "        ");
    put(156, "0");
    put(257, "ustar\x0000");
    let sum: u32 = h.iter().map(|b| u32::from(*b)).sum();
    h[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
    Some(h)
}

#[derive(Debug, PartialEq)]
pub enum Block {
    End,
    /// plain = a file, not a folder or a link
    File {
        name: String,
        size: u64,
        plain: bool,
    },
    Bad,
}
pub fn read(h: &[u8]) -> Block {
    if h.len() != 512 {
        return Block::Bad;
    }
    if h.iter().all(|b| *b == 0) {
        return Block::End;
    }
    let text = |a: usize, b: usize| {
        let t = &h[a..b];
        let t = &t[..t.iter().position(|c| *c == 0).unwrap_or(t.len())];
        String::from_utf8_lossy(t).trim_matches(' ').to_string()
    };
    let octal = |a, b| u64::from_str_radix(&text(a, b), 8).ok();
    let sum = h
        .iter()
        .enumerate()
        .map(|(k, b)| u64::from(if (148..156).contains(&k) { b' ' } else { *b }));
    match (octal(148, 156), octal(124, 136)) {
        (Some(s), Some(size)) if s == sum.sum::<u64>() => Block::File {
            name: text(0, 100),
            size,
            plain: h[156] == b'0' || h[156] == 0,
        },
        _ => Block::Bad,
    }
}
