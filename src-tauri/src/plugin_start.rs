#[cfg(target_os = "macos")]
pub fn shift_held() -> bool {
    objc2_app_kit::NSEvent::modifierFlags_class().contains(objc2_app_kit::NSEventModifierFlags::Shift)
}

#[cfg(windows)]
pub fn shift_held() -> bool {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetAsyncKeyState(key: i32) -> i16;
    }
    const VK_SHIFT: i32 = 0x10;
    unsafe { GetAsyncKeyState(VK_SHIFT) < 0 }
}

#[cfg(not(any(target_os = "macos", windows)))]
pub fn shift_held() -> bool {
    false
}

pub fn safe_reason(flagged: bool, shift: bool, unfinished: bool) -> Option<&'static str> {
    if flagged {
        Some("flag")
    } else if shift {
        Some("shift")
    } else if unfinished {
        Some("unfinished")
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_flag_or_shift_or_an_unfinished_start_turns_plugins_off() {
        assert_eq!(safe_reason(false, false, false), None);
        assert_eq!(safe_reason(true, true, true), Some("flag"));
        assert_eq!(safe_reason(false, true, true), Some("shift"));
        assert_eq!(safe_reason(false, false, true), Some("unfinished"));
    }
}
