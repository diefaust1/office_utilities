use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tauri::Manager;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

const SIZE: u64 = 487_601_967;
const SHA: &str = "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b";
const WRONG: &str =
    "Choose the original multilingual ggml-small.bin (465 MiB). This file does not match.";
const STORAGE: &str = "Cannot access the local model folder. Check permissions and free space.";

#[derive(Default)]
pub struct Model(Arc<Mutex<Option<Arc<WhisperContext>>>>);

impl Model {
    pub fn ready(&self) -> Result<Arc<WhisperContext>, String> {
        self.0
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "Load Whisper Small first.".into())
    }
}

fn verified_model(path: &Path) -> Result<Vec<u8>, String> {
    let meta = fs::metadata(path).map_err(|_| STORAGE)?;
    if !meta.is_file() || meta.len() != SIZE {
        return Err(WRONG.into());
    }
    let bytes = fs::read(path).map_err(|_| STORAGE)?;
    if format!("{:x}", Sha256::digest(&bytes)) != SHA {
        return Err(WRONG.into());
    }
    Ok(bytes)
}

fn load(bytes: &[u8]) -> Result<WhisperContext, String> {
    let mut options = WhisperContextParameters::default();
    options.use_gpu(false);
    WhisperContext::new_from_buffer_with_params(bytes, options)
        .map_err(|_| "Whisper could not load Small. Check available memory.".into())
}

fn install(dest: &Path, source: Option<PathBuf>) -> Result<Option<WhisperContext>, String> {
    if source.is_none() && !dest.try_exists().map_err(|_| STORAGE)? {
        return Ok(None);
    }
    let bytes = verified_model(source.as_deref().unwrap_or(dest))?;
    let model = load(&bytes)?;
    if source.is_some() && verified_model(dest).is_err() {
        fs::create_dir_all(dest.parent().ok_or(STORAGE)?).map_err(|_| STORAGE)?;
        let tmp = dest.with_extension("part");
        fs::write(&tmp, &bytes)
            .and_then(|_| fs::rename(&tmp, dest))
            .map_err(|_| {
                let _ = fs::remove_file(tmp);
                STORAGE
            })?;
    }
    Ok(Some(model))
}

#[tauri::command]
pub async fn prepare_model(
    app: tauri::AppHandle,
    model: tauri::State<'_, Model>,
    pick: bool,
) -> Result<bool, String> {
    let dest = app
        .path()
        .app_local_data_dir()
        .map_err(|_| STORAGE)?
        .join("models/ggml-small.bin");
    let source = if pick {
        let Some(file) = rfd::AsyncFileDialog::new()
            .set_title("Import multilingual Whisper Small")
            .add_filter("Whisper model", &["bin"])
            .pick_file()
            .await
        else {
            return Ok(false);
        };
        Some(file.path().to_owned())
    } else {
        None
    };
    // Serialize model loads if the user switches screens while verification is running.
    let slot = model.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut current = slot.lock().map_err(|_| "Model loading failed.")?;
        if current.is_none() {
            *current = install(&dest, source)?.map(Arc::new);
        }
        Ok(current.is_some())
    })
    .await
    .map_err(|_| "Model loading failed.")?
}

unsafe extern "C" fn abort_requested(data: *mut std::ffi::c_void) -> bool {
    // SAFETY: recognize holds the shared reference through the synchronous full() call.
    let signal = unsafe { &*data.cast::<std::sync::atomic::AtomicU8>() };
    signal.load(std::sync::atomic::Ordering::Relaxed) == super::CANCEL
}

