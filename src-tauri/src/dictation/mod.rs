mod import;
mod live;
pub mod model;

use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    FromSample, Sample, SampleFormat, SizedSample,
};
use std::sync::{
    atomic::{AtomicU32, AtomicU8, Ordering::Relaxed},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::State;
use zeroize::Zeroize;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    language: String,
    vocabulary: String,
    live: bool,
    silence_seconds: u32,
    from_file: bool,
    #[cfg(windows)]
    overlay_id: Option<u64>,
}

const RECORD: u8 = 0;
const STOP: u8 = 1;
const CANCEL: u8 = 2;
const FAILED: u8 = 3;
const PAUSE: u8 = 4;
const RATE: usize = 16000;
const MAX_SAMPLES: usize = RATE * 60 * 30;

#[derive(Default)]
struct Session {
    file: bool,
    background: bool,
    signal: AtomicU8,
    preview: Mutex<Option<String>>,
    silence_seconds: u32,
    auto_paused: std::sync::atomic::AtomicBool,
    level: AtomicU32,
    count: AtomicU32,
    heartbeat: AtomicU32,
}

impl Session {
    fn control(&self, action: &str) -> Result<(), String> {
        if action == "resume" {
            self.auto_paused.store(false, Relaxed);
        }
        self.signal
            .try_update(Relaxed, Relaxed, |state| match (state, action) {
                (_, "discard") => Some(CANCEL),
                (RECORD, "pause") => Some(PAUSE),
                (PAUSE, "resume") => Some(RECORD),
                (RECORD | PAUSE | STOP, "stop") => Some(STOP),
                _ => None,
            })
            .map(|_| ())
            .map_err(|_| "Recording state has changed. Please try again.".into())
    }
}

#[derive(Default)]
pub struct Recorder(Mutex<Option<Arc<Session>>>);

impl Recorder {
    #[cfg(windows)]
    pub fn is_busy(&self) -> bool {
        self.0.lock().unwrap().is_some()
    }

    // Stop capture natively even if the hidden editor is throttled. Only a new
    // recording needs the editor to provide its current microphone and settings.
    pub fn handle_desktop(&self, action: &str) -> bool {
        let active = self.0.lock().unwrap();
        let Some(session) = active.as_ref() else {
            return false;
        };
        if !session.file {
            let command = match action {
                "toggle" => "stop",
                "pause" if session.signal.load(Relaxed) == PAUSE => "resume",
                "pause" => "pause",
                "discard" => "discard",
                _ => return true,
            };
            let _ = session.control(command);
        }
        true
    }

    // The floating window never receives audio, previews or completed text.
    pub fn indicator(&self) -> Option<(&'static str, u32)> {
        self.0
            .lock()
            .unwrap()
            .as_ref()
            .filter(|s| !s.file)
            .map(|s| {
                if s.background {
                    s.heartbeat.fetch_add(1, Relaxed);
                }
                let phase = match s.signal.load(Relaxed) {
                    RECORD => "Recording",
                    PAUSE => "Paused",
                    STOP => "Transcribing",
                    _ => "Stopping",
                };
                (phase, s.count.load(Relaxed) / RATE as u32)
            })
    }
}

#[tauri::command]
pub fn microphones() -> Result<Vec<String>, String> {
    Ok(cpal::default_host()
        .input_devices()
        .map_err(|_| "Cannot list microphones.")?
        .filter_map(|d| d.name().ok())
        .collect())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    level: u32,
    elapsed: u32,
    processing: bool,
    auto_paused: bool,
    paused: bool,
    preview: Option<String>,
}
#[tauri::command]
pub fn recording_status(recorder: State<Recorder>) -> Option<Status> {
    recorder.0.lock().unwrap().as_ref().map(|s| {
        s.heartbeat.fetch_add(1, Relaxed);
        let signal = s.signal.load(Relaxed);
        Status {
            level: s.level.swap(0, Relaxed),
            elapsed: s.count.load(Relaxed) / RATE as u32,
            processing: signal == STOP,
            paused: signal == PAUSE,
            auto_paused: signal == PAUSE && s.auto_paused.load(Relaxed),
            preview: s.preview.lock().unwrap().take(),
        }
    })
}

