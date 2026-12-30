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

const RECORD: u8 = 0;
const STOP: u8 = 1;
const CANCEL: u8 = 2;
const FAILED: u8 = 3;
const PAUSE: u8 = 4;
const RATE: usize = 16000;
const MAX_SAMPLES: usize = RATE * 60 * 30;

#[derive(Default)]
struct Session {
    signal: AtomicU8,
    level: AtomicU32,
    count: AtomicU32,
    heartbeat: AtomicU32,
}

impl Session {
    fn control(&self, action: &str) -> Result<(), String> {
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

#[tauri::command]
pub fn microphones() -> Result<Vec<String>, String> {
    Ok(cpal::default_host()
        .input_devices()
        .map_err(|_| "Cannot list microphones.")?
        .filter_map(|d| d.name().ok())
        .collect())
}

#[tauri::command]
pub fn recording_status(recorder: State<Recorder>) -> Option<(u32, u32, bool)> {
    recorder.0.lock().unwrap().as_ref().map(|s| {
        s.heartbeat.fetch_add(1, Relaxed);
        (
            s.level.swap(0, Relaxed),
            s.count.load(Relaxed) / RATE as u32,
            s.signal.load(Relaxed) == STOP,
        )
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
                    self.samples.push(self.total / self.rate as f32);
                    self.remaining = self.rate;
                    self.total = 0.;
                    if self.samples.len() == self.limit {
                        session.count.store(self.limit as u32, Relaxed);
                        let _ = session.control("stop");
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
    macro_rules! open {
        ($t:ty) => {
            stream::<$t>(&device, &config, session.clone(), samples.clone())?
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
            CANCEL => return Ok(None),
            STOP => return Ok(Some(samples)),
            PAUSE => {
                // Hidden webviews throttle timers. No live stream needs a heartbeat here.
                drop(mic.take());
                last = Instant::now();
                session.level.store(0, Relaxed);
            }
            RECORD if mic.is_none() => {
                let input = match supported.sample_format() {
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
    recorder: State<'_, Recorder>,
    model: State<'_, model::Model>,
    device: Option<String>,
    language: String,
) -> Result<Option<String>, String> {
    let ctx = model.ready()?;
    if !matches!(language.as_str(), "en" | "de") {
        return Err("Select English or German.".into());
    }
    let session = Arc::new(Session::default());
    {
        let mut active = recorder.0.lock().unwrap();
        if active.is_some() {
            return Err("A recording is already running.".into());
        }
        *active = Some(session.clone());
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        let Some(audio) = capture(session.clone(), device)? else {
            return Ok(None);
        };
        let audio = audio.lock().unwrap();
        let result = model::recognize(&ctx, &audio.samples, &language, &session.signal);
        if session.signal.load(Relaxed) == CANCEL {
            Ok(None)
        } else {
            result.map(Some)
        }
    })
    .await;
    *recorder.0.lock().unwrap() = None;
    result.map_err(|_| "Dictation failed.")?
}

#[cfg(test)]
mod tests {
    use super::*;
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
