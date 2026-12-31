use super::{clear_display, insertion, notice, show_indicator, Desktop, Recorder};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering::SeqCst},
    mpsc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use zeroize::Zeroizing;

#[derive(Default)]
pub(super) struct Overlay {
    pub active: AtomicBool,
    revision: AtomicU64,
    pending: Mutex<Option<Take>>,
}
struct Take {
    id: u64,
    started: Option<Instant>,
    sender: mpsc::Sender<(Instant, Zeroizing<String>)>,
}

impl Overlay {
    fn cancel(&self) {
        self.revision.fetch_add(1, SeqCst);
        self.pending.lock().unwrap().take();
    }
    fn current(&self, id: u64) -> bool {
        self.active.load(SeqCst) && self.revision.load(SeqCst) == id
    }
    fn take(&self, id: u64) -> Option<Take> {
        self.pending
            .lock()
            .unwrap()
            .take_if(|take| take.id == id && self.current(id))
    }
}

fn configure(app: &AppHandle, active: bool) -> Result<(), String> {
    let desktop = app.state::<Desktop>();
    let overlay = &desktop.overlay;
    let window = app
        .get_webview_window("indicator")
        .ok_or("Overlay unavailable.")?;
    window
        .set_ignore_cursor_events(!active)
        .map_err(|_| "Cannot change overlay controls.")?;
    overlay.active.store(active, SeqCst);
    overlay.cancel();
    clear_display(app);
    if active {
        if let Err(e) = show_indicator(app) {
            overlay.active.store(false, SeqCst);
            let _ = window.set_ignore_cursor_events(true);
            return Err(e);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn set_overlay(app: AppHandle, window: WebviewWindow, active: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Open dictation to activate the overlay.".into());
    }
    configure(&app, active)
}

pub(crate) fn claim(app: &AppHandle, id: u64) -> Result<(), String> {
    let desktop = app.state::<Desktop>();
    let overlay = &desktop.overlay;
    let mut pending = overlay.pending.lock().unwrap();
    let take = pending
        .as_mut()
        .filter(|t| t.id == id && overlay.current(id))
        .ok_or("Overlay request cancelled.")?;
    if !take
        .started
        .take()
        .is_some_and(|start| start.elapsed() < Duration::from_secs(8))
    {
        return Err("Overlay request expired.".into());
    }
    Ok(())
}

pub(super) fn pending_status(app: &AppHandle) -> Option<&'static str> {
    let desktop = app.state::<Desktop>();
    let overlay = &desktop.overlay;
    let mut pending = overlay.pending.lock().unwrap();
    let take = pending.as_ref()?;
    // Only called while the recorder is idle. Release abandoned startup requests.
    if take
        .started
        .is_some_and(|start| start.elapsed() >= Duration::from_secs(8))
    {
        pending.take();
        return None;
    }
    Some(if take.started.is_some() {
        "Starting"
    } else {
        "Finishing"
    })
}

#[tauri::command]
pub fn overlay_action(app: AppHandle, window: WebviewWindow, action: String) -> Result<(), String> {
    let desktop = app.state::<Desktop>();
    let overlay = &desktop.overlay;
    if window.label() != "indicator" || !overlay.active.load(SeqCst) {
        return Err("Overlay inactive.".into());
    }
    let recorder = app.state::<Recorder>();
    match action.as_str() {
        "drag" => {
            return window
                .start_dragging()
                .map_err(|_| "Cannot move overlay.".into())
        }
        "close" if !recorder.is_busy() => {
            configure(&app, false)?;
            return app
                .emit_to("main", "overlay-request", 0u64)
                .map_err(|_| "Cannot update editor.".into());
        }
        "stop" => {
            recorder.handle_desktop("toggle");
            return Ok(());
        }
        "start" if !recorder.is_busy() => {}
        _ => return Err("Check dictation.".into()),
    }
    let mut pending = overlay.pending.lock().unwrap();
    if pending.is_some() {
        return Ok(());
    }
    let id = overlay.revision.fetch_add(1, SeqCst) + 1;
    let requested = Instant::now();
    let target = insertion::foreground();
    let (sender, receive) = mpsc::channel();
    *pending = Some(Take {
        id,
        started: Some(requested),
        sender,
    });
    drop(pending);
    let worker = app.clone();
    std::thread::spawn(move || {
        let desktop = worker.state::<Desktop>();
        let current = || desktop.overlay.current(id);
        let sent = insertion::wait_for_transcript(target, requested, receive, current);
        // An ineligible field can exit before the editor returns a result.
        // In that case complete_overlay handles the disconnected sender.
        if current() && desktop.overlay.pending.lock().unwrap().is_none() {
            notice(
                &worker,
                if sent { "Text sent" } else { "Transcript only" },
                None,
            );
        }
    });
    app.emit_to("main", "overlay-request", id).map_err(|_| {
        overlay.cancel();
        "Cannot reach dictation.".to_string()
    })
}

#[tauri::command]
pub fn complete_overlay(app: AppHandle, window: WebviewWindow, id: u64, text: Option<String>) {
    if window.label() != "main" {
        return;
    }
    let desktop = app.state::<Desktop>();
    let overlay = &desktop.overlay;
    let Some(take) = overlay.take(id) else {
        return;
    };
    let Some(text) = text else {
        overlay.cancel();
        return;
    };
    if take
        .sender
        .send((Instant::now(), Zeroizing::new(text)))
        .is_err()
    {
        notice(&app, "Transcript only", None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_the_current_take_can_deliver_once() {
        let overlay = Overlay::default();
        overlay.active.store(true, SeqCst);
        let (sender, _receive) = mpsc::channel();
        *overlay.pending.lock().unwrap() = Some(Take {
            id: 0,
            started: Some(Instant::now()),
            sender,
        });
        assert!(overlay.take(1).is_none());
        assert!(overlay.take(0).is_some());
        assert!(overlay.take(0).is_none());
        overlay.cancel();
        assert!(!overlay.current(0));
    }
}
