//! Microphone recording: the default input device, mixed to mono and resampled to 16 kHz (what Whisper wants).
//! Paused time is not recorded, so the length of the audio is the session's timecode clock.
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

pub const RATE: u32 = 16_000;

/// Turns a stream at any rate into 16 kHz, chunk by chunk (linear interpolation).
pub struct Resampler {
    step: f64,
    next: f64,
    t: f64,
    prev: f32,
}

impl Resampler {
    pub fn new(in_rate: u32) -> Self {
        Self {
            step: in_rate as f64 / RATE as f64,
            next: 0.0,
            t: -1.0,
            prev: 0.0,
        }
    }
    pub fn push(&mut self, input: &[f32], out: &mut Vec<f32>) {
        for &x in input {
            // prev is the sample at time t, x the sample at t + 1
            while self.next <= self.t + 1.0 {
                let f = (self.next - self.t) as f32;
                out.push(self.prev + (x - self.prev) * f);
                self.next += self.step;
            }
            self.prev = x;
            self.t += 1.0;
        }
    }
}

#[derive(Default)]
struct Shared {
    samples: Vec<f32>,
    level: f32,
    error: Option<String>,
}

pub struct Recorder {
    shared: Arc<Mutex<Shared>>,
    paused: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

/// Read access to a running recording from another thread (live transcript).
#[derive(Clone)]
pub struct Tap(Arc<Mutex<Shared>>);

impl Tap {
    pub fn elapsed_ms(&self) -> i64 {
        self.0.lock().unwrap().samples.len() as i64 * 1000 / RATE as i64
    }
    pub fn slice(&self, from_ms: i64, to_ms: i64) -> Vec<f32> {
        let s = self.0.lock().unwrap();
        let at = |ms: i64| ((ms.max(0) as usize) * RATE as usize / 1000).min(s.samples.len());
        s.samples[at(from_ms)..at(to_ms)].to_vec()
    }
}

impl Recorder {
    pub fn tap(&self) -> Tap {
        Tap(self.shared.clone())
    }

    /// Starts recording from the default microphone. Fails at once if there is none.
    pub fn start() -> Result<Self, String> {
        let shared = Arc::new(Mutex::new(Shared::default()));
        let paused = Arc::new(AtomicBool::new(false));
        let stop = Arc::new(AtomicBool::new(false));
        let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();
        let (sh, pa, st) = (shared.clone(), paused.clone(), stop.clone());
        // The stream lives on its own thread: cpal streams cannot move between threads on every platform
        let thread = std::thread::spawn(move || {
            let stream = match open_stream(sh.clone(), pa) {
                Ok(s) => s,
                Err(e) => {
                    let _ = ready_tx.send(Err(e));
                    return;
                }
            };
            let _ = ready_tx.send(Ok(()));
            while !st.load(Ordering::SeqCst) {
                std::thread::sleep(std::time::Duration::from_millis(30));
            }
            drop(stream);
        });
        ready_rx
            .recv()
            .map_err(|_| "The microphone did not start.".to_string())??;
        Ok(Self {
            shared,
            paused,
            stop,
            thread: Some(thread),
        })
    }

    pub fn set_paused(&self, p: bool) {
        self.paused.store(p, Ordering::SeqCst);
    }
    pub fn paused(&self) -> bool {
        self.paused.load(Ordering::SeqCst)
    }
    /// Milliseconds recorded so far (paused time not counted).
    pub fn elapsed_ms(&self) -> i64 {
        self.shared.lock().unwrap().samples.len() as i64 * 1000 / RATE as i64
    }
    /// Loudness 0..1 of the latest audio, for the waveform.
    pub fn level(&self) -> f32 {
        if self.paused() {
            0.0
        } else {
            self.shared.lock().unwrap().level
        }
    }
    pub fn error(&self) -> Option<String> {
        self.shared.lock().unwrap().error.clone()
    }
    /// Stops the microphone and returns all samples (a `Tap` can still read them).
    pub fn finish(mut self) -> Vec<f32> {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
        self.shared.lock().unwrap().samples.clone()
    }
}

impl Drop for Recorder {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
    }
}

