//! The page's door into BatRay's rules (../batray_core): the call's JSON goes into one buffer, the answer's comes out of
//! another. Glue only.
//!
//! Copyright (C) 2026 Kasidit Yusuf. GNU General Public License, version 2 or (at your option) any later
//! version: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
#![allow(unsafe_code)] // the export names only; no unsafe block anywhere
use std::cell::RefCell;

thread_local!(static S: RefCell<(Vec<u8>, String)> = const { RefCell::new((Vec::new(), String::new())) });

/// room for `n` bytes of call input; its address
#[no_mangle]
pub extern "C" fn bc_in(n: u32) -> u32 {
    S.with(|s| {
        let v = &mut s.borrow_mut().0;
        if v.len() < n as usize {
            v.resize(n as usize, 0);
        }
        v.as_mut_ptr() as usize as u32
    })
}
/// run the call in the first `n` input bytes; the answer's length (its bytes at bc_out)
#[no_mangle]
pub extern "C" fn bc_call(n: u32) -> u32 {
    S.with(|s| {
        let s = &mut *s.borrow_mut();
        let n = (n as usize).min(s.0.len());
        s.1 = batray_core::call(&String::from_utf8_lossy(&s.0[..n]));
        s.1.len() as u32
    })
}
#[no_mangle]
pub extern "C" fn bc_out() -> u32 {
    S.with(|s| s.borrow().1.as_ptr() as usize as u32)
}
