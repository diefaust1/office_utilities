#[cfg(windows)]
mod insertion;
#[cfg(windows)]
pub mod overlay;
use crate::dictation::Recorder;
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering::SeqCst},
    Mutex,
};
use std::time::{Duration, Instant};
use tauri::{menu::MenuBuilder, tray::TrayIconBuilder, AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use zeroize::Zeroizing;

const RECORD_KEY: &str = "Ctrl+Alt+D";
const INSERT_KEY: &str = "Ctrl+Alt+I";

#[derive(Default)]
pub struct Desktop {
    enabled: AtomicBool,
    #[cfg(windows)]
    overlay: overlay::Overlay,
    insert: AtomicBool,
    revision: AtomicU64,
    display: Mutex<Display>,
}
#[derive(Default)]
struct Display {
    notice: Option<(&'static str, Instant)>,
    pending: Option<Zeroizing<String>>,
}
impl Display {
    fn message(&mut self, now: Instant) -> Option<&'static str> {
        if self.notice.is_some_and(|(_, until)| now >= until) {
            *self = Self::default();
        }
        self.notice.map(|(title, _)| title)
    }
    #[cfg(any(windows, test))]
    fn take(&mut self, now: Instant) -> Option<Zeroizing<String>> {
        self.message(now)?;
        self.pending.take()
    }
}
pub fn enabled(app: &AppHandle) -> bool {
    app.state::<Desktop>().enabled.load(SeqCst)
}

pub fn overlay_enabled(app: &AppHandle) -> bool {
    #[cfg(windows)]
    {
        app.state::<Desktop>().overlay.active.load(SeqCst)
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        false
    }
}

fn restore(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
    }
}

fn action(app: &AppHandle, name: &str) {
    if enabled(app) {
        if !app.state::<Recorder>().handle_desktop(name) && name == "toggle" {
            let _ = app.emit_to("main", "desktop-start", ());
        }
    } else {
        restore(app);
        let _ = app.emit_to("main", "open-dictation", ());
    }
}