#[tauri::command]
pub fn control_dictation(recorder: State<Recorder>, action: String) -> Result<(), String> {
    recorder
        .0
        .lock()
        .unwrap()
        .as_ref()
        .ok_or("Recording unavailable.")?
        .control(&action)
}

// Reserve once to avoid copying recordings into abandoned heap allocations.
// Wipe the populated region on every return path, including stream errors.
struct Audio {
    silence: live::Silence,
    samples: Vec<f32>,
    limit: usize,
    remaining: u32,
    total: f32,
    rate: u32,
}
impl Drop for Audio {
    fn drop(&mut self) {
        self.samples.as_mut_slice().zeroize();
        self.total.zeroize();
        #[cfg(test)]
        assert!(self.samples.iter().all(|v| *v == 0.) && self.total == 0.);
    }
}
impl Audio {
    fn new(rate: u32, limit: usize) -> Result<Self, String> {
        let mut samples = Vec::new();
        samples
            .try_reserve_exact(limit)
            .map_err(|_| "Not enough memory for dictation.")?;
        Ok(Self {
            silence: live::Silence::default(),
            samples,
            limit,
            remaining: rate,
            total: 0.,
            rate,
        })
    }

    // Preserve fractional frames between callbacks, including 44.1 kHz input.
    fn push<T: Sample>(&mut self, data: &[T], channels: usize, session: &Session)
    where
        f32: FromSample<T>,
    {
        if session.signal.load(Relaxed) != RECORD {
            return;
        }
        let mut peak = 0f32;
        for frame in data.chunks_exact(channels) {
            let v = frame.iter().map(|&v| v.to_sample::<f32>()).sum::<f32>() / channels as f32;
            peak = peak.max(v.abs());
            let mut weight = RATE as u32;
            while weight > 0 {
                let used = self.remaining.min(weight);
                self.total += v * used as f32;
                self.remaining -= used;
                weight -= used;
                if self.remaining == 0 {
                    let sample = self.total / self.rate as f32;
                    self.samples.push(sample);
                    self.remaining = self.rate;
                    self.total = 0.;
                    if self.samples.len() == self.limit {
                        session.count.store(self.limit as u32, Relaxed);
                        let _ = session.control("stop");
                        return;
                    }
                    if self.silence.push(sample, session.silence_seconds) {
                        if session.control("pause").is_ok() {
                            session.auto_paused.store(true, Relaxed);
                        }
                        session.count.store(self.samples.len() as u32, Relaxed);
                        return;
                    }
                }
            }
        }
        session.count.store(self.samples.len() as u32, Relaxed);
        session
            .level
            .fetch_max((peak.sqrt() * 100.).min(100.) as u32, Relaxed);
    }
}

fn stream<T: SizedSample + Sample>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    session: Arc<Session>,
    samples: Arc<Mutex<Audio>>,
) -> Result<cpal::Stream, String>
where
    f32: FromSample<T>,
{
    let channels = config.channels as usize;
    let error = session.clone();
    device.build_input_stream(
        config,
        move |data:&[T],_|{
            samples.lock().unwrap().push(data,channels,&session);
        },
        move |_|{
            let _=error.signal.compare_exchange(RECORD,FAILED,Relaxed,Relaxed);
        },
        None
    ).map_err(|_| {
        "Could not open the microphone. Check microphone permissions and close other recording apps.".into()
    })
}

fn capture(
    session: Arc<Session>,
    device_name: Option<String>,
    ctx: &whisper_rs::WhisperContext,
    settings: &Settings,
) -> Result<Option<Arc<Mutex<Audio>>>, String> {
    let host = cpal::default_host();
    let device = match device_name {
        Some(name) => host
            .input_devices()
            .map_err(|_| "Cannot list microphones.")?
            .find(|d| d.name().ok().as_ref() == Some(&name)),
        None => host.default_input_device(),
    }
    .ok_or("Microphone unavailable. Connect it and refresh the list.")?;
    let supported = device
        .default_input_config()
        .map_err(|_| "Cannot read the microphone format.")?;
    let config = supported.config();
    let rate = config.sample_rate.0;
    if !(8000..=384000).contains(&rate) || config.channels == 0 {
        return Err("Unsupported microphone format.".into());
    }
    let samples = Arc::new(Mutex::new(Audio::new(rate, MAX_SAMPLES)?));
    let abort = AtomicU8::new(RECORD);
    std::thread::scope(|scope| {
        if settings.live {
            scope.spawn(|| live::preview(ctx, settings, &session, &samples, &abort));
        }
        let result = listen(
            &device,
            &config,
            supported.sample_format(),
            &session,
            &samples,
        );
        abort.store(CANCEL, Relaxed);
        result
    })?;
    Ok((session.signal.load(Relaxed) != CANCEL).then_some(samples))
}

