use super::{model, Audio, Session, Settings, CANCEL, PAUSE, RATE, RECORD};
use std::sync::{
    atomic::{AtomicU8, Ordering::Relaxed},
    Mutex,
};
use std::time::Duration;
use whisper_rs::WhisperContext;
use zeroize::Zeroizing;

// Track quiet time in 20 ms frames, independent of the microphone callback size.
#[derive(Default)]
pub(super) struct Silence {
    energy: f32,
    frames: usize,
    quiet: usize,
}
impl Silence {
    pub fn push(&mut self, sample: f32, seconds: u32) -> bool {
        const WINDOW: usize = RATE / 50;
        self.energy += sample * sample;
        self.frames += 1;
        if self.frames < WINDOW {
            return false;
        }
        if self.energy < 0.003_f32.powi(2) * WINDOW as f32 {
            self.quiet += WINDOW
        } else {
            self.quiet = 0
        }
        self.energy = 0.;
        self.frames = 0;
        seconds != 0 && self.quiet >= seconds as usize * RATE
    }
}

// Re-decode the recent tail while speaking. Keep earlier segments as provisional
// text only. The final pass always sees the full take, including window boundaries.
pub(super) fn preview(
    ctx: &WhisperContext,
    settings: &Settings,
    session: &Session,
    audio: &Mutex<Audio>,
    abort: &AtomicU8,
) {
    let mut previous = 0;
    let mut start = 0;
    let mut prefix = String::new();
    while abort.load(Relaxed) != CANCEL {
        std::thread::sleep(Duration::from_millis(100));
        let state = session.signal.load(Relaxed);
        if !matches!(state, RECORD | PAUSE) {
            break;
        }
        let count = session.count.load(Relaxed) as usize;
        if count <= previous || count - start < RATE / 2 {
            continue;
        }
        let (window, end, finalize) = {
            let input = audio.lock().unwrap();
            let quiet = input.silence.quiet >= RATE * 3 / 4;
            if state == RECORD && !quiet && count - previous < RATE * 4 {
                continue;
            }
            // Avoid re-running Whisper for an unchanged silent tail.
            if quiet && input.silence.quiet >= count - start {
                start = count;
                previous = count;
                continue;
            }
            let end = count.min(start + 20 * RATE);
            let finalize = end - start >= 20 * RATE || ((quiet || state == PAUSE) && end == count);
            (
                Zeroizing::new(input.samples[start..end].to_vec()),
                end,
                finalize,
            )
        };
        previous = end;
        if abort.load(Relaxed) == CANCEL {
            break;
        }
        let recognized = model::recognize(
            ctx,
            &window,
            &settings.language,
            abort,
            &settings.vocabulary,
        );
        if let Ok(text) = recognized {
            let draft = if prefix.is_empty() {
                text
            } else {
                format!("{prefix} {text}")
            };
            *session.preview.lock().unwrap() = Some(draft.clone());
            if finalize {
                prefix = draft;
            }
        }
        if finalize {
            start = end;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn speech_resets_quiet_interval_and_zero_disables_pause() {
        let mut detector = Silence::default();
        for _ in 0..RATE * 2 {
            assert!(!detector.push(0., 0))
        }
        for _ in 0..RATE / 50 {
            assert!(!detector.push(0.1, 1))
        }
        for _ in 1..RATE {
            assert!(!detector.push(0.0001, 1))
        }
        assert!(detector.push(0., 1));
    }
}
