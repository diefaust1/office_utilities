use std::time::{Duration, Instant};
use windows::Win32::{
    System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_MULTITHREADED,
    },
    UI::{
        Accessibility::{
            CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationTextPattern,
            IUIAutomationValuePattern, UIA_DocumentControlTypeId, UIA_EditControlTypeId,
            UIA_IsReadOnlyAttributeId, UIA_TextPatternId, UIA_ValuePatternId,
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

// Keep the original COM element alive on its own thread. Never substitute
// a different edit control, even inside the same browser window.
fn writable(field: &IUIAutomationElement) -> windows::core::Result<bool> {
    // SAFETY: only called in with_field's MTA, using the matching UIA pattern IDs.
    unsafe {
        if let Ok(value) =
            field.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
        {
            return Ok(!value.CurrentIsReadOnly()?.as_bool());
        }
        let pattern = field.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId)?;
        let attribute = pattern
            .DocumentRange()?
            .GetAttributeValue(UIA_IsReadOnlyAttributeId)?;
        Ok(!bool::try_from(&attribute)?)
    }
}

fn with_field(
    target: usize,
    run: impl FnOnce(&IUIAutomation, &IUIAutomationElement) -> windows::core::Result<bool>,
) -> bool {
    if target == 0 {
        return false;
    }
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
            run(&automation, &field)
        })();
        CoUninitialize();
        result.unwrap_or(false)
    }
}

fn type_text(
    target: usize,
    automation: &IUIAutomation,
    field: &IUIAutomationElement,
    text: &str,
    automatic: bool,
    enabled: impl Fn() -> bool,
) -> windows::core::Result<bool> {
    if text.trim().is_empty() || text.encode_utf16().count() > 4096 {
        return Ok(false);
    }
    let start = Instant::now();
    // SAFETY: with_field owns both COM references and input lives through SendInput.
    unsafe {
        let input = events(text);
        while keys_down() {
            if start.elapsed() > Duration::from_secs(2) || foreground() != target {
                return Ok(false);
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        let current = automation.GetFocusedElement()?;
        if !automation.CompareElements(field, &current)?.as_bool()
            || !eligible(&current)?
            || (automatic && !writable(&current)?)
            || start.elapsed() > Duration::from_secs(2)
            || !enabled()
            || keys_down()
            || foreground() != target
        {
            return Ok(false);
        }
        Ok(SendInput(&input, std::mem::size_of::<INPUT>() as i32) as usize == input.len())
    }
}

pub fn send(target: usize, text: &str, enabled: impl Fn() -> bool) -> bool {
    with_field(target, |automation, field| {
        type_text(target, automation, field, text, false, enabled)
    })
}

pub fn wait_for_transcript(
    target: usize,
    requested: Instant,
    receive: std::sync::mpsc::Receiver<(Instant, zeroize::Zeroizing<String>)>,
    enabled: impl Fn() -> bool,
) -> bool {
    use std::sync::mpsc::RecvTimeoutError;
    with_field(target, |automation, field| {
        if !writable(field)? || requested.elapsed() > Duration::from_secs(2) {
            return Ok(false);
        }
        loop {
            match receive.recv_timeout(Duration::from_millis(250)) {
                Ok((ready, text)) => {
                    // A blocked accessibility provider must never type a stale result.
                    let fresh = || enabled() && ready.elapsed() < Duration::from_secs(2);
                    return type_text(target, automation, field, &text, true, fresh);
                }
                Err(RecvTimeoutError::Disconnected) => return Ok(false),
                Err(RecvTimeoutError::Timeout) => {
                    if !enabled() || foreground() != target {
                        return Ok(false);
                    }
                    // SAFETY: both elements belong to this worker's active MTA.
                    unsafe {
                        let current = automation.GetFocusedElement()?;
                        if !automation.CompareElements(field, &current)?.as_bool() {
                            return Ok(false);
                        }
                    }
                }
            }
        }
    })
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
