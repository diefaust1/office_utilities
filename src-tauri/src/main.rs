#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod desktop;
mod dictation;
mod export;
use office_core::Theme;
use tauri_plugin_store::StoreExt;

const SETTINGS: &str = "preferences.json";

fn decode_theme(value: Option<serde_json::Value>) -> Theme {
    value
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

#[tauri::command]
fn get_theme(app: tauri::AppHandle) -> Result<Theme, String> {
    let store = app.store(SETTINGS).map_err(|e| e.to_string())?;
    Ok(decode_theme(store.get("theme")))
}

#[tauri::command]
fn set_theme(app: tauri::AppHandle, theme: Theme) -> Result<(), String> {
    let store = app.store(SETTINGS).map_err(|e| e.to_string())?;
    store.set("theme", serde_json::json!(theme));
    store.save().map_err(|e| e.to_string())
}

fn main() {
    whisper_rs::install_logging_hooks();
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(desktop::Desktop::default())
        .setup(desktop::setup)
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                use tauri::Manager;
                window.app_handle().exit(0);
            }
        })
        .manage(dictation::Recorder::default())
        .manage(dictation::model::Model::default())
        .plugin(tauri_plugin_store::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            #[cfg(windows)]
            desktop::overlay::set_overlay,
            #[cfg(windows)]
            desktop::overlay::overlay_action,
            #[cfg(windows)]
            desktop::overlay::complete_overlay,
            desktop::configure_desktop,
            desktop::hide_to_tray,
            desktop::indicator_status,
            desktop::offer_insertion,
            get_theme,
            dictation::model::prepare_model,
            dictation::microphones,
            dictation::record_dictation,
            dictation::control_dictation,
            dictation::recording_status,
            set_theme,
            export::save_transcript,
            export::save_export
        ])
        .run(tauri::generate_context!())
        .expect("Could not start Office Utilities");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn loads_saved_theme_or_defaults_to_system() {
        assert_eq!(decode_theme(Some(serde_json::json!("dark"))), Theme::Dark);
        assert_eq!(
            decode_theme(Some(serde_json::json!("unknown"))),
            Theme::System
        );
        assert_eq!(decode_theme(None), Theme::System);
    }
}
