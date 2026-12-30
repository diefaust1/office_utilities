use std::time::{Duration, Instant};
use windows::Win32::{
    System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_MULTITHREADED,
    },
    UI::{
        Accessibility::{
            CUIAutomation, IUIAutomation, IUIAutomationElement, UIA_DocumentControlTypeId,
            UIA_EditControlTypeId,
        },
        Input::KeyboardAndMouse::*,
        WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    },
};

pub fn foreground() -> usize {
    // SAFETY: this reads the system foreground handle without taking ownership.
    unsafe { GetForegroundWindow().0 as usize }
}

fn eligible(field: &IUIAutomationElement) -> windows::core::Result<bool> {
    // SAFETY: called only with an active MTA and a live COM element.
    unsafe {
        let kind = field.CurrentControlType()?;
        Ok(
            (kind == UIA_EditControlTypeId || kind == UIA_DocumentControlTypeId)
                && field.CurrentHasKeyboardFocus()?.as_bool()
                && field.CurrentIsEnabled()?.as_bool()
                && !field.CurrentIsPassword()?.as_bool()
                && field.CurrentProcessId()? as u32 != std::process::id(),
        )
    }
}

fn keys_down() -> bool {
    [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN, VK_I]
        .iter()
        .any(|key| {
            // SAFETY: each value is a Windows virtual-key code. Only test modifiers and the shortcut key.
            unsafe { GetAsyncKeyState(key.0 as i32) < 0 }
        })
}

fn events(text: &str) -> Vec<INPUT> {
    // Never synthesize Enter, Tab or other commands in a destination app.
    text.encode_utf16()
        .flat_map(|unit| {
            let unit = if unit < 32 || unit == 127 { 32 } else { unit };
            [KEYEVENTF_UNICODE, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP].map(|flags| INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wScan: unit,
                        dwFlags: flags,
                        ..Default::default()
                    },
                },
            })
        })
        .collect()
}

pub fn send(target: usize, text: &str, enabled: impl Fn() -> bool) -> bool {
    if target == 0 || text.trim().is_empty() || text.encode_utf16().count() > 4096 {
        return false;
    }
    let start = Instant::now();
    // SAFETY: a dedicated thread owns this MTA. All COM references drop before uninitialization.
    unsafe {
        if CoInitializeEx(None, COINIT_MULTITHREADED).is_err() {
            return false;
        }
        let result = (|| -> windows::core::Result<bool> {
            let mut pid = 0;
            let hwnd = GetForegroundWindow();
            if hwnd.0 as usize != target
                || GetWindowThreadProcessId(hwnd, Some(&mut pid)) == 0
                || pid == std::process::id()
            {
                return Ok(false);
            }
            let automation: IUIAutomation =
                CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
            let field = automation.GetFocusedElement()?;
            if !eligible(&field)? {
                return Ok(false);
            }
            let input = events(text);
            while keys_down() {
                if start.elapsed() > Duration::from_secs(2) || foreground() != target {
                    return Ok(false);
                }
                std::thread::sleep(Duration::from_millis(15));
            }
            let current = automation.GetFocusedElement()?;
            if !automation.CompareElements(&field, &current)?.as_bool()
                || !eligible(&current)?
                || start.elapsed() > Duration::from_secs(2)
                || !enabled()
                || keys_down()
                || foreground() != target
            {
                return Ok(false);
            }
            Ok(SendInput(&input, std::mem::size_of::<INPUT>() as i32) as usize == input.len())
        })();
        CoUninitialize();
        result.unwrap_or(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unicode_events_preserve_umlauts_and_never_press_enter() {
        let input = events("Ö\n\t📝");
        assert_eq!(input.len(), 10);
        let mut units = Vec::new();
        for pair in input.as_chunks::<2>().0 {
            // SAFETY: events() initializes the keyboard member of each union.
            unsafe {
                units.push(pair[0].Anonymous.ki.wScan);
                assert_eq!(pair[0].Anonymous.ki.wVk.0, 0);
                assert!(pair[1].Anonymous.ki.dwFlags.contains(KEYEVENTF_KEYUP));
            }
        }
        assert_eq!(String::from_utf16(&units).unwrap(), "Ö  📝");
    }
}