fn open_stream(
    shared: Arc<Mutex<Shared>>,
    paused: Arc<AtomicBool>,
) -> Result<cpal::Stream, String> {
    let host = cpal::default_host();
    let dev = host
        .default_input_device()
        .ok_or("No microphone found. Plug one in or turn it on in Windows sound settings.")?;
    let cfg = dev
        .default_input_config()
        .map_err(|e| format!("The microphone cannot be used: {e}"))?;
    let channels = cfg.channels() as usize;
    let mut rs = Resampler::new(cfg.sample_rate().0);
    let sh_err = shared.clone();
    let on_err = move |e: cpal::StreamError| {
        sh_err.lock().unwrap().error = Some(format!("The microphone stopped: {e}"));
    };
    let mut mono: Vec<f32> = Vec::new();
    let mut handle = move |data: &[f32]| {
        mono.clear();
        for frame in data.chunks(channels.max(1)) {
            mono.push(frame.iter().sum::<f32>() / frame.len() as f32);
        }
        let rms = (mono.iter().map(|x| x * x).sum::<f32>() / mono.len().max(1) as f32).sqrt();
        let mut s = shared.lock().unwrap();
        s.level = (rms * 6.0).min(1.0);
        if !paused.load(Ordering::SeqCst) {
            rs.push(&mono, &mut s.samples);
        }
    };
    let sc: cpal::StreamConfig = cfg.clone().into();
    let stream = match cfg.sample_format() {
        cpal::SampleFormat::F32 => {
            dev.build_input_stream(&sc, move |d: &[f32], _| handle(d), on_err, None)
        }
        cpal::SampleFormat::I16 => {
            let mut buf = Vec::new();
            dev.build_input_stream(
                &sc,
                move |d: &[i16], _| {
                    buf.clear();
                    buf.extend(d.iter().map(|&x| x as f32 / 32768.0));
                    handle(&buf)
                },
                on_err,
                None,
            )
        }
        cpal::SampleFormat::U16 => {
            let mut buf = Vec::new();
            dev.build_input_stream(
                &sc,
                move |d: &[u16], _| {
                    buf.clear();
                    buf.extend(d.iter().map(|&x| (x as f32 - 32768.0) / 32768.0));
                    handle(&buf)
                },
                on_err,
                None,
            )
        }
        f => {
            return Err(format!(
                "The microphone uses an unsupported format ({f:?})."
            ))
        }
    }
    .map_err(|e| format!("The microphone cannot be opened: {e}"))?;
    stream
        .play()
        .map_err(|e| format!("The microphone cannot start: {e}"))?;
    Ok(stream)
}

/// Writes 16 kHz mono 16-bit WAV.
pub fn write_wav(path: &Path, samples: &[f32]) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: RATE,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut w = hound::WavWriter::create(path, spec).map_err(|e| e.to_string())?;
    for &s in samples {
        w.write_sample((s.clamp(-1.0, 1.0) * 32767.0) as i16)
            .map_err(|e| e.to_string())?;
    }
    w.finalize().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resamples_48k_to_16k() {
        let mut r = Resampler::new(48_000);
        let mut out = vec![];
        let input: Vec<f32> = (0..48_000).map(|i| i as f32 / 48_000.0).collect();
        for c in input.chunks(480) {
            r.push(c, &mut out);
        }
        assert!((out.len() as i64 - 16_000).abs() <= 1, "{}", out.len());
        // A ramp stays a ramp
        assert!((out[8000] - 0.5).abs() < 0.001);
    }

    #[test]
    fn wav_round_trip() {
        let p = std::env::temp_dir().join(format!("fb-{}.wav", crate::db::new_id()));
        write_wav(&p, &[0.0, 0.5, -0.5]).unwrap();
        let r = hound::WavReader::open(&p).unwrap();
        assert_eq!(r.spec().sample_rate, RATE);
        assert_eq!(r.len(), 3);
        let _ = std::fs::remove_file(p);
    }
}