fn listen(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    format: SampleFormat,
    session: &Arc<Session>,
    samples: &Arc<Mutex<Audio>>,
) -> Result<(), String> {
    macro_rules! open {
        ($t:ty) => {
            stream::<$t>(device, config, session.clone(), samples.clone())?
        };
    }
    let mut mic = None;
    let mut last = Instant::now();
    loop {
        if session.heartbeat.swap(0, Relaxed) > 0 {
            last = Instant::now()
        }
        match session.signal.load(Relaxed) {
            FAILED => return Err("Microphone disconnected. Refresh the device list.".into()),
            CANCEL | STOP => return Ok(()),
            PAUSE => {
                // Hidden webviews throttle timers. No live stream needs a heartbeat here.
                drop(mic.take());
                last = Instant::now();
                session.level.store(0, Relaxed);
            }
            RECORD if mic.is_none() => {
                samples.lock().unwrap().silence = live::Silence::default();
                let input = match format {
                    SampleFormat::F32 => open!(f32),
                    SampleFormat::I16 => open!(i16),
                    SampleFormat::U16 => open!(u16),
                    SampleFormat::I32 => open!(i32),
                    SampleFormat::F64 => open!(f64),
                    _ => return Err("Unsupported microphone format. Try another device.".into()),
                };
                if session.signal.load(Relaxed) == RECORD {
                    input
                        .play()
                        .map_err(|_| "Microphone access failed. Check your privacy settings.")?;
                    mic = Some(input);
                }
            }
            _ => {}
        }
        if last.elapsed() > Duration::from_secs(3) {
            return Err("Recording stopped because the workspace stopped responding.".into());
        }
        std::thread::sleep(Duration::from_millis(25));
    }
}

