//! A backup: one .tar of the day databases; its headers are batray_core's, the page's own too.
use batray_core::tar::{header, read, Block};
use std::fs::File;
use std::io::{self, Read, Write};
use std::path::Path;

pub fn add(o: &mut impl Write, name: &str, file: &Path, mtime: u64) -> io::Result<()> {
    let mut f = File::open(file)?;
    let n = f.metadata()?.len();
    let h = header(name, n, mtime).ok_or_else(|| io::Error::other("no name for a tar"))?;
    o.write_all(&h)?;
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
        let (name, size, plain) = match read(&h) {
            Block::End => return Ok(()),
            Block::File { name, size, plain } => (name, size, plain),
            Block::Bad => {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "not a tar archive",
                ))
            }
        };
        let mut body = i.take(size.next_multiple_of(512));
        if plain {
            on(&name, &mut (&mut body).take(size))?;
        }
        io::copy(&mut body, &mut io::sink())?;
    }
}
