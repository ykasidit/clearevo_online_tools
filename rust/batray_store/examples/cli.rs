//! The store on stdin / stdout for the tests: <dir> <now ms>, then a call a line, an answer a line.
use std::io::{BufRead, Write};
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let s = batray_store::Store::open(std::path::Path::new(&a[1]), a[2].parse().unwrap())
        .map_err(|e| e.to_string())
        .unwrap();
    let mut o = std::io::stdout().lock();
    for l in std::io::stdin().lock().lines() {
        writeln!(o, "{}", s.call(&l.unwrap())).unwrap();
    }
}