#[tauri::command]
pub async fn record_dictation(
    app: tauri::AppHandle,
    recorder: State<'_, Recorder>,
    model: State<'_, model::Model>,
    device: Option<String>,
    settings: Settings,
) -> Result<Option<String>, String> {
    #[cfg(windows)]
    if let Some(id) = settings.overlay_id {
        crate::desktop::overlay::claim(&app, id)?;
    }
    let ctx = model.ready()?;
    if !matches!(settings.language.as_str(), "en" | "de" | "mixed" | "auto") {
        return Err("Unknown dictation language.".into());
    }
    if settings.vocabulary.chars().count() > 120 || settings.vocabulary.contains('\0') {
        return Err("Use up to 120 characters of vocabulary hints.".into());
    }
    if !matches!(settings.silence_seconds, 0 | 5 | 10 | 20) {
        return Err("Invalid silence interval.".into());
    }
    let session = Arc::new(Session {
        file: settings.from_file,
        background: crate::desktop::enabled(&app) || crate::desktop::overlay_enabled(&app),
        silence_seconds: if settings.from_file {
            0
        } else {
            settings.silence_seconds
        },
        ..Default::default()
    });
    {
        let mut active = recorder.0.lock().unwrap();
        if active.is_some() {
            return Err("Dictation is already running.".into());
        }
        *active = Some(session.clone());
    }
    if !settings.from_file {
        if let Err(e) = crate::desktop::begin(&app) {
            *recorder.0.lock().unwrap() = None;
            return Err(e);
        }
    }
    let file = if settings.from_file {
        rfd::AsyncFileDialog::new()
            .set_title("Transcribe local audio")
            .add_filter("Audio", &["wav", "mp3", "flac", "ogg", "m4a"])
            .pick_file()
            .await
    } else {
        None
    };
    let mic = !settings.from_file;
    let result = tauri::async_runtime::spawn_blocking(move || {
        let audio = if settings.from_file {
            let Some(file) = file else { return Ok(None) };
            import::decode(file.path(), &session)?.map(|a| Arc::new(Mutex::new(a)))
        } else {
            capture(session.clone(), device, &ctx, &settings)?
        };
        let Some(audio) = audio else { return Ok(None) };
        if session.signal.load(Relaxed) == CANCEL {
            return Ok(None);
        }
        let audio = audio.lock().unwrap();
        let result = model::recognize(
            &ctx,
            &audio.samples,
            &settings.language,
            &session.signal,
            &settings.vocabulary,
        );
        if session.signal.load(Relaxed) == CANCEL {
            Ok(None)
        } else {
            result.map(Some)
        }
    })
    .await;
    *recorder.0.lock().unwrap() = None;
    if mic {
        crate::desktop::finish(
            &app,
            matches!(&result, Ok(Ok(Some(_)))),
            matches!(&result, Err(_) | Ok(Err(_))),
        );
    }
    result.map_err(|_| "Dictation failed.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tray_and_shortcut_controls_do_not_depend_on_the_webview() {
        let recorder = Recorder::default();
        assert!(!recorder.handle_desktop("toggle"));
        let session = Arc::new(Session {
            background: true,
            ..Default::default()
        });
        *recorder.0.lock().unwrap() = Some(session.clone());
        assert_eq!(recorder.indicator(), Some(("Recording", 0)));
        assert!(recorder.handle_desktop("pause"));
        assert_eq!(recorder.indicator(), Some(("Paused", 0)));
        recorder.handle_desktop("pause");
        assert_eq!(recorder.indicator(), Some(("Recording", 0)));
        recorder.handle_desktop("toggle");
        assert_eq!(recorder.indicator(), Some(("Transcribing", 0)));
        recorder.handle_desktop("discard");
        assert_eq!(session.signal.load(Relaxed), CANCEL);
    }
    #[test]
    fn bounded_buffer_stops_and_drops_on_all_exit_paths() {
        for end in [STOP, CANCEL, FAILED] {
            let session = Session::default();
            let audio = Arc::new(Mutex::new(Audio::new(16000, 3).unwrap()));
            let observer = Arc::downgrade(&audio);
            {
                let mut data = audio.lock().unwrap();
                data.push(&[0.25f32, 0.5], 1, &session);
                if end == STOP {
                    data.push(&[0.75f32, 0.8], 1, &session);
                    assert_eq!(session.signal.load(Relaxed), STOP);
                    assert_eq!(data.samples.len(), 3);
                } else {
                    session.signal.store(end, Relaxed);
                    data.push(&[1f32], 1, &session);
                    assert_eq!(data.samples.len(), 2);
                }
            }
            drop(audio); // Drop asserts the samples have been wiped in test builds.
            assert!(observer.upgrade().is_none());
        }
    }
    #[test]
    fn silence_pauses_capture_without_automatically_restarting() {
        let session = Session {
            silence_seconds: 5,
            ..Default::default()
        };
        let mut audio = Audio::new(RATE as u32, RATE * 6).unwrap();
        audio.push(&vec![0f32; RATE * 6], 1, &session);
        assert!(session.auto_paused.load(Relaxed));
        assert_eq!(session.signal.load(Relaxed), PAUSE);
        audio.push(&[0.3f32], 1, &session);
        assert_eq!(audio.samples.len(), RATE * 5);
        session.control("resume").unwrap();
        assert!(!session.auto_paused.load(Relaxed));
    }
    #[test]
    fn resamples_across_callbacks() {
        for rate in [8000, 16000, 44100, 48000, 96000] {
            let mut audio = Audio::new(rate, RATE).unwrap();
            let session = Session::default();
            for frames in vec![0.5f32; rate as usize].chunks(127) {
                audio.push(frames, 1, &session);
            }
            assert_eq!(audio.samples, vec![0.5; RATE]);
        }
    }
    #[test]
    fn paused_frames_are_omitted_and_stop_is_final() {
        let mut audio = Audio::new(16000, 3).unwrap();
        let session = Session::default();
        audio.push(&[0f32, 1.], 2, &session);
        session.control("pause").unwrap();
        audio.push(&[1f32, 1.], 2, &session);
        session.control("resume").unwrap();
        audio.push(&[-1f32, 0.], 2, &session);
        session.control("pause").unwrap();
        session.control("stop").unwrap();
        assert!(session.control("resume").is_err());
        assert_eq!(audio.samples, [0.5, -0.5]);
        session.control("discard").unwrap();
        assert!(session.control("stop").is_err());
    }
}
