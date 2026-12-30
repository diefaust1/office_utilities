use super::{Audio, Session, CANCEL, MAX_SAMPLES};
use std::{fs::File, io::ErrorKind, path::Path, sync::atomic::Ordering::Relaxed};
use symphonia::core::{audio::SampleBuffer, errors::Error, io::MediaSourceStream, probe::Hint};
use zeroize::Zeroize;

const INVALID: &str = "Unable to decode this file. Try WAV, MP3, FLAC, Ogg Vorbis or AAC in M4A.";
const LONG: &str = "Audio exceeds 30 minutes. Split the file before importing.";

pub(super) fn decode(path: &Path, session: &Session) -> Result<Option<Audio>, String> {
    let file = File::open(path).map_err(|_| "Cannot open the selected audio file.")?;
    let stream = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|v| v.to_str()) {
        hint.with_extension(ext);
    }
    let mut format = symphonia::default::get_probe()
        .format(&hint, stream, &Default::default(), &Default::default())
        .map_err(|_| INVALID)?
        .format;
    let track = format.default_track().ok_or(INVALID)?;
    let id = track.id;
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &Default::default())
        .map_err(|_| INVALID)?;
    let mut audio: Option<Audio> = None;
    loop {
        if session.signal.load(Relaxed) == CANCEL {
            return Ok(None);
        }
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(Error::IoError(e)) if e.kind() == ErrorKind::UnexpectedEof => break,
            Err(_) => return Err(INVALID.into()),
        };
        if packet.track_id() != id {
            continue;
        }
        let decoded = decoder.decode(&packet).map_err(|_| INVALID)?;
        // Compressed streams can include empty priming packets.
        if decoded.frames() == 0 {
            continue;
        }
        let spec = *decoded.spec();
        let channels = spec.channels.count();
        if !(8000..=384000).contains(&spec.rate) || channels == 0 {
            return Err(INVALID.into());
        }
        if audio.is_none() {
            audio = Some(Audio::new(spec.rate, MAX_SAMPLES + 1)?);
        }
        let buffer = audio.as_mut().ok_or(INVALID)?;
        if buffer.rate != spec.rate {
            return Err("Audio sample rate changes mid-file.".into());
        }
        let mut block = SampleBuffer::<f32>::new(decoded.frames() as u64, spec);
        block.copy_interleaved_ref(decoded);
        buffer.push(block.samples(), channels, session);
        block.samples_mut().zeroize();
        if buffer.samples.len() > MAX_SAMPLES {
            return Err(LONG.into());
        }
    }
    audio.map(Some).ok_or_else(|| INVALID.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn imports_stereo_wav_without_modifying_it() {
        let mut wav = b"RIFF".to_vec();
        let mut body = b"WAVEfmt ".to_vec();
        body.extend(16u32.to_le_bytes());
        body.extend(1u16.to_le_bytes());
        body.extend(2u16.to_le_bytes());
        body.extend(48000u32.to_le_bytes());
        body.extend(192000u32.to_le_bytes());
        body.extend(4u16.to_le_bytes());
        body.extend(16u16.to_le_bytes());
        body.extend(b"data");
        body.extend(19200u32.to_le_bytes());
        for _ in 0..4800 {
            body.extend([0, 64, 0, 0]);
        }
        wav.extend((body.len() as u32).to_le_bytes());
        wav.extend(body);
        let path = std::env::temp_dir().join(format!(
            "office-import-{}-{}.wav",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::write(&path, &wav).unwrap();
        let session = Session::default();
        let audio = decode(&path, &session).unwrap().unwrap();
        assert_eq!(audio.samples, vec![0.25; 1600]);
        session.control("discard").unwrap();
        assert!(decode(&path, &session).unwrap().is_none());
        assert_eq!(std::fs::read(&path).unwrap(), wav);
        std::fs::remove_file(path).unwrap();
    }
}
