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

const STOP: u8 = 1;
const CANCEL: u8 = 2;
const FAILED: u8 = 3;
const LIMIT: usize = 30;

#[derive(Default)]
struct Session {
    signal: AtomicU8,
    level: AtomicU32,
    heartbeat: AtomicU32,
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
pub fn mic_level(recorder: State<Recorder>) -> u32 {
    recorder.0.lock().unwrap().as_ref().map_or(0, |s| {
        s.heartbeat.fetch_add(1, Relaxed);
        s.level.swap(0, Relaxed)
    })
}

#[tauri::command]
pub fn stop_test(recorder: State<Recorder>, discard: bool) {
    if let Some(s) = recorder.0.lock().unwrap().as_ref() {
        s.signal.store(if discard { CANCEL } else { STOP }, Relaxed);
    }
}

fn stream<T: SizedSample + Sample>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    session: Arc<Session>,
    samples: Arc<Mutex<Vec<f32>>>,
) -> Result<cpal::Stream, String>
where
    f32: FromSample<T>,
{
    let channels = config.channels as usize;
    let limit = config.sample_rate.0 as usize * LIMIT;
    let error = session.clone();
    device.build_input_stream(config,move |data:&[T],_|{
let mut audio=samples.lock().unwrap();
let mut peak=0f32;
for frame in data.chunks_exact(channels).take(limit-audio.len()){
let value=frame.iter().map(|&v|v.to_sample::<f32>()).sum::<f32>()/channels as f32;
peak=peak.max(value.abs());
audio.push(value);
}
session.level.fetch_max((peak.sqrt()*100.).min(100.) as u32,Relaxed);
},move |_|error.signal.store(FAILED,Relaxed),None).map_err(|_|"Could not open the microphone. Check microphone permissions and close other recording apps.".into())
}

// Average samples over each output interval, including fractional input frames.
fn mono_16k(input: &[f32], rate: u32) -> Vec<f32> {
    let mut output = Vec::with_capacity(input.len() * 16000 / rate as usize);
    let mut remaining = rate;
    let mut total = 0.;
    for &v in input {
        let mut weight = 16000;
        while weight > 0 {
            let used = remaining.min(weight);
            total += v * used as f32;
            remaining -= used;
            weight -= used;
            if remaining == 0 {
                output.push(total / rate as f32);
                remaining = rate;
                total = 0.;
            }
        }
    }
    output
}

fn capture(session: Arc<Session>, device_name: Option<String>) -> Result<Option<Vec<f32>>, String> {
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
    let samples = Arc::new(Mutex::new(Vec::with_capacity(rate as usize * LIMIT)));
    macro_rules! open {
        ($t:ty) => {
            stream::<$t>(&device, &config, session.clone(), samples.clone())?
        };
    }
    let mic = match supported.sample_format() {
        SampleFormat::F32 => open!(f32),
        SampleFormat::I16 => open!(i16),
        SampleFormat::U16 => open!(u16),
        SampleFormat::I32 => open!(i32),
        SampleFormat::F64 => open!(f64),
        _ => return Err("Unsupported microphone format. Try another device.".into()),
    };
    if session.signal.load(Relaxed) != 0 {
        return Ok(None);
    }
    mic.play()
        .map_err(|_| "Microphone access failed. Check your privacy settings.")?;
    let start = Instant::now();
    let mut last = start;
    loop {
        if session.heartbeat.swap(0, Relaxed) > 0 {
            last = Instant::now()
        }
        match session.signal.load(Relaxed) {
            FAILED => return Err("Microphone disconnected. Refresh the device list.".into()),
            CANCEL => return Ok(None),
            STOP => break,
            _ => {}
        }
        if last.elapsed() > Duration::from_secs(3) {
            return Err("Recording stopped because the workspace stopped responding.".into());
        }
        if start.elapsed() >= Duration::from_secs(LIMIT as u64) {
            break;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    drop(mic);
    let audio = samples.lock().unwrap();
    Ok(Some(mono_16k(&audio, rate)))
}

#[tauri::command]
pub async fn record_test(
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
            return Err("A microphone test is already running.".into());
        }
        *active = Some(session.clone());
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        let Some(audio) = capture(session.clone(), device)? else {
            return Ok(None);
        };
        session.signal.store(STOP, Relaxed);
        model::recognize(&ctx, &audio, &language).map(Some)
    })
    .await;
    *recorder.0.lock().unwrap() = None;
    result.map_err(|_| "Microphone test failed.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resamples_common_devices() {
        for rate in [8000, 16000, 44100, 48000, 96000] {
            let output = mono_16k(&vec![0.5; rate], rate as u32);
            assert_eq!(output, vec![0.5; 16000]);
        }
        assert_eq!(mono_16k(&[1., 0., -1.], 48000), vec![0.]);
    }
}