fn set_controls(menu: &tauri::menu::Menu<tauri::Wry>, active: bool) {
    for id in ["toggle", "pause", "discard"] {
        if let Some(item) = menu.get(id) {
            if let Some(button) = item.as_menuitem() {
                let _ = button.set_enabled(active);
            }
        }
    }
}

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let menu = MenuBuilder::new(app)
        .text("show", "Show Office Utilities")
        .text("dictation", "Open dictation")
        .text("hide", "Hide to tray")
        .separator()
        .text("toggle", "Start / stop dictation")
        .text("pause", "Pause / resume")
        .text("discard", "Discard recording")
        .separator()
        .text("quit", "Quit Office Utilities")
        .build()?;
    set_controls(&menu, false);
    app.manage(menu.clone());
    let mut tray = TrayIconBuilder::with_id("office")
        .tooltip("Office Utilities")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => restore(app),
            "dictation" => {
                restore(app);
                let _ = app.emit_to("main", "open-dictation", ());
            }
            "hide" => {
                let _ = hide_to_tray(app.clone());
            }
            "quit" => app.exit(0),
            id @ ("toggle" | "pause" | "discard") => action(app, id),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone())
    }
    tray.build(app)?;
    if let Some(window) = app.get_webview_window("indicator") {
        let _ = window.set_ignore_cursor_events(true);
        if let Some(screen) = window.primary_monitor()? {
            let area = screen.work_area();
            let x =
                area.position.x + (area.size.width as i32 - window.outer_size()?.width as i32) / 2;
            window.set_position(tauri::PhysicalPosition::new(x, area.position.y + 16))?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn hide_to_tray(app: AppHandle) -> Result<(), String> {
    if app.tray_by_id("office").is_none() {
        return Err("Tray unavailable.".into());
    }
    app.get_webview_window("main")
        .ok_or("Window unavailable.")?
        .hide()
        .map_err(|_| "Could not hide the main window.".into())
}

#[tauri::command]
pub fn configure_desktop(app: AppHandle, active: bool, insert: bool) -> Result<bool, String> {
    let state = app.state::<Desktop>();
    let shortcuts = app.global_shortcut();
    if insert && (!active || !cfg!(windows)) {
        return Err("Text insertion requires Windows and desktop dictation.".into());
    }
    if active && !shortcuts.is_registered(RECORD_KEY) {
        shortcuts
            .on_shortcut(RECORD_KEY, |app, _, event| {
                if event.state == ShortcutState::Pressed && enabled(app) {
                    action(app, "toggle")
                }
            })
            .map_err(|_| "Ctrl+Alt+D is unavailable. Check other shortcut assignments.")?;
    }
    #[cfg(windows)]
    if insert && !shortcuts.is_registered(INSERT_KEY) {
        shortcuts
            .on_shortcut(INSERT_KEY, |app, _, event| {
                if event.state == ShortcutState::Pressed {
                    insert_pending(app)
                }
            })
            .map_err(|_| "Ctrl+Alt+I is unavailable. Check other shortcut assignments.")?;
    }
    set_controls(&app.state::<tauri::menu::Menu<tauri::Wry>>(), active);
    state.enabled.store(active, SeqCst);
    state.insert.store(insert, SeqCst);
    if !insert {
        clear_display(&app);
        if shortcuts.is_registered(INSERT_KEY) {
            let _ = shortcuts.unregister(INSERT_KEY);
        }
    }
    if !active && shortcuts.is_registered(RECORD_KEY) {
        let _ = shortcuts.unregister(RECORD_KEY);
    }
    Ok(cfg!(windows))
}

fn show_indicator(app: &AppHandle) -> Result<(), String> {
    app.get_webview_window("indicator")
        .ok_or("Indicator unavailable.")?
        .show()
        .map_err(|_| "Cannot display the recording indicator.".into())
}
fn clear_display(app: &AppHandle) {
    app.state::<Desktop>().revision.fetch_add(1, SeqCst);
    *app.state::<Desktop>().display.lock().unwrap() = Display::default();
    if !overlay_enabled(app) && app.state::<Recorder>().indicator().is_none() {
        if let Some(window) = app.get_webview_window("indicator") {
            let _ = window.hide();
        }
    }
}
pub fn begin(app: &AppHandle) -> Result<(), String> {
    app.state::<Desktop>().revision.fetch_add(1, SeqCst);
    *app.state::<Desktop>().display.lock().unwrap() = Display::default();
    show_indicator(app)
}
fn notice(app: &AppHandle, message: &'static str, pending: Option<String>) {
    let seconds = if pending.is_some() { 60 } else { 4 };
    app.state::<Desktop>().revision.fetch_add(1, SeqCst);
    *app.state::<Desktop>().display.lock().unwrap() = Display {
        notice: Some((message, Instant::now() + Duration::from_secs(seconds))),
        pending: pending.map(Zeroizing::new),
    };
    let _ = show_indicator(app);
}
pub fn finish(app: &AppHandle, success: bool, error: bool) {
    if enabled(app) || overlay_enabled(app) {
        notice(
            app,
            if error {
                "Check dictation settings"
            } else if success {
                "Added to transcript"
            } else {
                "Recording discarded"
            },
            None,
        );
    } else {
        clear_display(app)
    }
}

#[tauri::command]
pub fn indicator_status(
    app: AppHandle,
    window: tauri::WebviewWindow,
) -> Option<(&'static str, u32, bool)> {
    if window.label() != "indicator" {
        return None;
    }
    let active = overlay_enabled(&app);
    if let Some((phase, time)) = app.state::<Recorder>().indicator() {
        return Some((phase, time, active));
    }
    let message = app
        .state::<Desktop>()
        .display
        .lock()
        .unwrap()
        .message(Instant::now());
    if active {
        #[cfg(windows)]
        if let Some(status) = overlay::pending_status(&app) {
            return Some((status, 0, true));
        }
        return Some((message.unwrap_or("Ready"), 0, true));
    }
    if message.is_none() && window.is_visible().unwrap_or(false) {
        let _ = window.hide();
    }
    message.map(|m| (m, 0, false))
}

#[tauri::command]
pub fn offer_insertion(
    app: AppHandle,
    window: tauri::WebviewWindow,
    text: String,
) -> Result<(), String> {
    if window.label() != "main" || !app.state::<Desktop>().insert.load(SeqCst) {
        return Err("Insertion is disabled.".into());
    }
    if text.is_empty() {
        clear_display(&app);
        return Ok(());
    }
    if text.encode_utf16().count() > 4096 {
        notice(&app, "Long result · use Copy", None);
        return Ok(());
    }
    notice(&app, "Ctrl+Alt+I to insert", Some(text));
    Ok(())
}

#[cfg(windows)]
fn insert_pending(app: &AppHandle) {
    let state = app.state::<Desktop>();
    if !state.insert.load(SeqCst) {
        return;
    }
    let revision = state.revision.load(SeqCst);
    let Some(text) = state.display.lock().unwrap().take(Instant::now()) else {
        return;
    };
    let target = insertion::foreground();
    let app = app.clone();
    std::thread::spawn(move || {
        let current = || {
            let state = app.state::<Desktop>();
            state.insert.load(SeqCst) && state.revision.load(SeqCst) == revision
        };
        let result = insertion::send(target, &text, current);
        if !current() {
            return;
        }
        notice(
            &app,
            if result {
                "Text sent"
            } else {
                "Use Copy in Office Utilities"
            },
            None,
        );
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn insertion_is_single_use_and_expires() {
        let now = Instant::now();
        let make = || Display {
            notice: Some(("Ready", now + Duration::from_secs(60))),
            pending: Some(Zeroizing::new("sample".into())),
        };
        let mut offer = make();
        assert!(offer.take(now).is_some());
        assert!(offer.take(now).is_none());
        let mut stale = make();
        assert!(stale.take(now + Duration::from_secs(60)).is_none());
        assert!(stale.pending.is_none());
    }
}