pub fn recognize(
    ctx: &WhisperContext,
    samples: &[f32],
    language: &str,
    signal: &std::sync::atomic::AtomicU8,
    vocabulary: &str,
) -> Result<String, String> {
    if !matches!(language, "en" | "de") {
        return Err("Select English or German.".into());
    }
    if samples.len() < 8000 || !samples.iter().any(|v| v.abs() > 0.003) {
        return Err("No clear audio detected. Try speaking closer to the microphone.".into());
    }
    let mut state = ctx.create_state().map_err(|_| "Cannot start Whisper.")?;
    let tokens = if vocabulary.trim().is_empty() {
        Vec::new()
    } else {
        ctx.tokenize(&format!(" {}", vocabulary.trim()), 512)
            .map_err(|_| "Could not tokenize vocabulary hints.")?
    };
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    if !tokens.is_empty() {
        params.set_tokens(&tokens)
    }
    params.set_language(Some(language));
    params.set_translate(false);
    params.set_no_context(true);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    // SAFETY: Whisper runs the callback only during full(). The callback reads
    // an atomic, never mutates the pointer, and the borrowed signal outlives params.
    unsafe {
        params.set_abort_callback_user_data(std::ptr::from_ref(signal).cast_mut().cast());
        params.set_abort_callback(Some(abort_requested));
    }
    state
        .full(params, samples)
        .map_err(|_| "Whisper could not process this recording.")?;
    let text = state
        .as_iter()
        .map(|s| s.to_string())
        .collect::<String>()
        .trim()
        .to_owned();
    if text.is_empty() {
        return Err("No speech detected. Try again.".into());
    }
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_wrong_model_before_loading() {
        assert_eq!(
            verified_model(
                Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("Cargo.toml")
                    .as_path()
            )
            .unwrap_err(),
            WRONG
        );
    }
    #[test]
    #[ignore = "Requires WHISPER_SMALL and a mono 16 kHz signed 16-bit PCM test phrase in WHISPER_SAMPLE"]
    fn offline_inference() {
        whisper_rs::install_logging_hooks();
        let bytes = verified_model(Path::new(&std::env::var("WHISPER_SMALL").unwrap())).unwrap();
        let ctx = load(&bytes).unwrap();
        assert!(ctx.is_multilingual());
        let audio = fs::read(std::env::var("WHISPER_SAMPLE").unwrap()).unwrap();
        let samples: Vec<_> = audio
            .as_chunks::<2>()
            .0
            .iter()
            .map(|p| i16::from_le_bytes([p[0], p[1]]) as f32 / 32768.)
            .collect();
        let language = std::env::var("WHISPER_LANGUAGE").unwrap_or_else(|_| "en".into());
        let result = recognize(&ctx, &samples, &language, &Default::default(), "Whisper").unwrap();
        for word in std::env::var("WHISPER_EXPECT").unwrap().split('|') {
            assert!(
                result.to_lowercase().contains(word),
                "Missing expected word {word}"
            );
        }
        let cancel = std::sync::atomic::AtomicU8::new(super::super::CANCEL);
        assert!(recognize(&ctx, &samples, &language, &cancel, "").is_err());
    }
    #[test]
    #[ignore = "Requires WHISPER_SMALL and synthetic English fixtures named target/phrase.*"]
    fn preview_and_local_import() {
        use crate::dictation::{import, live, Session, Settings, CANCEL, RATE};
        use std::{
            sync::atomic::{AtomicU8, Ordering::Relaxed},
            time::Duration,
        };
        whisper_rs::install_logging_hooks();
        let ctx =
            load(&verified_model(Path::new(&std::env::var("WHISPER_SMALL").unwrap())).unwrap())
                .unwrap();
        let settings = Settings {
            language: "en".into(),
            vocabulary: "microphone, family".into(),
            live: true,
            from_file: false,
            silence_seconds: 5,
        };
        for ext in ["wav", "mp3", "ogg", "flac", "m4a"] {
            let path =
                Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../target/phrase.{ext}"));
            let session = Session::default();
            let audio = import::decode(&path, &session).unwrap().unwrap();
            assert!(audio.samples.len() > RATE * 4, "{ext}");
            if ext == "mp3" {
                let abort = AtomicU8::default();
                let input = Mutex::new(audio);
                std::thread::scope(|scope| {
                    scope.spawn(|| live::preview(&ctx, &settings, &session, &input, &abort));
                    for _ in 0..600 {
                        if session.preview.lock().unwrap().is_some() {
                            break;
                        }
                        std::thread::sleep(Duration::from_millis(100));
                    }
                    abort.store(CANCEL, Relaxed);
                });
                assert!(session
                    .preview
                    .lock()
                    .unwrap()
                    .as_ref()
                    .unwrap()
                    .to_lowercase()
                    .contains("family"));
            } else {
                let result = recognize(
                    &ctx,
                    &audio.samples,
                    "en",
                    &session.signal,
                    &settings.vocabulary,
                )
                .unwrap();
                assert!(result.to_lowercase().contains("family"), "{ext}");
            }
        }
    }
}
