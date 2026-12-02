// Voice maths with no Web Audio: pitch detection, snapping to a scale, clap detection, reverb tails and WAV files.
// Used by the audio worklet (voice-worklet.js), the Sing tab, and the Node tests.

/** Fixed delay the autotune pitch shifter adds (seconds). The cover mix moves the vocal back by this much. */
export const SHIFTER_DELAY_S = 0.018;

/** Frequency (Hz) to MIDI note number, fractional (69 = A4 = 440 Hz). */
export const freqToMidi = (f) => 69 + 12 * Math.log2(f / 440);

/**
 * Pitch of a voice frame with the YIN method. Returns Hz, or 0 when it's too quiet or not clearly pitched.
 * buf: Float32Array (at least sampleRate / minHz * 2 samples).
 */
export function detectPitch(buf, sampleRate, { minHz = 70, maxHz = 1000, threshold = 0.15, gate = 0.01, scratch } = {}) {
  let rms = 0;
  for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);
  if (rms < gate) return 0;
  const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  const tauMax = Math.min(Math.floor(sampleRate / minHz), Math.floor(buf.length / 2));
  const w = buf.length - tauMax;
  // `scratch` lets the audio thread reuse two arrays instead of allocating on every frame.
  const d = scratch?.d ?? new Float32Array(tauMax + 1);
  const cmnd = scratch?.cmnd ?? new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let j = 0; j < w; j++) { const x = buf[j] - buf[j + tau]; s += x * x; }
    d[tau] = s;
  }
  // Cumulative mean normalised difference: dips well below 1 at the period.
  let sum = 0;
  let found = -1;
  cmnd[0] = 1;
  for (let tau = 1; tau <= tauMax; tau++) {
    sum += d[tau];
    cmnd[tau] = sum ? (d[tau] * tau) / sum : 1;
  }
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if (cmnd[tau] < threshold) {
      while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) tau++;
      found = tau;
      break;
    }
  }
  if (found < 0) return 0;
  // Parabolic interpolation for a sub-sample period.
  let period = found;
  if (found > 1 && found < tauMax) {
    const a = cmnd[found - 1], b = cmnd[found], c = cmnd[found + 1];
    const den = a - 2 * b + c;
    if (den) period = found + (0.5 * (a - c)) / den;
  }
  return sampleRate / period;
}

/** Nearest MIDI note (whole number) whose pitch class is in `pcs`; any note when `pcs` is empty or null. */
export function nearestInScale(midi, pcs) {
  const r = Math.round(midi);
  if (!pcs || !pcs.length) return r;
  let best = null;
  for (let n = r - 2; n <= r + 2; n++) {
    if (!pcs.includes(((n % 12) + 12) % 12)) continue;
    if (best === null || Math.abs(n - midi) < Math.abs(best - midi)) best = n;
  }
  return best ?? r;
}

/**
 * Semitones to shift a sung note by: `strength` 0..1 of the way to the nearest scale note.
 * Notes already within `deadZone` semitones are left alone so a slight setting keeps natural wobble.
 */
export function correctionFor(midi, pcs, strength, deadZone = 0.1) {
  const target = nearestInScale(midi, pcs);
  const err = target - midi;
  if (Math.abs(err) <= deadZone) return 0;
  return err * strength;
}

/**
 * Times (seconds from the start of `samples`) of sharp attacks like claps or clicks.
 * Works on 5 ms frames: an onset is a frame much louder than the recent background, at least `gapS` after the last.
 */
export function detectOnsets(samples, sampleRate, { gapS = 0.2, ratio = 6, minLevel = 0.02 } = {}) {
  const hop = Math.max(1, Math.round(sampleRate * 0.005));
  const frames = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) s += samples[j] * samples[j];
    frames.push(Math.sqrt(s / hop));
  }
  const out = [];
  let floor = frames[0] ?? 0;
  let last = -Infinity;
  for (let k = 0; k < frames.length; k++) {
    const e = frames[k];
    const t = (k * hop) / sampleRate;
    if (e > minLevel && e > floor * ratio && t - last >= gapS) {
      // Refine to the first sample that crosses half the frame's peak.
      let start = k * hop;
      const peak = Math.max(...Array.from(samples.subarray(start, start + hop), Math.abs));
      while (start > (k - 1) * hop && start > 0 && Math.abs(samples[start - 1]) > peak * 0.1) start--;
      out.push(start / sampleRate);
      last = t;
    }
    floor = floor * 0.95 + Math.min(e, floor * 4 + 1e-4) * 0.05; // slow background level, not pulled up by the hits
  }
  return out;
}

/** Stereo reverb tail (decaying noise), `seconds` long. Deterministic so the export matches what you heard. */
export function reverbImpulse(sampleRate, seconds = 2.2, decay = 3) {
  const len = Math.round(sampleRate * seconds);
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  const chans = [new Float32Array(len), new Float32Array(len)];
  const pre = Math.round(sampleRate * 0.012); // short gap before the reflections, so words stay clear
  for (const ch of chans)
    for (let i = pre; i < len; i++) ch[i] = rand() * Math.pow(1 - (i - pre) / (len - pre), decay);
  return chans;
}

/** 16-bit PCM WAV file from channel arrays (Float32Array, -1..1). */
export function encodeWav(channels, sampleRate) {
  const n = channels[0].length, nc = channels.length;
  const buf = new ArrayBuffer(44 + n * nc * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n * nc * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * nc * 2, true);
  v.setUint16(32, nc * 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, n * nc * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < nc; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  return buf;
}
