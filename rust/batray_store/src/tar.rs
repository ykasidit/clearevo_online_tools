//! A backup: one .tar of the day databases, as the page makes it (backup-logic.js), readable by any tar.
use std::fs::File;
use std::io::{self, Read, Write};
use std::path::Path;

fn header(name: &str, size: u64, mtime: u64) -> [u8; 512] {
    let mut h = [0u8; 512];
    let mut put = |at: usize, t: String| h[at..at + t.len()].copy_from_slice(t.as_bytes());
    put(0, name.into());
    put(100, "0000644\0".into());
    put(108, "0000000\0".into());
    put(116, "0000000\0".into());
    put(124, format!("{size:011o}\0"));
    put(136, format!("{mtime:011o}\0"));
    put(148, "        ".into());
    put(156, "0".into());
    put(257, "ustar\x0000".into());
    let sum: u32 = h.iter().map(|b| u32::from(*b)).sum();
    h[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
    h
}

pub fn add(o: &mut impl Write, name: &str, file: &Path, mtime: u64) -> io::Result<()> {
    let mut f = File::open(file)?;
    let n = f.metadata()?.len();
    o.write_all(&header(name, n, mtime))?;
    let got = io::copy(&mut (&mut f).take(n), o)?;
    if got != n {
        return Err(io::Error::other("the file shrank"));
    }
    o.write_all(&vec![0; (n.next_multiple_of(512) - n) as usize])
}
pub fn end(o: &mut impl Write) -> io::Result<()> {
    o.write_all(&[0; 1024])
}

/// Each plain file of the archive: `on(name, bytes)`; what it does not read is skipped.
pub fn each(
    i: &mut impl Read,
    mut on: impl FnMut(&str, &mut dyn Read) -> io::Result<()>,
) -> io::Result<()> {
    let mut h = [0u8; 512];
    loop {
        match i.read_exact(&mut h) {
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
            r => r?,
        }
        if h.iter().all(|b| *b == 0) {
            return Ok(());
        }
        let text = |a: usize, b: usize| {
            String::from_utf8_lossy(&h[a..b])
                .trim_matches(|c| c == '\0' || c == ' ')
                .to_string()
        };
        let sum: u32 = h
            .iter()
            .enumerate()
            .map(|(k, b)| u32::from(if (148..156).contains(&k) { b' ' } else { *b }))
            .sum();
        if u32::from_str_radix(&text(148, 156), 8) != Ok(sum) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "not a tar archive",
            ));
        }
        let size = u64::from_str_radix(&text(124, 136), 8)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "a bad size"))?;
        let mut body = i.take(size.next_multiple_of(512));
        if h[156] == b'0' || h[156] == 0 {
            on(&text(0, 100), &mut (&mut body).take(size))?;
        }
        io::copy(&mut body, &mut io::sink())?;
    }
}
